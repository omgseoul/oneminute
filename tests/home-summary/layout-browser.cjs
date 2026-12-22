const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const read=f=>fs.readFileSync(f,'utf8');
(async()=>{const browser=await chromium.launch({headless:true,...(process.env.OMS_CHROMIUM_PATH?{executablePath:process.env.OMS_CHROMIUM_PATH}:{})});try{
 const page=await browser.newPage({viewport:{width:360,height:850},isMobile:true,hasTouch:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  window.setInterval=()=>1;
  const session={sessionKind:'owner',ownerId:'owner-a',propertyId:'p1',accessToken:'test'};
  window.omgSession={require:async()=>session};window.savedCalls=[];window.layoutCalls=[];
  window.omgSupabase={rpc:async(name,args)=>{
   if(name!=='oms_home_display_v4')throw Error('unexpected RPC '+name);
   layoutCalls.push(args);
   let saved=JSON.parse(localStorage.getItem('fixture-layout')||'null')||{layout_sections:['tasks','schedule','menu','cleaning','events','staff'],categories:['booking']};
   if(args.p_preferences){saved=args.p_preferences;localStorage.setItem('fixture-layout',JSON.stringify(saved));savedCalls.push(saved);}
   if(window.layoutOverride)saved={...saved,layout_sections:window.layoutOverride};
   return {data:{ok:true,...saved,property_id:'p1',sections:saved.layout_sections.filter(k=>['events','staff'].includes(k)),today_visible:saved.layout_sections.includes('today'),branches:[{id:'p1',name:'One Minute'}],events:Array.from({length:12},(_,i)=>({kind:'booking',property_name:'One Minute',property_id:'p1',label:'게스트 '+i,target:String(i),arrival:'2026-12-03',departure:'2026-12-06',at_time:'2026-12-03T10:00:00Z'}))}};
  }};
 });
 await page.route('**/*',route=>{const file=new URL(route.request().url()).pathname.slice(1);if(['app.html','home-display-settings.html'].includes(file))return route.fulfill({contentType:'text/html',body:read(file).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'')});if(!file.includes('..')&&fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({path:file});return route.fulfill({status:204,body:''});});
 const bootSettings=async()=>{await page.goto('https://omgworks24.com/home-display-settings.html');await page.addScriptTag({content:read('home-display.js')});await page.locator('#homeDisplayForm').waitFor({state:'visible'});};
 await bootSettings();
 const field=k=>page.locator(`[data-home-section][value="${k}"]`);
 assert.deepEqual(await page.locator('[data-home-section]').evaluateAll(xs=>xs.map(x=>x.value)),['tasks','schedule','menu','cleaning','events','staff']);
 assert(await field('menu').isChecked());assert(await page.locator('#homeEventCategories').isHidden());
 await page.locator('#homeEventSettingsToggle').click();assert(await page.locator('#homeEventCategories').isVisible());await page.locator('#homeEventSettingsToggle').click();assert(await page.locator('#homeEventCategories').isHidden());
 assert(await field('menu').isDisabled(),'basic menu cannot be hidden');
 await page.locator('#homeTasksHelp').click();assert(await page.locator('#homeTasksDescription').isVisible());await page.locator('#homeTasksHelp').click();assert(await page.locator('#homeTasksDescription').isHidden());
 await field('cleaning').uncheck();assert.equal(await page.locator('[data-section-row="cleaning"] output').textContent(),'숨김');
 await field('cleaning').check();assert.equal(await page.locator('[data-section-row="cleaning"] output').textContent(),'4번째','toggle preserves its position');
 await page.locator('[data-drag="menu"]').focus();for(let i=0;i<3;i++)await page.keyboard.press('ArrowDown');
 await page.locator('[data-drag="events"]').focus();for(let i=0;i<3;i++)await page.keyboard.press('ArrowUp');
 const order=['events','tasks','schedule','cleaning','staff','menu'];
 for(let i=0;i<order.length;i++)assert.equal(await page.locator(`[data-section-row="${order[i]}"] output`).textContent(),(i+1)+'번째');
 const handle=await page.locator('[data-drag="staff"]').boundingBox(),target=await page.locator('[data-drag="events"]').boundingBox();
 await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);await page.mouse.down();await page.mouse.move(target.x+target.width/2,target.y+target.height/2);await page.mouse.up();
 assert.equal(await page.locator('[data-section-row]').first().getAttribute('data-section-row'),'staff','pointer drag reorders');
 await page.locator('[data-drag="staff"]').focus();for(let i=0;i<4;i++)await page.keyboard.press('ArrowDown');
 await page.locator('button[type=submit]').click();await page.waitForFunction(()=>savedCalls.length===1);assert.deepEqual(await page.evaluate(()=>savedCalls[0].layout_sections),order);
 await bootSettings();for(let i=0;i<order.length;i++)assert.equal(await page.locator(`[data-section-row="${order[i]}"] output`).textContent(),(i+1)+'번째');
 for(const [tasks,schedule] of [[false,true],[true,false],[false,false],[true,true]]){
  await field('tasks').setChecked(tasks);await field('schedule').setChecked(schedule);await page.locator('button[type=submit]').click();await page.waitForFunction(()=>document.getElementById('homeDisplayStatus').textContent==='저장했습니다.');
  await bootSettings();assert.equal(await field('tasks').isChecked(),tasks);assert.equal(await field('schedule').isChecked(),schedule);
 }
 for(let i=0;i<order.length;i++){
  const current=await page.locator('[data-section-row]').evaluateAll((rows,key)=>rows.findIndex(r=>r.dataset.sectionRow===key),order[i]);
  await page.locator(`[data-drag="${order[i]}"]`).focus();for(let n=current;n>i;n--)await page.keyboard.press('ArrowUp');
 }
 await page.locator('button[type=submit]').click();await bootSettings();
 for(const width of [320,360,390,768]){await page.setViewportSize({width,height:850});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));}
 await page.setViewportSize({width:390,height:850});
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
 const ids={events:'homeEventsDisplay',tasks:'todayOverview',schedule:'homeSchedule',cleaning:'homeCleaning',staff:'homeStaffDisplay',menu:'mainMenu'};
 const actual=()=>page.locator('#homeSections > *').evaluateAll(nodes=>nodes.filter(x=>!x.hidden&&x.id!=='workingSection').map(x=>x.id));
 assert.deepEqual(await actual(),order.map(k=>ids[k]),'every section including menu moves in the checked order');
 const visualOrder=await page.locator('#homeSections > *').evaluateAll(nodes=>nodes.filter(x=>!x.hidden&&x.id!=='workingSection').sort((a,b)=>a.getBoundingClientRect().top-b.getBoundingClientRect().top).map(x=>x.id));
 assert.deepEqual(visualOrder,order.map(k=>ids[k]),'saved order is also the visible order');
 const list=page.locator('#homeEventsList');
 assert.equal(await page.locator('#homeEventsToggle').count(),0,'Event uses scrolling without an expand arrow');
 assert.equal((await list.boundingBox()).height,52);
 await list.hover();await page.mouse.wheel(0,140);await page.waitForFunction(()=>document.getElementById('homeEventsList').scrollTop>0);
 assert.equal((await list.boundingBox()).height,52,'scrolling keeps the two-row height');
 assert.equal(await list.evaluate(el=>getComputedStyle(el).scrollbarColor),await page.locator('#todayOverviewItems').evaluate(el=>getComputedStyle(el).scrollbarColor),'same scrollbar styling as Today');
 await list.evaluate(el=>el.scrollTop=0);
 await page.evaluate(()=>{layoutOverride=['tasks','schedule','menu','cleaning','events','staff'];dispatchEvent(new Event('pageshow'));});await page.waitForFunction(()=>document.querySelector('#homeSections').firstElementChild.id==='todayOverview');
 for(const width of [320,360,412,716]){
  await page.setViewportSize({width,height:1000});await page.evaluate(()=>scrollTo(0,0));
  const boxes=await page.evaluate(()=>{
   const rect=s=>document.querySelector(s).getBoundingClientRect().toJSON();
   return {icons:['.today-overview-label','#homeCleaning .home-cleaning-icon','#homeEventPicker button'].map(rect),contents:['#todayOverviewItems','#homeCleaning .home-cleaning-scroll','#homeEventsList'].map(rect),cleaning:rect('#homeCleaning'),overflow:document.documentElement.scrollWidth>innerWidth};
  });
  const metrics=await page.locator('.home-stat').evaluateAll(xs=>xs.map(e=>e.getBoundingClientRect().toJSON()));assert.equal(metrics.length,4);assert(metrics.every(r=>r.y===metrics[0].y&&r.height<75),'four compact summary cards remain on one row');
  assert(!boxes.overflow,'page fits viewport');for(const b of boxes.icons){assert.equal(b.width,30);assert.equal(b.height,b.width);}
  assert.equal(boxes.icons[0].x,boxes.icons[2].x,'Today and Event controls align');
  assert.equal(boxes.contents[0].x,boxes.contents[2].x,'Today and Event content align');
  assert.equal(boxes.icons[1].x,boxes.icons[0].x,'cleaning control shares the left icon column');
  assert.equal(boxes.contents[1].x,boxes.contents[0].x,'cleaning table shares the content column');
  assert.equal(boxes.cleaning.height,66,'cleaning matches the two-row summary height');
  const heading=await page.locator('.home-cleaning-title').boundingBox(),today=await page.locator('.home-cleaning-grid strong').first().boundingBox();
  assert.equal(heading.x,today.x);assert(heading.y<today.y,'title is immediately above Today');
  await page.screenshot({path:`/tmp/oms-home-summary-layout-${width}.png`,fullPage:true});
 }
 // Mobile text enlargement must not expand cleaning rows or shrink their text.
 for(const width of [320,390,412])for(const scale of [1,1.3,1.5]){
  await page.setViewportSize({width,height:1000});
  await page.evaluate(scale=>document.documentElement.style.webkitTextSizeAdjust=(scale*100)+'%',scale);
  // Icons and real two-digit counts must fit together on narrow, enlarged mobile text.
  for(const values of [[13,1,6,0],[99,99,99,99]]){
   const cards=await page.evaluate(values=>{
    const bounds=e=>e.getBoundingClientRect().toJSON();
    const textBounds=e=>{const range=document.createRange();range.selectNodeContents(e);return range.getBoundingClientRect().toJSON();};
    return [...document.querySelectorAll('.home-stat')].map((card,i)=>{
     const number=card.querySelector('strong'),icon=card.querySelector('svg'),label=card.querySelector('.home-stat-label');
     number.textContent=String(values[i]);
     return {card:bounds(card),number:textBounds(number),icon:bounds(icon),label:textBounds(label),section:card.dataset.homeSection};
    });
   },values);
   assert.deepEqual(cards.map(c=>c.section),['tasks','schedule','cleaning','staff']);
   for(const c of cards){
    assert(c.card.height<75,'icon summary remains compact with enlarged text');
    assert(c.icon.right<=c.number.left+.5,'icon and count never overlap');
    for(const box of [c.icon,c.number,c.label])assert(box.left>=c.card.left-.5&&box.right<=c.card.right+.5&&box.top>=c.card.top-.5&&box.bottom<=c.card.bottom+.5,'summary content fits: '+JSON.stringify({width,scale,values,card:c,box}));
   }
  }
  for(const [branches,owner] of [[0,true],[1,true],[4,true],[5,true],[6,true],[1,false]]){
   await page.evaluate(({branches,owner})=>{
    const names=['One Minute','omghouse','seoulnest','lazybear','fifth','sixth'];
    OMSHomeCleaning.render(document.getElementById('homeCleaning'),names.slice(0,branches).map((name,i)=>({id:'p'+i,name,days:[{day:'2026-12-19',count:[3,1,2,0,4,5][i]},{day:'2026-12-20',count:[12,3,7,0,8,9][i]},{day:'2026-12-21',count:10}]})),owner);
   },{branches,owner});
   const sizing=await page.evaluate(()=>{
    const card=document.getElementById('homeCleaning').getBoundingClientRect();
    const counts=[...document.querySelectorAll('#homeCleaning .home-cleaning-count')];
    return {heights:['todayOverview','homeSchedule','homeCleaning','homeEventsDisplay'].map(id=>document.getElementById(id).getBoundingClientRect().height),fonts:counts.map(e=>parseFloat(getComputedStyle(e).fontSize)),cellsFit:counts.every(e=>{const r=e.getBoundingClientRect();return r.top>=card.top&&r.bottom<=card.bottom;}),more:!!document.querySelector('#homeCleaning .home-cleaning-more'),overflow:document.documentElement.scrollWidth>innerWidth};
   });
   assert.equal(sizing.heights[2],66,'cleaning height is unchanged');for(const index of [0,1])assert.equal(sizing.heights[index],66,'fixed task and schedule viewport');assert(Math.abs(sizing.heights[3]-65.4)<.04,'feed height is unchanged');
   assert(sizing.fonts.every(n=>Math.abs(n-13*scale)<.02),'mobile font enlargement is preserved');
   assert(sizing.cellsFit,'all cleaning counts remain inside the card');
   assert.equal(sizing.more,branches>5);assert(!sizing.overflow);
   if(branches>5){const more=page.locator('.home-cleaning-more');assert(await more.isVisible());assert.equal(await more.getAttribute('href'),'online.html#cleaning');const link=await more.boundingBox(),icon=await page.locator('#homeCleaning>.home-cleaning-icon').boundingBox();const grid=await page.locator('.home-cleaning-grid').boundingBox();assert(link.y>=icon.y+icon.height&&link.x+link.width<=grid.x,'more link stays below the icon without covering cleaning counts');}
   if(width===390&&scale===1.3&&branches===4)await page.screenshot({path:'/tmp/oms-home-cleaning-mobile-130.png',fullPage:true});
  }
 }
 await page.evaluate(()=>document.documentElement.style.removeProperty('-webkit-text-size-adjust'));
 await page.evaluate(()=>{layoutOverride=['menu'];dispatchEvent(new Event('pageshow'));});await page.waitForFunction(()=>document.getElementById('homeCleaning').hidden);assert(await page.locator('#todayOverview').isHidden());assert(await page.locator('#homeSchedule').isHidden());
 assert.deepEqual(await actual(),['mainMenu']);
 await page.evaluate(()=>{layoutOverride=['events','menu'];dispatchEvent(new Event('pageshow'));});await page.waitForFunction(()=>!document.getElementById('homeEventsDisplay').hidden);assert.deepEqual(await actual(),['homeEventsDisplay','mainMenu']);
 await page.goto('https://omgworks24.com/app.html');
 await page.addScriptTag({content:read('home-display.js')});
 await page.evaluate(async()=>{
  document.documentElement.classList.remove('omg-booting');document.getElementById('appShell').classList.add('ready');
  layoutOverride=['staff','cleaning','events','menu','schedule','tasks'];
  await OMSHomeDisplay.mount({sessionKind:'staff',accessToken:'staff-token',propertyId:'p1'});
 });
 assert.deepEqual(await actual(),['homeStaffDisplay','homeCleaning','mainMenu','homeSchedule','todayOverview'],'staff shares administrator order while owner feed stays private');
 assert(await page.locator('#homeEventsDisplay').isHidden());
 assert(await page.evaluate(()=>layoutCalls.every(c=>c.p_preferences===null&&c.p_feed===false&&c.p_property_ids===null)),'staff only requests workplace layout');
 await page.evaluate(()=>{layoutOverride=['schedule','menu'];dispatchEvent(new Event('pageshow'));});
 await page.waitForFunction(()=>document.getElementById('homeStaffDisplay').hidden);
 assert.deepEqual(await actual(),['homeSchedule','mainMenu'],'staff follows later administrator changes on return');
 assert.deepEqual(errors,[]);console.log('PASS home layout UI: ranked toggle rows, required menu, pointer and keyboard reorder, saved order, staff layout refresh, mobile alignment and enlarged text');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});


