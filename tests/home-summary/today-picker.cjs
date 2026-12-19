const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const read=f=>fs.readFileSync(f,'utf8');
(async()=>{const browser=await chromium.launch({headless:true});try{
 const page=await browser.newPage({viewport:{width:360,height:850},isMobile:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  window.setInterval=()=>1;
  window.session={sessionKind:sessionStorage.getItem('staff')?'employee':'owner',ownerId:sessionStorage.getItem('owner')||'a',employeeId:'staff',propertyId:'p1',accessToken:'test',timezone:'Asia/Seoul'};
  window.properties=[{property_id:'p1',property_name:'One Minute',is_own:true},{property_id:'p2',property_name:'Seoul Nest',permissions:['missions']},{property_id:'p3',property_name:'Hidden',permissions:['messages']}];
  window.calls=[];window.pending=[];window.advance=0;const now=Date.now;Date.now=()=>now()+advance;
  window.omgSupabase={rpc:async(name,args)=>{calls.push({name,args});
   if(name==='oms_home_display_v4')return{data:{ok:true,layout_sections:['tasks','schedule','menu','cleaning','events','staff'],events:[],branches:[]}};
   if(name==='list_property_shares')return{data:{ok:true,properties}};
   if(name==='list_shared_missions'||name==='list_missions')return{data:{ok:true,missions:properties.map(p=>({id:'task-'+p.property_id,title:p.property_name+' 업무',timing:'today',active:true,property_id:p.property_id,property_name:p.property_name,is_own_property:!!p.is_own}))}};
   if(name==='list_shared_calendar_board'||name==='calendar_event_action'){
    const ids=args.p_property_ids||['p1'];const data={ok:true,events:ids.map(id=>({id:'event-'+id,title:properties.find(p=>p.property_id===id)?.property_name+' 일정',property_id:id,property_name:properties.find(p=>p.property_id===id)?.property_name,start_at:new Date().toISOString()}))};
    if(window.holdCalendar)return new Promise(resolve=>pending.push(()=>resolve({data})));return{data};
   }
   throw Error('Unexpected RPC '+name);
  }};
  window.OMSHomeSnapshot={read:()=>null,write(){},day:()=>''};
 });
 const app=read('app.html'),html=app.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'');
 await page.route('**/*',r=>{const f=new URL(r.request().url()).pathname.slice(1);if(f==='app.html')return r.fulfill({contentType:'text/html',body:html});if(!f.includes('..')&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({path:f});return r.fulfill({status:204,body:''});});
 const boot=async()=>{
  await page.goto('https://omgworks24.com/app.html');await page.evaluate(()=>{document.documentElement.classList.remove('omg-booting');document.getElementById('appShell').classList.add('ready');});
  for(const f of ['worker-tasks.js','property-selector.js','home-display.js','home-cleaning.js','home-today.js'])await page.addScriptTag({content:read(f)});
  await page.addScriptTag({content:app.slice(app.indexOf('function escapeWorking('),app.indexOf('(async () => {'))});
  await page.evaluate(async()=>{
   window.loadError=null;window.done=0;
   window.refreshToday=()=>loadTodayOverview(session).then(()=>{done++;},e=>{loadError=e.message;});
   if(session.sessionKind==='owner')await OMSHomeDisplay.mount(session);
   OMSHomeToday.mount(session,refreshToday,'One Minute');await refreshToday();
   document.querySelector('#homeEventsDisplay').hidden=false;
   const eventPicker=omgPropertySelector.mountMulti({host:document.getElementById('homeEventPicker'),items:[{value:'p1',label:'One Minute'}],title:'Event 지점'});OMSHomeDisplay.keepPickerInView(eventPicker);
   OMSHomeCleaning.render(document.getElementById('homeCleaning'),[{id:'p1',name:'One Minute',days:[{day:'2026-12-03',count:2}]}],true);
  });
 };
 const btn=page.locator('#homeTodayPicker button'),panel=page.locator('#homeTodayPicker .property-picker-panel'),items=page.locator('#todayOverviewItems');
 const scheduleBtn=page.locator('#homeSchedulePicker button'),schedulePanel=page.locator('#homeSchedulePicker .property-picker-panel'),schedule=page.locator('#homeScheduleItems');
 const waitText=(text,id='todayOverviewItems')=>page.waitForFunction(({text,id})=>document.getElementById(id).textContent.includes(text),{text,id});
 await boot();assert.equal(await btn.getAttribute('aria-label'),'할 일 지점 선택');assert.equal(await scheduleBtn.getAttribute('aria-label'),'일정 지점 선택');
 assert.equal(await btn.locator('svg').count(),1);assert.equal(await btn.locator('rect').count(),0,'checklist has no clipboard frame');
 assert((await items.textContent()).includes('One Minute 업무'));assert(!(await items.textContent()).includes('One Minute 일정'));
 assert((await schedule.textContent()).includes('One Minute 일정'));assert(!(await schedule.textContent()).includes('One Minute 업무'));assert.equal(await schedule.getAttribute('data-schedule-count'),'1');
 // Count-driven height is independent of saved layout visibility and preserves typography.
 for(const width of [320,390,412])for(const scale of [1,1.3,1.5]){
  await page.setViewportSize({width,height:850});await page.evaluate(scale=>document.documentElement.style.webkitTextSizeAdjust=scale*100+'%',scale);
  for(const count of [2,1,0,1,5]){
   await page.evaluate(count=>renderTodayItems(['task','event'].flatMap(kind=>Array.from({length:count},(_,i)=>({kind,title:kind==='task'?'냉장고 점검 '+i:'탭댄스 '+i,late:kind==='task'&&i===0,property_id:'p1'}))),session),count);
   const cards=await page.evaluate(()=>['todayOverview','homeSchedule'].map(id=>{
    const card=document.getElementById(id),icon=card.querySelector('button'),row=card.querySelector('.today-overview-item'),list=card.querySelector('.today-overview-items');
    return {height:card.getBoundingClientRect().height,icon:icon.getBoundingClientRect().height,glyph:icon.querySelector('svg').getBoundingClientRect().height,padding:parseFloat(getComputedStyle(card).paddingTop),list:list.clientHeight,scroll:list.scrollHeight,font:row&&parseFloat(getComputedStyle(row).fontSize),row:row&&row.getBoundingClientRect().height,labels:card.querySelectorAll('.today-overview-item > span').length};
   }));
   for(const card of cards){
    assert.equal(card.labels,count,'each row starts with its task/schedule label');
    if(count===0){assert.equal(card.height,0,'empty summaries occupy no space');continue;}
    assert.equal(card.icon,30);assert.equal(card.glyph,20,'icon size is unchanged');assert(Math.abs(card.font-12*scale)<.05,'content font is unchanged: '+JSON.stringify({width,scale,count,card}));assert.equal(card.row,26);
    if(count===1){assert.equal(card.height,38,'icon height with modest vertical breathing room');assert.equal(card.padding,3);assert.equal(card.list,30);assert.equal(card.scroll,30,'one row has no scrollbar');}
    else {assert(Math.abs(card.height-65.4)<.05,'multiple items retain the previous height');assert.equal(card.list,52);if(count>2)assert(card.scroll>52,'extra items remain scrollable');}
   }
   if(count===1){
    for(const [id,pickerId] of [['todayOverview','homeTodayPicker'],['homeSchedule','homeSchedulePicker']]){
     const geometry=()=>page.evaluate(id=>{const card=document.getElementById(id),list=card.querySelector('.today-overview-items'),after=card.nextElementSibling;return {height:card.getBoundingClientRect().height,list:list.getBoundingClientRect().height,after:after?.getBoundingClientRect().top};},id);
     const before=await geometry();await page.locator('#'+pickerId+' button').click();
     assert.deepEqual(await geometry(),before,'opening a branch picker cannot add a blank row or move later cards');
     if(width===390&&scale===1&&id==='homeSchedule')await page.screenshot({path:'/tmp/oms-home-summary-picker-single-open.png',fullPage:true});
     await page.keyboard.press('Escape');assert.deepEqual(await geometry(),before,'closing keeps the same single-row geometry');
    }
   }
   if(width===390&&scale===1&&count===1)await page.screenshot({path:'/tmp/oms-home-summary-adaptive-one.png',fullPage:true});
  }
 }
 await page.evaluate(()=>{document.documentElement.style.removeProperty('-webkit-text-size-adjust');document.getElementById('todayOverview').hidden=true;renderTodayItems([{kind:'task',title:'설정에서 숨긴 할 일',property_id:'p1'}],session);});
 assert(await page.locator('#todayOverview').isHidden(),'refresh cannot override an explicit hidden preference');
 await page.evaluate(async()=>{document.getElementById('todayOverview').hidden=false;await refreshToday();});await page.setViewportSize({width:360,height:850});
 // Choosing a branch must keep the old row height until new counts arrive.
 await scheduleBtn.click();assert.equal((await page.locator('#homeSchedule').boundingBox()).height,38);
 await page.evaluate(()=>{holdCalendar=true;});await schedulePanel.locator('[data-value="p2"]').check();await page.waitForFunction(()=>pending.length===1);
 assert.equal((await page.locator('#homeSchedule').boundingBox()).height,38,'loading a selection does not add a blank row');
 assert.equal((await schedule.locator('.today-overview-empty').boundingBox()).height,26,'single-row loading text stays inside the card');
 await page.evaluate(()=>{holdCalendar=false;pending.splice(0).forEach(resolve=>resolve());});await waitText('Seoul Nest 일정','homeScheduleItems');
 assert(Math.abs((await page.locator('#homeSchedule').boundingBox()).height-65.4)<.05,'real additional items may expand the card');
 await page.waitForFunction(()=>{const button=document.querySelector('#homeSchedulePicker button').getBoundingClientRect(),panel=document.querySelector('#homeSchedulePicker .property-picker-panel').getBoundingClientRect();return Math.abs(panel.top-button.bottom-4)<1;});
 await schedulePanel.locator('[data-value="p2"]').uncheck();await page.waitForFunction(()=>document.getElementById('homeScheduleItems').dataset.scheduleCount==='1');
 assert.equal((await page.locator('#homeSchedule').boundingBox()).height,38,'returning to one item stays compact while open');
 await schedulePanel.locator('[data-value="p1"]').uncheck();await waitText('선택한 지점이 없습니다.','homeScheduleItems');
 assert.equal((await page.locator('#homeSchedule').boundingBox()).height,38,'a temporary empty choice preserves the picker anchor height');
 await schedulePanel.locator('[data-value="p1"]').check();await waitText('One Minute 일정','homeScheduleItems');await page.keyboard.press('Escape');
 await btn.click();assert.equal(await panel.locator('[data-value]').count(),2,'missions permission is required');
 await panel.locator('[data-value="p2"]').check();await waitText('Seoul Nest 업무');assert(await panel.isVisible());assert(!(await schedule.textContent()).includes('Seoul Nest'),'task selection does not change schedule');
 await panel.locator('[data-value="p1"]').uncheck();await waitText('Seoul Nest 업무');assert(!(await items.textContent()).includes('One Minute'));assert.equal(await items.locator('.oms-mission-property').count(),1);
 await page.keyboard.press('Escape');await scheduleBtn.click();await schedulePanel.locator('[data-value="p2"]').check();await waitText('Seoul Nest 일정','homeScheduleItems');assert.equal(await schedule.getAttribute('data-schedule-count'),'2');assert(!(await items.textContent()).includes('One Minute 업무'),'schedule selection does not change tasks');
 await schedulePanel.locator('[data-all]').uncheck();await waitText('선택한 지점이 없습니다.','homeScheduleItems');assert.equal(await schedule.getAttribute('data-schedule-count'),'0');
 const before=await page.evaluate(()=>calls.filter(c=>c.name==='list_shared_calendar_board').length);
 await page.evaluate(()=>refreshToday());assert.equal(await page.evaluate(()=>calls.filter(c=>c.name==='list_shared_calendar_board').length),before,'empty schedule does not fetch all branches');
 assert((await items.textContent()).includes('Seoul Nest 업무'));
 assert(await schedulePanel.isVisible(),'empty selection keeps the open picker usable');
 await schedulePanel.locator('[data-value="p1"]').check();await waitText('One Minute 일정','homeScheduleItems');await page.keyboard.press('Escape');
 await boot();assert((await items.textContent()).includes('Seoul Nest 업무'));assert((await schedule.textContent()).includes('One Minute 일정'),'both selections survive reload independently');
 await btn.click();await panel.locator('[data-value="p2"]').uncheck();await waitText('선택한 지점이 없습니다.');assert(await panel.isVisible(),'can reselect a branch before closing an empty picker');
 await page.keyboard.press('Escape');assert(await page.locator('#todayOverview').isHidden());
 // A later update with new visible items brings the summary back without changing saved layout.
 await page.evaluate(()=>{localStorage.setItem('oms:home-today-branches:owner:a:p1:tasks',JSON.stringify(['p2']));});await boot();

 // An old response must not replace either panel after a newly selected branch.
 await page.evaluate(()=>{holdCalendar=true;refreshToday();});await page.waitForFunction(()=>pending.length===1);
 await btn.click();await page.evaluate(()=>{holdCalendar=false;});await panel.locator('[data-all]').check();await waitText('One Minute 업무');await page.evaluate(()=>pending.splice(0).forEach(resolve=>resolve()));await page.waitForTimeout(30);assert((await items.textContent()).includes('One Minute 업무'));
 for(const width of [320,360,412]){
  await page.setViewportSize({width,height:850});if(!await panel.isVisible())await btn.click();
  const box=await panel.boundingBox();assert(box.x>=8&&box.x+box.width<=width-8&&box.y>=0&&box.y+box.height<=850);
  const circles=await page.evaluate(()=>['#homeTodayPicker button','#homeCleaning .home-cleaning-icon','#homeEventPicker button','#homeSchedulePicker button'].map(s=>{const b=document.querySelector(s).getBoundingClientRect();return {width:b.width,height:b.height,x:b.x};}));
  for(const control of circles){assert.equal(control.width,30);assert.equal(control.height,30);}
  assert.deepEqual(circles[0],circles[2]);assert.deepEqual(circles[0],circles[3]);assert.deepEqual(circles[1],circles[0],'all section controls share the same size and left column');
  await page.screenshot({path:`/tmp/oms-home-summary-today-picker-${width}.png`});await page.keyboard.press('Escape');assert(await panel.isHidden());
 }
 await btn.click();await page.locator('#homeEventPicker button').click();assert(await panel.isHidden(),'other icon closes only the dropdown');assert((await items.textContent()).includes('Seoul Nest 업무'));
 await page.evaluate(()=>{properties=properties.filter(p=>p.property_id!=='p2');advance+=61000;});await page.evaluate(()=>refreshToday());assert.equal(await panel.locator('[data-value="p2"]').count(),0);assert(!(await items.textContent()).includes('Seoul Nest'),'revoked branch disappears');
 await page.evaluate(()=>sessionStorage.setItem('owner','b'));await boot();assert((await items.textContent()).includes('One Minute 업무'));assert(!(await items.textContent()).includes('Seoul Nest 업무'),'accounts have separate saved choices');
 await page.evaluate(()=>sessionStorage.setItem('staff','yes'));await boot();await btn.click();assert.equal(await panel.locator('[data-value]').count(),1,'staff stays within their existing task/calendar scope');
 assert.equal(await page.evaluate(()=>loadError),null);assert.deepEqual(errors,[]);console.log('PASS adaptive 0/1/2+ summaries and Today branch picker: authorized options, calendar and To do scope, empty selection, persistence, account isolation, stale requests, revocation and mobile matching circles');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});

