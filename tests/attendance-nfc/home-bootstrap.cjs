// Execute app.html's actual startup script; helpers alone cannot catch broken wiring.
const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const read=file=>fs.readFileSync(file,'utf8');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.OMS_CHROMIUM_PATH?{executablePath:process.env.OMS_CHROMIUM_PATH}:{})});
 try{
  for(const scenario of ['nfc','tagged','reported','first_login','owner','owner_permission_denied','owner_permission_rejected','owner_permission_stalled','owner_platform']){
   const page=await browser.newPage({viewport:{width:360,height:850}}),errors=[];
   page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error'&&message.text().includes('Home initialization failed'))errors.push(message.text());});
   await page.addInitScript(scenario=>{
    const owner=scenario.startsWith('owner');
    const session={sessionKind:owner?'owner':'staff',employeeName:'테스트 근무자',employeeId:'worker-a',ownerId:owner?'owner-a':null,propertyId:'property-a',accessToken:'fixture',status:'working',timezone:'Asia/Seoul'};
    window.omgSession={require:async()=>session,get:()=>session,logout:async()=>{}};
    window.omgWorkConfig={load:async()=>({can_manage:owner,property:{name:'테스트 지점',property_id:'property-a',management_number:1}})};
    const picker={selectedIds:()=>['property-a']};window.omgPropertySelector={mount:async()=>picker,mountStatic:()=>picker};
    window.GuestSupport={call:async()=>({rooms:[]})};window.OMGNative={};window.rpcCalls=[];window.tagged=['tagged','reported'].includes(scenario);
    window.omgSupabase={rpc:async(name,args)=>{
     rpcCalls.push(name);
     if(name==='attendance_nfc_entry')return {data:{ok:true,basis:scenario==='first_login'?'first_login':'nfc',status:'working',entry_at:tagged?'2026-10-24T00:00:00Z':null,nfc_entries:tagged?[{id:'entry',recorded_at:'2026-10-24T00:00:00Z'}]:[],checkin_report_at:scenario==='reported'?'2026-10-24T00:01:00Z':null}};
     if(name==='attendance_nfc_select')return {data:{ok:true,basis:'nfc',status:'working',selected_entry_id:args.p_entry_id,entry_at:'2026-10-24T00:00:00Z'}};
     if(name==='is_platform_administrator'){
      if(scenario==='owner_permission_denied')return {data:null,error:{code:'42501',message:'permission denied for function is_platform_administrator'}};
      if(scenario==='owner_permission_rejected')throw Error('Network unavailable');
      if(scenario==='owner_permission_stalled')return new Promise(()=>{});
      return {data:scenario==='owner_platform'};
     }
     if(name==='oms_home_display_v4')return {data:{ok:true,property_id:'property-a',layout_sections:['staff','menu','cleaning','tasks','schedule','events'],...(owner?{sections:['events','staff'],today_visible:true,categories:['booking'],branches:[{id:'property-a',name:'테스트 지점'}],events:[]}:{})}};
     if(name==='home_cleaning_summary')return {data:{ok:true,properties:(owner?['One Minute','Omghouse','Seoulnest','lazybear']:['One Minute']).map((name,index)=>({id:'property-'+index,name,days:[0,1,2].map(i=>({day:'2026-11-'+(15+i),count:3+i+index}))}))}};
     if(name==='list_working_employees')return {data:{ok:true,own_property_id:'property-a',own_property_name:'테스트 지점',employees:[{employee_id:'worker-b',display_name:'동료',property_id:'property-a',property_name:'테스트 지점'}]}};
     if(name==='home_message_summary')return {data:{ok:true,can_manage:owner,messages_changed:true,revision:'v1',messages:[{message_id:'s1'},{message_id:'s2'}],guest_unread:0,staff_unread:2,staff_chat_unread:2,bot_unread:0,report_unread:0,reports:[]}};
     if(name==='guest_message_summary')return {data:{ok:true,unread:0}};
     if(name==='work_report_inbox')return {data:{ok:true,unread_count:0,reports:[]}};
     if(name==='list_property_shares')return {data:{ok:true,properties:[{property_id:'property-a',property_name:'테스트 지점',is_own:true}]}};
     if(['list_missions','list_shared_missions'].includes(name))return {data:{ok:true,missions:[]}};
     if(name==='calendar_event_action')return {data:{ok:true,events:[]}};
     throw Error('Unexpected RPC '+name);
    }};
   },scenario);
   const scripts=new Set(['page-transition.js','attendance-nfc.js','attendance-flow.js','worker-tasks.js','home-guest-count.js','home-summary-state.js','home-recovery.js','home-cleaning.js','property-selector.js','home-display.js','home-fluent.js']);
   const html=read(process.env.HOME_TEST_HTML||'app.html').replace(/<script src="([^"]+)"[^>]*><\/script>/g,(_,url)=>scripts.has(url.split('?')[0])?'<script>'+read(url.split('?')[0])+'</script>':'');
   await page.route('**/*',route=>{
    const url=new URL(route.request().url()),file=url.pathname.slice(1);
    if(file==='app.html')return route.fulfill({contentType:'text/html',body:html});
    if(file==='report.html')return route.fulfill({contentType:'text/html',body:'<h1>출근보고 페이지</h1>'});
    if(!file.includes('..')&&fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({path:file});
    return route.fulfill({status:204,body:''});
   });
   await page.goto('https://omgworks24.com/app.html');
   await page.waitForFunction(()=>document.querySelector('#appShell.ready'));
   await page.waitForFunction(()=>document.getElementById('homeStaffDisplay').style.order==='0');
   assert.deepEqual(await page.locator('#homeSections > :not([hidden])').evaluateAll(nodes=>nodes.filter(n=>['homeStaffDisplay','mainMenu','homeCleaning','todayOverview','homeSchedule','homeEventsDisplay'].includes(n.id)).map(n=>n.id)),['homeStaffDisplay','mainMenu','homeCleaning','todayOverview','homeSchedule',...(scenario.startsWith('owner')?['homeEventsDisplay']:[])],scenario+' applies administrator order during real startup');
   assert.deepEqual(errors,[],scenario+' must finish actual Home initialization');
    if(['owner','reported'].includes(scenario)){
     const expected=scenario==='owner'?6:4,rows=scenario==='owner'?3:2;
     await page.waitForFunction(expected=>[...document.querySelectorAll('#mainMenu .card')].filter(e=>e.getBoundingClientRect().width>0&&getComputedStyle(e).visibility==='visible').length===expected,expected);
     const cells=await page.locator('#mainMenu .card:visible').evaluateAll(els=>els.map(e=>({id:e.id,label:e.innerText,y:e.getBoundingClientRect().top})));
     assert.equal(cells.length,expected);assert.equal(new Set(cells.map(e=>Math.round(e.y))).size,rows);assert((await page.locator('#mainMenu').boundingBox()).height<300);
     assert.equal(await page.locator('#ratesManagement').isVisible(),scenario==='owner');assert.equal(await page.locator('#revenueManagement').isVisible(),scenario==='owner');
     assert.deepEqual(await page.locator('.home-bottom [data-nav-key]').evaluateAll(els=>els.map(e=>e.dataset.navKey)),['home','tasks','calendar','chat','staff']);
     await page.screenshot({path:'/tmp/online-home-compact-'+scenario+'.png'});
    }
   await page.waitForFunction(()=>document.querySelector('#todayOverviewItems').textContent.includes('오늘 할 일이 없습니다.')&&document.querySelector('#homeScheduleItems').textContent.includes('오늘 일정이 없습니다.')&&document.querySelector('#workingGrid').textContent.includes('동료')&&document.querySelector('#messageCounter').textContent==='2');
   assert.equal(await page.locator('#mainMenu').evaluate(el=>el.inert),false);assert.equal(await page.locator('#emergencyQuick').count(),0);await page.locator('#homeCleaning a').first().waitFor();assert.equal(await page.locator('#homeCleaning a').count(),scenario.startsWith('owner')?8:3);assert((await page.locator('#homeCleaning a').first().getAttribute('href')).includes('#cleaning?property='));assert(await page.locator('#workingGrid #workingPropertyPicker button').isVisible());assert.equal(await page.locator('#workingHeading').isVisible(),false);
   if(scenario.startsWith('owner')){
    assert.equal(await page.locator('#onlineManagement').isVisible(),true);
    assert.equal(await page.locator('#todayMissionCount').textContent(),'0');
    assert.equal(await page.locator('#platformAdminQuick').isVisible(),scenario==='owner_platform');
    assert.equal(await page.locator('#workingHeading').textContent(),'근무중');
    if(scenario==='owner'){
     await page.evaluate(()=>{document.getElementById('workingPropertyPicker').replaceChildren();omgPropertySelector.mountStatic({host:document.getElementById('workingPropertyPicker'),permission:'messages',properties:[{property_id:'home',property_name:'One Minute',is_own:true},{property_id:'empty',property_name:'Empty House'}],defaultSelection:'all',alwaysShow:true});renderWorkingEmployees({own_property_id:'home',own_property_name:'One Minute',employees:[]},['empty']);});
     assert(await page.locator('#workingGrid #workingPropertyPicker button').isVisible(),'empty remote branch keeps filter reachable');assert((await page.locator('#workingGrid').innerText()).includes('Empty House'));
     for(const width of [320,360,412]){
      await page.setViewportSize({width,height:850});
      for(const size of [5,6]){
       await page.evaluate(size=>OMSHomeCleaning.render(document.getElementById('homeCleaning'),['One Minute','Omghouse','Seoulnest','lazybear','New House','Sixth'].slice(0,size).map((name,i)=>({id:'p'+i,name,days:[0,1,2].map(n=>({day:'2026-11-'+(15+n),count:i+n+1}))})),true),size);
       assert.equal(await page.locator('.home-cleaning-grid small').count(),5);assert.equal(await page.locator('#homeCleaning .home-cleaning-count').count(),10);assert.equal(await page.locator('.home-cleaning-more').count(),size>5?1:0);
       assert(await page.locator('#homeCleaning').evaluate(e=>e.scrollWidth<=e.clientWidth),'five branches fit without scrolling');
       if(size>5){assert.equal(await page.locator('.home-cleaning-more').getAttribute('href'),'online.html#cleaning');await page.waitForFunction(()=>{const e=document.querySelector('.home-cleaning-more');if(!e)return false;const r=e.getBoundingClientRect(),g=document.querySelector('.home-cleaning-grid').getBoundingClientRect(),icon=document.querySelector('#homeCleaning .home-cleaning-icon').getBoundingClientRect(),card=document.getElementById('homeCleaning').getBoundingClientRect();return Math.abs(card.height-66)<.1&&r.top>=icon.bottom-.5&&r.bottom<=card.bottom+.5&&r.right<=g.left+.5;}).catch(async error=>{console.error('Cleaning layout',await page.evaluate(()=>Object.fromEntries(['#homeCleaning','.home-cleaning-more','.home-cleaning-grid','#homeCleaning .home-cleaning-icon'].map(s=>[s,document.querySelector(s)?.getBoundingClientRect().toJSON()]))));throw error;});}
       if(width===360)await page.screenshot({path:'/tmp/online-home-compact-'+size+'.png'});
      }
     }

    }
    if(scenario==='owner_permission_denied')await page.screenshot({path:'/tmp/oms-home-permission-recovery.png'});
   }
   if(!scenario.startsWith('owner')){
    assert.equal(await page.locator('.attendance-progress-label').count(),0);
    assert.equal(await page.locator('#myInfoQuick').isVisible(),true);assert.equal(await page.locator('#staffWorkStatus').isVisible(),true);
    assert((await page.locator('#workingHeading').textContent()).endsWith(scenario==='reported'?' 근무중':' 로그인'));
   }
   if(scenario==='nfc'){
    assert.equal(await page.locator('.attendance-progress .is-current,.attendance-progress .is-done').count(),0);
    await page.locator('#reportMenu a').first().click();await page.locator('dialog[open]').waitFor();
    await page.waitForTimeout(1800);assert(page.url().endsWith('/app.html'));
    await page.getByRole('button',{name:'확인',exact:true}).click();await page.waitForTimeout(1800);assert(page.url().endsWith('/app.html'));assert.equal(await page.locator('dialog[open]').count(),0);
    assert.equal(await page.getByRole('button',{name:'무시하고 메뉴보기',exact:true}).count(),0);await page.evaluate(()=>tagged=true);await page.locator('#reportMenu a').first().click();await page.waitForURL('**/report.html?type=clock_in');
   }
   assert.deepEqual(errors,[],scenario);console.log('PASS actual Home bootstrap: '+scenario);await page.close();
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});


