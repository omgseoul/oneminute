'use strict';
const ORIGIN='https://omgworks24.com';
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
function trusted(url,origin=ORIGIN){try{const u=new URL(url);return u.origin===origin&&!u.username&&!u.password;}catch{return false;}}
function external(url){try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}}
function pageURL(page,args={},origin=ORIGIN){
  if(!['calendar','todo'].includes(page))throw Error('Unsupported page');
  const url=new URL(page==='todo'?'/mission.html':'/calendar.html',origin);
  url.searchParams.set('app',page==='todo'?'calendar-todo':'calendar');
  for(const [key,value] of Object.entries(args)){
    if(typeof value!=='string')throw Error('Invalid navigation');
    const valid=key==='date'?/^\d{4}-\d{2}-\d{2}$/.test(value)&&!isNaN(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value
      :key==='task'||key==='task_property'?UUID.test(value):key==='create'?value==='1':key==='task_scope'?['personal','business'].includes(value):false;
    if(!valid)throw Error('Invalid navigation');url.searchParams.set(key,value);
  }
  return url.href;
}
function fitBounds(saved,workAreas,defaults){
  const a=workAreas.find(a=>Number.isFinite(saved?.x)&&Number.isFinite(saved?.y)&&saved.x<a.x+a.width&&saved.x+(saved.width||defaults.width)>a.x&&saved.y<a.y+a.height&&saved.y+(saved.height||defaults.height)>a.y)||workAreas[0];
  const width=Math.max(Math.min(defaults.minWidth,a.width),Math.min(Number.isFinite(saved?.width)?saved.width:defaults.width,a.width));
  const height=Math.max(Math.min(defaults.minHeight,a.height),Math.min(Number.isFinite(saved?.height)?saved.height:defaults.height,a.height));
  return {width:Math.round(width),height:Math.round(height),x:Math.round(Math.max(a.x,Math.min(Number.isFinite(saved?.x)?saved.x:a.x+Math.min(40,a.width-width),a.x+a.width-width))),y:Math.round(Math.max(a.y,Math.min(Number.isFinite(saved?.y)?saved.y:a.y+Math.min(40,a.height-height),a.y+a.height-height)))};
}
module.exports={ORIGIN,trusted,external,pageURL,fitBounds};
