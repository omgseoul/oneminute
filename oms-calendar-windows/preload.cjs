'use strict';
const {contextBridge,ipcRenderer}=require('electron');
// The main process verifies origin + top-level frame on every request as well.
if(process.isMainFrame){
  contextBridge.exposeInMainWorld('OMSDesktop',Object.freeze({
    info:()=>ipcRenderer.invoke('oms:info'),
    command:name=>ipcRenderer.invoke('oms:command',name),
    openPage:(page,args={})=>ipcRenderer.invoke('oms:open',page,args),
    showWidget:kind=>ipcRenderer.invoke('oms:widget',kind),
    refreshWidgets:()=>ipcRenderer.invoke('oms:refresh'),
    onRefresh:callback=>{const listener=()=>callback();ipcRenderer.on('oms:refresh-view',listener);return ()=>ipcRenderer.removeListener('oms:refresh-view',listener);}
  }));
}
