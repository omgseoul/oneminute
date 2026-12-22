const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
const source=name=>fs.readFileSync(name,'utf8'),tick=()=>new Promise(resolve=>setTimeout(resolve,15));
function setup(html='<main></main>',storage={},identity='a'){
 const dom=new JSDOM(html,{url:'https://omgworks24.com/calendar.html',runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window;
 const session={sessionId:'session-'+identity,sessionKind:'staff',employeeId:identity,propertyId:'one',accessToken:'fixture-'+identity,timezone:'Asia/Seoul'};
 w.omgSession={get:()=>session,require:async()=>session};
 for(const [key,value] of Object.entries(storage))w.sessionStorage.setItem(key,value);
 w.eval(source('oms-load-state.js'));
 return {dom,w,session};
}
test('display reconciliation retains unchanged rows, focus and scroll while updating, deleting and reordering keyed items',()=>{
 const {w}=setup(),host=w.document.querySelector('main');
 const markup=(order,text='A')=>order.map(id=>`<section data-date="${id}" class="day"><button data-kind="event" data-id="${id}">${id==='a'?text:id}</button></section>`).join('');
 w.OMSPageState.paint(host,markup(['a','b','c']));
 const original=[...host.children],button=original[1].firstChild;button.focus();host.scrollTop=40;
 let records=[];const observer=new w.MutationObserver(items=>records.push(...items));observer.observe(host,{subtree:true,childList:true,attributes:true,characterData:true});
 w.OMSPageState.paint(host,markup(['a','b','c']));assert.equal(observer.takeRecords().length,0,'unchanged response performs no DOM mutations');
 w.OMSPageState.paint(host,markup(['a','b','c'],'Changed'));
 assert.deepEqual([...host.children],original);assert.equal(w.document.activeElement,button);assert.equal(host.scrollTop,40);
 assert.equal(host.firstChild.textContent,'Changed');
 w.OMSPageState.paint(host,markup(['c','a','d'],'Changed'));
 assert.equal(host.children[0],original[2]);assert.equal(host.children[1],original[0]);assert.equal(original[1].isConnected,false);assert.equal(host.children[2].dataset.date,'d');
 observer.disconnect();w.close();
});
async function calendar(storage={},identity='a'){
 const html=source('calendar.html').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,''),c=setup(html,storage,identity),{w}=c;
 w.Date.now=()=>Date.parse('2026-12-22T03:00:00Z');
 c.events=[{id:'meeting',title:'미팅',start_at:'2026-12-22T03:00:00Z',end_at:'2026-12-22T04:00:00Z',all_day:false}];
 w.OMSMissionTasks={load:async()=>({missions:[]}),pending:x=>x,section:()=>'',propertyTag:()=>''};w.OMSWorkerTasks={events:x=>x};w.omgTransition={ready(){}};
 w.omgSupabase={rpc:async()=>({data:{ok:true,events:c.events,employees:[]}})};
 w.scrollTo=()=>{};w.eval(source('calendar.js'));await tick();return c;
}
test('calendar refresh updates the changed event without replacing its date grid or focused button',async()=>{
 const {w,events}=await calendar(),d=w.document,grid=d.querySelector('.calendar-month'),day=d.querySelector('[data-date="2026-12-22"]'),event=day.querySelector('[data-id="meeting"]');
 assert(event);event.focus();events[0].title='변경된 미팅';d.dispatchEvent(new w.Event('visibilitychange'));await tick();
 assert.equal(d.querySelector('.calendar-month'),grid);assert.equal(d.querySelector('[data-date="2026-12-22"]'),day);assert.equal(day.querySelector('[data-id="meeting"]'),event);assert.equal(d.activeElement,event);assert(event.textContent.includes('변경된 미팅'));
 events.length=0;d.dispatchEvent(new w.Event('visibilitychange'));await tick();assert.equal(d.querySelector('.calendar-month'),grid);assert.equal(day.querySelector('[data-id="meeting"]'),null);
 w.close();
});
test('calendar returns to the visited date only for the same verified session',async()=>{
 const c=await calendar();c.w.document.getElementById('nextButton').click();await tick();assert.equal(c.w.document.getElementById('rangeTitle').textContent,'2027년 1월');
 const storage=Object.fromEntries(Object.keys(c.w.sessionStorage).map(key=>[key,c.w.sessionStorage.getItem(key)]));c.w.close();
 const same=await calendar(storage);assert.equal(same.w.document.getElementById('rangeTitle').textContent,'2027년 1월');same.w.close();
 const other=await calendar(storage,'b');assert.equal(other.w.document.getElementById('rangeTitle').textContent,'2026년 12월');other.w.close();
});
test('task refresh preserves row focus and binds the current detail and expand actions',async()=>{
 const raw=source('mission.html'),html=raw.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,''),{w,session}=setup(html);
 w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=function(){};
 w.omgWorkConfig={load:async()=>({can_manage:false,employees:[],property:{property_id:'one'}})};
 w.OMSTargetPicker={mount:()=>({destroy(){},setValue(){}})};w.omgTransition={ready(){}};
 w.omgSupabase={rpc:async()=>({data:{ok:true}})};
 for(const name of ['property-selector.js','select-picker.js','worker-tasks.js'])w.eval(source(name));
 const missions=[1,2,3].map(i=>({id:'task-'+i,title:'업무 '+i,timing:'today',priority:'normal',created_at:new Date().toISOString()}));
 w.OMSMissionTasks.load=async()=>({missions,employees:[]});
 const script=[...raw.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]).filter(Boolean).at(-1);
 w.eval(script+'\nwindow.refreshTasks=loadMissions;');await tick();
 const d=w.document,row=d.querySelector('.mission');assert(row);row.focus();missions[0].title='변경 업무';await w.refreshTasks();
 assert.equal(d.querySelector('.mission'),row);assert.equal(d.activeElement,row);row.click();assert.equal(d.getElementById('detailHeading').textContent,'변경 업무');
 d.getElementById('detailOverlay').hidden=true;const toggle=d.querySelector('#section-today .toggle');toggle.click();assert.equal(d.querySelectorAll('#section-today .mission').length,3);
 assert.equal(w.OMSPageState.open(session,null).read('expanded').today,true);await w.refreshTasks();assert.equal(d.querySelectorAll('#section-today .mission').length,3);assert.equal(d.querySelector('#section-today .toggle'),toggle);
 w.close();
});
