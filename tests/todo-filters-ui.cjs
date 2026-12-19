const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{const browser=await chromium.launch({headless:true});
for(const width of [320,360,412]){
 const page=await browser.newPage({viewport:{width,height:850}});await page.route('https://oms.test/**',r=>r.fulfill({body:'',contentType:'text/html'}));await page.goto('https://oms.test/mission.html');
 const html=fs.readFileSync('mission.html','utf8');await page.setContent(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<link\b[^>]*>/g,''));
 await page.addStyleTag({path:'top-layout.css'});await page.addStyleTag({path:'home-link.css'});
 await page.addStyleTag({path:'mission-property.css'});await page.addStyleTag({path:'mission-safe-area.css'});
 for(const file of ['worker-tasks.js','property-selector.js','select-picker.js'])await page.addScriptTag({path:file});
 await page.addStyleTag({path:'oms-shell.css'});await page.addScriptTag({path:'oms-shell.js'});
 await page.evaluate(()=>{window.calls=[];window.fixture=[{id:'admin',private_owner_id:'owner',kind:'task',title:'관리자 사업',property_id:'a'},{id:'personal',private_owner_id:'owner',task_scope:'personal',kind:'task',title:'내 개인 항목',property_id:'b'},{id:'staff',title:'직원 업무',property_id:'a'}];window.omgSupabase={rpc:async(name,args)=>{calls.push([name,args]);return{data:name==='calendar_private_items_action'?{ok:true,items:fixture.filter(x=>x.private_owner_id)}:{ok:true,missions:fixture.filter(x=>!x.private_owner_id),employees:[]}};}};});
 const script=[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]).filter(Boolean).at(-1).split('(async()=>{session=')[0];
 await page.addScriptTag({content:script+`;session={ownerId:'owner',propertyId:'a',sessionKind:'owner',accessToken:'test'};config={employees:[]};isOwner=true;propertyControl=omgPropertySelector.mountStatic({properties:[{property_id:'a',property_name:'서울네스트 아주긴 지점명',is_own:true},{property_id:'b',property_name:'원미닛'},{property_id:'c',property_name:'오엠지하우스'}],host:document.getElementById('missionPropertyPicker'),permission:'missions',alwaysShow:true,allLabel:'전체',defaultSelection:'all',onChange:async ids=>{selectedPropertyIds=ids;await loadMissions();}});selectedPropertyIds=propertyControl.selectedIds();initTaskFilters();missions=fixture;render();window.testEval=s=>eval(s);`});
 const filterPositions=()=>page.locator('.mission-filters').evaluate(el=>[...el.children].filter(x=>!x.hidden).map(x=>({x:x.offsetLeft,width:x.offsetWidth})));
 assert.equal(await page.locator('#taskRoleFilter button').textContent(),'모두');
 assert.equal(await page.locator('#missionPropertyPicker button').textContent(),'전체');
 const initialWidth=await page.locator('#missionPropertyPicker button').evaluate(el=>el.getBoundingClientRect().width);
 await page.locator('#missionPropertyPicker button').click();
 await page.locator('#missionPropertyPicker input[data-id=c]').uncheck();
 assert.equal(await page.locator('#missionPropertyPicker .property-picker-extra').textContent(),'+1');
 const branch=await page.locator('#missionPropertyPicker button').evaluate(el=>{
  const name=el.querySelector('.property-picker-name'),count=el.querySelector('.property-picker-extra');
  return {width:el.getBoundingClientRect().width,truncated:name.scrollWidth>name.clientWidth,countInside:count.getBoundingClientRect().right<=el.getBoundingClientRect().right};
 });
 assert.equal(branch.width,initialWidth);assert(branch.truncated);assert(branch.countInside);
 const panel=await page.locator('#missionPropertyPicker .property-picker-panel').boundingBox();
 assert(panel.x>=0&&panel.x+panel.width<=width,'branch popover fits viewport');
 await page.screenshot({path:`/tmp/todo-filter-branches-${width}.png`});
 await page.locator('#missionPropertyPicker input[data-all]').check();
 assert.equal(await page.locator('#missionPropertyPicker button').textContent(),'전체');
 await page.locator('#missionPropertyPicker button').click();
 const styles=await page.locator('.mission-filters .property-picker-button').evaluateAll(els=>els.map(el=>({border:getComputedStyle(el).borderTopWidth,background:getComputedStyle(el).backgroundColor,height:el.getBoundingClientRect().height})));
 assert(styles.every(s=>s.border==='0px'&&s.background==='rgba(255, 255, 255, 0.13)'&&s.height===32),'navy header filter style '+JSON.stringify(styles));
 assert.equal(await page.locator('.oms-header .mission-filters').count(),1);
 assert(await page.locator('.mission-filters .property-picker-button').evaluateAll(es=>es.every(e=>getComputedStyle(e).color==='rgb(255, 255, 255)')));
 const beforePersonal=await filterPositions();
 assert.equal(await page.locator('.mission').count(),2);
 await page.locator('#taskScopePickerHost button').click();await page.locator('#taskScopePickerHost input[value=personal]').check();await page.waitForFunction(()=>document.querySelector('.mission h3')?.textContent==='내 개인 항목');assert.equal(await page.locator('#taskScopePickerHost input:checked').count(),1);
 assert(await page.locator('#missionPropertyPicker button').isDisabled());assert(await page.locator('#taskRoleFilter').isVisible());assert(await page.locator('#taskRoleFilter button').isDisabled());assert.deepEqual(await filterPositions(),beforePersonal,'personal mode keeps filter positions');assert.equal(await page.locator('.mission').count(),1);
 await page.locator('#taskScopePickerHost button').click();await page.locator('#taskScopePickerHost input[value=business]').check();await page.waitForFunction(()=>document.querySelectorAll('.mission').length===2);
 assert(!(await page.locator('#missionPropertyPicker button').isDisabled()));assert(!(await page.locator('#taskRoleFilter button').isDisabled()));
 await page.locator('#taskRoleFilter button').click();await page.locator('#taskRoleFilter input[data-value=staff]').uncheck();assert.equal(await page.locator('.mission').count(),1);assert.equal(await page.locator('.mission h3').textContent(),'관리자 사업');assert.equal(await page.locator('#taskRoleFilter button').textContent(),'관리자');
 await page.locator('#taskRoleFilter input[data-value=admin]').uncheck();assert.equal(await page.locator('.mission').count(),0);
 await page.locator('#taskRoleFilter input[data-value=staff]').check();assert.equal(await page.locator('.mission h3').textContent(),'직원 업무');assert.equal(await page.locator('#taskRoleFilter button').textContent(),'직원');
 await page.locator('#taskRoleFilter button').click();
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow '+width);
 const row=await page.locator('.mission-filters').evaluate(el=>[...el.children].filter(x=>!x.hidden).map(x=>({top:x.getBoundingClientRect().top,bottom:x.getBoundingClientRect().bottom,right:x.getBoundingClientRect().right})));
 assert(row.every(x=>Math.abs(x.top-row[0].top)<3&&x.right<=width),'one compact header line '+JSON.stringify(row));
 await page.screenshot({path:`/tmp/todo-business-${width}.png`});
 const baseTop=await page.locator('.top').evaluate(el=>el.getBoundingClientRect().top);
 for(const [kind,native] of [['browser',null],['oms',null],['calendar-legacy',{}],['calendar-native',{native:true}],['calendar-bridge-error',{throws:true}]]){
  await page.evaluate(value=>{
   document.documentElement.classList.remove('native-safe-area','calendar-legacy-safe-area');
   delete window.OMSCalendarAndroid;delete window.OMGNative;
   if(value)window.OMSCalendarAndroid={usesNativeSafeArea:value.throws?()=>{throw Error('old bridge');}:value.native?()=>true:undefined};
  },native);
  if(kind==='oms')await page.evaluate(()=>window.OMGNative={});
  await page.addScriptTag({path:'mission-safe-area.js'});
  const top=await page.locator('.top').evaluate(el=>el.getBoundingClientRect().top);
  assert.equal(Math.round(top-baseTop),kind==='calendar-legacy'||kind==='calendar-bridge-error'?40:0,kind+' safe area '+width);
  if(kind==='calendar-legacy')await page.screenshot({path:`/tmp/todo-calendar-safe-${width}.png`});
 }
 await page.evaluate(()=>document.documentElement.classList.remove('native-safe-area','calendar-legacy-safe-area'));

 await page.evaluate(()=>{window.targetSelection=null;window.OMSTargetPicker={load:async()=>({people:[{employee_id:'worker-b',property_id:'b'}],properties:[{id:'a'},{id:'b'}]}),mount:()=>({setValue:v=>window.targetSelection=v,destroy(){},groups:()=>[]})};});
 await page.evaluate(()=>testEval("selectedPropertyIds=['b'];todoScope='business';todoRoles=['staff'];openEditor()"));
 assert.deepEqual(await page.evaluate(()=>targetSelection),['all:b'],'new staff task follows selected branch');
 await page.locator('#editorOverlay [data-close=editorOverlay]').click();
 await page.evaluate(()=>testEval("todoScope='personal';openEditor()"));
 assert.equal(await page.locator('#taskEditorScope').inputValue(),'personal');assert(await page.locator('#targetBox').isHidden());
 await page.fill('#missionTitle','개인 저장 테스트');await page.locator('#saveMission').click();await page.waitForFunction(()=>calls.some(([name,args])=>name==='calendar_private_items_action'&&args.p_action==='save'));
 const saved=await page.evaluate(()=>calls.find(([name,args])=>name==='calendar_private_items_action'&&args.p_action==='save')[1].p_item);
 assert.equal(saved.task_scope,'personal');assert(!saved.property_id);assert.equal(saved.kind,'task');
 await page.close();
}
await browser.close();console.log('PASS compact 320/360/412px filters, personal filters remain visible and disabled, Calendar legacy/native safe-area isolation, multiselect roles and no overflow');})().catch(e=>{console.error(e);process.exitCode=1});
