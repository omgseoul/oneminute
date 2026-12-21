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
