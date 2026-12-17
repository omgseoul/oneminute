const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{const browser=await chromium.launch({headless:true});try{
 const page=await browser.newPage({viewport:{width:360,height:850}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  window.setInterval=()=>1;window.omgSession={require:async()=>({sessionKind:'owner',ownerId:'owner',propertyId:'home',accessToken:'fixture'})};window.OMG_SUPABASE={url:'https://fixture',publishableKey:'fixture'};window.syncCalls=0;window.forceWait=false;window.sendCalls=0;
  window.fetch=async(u,o)=>{const {action}=JSON.parse(o.body);let v={ok:true};
   if(['settings','guest_settings'].includes(action))v={...v,property_id:'home',property_name:'Test property',timezone:'Asia/Seoul',branches:[{id:'home',name:'Test property'}],properties:[],beds_property_id:100};
   if(['thread','sync_messages'].includes(action)){v={...v,booking:{id:10,guest_name:'Test Guest',room_name:'203',arrival:'2026-12-23',departure:'2026-12-27',channel:'Booking.com'},messages:[],outbox:[]};if(action==='sync_messages'){syncCalls++;v=syncCalls===1||forceWait?{...v,cached:true,sync_status:'waiting',deferred_reason:'busy',retry_at:new Date(Date.now()+300).toISOString(),warning:'다른 Beds24 요청을 처리 중입니다. 저장된 내역을 표시합니다.'}:{...v,cached:false,sync_status:'synced'};}}
   if(action==='inbox')v.threads=[];if(action==='send')sendCalls++;return {ok:true,json:async()=>v};
  };
 });
 const keep=new Set(['property-selector.js','select-picker.js','translation-languages.js','online-sync-retry.js','online.js']);
 await page.route('**/*',r=>{const f=new URL(r.request().url()).pathname.slice(1);if(['online.html','guest-messages.html'].includes(f))return r.fulfill({contentType:'text/html',body:fs.readFileSync(f,'utf8').replace(/<script src="([^"]+)"[^>]*><\/script>/g,(tag,url)=>keep.has(url.split('?')[0])?tag:'')});if(!f.includes('..')&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({path:f});return r.fulfill({status:204,body:''});});
 for(const file of ['online.html','guest-messages.html']){
  await page.goto('https://omgworks24.com/'+file+'#thread/10?property=home');
  await page.waitForFunction(()=>document.getElementById('status').textContent.includes('자동 재조회 예정'));
  assert(!(await page.locator('#status').textContent()).includes('한도'));
  await page.waitForFunction(()=>window.syncCalls===2&&document.getElementById('status').textContent==='');
  assert.equal(await page.evaluate(()=>sendCalls),0);
  await page.evaluate(()=>{forceWait=true;});await page.locator('#refreshThread').click();
  await page.waitForFunction(()=>document.getElementById('status').textContent.includes('자동 재조회 예정'));
  await page.locator('#onlineBack').click();await page.waitForFunction(()=>document.body.dataset.view==='inbox');
  const before=await page.evaluate(()=>syncCalls);await page.waitForTimeout(3200);assert.equal(await page.evaluate(()=>syncCalls),before,'leaving conversation cancels live retry');
 }
 assert.deepEqual(errors,[]);console.log('Conversation retry UI: both entry points automatically recover, clear only sync warnings, cancel navigation and never send guest messages');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1)});
