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
