'use strict';
const {spawn}=require('node:child_process'),path=require('node:path');
function desktopLayer(app,onChange=()=>{}){
  let child=null,ready=false,stopped=false,restarts=0;
  const tracked=new Map();
  const handle=win=>{const b=win.getNativeWindowHandle();return String(b.length===8?b.readBigUInt64LE():BigInt(b.readUInt32LE()));};
  function send(line){if(child?.stdin.writable)child.stdin.write(line+'\n');}
  function launch(){
    if(process.platform!=='win32'||stopped)return;
    const exe=app.isPackaged?path.join(process.resourcesPath,'desktop-helper.exe'):path.join(__dirname,'native/desktop-helper.exe');
    child=spawn(exe,[String(process.pid)],{stdio:['pipe','pipe','pipe'],windowsHide:true});let output='';
    child.stdin.on('error',()=>{});child.stderr.on('data',()=>{});
    child.stdout.on('data',data=>{output+=data.toString();if(!ready&&/ready\r?\n/.test(output)){ready=true;for(const h of tracked.values())send('add '+h);onChange();}});
    const fail=()=>{ready=false;onChange();};child.on('error',fail);
    child.on('exit',()=>{fail();child=null;if(!stopped&&restarts++<3)setTimeout(launch,1000).unref();});
  }
  launch();
  return {
    get ready(){return ready;},
    set(win,enabled,pinned=false){const old=tracked.get(win.id);if(old){send('remove '+old+(pinned?' pinned':''));tracked.delete(win.id);}if(enabled&&!win.isDestroyed()){const h=handle(win);tracked.set(win.id,h);if(ready)send('add '+h);}},
    remove(id){const h=tracked.get(id);if(h){send('remove '+h);tracked.delete(id);}},
    stop(){stopped=true;send('quit');child?.stdin.end();const processToStop=child;setTimeout(()=>processToStop?.kill(),1500).unref();}
  };
}
module.exports={desktopLayer};
