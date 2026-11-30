const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const read=f=>fs.readFileSync(f,'utf8');
(async()=>{const browser=await chromium.launch({headless:true});try{
 const page=await browser.newPage({viewport:{width:360,height:700}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const html=`<!doctype html><meta name="viewport" content="width=device-width"><style>*{box-sizing:border-box}body{margin:16px}.spacer{height:400px}</style><style>${read('home-cleaning.css')}${read('home-display.css')}</style><div class="spacer"></div><div id="homeCleaning"></div><span id="eventPicker" class="home-event-picker"></span>`;
 await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:html}));
 await page.addInitScript(()=>{
  window.properties=Array.from({length:6},(_,i)=>({id:'p'+i,name:['One Minute','Omg House','Seoul Nest','Lazy Bear','Five','Sixth'][i],days:[0,1,2].map(d=>({day:'2026-11-'+(28+d),count:i*10+d}))}));
  if(sessionStorage.getItem('staff'))properties=properties.slice(2,3);
  window.omgSupabase={rpc:async()=>{if(window.offline)throw Error('offline');return{data:{ok:true,properties}}}};
  window.OMSHomeSnapshot={read:()=>({properties}),write(){},day:()=>''};
  const realNow=Date.now;window.advance=0;Date.now=()=>realNow()+advance;
 });
 const boot=async()=>{
  await page.goto('https://fixture.test/');
  for(const path of ['property-selector.js','home-display.js','home-cleaning.js'])await page.addScriptTag({content:read(path)});
  await page.evaluate(()=>{
   const staff=!!sessionStorage.getItem('staff');
   OMSHomeCleaning.mount({sessionKind:staff?'employee':'owner',ownerId:sessionStorage.getItem('account')||'owner-a',employeeId:'staff-a',propertyId:'p0',accessToken:'test'},!staff);
   const picker=omgPropertySelector.mountMulti({host:document.getElementById('eventPicker'),items:[{value:'event',label:'Event 지점'}]});OMSHomeDisplay.keepPickerInView(picker);
  });
  await page.locator('.home-cleaning-picker button').waitFor();
 };
 const button=page.locator('.home-cleaning-picker button'),panel=page.locator('.home-cleaning-picker .property-picker-panel');
 const names=()=>page.locator('.home-cleaning-grid small').evaluateAll(nodes=>nodes.map(n=>n.title));
 await boot();assert.equal((await names()).length,5);
 await button.click();assert.equal(await panel.locator('[data-value]').count(),6);
 await panel.locator('[data-all]').uncheck();assert(await panel.isVisible(),'selection must keep the menu open');
 assert.match(await page.locator('.home-cleaning-note').textContent(),/선택한/);
 await panel.locator('[data-value="p5"]').check();assert.deepEqual(await names(),['Sixth']);
 assert.equal(await page.locator('.home-cleaning-count').first().textContent(),'50');
 assert.match(await page.locator('.home-cleaning-count').first().getAttribute('href'),/property=p5&day=2026-11-28/);
 await panel.locator('[data-value="p2"]').check();assert.deepEqual(await names(),['Seoul Nest','Sixth']);
 await page.keyboard.press('Escape');assert.equal(await panel.isVisible(),false);
 await boot();assert.deepEqual(await names(),['Seoul Nest','Sixth'],'selection survives remount and cached first paint');
 for(const width of [320,360,412]){
  await page.setViewportSize({width,height:520});await button.click();
  const bounds=await panel.boundingBox();assert(bounds.x>=8&&bounds.x+bounds.width<=width-8.0&&bounds.y>=0&&bounds.y+bounds.height<=520,'picker stays in viewport');
  assert(bounds.y<(await button.boundingBox()).y,'near-bottom picker opens upward');
  await page.screenshot({path:`/tmp/oms-home-summary-cleaning-${width}.png`});await page.keyboard.press('Escape');
 }
 await button.click();await page.locator('#eventPicker button').click();assert.equal(await panel.isVisible(),false);assert.equal(await button.getAttribute('aria-expanded'),'false');
 assert.deepEqual(await names(),['Seoul Nest','Sixth'],'event picker does not change cleaning selection');
 await page.keyboard.press('Escape');await button.click();await page.evaluate(()=>{properties[2].days[0].count=42;advance+=2000;dispatchEvent(new Event('focus'));});
 await page.waitForFunction(()=>document.querySelector('.home-cleaning-count').textContent==='42');assert(await panel.isVisible(),'count refresh must not close selection');
 await page.evaluate(()=>{offline=true;advance+=2000;dispatchEvent(new Event('focus'));});await page.waitForFunction(()=>document.getElementById('homeCleaning').title==='offline');assert.deepEqual(await names(),['Seoul Nest','Sixth']);
 await page.evaluate(()=>{offline=false;properties=properties.slice(0,3);advance+=2000;dispatchEvent(new Event('focus'));});await page.waitForFunction(()=>document.querySelectorAll('.home-cleaning-picker [data-value]').length===3);assert.deepEqual(await names(),['Seoul Nest'],'revoked branch is removed');
 await page.evaluate(()=>sessionStorage.setItem('account','owner-b'));await boot();assert.equal((await names()).length,5,'other account has independent selection');
 await button.click();await panel.locator('[data-all]').uncheck();await boot();assert.equal((await names()).length,0,'explicit no-selection is remembered');
 await page.evaluate(()=>sessionStorage.setItem('staff','yes'));await boot();assert.equal(await panel.locator('[data-value]').count(),1,'staff only sees server-authorized branches');assert.equal(await page.locator('.home-cleaning-inline .home-cleaning-count').count(),3);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'staff layout fits mobile');
 assert.deepEqual(errors,[]);console.log('PASS cleaning branch picker: multi-select, persistence, account isolation, authorized options, cache/refresh/error, shared Event behavior, mobile viewport');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
