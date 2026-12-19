const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),originId='11111111-1111-4111-8111-111111111111',type='22222222-2222-4222-8222-222222222222',r1='33333333-3333-4333-8333-333333333333',r2='44444444-4444-4444-8444-444444444444';
const DAY=86400000,start=Date.parse('2026-12-18');
const catalog=[{id:type,name:'싱글',price:60000,capacity:2,rooms:[{id:r1,label:'R1'},{id:r2,label:'R2'}],rules:[]}];
let workspace={revision:1,catalog,history:[],stays:[
 {id:'new-55555555-5555-4555-8555-555555555555',name:'예약 A',typeId:type,roomId:r1,in:start,out:start+3*DAY,price:180001,channel:'direct',statuses:[]},
 {id:'new-66666666-6666-4666-8666-666666666666',name:'예약 B',typeId:type,roomId:r2,in:start,out:start+DAY,price:60000,channel:'booking',statuses:[]}
]};
(async()=>{
 const server=http.createServer((req,res)=>{const file=path.join(root,new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end()}res.setHeader('Content-Type', {'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css'}[path.extname(file)]||'text/plain');res.end(fs.readFileSync(file))});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,...(process.env.PMS_CHROMIUM?{executablePath:process.env.PMS_CHROMIUM,args:['--no-sandbox','--disable-gpu']}: {})});
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await page.clock.install({time:new Date('2026-12-18T02:00:00Z')});
 await page.exposeFunction('mockRPC',(name,p)=>{
  if(name==='list_property_shares')return {data:{ok:true,properties:[{property_id:originId,property_name:'테스트 지점',is_own:true}]}};
  assert.equal(name,'pms_trial');assert.equal(p.p_branch,originId);
  if(!p.p_data)return {data:{ok:true,format:2,workspace}};
  assert.equal(p.p_revision,workspace.revision);assert.equal(p.p_data.format,2);
  for(const b of p.p_data.stays){assert.equal(b.typeId,type);assert.ok(b.roomId===null||[r1,r2].includes(b.roomId))}
  workspace={revision:workspace.revision+1,catalog:p.p_data.catalog,stays:p.p_data.stays,history:[]};return {data:{ok:true,revision:workspace.revision}};
 });
 await page.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin!==origin)return route.fulfill({contentType:'text/javascript',body:''});
 if(u.pathname==='/supabase-client.js')return route.fulfill({contentType:'text/javascript',body:`window.omgSupabase={rpc:window.mockRPC};window.omgSession={require:async()=>({sessionKind:'owner',ownerId:'test',propertyId:'${originId}',accessToken:'test',timezone:'Asia/Seoul'})};`});
 if(u.pathname==='/work-config.js')return route.fulfill({contentType:'text/javascript',body:'window.omgWorkConfig={load:async()=>({can_manage:true})}'});
 return route.continue()});
 const open=async()=>{await page.locator('#openAssignments').click();await page.locator('#assignmentDialog').waitFor({state:'visible'})};
 const ready=async()=>{await page.locator('#openAssignments').waitFor();await page.locator('.booking').first().waitFor();await page.evaluate(()=>document.fonts.ready);await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))};
 const go=async()=>{await page.goto(origin+'/pms-calendar.html');await ready()};
 try{
  await go();await open();await page.locator('#newWaiting').click();await page.locator('#newName').fill('미배정 C');await page.locator('#newOut').fill('2026-12-20');await page.locator('#stayForm button[type=submit],#stayForm .primary').click();
  await page.locator('#newStay').waitFor({state:'hidden'});
  const c=workspace.stays.find(x=>x.name==='미배정 C');assert.equal(c.roomId,null);assert.equal(c.price,120000);
  await page.locator('#assignmentList').getByText('싱글 · 12.18~12.18 · 1실 부족').waitFor();
  await page.locator('[data-res="'+c.id+'"]').click();await page.locator('#assignRoom').selectOption('R1');await page.locator('#assignForm .primary').click();await page.locator('#assignStay').waitFor({state:'hidden'});
  assert.equal(workspace.stays.find(x=>x.id===c.id).roomId,r1);
  await page.locator('#assignmentList [data-detail="'+c.id+'"]').click();
  await page.locator('#assignTrial').click();await page.locator('#releaseRoom').click();await page.locator('#assignStay').waitFor({state:'hidden'});
  assert.equal(workspace.stays.find(x=>x.id===c.id).roomId,null);
  await page.locator('#closeReservation').click();await page.locator('#reservationDialog').waitFor({state:'hidden'});
  await page.locator('#closeAssignments').click();
  await page.reload();await ready();
  assert.match(await page.locator('#openAssignments').textContent(),/미배정 1/);
  await page.locator('.booking').filter({hasText:'예약 A'}).click();await page.locator('#splitTrial').click();await page.locator('#splitDate').fill('2026-12-19');await page.locator('#splitForm .primary').click();await page.locator('#splitDialog').waitFor({state:'hidden'});
  const segments=workspace.stays.filter(x=>x.name==='예약 A');assert.equal(segments.length,2);assert.equal(segments.reduce((sum,x)=>sum+x.price,0),180001);assert.equal(segments.find(x=>x.roomId===null).in,start+DAY);assert.equal(segments.find(x=>x.roomId===r1).out,start+DAY);
  await page.locator('#reservationDialog').waitFor({state:'hidden'});await go();await open();assert.match(await page.locator('#assignmentSummary').textContent(),/2미배정/);
  assert.equal(errors.length,0,errors.join('\n'));
  if(process.env.PMS_SHOTS)await page.screenshot({path:process.env.PMS_SHOTS+'/PMS-Assignment.png'});
  const source=workspace.stays.find(x=>x.id===c.id),before=JSON.stringify(source),n=workspace.stays.length;
  await page.click('[data-detail="'+c.id+'"]');await page.click('#copyTrial');
  assert.equal(await page.inputValue('#newName'),source.name);
  assert.equal(await page.inputValue('#newPrice'),String(source.price));
  await page.click('#dismissNew');assert.equal(workspace.stays.length,n);
  await page.click('#copyTrial');await page.fill('#newName','복사 D');
  await page.fill('#newOut','2026-12-21');
  await page.click('#stayForm .primary');await page.locator('#reservationDialog').waitFor({state:'hidden'});
  const copied=workspace.stays.find(x=>x.name==='복사 D');
  assert.equal(workspace.stays.length,n+1);assert.notEqual(copied.id,c.id);
  assert.equal(copied.roomId,null);assert.equal(copied.price,180000);assert.deepEqual(copied.statuses,[]);
  assert.equal(JSON.stringify(workspace.stays.find(x=>x.id===c.id)),before);
  await go();await open();await page.locator('[data-detail="'+copied.id+'"]').waitFor();
  await page.click('#closeAssignments');await page.locator('.booking').filter({hasText:'예약 A'}).click();
  await page.click('#copyTrial');assert.equal(await page.inputValue('#newType'),type);
  await page.click('#stayForm .primary');await page.locator('#reservationDialog').waitFor({state:'hidden'});
  assert.equal(workspace.stays.at(-1).roomId,null);
  assert.equal(workspace.stays.length,n+2);
  assert.equal(errors.length,0,errors.join('\n'));
  console.log('PASS: copy from assigned and waiting, cancel, recalculate, preserve original');
  console.log('PASS: waiting creation, quoted price, type shortage, assignment, release, split, persistence and mobile UI');
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
