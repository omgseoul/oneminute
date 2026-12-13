const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{const browser=await chromium.launch({headless:true});try{
 const page=await browser.newPage({viewport:{width:360,height:850}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  window.setInterval=()=>1;window.omgSession={require:async()=>({sessionKind:'owner',ownerId:'owner',propertyId:'home',accessToken:'fixture'})};window.OMG_SUPABASE={url:'https://fixture',publishableKey:'fixture'};
  window.fixtureFailures=[{id:'draft-reject',kind:'ai',status:'draft',body:'Please contact reception.',updated_at:'2026-12-13T00:00:00Z'},
   {id:'missing',kind:'ai',status:'failed',based_on:4,body:'',error:null,updated_at:'2026-11-30T07:50:21Z',result:{disposition:'handoff',reason:'PDF 지도를 이메일로 보내는 방법은 제공된 DATA에서 확인할 수 없습니다.'}},
   {id:'technical',kind:'ai',status:'failed',based_on:3,error:'연결 오류 <img src=x>',updated_at:'2026-11-30T08:01:00Z',result:{reason:'DATA 확인할 수 없음'}},
   {id:'orphan',kind:'ai',status:'failed',based_on:999,updated_at:'2026-11-29T00:00:00Z'},
   {id:'manual',kind:'manual',status:'failed',body:'Manual reply',updated_at:'2026-11-30T07:55:00Z'},
   {id:'sent',kind:'ai',status:'sent',based_on:2,body:'Thanks!'},
   {id:'handoff',kind:'ai',status:'failed',based_on:5,result:{disposition:'handoff',reason:'직원의 예약 변경 승인이 필요합니다.'}},
   {id:'urgent',kind:'ai',status:'failed',based_on:6,result:{disposition:'urgent',reason:'긴급 위험 상황입니다.'}}
  ];
  window.fetch=async(u,o)=>{const {action}=JSON.parse(o.body);if(action==='reject'){window.rejectedOnServer=true;return {ok:true,json:async()=>({ok:true})};}let v={ok:true};
   if(['settings','guest_settings'].includes(action))v={...v,property_id:'home',property_name:'Seoul nest',timezone:'Asia/Seoul',branches:[{id:'home',name:'Seoul nest'}],properties:[],beds_property_id:100};
   if(['thread','sync_messages'].includes(action))v={...v,booking:{guest_name:'Test Guest',room_name:'203',arrival:'2026-12-23',departure:'2026-12-27',channel:'Booking.com'},messages:[
    {id:1,source:'host',sender_kind:'ai',body:'You’re welcome! Have a lovely day!',sent_at:'2026-12-01T00:00:00Z'},
    {id:2,source:'guest',body:'Thank you for the information!',sent_at:'2026-11-30T23:59:00Z'},
    {id:3,source:'guest',body:'What time is check-in?',sent_at:'2026-11-30T08:00:00Z'},
    {id:4,source:'guest',body:'Could you email me a PDF map?',sent_at:'2026-11-30T07:50:00Z'},
    {id:5,source:'guest',body:'Please change my booking.',sent_at:'2026-11-30T07:40:00Z'},
    {id:6,source:'guest',body:'Emergency!',sent_at:'2026-11-30T07:30:00Z'}],outbox:fixtureFailures};
   if(action==='inbox')v.threads=[];return {ok:true,json:async()=>v};
  };
 });
 const keep=new Set(['property-selector.js','select-picker.js','translation-languages.js','online.js']);
 await page.route('**/*',r=>{const f=new URL(r.request().url()).pathname.slice(1);if(['online.html','guest-messages.html'].includes(f))return r.fulfill({contentType:'text/html',body:fs.readFileSync(f,'utf8').replace(/<script src="([^"]+)"[^>]*><\/script>/g,(tag,url)=>keep.has(url.split('?')[0])?tag:'')});if(!f.includes('..')&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({path:f});return r.fulfill({status:204,body:''});});
 for(const file of ['online.html','guest-messages.html']){
  await page.goto('https://omgworks24.com/'+file+'#thread/10?property=home');await page.locator('[data-failure="missing"]').waitFor();
  await page.locator('[data-reject="draft-reject"]').click();
  await page.locator('[data-draft="draft-reject"]').waitFor({state:'detached'});
  assert(await page.evaluate(()=>window.rejectedOnServer));
  // Simulate a stale server response still returning the draft after the mutation.
  await page.locator('#refreshThread').click();
  await page.waitForFunction(()=>!document.getElementById('refreshThread').disabled);
  assert.equal(await page.locator('[data-draft="draft-reject"]').count(),0);
  // Navigating to an empty thread must clear the prior thread's signature and card.
  await page.evaluate(()=>{fixtureFailures=[];location.hash='thread/11?property=home';});
  await page.waitForTimeout(100);
  assert.equal(await page.locator('#drafts .draft').count(),0);

 }
 assert.deepEqual(errors,[]);console.log('Rejection: successful rejection survives stale reloads and empty-thread navigation on both entry points');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1)});
