// Keeps only this OMS process's opted-in widgets in the desktop layer.
// No keyboard hook, shell injection, Explorer parenting or global shortcut interception.
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

internal static class DesktopHelper {
    delegate void WinEvent(IntPtr hook, uint evt, IntPtr hwnd, int obj, int child, uint thread, uint time);
    [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint min,uint max,IntPtr module,WinEvent callback,uint process,uint thread,uint flags);
    [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr hook);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern IntPtr GetTopWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr hwnd,uint command);
    [DllImport("user32.dll")] static extern IntPtr GetShellWindow();
    [DllImport("user32.dll",EntryPoint="GetWindowLongPtrW")] static extern IntPtr GetWindowLong64(IntPtr hwnd,int index);
    [DllImport("user32.dll",EntryPoint="GetWindowLongW")] static extern int GetWindowLong32(IntPtr hwnd,int index);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd,StringBuilder name,int count);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr hwnd,int command);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd,IntPtr after,int x,int y,int width,int height,uint flags);
    static readonly HashSet<IntPtr> widgets=new HashSet<IntPtr>();
    static readonly HashSet<IntPtr> elevated=new HashSet<IntPtr>();
    static readonly ConcurrentQueue<string> commands=new ConcurrentQueue<string>();
    static WinEvent callback;
    static uint owner;
    static bool stopped,updating;
    static IntPtr lastForeground;
    static bool Desktop(IntPtr hwnd) {
        if(hwnd==IntPtr.Zero)return false;
        var name=new StringBuilder(128);GetClassName(hwnd,name,name.Capacity);
        return name.ToString()=="Progman"||name.ToString()=="WorkerW"||hwnd==GetShellWindow();
    }
    static bool Own(IntPtr hwnd) {uint pid;GetWindowThreadProcessId(hwnd,out pid);return IsWindow(hwnd)&&pid==owner;}
    // Insert immediately above the desktop, below normal application windows.
    static IntPtr DesktopPredecessor() {
        IntPtr previous=IntPtr.Zero;var visited=new HashSet<IntPtr>();
        for(var w=GetTopWindow(IntPtr.Zero);w!=IntPtr.Zero;w=GetWindow(w,2)) {
            if(!visited.Add(w))break;
            if(Desktop(w)&&IsWindowVisible(w))return previous;
            long style=IntPtr.Size==8?GetWindowLong64(w,-20).ToInt64():GetWindowLong32(w,-20);
            if(!widgets.Contains(w)&&IsWindowVisible(w)&&!IsIconic(w)&&(style&8)==0)previous=w;
        }
        return new IntPtr(1); // HWND_BOTTOM while Explorer is restarting.
    }
    static void Update(bool force) {
        if(updating)return;updating=true;
        try {
            var foreground=GetForegroundWindow();bool desktop=Desktop(foreground),changed=foreground!=lastForeground;
            lastForeground=foreground;
            foreach(var w in widgets.ToArray()) {
                if(!Own(w)){widgets.Remove(w);continue;}
                bool hidden=IsIconic(w)||!IsWindowVisible(w);
                if(hidden)ShowWindowAsync(w,4); // SW_SHOWNOACTIVATE, never steal focus.
                if(desktop||force||changed||hidden) {
                    if(w==foreground)continue; // A user may interact with an opted-in widget.
                    if(!desktop&&elevated.Remove(w))SetWindowPos(w,new IntPtr(-2),0,0,0,0,0x0001|0x0002|0x0010|0x4000);
                    var after=desktop?new IntPtr(-1):DesktopPredecessor();
                    if(desktop)elevated.Add(w);
                    SetWindowPos(w,after,0,0,0,0,0x0001|0x0002|0x0010|0x0040|0x4000);
                }
            }
        } finally {updating=false;}
    }
    [STAThread] static int Main(string[] args) {
        if(args.Length!=1||!uint.TryParse(args[0],out owner))return 2;
        Process parent;try{parent=Process.GetProcessById((int)owner);}catch{return 3;}
        callback=(h,e,w,o,c,t,ms)=>Update(true);
        var foregroundHook=SetWinEventHook(3,3,IntPtr.Zero,callback,0,0,0);
        var minimizeHook=SetWinEventHook(0x0016,0x0017,IntPtr.Zero,callback,owner,0,0);
        if(foregroundHook==IntPtr.Zero)return 4;
        new Thread(()=>{string line;while((line=Console.ReadLine())!=null)commands.Enqueue(line);commands.Enqueue("quit");}){IsBackground=true}.Start();
        var timer=new System.Windows.Forms.Timer{Interval=200};
        timer.Tick+=(s,e)=>{
            string line;bool changed=false;
            while(commands.TryDequeue(out line)) {
                if(line=="quit"){stopped=true;break;}
                var parts=line.Split(' ');long value;
                if(parts.Length<2||parts.Length>3||!long.TryParse(parts[1],out value))continue;
                var hwnd=new IntPtr(value);
                if(parts[0]=="remove"){widgets.Remove(hwnd);if(elevated.Remove(hwnd)&&Own(hwnd)&&(parts.Length<3||parts[2]!="pinned"))SetWindowPos(hwnd,new IntPtr(-2),0,0,0,0,0x0001|0x0002|0x0010|0x4000);}
                else if(parts[0]=="add"&&Own(hwnd)){widgets.Add(hwnd);changed=true;}
            }
            if(stopped||parent.HasExited){Application.ExitThread();return;}
            Update(changed);
        };
        timer.Start();Console.WriteLine("ready");Console.Out.Flush();
        Application.Run();timer.Stop();UnhookWinEvent(foregroundHook);if(minimizeHook!=IntPtr.Zero)UnhookWinEvent(minimizeHook);GC.KeepAlive(callback);return 0;
    }
}
