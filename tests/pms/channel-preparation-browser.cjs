const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const root=path.resolve(__dirname,'../..');
const P='11111111-1111-4111-8111-111111111111',Q='22222222-2222-4222-8222-222222222222';
const report={ok:true,prepared_at:new Date().toISOString(),inventory_observed_at:new Date().toISOString(),counts:{room_types:2,units:3,bookings:200},issues:{bookings_missing_site_reference:1,bookings_unmapped_room:2},rates:{rows:100,first_day:'2026-12-23',last_day:'2027-01-23'},room_types:[{name:'<img src=x onerror=alert(1)> 긴 객실 타입 이름',quantity:3}]};
(async()=>{
 const server=http.createServer((req,res)=>{let f=path.resolve(root,'.'+new URL(req.url,'http://x').pathname);if(!f.startsWith(root+path.sep)||!fs.existsSync(f)){res.writeHead(404);res.end();return;}res.setHeader('Content-Type',f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html');res.end(fs.readFileSync(f));});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true});
 try{
  for(const width of [320,390,760,1280]){
   const page=await browser.newPage({viewport:{width,height:844}});let calls=[],fail=false,release;
   await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==base){await route.fulfill({body:'',contentType:'application/javascript'});return;}
    if(url.pathname==='/supabase-client.js'){
     await route.fulfill({body:`window.omgSession={require:async()=>({sessionKind:'owner',accessToken:'token',propertyId:'${P}'})};window.omgSupabase={rpc:async(name,args)=>window.fixtureRpc(name,args)};`,contentType:'application/javascript'});return;
    }
    if(['/supabase-config.js','/rpc-transport.js'].includes(url.pathname)){await route.fulfill({body:'',contentType:'application/javascript'});return;}
    await route.continue();
   });
   await page.exposeFunction('fixtureRpc',async(name,args)=>{
    if(name==='list_property_shares')return {data:{ok:true,properties:[{property_id:P,property_name:'본지점',is_own:true},{property_id:Q,property_name:'공유 지점',permissions:['property_settings','messages']},{property_id:'hidden',property_name:'권한 없는 지점',permissions:['messages']}]}};
    calls.push(args);
    if(args.p_action==='prepare')await new Promise(r=>release=r);
    return fail?{error:{message:'권한이 없습니다.'}}:{data:args.p_property===Q?{ok:true}:report};
   });
   await page.goto(base+'/pms-channel-preparation.html');await page.locator('#bookings').filter({hasText:'200'}).waitFor();
   assert.equal(await page.locator('#property option').count(),2);
   assert.equal(await page.locator('#roomTypes img').count(),0);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   const before=await page.locator('.controls').boundingBox();
   await page.click('#prepare');await page.locator('#status').filter({hasText:'갱신 중'}).waitFor();
   assert.equal(await page.locator('#property').isDisabled(),true);
   assert.deepEqual(await page.locator('.controls').boundingBox(),before);
   assert.equal(await page.locator('#status').evaluate(e=>getComputedStyle(e).position),'fixed');
   release();await page.waitForFunction(()=>!document.getElementById('prepare').disabled);
   assert.equal(calls.filter(c=>c.p_action==='prepare').length,1);
   await page.selectOption('#property',Q);await page.waitForFunction(()=>!document.getElementById('property').disabled);
   assert.equal(await page.locator('#report').isVisible(),false);
   fail=true;await page.selectOption('#property',P);await page.locator('#status').filter({hasText:'권한이 없습니다.'}).waitFor();
   assert.equal(await page.locator('#report').isVisible(),false);
   console.log('PASS layout, owner scope, safe text, fixed status, refresh and errors',width);
   await page.close();
  }
 }finally{await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exit(1)});
