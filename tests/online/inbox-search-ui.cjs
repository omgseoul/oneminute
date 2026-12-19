const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{const browser=await chromium.launch({headless:true});try{
 for(const width of [320,360,412,760]){
  const page=await browser.newPage({viewport:{width,height:850},deviceScaleFactor:2,isMobile:true,hasTouch:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
   const now=new Date().toISOString();window.requests=[];window.qrRequests=[];window.setInterval=()=>{};
   window.omgSession={require:async()=>({sessionKind:'owner',ownerId:'owner',propertyId:'home',accessToken:'fixture'})};window.OMG_SUPABASE={url:'https://fixture.test',publishableKey:'public'};
   const base={property_id:'home',property_name:'One Minute',room_name:'101',arrival:'2026-12-01',departure:'2026-12-03',sent_at:now,source:'guest',unread:1,replied:false};
   const match=(d,name,body)=>!d.search_query||(d.search_field==='name'?name:body).toLowerCase().includes(d.search_query.toLowerCase());
   window.omgSupabase={rpc:async(name,{p_data:d={}}={})=>{window.qrRequests.push({name,data:d});return {data:{ok:true,threads:match(d,'김민지','WiFi password please')?[{...base,kind:'qr',booking_id:'room',message_id:'qr',seq:3,status:'qr',guest_name:'김민지',preview:'WiFi password please'}]:[]}};}};
   window.GuestSupport={call:async()=>({ok:true})};
   window.fetch=async(u,o)=>{const {action,data:d={}}=JSON.parse(o.body);window.requests.push({action,data:d});let v={ok:true};if(action==='guest_settings')v={...v,property_id:'home',property_name:'One Minute',timezone:'Asia/Seoul',branches:[{id:'home',name:'One Minute'}],properties:[],beds_property_id:123,synced_at:now};if(['inbox','sync_messages'].includes(action))v={...v,threads:match(d,'Jonathan Fabianrico','WiFi code please')?[{...base,booking_id:123,message_id:123,status:'confirmed',channel:'Booking.com',guest_name:'Jonathan Fabianrico',preview:'WiFi code please'}]:[]};return {ok:true,json:async()=>v};};
  });
  const keep=new Set(['property-selector.js','select-picker.js','translation-languages.js','guest-inbox.js','online.js']);const html=fs.readFileSync('guest-messages.html','utf8').replace(/<script src="([^"]+)"[^>]*><\/script>/g,(all,url)=>keep.has(url.split('?')[0])?all:'');
  await page.route('**/*',r=>{const file=new URL(r.request().url()).pathname.slice(1);if(file==='guest-messages.html')return r.fulfill({contentType:'text/html',body:html});if(!file.includes('..')&&fs.existsSync(file)&&fs.statSync(file).isFile())return r.fulfill({path:file});return r.fulfill({status:204,body:''});});
  await page.goto('https://omgworks24.com/guest-messages.html#inbox');await page.locator('.qr-inbox-item').waitFor();
  const search=page.locator('#inboxSearchButton'),refresh=page.locator('#refreshInbox');
  const a=await search.boundingBox(),b=await refresh.boundingBox();assert.equal(a.width,a.height,'search is square');assert.equal(b.width,b.height,'refresh is square');assert.equal(a.width,b.width);assert.equal(a.y,b.y);assert(b.x+b.width<a.x,'refresh sits left of search');
  const toolbar=page.locator('.inbox-toolbar'),bar=await toolbar.boundingBox();assert(b.y>=bar.y+bar.height,'actions follow the receive/send filter row');assert.equal(await toolbar.locator(':scope > *').count(),4,'no empty refresh column remains');
  assert.deepEqual(await page.locator('#inboxActions > *').evaluateAll(es=>es.map(e=>e.id)),['unreadOnlyButton','unrepliedOnlyButton','aiMessageLink','autoMessageLink','refreshInbox','inboxSearchButton']);
  const rowBoxes=await page.locator('#inboxActions > :not([hidden])').evaluateAll(es=>es.map(e=>e.getBoundingClientRect().toJSON()));assert(rowBoxes.every(r=>r.y===rowBoxes[0].y),'message actions stay on a single row');
  const children=await toolbar.locator(':scope > *').evaluateAll(es=>es.map(e=>{const r=e.getBoundingClientRect();return {x:r.x,right:r.right,y:r.y};}));assert(Math.abs(children[0].x-bar.x)<1);assert(Math.abs(children.at(-1).right-(bar.x+bar.width))<1,'filters fill the entire row');assert(children.every(c=>Math.abs(c.y-children[0].y)<3));
  assert.deepEqual(await search.evaluate(e=>{const s=getComputedStyle(e);return [s.borderRadius,s.backgroundColor,s.color,s.padding];}),await refresh.evaluate(e=>{const s=getComputedStyle(e);return [s.borderRadius,s.backgroundColor,s.color,s.padding];}),'buttons share the same design');
  for(const button of [search,refresh])assert.deepEqual(await button.evaluate(e=>{const s=getComputedStyle(e);return [s.borderTopWidth,s.backgroundColor];}),['0px','rgba(0, 0, 0, 0)']);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  for(const scale of [1.3,1.5]){
   await page.evaluate(scale=>document.documentElement.style.webkitTextSizeAdjust=(scale*100)+'%',scale);
   const fit=await page.locator('#inboxActions').evaluate(el=>{const r=el.getBoundingClientRect();return [...el.children].filter(e=>!e.hidden).every(e=>{const b=e.getBoundingClientRect();return b.left>=r.left&&b.right<=r.right+1&&b.top===el.firstElementChild.getBoundingClientRect().top;});});
   assert(fit,`action row fits ${width}px at ${scale*100}% text`);
  }
  await page.evaluate(()=>document.documentElement.style.removeProperty('-webkit-text-size-adjust'));
  await page.screenshot({path:'/tmp/online-inbox-search-'+width+'.png'});
  await search.click();await page.locator('#inboxSearchDialog').waitFor({state:'visible'});assert.equal(await page.locator('#inboxSearchInput').evaluate(e=>e===document.activeElement),true);
  await page.screenshot({path:'/tmp/online-inbox-search-dialog-'+width+'.png'});
  await page.locator('#inboxSearchInput').fill(' Jonathan ');await page.locator('#inboxSearchInput').press('Enter');await page.waitForFunction(()=>document.querySelectorAll('.inbox-item').length===1&&!document.querySelector('.qr-inbox-item'));
  assert.equal(await page.locator('#inboxSearchLabel').textContent(),'이름 · Jonathan');
  const calls=await page.evaluate(()=>requests.filter(x=>x.action==='inbox')),named=calls.at(-1).data;
  assert.equal(named.search_field,'name');assert.equal(named.search_query,'Jonathan');assert(named.message_from&&named.message_to&&named.statuses.length&&named.stay_types.length);
  assert.equal(await page.evaluate(()=>qrRequests.at(-1).data.search_query),'Jonathan');
  await search.click();await page.locator('label:has(input[value="content"])').click();await page.locator('#inboxSearchInput').fill('WiFi');await page.locator('#inboxSearchInput').press('Enter');await page.waitForFunction(()=>document.querySelectorAll('.inbox-item').length===2);
  assert.equal(await page.locator('#inboxSearchLabel').textContent(),'제목·내용 · WiFi');
  await refresh.click();assert.equal(await page.evaluate(()=>requests.filter(x=>x.action==='sync_messages').at(-1).data.search_query),'WiFi','refresh preserves active search');
  await page.screenshot({path:'/tmp/online-inbox-search-results-'+width+'.png'});
  await search.click();await page.locator('#inboxSearchInput').fill('<img src=x onerror=alert(1)>');await page.locator('#inboxSearchInput').press('Enter');await page.locator('#inboxList .empty').waitFor();assert.equal(await page.locator('#inboxSearchSummary img').count(),0);assert.match(await page.locator('#inboxList').textContent(),/검색 결과가 없습니다/);
  await page.locator('#clearInboxSearch').click();await page.waitForFunction(()=>document.querySelectorAll('.inbox-item').length===2);assert.equal(await page.locator('#inboxSearchSummary').isVisible(),false);assert.equal(await page.evaluate(()=>requests.filter(x=>x.action==='inbox').at(-1).data.search_query),undefined);
  await search.click();await page.locator('#inboxSearchInput').fill('cancelled draft');await page.keyboard.press('Escape');await page.locator('#inboxSearchDialog').waitFor({state:'hidden'});assert.equal(await page.locator('#inboxSearchDialog').isVisible(),false);assert.equal(await page.locator('#inboxSearchSummary').isVisible(),false);
  assert.equal(await page.evaluate(()=>requests.some(x=>['read_message','send','prepare_send'].includes(x.action))),false,'search is read-only');assert.deepEqual(errors,[]);await page.close();
 }
 console.log('Inbox search UI: 320/360/412/760px alignment, accessible dialog, name/content queries, QR forwarding, filters, refresh, clear, cancel and safe rendering passed');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1)});
