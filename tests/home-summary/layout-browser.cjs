const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const read=f=>fs.readFileSync(f,'utf8');
(async()=>{const browser=await chromium.launch({headless:true});try{
 const page=await browser.newPage({viewport:{width:360,height:850}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  window.setInterval=()=>1;
  const session={sessionKind:'owner',ownerId:'owner-a',propertyId:'p1',accessToken:'test'};
  window.omgSession={require:async()=>session};window.savedCalls=[];
  window.omgSupabase={rpc:async(name,args)=>{
   if(name!=='oms_home_display_v3')throw Error('unexpected RPC '+name);
   let saved=JSON.parse(localStorage.getItem('fixture-layout')||'null')||{layout_sections:['today','menu','cleaning','events','staff'],categories:['booking']};
   if(args.p_preferences){saved=args.p_preferences;localStorage.setItem('fixture-layout',JSON.stringify(saved));savedCalls.push(saved);}
   if(window.layoutOverride)saved={...saved,layout_sections:window.layoutOverride};
   return {data:{ok:true,...saved,property_id:'p1',sections:saved.layout_sections.filter(k=>['events','staff'].includes(k)),today_visible:saved.layout_sections.includes('today'),branches:[{id:'p1',name:'One Minute'}],events:Array.from({length:12},(_,i)=>({kind:'booking',property_name:'One Minute',property_id:'p1',label:'게스트 '+i,target:String(i),arrival:'2026-12-03',departure:'2026-12-06',at_time:'2026-12-03T10:00:00Z'}))}};
  }};
 });
 await page.route('**/*',route=>{const file=new URL(route.request().url()).pathname.slice(1);if(['app.html','home-display-settings.html'].includes(file))return route.fulfill({contentType:'text/html',body:read(file).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'')});if(!file.includes('..')&&fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({path:file});return route.fulfill({status:204,body:''});});
 const bootSettings=async()=>{await page.goto('https://omgworks24.com/home-display-settings.html');await page.addScriptTag({content:read('home-display.js')});await page.locator('#homeDisplayForm').waitFor({state:'visible'});};
 await bootSettings();
 const field=k=>page.locator(`[data-home-section][value="${k}"]`);
 assert.deepEqual(await page.locator('[data-home-section]').evaluateAll(xs=>xs.map(x=>x.value)),['today','menu','cleaning','events','staff']);
 assert(await field('menu').isChecked());assert(await page.locator('#homeEventCategories').isHidden());
 await page.locator('#homeEventSettingsToggle').click();assert(await page.locator('#homeEventCategories').isVisible());await page.locator('#homeEventSettingsToggle').click();assert(await page.locator('#homeEventCategories').isHidden());
 for(const k of ['today','menu','cleaning','events','staff'])await field(k).uncheck();
 await page.locator('button[type=submit]').click();assert.equal(await page.evaluate(()=>savedCalls.length),0,'required menu blocks save');assert.equal(await field('menu').evaluate(x=>x.validity.valueMissing),true);
 const order=['events','today','cleaning','staff','menu'];for(const k of order)await field(k).check();
 for(let i=0;i<order.length;i++)assert.equal(await field(order[i]).locator('..').locator('output').textContent(),String(i+1));
 await page.locator('button[type=submit]').click();await page.waitForFunction(()=>savedCalls.length===1);assert.deepEqual(await page.evaluate(()=>savedCalls[0].layout_sections),order);
 await bootSettings();for(let i=0;i<order.length;i++)assert.equal(await field(order[i]).locator('..').locator('output').textContent(),String(i+1));
 await page.screenshot({path:'/tmp/oms-home-summary-layout-settings.png',fullPage:true});
 await page.goto('https://omgworks24.com/app.html');
 await page.evaluate(()=>{
  document.documentElement.classList.remove('omg-booting');document.getElementById('appShell').classList.add('ready');
  document.querySelector('#reportMenu').style.display='none';document.querySelector('#ownerSettingsMenu').style.display='grid';
  for(const id of ['settings','accountManagement','attendanceManagement'])document.getElementById(id).style.display='flex';
  document.getElementById('todayOverviewItems').innerHTML='<a class="today-overview-item task" href="mission.html"><span>To do</span>냉장고 점검</a><a class="today-overview-item" href="calendar.html"><span>일정</span>오늘 일정 확인</a>';
  document.getElementById('workingGrid').innerHTML='<div class="working-row"><span class="working-property">One Minute</span><div class="working-people"><span class="working-person">근무자</span></div></div>';
 });
 for(const file of ['property-selector.js','home-display.js','home-cleaning.js'])await page.addScriptTag({content:read(file)});
 await page.evaluate(async()=>{
  OMSHomeCleaning.render(document.getElementById('homeCleaning'),[{id:'p1',name:'One Minute',days:[{day:'2026-12-03',count:2},{day:'2026-12-04',count:1}]}],true);
  await OMSHomeDisplay.mount(await omgSession.require());
 });
 const ids={events:'homeEventsDisplay',today:'todayOverview',cleaning:'homeCleaning',staff:'homeStaffDisplay',menu:'mainMenu'};
 const actual=()=>page.locator('#homeSections > *').evaluateAll(nodes=>nodes.filter(x=>!x.hidden&&x.id!=='workingSection').map(x=>x.id));
 assert.deepEqual(await actual(),order.map(k=>ids[k]),'every section including menu moves in the checked order');
 const list=page.locator('#homeEventsList');
 assert.equal(await page.locator('#homeEventsToggle').count(),0,'Event uses scrolling without an expand arrow');
 assert.equal((await list.boundingBox()).height,52);
 await list.hover();await page.mouse.wheel(0,140);await page.waitForFunction(()=>document.getElementById('homeEventsList').scrollTop>0);
 assert.equal((await list.boundingBox()).height,52,'scrolling keeps the two-row height');
 assert.equal(await list.evaluate(el=>getComputedStyle(el).scrollbarColor),await page.locator('#todayOverviewItems').evaluate(el=>getComputedStyle(el).scrollbarColor),'same scrollbar styling as Today');
 await list.evaluate(el=>el.scrollTop=0);
 await page.evaluate(()=>{layoutOverride=['today','menu','cleaning','events','staff'];dispatchEvent(new Event('pageshow'));});await page.waitForFunction(()=>document.querySelector('#homeSections').firstElementChild.id==='todayOverview');
 for(const width of [320,360,412,716]){
  await page.setViewportSize({width,height:1000});await page.evaluate(()=>scrollTo(0,0));
  const boxes=await page.evaluate(()=>{
   const rect=s=>document.querySelector(s).getBoundingClientRect().toJSON();
   return {icons:['.today-overview-label','#homeCleaning .home-cleaning-icon','#homeEventPicker button'].map(rect),contents:['#todayOverviewItems','#homeCleaning .home-cleaning-scroll','#homeEventsList'].map(rect),overflow:document.documentElement.scrollWidth>innerWidth};
  });
  assert(!boxes.overflow,'page fits viewport');for(const b of boxes.icons){assert.equal(b.width,boxes.icons[0].width);assert.equal(b.height,b.width);assert.equal(b.x,boxes.icons[0].x);}for(const b of boxes.contents)assert.equal(b.x,boxes.contents[0].x,'Today, cleaning and Event content align');
  await page.screenshot({path:`/tmp/oms-home-summary-layout-${width}.png`,fullPage:true});
 }
 await page.evaluate(()=>{layoutOverride=['menu'];dispatchEvent(new Event('pageshow'));});await page.waitForFunction(()=>document.getElementById('homeCleaning').hidden);
 assert.deepEqual(await actual(),['mainMenu']);
 await page.evaluate(()=>{layoutOverride=['events','menu'];dispatchEvent(new Event('pageshow'));});await page.waitForFunction(()=>!document.getElementById('homeEventsDisplay').hidden);assert.deepEqual(await actual(),['homeEventsDisplay','mainMenu']);
 assert.deepEqual(errors,[]);console.log('PASS home layout UI: five checkbox rows, required menu, saved checked order, collapsed categories/events, mobile icon and content alignment, polling visibility');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
