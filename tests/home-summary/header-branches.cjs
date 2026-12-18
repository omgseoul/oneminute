const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const read=f=>fs.readFileSync(f,'utf8');
(async()=>{const browser=await chromium.launch({headless:true});try{
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  const owner=sessionStorage.getItem('fixture-owner')||'a';
  const session={sessionId:'s-'+owner,sessionKind:'owner',ownerId:owner,propertyId:'p1',accessToken:'test',timezone:'Asia/Seoul'};
  window.omgSession={get:()=>session,require:async()=>session,logout:async()=>{}};
  window.omgWorkConfig={load:async()=>({can_manage:true,property:{name:'One Minute',management_number:1}})};
  window.OMGNative={};window.HomeMessageQueue={update(){},add(){}};window.calls=[];window.pendingWorking=[];window.pendingEvents=[];
  window.properties=[{property_id:'p1',property_name:'One Minute',is_own:true},{property_id:'p2',property_name:'Seoul Nest',permissions:['missions','attendance','messages']},{property_id:'p3',property_name:'Messages Only',permissions:['messages']}];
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
   if(name==='oms_home_display_v3'){
    const ids=args.p_property_ids||['p1'];const data={ok:true,property_id:'p1',layout_sections:['today','menu','cleaning','events','staff'],branches:properties.filter(p=>p.property_id!=='p3').map(p=>({id:p.property_id,name:p.property_name})),events:['p1','p2'].filter(id=>ids.includes(id)&&properties.some(p=>p.property_id===id)).map(id=>({kind:'checkin',property_id:id,property_name:id,label:id+' event',target:'event',at_time:new Date().toISOString()}))};
    if(window.holdEvents)return new Promise(resolve=>pendingEvents.push(()=>resolve({data})));return{data};
   }
   if(name==='home_message_summary')return{data:{ok:true,can_manage:true,guest_unread:8,staff_unread:4,staff_chat_unread:3,bot_unread:1,report_unread:1,messages_changed:false,revision:'1',messages:[],reports:[]}};
   throw Error('Unexpected RPC '+name);
  }};
 });
 const allowed=new Set(['page-transition.js','worker-tasks.js','home-guest-count.js','home-summary-state.js','home-recovery.js','property-selector.js','home-branches.js','home-fluent.js','home-cleaning.js','home-today.js','home-display.js']);
 const html=read('app.html').replace(/<script src="([^"]+)"[^>]*><\/script>/g,(_,url)=>allowed.has(url.split('?')[0])?'<script>'+read(url.split('?')[0])+'</script>':'');
 await page.route('**/*',r=>{const path=new URL(r.request().url()).pathname.slice(1);if(path==='app.html')return r.fulfill({contentType:'text/html',body:html});if(!path.includes('..')&&fs.existsSync(path)&&fs.statSync(path).isFile())return r.fulfill({path});return r.fulfill({status:204,body:''});});
 const go=async()=>{await page.goto('https://omgworks24.com/app.html');await page.locator('#homePropertyName [data-value="p2"]').waitFor({state:'attached'});};
 const counts=async expected=>page.waitForFunction(expected=>['homeTaskTotal','homeScheduleTotal','homeCleaningTotal','homeWorkingTotal'].map(id=>document.getElementById(id).textContent).join(',')===expected.join(','),expected);
 const header=page.locator('#homePropertyName button').first(),panel=page.locator('#homePropertyName .property-picker-panel');
 const pick=async(id,checked)=>{if(!await panel.isVisible())await header.click();await panel.locator('[data-value="'+id+'"]').setChecked(checked);};
 await go();await counts(['2','1','2','1']);assert.equal(await page.locator('.home-heading').count(),0);
 await pick('p2',true);await counts(['3','3','7','3']);assert(await panel.isVisible(),'multi-selection stays open');assert.match(await header.innerText(),/2개 지점/);
 await pick('p1',false);await counts(['1','2','5','2']);assert.match(await header.innerText(),/Seoul Nest/);
 await page.keyboard.press('Escape');await go();await counts(['1','2','5','2']);assert.equal(await panel.locator('[data-value="p2"]').isChecked(),true,'selection survives reload');
 // A selection made inside a section updates the header and all other widgets.
 await page.locator('#homeTodayPicker button').click();await page.locator('#homeTodayPicker [data-value="p1"]').check();await counts(['3','3','7','3']);assert.equal(await panel.locator('[data-value="p1"]').isChecked(),true);
 await page.keyboard.press('Escape');await header.click();await panel.locator('[data-all]').check();await panel.locator('[data-all]').uncheck();await counts(['0','0','0','0']);
 assert.equal(await page.locator('#homeCleaning .home-cleaning-count').count(),0);assert.equal(await page.locator('#homeEventsList a').count(),0);
 assert(!(await page.evaluate(()=>calls.some(c=>c.name==='list_working_employees'&&Array.isArray(c.args.p_property_ids)&&!c.args.p_property_ids.length))),'no empty selection request can fall back to all staff');
 await pick('p3',true);await counts(['0','0','0','0']);assert.equal(await page.locator('#homeTodayPicker [data-value="p3"]').count(),0,'missions permission is still required');assert.equal(await page.locator('#workingPropertyPicker [data-id="p3"]').count(),0,'attendance permission is still required');
 // A slow response for p1 cannot paint over a newer p2 selection.
 await pick('p3',false);await counts(['0','0','0','0']);
 await page.evaluate(()=>{holdWorking=true;holdEvents=true;});await pick('p1',true);await page.waitForFunction(()=>pendingWorking.length&&pendingEvents.length);
 await page.evaluate(()=>{holdWorking=false;holdEvents=false;});await pick('p2',true);await pick('p1',false);
 await page.evaluate(()=>{pendingWorking.splice(0).forEach(resolve=>resolve());pendingEvents.splice(0).forEach(resolve=>resolve());});await counts(['1','2','5','2']);await page.waitForFunction(()=>document.getElementById('homeEventsList').textContent.includes('p2 event'));
 assert(!(await page.locator('#workingGrid').textContent()).includes('p1 staff'));assert(!(await page.locator('#homeEventsList').textContent()).includes('p1 event'));
 // Header selections never change message counters or the inbox's own filters.
 assert.equal(await page.locator('#guestMessageCounter').textContent(),'8');assert.equal(await page.locator('#messageCounter').textContent(),'3');
 for(const width of [320,360,390,716]){
  await page.setViewportSize({width,height:844});if(!await panel.isVisible())await header.click();
  const box=await panel.boundingBox();assert(box.x>=8&&box.x+box.width<=width-8&&box.y>=0&&box.y+box.height<=844,'header dropdown fits viewport');
  const top=await page.locator('#appShell>.top').boundingBox(),summary=await page.locator('.home-metrics').boundingBox();assert.equal(summary.y-top.y-top.height,14);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow');
  const letters=await page.locator('.home-brand>span').evaluateAll(xs=>xs.map(e=>({top:e.getBoundingClientRect().top,bottom:e.getBoundingClientRect().bottom,font:getComputedStyle(e).fontSize})));assert.deepEqual(letters[0],letters[1],'O and MS share the same size and baseline');
  assert.match(await page.locator('.home-logo-o').evaluate(e=>getComputedStyle(e).backgroundImage),/conic-gradient/);
  await page.screenshot({path:'/tmp/oms-home-summary-header-'+width+'.png',fullPage:true});await page.keyboard.press('Escape');
 }
 await page.evaluate(()=>{properties=properties.filter(p=>p.property_id!=='p2');advance+=61000;dispatchEvent(new Event('focus'));});await page.waitForFunction(()=>!document.querySelector('#homePropertyName [data-value="p2"]'));await counts(['0','0','0','0']);
 await page.evaluate(()=>sessionStorage.setItem('fixture-owner','b'));await go();await counts(['2','1','2','1']);assert.equal(await panel.locator('[data-value="p1"]').isChecked(),true,'other accounts do not inherit a branch choice');
 // A non-manager sees only their own branch and cannot activate global owner filtering.
 await page.evaluate(()=>OMSHomeBranches.mount({can_manage:false,property:{name:'Own staff branch'}},{sessionKind:'staff',employeeId:'w',propertyId:'p1'}));
 assert.equal(await panel.locator('[data-value]').count(),1);assert.equal(await page.evaluate(()=>OMSHomeBranches.ids({sessionKind:'staff',employeeId:'w',propertyId:'p1'})),null);
 assert.deepEqual(errors,[]);console.log('PASS header branch selection: all summaries, scope permissions, empty selection, reload/account isolation, stale reply protection, responsive popup and logo alignment');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
