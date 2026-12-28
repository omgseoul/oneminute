'use strict';
const {app,BrowserWindow,Menu,Tray,ipcMain,shell,screen,session,nativeImage,powerMonitor,dialog}=require('electron');
const path=require('node:path'),fs=require('node:fs');
const {ORIGIN,trusted,external,pageURL,fitBounds}=require('./policy.cjs');
const {desktopLayer}=require('./desktop-layer.cjs');
const testMode=!app.isPackaged&&process.env.OMS_DESKTOP_TEST==='1';
const origin=testMode&&/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.OMS_TEST_ORIGIN||'')?process.env.OMS_TEST_ORIGIN:ORIGIN;
if(testMode&&process.env.OMS_TEST_DATA)app.setPath('userData',process.env.OMS_TEST_DATA);
const windows=new Map(),metadata=new Map();let state={},tray,desktopHost,quitting=false,saving;
const statePath=()=>path.join(app.getPath('userData'),'desktop-windows.json');
const offlineURL=require('node:url').pathToFileURL(path.join(__dirname,'offline.html')).href;
const defaults={main:{width:1060,height:820,minWidth:680,minHeight:500},calendar:{width:440,height:520,minWidth:320,minHeight:400},todo:{width:410,height:390,minWidth:320,minHeight:230},'todo-personal':{width:410,height:390,minWidth:320,minHeight:230}};
const widgetKinds=['calendar','todo','todo-personal'];
const widgetTitles={calendar:'캘린더',todo:'사업 To do','todo-personal':'개인 To do'};
function save(){clearTimeout(saving);saving=setTimeout(()=>{try{const dest=statePath();fs.writeFileSync(dest+'.tmp',JSON.stringify(state));fs.renameSync(dest+'.tmp',dest);}catch{}},150);}
function workAreas(){return screen.getAllDisplays().map(d=>d.workArea);}
function remember(kind,win){if(win.isDestroyed()||win.isMinimized())return;state[kind]={...(state[kind]||{}),bounds:win.getNormalBounds(),pinned:!!metadata.get(win.id)?.pinned};save();}
function refreshWidgets(){for(const [kind,w]of windows)if(kind!=='main'&&!w.isDestroyed())w.webContents.send('oms:refresh-view');}
function applyDesktop(kind,w){if(kind!=='main'){const pinned=!!metadata.get(w.id)?.pinned;desktopHost?.set(w,state[kind]?.desktop!==false&&!pinned,pinned);}}
function windowInfo(w){const kind=metadata.get(w.id).kind;return {version:app.getVersion(),kind,pinned:!!metadata.get(w.id)?.pinned,desktopSupported:process.platform==='win32',desktopAvailable:!!desktopHost?.ready,desktop:kind!=='main'&&state[kind]?.desktop!==false&&!metadata.get(w.id)?.pinned};}
function safeSender(event){
  const w=BrowserWindow.fromWebContents(event.sender);
  if(!w||!metadata.has(w.id)||event.senderFrame!==event.sender.mainFrame)throw Error('Untrusted frame');
  const url=event.senderFrame.url;
  if(!trusted(url,origin)&&url!==offlineURL)throw Error('Untrusted page');return w;
}
function showMain(url){let w=windows.get('main');if(!w||w.isDestroyed())w=createWindow('main',url||pageURL('calendar',{},origin));else if(url&&w.webContents.getURL()!==url){metadata.get(w.id).target=url;w.loadURL(url).catch(()=>{});}if(w.isMinimized())w.restore();w.show();w.focus();return w;}
function showWidget(kind){if(!widgetKinds.includes(kind))throw Error('Unknown widget');let w=windows.get(kind);if(!w||w.isDestroyed()){const query=kind==='calendar'?'kind=calendar':`kind=todo&scope=${kind==='todo-personal'?'personal':'business'}`;w=createWindow(kind,new URL(`/calendar-widget.html?${query}`,origin).href);}w.show();state[kind]={...(state[kind]||{}),open:true};save();return w;}
function createWindow(kind,url){
  const d=defaults[kind],prefs=state[kind]||{},areas=workAreas(),a=areas[0];
  const initial=kind==='main'?undefined:{x:a.x+a.width-d.width-24-(kind==='todo-personal'?d.width+16:0),y:a.y+(kind.startsWith('todo')?Math.min(560,a.height-d.height-24):24)};
  const bounds=fitBounds(prefs.bounds||initial,areas,d);
  const w=new BrowserWindow({...bounds,minWidth:d.minWidth,minHeight:d.minHeight,show:false,frame:kind==='main',autoHideMenuBar:false,skipTaskbar:kind!=='main',alwaysOnTop:!!prefs.pinned,backgroundColor:'#ffffff',title:kind==='main'?'OMS Calendar':`OMS ${widgetTitles[kind]} 위젯`,icon:path.join(__dirname,'assets/icon.png'),webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true,partition:'persist:oms-calendar',backgroundThrottling:true}});
  windows.set(kind,w);metadata.set(w.id,{kind,target:url,pinned:!!prefs.pinned});if(kind!=='main')w.setMenu(null);
  w.once('ready-to-show',()=>{w.show();applyDesktop(kind,w);});
  w.on('resize',()=>remember(kind,w));w.on('move',()=>remember(kind,w));
  w.on('blur',()=>{if(kind==='main')refreshWidgets();});
  w.on('close',e=>{remember(kind,w);if(kind==='main'&&!quitting){e.preventDefault();w.hide();return;}desktopHost?.remove(w.id);if(!quitting){state[kind]={...(state[kind]||{}),open:false};save();}});
  const windowId=w.id;w.on('closed',()=>{windows.delete(kind);metadata.delete(windowId);});
  const guard=(event,target)=>{
    if(!trusted(target,origin)){event.preventDefault();if(external(target))shell.openExternal(target).catch(()=>{});return;}
    const u=new URL(target);
    if(kind!=='main'&&u.pathname!=='/calendar-widget.html'){event.preventDefault();showMain(target);return;}
    if(kind==='main'&&u.pathname==='/app.html'){event.preventDefault();w.loadURL(metadata.get(w.id).target).catch(()=>{});return;}
    if(kind==='main'&&u.pathname==='/mission.html'&&!u.searchParams.has('app')){event.preventDefault();u.searchParams.set('app','calendar-todo');w.loadURL(u.href).catch(()=>{});return;}
    if(kind==='main'&&['/calendar.html','/mission.html'].includes(u.pathname))metadata.get(w.id).target=u.href;
  };
  w.webContents.on('will-navigate',guard);w.webContents.on('will-redirect',guard);
  w.webContents.setWindowOpenHandler(({url})=>{if(trusted(url,origin))showMain(url);else if(external(url))shell.openExternal(url).catch(()=>{});return {action:'deny'};});
  w.webContents.on('will-attach-webview',e=>e.preventDefault());
  w.webContents.on('did-fail-load',(_e,code,_desc,failedURL,isMainFrame)=>{if(isMainFrame&&code!==-3&&trusted(failedURL,origin)){w.loadFile('offline.html').catch(()=>{});}});
  w.webContents.on('render-process-gone',()=>{if(!quitting)w.loadFile('offline.html').catch(()=>{});});
  w.loadURL(url).catch(()=>{});return w;
}
function settingsMenu(){return [
  {label:'캘린더 열기',click:()=>showMain(pageURL('calendar',{},origin))},
  {label:'To do 열기',click:()=>showMain(pageURL('todo',{},origin))},
  {type:'separator'},
  {label:'달력 위젯 표시',click:()=>showWidget('calendar')},
  {label:'사업 To do 위젯 표시',click:()=>showWidget('todo')},
  {label:'개인 To do 위젯 표시',click:()=>showWidget('todo-personal')},
  {label:'위젯 모두 숨기기',click:()=>{for(const [k,w]of windows)if(k!=='main')w.close();}},
  {label:'위젯 새로고침',click:refreshWidgets},
  {label:'창 위치 초기화',click:()=>{for(const [k,w]of windows){w.setBounds(fitBounds(null,workAreas(),defaults[k]));remember(k,w);}}},
  {type:'separator'},
  {label:'Windows 로그인 시 시작',type:'checkbox',checked:!!state.startAtLogin,enabled:process.platform==='win32'&&!testMode,click:item=>{app.setLoginItemSettings({openAtLogin:item.checked,args:['--startup']});state.startAtLogin=item.checked;save();installMenu();}},
  {label:'종료',click:()=>app.quit()}
];}
function installMenu(){
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {label:'OMS 캘린더',submenu:settingsMenu()},
    {label:'편집',submenu:[{role:'undo',label:'실행 취소'},{role:'redo',label:'다시 실행'},{type:'separator'},{role:'cut',label:'잘라내기'},{role:'copy',label:'복사'},{role:'paste',label:'붙여넣기'},{role:'selectAll',label:'모두 선택'}]},
    {label:'보기',submenu:[{role:'reload',label:'새로고침'},{role:'resetZoom',label:'기본 크기'},{role:'zoomIn',label:'확대'},{role:'zoomOut',label:'축소'},{role:'togglefullscreen',label:'전체 화면'}]},
    {label:'도움말',submenu:[{label:'사용 방법',click:()=>shell.openExternal(ORIGIN+'/calendar-windows.html')},{label:'버전 정보',click:()=>dialog.showMessageBox({type:'info',title:'OMS Calendar',message:`OMS Calendar ${app.getVersion()}`,detail:'달력 · To do 바탕화면 위젯\n위젯 상단을 끌어 이동하고 모서리로 크기를 조절하세요.\n⌖ 버튼: 항상 위에 표시\n앱 창을 닫아도 알림 영역에서 계속 실행됩니다.'})}]}
  ]));tray?.setContextMenu(Menu.buildFromTemplate(settingsMenu()));
}
if(!app.requestSingleInstanceLock()){app.quit();}else{
  app.on('second-instance',()=>showMain());
  app.on('before-quit',()=>{quitting=true;desktopHost?.stop();clearTimeout(saving);try{fs.writeFileSync(statePath(),JSON.stringify(state));}catch{}});
  app.on('window-all-closed',()=>{});
  app.whenReady().then(()=>{
    app.setAppUserModelId('com.omgworks.calendar.windows');
    try{const parsed=JSON.parse(fs.readFileSync(statePath(),'utf8'));if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))state=parsed;}catch{}
    desktopHost=desktopLayer(app,refreshWidgets);
    const partition=session.fromPartition('persist:oms-calendar');
    partition.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
    partition.setPermissionCheckHandler(()=>false);
    partition.on('will-download',(event)=>event.preventDefault());
    tray=new Tray(nativeImage.createFromPath(path.join(__dirname,'assets/icon.png')).resize({width:20,height:20}));tray.setToolTip('OMS Calendar');tray.on('double-click',()=>showMain());installMenu();
    ipcMain.handle('oms:info',e=>windowInfo(safeSender(e)));
    ipcMain.handle('oms:open',(e,page,args)=>{safeSender(e);showMain(pageURL(page,args,origin));});
    ipcMain.handle('oms:widget',(e,kind)=>{safeSender(e);showWidget(kind);});
    ipcMain.handle('oms:refresh',e=>{safeSender(e);refreshWidgets();});
    ipcMain.handle('oms:command',(e,command)=>{const w=safeSender(e),meta=metadata.get(w.id);switch(command){
      case 'close':w.close();return;
      case 'toggle-pin':meta.pinned=!meta.pinned;w.setAlwaysOnTop(meta.pinned);state[meta.kind]={...(state[meta.kind]||{}),desktop:!meta.pinned};applyDesktop(meta.kind,w);remember(meta.kind,w);return meta.pinned;
      case 'toggle-desktop':if(meta.kind==='main'||!desktopHost?.ready)throw Error('바탕화면 유지 기능을 사용할 수 없습니다. 앱을 다시 실행해주세요.');state[meta.kind]={...(state[meta.kind]||{}),desktop:state[meta.kind]?.desktop===false||meta.pinned};if(state[meta.kind].desktop){meta.pinned=false;w.setAlwaysOnTop(false);}applyDesktop(meta.kind,w);remember(meta.kind,w);return state[meta.kind].desktop;
      case 'retry':w.loadURL(meta.target).catch(()=>{});return;
      case 'menu':Menu.buildFromTemplate(settingsMenu()).popup({window:w});return;
      default:throw Error('Unknown command');
    }});
    powerMonitor.on('resume',refreshWidgets);screen.on('display-removed',()=>{for(const [kind,w]of windows)w.setBounds(fitBounds(w.getBounds(),workAreas(),defaults[kind]));});
    let restored=false;for(const kind of widgetKinds)if(state[kind]?.open){showWidget(kind);restored=true;}
    if(!process.argv.includes('--startup')||!restored)showMain();
    app.on('activate',()=>showMain());
  });
}
