// Test-only helper. Never included in the installed app.
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
internal static class DesktopProbe {
 [StructLayout(LayoutKind.Sequential)] struct INPUT {public uint type;public UNION data;}
 [StructLayout(LayoutKind.Explicit)] struct UNION {[FieldOffset(0)]public KEYBDINPUT keyboard;[FieldOffset(0)]public MOUSEINPUT mouse;}
 [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT {public ushort key,scan;public uint flags,time;public IntPtr extra;}
 [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT {public int x,y;public uint data,flags,time;public IntPtr extra;}
 [StructLayout(LayoutKind.Sequential)] struct RECT {public int left,top,right,bottom;}
 [StructLayout(LayoutKind.Sequential)] struct POINT {public int x,y;}
 [DllImport("user32.dll",SetLastError=true)] static extern uint SendInput(uint count,INPUT[] inputs,int size);
 [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd,out RECT rect);
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
 [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
 [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT point);
 [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd,uint flag);
 [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd,StringBuilder name,int count);
 [DllImport("user32.dll")] static extern IntPtr GetShellWindow();
 [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd,int attribute,out int value,int size);
 static string Flag(bool value){return value?"true":"false";}
 static string Inspect(string value) {
  var h=new IntPtr(long.Parse(value,CultureInfo.InvariantCulture));RECT r;GetWindowRect(h,out r);
  var at=GetAncestor(WindowFromPoint(new POINT{x=r.left+(r.right-r.left)/2,y=r.top+(r.bottom-r.top)/2}),2);
  int cloaked;DwmGetWindowAttribute(h,14,out cloaked,4);
  return "{\"cloaked\":"+cloaked+",\"visible\":"+Flag(IsWindowVisible(h))+",\"minimized\":"+Flag(IsIconic(h))+",\"uncovered\":"+Flag(!IsIconic(h)&&at==h)+"}";
 }
 [STAThread] static int Main(string[] args) {
  if(args.Length<1)return 2;
  if(args[0]=="wind") {
   var keys=new ushort[]{0x5b,0x44,0x44,0x5b};var inputs=new INPUT[4];
   for(int i=0;i<4;i++){inputs[i].type=1;inputs[i].data.keyboard.key=keys[i];inputs[i].data.keyboard.flags=i>=2?2u:0u;}
   if(SendInput(4,inputs,Marshal.SizeOf(typeof(INPUT)))!=4)return 3;Thread.Sleep(1200);
  }
  if(args[0]=="snapshot") {
   var r=SystemInformation.VirtualScreen;using(var bitmap=new Bitmap(r.Width,r.Height)){using(var g=Graphics.FromImage(bitmap))g.CopyFromScreen(r.Left,r.Top,0,0,r.Size);bitmap.Save(args[1],ImageFormat.Png);}return 0;
  }
  var foreground=GetForegroundWindow();var name=new StringBuilder(128);GetClassName(foreground,name,128);
  Console.Write("{\"shell\":"+Flag(GetShellWindow()!=IntPtr.Zero)+",\"desktopForeground\":"+Flag(name.ToString()=="WorkerW"||name.ToString()=="Progman")+",\"windows\":[");
  for(int i=1;i<args.Length;i++){if(i>1)Console.Write(",");Console.Write(Inspect(args[i]));}Console.WriteLine("]}");return 0;
 }
}
