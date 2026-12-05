const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({headless:true});
 async function setup(connected=false){const page=await browser.newPage();await page.clock.install({time:new Date('2026-12-05T03:00:00Z')});await page.setContent('<div id="root"></div>');await page.addScriptTag({content:fs.readFileSync('booking-controls.js','utf8')});await page.evaluate(connected=>{
  window.reads=0;window.stops=0;window.value={ok:true,timezone:'Asia/Seoul',ai:{enabled:true,channel_enabled:true},lock:{status:'waiting',revision:1,early_hours:0,late_hours:0,watch_topic:'opaque'}};
  window.api=OMSBookingControls.mount(document.querySelector('#root'),{read:async()=>{reads++;return structuredClone(value);},write:async()=>value,watch:connected?((topic,change,ready)=>{window.changed=change;queueMicrotask(()=>ready(true));return ()=>stops++;}):undefined});
 },connected);return page;}
 const a=await setup();await a.clock.runFor(120000);assert.equal(await a.evaluate(()=>reads),5,'initial read plus at most four fallback reads');await a.clock.runFor(600000);assert.equal(await a.evaluate(()=>reads),5,'no endless polling');await a.close();
 const b=await setup(true);await b.clock.runFor(10000);assert.equal(await b.evaluate(()=>reads),1,'connected event path does not poll every few seconds');await b.evaluate(()=>{value.lock.status='done';changed();});assert.equal(await b.evaluate(()=>reads),2);assert.equal(await b.evaluate(()=>stops),1);await b.clock.runFor(120000);assert.equal(await b.evaluate(()=>reads),2,'completion stops all polling');await b.close();
 const c=await setup(true);await c.clock.runFor(120000);assert.equal(await c.evaluate(()=>reads),2,'missing completion event has one bounded fallback');await c.close();
 const d=await setup();await d.evaluate(()=>{document.querySelector('#root').hidden=true;api.hide();});await d.clock.runFor(120000);assert.equal(await d.evaluate(()=>reads),1,'hidden controls do not poll');await d.close();
 await browser.close();console.log('Booking control requests: bounded fallback, completion events, missed-event fallback and hidden-screen cleanup passed');
})().catch(e=>{console.error(e);process.exit(1)});
