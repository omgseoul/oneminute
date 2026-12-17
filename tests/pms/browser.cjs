const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const root=path.resolve(__dirname,'../..');const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
(async()=>{const server=http.createServer((req,res)=>{const file=path.join(root,new URL(req.url,'http://localhost').pathname);if(!file.startsWith(root)||!fs.existsSync(file)){res.writeHead(404);return res.end()}res.setHeader('Content-Type',mime[path.extname(file)]||'text/plain');res.end(fs.readFileSync(file))});await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;const browser=await chromium.launch({headless:true});let role='owner',manage=true;const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[],remote=[];page.on('pageerror',e=>errors.push(e.message));await page.clock.install({time:new Date('2026-12-17T05:00:00Z')});await page.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin!==origin){remote.push(u.href);return route.fulfill({contentType:'text/javascript',body:''})}if(u.pathname==='/supabase-client.js')return route.fulfill({contentType:'text/javascript',body:`window.omgSupabase={rpc:async()=>({data:{ok:true,properties:[{property_id:'demo-property',is_own:true,property_name:'본지점'},...['A','B'].map(id=>({property_id:id,property_name:id,permissions:['calendar']}))]}})};window.omgSession={require:async()=>({sessionKind:'${role}',ownerId:'demo-admin',propertyId:'demo-property',accessToken:'test',timezone:'Asia/Seoul'})};`});if(u.pathname==='/work-config.js')return route.fulfill({contentType:'text/javascript',body:`window.omgWorkConfig={load:async()=>({can_manage:${manage}})};`});if(u.pathname==='/app.html')return route.fulfill({contentType:'text/html',body:'<p>OMS home</p>'});return route.continue()});const go=async()=>{await page.goto(origin+'/pms-calendar.html');await page.waitForSelector('.booking')};const shot=async n=>{if(process.env.PMS_SHOTS){fs.mkdirSync(process.env.PMS_SHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.PMS_SHOTS,n+'.png')})}};
try{await go();assert.equal(await page.locator('.day').first().getAttribute('title'),'2026.12.17 Today');assert.equal(await page.locator('.type-row').count(),0);await page.locator('#displaySettings').click();await page.locator('#showPrice').check();await page.locator('#showMultiplier').check();await page.locator('[data-channel=booking]').click();await page.locator('.palette button[value="#4b9fc1"]').click();await page.locator('#settingsDialog button[value=save]').click();await page.waitForSelector('[data-metric=price]');assert.equal(await page.locator('[data-metric]').count(),8);await page.reload();await page.waitForSelector('[data-metric=price]');await page.locator('#displaySettings').click();await page.locator('#showPrice').uncheck();await page.keyboard.press('Escape');assert.equal(await page.locator('[data-metric=price]').count(),4);await shot('PMS_PC');
assert.equal(await page.locator('.grid-head .metric-row,.booking .channel').count(),0);
for(const i of [2,1,0])await page.locator('#branches button').nth(i).click();
await page.reload();await page.waitForSelector('.booking');
assert.deepEqual(await page.locator('.branch-title').allTextContents(),['B','A']);
await page.locator('#allBranches').click();
assert.equal(await page.locator('.metric-row').count(),24);
await page.locator('#allBranches').click();
const blank=page.locator('[data-room="102"] .cell').nth(2);
await blank.hover();await page.mouse.down();await page.waitForTimeout(570);await page.mouse.up();
await page.locator('#newName').fill('테스트');
await shot('PMS_Create');
await page.locator('#stayForm button').click();
await go();assert.equal(await page.locator('.booking').filter({hasText:'테스트'}).count(),1);
await page.locator('#resetDemo').click();

const b=page.locator('[data-id="demo-10"]');await b.click({button:'right'});await page.locator('#statusMenuButton').hover();await page.locator('[data-status=VIP]').click();assert.match(await b.getAttribute('aria-label'),/VIP/);await page.waitForTimeout(400);await b.click();assert.equal(await page.locator('#reservationDialog').evaluate(e=>e.open),true);assert.ok((await page.locator('#reservationDialog').boundingBox()).width<700);await page.locator('#chatTab').click();
assert.equal(await page.locator('#reservationActions').count(),0);
assert.equal(await page.locator('#chatLog div').count(),1);
await page.locator('#chatText').fill('테스트 <b>');
await page.locator('#chatForm button').click();
assert.equal(await page.locator('#chatLog div').last().textContent(),'테스트 <b>');
await page.locator('#closeReservation').click();await page.waitForFunction(()=>!document.getElementById('reservationDialog').open);
await b.click({button:'right'});await page.locator('#armMove').click();const source=await b.boundingBox(),target=await page.locator('.room-row[data-room="102"]').boundingBox(),before=await b.getAttribute('aria-label');await page.mouse.move(source.x+20,source.y+source.height/2);await page.mouse.down();await page.mouse.move(source.x+130,target.y+target.height/2,{steps:12});await page.waitForTimeout(100);await page.mouse.up();assert.equal(await b.locator('xpath=ancestor::div[@data-room]').getAttribute('data-room'),'102');assert.equal(await page.locator('.move-armed').count(),0);assert.equal((await b.getAttribute('aria-label')).split(',').slice(1).join(','),before.split(',').slice(1).join(','));await page.reload();await page.waitForSelector('.booking');assert.equal(await b.locator('xpath=ancestor::div[@data-room]').getAttribute('data-room'),'102');
const dest=page.locator('.room-row[data-room="102"]');
async function moveTo102(id){
 const el=page.locator('[data-id="demo-'+id+'"]');
 await el.click({button:'right'});
 await page.locator('#armMove').click();
 const a=await el.boundingBox(),z=await dest.boundingBox();
 await page.mouse.move(a.x+15,a.y+a.height/2);
 await page.mouse.down();
 await page.mouse.move(a.x+15,z.y+z.height/2,{steps:10});
 await page.waitForTimeout(100);
 await page.mouse.up();
}
const baseHeight=(await dest.boundingBox()).height;
await moveTo102(473);
assert.equal((await dest.boundingBox()).height,baseHeight*2);
await moveTo102(590);
await moveTo102(358);
assert.equal(await dest.locator('[data-id="demo-358"]').count(),0);
await go();
assert.equal((await dest.boundingBox()).height,baseHeight*3);
const positions=await Promise.all([10,473,590].map(id=>dest.locator('[data-id="demo-'+id+'"]').boundingBox()));
assert.equal(new Set(positions.map(p=>p.y)).size,3);
await page.locator('#month').click();await page.locator('#today').click();assert.equal(await page.locator('.day').first().getAttribute('title'),'2026.12.17 Today');await page.locator('#week').click();await page.locator('#menu').click();await shot('PMS_PC_MenuHidden');await page.setViewportSize({width:390,height:844});await page.waitForTimeout(150);await shot('PMS_Mobile');
const empty=page.locator('[data-room="102"] .cell').nth(2);
await empty.dispatchEvent('pointerdown',{pointerType:'touch',button:0,clientX:282,clientY:195,pointerId:9});
await page.waitForTimeout(580);
assert.equal(await page.locator('#newStay').isVisible(),true);
await page.locator('#dismissNew').click();
assert.equal(await page.locator('.booking .name').first().evaluate(el=>getComputedStyle(el).userSelect),'none');
assert.ok(await page.locator('.room-group').first().evaluate(g=>g.clientHeight===[...g.querySelectorAll('.room-row')].reduce((v,r)=>v+r.offsetHeight,0)));
assert.equal(await page.locator('#today').isVisible(),true);assert.equal(await page.locator('#displaySettings').isVisible(),false);await page.locator('#menu').click();await page.locator('#menuSettings').click();await page.locator('#fillMode').selectOption('full');await page.locator('#settingsDialog button[value=save]').click();await page.waitForTimeout(50);await page.locator('#viewport').evaluate(e=>e.scrollLeft=0);const visible=page.locator('.booking').first();await visible.dispatchEvent('pointerdown',{pointerType:'touch',button:0,clientX:140,clientY:170,pointerId:4});await page.waitForTimeout(550);assert.equal(await page.locator('#bookingMenu').isVisible(),true);await page.locator('#statusMenuButton').click();await shot('PMS_Mobile_Status');await page.locator('[data-status=Cleaning]').click();await visible.dispatchEvent('pointerup',{pointerType:'touch',pointerId:4});await page.waitForTimeout(400);await visible.click();assert.equal(await page.locator('#reservationDialog').evaluate(e=>e.open),true);assert.equal(Math.round((await page.locator('#reservationDialog').boundingBox()).width),390);await page.locator('#chatTab').click();
assert.equal(await page.locator('#reservationActions').count(),0);
assert.equal(await page.locator('#chatLog div').count(),1);
await page.locator('#chatText').fill('테스트 <b>');
await page.locator('#chatForm button').click();
assert.equal(await page.locator('#chatLog div').last().textContent(),'테스트 <b>');
await page.locator('#closeReservation').click();await page.waitForFunction(()=>!document.getElementById('reservationDialog').open);for(const width of [360,390,768,1440]){await page.setViewportSize({width,height:900});await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'no page overflow '+width);
assert.ok(await page.evaluate(()=>[...document.querySelectorAll('.type-rail')].every(rail=>
 Math.abs(parseFloat(getComputedStyle(rail).fontSize)-.95*parseFloat(getComputedStyle(rail.parentElement.querySelector('.room-label')).fontSize))<.01 &&
 rail.firstElementChild.offsetHeight<=rail.offsetHeight &&
 rail.textContent===rail.title.replaceAll(' ',''))),'Room types fit at 95% of number size at '+width)}role='staff';await page.goto(origin+'/pms-calendar.html');await page.waitForURL('**/app.html');role='owner';manage=false;await page.goto(origin+'/pms-calendar.html');await page.waitForURL('**/app.html');assert.ok(!remote.some(x=>/beds24|functions\/v1/.test(x)));assert.deepEqual(errors,[]);console.log('PASS: administrator gate, settings persistence, Today, status, one-shot vertical drag, collision model, desktop popup, mobile long press, mobile full screen, responsive layout, no booking APIs');}finally{await browser.close();await new Promise(r=>server.close(r))}})().catch(e=>{console.error(e);process.exitCode=1});
