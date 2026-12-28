const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {fixture}=require('./fixture.cjs');
(async()=>{const f=await fixture(),out=path.resolve(__dirname,'../test-output');fs.mkdirSync(out,{recursive:true});
 const browser=await chromium.launch({headless:true,...(process.env.OMS_CHROMIUM?{executablePath:process.env.OMS_CHROMIUM}:{})});
 try{
  for(const width of [320,440,720]){
   const context=await browser.newContext({viewport:{width,height:560}}),main=await context.newPage();await main.goto(f.origin+'/calendar.html');await main.click('#login');
   const cal=await context.newPage(),todo=await context.newPage();await cal.goto(f.origin+'/calendar-widget.html?kind=calendar');await todo.goto(f.origin+'/calendar-widget.html?kind=todo');
   await cal.locator('.day').first().waitFor();await todo.locator('.task-row').first().waitFor();assert.equal(await todo.locator('.task-row').count(),2);
   assert.equal(await cal.locator('#property option').count(),2);assert.equal(await cal.locator('#days img').count(),0);assert.equal(await cal.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.equal(await todo.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await cal.selectOption('#view','fortnight');await cal.waitForFunction(()=>document.querySelectorAll('.day').length===14);await cal.selectOption('#view','month');await cal.waitForFunction(()=>document.querySelectorAll('.day').length>=28);
   for(const height of [400,520,800]){await cal.setViewportSize({width,height});assert.equal(await cal.evaluate(()=>document.querySelector('.legend').getBoundingClientRect().bottom<=document.querySelector('footer').getBoundingClientRect().top),true);await cal.uncheck('#eventsVisible');await cal.check('#eventsVisible');}await cal.setViewportSize({width,height:560});
   await cal.uncheck('#eventsVisible');assert.equal(await cal.locator('[data-kind=event]').count(),0);await cal.check('#eventsVisible');
   f.state.failComplete=true;await todo.locator('.task-check').first().click();await todo.locator('#status').filter({hasText:'완료되지 않았습니다.'}).waitFor();assert.equal(await todo.locator('.task-row').count(),2);
   f.state.failComplete=false;await todo.locator('.task-check').first().click();await todo.waitForFunction(()=>document.querySelectorAll('.task-row').length===1);
   f.state.offline=true;await todo.click('#refresh');await todo.locator('#status').filter({hasText:'이전 내역 표시'}).waitFor();assert.equal(await todo.locator('.task-row').count(),1);f.state.offline=false;
   await cal.screenshot({path:path.join(out,`calendar-${width}.png`)});await todo.screenshot({path:path.join(out,`todo-${width}.png`)});
   await main.click('#logout');await todo.locator('#login').waitFor();assert.equal(await todo.locator('.task-row').count(),0);assert.equal(await cal.locator('.day').count(),0);
   await main.click('#login');await todo.locator('.task-row').first().waitFor();f.state.delay=100;await todo.evaluate(()=>document.getElementById('refresh').click());await main.click('#logout');await new Promise(r=>setTimeout(r,350));assert.equal(await todo.locator('.task-row').count(),0);f.state.delay=0;
   console.log('PASS widget login/filter/layout/calendar/complete/offline/logout/race',width);f.state.completed=[];await context.close();
  }
  const context=await browser.newContext(),main=await context.newPage();await main.goto(f.origin+'/calendar.html');await main.click('#login');
  const business=await context.newPage(),personal=await context.newPage();await business.goto(f.origin+'/calendar-widget.html?kind=todo&scope=business');await personal.goto(f.origin+'/calendar-widget.html?kind=todo&scope=personal');
  await business.locator('.task-row').first().waitFor();await personal.locator('.task-row').first().waitFor();assert.equal(await business.locator('.task-row').count(),2);assert.equal(await personal.locator('.task-row').count(),1);
  await business.selectOption('#property',f.fakeSession.propertyId);await business.reload();await personal.reload();await business.locator('.task-row').first().waitFor();await personal.locator('.task-row').first().waitFor();assert.equal(await business.locator('#property').inputValue(),f.fakeSession.propertyId);assert.equal(await personal.locator('#property').inputValue(),'');assert.equal(await personal.locator('#scope').inputValue(),'personal');
  await personal.locator('.task-check').click();await personal.waitForFunction(()=>document.querySelectorAll('.task-row').length===0);assert.equal(await business.locator('.task-row').count(),2);assert.deepEqual(f.state.privateCompleted,[f.privateId]);
  await main.click('#logout');await business.locator('#login').waitFor();await personal.locator('#login').waitFor();assert.equal(await business.locator('.task-row').count(),0);assert.equal(await personal.locator('.task-row').count(),0);
  await main.evaluate(()=>{localStorage.setItem('omg_work_session',JSON.stringify({accessToken:'staff',sessionKind:'staff',employeeId:'staff',propertyId:'test'}));dispatchEvent(new Event('omg:session-changed'));});await personal.getByText('개인 To do는 관리자 계정에서 사용할 수 있습니다.').waitFor();assert.equal(await personal.locator('.task-row').count(),0);
  console.log('PASS simultaneous scoped widgets, separate filters, completion isolation and logout/access boundaries');await context.close();
  f.state.completed=[];f.state.privateCompleted=[];
  const multi=await browser.newContext({viewport:{width:410,height:390}}),login=await multi.newPage();await login.goto(f.origin+'/calendar.html');await login.click('#login');
  const ids=['todo-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','todo-bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','todo-cccccccc-cccc-4ccc-8ccc-cccccccccccc'],panes=[];
  for(const id of ids){const pane=await multi.newPage();await pane.goto(f.origin+'/calendar-widget.html?kind=todo&widget='+id);await pane.locator('.task-row').first().waitFor();panes.push(pane);assert(await pane.locator('#scope').isVisible());}
  await panes[0].selectOption('#property',f.fakeSession.propertyId);
  await panes[1].selectOption('#scope','personal');await panes[1].waitForFunction(()=>document.querySelectorAll('.task-row').length===1);
  await panes[2].selectOption('#roles','admin');await panes[2].getByText('미완료 할 일이 없습니다.').waitFor();
  for(const pane of panes){await pane.reload();await pane.locator('#content').waitFor();}
  assert.equal(await panes[0].locator('#property').inputValue(),f.fakeSession.propertyId);assert.equal(await panes[0].locator('#scope').inputValue(),'business');
  assert.equal(await panes[1].locator('#scope').inputValue(),'personal');assert.equal(await panes[1].locator('.task-row').count(),1);
  assert.equal(await panes[2].locator('#roles').inputValue(),'admin');assert.equal(await panes[2].locator('#property').inputValue(),'');
  await panes[1].selectOption('#scope','business');await panes[1].waitForFunction(()=>document.querySelectorAll('.task-row').length===2);assert.equal(await panes[2].locator('.task-row').count(),0);
  // Migrate 1.1 filters once, then keep the migrated window independently editable.
  await login.evaluate(owner=>localStorage.setItem('oms.windows.widget.v1:todo:owner:'+owner+':personal',JSON.stringify({scope:'personal',roles:'both',property:''})),f.fakeSession.ownerId);
  const migrated=await multi.newPage();await migrated.goto(f.origin+'/calendar-widget.html?kind=todo&widget=todo-personal&initial_scope=personal');await migrated.locator('.task-row').first().waitFor();assert.equal(await migrated.locator('#scope').inputValue(),'personal');assert(await migrated.locator('#scope').isVisible());
  await migrated.selectOption('#scope','business');await migrated.selectOption('#property',f.fakeSession.propertyId);await migrated.reload();await migrated.locator('#content').waitFor();assert.equal(await migrated.locator('#scope').inputValue(),'business');assert.equal(await migrated.locator('#property').inputValue(),f.fakeSession.propertyId);
  await panes[0].screenshot({path:path.join(out,'todo-independent-business.png')});await panes[2].screenshot({path:path.join(out,'todo-independent-role.png')});
  await login.click('#logout');for(const pane of panes){await pane.locator('#login').waitFor();assert.equal(await pane.locator('.task-row').count(),0);}
  await login.evaluate(()=>{localStorage.setItem('omg_work_session',JSON.stringify({accessToken:'staff',sessionKind:'staff',employeeId:'staff',propertyId:'test'}));dispatchEvent(new Event('omg:session-changed'));});
  for(const pane of panes){await pane.locator('#content').waitFor();assert.equal(await pane.locator('#scope').inputValue(),'business');assert(await pane.locator('#scope').isHidden());assert.equal(await pane.getByText('개인 일정 준비').count(),0);}
  console.log('PASS multiple instance filters, reload persistence, editable legacy migration and account isolation');await multi.close();

 }finally{await browser.close();await new Promise(r=>f.server.close(r));}
})().catch(e=>{console.error(e);process.exit(1)});
