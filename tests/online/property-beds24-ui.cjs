const {chromium}=require('playwright'),fs=require('fs'),http=require('http'),path=require('path'),assert=require('node:assert/strict');
(async()=>{
 const server=http.createServer((req,res)=>{const file=path.join(process.cwd(),new URL(req.url,'http://local').pathname);if(!fs.existsSync(file)||fs.statSync(file).isDirectory())return res.writeHead(404).end();res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));});await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[],calls=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
   window.omgTransition={ready(){document.documentElement.classList.remove('omg-booting');}};
   window.OMG_SUPABASE={url:'https://api.test',publishableKey:'fixture'};window.omgSession={require:async()=>({sessionKind:'owner',accessToken:'fixture',propertyId:'p1',ownerId:'owner'})};
   window.HolidaySettings={load:async()=>{},validate(){}};window.OMSAttendanceSettings={reset(){},set(){}};window.omgReminderSettings={mount(){}};window.propertySaves=[];
   window.localRooms={p1:[{name:'기존 객실',rooms:['101']}],p2:[{name:'다른 지점',rooms:['901']}]};
   window.omgSupabase={rpc:async(name,a)=>{const id=a.p_property_id||'p1';if(name==='list_property_shares')return {data:{ok:true,properties:[{property_id:'p1',property_name:'One Minute',is_own:true},{property_id:'p2',property_name:'Seoulnest',permissions:['property_settings','messages']}]}};
    if(name.includes('save_property_settings')){window.propertySaves.push(a);window.localRooms[id]=a.p_room_types;}
    if(name.includes('work_app_config')||name.includes('save_property_settings'))return {data:{ok:true,can_manage:true,property:{property_id:id,name:id==='p1'?'One Minute':'Seoulnest',business_type:'lodging',room_types:window.localRooms[id],custom_report_fields:[]},employees:[]}};
    return {data:{ok:true}};
   }};
  });
  const inventory=[{id:100,name:'One Minute',roomTypes:[{id:10,name:'Double',qty:2,units:[{id:1,name:'101',name2:'테라스 객실'},{id:2,name:'102'}]}]},{id:200,name:'Seoulnest',roomTypes:[{id:20,name:'Twin',qty:1,units:[{id:1,name:'901'}]}]}];
  const states={p1:{connected:false,beds_property_id:null,ai_mode:'automatic'},p2:{connected:true,beds_property_id:200,ai_mode:'approval'}};
  const settings=id=>({ok:true,property_id:id,property_name:id==='p1'?'One Minute':'Seoulnest',properties:states[id].connected?inventory:[],connection_sources:[{id:'p2',name:'Seoulnest'}],...states[id]});
  let failedCode=false,delayP1=false,releaseP1;
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.hostname==='api.test'){
    const q=route.request().postDataJSON();calls.push(q);const id=q.data.property_id;
    if(q.action==='settings'&&id==='p1'&&delayP1){delayP1=false;await new Promise(r=>releaseP1=r);}
    if(q.action==='connect'){if(failedCode)return route.fulfill({status:400,json:{ok:false,message:'초대코드가 만료되었습니다.'}});states[id].connected=true;}
    if(q.action==='reuse_connection')states[id].connected=true;
    if(q.action==='save_settings'){assert.equal(q.data.ai_mode,states[id].ai_mode,'mapping retains the latest AI mode');states[id].beds_property_id=Number(q.data.beds_property_id);}
    if(q.action==='import_rooms')return route.fulfill({json:{ok:true,room_types:inventory.find(p=>p.id===states[id].beds_property_id).roomTypes}});
    return route.fulfill({json:settings(id)});
   }
   const keep=['settings-layout.js','property-fluent.js','property-selector.js','select-picker.js','work-config.js','property-room-import.js','property-beds24.js'];
   if(u.pathname.endsWith('.js')&&!keep.includes(u.pathname.split('/').at(-1))||u.hostname==='cdn.jsdelivr.net')return route.fulfill({body:'',contentType:'text/javascript'});
   return route.continue();
  });
  const base='http://127.0.0.1:'+server.address().port;
  await page.goto(base+'/owner-settings.html');await page.waitForFunction(()=>!document.getElementById('settingsForm').inert);
  assert.deepEqual(errors,[]);assert.equal(calls.length,0,'collapsed connection does not load metadata');
  assert.equal(await page.locator('.shell>.head,.shell>.settings-top,.shell>.back').count(),0,'no duplicate settings heading or back row');
  assert.equal(await page.locator('.settings-group-list>.card').count(),12,'all original settings including data and sharing remain available');
  assert.deepEqual((await page.locator('.property-bottom>a,.property-bottom>button').allTextContents()).map(s=>s.trim()),['홈','캘린더','게스트 대화','직원 메신저','더보기']);
  for(const width of [320,390,768]){
   await page.setViewportSize({width,height:844});
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'grouped settings fit '+width);
   assert(await page.locator('.property-bottom>a,.property-bottom>button').evaluateAll(xs=>xs.every(e=>e.scrollWidth===e.clientWidth&&e.getBoundingClientRect().height>=44)),'five navigation links retain text and touch targets');
   const short=await page.locator('#propertyName').boundingBox();
   await page.locator('#propertyName').fill('One Minute Seoul Extended Property Name '.repeat(2));await page.locator('#propertyName').press('End');
   await page.waitForFunction(()=>document.getElementById('propertyName').scrollLeft>0);
   const long=await page.locator('#propertyName').boundingBox();assert.equal(long.width,short.width,'long names scroll inside a fixed-width input');
   assert(await page.locator('#propertyBasicSettings .property-grid').evaluate(e=>{const boxes=[...e.querySelectorAll('label,input')].map(n=>n.getBoundingClientRect());return boxes.every(r=>Math.abs(r.y+r.height/2-boxes[0].y-boxes[0].height/2)<1)&&e.getBoundingClientRect().height<=40;}),'both labels and inputs stay on one line');
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'long names do not widen the page');
   await page.locator('#propertyName').fill('One Minute');
  }
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:'/tmp/online-property-grouped.png',fullPage:true});
  await page.locator('#propertyMoreButton').click();assert(await page.locator('#propertyMore').isVisible());await page.keyboard.press('Escape');assert(!await page.locator('#propertyMore').isVisible());
  await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
  assert(await page.locator('#saveButton').evaluate(e=>e.getBoundingClientRect().bottom<=document.querySelector('.property-bottom').getBoundingClientRect().top-8),'bottom navigation never covers the final save action');
  const ordinary=await page.evaluate(()=>({header:document.querySelector('.property-header').getBoundingClientRect().height,bottom:document.querySelector('.property-bottom').getBoundingClientRect().height}));
  await page.evaluate(()=>document.documentElement.classList.add('oms-native'));
  const native=await page.evaluate(()=>({header:document.querySelector('.property-header').getBoundingClientRect().height,bottom:document.querySelector('.property-bottom').getBoundingClientRect().height}));
  assert.deepEqual(native,ordinary,'the native app does not add duplicate system-bar gaps');
  await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:'/tmp/online-property-compact-native.png'});
  // Actual safe-area padding can change without changing the content box.
  await page.evaluate(()=>{document.documentElement.style.setProperty('--settings-safe-top','20px');document.documentElement.style.setProperty('--settings-safe-bottom','24px');});
  await page.waitForFunction(()=>Math.abs(parseFloat(document.documentElement.style.getPropertyValue('--property-bottom-height'))-document.querySelector('.property-bottom').getBoundingClientRect().height)<1);
  await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
  assert(await page.locator('#saveButton').evaluate(e=>e.getBoundingClientRect().bottom<=document.querySelector('.property-bottom').getBoundingClientRect().top-8),'native safe area also reserves the whole navigation height');
  await page.evaluate(()=>{document.documentElement.classList.remove('oms-native');document.documentElement.style.removeProperty('--settings-safe-top');document.documentElement.style.removeProperty('--settings-safe-bottom');});
  await page.waitForFunction(()=>Math.abs(parseFloat(document.documentElement.style.getPropertyValue('--property-bottom-height'))-document.querySelector('.property-bottom').getBoundingClientRect().height)<1);
  await page.locator('.contract-business-fields>summary').focus();await page.keyboard.press('Enter');assert(await page.locator('.contract-business-fields').evaluate(e=>e.open));await page.keyboard.press('Enter');
  assert.equal(await page.locator('#propertyLodgingInfo>summary h2').innerText(),'숙소 정보');assert.equal(await page.locator('#lodgingFields>summary h2').innerText(),'객실 정보');
  assert(await page.evaluate(()=>!!(document.getElementById('propertyLodgingInfo').compareDocumentPosition(document.getElementById('lodgingFields'))&Node.DOCUMENT_POSITION_FOLLOWING)));
  await page.locator('#propertyLodgingInfo>summary').click();await page.locator('#propertyBedsControls').waitFor();
  assert(calls.every(x=>x.action==='settings'),'opening connection only reads the OMS cache');assert.equal(await page.locator('#propertyBedsInvite').getAttribute('type'),'password');
  failedCode=true;await page.locator('#propertyBedsInvite').fill('expired-fixture-code');await page.locator('#propertyBedsConnect').click();await page.waitForFunction(()=>document.getElementById('propertyBedsStatus').textContent.includes('만료'));
  assert.equal(await page.locator('#propertyBedsInvite').inputValue(),'','failed exchanges clear the entered code');
  failedCode=false;await page.locator('#propertyBedsInvite').fill('valid-fixture-code');await page.locator('#propertyBedsConnect').click();await page.waitForFunction(()=>document.getElementById('propertyBedsBadge').textContent==='연결됨');assert.equal(await page.locator('#propertyBedsInvite').inputValue(),'');
  assert.equal(await page.evaluate(()=>propertySaves.length),0,'connecting never overwrites report rooms');
  await page.locator('#propertyBedsPropertyPickerButton').click();await page.locator('#propertyBedsPropertyPickerHost input[value="100"]').check();await page.locator('#propertyBedsSave').click();await page.waitForFunction(()=>document.getElementById('propertyBedsProperty').disabled);
  assert.match(await page.locator('#propertyBedsRoomsSummary').innerText(),/1종류 · 2개/);assert.equal(states.p1.ai_mode,'automatic');
  for(const width of [320,390,768]){await page.setViewportSize({width,height:900});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'property overflow '+width);await page.locator('#propertyLodgingInfo').scrollIntoViewIfNeeded();await page.screenshot({path:'/tmp/online-property-beds24-'+width+'.png',fullPage:true});}
  await page.setViewportSize({width:390,height:844});await page.locator('#propertyBedsUseRooms').click();await page.waitForFunction(()=>document.getElementById('bedsRoomImportStatus').textContent.includes('1개 객실'));
  assert.deepEqual(await page.locator('#roomUnits .room-numbers').evaluateAll(xs=>xs.map(x=>x.value)),['101, 102']);assert.equal(await page.evaluate(()=>propertySaves.length),0,'room import remains a reviewable unsaved draft');
  await page.locator('[data-save-scope=lodging]').click();await page.waitForFunction(()=>propertySaves.length===1);assert.deepEqual(await page.evaluate(()=>propertySaves[0].p_rooms),['101','102']);
  await page.locator('#propertySettingsPicker button').click();await page.locator('#propertySettingsPicker input[value=p2]').check();await page.waitForFunction(()=>document.getElementById('propertyBedsPropertyName').textContent==='Seoulnest');assert.equal(await page.locator('#propertyBedsProperty').inputValue(),'200');
  assert.deepEqual(await page.locator('#roomUnits .room-numbers').evaluateAll(xs=>xs.map(x=>x.value)),['901']);
  await page.goto(base+'/owner-settings.html?property_id=p2#propertyLodgingInfo');await page.waitForFunction(()=>!document.getElementById('settingsForm').inert&&document.getElementById('propertyBedsProperty').value==='200');assert.equal(await page.locator('#propertyName').inputValue(),'Seoulnest','deep link preserves selected authorized property');
  // A stale branch response must not replace the currently selected property.
  delayP1=true;await page.evaluate(()=>window.OMSPropertyBeds24.load({token:'fixture',propertyId:'p1'}));await page.waitForTimeout(100);assert(releaseP1);await page.evaluate(()=>window.OMSPropertyBeds24.load({token:'fixture',propertyId:'p2'}));await page.waitForFunction(()=>document.getElementById('propertyBedsProperty').value==='200');releaseP1();await page.waitForTimeout(100);assert.equal(await page.locator('#propertyBedsProperty').inputValue(),'200');assert.equal(await page.locator('#propertySettingsPicker').evaluate(e=>e.inert),false);
  states.p1.connected=false;states.p1.beds_property_id=null;await page.goto(base+'/owner-settings.html#propertyLodgingInfo');await page.locator('#propertyBedsReuseButton').waitFor();const connectsBeforeReuse=calls.filter(x=>x.action==='connect').length;await page.locator('#propertyBedsReuseButton').click();await page.waitForFunction(()=>document.getElementById('propertyBedsBadge').textContent==='연결됨');assert.equal(calls.filter(x=>x.action==='connect').length,connectsBeforeReuse);assert.equal(calls.filter(x=>x.action==='reuse_connection').at(-1).data.source_property_id,'p2');
  assert.deepEqual(errors,[]);assert(!calls.some(q=>/send|sync_|rates_|toggle/.test(q.action)),'moving settings causes no messages, price edits or automation');
  console.log('Property Beds24 UI: lazy cached read, code clearing, mapping with AI mode preservation, import/save separation, existing rooms retained, branch/deep-link isolation and mobile bounds passed');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});


