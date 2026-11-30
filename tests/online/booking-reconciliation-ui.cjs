const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{const browser=await chromium.launch({headless:true});try{
 const page=await browser.newPage({viewport:{width:360,height:850}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  window.setInterval=()=>1;window.omgSession={require:async()=>({sessionKind:'owner',ownerId:'owner',propertyId:'home',accessToken:'fixture'})};window.OMG_SUPABASE={url:'https://fixture',publishableKey:'fixture'};
  window.fetch=async(u,o)=>{const {action}=JSON.parse(o.body);let v={ok:true};
   if(['settings','guest_settings'].includes(action))v={...v,property_id:'home',property_name:'Seoul nest',timezone:'Asia/Seoul',branches:[{id:'home',name:'Seoul nest'}],properties:[],beds_property_id:100};
   if(['bookings','sync_bookings','booking_data','sync_booking_data'].includes(action))v.bookings=[{id:10,guest_name:'Deleted Direct',status:window.fixtureCancelled?'cancelled':'confirmed',channel:'Direct',arrival:'2026-11-29',departure:'2026-11-30',booked_at:'2026-11-29T01:00:00Z',room_name:'202',data:{}},{id:11,guest_name:'Hidden black block',status:'black',channel:'Direct',data:{}}];
   if(action==='booking_detail'){window.fixtureCancelled=true;v.detail={id:10,status:'cancelled',deleted:true,pin_delivery:{active:false}};}
   if(['thread','sync_messages'].includes(action))v={...v,booking:{guest_name:'Deleted Direct',room_name:'202',arrival:'2026-11-29',departure:'2026-11-30',channel:'Direct'},messages:Array.from({length:40},(_,i)=>({id:i,body:'게스트 대화 '+i,source:'guest',sent_at:new Date(Date.UTC(2026,10,29,0,i)).toISOString()})),outbox:[]};
   if(action==='inbox')v.threads=[];return {ok:true,json:async()=>v};
  };
 });
 const keep=new Set(['property-selector.js','select-picker.js','translation-languages.js','online.js']);
 await page.route('**/*',r=>{const f=new URL(r.request().url()).pathname.slice(1);if(['online.html','guest-messages.html'].includes(f))return r.fulfill({contentType:'text/html',body:fs.readFileSync(f,'utf8').replace(/<script src="([^"]+)"[^>]*><\/script>/g,(tag,url)=>keep.has(url.split('?')[0])?tag:'')});if(!f.includes('..')&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({path:f});return r.fulfill({status:204,body:''});});
 for(const route of ['checkin','booking-data']){
  await page.goto('https://omgworks24.com/online.html?scenario='+route+'#'+route);
  const list=route==='checkin'?'#bookingList':'#bookingDataList';
  await page.locator(list+' details').first().waitFor();assert.equal(await page.locator(list+' details').count(),1,'black is hidden');
  assert.equal(await page.locator('[data-reservation-status=black]').count(),0);
  await page.locator(list+' summary').click();await page.locator(list+' .status-tag').getByText('취소',{exact:true}).waitFor();
  assert.equal(await page.locator(list+' .booking-detail-retry').count(),0);
  assert.match(await page.locator(list+' .booking-contact-details').textContent(),/삭제된 다이렉트 예약/);
  assert.equal(await page.locator(list+' summary .cancelled').textContent(),'취소');
  await page.locator(list+' a.text-link').click();await page.locator('#replyBody').waitFor({state:'visible'});
  for(const width of [320,360,412]){
   await page.setViewportSize({width,height:850});
   const form=await page.locator('#replyForm').boundingBox(),messages=await page.locator('#threadMessages').boundingBox();
   assert(form.y+form.height<=messages.y,'composer precedes even a long conversation');
   assert(form.y<600,'composer is immediately visible from the reservation');
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   assert.match(await page.locator('#threadMessages .message').first().textContent(),/게스트 대화 39/,'newest message first');
   await page.screenshot({path:`/tmp/oms-checkin-thread-${width}.png`});
  }
  await page.locator('#onlineBack').click();await page.waitForFunction(expected=>document.body.dataset.view===expected,route);
  await page.waitForFunction(selector=>document.querySelectorAll(selector+' .status-tag').length===0,list);
  assert.equal(await page.locator(list+' .status-tag').count(),0,'confirmed-only list no longer shows cancelled record on return');
 }
 assert.deepEqual(errors,[]);console.log('Booking UI: live cancelled status, deleted explanation, no retry, black hidden, top composer, newest first, return route and 320/360/412px layout passed');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1)});
