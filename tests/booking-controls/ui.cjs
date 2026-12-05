const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
function fixture(){
 window.calls=[];window.setInterval=()=>1;window.omgSession={require:async()=>({sessionKind:'owner',accessToken:'fixture',propertyId:'home'})};window.OMG_SUPABASE={url:'https://fixture.supabase.co',publishableKey:'fixture'};
 window.controlState={ok:true,timezone:'Asia/Seoul',ai:{enabled:true,channel_enabled:true},lock:{available:true,can_edit:true,status:'done',watch_topic:'oms-booking-job:test',revision:1,early_hours:0,late_hours:0,start:'2026-12-05T04:00:00Z',end:'2026-12-11T02:00:00Z',base_start:'2026-12-05T04:00:00Z',base_end:'2026-12-11T02:00:00Z'}};
 window.omgSupabase={rpc:async(name,args)=>{window.calls.push({rpc:name,...args});if(name==='guest_booking_controls'){if(window.failControls)return {error:{message:'permission denied for schema omg_private'}};
  if(args.p_property_id==='other')return {data:{...structuredClone(controlState),lock:{available:false,can_edit:false,early_hours:0,late_hours:0,reason:'TTLock 자동발급 연동이 필요합니다.'}}};
  const d=args.p_data||{};if(args.p_action==='ai')controlState.ai.enabled=d.enabled;
  if(['early','late'].includes(args.p_action)){controlState.lock[args.p_action+'_hours']=d.hours;controlState.lock.status='waiting';controlState.lock.requested_start='2026-12-05T02:00:00Z';controlState.lock.requested_end='2026-12-11T05:00:00Z';controlState.lock.revision++;}
  return {data:structuredClone(controlState)};
 }return {data:{ok:true,threads:[]}};}};
 window.omgSupabase.channel=()=>({on(type,filter,cb){window.emitBooking=cb;return this;},subscribe(cb){queueMicrotask(()=>cb('SUBSCRIBED'));return this;}});window.omgSupabase.removeChannel=()=>{window.emitBooking=null;};
 const booking=(p='home')=>({id:101,property_id:p,guest_name:'Sutas <img src=x>',room_name:'105',arrival:'2026-12-05',departure:'2026-12-11',booked_at:'2026-12-04T03:00:00Z',status:'confirmed',channel:'Booking.com',data:{numAdult:2,price:128000,currency:'KRW'}});
 window.fetch=async(u,o)=>{const b=JSON.parse(o.body);window.calls.push(b);const p=b.data.property_id||'home';let v={ok:true};
  if(['settings','guest_settings'].includes(b.action))v={ok:true,property_id:p,property_name:p==='home'?'Lazybear':'Other',timezone:'Asia/Seoul',branches:[{id:'home',name:'Lazybear'},{id:'other',name:'Other'}],properties:[],beds_property_id:100,synced_at:new Date().toISOString()};
  if(['thread','sync_messages'].includes(b.action))v={ok:true,booking:window.missingBooking?null:booking(p),messages:[],outbox:[]};
  if(b.action==='booking_detail')v={ok:true,detail:{id:101,country:'KR',reference:'5228222557',password:'0799',price:288000,currency:'KRW',phone:'+82 2-123-4567',mobile:'+82 10-9876-5432'}};
  if(['booking_data','sync_booking_data'].includes(b.action))v={ok:true,bookings:[booking(p)],warnings:[],synced_at:new Date().toISOString()};
  if(b.action==='booking_data_count')v={ok:true,count:1};if(b.action==='inbox')v={ok:true,threads:[]};return {ok:true,json:async()=>v};
 };
}
(async()=>{
 const browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:360,height:820}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://omgworks24.com/**',route=>{const path=new URL(route.request().url()).pathname.slice(1);if(fs.existsSync(path)&&fs.statSync(path).isFile())route.fulfill({path,contentType:path.endsWith('.js')?'application/javascript':path.endsWith('.css')?'text/css':path.endsWith('.svg')?'image/svg+xml':'text/html'});else route.fulfill({status:404,body:''});});
 await page.route('https://cdn.jsdelivr.net/**',r=>r.fulfill({body:''}));await page.addInitScript(fixture);
 await page.route('**/supabase-client.js',r=>r.fulfill({body:''}));await page.route('**/supabase-config.js',r=>r.fulfill({body:''}));
 await page.goto('https://omgworks24.com/guest-messages.html#thread/101?property=home');await page.locator('#guestMeta').filter({hasText:'Lazybear'}).waitFor();
 assert.equal(await page.locator('#threadReservation').getAttribute('open'),null);assert.equal(await page.locator('#guestName img').count(),0);
 await page.locator('#guestMeta').click();await page.locator('[data-ai=true][aria-pressed=true]').waitFor();await page.locator('.booking-pin-band strong').filter({hasText:'0799'}).waitFor();
 assert(await page.getByRole('button',{name:'얼리 체크인 1시간 감소'}).isDisabled());assert(await page.locator('[data-apply=early]').isDisabled(),'unchanged time cannot submit');
 const before=await page.evaluate(()=>calls.length);await page.getByRole('tab',{name:'예약정보',exact:true}).click();await page.locator('#reservationInfoPanel').getByText('+82 2-123-4567',{exact:true}).waitFor();await page.locator('#reservationInfoPanel').getByText('+82 10-9876-5432',{exact:true}).waitFor();
 await page.screenshot({path:'/tmp/oms-booking-info-tabs.png',fullPage:true});await page.getByRole('tab',{name:'도어락·AI',exact:true}).click();await page.locator('#guestMeta').click();await page.locator('#guestMeta').click();assert.equal(await page.evaluate(()=>calls.length),before,'tab and disclosure reopening share cached data');
 await page.locator('[data-ai=true]').click();assert.equal(await page.evaluate(()=>calls.filter(c=>c.p_action==='ai').length),0,'selected ON is a no-op');
 await page.locator('[data-ai=false]').click();await page.locator('[data-ai=false][aria-pressed=true]').waitFor();await page.locator('[data-ai=true]').click();await page.locator('[data-ai=true][aria-pressed=true]').waitFor();
 await page.getByRole('button',{name:'얼리 체크인 1시간 추가'}).click();await page.getByRole('button',{name:'얼리 체크인 1시간 추가'}).click();await page.locator('[data-apply=early]').click();await page.getByText('적용 대기',{exact:true}).waitFor();
 assert((await page.locator('.booking-lock-times').textContent()).includes('13:00'),'requested time is not confirmed');
 await page.evaluate(()=>{controlState.lock.status='done';controlState.lock.start=controlState.lock.requested_start;controlState.lock.end=controlState.lock.requested_end;window.emitBooking?.();});await page.getByText('적용 완료',{exact:true}).waitFor();assert((await page.locator('.booking-lock-times').textContent()).includes('11:00'),'completion event updates confirmed time');
 for(const width of [320,360,412]){await page.setViewportSize({width,height:820});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow '+width);for(const rect of await page.locator('.booking-control-row button').evaluateAll(xs=>xs.map(x=>({left:x.getBoundingClientRect().left,right:x.getBoundingClientRect().right}))))assert(rect.left>=0&&rect.right<=width);}
 await page.screenshot({path:'/tmp/oms-booking-tabs.png',fullPage:true});
 await page.goto('https://omgworks24.com/online.html#booking-data');await page.locator('.booking-data-item summary').click();await page.locator('.booking-data-lock').getByText('도어락 시간',{exact:true}).waitFor();await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>calls.filter(c=>c.action==='booking_detail'||c.rpc==='guest_booking_controls').length),0,'booking DATA shares session snapshots with conversation');assert.equal(await page.locator('.booking-data-lock [data-ai]').count(),0);
 await page.goto('https://omgworks24.com/guest-messages.html#thread/101?property=other');await page.locator('#guestMeta').filter({hasText:'Other'}).waitFor();await page.locator('#guestMeta').click();await page.getByText('TTLock 자동발급 연동이 필요합니다.',{exact:true}).waitFor();assert(await page.locator('[data-apply=early]').isDisabled());
 await page.evaluate(()=>{window.missingBooking=true;location.hash='thread/999?property=home';});await page.locator('#guestMeta').filter({hasText:'예약정보를 가져옵니다'}).waitFor();assert.equal(await page.locator('.thread-reservation-body [data-apply]').count(),0);
 await page.evaluate(async()=>{await OMSBookingCache.remove({token:'fixture',kind:'controls',id:'home:101'});sessionStorage.clear();window.missingBooking=false;window.failControls=true;location.hash='thread/102?property=home';});await page.locator('#guestMeta').filter({hasText:'Lazybear'}).waitFor();await page.locator('#guestMeta').click();await page.getByRole('button',{name:'도어락 정보 새로고침'}).click();await page.getByText('설정 확인 불가',{exact:true}).waitFor();assert(!(await page.locator('.booking-lock-times').textContent()).includes('미설정'));await page.evaluate(()=>window.failControls=false);await page.getByRole('button',{name:'도어락 정보 새로고침'}).click();await page.locator('[data-ai=true][aria-pressed=true]').waitFor();
 assert.deepEqual(errors,[]);await browser.close();console.log('Booking tabs: complete phone/mobile data, ON/OFF segments, cache sharing, no-op apply, completion event and mobile layouts passed');
})().catch(e=>{console.error(e);process.exit(1)});
