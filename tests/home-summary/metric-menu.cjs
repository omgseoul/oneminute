const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const read=path=>fs.readFileSync(path,'utf8');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.OMS_CHROMIUM_PATH?{executablePath:process.env.OMS_CHROMIUM_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
   window.setInterval=()=>1;
   window.session={sessionId:'owner-a',sessionKind:'owner',ownerId:'owner-a',propertyId:'p1',accessToken:'fixture-owner',timezone:'Asia/Seoul'};
   window.omgSession={get:()=>session,require:async()=>session};
   window.calls=[];window.pendingReads=[];window.failSave=false;window.holdRead=false;window.holdSave=false;window.pendingSaves=[];
   window.omgSupabase={rpc:async(name,args)=>{
    if(name!=='oms_home_display_v4')throw Error('Unexpected RPC '+name);
    calls.push(args);
    let saved=JSON.parse(localStorage.getItem('fixture-home-layout')||'null')||{layout_sections:['tasks','schedule','menu','cleaning','events','staff'],categories:['booking','attendance']};
    const reply=()=>({data:{ok:true,...saved,property_id:'p1',branches:[],events:[]}});
    if(args.p_preferences){
     if(failSave)throw Error('저장 연결 실패');
     if(session.sessionKind!=='owner')throw Error('Staff cannot write shared layout');
     saved=args.p_preferences;localStorage.setItem('fixture-home-layout',JSON.stringify(saved));
     if(holdSave){holdSave=false;return new Promise(resolve=>pendingSaves.push(()=>resolve(reply())));}
    }else if(holdRead){holdRead=false;return new Promise((resolve,reject)=>pendingReads.push(error=>error?reject(Error(error)):resolve(reply())));}
    return reply();
   }};
  });
  await page.route('**/*',route=>{
   const file=new URL(route.request().url()).pathname.slice(1);
   if(file==='app.html')return route.fulfill({contentType:'text/html',body:read(file).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'')});
   if(file.endsWith('.html'))return route.fulfill({contentType:'text/html',body:'<h1>Destination</h1>'});
   if(!file.includes('..')&&fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({path:file});
   return route.fulfill({status:204,body:''});
  });
  async function boot(kind='owner'){
   await page.goto('https://metric.test/app.html');
   await page.evaluate(kind=>{
    if(kind==='staff')session={...session,sessionId:'staff-a',sessionKind:'staff',employeeId:'staff-a',accessToken:'fixture-staff'};
    document.documentElement.classList.remove('omg-booting');document.documentElement.classList.add('oms-shell-page');
    document.getElementById('appShell').classList.add('ready');
    for(const id of ['todayOverview','homeSchedule'])document.getElementById(id).dataset.itemCount='1';
    document.getElementById('homePropertyName').textContent='One Minute';
    document.getElementById('todayMissionCount').textContent='13';
    document.getElementById('homeScheduleItems').dataset.scheduleCount='1';
    document.getElementById('homeCleaning').dataset.todayTotal='22';
    document.getElementById('workingGrid').dataset.reportedCount='0';
   },kind);
   for(const path of ['home-summary-state.js','home-fluent.js','home-metric-menu.js','home-display.js'])await page.addScriptTag({content:read(path)});
   await page.evaluate(async()=>{window.OMSHomeSnapshot=OMSHomeState.open(session);await OMSHomeDisplay.mount(session);});
  }
  const menu=page.locator('#homeMetricMenu'),toggle=menu.locator('[data-metric-toggle]'),link=menu.locator('[data-metric-link]');
  const definitions=[['tasks','todayOverview','할 일','mission.html'],['schedule','homeSchedule','일정','calendar.html'],['cleaning','homeCleaning','오늘 청소','online.html#cleaning'],['staff','homeStaffDisplay','근무 중','attendance.html']];
  const card=key=>page.locator('.home-metrics [data-home-section="'+key+'"]');
  await boot();
  for(const width of [320,360,390,768]){
   await page.setViewportSize({width,height:844});
   for(const [key,,label,href] of definitions){
    const before=await page.locator('.home-metrics').boundingBox(),url=page.url();
    await card(key).click();
    assert.equal(page.url(),url,'metric click does not navigate');assert(await menu.isVisible());
    assert.equal(await menu.locator('[role=menuitem]').count(),2);assert.equal(await toggle.textContent(),'홈화면 상태바 제거');
    assert.equal(await link.textContent(),label+' 페이지 이동');assert.equal(await link.getAttribute('href'),href);
    assert.equal(await page.locator('dialog:visible,[aria-modal=true]:visible').count(),0,'menu is nonmodal');
    const box=await menu.boundingBox();assert(box.x>=7&&box.x+box.width<=width-7,JSON.stringify({width,key,box}));
    assert(box.y>=0&&box.y+box.height<=844,'menu fits vertically');
    assert.deepEqual(await page.locator('.home-metrics').boundingBox(),before,'opening does not change card layout');
    await page.keyboard.press('Escape');assert(await menu.isHidden());assert.equal(await card(key).getAttribute('aria-expanded'),'false');
   }
  }
  await page.setViewportSize({width:390,height:844});
  const original=await page.evaluate(()=>OMSHomeDisplay.layoutState().sections);
  for(const [key,id] of definitions){
   await card(key).click();await toggle.click();await menu.waitFor({state:'hidden'});
   assert(await page.locator('#'+id).isHidden());assert(await card(key).isVisible(),'hidden panels keep the metric available');
   await boot();assert(await page.locator('#'+id).isHidden(),'hidden choice survives reopening');
   await card(key).click();assert.equal(await toggle.textContent(),'홈화면 상태바 표시');
   await toggle.click();await menu.waitFor({state:'hidden'});assert(await page.locator('#'+id).isVisible());
   assert.deepEqual(await page.evaluate(()=>OMSHomeDisplay.layoutState().sections),original,'show restores normal order');
  }
  // Preserve both a custom order and separately updated Feed categories.
  await page.evaluate(()=>{localStorage.setItem('fixture-home-layout',JSON.stringify({layout_sections:['events','staff','tasks','menu','cleaning','schedule'],categories:['ai','booking']}));dispatchEvent(new Event('pageshow'));});
  await page.waitForFunction(()=>OMSHomeDisplay.layoutState().sections[0]==='events');
  const custom=await page.evaluate(()=>OMSHomeDisplay.layoutState().sections);
  await card('staff').click();await toggle.click();await menu.waitFor({state:'hidden'});
  await card('staff').click();await toggle.click();await menu.waitFor({state:'hidden'});
  assert.deepEqual(await page.evaluate(()=>OMSHomeDisplay.layoutState().sections),custom);
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('fixture-home-layout')).categories),['ai','booking']);
  // A failed save leaves the current panel in place and offers an inline retry.
  await page.evaluate(()=>{failSave=true;});await card('tasks').click();await toggle.click();
  await menu.locator('[role=status]').filter({hasText:'저장 연결 실패'}).waitFor();assert(await page.locator('#todayOverview').isVisible());
  assert.equal(await toggle.textContent(),'홈화면 상태바 제거');assert(await toggle.isEnabled());
  await page.evaluate(()=>{failSave=false;});await toggle.click();await menu.waitFor({state:'hidden'});assert(await page.locator('#todayOverview').isHidden());
  // Late refresh responses cannot undo a more recent saved toggle.
  await page.evaluate(()=>{holdRead=true;OMSHomeDisplay.refreshLayout();});await page.waitForFunction(()=>pendingReads.length===1);
  await card('tasks').click();await toggle.click();await menu.waitFor({state:'hidden'});assert(await page.locator('#todayOverview').isVisible());
  await page.evaluate(()=>pendingReads.splice(0).forEach(resolve=>resolve()));
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert(await page.locator('#todayOverview').isVisible(),'late hidden response is ignored');
  // An outdated failed refresh must not replace a successful save with a stale error.
  await page.evaluate(()=>{holdRead=true;OMSHomeDisplay.refreshLayout();});await page.waitForFunction(()=>pendingReads.length===1);
  await card('schedule').click();await toggle.click();await menu.waitFor({state:'hidden'});
  await page.evaluate(()=>pendingReads.splice(0).forEach(resolve=>resolve('Outdated refresh failure')));
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await page.evaluate(()=>OMSHomeDisplay.layoutState().error),'');
  // Saving cannot submit twice or redirect the user; other metric menus may still open.
  await page.evaluate(()=>{holdSave=true;});await card('cleaning').click();await toggle.click();await page.waitForFunction(()=>pendingSaves.length===1);
  await card('staff').click();assert(await toggle.isDisabled());assert.equal(await link.getAttribute('href'),'attendance.html');
  await page.evaluate(()=>pendingSaves.splice(0).forEach(resolve=>resolve()));await page.waitForFunction(()=>!OMSHomeDisplay.layoutState().saving);
  assert(await menu.isVisible());assert(await page.locator('#homeCleaning').isHidden());
  await page.mouse.click(10,400);assert(await menu.isHidden(),'outside tap closes menu');
  await card('tasks').focus();await page.keyboard.press('ArrowDown');assert(await menu.isVisible());
  await page.keyboard.press('End');assert(await link.evaluate(e=>e===document.activeElement));await page.keyboard.press('Escape');
  // A numeric summary still opens a menu when every status panel is hidden.
  await page.evaluate(()=>{localStorage.setItem('fixture-home-layout',JSON.stringify({layout_sections:['menu','events'],categories:['booking']}));dispatchEvent(new Event('pageshow'));});
  await page.waitForFunction(()=>OMSHomeDisplay.layoutState().sections.length===2);
  assert.equal(await page.locator('.home-stat:visible').count(),4);
  await page.setViewportSize({width:320,height:844});await card('tasks').click();await menu.screenshot({path:'/tmp/oms-metric-menu-left.png'});await page.keyboard.press('Escape');
  await card('staff').click();await page.screenshot({path:'/tmp/oms-metric-menu-right.png'});await page.keyboard.press('Escape');
  // Only the second action navigates, including the cleaning hash route.
  for(const [key,,,href] of definitions){await boot();await card(key).click();await link.click();await page.waitForURL('https://metric.test/'+href);}
  await boot('staff');await card('tasks').click();assert(await toggle.isDisabled(),'shared owner settings retain their permission boundary');assert(await link.isVisible());
  assert.equal((await page.evaluate(()=>calls.filter(c=>c.p_preferences))).length,0);
  assert.deepEqual(errors,[]);
  console.log('PASS metric menus: four edge-safe nonmodal menus, persisted show/hide, navigation, custom order/categories, failed-save retry, stale refresh, busy state, and staff permissions');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
