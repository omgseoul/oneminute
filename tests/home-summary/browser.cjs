const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const read=f=>fs.readFileSync(f,'utf8');
(async()=>{const browser=await chromium.launch({headless:true,...(process.env.OMS_CHROMIUM_PATH?{executablePath:process.env.OMS_CHROMIUM_PATH}:{})});try{
 const page=await browser.newPage({viewport:{width:360,height:850}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  const changed=sessionStorage.getItem('fixture-account')==='other',isStaff=sessionStorage.getItem('fixture-staff')==='yes';
  const session={sessionId:changed?'login-b':'login-a',sessionKind:isStaff?'staff':'owner',employeeId:isStaff?'worker-a':null,ownerId:changed?'owner-b':'owner-a',propertyId:'property-a',accessToken:'fixture',timezone:'Asia/Seoul'};
  window.omgSession={require:async()=>session,get:()=>session,logout:async()=>{}};
  window.omgWorkConfig={load:async()=>({can_manage:!isStaff,property:{management_number:1,name:'테스트 지점'}})};
  window.omgPropertySelector={mount:()=>new Promise(()=>{})}; // Slow optional picker must not hold up summaries.
  window.OMSAttendanceNfc={mountWorker:async()=>({refresh:async()=>{}})};window.OMSAttendanceFlow={renderHeading(){},bindCheckin(){},dialog(){}};
  window.OMGNative={};window.HomeMessageQueue={update(){},add(){}};window.rpcCalls=[];window.pending=[];
  const value=name=>{
   const updated=sessionStorage.getItem('fixture-updated')==='yes';
   if(name==='home_message_summary')return{ok:true,can_manage:true,guest_unread:updated?0:1,staff_unread:updated?2:4,staff_chat_unread:updated?2:3,bot_unread:updated?0:1,report_unread:updated?0:1,messages_changed:true,revision:'v1',messages:[],reports:[]};
   if(name==='work_report_inbox')return{ok:true,unread_count:updated?0:1,reports:[]};
   if(name==='list_property_shares')return{ok:true,properties:[{property_id:'property-a',is_own:true}]};
   if(name==='list_missions')return {ok:true,missions:[]};
   if(name==='list_shared_missions')return{ok:true,missions:updated?[]:[{id:'task-a',title:'오늘 업무 <img src=x>',timing:'today',active:true,target_count:1,completed_count:0}]};
   if(name==='calendar_event_action')return{ok:true,events:[]};
   if(name==='guest_message_summary')return{ok:true,unread:updated?0:1,messenger_unread:2};
   throw Error('Unexpected RPC '+name);
  };
  const request=name=>{rpcCalls.push(name);if(name==='is_platform_administrator')return Promise.resolve({data:false});const finish=()=>name==='guest'?value(name):{data:value(name)};if(sessionStorage.getItem('fixture-hold')==='yes')return new Promise((resolve,reject)=>pending.push({name,resolve:()=>resolve(finish()),reject}));return Promise.resolve(finish());};
  window.omgSupabase={rpc:request};window.GuestSupport={call:()=>request('guest')};
  window.readySnapshot=null;
  new MutationObserver(()=>{if(!readySnapshot&&document.querySelector('#appShell.ready'))window.readySnapshot={message:document.querySelector('#messageCounter').textContent,display:document.querySelector('#messageCounter').style.display,mission:document.querySelector('#todayMissionCount').textContent,today:document.querySelector('#todayOverviewItems').textContent};}).observe(document,{subtree:true,attributes:true,attributeFilter:['class']});
 });
 const allowed=new Set(['page-transition.js','worker-tasks.js','home-guest-count.js','home-summary-state.js','home-recovery.js','home-fluent.js']);
 const html=read('app.html').replace(/<script src="([^"]+)"[^>]*><\/script>/g,(_,url)=>allowed.has(url.split('?')[0])?'<script>'+read(url.split('?')[0])+'</script>':'');
 await page.route('**/*',route=>{const file=new URL(route.request().url()).pathname.slice(1);if(file==='app.html')return route.fulfill({contentType:'text/html',body:html});if(file==='away.html')return route.fulfill({contentType:'text/html',body:'<p>세부 메뉴</p>'});if(!file.includes('..')&&fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({path:file});return route.fulfill({status:204,body:''});});
 const home='https://omgworks24.com/app.html';
 await page.goto(home);await page.waitForFunction(()=>document.querySelector('#messageCounter').textContent==='3'&&document.querySelector('.today-overview-item'));
 assert.equal(await page.locator('#botMessageCounter').textContent(),'Bot 1');assert.equal(await page.locator('#homeScheduleTotal').textContent(),'0');
 assert.equal(await page.locator('#todayMissionCount').textContent(),'1');assert.equal(await page.locator('#todayOverviewItems img').count(),0);
 assert(await page.evaluate(()=>rpcCalls.indexOf('calendar_event_action')<rpcCalls.indexOf('list_shared_missions')),'calendar and missions start concurrently');
 await page.evaluate(()=>sessionStorage.setItem('fixture-hold','yes'));await page.goto('https://omgworks24.com/away.html');await page.goto(home);await page.waitForFunction(()=>readySnapshot);
 assert.equal(await page.locator('#botMessageCounter').textContent(),'Bot 1');
 let ready=await page.evaluate(()=>readySnapshot);assert.equal(ready.message,'3');assert.equal(ready.display,'grid');assert.equal(ready.mission,'1');assert(ready.today.includes('오늘 업무'),'snapshot must be visible on the first revealed frame');
 await page.evaluate(()=>{for(let i=0;i<4;i++){dispatchEvent(new Event('focus'));document.dispatchEvent(new Event('visibilitychange'));dispatchEvent(new Event('pageshow'));}});
 assert.equal(await page.evaluate(()=>rpcCalls.filter(x=>x==='home_message_summary').length),1);
 assert.equal(await page.evaluate(()=>rpcCalls.filter(x=>x==='calendar_event_action').length),1);
 await page.evaluate(()=>sessionStorage.setItem('fixture-updated','yes'));
 for(let i=0;i<4;i++){await page.evaluate(()=>pending.splice(0).forEach(p=>p.resolve()));await page.waitForTimeout(30);}
 await page.waitForFunction(()=>document.querySelector('#messageCounter').textContent==='2'&&document.querySelector('#todayMissionCount').textContent==='0'&&document.querySelector('#todayOverviewItems').textContent.includes('없습니다'));
 assert.equal(await page.locator('#botMessageCounter').isVisible(),false);
 await page.screenshot({path:'/tmp/oms-home-summary-updated.png'});
 await page.reload();await page.waitForFunction(()=>readySnapshot);ready=await page.evaluate(()=>readySnapshot);assert.equal(ready.message,'2');assert.equal(ready.mission,'0');
 await page.evaluate(()=>pending.splice(0).forEach(p=>p.reject(Error('offline'))));await page.waitForTimeout(50);assert.equal(await page.locator('#messageCounter').textContent(),'2');assert.equal(await page.locator('#todayMissionCount').textContent(),'0');
 await page.evaluate(()=>sessionStorage.setItem('fixture-account','other'));await page.reload();await page.waitForFunction(()=>readySnapshot);ready=await page.evaluate(()=>readySnapshot);assert.equal(ready.mission,'—');assert(ready.today.includes('불러오는 중'));assert.notEqual(ready.display,'grid');
 // The ready snapshot precedes the entry transition's animation frame.
 await page.locator('#messageMenu').waitFor({state:'visible'});
 await page.addStyleTag({content:'*,*::before,*::after{animation:none!important;transition:none!important}'});
 await page.evaluate(async()=>{await document.fonts.ready;await Promise.all(document.getAnimations().map(animation=>animation.finished.catch(()=>{})));});
 for(const width of [320,360,390,412]){
  await page.setViewportSize({width,height:850});
  for(const fontScale of [1,1.3]){
   // Larger glyphs reproduce the narrow fixed-height badge failure seen in mobile WebView.
   await page.evaluate(scale=>document.querySelectorAll('.message-counter').forEach(e=>e.style.fontSize=((e.id==='botMessageCounter'?9:10)*scale)+'px'),fontScale);
   for(const [staff,bot] of [[3,1],[24,24],[99,99],[120,150],[0,1],[2,0],[0,0]]){
    await page.evaluate(([staff,bot])=>{renderStaffMessageCounts(staff,bot);const guest=document.getElementById('guestMessageCounter');guest.textContent=staff>99?'99+':String(staff);guest.style.display=staff?'grid':'none';},[staff,bot]);
    assert.equal(await page.locator('#messageCounter').isVisible(),staff>0);
    assert.equal(await page.locator('#botMessageCounter').isVisible(),bot>0);
    const state=await page.evaluate(()=>{
     const rect=s=>document.querySelector(s).getBoundingClientRect().toJSON();
     const badges=[...document.querySelectorAll('.message-counter')].filter(e=>getComputedStyle(e).display!=='none').map(e=>{const range=document.createRange();range.selectNodeContents(e);const style=getComputedStyle(e);return{id:e.id,box:e.getBoundingClientRect().toJSON(),text:range.getBoundingClientRect().toJSON(),card:e.closest('a').getBoundingClientRect().toJSON(),background:style.backgroundColor,color:style.color};});
     return {card:rect('#messageMenu'),guestCard:rect('#guestMessageMenu'),label:rect('#messageMenu .oms-nav-label'),stack:rect('#messageMenu .message-counters'),red:rect('#messageCounter'),blue:rect('#botMessageCounter'),badges};
    });
    assert.equal(state.card.height,state.guestCard.height);
    if(staff||bot)assert(state.stack.right<=state.card.right+.5&&state.stack.left>=state.card.left-.5,'stack stays inside its tab '+JSON.stringify({width,fontScale,staff,bot,state}));
    if(staff&&bot){assert(state.red.bottom+2<=state.blue.top+.1,'red above blue with a gap');assert.equal(state.red.right,state.blue.right);}
    for(const badge of state.badges){
     assert(badge.box.top>=badge.card.top&&badge.box.bottom<=badge.card.bottom,'badge stays inside navigation');
     assert(badge.box.bottom<=state.label.top,'badge never overlaps the label');
     assert(badge.text.top>=badge.box.top-.5&&badge.text.bottom<=badge.box.bottom+.5,'full numeral height stays inside pill '+JSON.stringify({width,fontScale,staff,bot,badge}));
     assert(badge.text.left>=badge.box.left-.5&&badge.text.right<=badge.box.right+.5,'24 and 99+ fit without clipping');
     assert.equal(badge.color,'rgb(255, 255, 255)');
     assert.equal(badge.background,badge.id==='botMessageCounter'?'rgb(36, 109, 204)':'rgb(220, 66, 66)');
    }
   }
   await page.evaluate(()=>{renderStaffMessageCounts(24,120);const guest=document.getElementById('guestMessageCounter');guest.textContent='24';guest.style.display='grid';});
   await page.screenshot({path:`/tmp/oms-home-summary-bot-${width}-${fontScale}.png`});
  }
 }
 await page.evaluate(()=>{sessionStorage.setItem('fixture-staff','yes');sessionStorage.removeItem('fixture-hold');});await page.reload();await page.locator('#appShell.ready').waitFor();
 assert.equal(await page.locator('#ratesManagement').isVisible(),false);assert.equal(await page.locator('#revenueManagement').isVisible(),false);assert.equal(await page.locator('#reportMenu').isVisible(),true);assert.equal(await page.locator('.home-bottom>a').count(),5);
 assert.deepEqual(errors,[]);console.log('PASS actual Home: immediate cached first frame after submenu, independent requests, unchanged values on network failure, zero updates, event deduplication and account isolation');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
