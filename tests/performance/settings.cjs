const fs=require('node:fs'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
const tick=()=>new Promise(r=>setTimeout(r,20));
(async()=>{
 const html=fs.readFileSync('owner-settings.html','utf8'),w=new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g,''),{url:'https://oms.test/owner-settings.html',runScripts:'outside-only',pretendToBeVisual:true}).window,calls=[];
 w.selectedPropertyId='one';w.session={accessToken:'fixture'};w.sharedPropertyId=()=>w.selectedPropertyId==='one'?null:w.selectedPropertyId;
 let release;w.businessInfo=async()=>{calls.push(['business',w.selectedPropertyId]);await new Promise(r=>release=r);};w.clockInBasis=async()=>{calls.push(['attendance',w.selectedPropertyId]);return {};};w.selectBasis=()=>{};
 w.HolidaySettings={load:async(t,p)=>{calls.push(['holiday',p]);}};w.omgReminderSettings={mount:async()=>{calls.push(['reminder',w.selectedPropertyId]);return true;}};
 const start=html.indexOf('const lazySettings='),end=html.indexOf('async function changeProperty',start);w.eval(html.slice(start,end)+';window.sections=lazySettings;mountLazySettings();');
 assert.equal(calls.length,0,'closed accordions make no settings calls');
 const root=w.document.querySelector('.contract-business-fields');root.open=true;await tick();assert.deepEqual(calls,[['business','one']]);assert(!w.sections.get('.contract-business-fields').ready());
 assert([...root.children].filter(e=>e.tagName!=='SUMMARY'&&e.getAttribute('role')!=='status').every(e=>e.inert),'unloaded fields cannot be edited');
 release();await tick();assert(w.sections.get('.contract-business-fields').ready());root.open=false;await tick();root.open=true;await tick();assert.equal(calls.length,1,'opening twice reuses loaded settings');
 w.selectedPropertyId='two';const resetting=w.sections.get('.contract-business-fields').reset();await tick();assert.deepEqual(calls.at(-1),['business','two']);release();await resetting;
 w.document.querySelector('.attendance-settings-menu').open=true;await tick();assert(calls.some(x=>x[0]==='attendance'&&x[1]==='two'));assert(calls.some(x=>x[0]==='holiday'&&x[1]==='two'));
 w.close();console.log('PASS lazy settings: closed sections, loading edit guard, reuse, and new branch reload');
})().catch(e=>{console.error(e);process.exitCode=1;});
(async()=>{
 for(const kind of ['staff','owner']){
  const html=fs.readFileSync('messages.html','utf8'),w=new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g,''),{url:'https://oms.test/messages.html',runScripts:'outside-only',pretendToBeVisual:true}).window;
  if(!w.document.querySelector('.mail-tabs')){const tabs=w.document.createElement('div');tabs.className='mail-tabs';w.document.body.append(tabs);}
  let guestCalls=0,shareCalls=0;const selections=[];
  w.StaffConversations={init(){},show(){},setQuery(){},setProperties:ids=>selections.push([...ids]),load(){}};
  w.ReportInbox={init(){},show(){},search(){},setProperties(){},load(){}};w.NotificationBot={init(){},search(){}};
  w.GuestSupport={call:async()=>{guestCalls++;return {properties:[{id:'one',name:'One'},{id:'two',name:'Two'}],rooms:[]};}};
  w.omgSupabase={rpc:async()=>{shareCalls++;if(kind!=='owner')throw Error('owner-only endpoint');return {data:{ok:true,properties:[{property_id:'one',property_name:'One',is_own:true},{property_id:'two',property_name:'Two',permissions:['messages']}]}};}};
  w.eval(fs.readFileSync('property-selector.js','utf8'));w.eval(fs.readFileSync('message-hub.js','utf8'));
  await w.MessageHub.init({accessToken:'fixture',propertyId:'one',sessionKind:kind},{render(){},mailbox(){},clearSearch(){},load(){}});
  assert.deepEqual(selections.at(-1),['one','two']);
  w.document.querySelector('[data-hub=reports]').click();w.document.querySelector('[data-hub=staff]').click();
  const box=w.document.querySelector('#hubProperty input[data-id=two]');box.checked=false;box.dispatchEvent(new w.Event('change'));await tick();assert.deepEqual(selections.at(-1),['one']);
  assert.equal(guestCalls,kind==='staff'?1:0,'no QR reload on tab or property changes');assert.equal(shareCalls,kind==='owner'?1:0,'staff never call owner-only branch discovery');w.close();
 }
 console.log('PASS staff/owner messenger branch filters without QR polling');
})().catch(e=>{console.error(e);process.exitCode=1;});
