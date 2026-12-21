const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const files=['app','owner-settings','staff-management','calendar','attendance','mission','messages','guest-messages','online','guest-ai-settings','guest-auto-messages','guest-support-settings','iot-lock-settings','home-display-settings','employee-profile','contracts','task-manager','report','subscription','rates','revenue','platform-admin','staff-chat','guest-chat','pms-calendar'];
(async()=>{const browser=await chromium.launch({headless:true,...(process.env.OMS_CHROMIUM_PATH?{executablePath:process.env.OMS_CHROMIUM_PATH}:{})});try{
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{window.omgSession={get:()=>({sessionKind:'owner'})};});
 await page.route('**/*',r=>{
  const file=new URL(r.request().url()).pathname.slice(1);
  if(file.endsWith('.html')&&fs.existsSync(file))return r.fulfill({contentType:'text/html',body:fs.readFileSync(file,'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,s=>s.includes('src="oms-shell.js')?s:'')});
  if(!file.includes('..')&&fs.existsSync(file)&&fs.statSync(file).isFile())return r.fulfill({path:file});
  return r.fulfill({status:204,body:''});
 });
 for(const file of (process.env.OMS_SHELL_PAGES?.split(",")||files)){
  await page.goto('https://shell.test/'+file+'.html');
  assert(await page.locator('.oms-header,#appShell>.top').isVisible(),file+' header visible before data loads');
  assert(await page.locator('.oms-bottom,.property-bottom,.home-bottom').isVisible(),file+' footer visible before data loads');
  if(file==='app')assert.equal(await page.locator('#appShell').evaluate(el=>getComputedStyle(el).opacity),'1');
  await page.evaluate(()=>{
   document.documentElement.classList.remove('omg-booting');document.getElementById('appShell')?.classList.add('ready');
   document.getElementById('app')?.removeAttribute('hidden');document.body.classList.add('collapsed');
   for(const id of ['aiMessageLink','autoMessageLink','openPayroll','newMission','taskManagerLink'])document.getElementById(id)?.removeAttribute('hidden');
   for(const el of document.querySelectorAll('.oms-header [id*="Picker"],.oms-header #propertyName,.oms-header #autoProperty,.oms-header #rateProperty,.oms-header #revenueProperties')){
    el.innerHTML='<div class="property-picker"><button class="property-picker-button" type="button"><span class="property-picker-name">All</span> ⌄</button></div>';
   }
  });
  const header=page.locator('.oms-header,#appShell>.top'),nav=page.locator('.oms-bottom,.property-bottom,.home-bottom');
  assert.equal(await header.count(),1,file+' has one header');assert.equal(await nav.count(),1,file+' has one footer');
  if(file!=='app')assert((await header.locator('.oms-menu-title').textContent()).trim(),file+' names its menu');
  for(const width of [320,390,768]){
   await page.setViewportSize({width,height:844});
   await page.waitForFunction(()=>!document.querySelector('.oms-content')||Math.abs(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--oms-page-width'))-document.querySelector('.oms-content').getBoundingClientRect().width)<1);
   const box=await header.boundingBox(),bottom=await nav.boundingBox();
   assert.equal(box.height,49.5,file+' header is 10% shorter');
   assert(box.x>=-1&&box.x+box.width<=width+1,file+' header fits');
   assert(Math.abs(bottom.y+bottom.height-844)<1,file+' footer anchors to viewport');
   if(file!=='app')assert(await header.locator('.oms-menu-title').evaluate(el=>{const t=el.getBoundingClientRect(),p=el.parentElement.getBoundingClientRect();return t.width>20&&t.top>=p.top&&t.bottom<=p.bottom;}),file+' title fits');
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),file+' no horizontal overflow at '+width);
   if(file==='calendar')assert.equal(await page.locator('#calendarPropertyPicker .property-picker-name').evaluate(e=>getComputedStyle(e).color),'rgb(255, 255, 255)');
   if(['mission','task-manager'].includes(file)){const f=await page.locator('.oms-floating-actions').boundingBox();assert(f.y+f.height<=bottom.y-16,file+' floating actions clear footer');}
   if(['calendar','messages'].includes(file)){
    const floating=page.locator(file==='calendar'?'.calendar-floating-actions':'.staff-compose-fab');
    if(await floating.count()&&await floating.isVisible()){const f=await floating.boundingBox();assert(f.y+f.height<=bottom.y-8,file+' floating actions clear footer');}
   }
   if(['staff-chat','guest-chat'].includes(file)){const c=await page.locator('.composer').boundingBox();assert(c.y+c.height<=bottom.y+1,file+' composer clears footer');}
   if(width===390&&['app','owner-settings','calendar','attendance','guest-messages','staff-chat','pms-calendar','mission','task-manager'].includes(file))await page.screenshot({path:'/tmp/oms-shell-'+file+'.png'});
  }
  assert.deepEqual(await nav.locator('.oms-nav-label').allTextContents(),['홈','할 일','캘린더','게스트 대화','직원 메신저'],file+' shared navigation order');
  assert.equal(await page.locator('#omsMoreButton,#propertyMoreButton,#homeMoreButton').count(),0,file+' removes More');
  if(file==='mission')assert.equal(await nav.locator('[aria-current="page"]').getAttribute('href'),'mission.html');
  assert.deepEqual(errors,[],file+' no script errors');console.log('PASS shell',file);
 }
 await page.goto('https://shell.test/attendance.html');
 await page.addScriptTag({content:fs.readFileSync('holiday-request.js','utf8')});
 await page.evaluate(()=>{
  document.documentElement.classList.remove('omg-booting');document.getElementById('page').classList.remove('loading');
  window.omgSupabase={rpc:async(name,args)=>{
   if(name!=='holiday_request_action'||args.p_action!=='context')throw Error('unexpected holiday action');
   return {data:{ok:true,employee_id:'staff',today:'2026-12-20',employees:[{id:'staff',name:'근무자'}],settings:{notice_enabled:false}}};
  }};
  HolidayRequest.init({sessionKind:'staff',accessToken:'fixture'});
 });
 const holiday=page.getByRole('button',{name:'휴일신청',exact:true});
 assert.equal(await page.locator('.oms-header #requestHoliday').count(),1,'staff holiday action is inside navy header');
 assert(await page.locator('.attendance-head').isHidden(),'old action row leaves no blank gap');
 for(const width of [320,390,768]){
  await page.setViewportSize({width,height:844});
  const button=await holiday.boundingBox(),bar=await page.locator('.oms-header').boundingBox();
  assert.equal(button.height,28);assert(button.x>=bar.x&&button.x+button.width<=bar.x+bar.width&&button.y>=bar.y&&button.y+button.height<=bar.y+bar.height,'compact action fits inside header');
 }
 await page.setViewportSize({width:390,height:844});
 await page.screenshot({path:'/tmp/oms-staff-attendance-header.png'});
 await holiday.click();await page.locator('#holidayFormDialog[open]').waitFor();
 assert.equal(await page.locator('#holidayDate').inputValue(),'2026-12-20');
 assert.equal(await page.locator('#holidayTargetButton').textContent(),'본인');
 assert.deepEqual(errors,[]);console.log('PASS staff attendance: compact header action opens existing holiday form');
 for(const route of ['calendar.html?app=calendar','mission.html?app=calendar-todo','mission.html?app=todo']){
  await page.goto('https://shell.test/'+route);
  assert.equal(await page.locator('.oms-bottom').count(),0,route+' never creates a footer, including during loading');
  assert.equal(await page.locator('.oms-brand').getAttribute('href'),'calendar.html?app=calendar',route+' stays inside the calendar app');
  await page.evaluate(()=>{document.documentElement.classList.remove('omg-booting');document.querySelector('[data-oms-status]').textContent='불러오는 중…';});
  await page.locator('.oms-status-notices:not([hidden])').waitFor();
  assert.equal(await page.locator('.oms-status-notices').evaluate(el=>getComputedStyle(el).bottom),'8px','standalone notices do not reserve missing navigation space');
 }
 await page.addInitScript(()=>{window.OMSCalendarAndroid={usesNativeSafeArea:()=>true};});
 await page.goto('https://shell.test/task-manager.html');
 assert.equal(await page.locator('.oms-bottom').count(),0,'native calendar bridge keeps linked To do management independent without URL flags');
 console.log('PASS standalone Calendar: no footer during boot, independent navigation, To do routes and bottom notices');
 await page.goto('https://shell.test/guest-chat.html?p=guest-property');assert.equal(await page.locator('.oms-header,.oms-bottom').count(),0,'guest-facing QR chat keeps guest navigation');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1)});

