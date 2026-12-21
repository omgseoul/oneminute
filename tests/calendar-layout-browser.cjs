const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  for(const viewport of [{width:320,height:640},{width:360,height:740},{width:384,height:740},{width:412,height:840},{width:800,height:840}]){
   const page=await browser.newPage({viewport}),errors=[];
   page.on('pageerror',error=>errors.push(error.message));
   await page.route('https://oms.test/**',route=>{
    const name=new URL(route.request().url()).pathname.slice(1);
    try{let body=fs.readFileSync(name);if(name.endsWith('.html'))body=body.toString().replace(/<script[\s\S]*?<\/script>/g,'');return route.fulfill({body,contentType:name.endsWith('.css')?'text/css':name.endsWith('.svg')?'image/svg+xml':'text/html'});}
    catch{return route.fulfill({status:404,body:''});}
   });
   await page.goto('https://oms.test/calendar.html');
   await page.evaluate(()=>{
    Date.now=()=>Date.parse('2026-12-19T01:00:00Z');
    const events=Array.from({length:15},(_,i)=>({id:'event-'+i,title:'객실 점검 '+i,all_day:true,start_at:'2026-12-18T15:00:00Z',end_at:'2026-12-19T15:00:00Z',can_edit:true}));
    for(const date of ['2027-01-01','2027-01-31'])events.push({id:date,title:'월말 점검',start_at:date+'T01:00:00Z',end_at:date+'T02:00:00Z',can_edit:true});
    window.omgSession={require:async()=>({sessionKind:'owner',ownerId:'owner',propertyId:'one',accessToken:'fixture',timezone:'Asia/Seoul'})};
    window.omgTransition={ready(){document.documentElement.classList.remove('omg-booting');document.documentElement.classList.add('omg-revealing');}};
    window.omgWorkConfig={load:async()=>({property:{property_id:'one'}})};
    window.OMSTargetPicker={load:async()=>({people:[],properties:[]}),mount:()=>({destroy(){},setDisabled(){}})};
    window.OMSWorkerTasks={events:x=>x};window.OMSMissionTasks={load:async()=>({missions:[]}),pending:x=>x,privateAction:async()=>({items:[]})};
    window.omgSupabase={rpc:async name=>({data:name==='list_property_shares'?{ok:true,properties:[{property_id:'one',property_name:'One Minute',is_own:true},{property_id:'two',property_name:'OMG House',permissions:['missions']}]}:{ok:true,events,tasks:[],employees:[]}})};
   });
   await page.addScriptTag({path:'property-selector.js'});
   await page.addScriptTag({path:'calendar.js'});
   await page.addScriptTag({path:'oms-shell.js'});
   await page.waitForSelector('.calendar-month');
   const settle=()=>page.evaluate(async()=>{await document.fonts.ready;await Promise.all(document.getAnimations().map(a=>a.finished.catch(()=>{})));await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);});
   await settle();
   async function checkMonth(expectedCells){
    await settle();
    const m=await page.evaluate(()=>{
     const rect=selector=>{const r=document.querySelector(selector).getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,height:r.height};};
     const cells=[...document.querySelectorAll('.calendar-day')];
     return {height:innerHeight,scroll:document.documentElement.scrollHeight,width:innerWidth,scrollWidth:document.documentElement.scrollWidth,
      header:rect('.oms-header'),toolbar:rect('.calendar-toolbar'),title:rect('#rangeTitle'),prev:rect('#prevButton'),next:rect('#nextButton'),board:rect('#calendarBoard'),actions:rect('#viewButtons'),footer:rect('.oms-bottom'),
      count:cells.length,clipped:cells.some(el=>el.scrollHeight>el.clientHeight+1),legend:rect('.calendar-legend')};
    });
    assert.equal(m.count,expectedCells);
    assert(m.scroll<=m.height+1,`no empty vertical scroll ${JSON.stringify({viewport,m})}`);
    assert(m.scrollWidth<=m.width,'no horizontal overflow');
    assert(m.toolbar.top-m.header.bottom>=0&&m.toolbar.top-m.header.bottom<=5,'compact gap below navy header');
    assert(m.prev.right<=m.title.left&&m.title.right<=m.next.left,'arrows flank the month title');
    assert(m.title.left-m.prev.right<=9&&m.next.left-m.title.right<=9,'arrows stay beside the title');
    assert(m.actions.left>=m.next.right&&m.actions.right<=m.width,'small view controls fit right of date');
    for(const item of [m.prev,m.next,m.actions])assert(Math.abs((item.top+item.bottom-m.title.top-m.title.bottom)/2)<1,'period controls vertically centered');
    assert(m.legend.bottom<=m.footer.top-8,'calendar content clears bottom navigation');
    assert.equal(await page.locator('#addEvent,.calendar-floating-actions').count(),0);
    assert(!m.clipped,'date numbers, two previews and remaining count stay visible');
    assert.equal(await page.locator('#todayButton').count(),0);
   }
   await checkMonth(35);
   assert.equal(await page.locator('#rangeTitle').textContent(),'2026년 12월');
   assert.equal(await page.locator('.calendar-day[data-date="2026-12-19"] .calendar-more').textContent(),'+13건');
   await page.locator('#nextButton').click();await page.waitForFunction(()=>document.querySelector('#rangeTitle').textContent==='2027년 1월');
   await checkMonth(42);
   await page.locator('#prevButton').click();await page.waitForFunction(()=>document.querySelector('#rangeTitle').textContent==='2026년 12월');
   await checkMonth(35);
   await page.locator('.calendar-day[data-date="2026-12-20"]').click();await page.waitForSelector('#eventDialog[open]');await page.keyboard.press('Escape');
   await page.locator('[data-view=day]').click();await page.waitForSelector('.calendar-day-view');
   assert.equal(await page.locator('.calendar-day-entry').count(),15);
   await page.locator('.calendar-day-entry').last().scrollIntoViewIfNeeded();
   assert(await page.locator('.calendar-day-entry').last().evaluate(el=>el.getBoundingClientRect().bottom<=document.querySelector('.oms-bottom').getBoundingClientRect().top),'long daily content remains accessible');
   await page.locator('#nextButton').click();await page.waitForFunction(()=>!!document.querySelector('.calendar-day-view .calendar-empty'));await settle();
   assert(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight+1),'empty daily view has no blank scroll');
   await page.locator('[data-view=month]').click();await page.waitForSelector('.calendar-month');await checkMonth(35);
   if(viewport.width===384){
    await page.screenshot({path:'/tmp/calendar-compact-month.png',fullPage:true});
    await page.addStyleTag({content:'.oms-bottom{padding-bottom:24px!important}'});await settle();await checkMonth(35);
    await page.setViewportSize({width:384,height:640});await checkMonth(35);
    await page.locator('#nextButton').click();await page.waitForFunction(()=>document.querySelector('#rangeTitle').textContent==='2027년 1월');await checkMonth(42);
   }
   assert.deepEqual(errors,[]);await page.close();
  }
  console.log('PASS compact calendar: 320–800px, five/six weeks, month/year navigation, no blank scroll, safe-area/resize, visible previews and accessible long daily content');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});

