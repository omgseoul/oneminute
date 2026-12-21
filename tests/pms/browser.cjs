const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const root=path.resolve(__dirname,'../..');const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
(async()=>{const server=http.createServer((req,res)=>{const file=path.join(root,new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root)||!fs.existsSync(file)){res.writeHead(404);return res.end()}res.setHeader('Content-Type',mime[path.extname(file)]||'text/plain');res.end(fs.readFileSync(file))});await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;const browser=await chromium.launch({headless:true});let role='owner',manage=true;const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[],remote=[];page.on('pageerror',e=>errors.push(e.message));await page.clock.install({time:new Date('2026-12-17T05:00:00Z')});await page.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin!==origin){remote.push(u.href);return route.fulfill({contentType:'text/javascript',body:''})}if(u.pathname==='/supabase-client.js')return route.fulfill({contentType:'text/javascript',body:`window.omgSupabase={rpc:async()=>({data:{ok:true,properties:[{property_id:'demo-property',is_own:true,property_name:'본지점'},...['A','B'].map(id=>({property_id:id,property_name:id,permissions:['calendar']}))]}})};window.omgSession={require:async()=>({sessionKind:'${role}',ownerId:'demo-admin',propertyId:'demo-property',accessToken:'test',timezone:'Asia/Seoul'})};`});if(u.pathname==='/work-config.js')return route.fulfill({contentType:'text/javascript',body:`window.omgWorkConfig={load:async()=>({can_manage:${manage}})};`});if(u.pathname==='/app.html')return route.fulfill({contentType:'text/html',body:'<p>OMS home</p>'});return route.continue()});const ready=async()=>{await page.waitForSelector('.booking');await page.evaluate(()=>document.fonts.ready);await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))};const go=async()=>{await page.goto(origin+'/pms-calendar.html');await ready()};const shot=async n=>{if(process.env.PMS_SHOTS){fs.mkdirSync(process.env.PMS_SHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.PMS_SHOTS,n+'.png')})}};
try{await go();assert.equal(await page.locator('.day').first().getAttribute('title'),'2026.12.17 Today');assert.equal(await page.locator('.type-row').count(),0);await page.locator('#displaySettings').click();await page.locator('#showPrice').check();await page.locator('#showMultiplier').check();await page.locator('[data-channel=booking]').click();await page.locator('.palette button[value="#4b9fc1"]').click();await page.locator('#settingsDialog button[value=save]').click();await page.waitForSelector('[data-metric=price]');assert.equal(await page.locator('[data-metric]').count(),8);await page.reload();await ready();await page.waitForSelector('[data-metric=price]');await page.locator('#displaySettings').click();await page.locator('#showPrice').uncheck();await page.keyboard.press('Escape');assert.equal(await page.locator('[data-metric=price]').count(),4);await shot('PMS_PC');
assert.equal(await page.locator('.grid-head .metric-row,.booking .channel').count(),0);
assert.equal(await page.locator('.branch-title').count(),0);
const picker=page.locator('.brand .property-picker-button');
await picker.click();
for(const i of [2,1,0])await page.locator('#branchPicker input[data-id]').nth(i).click();
assert.deepEqual(await page.locator('#branchPicker [data-order]').evaluateAll(rows=>rows.map(el=>el.dataset.order)),['2','1']);
await shot('PMS_Picker');
await page.reload();await ready();
assert.deepEqual(await page.locator('.branch-title').allTextContents(),['B','A']);await picker.click();
await page.locator('#branchPicker [data-all]').click();
assert.equal(await page.locator('.metric-row').count(),24);
await page.locator('#branchPicker [data-all]').click();
await picker.click();
assert.equal(await page.locator('.branch-title').count(),0);
const blank=page.locator('[data-room="102"] .cell').nth(2);
await blank.hover();await page.mouse.down();await page.waitForTimeout(570);await page.mouse.up();
await page.locator('#newName').fill('테스트');
await shot('PMS_Create');
await page.locator('#stayForm button').click();
await go();assert.equal(await page.locator('.booking').filter({hasText:'테스트'}).count(),1);
await page.locator('#resetDemo').click();

const b=page.locator('[data-id="demo-10"]');await b.click({button:'right'});await page.locator('#statusMenuButton').hover();await page.locator('[data-status=VIP]').click();assert.match(await b.getAttribute('aria-label'),/VIP/);await page.waitForTimeout(400);await b.click();assert.equal(await page.locator('#reservationDialog').evaluate(e=>e.open),true);assert.ok((await page.locator('#reservationDialog').evaluate(node=>node.getBoundingClientRect().toJSON())).width<700);assert.equal(await page.locator('#reservationCard [role=tab]').count(),2);
assert.equal(await page.locator('#chatTab').count(),0);
await shot('Reservation'+page.viewportSize().width);
await page.locator('#lockTab').click();
assert.ok(await page.locator('#openThread').isVisible());
await page.locator('#infoTab').click();
await page.locator('#openThread').click();
assert.match(page.url(),/#thread\/demo-\d+\?property=demo-property/);
assert.ok(await page.locator('#reservationBody').isHidden());
await shot('Chat'+page.viewportSize().width);
await page.locator('#summaryRow').click();
assert.ok(await page.locator('#infoPanel').isVisible());
assert.ok(await page.locator('#openThread').isHidden());
await page.locator('#summaryRow').click();
assert.equal(await page.locator('#reservationDialog').evaluate(el=>el.scrollWidth>el.clientWidth),false);
assert.equal(await page.locator('#reservationActions').count(),0);
assert.equal(await page.locator('#chatLog div').count(),1);
await page.locator('#chatText').fill('테스트 <b>');
await page.locator('#chatForm button').click();
assert.equal(await page.locator('#chatLog div').last().textContent(),'테스트 <b>');
await page.locator('#calendarBack').click();
await page.locator('#infoPanel').waitFor({state:'visible'});
await page.locator('#openThread').click();
assert.equal(await page.locator('#chatLog div').count(),2);
await page.locator('#closeReservation').click();await page.waitForFunction(()=>!document.getElementById('reservationDialog').open);
await page.locator('[data-id="demo-9"]').click();
await page.locator('#openThread').click();
assert.equal(await page.locator('#chatLog div').count(),1);
await page.goBack();
await page.locator('#infoPanel').waitFor({state:'visible'});
await page.locator('#sendDemoPin').click();
await page.locator('#openThread').click();
assert.match(await page.locator('#chatLog div').last().textContent(),/모의 발송/);
await page.locator('#closeReservation').click();
await page.locator('#reservationDialog').waitFor({state:'hidden'});
await b.click({button:'right'});await page.locator('#armMove').click();const source=await b.evaluate(node=>node.getBoundingClientRect().toJSON()),target=await page.locator('.room-row[data-room="102"]').evaluate(node=>node.getBoundingClientRect().toJSON()),before=await b.getAttribute('aria-label');await page.mouse.move(source.x+20,source.y+source.height/2);await page.mouse.down();await page.mouse.move(source.x+130,target.y+target.height/2,{steps:12});await page.waitForTimeout(100);await page.mouse.up();assert.equal(await b.locator('xpath=ancestor::div[@data-room]').getAttribute('data-room'),'102');assert.equal(await page.locator('.move-armed').count(),0);assert.equal((await b.getAttribute('aria-label')).split(',').slice(1).join(','),before.split(',').slice(1).join(','));await page.reload();await ready();assert.equal(await b.locator('xpath=ancestor::div[@data-room]').getAttribute('data-room'),'102');
const confirmType=page.locator('#typeChange');
assert.equal(await confirmType.isVisible(),false);
const dest=page.locator('.room-row[data-room="102"]');
async function moveTo102(id){
 const el=page.locator('[data-id="demo-'+id+'"]');
 await el.click({button:'right'});
 await page.locator('#armMove').click();
 const a=await el.evaluate(node=>node.getBoundingClientRect().toJSON()),z=await dest.evaluate(node=>node.getBoundingClientRect().toJSON());
 await page.mouse.move(a.x+15,a.y+a.height/2);
 await page.mouse.down();
 await page.mouse.move(a.x+15,z.y+z.height/2,{steps:10});
 await page.waitForTimeout(100);
 await page.mouse.up();
}
const baseHeight=await dest.evaluate(row=>row.getBoundingClientRect().height);
assert.ok(Math.abs(baseHeight-29.16)<.05);
assert.ok(Math.abs((await b.evaluate(node=>node.getBoundingClientRect().toJSON())).height-21.06)<.05);
await moveTo102(473);
assert.ok(await confirmType.isVisible());
assert.match(await page.locator('#moveFrom').innerText(),/Single · 201호/);
assert.match(await page.locator('#moveTo').innerText(),/Mini single · 102호/);
await shot('ConfirmType');
await confirmType.locator('[value=cancel]').click();
assert.equal(await dest.locator('[data-id="demo-473"]').count(),0);
await moveTo102(473);
await confirmType.locator('[value=confirm]').click();
await dest.locator('[data-id="demo-473"]').waitFor();
assert.ok(Math.abs(await dest.evaluate(row=>row.getBoundingClientRect().height)-baseHeight*2)<.06);
await moveTo102(590);
await confirmType.locator('[value=confirm]').click();
await dest.locator('[data-id="demo-590"]').waitFor();
await moveTo102(358);
assert.equal(await dest.locator('[data-id="demo-358"]').count(),0);
await go();
assert.ok(Math.abs(await dest.evaluate(row=>row.getBoundingClientRect().height)-baseHeight*3)<.06);
const positions=await Promise.all([10,473,590].map(id=>dest.locator('[data-id="demo-'+id+'"]').evaluate(node=>node.getBoundingClientRect().toJSON())));
assert.equal(new Set(positions.map(p=>p.y)).size,3);
await page.locator('#month').click();await page.locator('#today').click();assert.equal(await page.locator('.day').first().getAttribute('title'),'2026.12.17 Today');await page.locator('#week').click();await page.locator('#menu').click();await shot('PMS_PC_MenuHidden');await page.setViewportSize({width:390,height:844});await page.waitForTimeout(150);await shot('PMS_Mobile');
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<.05,actual+' vs '+expected);
near((await page.locator('.day').first().evaluate(node=>node.getBoundingClientRect().toJSON())).width,(await page.locator('#viewport').evaluate(el=>el.clientWidth)-52)/7);
near((await page.locator('.corner').first().evaluate(node=>node.getBoundingClientRect().toJSON())).width,52);
near((await page.locator('.room-row').first().evaluate(node=>node.getBoundingClientRect().toJSON())).height,32.4);
near(await page.locator('.booking .name').first().evaluate(el=>parseFloat(getComputedStyle(el).fontSize)),9.9275);
assert.equal(await page.locator('#menuGuest').count(),0);
near((await page.locator('.booking').first().evaluate(node=>node.getBoundingClientRect().toJSON())).height,25.11);
await page.locator('#month').click();
near((await page.locator('.day').first().evaluate(node=>node.getBoundingClientRect().toJSON())).width,(await page.locator('#viewport').evaluate(el=>el.clientWidth)-52)/7);
await shot('CompactMonth');
assert.ok(await page.locator('.room-row').evaluateAll(rows=>rows.every(row=>{
 const center=el=>{const r=el.getBoundingClientRect();return r.y+r.height/2};
 const label=row.querySelector('.room-label span');
 return Math.abs(center(label)-center(row))<.3 &&
  [...row.querySelectorAll('.booking')].every(bar=>Math.abs((center(bar)-row.getBoundingClientRect().y)%32.4-16.2)<.1);
})), 'Room numbers and each stacked bar are centered');
await page.locator('#week').click();
const empty=page.locator('[data-room="102"] .cell').nth(2);
await empty.dispatchEvent('pointerdown',{pointerType:'touch',button:0,clientX:282,clientY:195,pointerId:9});
await page.waitForTimeout(580);
assert.equal(await page.locator('#newStay').isVisible(),true);
await page.locator('#dismissNew').click();
assert.equal(await page.locator('.booking .name').first().evaluate(el=>getComputedStyle(el).userSelect),'none');
assert.ok(await page.locator('.room-group').first().evaluate(g=>Math.abs(g.getBoundingClientRect().height-parseFloat(getComputedStyle(g).borderBottomWidth)-[...g.querySelectorAll('.room-row')].reduce((v,r)=>v+r.getBoundingClientRect().height,0))<.05));
assert.equal(await page.locator('#today').isVisible(),true);assert.equal(await page.locator('#displaySettings').isVisible(),false);await page.locator('#menu').click();await picker.click();await shot('MobilePicker');
assert.ok(await page.locator('.property-picker-panel').isVisible());
await picker.click();await page.locator('#menuSettings').click();await page.locator('#fillMode').selectOption('full');await page.locator('#settingsDialog button[value=save]').click();await page.waitForTimeout(50);await page.locator('#viewport').evaluate(e=>e.scrollLeft=0);const visible=page.locator('.booking').first();await visible.dispatchEvent('pointerdown',{pointerType:'touch',button:0,clientX:140,clientY:170,pointerId:4});await page.waitForTimeout(550);assert.equal(await page.locator('#bookingMenu').isVisible(),true);await page.locator('#statusMenuButton').click();await shot('PMS_Mobile_Status');await page.locator('[data-status=Cleaning]').click();await visible.dispatchEvent('pointerup',{pointerType:'touch',pointerId:4});await page.waitForTimeout(400);await visible.click();assert.equal(await page.locator('#reservationDialog').evaluate(e=>e.open),true);assert.equal(Math.round((await page.locator('#reservationDialog').evaluate(node=>node.getBoundingClientRect().toJSON())).width),390);assert.equal(await page.locator('#reservationCard [role=tab]').count(),2);
assert.equal(await page.locator('#chatTab').count(),0);
await shot('Reservation'+page.viewportSize().width);
await page.locator('#lockTab').click();
assert.ok(await page.locator('#openThread').isVisible());
await page.locator('#infoTab').click();
await page.locator('#openThread').click();
assert.match(page.url(),/#thread\/demo-\d+\?property=demo-property/);
assert.ok(await page.locator('#reservationBody').isHidden());
await shot('Chat'+page.viewportSize().width);
await page.locator('#summaryRow').click();
assert.ok(await page.locator('#infoPanel').isVisible());
assert.ok(await page.locator('#openThread').isHidden());
await page.locator('#summaryRow').click();
assert.equal(await page.locator('#reservationDialog').evaluate(el=>el.scrollWidth>el.clientWidth),false);
assert.equal(await page.locator('#reservationActions').count(),0);
assert.equal(await page.locator('#chatLog div').count(),1);
await page.locator('#chatText').fill('테스트 <b>');
await page.locator('#chatForm button').click();
assert.equal(await page.locator('#chatLog div').last().textContent(),'테스트 <b>');
await page.locator('#calendarBack').click();
await page.locator('#infoPanel').waitFor({state:'visible'});
await page.locator('#openThread').click();
assert.equal(await page.locator('#chatLog div').count(),2);
await page.locator('#closeReservation').click();await page.waitForFunction(()=>!document.getElementById('reservationDialog').open);for(const width of [320,360,384,390,412,768,1440]){await page.setViewportSize({width,height:900});await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'no page overflow '+width);
assert.ok(await page.evaluate(()=>{
 const vp=document.getElementById('viewport'),days=document.querySelectorAll('.day');
 const edge=vp.getBoundingClientRect().left+vp.clientWidth;
 return days.length===7 && vp.scrollWidth===vp.clientWidth &&
  [...document.querySelectorAll('.day:last-child,.room-row .cell:last-child,.metric-row .metric:last-child')].every(el=>Math.abs(el.getBoundingClientRect().right-edge)<.2);
}),'seven dates fit at '+width);
assert.ok(await page.evaluate(()=>[...document.querySelectorAll('.type-rail')].every(rail=>
 Math.abs(parseFloat(getComputedStyle(rail).fontSize)-.95*parseFloat(getComputedStyle(rail.parentElement.querySelector('.room-label')).fontSize))<.01 &&
 rail.firstElementChild.offsetHeight<=rail.offsetHeight &&
 rail.textContent===rail.title.replaceAll(' ',''))),'Room types fit at 95% of number size at '+width)}
{
 await page.setViewportSize({width:384,height:740});
 await go();
 const touch=await page.context().newCDPSession(page);
const finger=(type,x,y)=>touch.send('Input.dispatchTouchEvent',{type:'touch'+type,touchPoints:type==='End'?[]:[{x,y}]});
await touch.send('Emulation.setTouchEmulationEnabled',{enabled:true});
const b=page.locator('[data-id="demo-10"]');
async function drag(){
 const bb=await b.evaluate(node=>node.getBoundingClientRect().toJSON());
 await finger('Start',bb.x+20,bb.y+12);
 await page.waitForTimeout(720);
 await finger('End');
 assert.equal(await page.locator('#menuGuest').count(),0);
 await shot('Context');
 await page.locator('#armMove').click();
 const dest=await page.locator('[data-room="201"]').evaluate(node=>node.getBoundingClientRect().toJSON());
 const a=await b.evaluate(node=>node.getBoundingClientRect().toJSON());
 await finger('Start',a.x+20,a.y+12);
 await finger('Move',a.x+20,dest.y+15);
 await finger('End');
 await page.locator('#typeChange').waitFor();
}

 await drag();await shot('TypeMobile');
 await page.locator('#typeChange [value=cancel]').click();
 await confirmType.waitFor({state:'hidden'});
 assert.equal(await page.locator('[data-room="102"] [data-id="demo-10"]').count(),1);
 await drag();
 const confirmBox=await page.locator('#typeChange .primary').evaluate(node=>node.getBoundingClientRect().toJSON());
 await finger('Start',confirmBox.x+20,confirmBox.y+20);
 await finger('End');
 await page.locator('[data-room="201"] [data-id="demo-10"]').waitFor();
 await go();
 assert.equal(await page.locator('[data-room="201"] [data-id="demo-10"]').count(),1);
}
{
 async function chooseSize(value,save=true){
  if(await page.locator('#displaySettings').isVisible())await page.locator('#displaySettings').click();
  else{
   if(!await page.locator('#menuSettings').isVisible())await page.locator('#menu').click();
   await page.locator('#menuSettings').click();
  }
  await page.locator('input[name=viewSize][value='+value+']').check();
  if(value==='medium')await shot('SizeOptions');
  if(save)await page.locator('#settingsDialog button[value=save]').click();
  else await page.keyboard.press('Escape');
  await page.locator('#settingsDialog').waitFor({state:'hidden'});
  await page.waitForTimeout(90);
 }
 for(const [size,room,row] of [['medium',64,36.2],['large',76,40],['small',52,32.4]]){
  await chooseSize(size);
  await go();
  // ResizeObserver can replace the calendar between separate boundingBox reads.
  // Wait for all expected dimensions in one frame, keeping the original tolerance.
  await page.waitForFunction(({room,row,size})=>{
   const corner=document.querySelector('.corner'),roomRow=document.querySelector('.room-row'),day=document.querySelector('.day');
   return corner&&roomRow&&day&&Math.abs(corner.getBoundingClientRect().width-room)<.05
    &&Math.abs(roomRow.getBoundingClientRect().height-row)<.05
    &&(size!=='large'||Math.abs(day.getBoundingClientRect().width-86)<.05);
  },{room,row,size});
  await shot('View-'+size);
 }
 await chooseSize('large',false);
 near((await page.locator('.corner').first().evaluate(node=>node.getBoundingClientRect().toJSON())).width,52);
 await page.setViewportSize({width:1440,height:900});
 await page.locator('#month').click();
 await chooseSize('large');
 near((await page.locator('.corner').first().evaluate(node=>node.getBoundingClientRect().toJSON())).width,96);
 near((await page.locator('.room-row').first().evaluate(node=>node.getBoundingClientRect().toJSON())).height,36);
 await chooseSize('small');
 await page.setViewportSize({width:384,height:740});
}
await page.route('**/pms-calendar-model.mjs*',route=>route.fulfill({
 contentType:'text/javascript',
 body:fs.readFileSync(path.join(root,'pms-calendar-model.mjs'),'utf8').replace('[101,102,103,104]','[101,102,103,123456]')
}));
await go();
const longNumber=page.locator('[data-room="123456"] .room-label');
const normalNumber=page.locator('[data-room="101"] .room-label');
near((await longNumber.evaluate(node=>node.getBoundingClientRect().toJSON())).width,34);
near((await normalNumber.evaluate(node=>node.getBoundingClientRect().toJSON())).width,34);
assert.ok(await longNumber.evaluate(el=>{
 const span=el.firstElementChild;
 return parseFloat(getComputedStyle(span).fontSize)<parseFloat(getComputedStyle(el).fontSize)
  && span.getBoundingClientRect().width<=el.clientWidth;
}));
await shot('LongNumber');
{
 const id='10000000-0000-4000-8000-000000000001';
 let workspace=null;
 await page.exposeFunction('trialApi',args=>{
  if(args.p_branch!==id)throw Error('wrong branch');
  if(!args.p_data)return {data:{ok:true,workspace}};
  if(args.p_revision!==(workspace?.revision||0))return {data:{ok:false,code:'conflict'}};
  workspace={...args.p_data,revision:args.p_revision+1,history:[]};
  return {data:{ok:true,revision:workspace.revision}};
 });
 await page.route('**/supabase-client.js*',route=>route.fulfill({contentType:'text/javascript',body:`
 window.omgSession={require:async()=>({sessionKind:'owner',ownerId:'manager',propertyId:'${id}',timezone:'Asia/Seoul'})};
 window.omgSupabase={rpc:(name,args)=>name==='pms_trial'?window.trialApi(args):{data:{ok:true,properties:[{property_id:'${id}',property_name:'테스트',is_own:true}]}}};
 `}));
 await go();
 async function roomsPanel(){
  if(!await page.locator('#manageRooms').isVisible())await page.click('#menu');
  await page.click('#manageRooms');
 }
 await roomsPanel();
 await page.fill('[data-key=name]','싱글');
 await page.fill('[data-key=label]','R1');
 await page.click('.add-room');
 await page.locator('[data-key=label]').last().fill('r1');
 await page.click('#saveRooms');
 assert.match(await page.innerText('#roomError'),/중복/);
 await page.locator('[data-key=label]').last().fill('R2');
 await page.click('#catalog summary');await page.click('[data-op=rule]');await page.fill('[data-key=percent]','120');
 await shot('Rooms');
 await page.click('#saveRooms');
 await page.waitForSelector('[data-room="R1"]');
 assert.equal(await page.locator('.booking').count(),0);
 await page.locator('[data-room="R1"] .cell').first().dispatchEvent('pointerdown',{pointerType:'touch',button:0,clientX:70,clientY:135,pointerId:9});
 await page.fill('#newName','가상 손님');
 assert.equal(await page.inputValue('#newPrice'),'81600');
 await page.click('#stayForm button');
 await page.waitForSelector('#syncState',{state:'hidden'});
 await go();await page.click('.booking');await page.click('#editTrial');
 await page.fill('#newName','이름 변경');await page.click('#stayForm button');
 await page.waitForSelector('#reservationDialog',{state:'hidden'});
 await roomsPanel();
 await page.locator('[data-key=label]').first().fill('A101');
 await page.click('#saveRooms');await page.waitForSelector('[data-room="A101"] .booking');
 await go();
 assert.equal(await page.innerText('[data-room="A101"] .name'),'이름 변경');
 await page.click('.booking');page.once('dialog',d=>d.accept());await page.click('#cancelTrial');
 await page.waitForSelector('#syncState',{state:'hidden'});
 assert.equal(workspace.stays.length,0);
 await page.unroute('**/supabase-client.js*');
}
role='staff';await page.goto(origin+'/pms-calendar.html');await page.waitForURL('**/app.html');role='owner';manage=false;await page.goto(origin+'/pms-calendar.html');await page.waitForURL('**/app.html');assert.ok(!remote.some(x=>/beds24|functions\/v1/.test(x)));assert.deepEqual(errors,[]);console.log('PASS: administrator gate, settings persistence, Today, status, one-shot vertical drag, collision model, desktop popup, mobile long press, mobile full screen, responsive layout, no booking APIs');}finally{await browser.close();await new Promise(r=>server.close(r))}})().catch(e=>{console.error(e);process.exitCode=1});

