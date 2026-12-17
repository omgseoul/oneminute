const {chromium}=require('playwright'),fs=require('fs'),assert=require('node:assert/strict');
const {parse}=require('../../auto-message-report.js'),{message}=require('./fixture.json');
const report=parse(message.replaceAll('\n','\\n'));assert.equal(report.fields[6][1],'2026.12.06 11:36');assert.equal(report.scheduled,'2026.12.05 09:00');assert.equal(report.sent,'2026.12.06 11:42');
assert.equal(parse(message.replace('예약일: 2026.12.06 11:36\n','')).fields[6][1],'미확인');assert.equal(parse('일반 메시지'),null);
assert.deepEqual(report.fields.slice(7,9),[['체크인','2026.12.06'],['체크아웃','2026.12.08']]);
assert.equal(report.fields[4][0],'PMS예약번호');
const legacy=message.replace(/체크인: [^\n]+\n체크아웃: [^\n]+\n/,'');
assert.equal(parse(legacy).fields[7][1],'미확인');
assert.deepEqual(parse(legacy,{arrival:'2026-12-31',departure:'2027-01-02'}).fields.slice(7,9),[['체크인','2026.12.31'],['체크아웃','2027.01.02']]);
assert.equal(parse('[자동메시지 발송실패]\nNest · 객실 203\n예약 #123\n사유: 비밀번호 확인 불가').complete,false);
(async()=>{const browser=await chromium.launch({headless:true,args:['--no-sandbox']});try{
 for(const width of [320,390,412]){
  const page=await browser.newPage({viewport:{width,height:844}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{const path=new URL(route.request().url()).pathname.slice(1);if(path==='app.html')return route.fulfill({contentType:'text/html',body:fs.readFileSync('app.html','utf8').replace(/<script[\s\S]*?<\/script>/g,'')});if(fs.existsSync(path)&&!fs.statSync(path).isDirectory())return route.fulfill({body:fs.readFileSync(path)});return route.fulfill({body:''});});
  await page.goto('https://oms.test/app.html');await page.evaluate(()=>{document.documentElement.classList.remove('omg-booting');window.omgSupabase={rpc:async()=>({data:{ok:true}})};});
  for(const file of ['auto-message-report.js','home-message-queue.js'])await page.addScriptTag({path:file});
  await page.evaluate(message=>HomeMessageQueue.add([{message_id:'fixture',sender_type:'system',sender_label:'OMS 알림',message,created_at:'2026-12-06T02:42:00Z'}],'fixture-token'),message);
  assert.equal(await page.locator('.auto-report-row').count(),10);assert.equal(await page.locator('.auto-report-row').nth(6).innerText(),'예약일\n2026.12.06 11:36');
  assert.equal(await page.locator('.auto-report-row').nth(7).innerText(),'체크인\n2026.12.06');
  assert.equal(await page.locator('.auto-report-row').nth(8).innerText(),'체크아웃\n2026.12.08');
  const labels=await page.locator('.auto-report-row dt').evaluateAll(nodes=>nodes.map(n=>{const r=document.createRange();r.selectNodeContents(n);return r.getBoundingClientRect().height;}));assert(labels.every(h=>h<25),'labels fit one line');
  if(width>=390){const h=await page.locator('.auto-report-row').nth(9).locator('dd').evaluate(n=>n.getBoundingClientRect().height);assert(h<25,'message title fits one line');}
  assert.equal(await page.locator('.auto-report-timeline li').count(),2);assert(await page.locator('.reminder-open').isVisible());assert(await page.locator('.message-arrival-confirm').isVisible());
  const geometry=await page.locator('.message-arrival-card').evaluate(card=>({width:card.getBoundingClientRect().width,scroll:card.scrollWidth,client:card.clientWidth,bottom:card.querySelector('.message-arrival-confirm').getBoundingClientRect().bottom}));
  assert(geometry.scroll<=geometry.client+1,'no horizontal overflow');assert(geometry.bottom<=844,'buttons fit screen');
  await page.waitForTimeout(250);await page.screenshot({path:`/tmp/auto-message-report-${width}.png`});
  // Transition back to an unrelated popup must restore its body and hide the report.
  await page.evaluate(()=>HomeMessageQueue.add([{message_id:'plain',sender_type:'system',message:'일반 알림'}],'fixture-token'));
  await page.locator('.message-arrival-confirm').click();assert.equal(await page.locator('.auto-message-report').count(),0);assert(await page.locator('#messageArrivalBody').isVisible());
  assert.deepEqual(errors,[]);await page.close();
 }
 console.log('Auto-message report: real dates, safe fallback, mobile geometry and popup transitions passed');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1);});
