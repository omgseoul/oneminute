const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const read=f=>fs.readFileSync(f,'utf8');
(async()=>{const browser=await chromium.launch({headless:true,...(process.env.OMS_CHROMIUM_PATH?{executablePath:process.env.OMS_CHROMIUM_PATH}:{})});try{
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  const owner=sessionStorage.getItem('fixture-owner')||'a';
  const session={sessionId:'s-'+owner,sessionKind:'owner',ownerId:owner,propertyId:'p1',accessToken:'test',timezone:'Asia/Seoul'};
  window.omgSession={get:()=>session,require:async()=>session,logout:async()=>{}};
  window.omgWorkConfig={load:async()=>({can_manage:true,property:{name:'One Minute',management_number:1}})};
  window.OMGNative={};window.HomeMessageQueue={update(){},add(){}};window.calls=[];window.pendingWorking=[];window.pendingEvents=[];
  window.properties=[{property_id:'p1',property_name:'One Minute',is_own:true},{property_id:'p2',property_name:'Seoul Nest',permissions:['missions','attendance','messages']},{property_id:'p3',property_name:'Messages Only',permissions:['messages']}];
  localStorage.setItem('oms:home-branches:owner:'+owner+':p1',JSON.stringify(['p2']));
  window.advance=0;const now=Date.now;Date.now=()=>now()+advance;
  window.omgSupabase={rpc:async(name,args={})=>{
   calls.push({name,args});
   if(name==='is_platform_administrator')return{data:true};
   if(name==='list_property_shares')return{data:{ok:true,properties}};
   if(name==='list_shared_missions')return{data:{ok:true,missions:['p1','p1','p2'].filter(id=>properties.some(p=>p.property_id===id)).map((id,i)=>({id:'m'+i,property_id:id,title:id+' task '+i,timing:'today',active:true,target_count:1,completed_count:0}))}};
   if(name==='list_shared_calendar_board')return{data:{ok:true,events:['p1','p2','p2'].filter(id=>args.p_property_ids.includes(id)).map((id,i)=>({id:'e'+i,property_id:id,title:id+' calendar '+i,start_at:new Date().toISOString()}))}};
   if(name==='calendar_event_action')return{data:{ok:true,events:[]}};
   if(name==='home_cleaning_summary')return{data:{ok:true,properties:['p1','p2'].filter(id=>properties.some(p=>p.property_id===id)).map((id,i)=>({id,name:id==='p1'?'One Minute':'Seoul Nest',days:[0,1,2].map(day=>({day:'2026-12-'+(18+day),count:i?5:2}))}))}};
   if(name==='list_working_employees'){
    const ids=args.p_property_ids||['p1'],data={ok:true,own_property_id:'p1',own_property_name:'One Minute',employees:['p1','p2','p2'].filter(id=>ids.includes(id)).map((id,i)=>({employee_id:'w'+i,display_name:id+' staff '+i,property_id:id,property_name:id==='p1'?'One Minute':'Seoul Nest',has_clock_in_report:true}))};
    if(window.holdWorking)return new Promise(resolve=>pendingWorking.push(()=>resolve({data})));return{data};
   }
   if(name==='oms_home_display_v4'){
    const ids=args.p_property_ids||['p1'];const data={ok:true,property_id:'p1',layout_sections:['tasks','schedule','menu','cleaning','events','staff'],branches:properties.filter(p=>p.property_id!=='p3').map(p=>({id:p.property_id,name:p.property_name})),events:['p1','p2'].filter(id=>ids.includes(id)&&properties.some(p=>p.property_id===id)).map(id=>({kind:'checkin',property_id:id,property_name:id,label:id+' event',target:'event',at_time:new Date().toISOString()}))};
    if(window.holdEvents)return new Promise(resolve=>pendingEvents.push(()=>resolve({data})));return{data};
   }
   if(name==='home_message_summary')return{data:{ok:true,can_manage:true,guest_unread:8,staff_unread:4,staff_chat_unread:3,bot_unread:1,report_unread:1,messages_changed:false,revision:'1',messages:[],reports:[]}};
   throw Error('Unexpected RPC '+name);
  }};
 });
 const allowed=new Set(['page-transition.js','worker-tasks.js','home-guest-count.js','home-summary-state.js','home-recovery.js','property-selector.js','home-fluent.js','home-cleaning.js','home-today.js','home-display.js']);
 const html=read('app.html').replace(/<script src="([^"]+)"[^>]*><\/script>/g,(_,url)=>allowed.has(url.split('?')[0])?'<script>'+read(url.split('?')[0])+'</script>':'');
 await page.route('**/*',r=>{const path=new URL(r.request().url()).pathname.slice(1);if(path==='messages.html')return r.fulfill({contentType:'text/html',body:'<h1>Staff inbox</h1>'});if(path==='app.html')return r.fulfill({contentType:'text/html',body:html});if(!path.includes('..')&&fs.existsSync(path)&&fs.statSync(path).isFile())return r.fulfill({path});return r.fulfill({status:204,body:''});});
 const counts=async expected=>page.waitForFunction(expected=>['homeTaskTotal','homeScheduleTotal','homeCleaningTotal','homeWorkingTotal'].map(id=>document.getElementById(id).textContent).join(',')===expected.join(','),expected);
 await page.goto('https://omgworks24.com/app.html');await counts(['3','1','7','1']);
 // Measure the settled page, after the entry transform and font loading finish.
 await page.waitForFunction(()=>document.querySelector('#appShell.ready')&&!document.documentElement.matches('.omg-booting,.omg-revealing,.omg-leaving'));
 await page.evaluate(()=>document.fonts.ready);
 // Match the owner's four-branch cleaning / three-person staff summary on a phone.
 await page.setViewportSize({width:390,height:824});
 await page.evaluate(()=>{
  document.getElementById('todayMissionCount').textContent='13';
  OMSHomeCleaning.render(document.getElementById('homeCleaning'),['One Minute','Omghouse','SeoulNest','lazybear'].map((name,i)=>({id:'p'+(i+1),name,days:[{day:'2026-12-18',count:[0,3,1,0][i]},{day:'2026-12-19',count:[2,1,2,0][i]}]})),true);
  renderWorkingEmployees({own_property_id:'p1',own_property_name:'One Minute',employees:['멍멍','변지훈','신옥재'].map((name,i)=>({employee_id:'fit-'+i,display_name:name,property_id:'p1',property_name:'One Minute',has_clock_in_report:false}))},['p1']);
 });
 for(const scale of [1,1.3]){
  if(scale!==1)await page.evaluate(scale=>{
   const sizes=[...document.querySelectorAll('body *')].filter(e=>!['SCRIPT','STYLE','SVG','PATH'].includes(e.tagName)&&[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())).map(e=>{const style=getComputedStyle(e);return{e,font:parseFloat(style.fontSize),line:style.lineHeight};});
   for(const {e,font,line}of sizes){e.style.fontSize=font*scale+'px';if(line!=='normal')e.style.lineHeight=parseFloat(line)*scale+'px';}
  },scale);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const fit=await page.evaluate(()=>({viewport:innerHeight,scroll:document.documentElement.scrollHeight,staff:document.getElementById('homeStaffDisplay').getBoundingClientRect().toJSON(),bar:document.querySelector('.home-bottom').getBoundingClientRect().toJSON(),buttons:[...document.querySelector('.home-bottom').children].map(e=>e.getBoundingClientRect().height)}));
  await page.screenshot({path:'/tmp/oms-home-summary-fit-'+scale+'.png',fullPage:true});
  assert(fit.scroll<=fit.viewport+1,'the shown owner summary fits without page scrolling: '+JSON.stringify({scale,...fit}));
  assert(fit.staff.bottom+8<=fit.bar.top+1,'the entire staff row clears the bottom navigation');
  assert(fit.bar.height<(scale===1?60:66),'bottom navigation stays compact, with room for enlarged text');assert(fit.buttons.every(height=>height>=44),'navigation buttons retain their touch height');
 }
 // Extra content remains reachable by scrolling; compact layout must not hide overflow.
 await page.evaluate(()=>{const staff=document.getElementById('homeStaffDisplay');for(let i=0;i<6;i++)staff.append(staff.querySelector('.working-grid').cloneNode(true));});
 assert(await page.evaluate(()=>document.documentElement.scrollHeight>innerHeight),'long staff summaries can still scroll');
 await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
 const end=await page.evaluate(()=>({staff:document.getElementById('homeStaffDisplay').getBoundingClientRect().bottom,bar:document.querySelector('.home-bottom').getBoundingClientRect().top}));assert(end.staff+8<=end.bar+1,'the last row remains reachable above the navigation');
 await page.reload();await counts(['3','1','7','1']);

 assert.equal(await page.locator('#homePropertyName').innerText(),'One Minute');
 assert.equal(await page.locator('#homePropertyName button').count(),0,'the property name is plain text');
 assert.equal(await page.evaluate(()=>typeof OMSHomeBranches),'undefined','saved header selection cannot apply a hidden filter');
 // Each section retains its own branch selection; task and schedule choices do not filter each other, cleaning or staff.
 await page.locator('#homeTodayPicker button').click();await page.locator('#homeTodayPicker [data-value="p2"]').check();await counts(['3','1','7','1']);await page.keyboard.press('Escape');
 await page.locator('#homeSchedulePicker button').click();await page.locator('#homeSchedulePicker [data-value="p2"]').check();await counts(['3','3','7','1']);await page.keyboard.press('Escape');
 await page.locator('#homeCleaning button').click();await page.locator('#homeCleaning [data-value="p2"]').uncheck();await counts(['3','3','2','1']);await page.keyboard.press('Escape');
 await page.locator('#workingPropertyPicker button').click();await page.locator('#workingPropertyPicker [data-id="p2"]').check();await counts(['3','3','2','3']);
 // Close a section picker without navigating away.
 await page.locator('#homePropertyName').click();
 assert.equal(await page.locator('#guestMessageCounter').textContent(),'8');assert.equal(await page.locator('#messageCounter').textContent(),'3');
 for(const width of [320,360,390,716]){
  await page.setViewportSize({width,height:844});
  const items=page.locator('.home-bottom>a,.home-bottom>button');
  assert.deepEqual(await items.locator('.oms-nav-label').allTextContents(),['홈','할 일','캘린더','게스트 대화','직원 메신저']);
  const boxes=await items.evaluateAll(xs=>xs.map(e=>({x:e.getBoundingClientRect().x,y:e.getBoundingClientRect().y,width:e.getBoundingClientRect().width,client:e.clientWidth,scroll:e.scrollWidth})));
  assert(boxes.every(b=>b.y===boxes[0].y&&b.client===b.scroll&&b.x>=0&&b.x+b.width<=width),'five navigation items fit on one row');
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow');
  const logo=await page.locator('.home-brand').boundingBox(),name=await page.locator('#homePropertyName').boundingBox();assert(logo.x+logo.width<=name.x,'wider logo does not overlap the property name');
  await page.screenshot({path:'/tmp/oms-home-summary-navigation-'+width+'.png',fullPage:true});
 }
 assert.equal(await page.locator('#homeMoreButton').count(),0);
 assert.equal(await page.locator('#mainMenu a[href="rates.html"]').count(),1);assert.equal(await page.locator('#mainMenu a[href="revenue.html"]').count(),1);
 assert.equal(await page.locator('#mainMenu #missionMenu,#mainMenu #calendarMenu,#mainMenu #guestMessageMenu,#mainMenu #messageMenu').count(),0);
 assert.deepEqual(errors,[]);
 await page.locator('.home-bottom a').filter({hasText:'직원 메신저'}).click();await page.waitForURL('**/messages.html');assert.equal(await page.locator('h1').innerText(),'Staff inbox');
 console.log('PASS home navigation: removed header filter, independent section selections, unchanged message counters, five responsive links and staff inbox navigation');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});

