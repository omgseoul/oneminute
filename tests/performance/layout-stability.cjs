const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const inline=html=>[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]).filter(Boolean).at(-1);
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  for(const width of [320,390,768]){
   const page=await browser.newPage({viewport:{width,height:850}}),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('https://oms.test/**',r=>{const name=new URL(r.request().url()).pathname.slice(1);try{let body=fs.readFileSync(name);if(name.endsWith('.html'))body=body.toString().replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'');return r.fulfill({body,contentType:name.endsWith('.css')?'text/css':name.endsWith('.svg')?'image/svg+xml':'text/html'});}catch{return r.fulfill({status:404,body:''});}});
   for(const manager of [true,false]){
    await page.goto('https://oms.test/messages.html');
    const coldRow=await page.locator('.hub-tabs').boundingBox();
    assert.equal(coldRow.height,40,'compact tab space exists before authentication and scripts');
    await page.evaluate(()=>{
     const tabs=document.createElement("div");tabs.className="mail-tabs";document.body.append(tabs);
     window.StaffConversations={init(){},show(){},setProperties(){},setQuery(){},update(){}};
     window.ReportInbox={init(){},show(){},setProperties(){},search(){},refreshCount(){}};
     window.NotificationBot={init(){},search(){},update(){}};
     window.GuestSupport={call:async()=>({properties:[{id:'one',name:'One Minute'}]})};
     window.omgSupabase={rpc:async()=>({data:{ok:true,properties:[{property_id:'one',property_name:'One Minute',is_own:true}]}})};
    });
    for(const name of ['page-transition.js','property-selector.js','message-hub.js'])await page.addScriptTag({path:name});
    await page.evaluate(async manager=>{await MessageHub.init({accessToken:'fixture',sessionKind:manager?'owner':'staff',propertyId:'one'},{render(){},mailbox(){},clearSearch(){},load(){}});omgTransition.ready();},manager);
    await page.waitForTimeout(250);
    const row=page.locator('.hub-tabs'),before=await row.boundingBox();
    assert.equal(before.height,coldRow.height);
    assert.equal(await row.getAttribute('aria-busy'),'true');assert.equal(await row.evaluate(e=>e.inert),true);
    assert(await page.locator('[data-hub=staff]').isHidden(),'no partial two-tab paint before server permissions');
    await page.waitForTimeout(250);
    await page.evaluate(manager=>MessageHub.updateCounts({can_manage:manager,messages:[]}),manager);
    const after=await row.boundingBox();assert.equal(after.height,before.height,'permission response does not shift the row');assert.equal(after.y,before.y);
    await page.evaluate(()=>{document.querySelectorAll('.hub-tabs [data-hub] small').forEach(el=>el.textContent='999');});
    assert.equal((await row.boundingBox()).height,40,'large unread counts do not increase the compact row height');
    for(const button of await row.locator('[data-hub]:visible').all())assert(await button.evaluate(el=>el.scrollWidth<=el.clientWidth),'tab text and badge fit without clipping');
    assert.equal(await row.locator('[data-hub]:visible').count(),manager?3:2);
    assert.equal(await row.evaluate(e=>e.inert),false);
    const positions=await row.locator('[data-hub]:visible').evaluateAll(es=>es.map(e=>({x:e.getBoundingClientRect().x,width:e.getBoundingClientRect().width})));
    await page.evaluate(manager=>{omgTransition.ready();MessageHub.updateCounts({can_manage:manager,messages:[]});},manager);
    assert(!(await page.locator('html').getAttribute('class')).includes('omg-revealing'),'repeated readiness does not restart page fade');
    assert.deepEqual(await row.locator('[data-hub]:visible').evaluateAll(es=>es.map(e=>({x:e.getBoundingClientRect().x,width:e.getBoundingClientRect().width}))),positions);
   }
   await page.goto('https://oms.test/mission.html');
   await page.evaluate(()=>{
    window.omgSession={require:async()=>({sessionKind:'owner',ownerId:'owner',propertyId:'one',accessToken:'fixture'})};
    window.omgWorkConfig={load:async()=>({can_manage:true,employees:[],property:{property_id:'one'}})};
    window.OMSTargetPicker={mount:()=>({destroy(){},setValue(){}})};
    window.omgSupabase={rpc:async()=>({data:{ok:true,properties:[{property_id:'one',property_name:'One Minute',is_own:true}]}})};
   });
   for(const name of ['page-transition.js','property-selector.js','select-picker.js','worker-tasks.js'])await page.addScriptTag({path:name});
   await page.evaluate(()=>{OMSMissionTasks.load=()=>new Promise(resolve=>window.finishMissions=resolve);});
   await page.addScriptTag({content:inline(fs.readFileSync('mission.html','utf8'))+'\nwindow.refreshMissions=loadMissions;'});
   await page.waitForFunction(()=>typeof finishMissions==='function');
   const head=await page.locator('.summary-head').boundingBox(),summary=await page.locator('.summary').boundingBox();
   assert(head.height>=36,'worker filter space is reserved before the data arrives');
   assert.equal(await page.locator('#sumToday').textContent(),'—');
   assert((await page.locator('html').getAttribute('class')).includes('omg-booting'),'cold summary is not revealed with false zero counts');
   await page.evaluate(()=>finishMissions({missions:[{id:'one',title:'오늘 점검',timing:'today',created_at:new Date().toISOString()}],employees:[]}));
   await page.waitForFunction(()=>document.querySelector('#sumToday').textContent==='1');await page.waitForTimeout(250);
   assert.deepEqual(await page.locator('.summary-head').boundingBox(),head);assert.deepEqual(await page.locator('.summary').boundingBox(),summary,'counters stay at the same vertical position');
   const values=await page.locator('.summary strong').allTextContents();
   await page.evaluate(()=>{window.refreshPromise=refreshMissions();});
   assert.deepEqual(await page.locator('.summary strong').allTextContents(),values,'refresh retains numbers while waiting');
   await page.evaluate(()=>finishMissions({missions:[{id:'one',title:'오늘 점검',timing:'today',created_at:new Date().toISOString()}],employees:[{employee_id:'worker',display_name:'근무자'}]}));
   await page.evaluate(()=>refreshPromise);assert.deepEqual(await page.locator('.summary').boundingBox(),summary,'late worker data never pushes summary down');
   await page.evaluate(()=>{document.querySelector('#workerFilterHost').hidden=true;omgTransition.ready();});
   assert.deepEqual(await page.locator('.summary').boundingBox(),summary,'personal mode retains the progress row position');
   assert(!(await page.locator('html').getAttribute('class')).includes('omg-revealing'));
   assert.deepEqual(errors,[]);await page.close();
  }
  console.log('PASS 320/390/768px: authoritative tabs render together, fixed summary positions, retained refresh counts, and one-time page reveal');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
