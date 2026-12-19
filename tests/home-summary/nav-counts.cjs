const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.OMS_CHROMIUM_PATH?{executablePath:process.env.OMS_CHROMIUM_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
   window.session={sessionId:'a',sessionKind:'owner',ownerId:'owner-a',propertyId:'p1',accessToken:'fixture-a',timezone:'Asia/Seoul'};
   window.omgSession={get:()=>window.session};window.requests=[];window.pending=[];window.hold=false;window.advance=0;
   const now=Date.now;Date.now=()=>now()+advance;
   window.nextCounts={guest_unread:24,staff_chat_unread:8,bot_unread:5};
   window.omgSupabase={rpc:async(name,args)=>{
    requests.push({name,args});const data={ok:true,...nextCounts};
    if(hold)return new Promise(resolve=>pending.push(()=>resolve({data})));
    return {data};
   }};
  });
  await page.route('**/*',route=>{
   const path=new URL(route.request().url()).pathname.slice(1);
   if(path==='online.html')return route.fulfill({contentType:'text/html',body:fs.readFileSync(path,'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,s=>s.includes('src="oms-shell.js')?s:'')});
   if(!path.includes('..')&&fs.existsSync(path)&&fs.statSync(path).isFile())return route.fulfill({path});
   return route.fulfill({status:204,body:''});
  });
  await page.goto('https://nav.test/online.html');
  const badge=k=>page.locator('[data-nav-count="'+k+'"]');
  await badge('bot').filter({hasText:'Bot 5'}).waitFor();
  assert.equal(await badge('guest').textContent(),'24');assert.equal(await badge('staff').textContent(),'8');
  assert.equal(await page.locator('#menuView a[href="rates.html"],#menuView a[href="revenue.html"]').count(),0);
  const req=await page.evaluate(()=>requests[0]);assert.equal(req.name,'home_message_summary');assert.equal(req.args.p_include_alerts,false);
  assert.equal(req.args.p_access_token,'fixture-a');
  await page.evaluate(()=>{for(let i=0;i<5;i++)dispatchEvent(new Event('focus'));});
  assert.equal(await page.evaluate(()=>requests.length),1,'focus bursts coalesce');
  await page.evaluate(async()=>{advance+=2000;nextCounts={guest_unread:120,staff_chat_unread:150,bot_unread:130};await OMSNavCounts.refresh();});
  assert.equal(await badge('guest').textContent(),'99+');assert.equal(await badge('bot').textContent(),'Bot 99+');
  for(const width of [320,360,390,768]){
   await page.setViewportSize({width,height:844});
   // Read one layout frame: ResizeObserver can resize the bar between separate calls.
   const {red,blue,tab,scroll,viewport}=await page.evaluate(()=>({
    red:document.querySelector('[data-nav-count=staff]').getBoundingClientRect().toJSON(),
    blue:document.querySelector('[data-nav-count=bot]').getBoundingClientRect().toJSON(),
    tab:document.querySelector('[data-nav-key=staff]').getBoundingClientRect().toJSON(),
    scroll:document.documentElement.scrollWidth,viewport:innerWidth
   }));
   assert(red.y+red.height<blue.y);assert(blue.x>=tab.x&&blue.x+blue.width<=tab.x+tab.width+.5,JSON.stringify({width,blue,tab}));
   assert(scroll<=viewport);
  }
  // An in-flight reply from account A must not repaint account B.
  await page.evaluate(()=>{advance+=2000;hold=true;nextCounts={guest_unread:55,staff_chat_unread:66,bot_unread:77};OMSNavCounts.refresh();});
  await page.waitForFunction(()=>pending.length===1);
  await page.evaluate(()=>{session={...session,sessionId:'b',ownerId:'owner-b',accessToken:'fixture-b'};hold=false;nextCounts={guest_unread:2,staff_chat_unread:0,bot_unread:0};dispatchEvent(new Event('omg:session-changed'));});
  await page.waitForFunction(()=>document.querySelector('[data-nav-count=guest]').textContent==='2');
  await page.evaluate(()=>pending.splice(0).forEach(resolve=>resolve()));
  assert.equal(await badge('guest').textContent(),'2');assert.equal(await badge('staff').isVisible(),false);assert.equal(await badge('bot').isVisible(),false);
  // Reading messages refreshes the same counters and zero removes the badges.
  await page.evaluate(()=>{nextCounts={guest_unread:0,staff_chat_unread:0,bot_unread:1};dispatchEvent(new Event('omg:messages-changed'));});
  await badge('bot').filter({hasText:'Bot 1'}).waitFor();assert.equal(await badge('guest').isVisible(),false);
  const icon=await page.locator('[data-nav-key=staff] svg').boundingBox(),blue=await badge('bot').boundingBox();assert(blue.y>=icon.y+icon.height/2,'bot-only badge stays in lower slot');
  await page.evaluate(()=>{session=null;dispatchEvent(new Event('omg:session-changed'));});
  assert.equal(await badge('bot').isVisible(),false,'logout clears counts');
  assert.deepEqual(errors,[]);
  console.log('PASS shared navigation badges: real summary contract, scoped cache, coalescing, read/zero updates, 99+, account-switch stale replies and logout');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
