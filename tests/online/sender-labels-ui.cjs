const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{const browser=await chromium.launch({headless:true});try{
 const page=await browser.newPage({viewport:{width:360,height:850}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  window.setInterval=()=>1;window.omgSession={require:async()=>({sessionKind:'owner',ownerId:'owner',propertyId:'home',accessToken:'fixture'})};window.OMG_SUPABASE={url:'https://fixture',publishableKey:'fixture'};
  window.translationCalls=[];window.sendCalls=[];window.fetch=async(u,o)=>{const {action,data}=JSON.parse(o.body);let v={ok:true};if(action==='translate'){window.translationCalls.push(data);v={ok:true,text:'번역한 답변 <b>원문 유지</b>',target:'ko'};}if(action==='send')window.sendCalls.push(data);
   if(['settings','guest_settings'].includes(action))v={...v,property_id:'home',property_name:'Seoul nest',timezone:'Asia/Seoul',branches:[{id:'home',name:'Seoul nest'}],properties:[],beds_property_id:100};
   if(['thread','sync_messages'].includes(action))v={...v,booking:{guest_name:'Guest',room_name:'202',arrival:'2026-12-01',departure:'2026-12-03',channel:'Booking.com'},messages:[
    {id:1,source:'host',sender_kind:'ai',body:'You’re welcome! We look forward to welcoming you. Have a lovely day!',sent_at:'2026-12-01T00:00:00Z'},
    {id:2,source:'guest',sender_kind:'ai',body:'Thank you for the information!',sent_at:'2026-11-30T23:59:00Z'},
    {id:3,source:'host',sender_kind:'staff',body:'Your luggage is ready.',original_body:'짐을 준비했습니다.',sent_at:'2026-11-30T23:58:00Z'},
    {id:4,source:'host',sender_kind:'staff_ai',body:'Check-in starts at 3 PM.',sent_at:'2026-11-30T23:57:00Z'},
    {id:5,source:'host',body:'Older external message',sent_at:'2026-11-30T23:56:00Z'},
    {id:6,source:'host',sender_kind:'<img src=x onerror=alert(1)>',body:'Unknown sender',sent_at:'2026-11-30T23:55:00Z'},
    {id:7,source:'host',sender_kind:'owner',body:'Welcome!',sent_at:'2026-11-30T23:54:00Z'},
    {id:8,source:'host',sender_kind:'owner_ai',body:'Your room is ready.',sent_at:'2026-11-30T23:53:00Z'}],outbox:[]};
   if(action==='inbox')v.threads=[];return {ok:true,json:async()=>v};
  };
 });
 const keep=new Set(['property-selector.js','select-picker.js','translation-languages.js','online.js']);
 await page.route('**/*',r=>{const f=new URL(r.request().url()).pathname.slice(1);if(['online.html','guest-messages.html'].includes(f))return r.fulfill({contentType:'text/html',body:fs.readFileSync(f,'utf8').replace(/<script src="([^"]+)"[^>]*><\/script>/g,(tag,url)=>keep.has(url.split('?')[0])?tag:'')});if(!f.includes('..')&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({path:f});return r.fulfill({status:204,body:''});});
 for(const file of ['online.html','guest-messages.html']){
  await page.goto('https://omgworks24.com/'+file+'#thread/10?property=home');await page.locator('[data-message="1"]').waitFor();
  for(const [id,label] of [[1,'숙소 AI'],[2,'게스트'],[3,'숙소 직원'],[4,'숙소 직원 · AI 초안'],[5,'숙소 미확인'],[6,'숙소 미확인'],[7,'숙소 관리자'],[8,'숙소 관리자 · AI 초안']])assert((await page.locator(`[data-message="${id}"] .message-meta small`).textContent()).startsWith(label+' · '));
  assert.equal(await page.locator('.message-meta img').count(),0);assert.equal(await page.locator('.sent-original').count(),1);assert.equal(await page.locator('[data-message="2"] [data-translate]').count(),1);
  assert.equal(await page.locator('#threadMessages [data-translate]').count(),8,'all guest, staff, owner and AI replies have the same translation button');
  assert.equal(await page.evaluate(()=>window.translationCalls.length),0,'sent replies are not translated automatically');
  for(const id of [1,3,4,7,8]){
   const card=page.locator(`[data-message="${id}"]`),body=await card.textContent();
   await card.locator('[data-translate]').click();await card.locator('.translation-result:not([hidden])').waitFor();
   assert((await card.locator('.translation-result').textContent()).includes('한국어 · 번역한 답변 <b>원문 유지</b>'));
   assert.equal(await card.locator('.translation-result b').count(),0,'translation is escaped text');
   assert.equal((await page.evaluate(()=>window.translationCalls.at(-1))).message_id,id);
   assert((await card.textContent()).startsWith(body),'original reply remains unchanged above the translation');
  }
  assert.equal(await page.evaluate(()=>window.sendCalls.length),0,'reading a translated reply never sends a message');
  assert.equal(await page.locator('#threadMessages .message').first().getAttribute('data-message'),'1','newest message remains first');
  for(const width of [320,360,412]){await page.setViewportSize({width,height:850});await page.locator('#threadMessages').scrollIntoViewIfNeeded();assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:`/tmp/online-sender-${file}-${width}.png`});}
 }
 assert.deepEqual(errors,[]);console.log('Sender labels UI: AI, staff, staff-approved AI, unknown/external, guest, translated originals and 320/360/412px on both conversation entry points passed');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1)});
