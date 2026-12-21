const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{const browser=await chromium.launch({headless:true});try{
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://calendar.test/**',r=>{const file=new URL(r.request().url()).pathname.slice(1);if(!fs.existsSync(file))return r.fulfill({status:204,body:''});if(file.endsWith('.html'))return r.fulfill({contentType:'text/html',body:fs.readFileSync(file,'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'')});return r.fulfill({path:file});});
 async function open(user='worker-a'){
  await page.goto('https://calendar.test/calendar.html');
  await page.evaluate(id=>{
   Date.now=()=>Date.parse('2026-12-21T03:00:00Z');
   window.omgSession={require:async()=>({sessionKind:'staff',employeeId:id,accessToken:'fixture',timezone:'Asia/Seoul'})};
   window.omgTransition={ready(){document.documentElement.classList.remove('omg-booting');}};
   window.OMSWorkerTasks={events:x=>x};window.OMSMissionTasks={load:async()=>({missions:[{id:'task',title:'오늘 할 일',due_at:'2026-12-21T14:59:00Z'}]}),pending:x=>x,section:()=>'',propertyTag:()=>''};
   window.omgSupabase={rpc:async()=>({data:{ok:true,events:[{id:'event',title:'오늘 일정',start_at:'2026-12-21T01:00:00Z',end_at:'2026-12-21T05:00:00Z'}],employees:[]}})};
  },user);
  await page.addScriptTag({path:'calendar.js'});await page.addScriptTag({path:'oms-shell.js'});await page.locator('#calendarBoard [data-kind]').first().waitFor();
 }
 await open();
 assert.equal(await page.locator('.oms-bottom').count(),1,'OMS calendar retains OMS navigation');
 for(const mode of ['month','week','day']){
  await page.locator('[data-view='+mode+']').click();await page.waitForFunction(v=>document.querySelector('#calendarBoard').dataset.calendarView===v,mode);
  assert(await page.locator('#calendarBoard [data-kind=event]').count());assert(await page.locator('#calendarBoard [data-kind=task]').count());
  const before=await page.locator('.calendar-toolbar').boundingBox();
  await page.getByRole('checkbox',{name:'일정',exact:true}).uncheck();
  assert.equal(await page.locator('#calendarBoard [data-kind=event]').count(),0,mode+' hides only events');assert(await page.locator('#calendarBoard [data-kind=task]').count());
  await page.getByRole('checkbox',{name:'To do',exact:true}).uncheck();assert.equal(await page.locator('#calendarBoard [data-kind]').count(),0,mode+' can hide both');
  await page.getByRole('checkbox',{name:'일정',exact:true}).check();assert(await page.locator('#calendarBoard [data-kind=event]').count());assert.equal(await page.locator('#calendarBoard [data-kind=task]').count(),0);
  await page.getByRole('checkbox',{name:'To do',exact:true}).check();assert(await page.locator('#calendarBoard [data-kind=task]').count());
  assert.deepEqual(await page.locator('.calendar-toolbar').boundingBox(),before,'filtering never moves date controls');
 }
 await page.locator('[data-view=month]').click();await page.waitForSelector('.calendar-month');
 for(const width of [320,390,768]){
  await page.setViewportSize({width,height:844});
  const labels=await page.locator('.calendar-visibility label').evaluateAll(els=>els.map(el=>{const r=n=>n.getBoundingClientRect(),input=r(el.querySelector('input')),text=r(el.querySelector('span')),color=r(el.querySelector('i'));return {ordered:input.right<=text.left&&text.right<=color.left,inside:color.right<=innerWidth,fill:getComputedStyle(el.querySelector('i')).backgroundColor};}));
  assert(labels.every(x=>x.ordered&&x.inside),'checkbox, label, color square order fits '+width);assert.notEqual(labels[0].fill,labels[1].fill);
 }
 await page.screenshot({path:'/tmp/oms-calendar-checkboxes.png'});
 await page.locator('#showCalendarTasks').uncheck();await open();
 assert.equal(await page.locator('#showCalendarTasks').isChecked(),false,'selection survives reload');assert.equal(await page.locator('#calendarBoard [data-kind=task]').count(),0);
 await open('worker-b');assert(await page.locator('#showCalendarTasks').isChecked(),'other accounts keep their own selection');
 assert.deepEqual(errors,[]);console.log('PASS OMS calendar: month/week/day filtering, checkbox color legends, persistence and account isolation');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
