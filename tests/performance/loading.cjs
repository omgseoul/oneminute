const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{test}=require('node:test');
const source=f=>fs.readFileSync(f,'utf8'),defer=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject};};
const tick=()=>new Promise(r=>setImmediate(r));
function context(){
 const events={},storage={};let session={sessionId:'session-a',sessionKind:'owner',ownerId:'a',propertyId:'home'};
 const w={structuredClone,console,Map,Set,JSON,Date,Promise,sessionStorage:{getItem:k=>storage[k]||null,setItem:(k,v)=>{storage[k]=v;w.sessionStorage[k]=v;},removeItem:k=>{delete storage[k];delete w.sessionStorage[k];}},addEventListener:(n,fn)=>{(events[n]??=[]).push(fn);},omgSession:{get:()=>session},omgSupabase:{rpc:async()=>({data:{ok:true}})}};
 w.window=w;vm.createContext(w);vm.runInContext(source('oms-load-state.js'),w);
 return {w,session,change(next){session=next;for(const fn of events['omg:session-changed']||[])fn();}};
}
test('read coalescing never coalesces writes, clones results, retries failures and validates again',async()=>{
 const {w}=context(),pending=defer();let calls=0;w.omgSupabase.rpc=()=>{calls++;return pending.promise;};
 const a=w.OMSReads.rpc('get_app_session',{p_access_token:'fixture'}),b=w.OMSReads.rpc('get_app_session',{p_access_token:'fixture'});await tick();assert.equal(calls,1);
 pending.resolve({data:{ok:true,properties:[]}});const [x,y]=await Promise.all([a,b]);x.data.properties.push('changed');assert.equal(y.data.properties.length,0);
 await w.OMSReads.rpc('get_app_session',{p_access_token:'fixture'});assert.equal(calls,2,'no settled authorization cache');
 await Promise.all([w.OMSReads.rpc('save_property_settings',{}),w.OMSReads.rpc('save_property_settings',{})]);assert.equal(calls,4);
 w.omgSupabase.rpc=async()=>{throw Error('offline');};await assert.rejects(w.OMSReads.rpc('list_property_shares',{}),/offline/);
 w.omgSupabase.rpc=async()=>({data:{ok:true}});assert.equal((await w.OMSReads.rpc('list_property_shares',{})).data.ok,true);
});
test('display cache isolates sessions, property permissions, expiry and logout',()=>{
 const c=context(),store=c.w.OMSPageState.open(c.session,['home']);store.write('list',{rows:['a']});assert.equal(store.read('list').rows[0],'a');
 assert.equal(c.w.OMSPageState.open(c.session,['other']).read('list'),null);
 c.change({...c.session,sessionId:'session-b',ownerId:'b'});assert.equal(store.read('list'),null);
 c.change(c.session);assert.equal(store.read('list'),null,'old account rows removed');
 store.write('list',{rows:['a']});c.change(null);assert.equal(store.read('list'),null);
});
const online=source('online.js'),guestCollect=online.slice(online.indexOf(' async function collectGuestInbox'),online.indexOf(' async function collect(action'));
test('QR and online start together; first rows appear while another source is pending',async()=>{
 const qr=defer(),online=defer(),calls=[],updates=[];
 const w={selectedProperties:['p'],selectedStatuses:new Set(['qr','confirmed']),settingsCache:new Map([['p',{beds_property_id:1}]]),resultCache:new Map(),session:{accessToken:'fixture'},branchName:()=> 'Property',OMSGuestInbox:{load:()=>{calls.push('qr');return qr.promise;}},call:()=>{calls.push('online');return online.promise;}};
 vm.createContext(w);vm.runInContext(guestCollect,w);
 const job=w.collectGuestInbox('inbox',{},v=>updates.push(v));await tick();assert.deepEqual(calls.sort(),['online','qr']);
 qr.resolve([{booking_id:2,sent_at:'2026-12-21',kind:'qr'}]);await tick();assert.equal(updates[0].threads.length,1);assert.equal(updates[0].partial,true);
 online.resolve({threads:[{booking_id:1,sent_at:'2026-12-20'}]});const result=await job;assert.equal(result.partial,false);assert.equal(result.threads.length,2);assert.equal(result.threads[0].property_id,'p');
});
test('QR failure preserves successful online source and reports the missing source',async()=>{
 const w={selectedProperties:['p'],selectedStatuses:new Set(['qr']),settingsCache:new Map([['p',{}]]),resultCache:new Map(),session:{accessToken:'fixture'},branchName:()=> 'Property',OMSGuestInbox:{load:async()=>{throw Error('QR unavailable');}},call:async()=>({threads:[{booking_id:1}]})};vm.createContext(w);vm.runInContext(guestCollect,w);
 const result=await w.collectGuestInbox('inbox',{});assert.equal(result.threads.length,1);assert.match(result.warnings.join(' '),/QR unavailable/);
});
test('PMS only reads selected branches once and loads another branch on demand',async()=>{
 const sourceText=source('pms-calendar.js'),part=sourceText.slice(sourceText.indexOf('async function fetchSpaces'),sourceText.indexOf('function savedStays'));
 const a='00000000-0000-0000-0000-000000000001',b='00000000-0000-0000-0000-000000000002',calls=[],pending=defer();
 const w={branches:[{id:a},{id:b}],selected:[a],spaceLoads:new Map(),loadedSpaces:new Set(),unavailable:new Set(),assignmentReady:new Set(),spaces:new Map(),bookings:undefined,trial:async id=>{calls.push(id);if(id===a)await pending.promise;return {format:2,workspace:null};}};vm.createContext(w);vm.runInContext(part,w);
 const first=w.fetchSpaces(),same=w.fetchSpaces();await tick();assert.deepEqual(calls,[a]);pending.resolve();await Promise.all([first,same]);await w.fetchSpaces();assert.deepEqual(calls,[a]);await w.fetchSpaces([b]);assert.deepEqual(calls,[a,b]);
});
test('staff hub removes QR polling and uses the authorized staff/owner branch sources',()=>{
 const s=source('message-hub.js');assert.equal((s.match(/GuestSupport.call/g)||[]).length,1);assert(s.includes("state.sessionKind==='owner'"));assert(!s.includes('setTimeout(load'));assert(s.includes("permission:'messages'"));assert(s.includes("location.replace('guest-messages.html#inbox')"));
});
