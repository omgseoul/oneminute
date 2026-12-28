const {_electron:electron}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {fixture}=require('./fixture.cjs');
(async()=>{
  const f=await fixture(),data=fs.mkdtempSync(path.join(os.tmpdir(),'oms-desktop-test-')),out=path.resolve(__dirname,'../test-output');fs.mkdirSync(out,{recursive:true});
  let app;
  const launch=()=>electron.launch({args:[path.resolve(__dirname,'..')],env:{...process.env,OMS_DESKTOP_TEST:'1',OMS_TEST_ORIGIN:f.origin,OMS_TEST_DATA:data},timeout:60000});
  async function widget(kind){const existing=app.windows().find(p=>p.url().includes('kind='+kind));if(existing)return existing;const wait=app.waitForEvent('window');await main.evaluate(k=>OMSDesktop.showWidget(k),kind);const page=await wait;await page.waitForLoadState('domcontentloaded');return page;}
  let main;
  try{
    app=await launch();main=await app.firstWindow();await main.locator('#login').waitFor();
    const cal=await widget('calendar'),todo=await widget('todo');
    await cal.getByText('앱에서 로그인하면 일정과 To do가 표시됩니다.').waitFor();
    await main.click('#login');await cal.locator('.day').first().waitFor();await todo.locator('.task-row').first().waitFor();
    assert.equal(await todo.locator('.task-row').count(),2);assert.equal(await cal.locator('#property option').count(),2);assert.equal(await cal.locator('#days img').count(),0);
    assert.equal(await cal.evaluate(()=>typeof require),'undefined');assert.equal(await cal.evaluate(()=>typeof process),'undefined');
    await assert.rejects(()=>cal.evaluate(()=>OMSDesktop.openPage('calendar',{date:'bad'})));
    const secure=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().every(w=>{const p=w.webContents.getLastWebPreferences();return p.contextIsolation&&p.sandbox&&!p.nodeIntegration;}));assert.equal(secure,true);
    console.log('PASS shared login, scoped properties, safe content, secure renderer and IPC validation');
    await cal.selectOption('#view','fortnight');await cal.waitForFunction(()=>document.querySelectorAll('.day').length===14);await cal.selectOption('#view','month');await cal.waitForFunction(()=>document.querySelectorAll('.day').length>=28);
    const original=await cal.locator('#periodTitle').innerText();await cal.click('#next');await cal.waitForFunction(x=>document.querySelector('#periodTitle').textContent!==x,original);await cal.click('#periodTitle');await cal.waitForFunction(x=>document.querySelector('#periodTitle').textContent===x,original);
    assert.equal(await cal.evaluate(()=>document.querySelector('.legend').getBoundingClientRect().bottom<=document.querySelector('footer').getBoundingClientRect().top),true);
    await cal.uncheck('#eventsVisible');assert.equal(await cal.locator('[data-kind=event]').count(),0);await cal.check('#eventsVisible');
    await cal.click('#pin');await cal.waitForFunction(()=>document.querySelector('#pin').getAttribute('aria-pressed')==='true');
    await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('kind=calendar'));w.setBounds({x:80,y:90,width:480,height:570});});
    await cal.screenshot({path:path.join(out,'calendar-widget.png')});await todo.screenshot({path:path.join(out,'todo-widget.png')});
    console.log('PASS calendar navigation, two-week view, visibility toggles, resize and always-on-top');
    f.state.failComplete=true;await todo.locator('.task-check').first().click();await todo.locator('#status').filter({hasText:'완료되지 않았습니다.'}).waitFor();assert.equal(await todo.locator('.task-row').count(),2);
    f.state.failComplete=false;await todo.locator('.task-check').first().click();await todo.waitForFunction(()=>document.querySelectorAll('.task-row').length===1);assert.deepEqual(f.state.completed,[f.ids[0]]);
    const writes=f.state.calls.filter(c=>c.name==='complete_mission').length;await todo.locator('.task-check').first().click();await main.waitForURL('**/mission.html?*');assert.equal(new URL(main.url()).searchParams.get('task'),f.ids[1]);assert.equal(f.state.calls.filter(c=>c.name==='complete_mission').length,writes);
    console.log('PASS completion rollback/success, photo-required task opens existing editor without completing');
    f.state.offline=true;await todo.click('#refresh');await todo.locator('#status').filter({hasText:'이전 내역 표시'}).waitFor();assert.equal(await todo.locator('.task-row').count(),1);f.state.offline=false;await todo.click('#refresh');await todo.locator('#status').filter({hasText:'갱신'}).waitFor();
    await main.click('#logout');await todo.locator('#login').waitFor();assert.equal(await todo.locator('.task-row').count(),0);assert.equal(await cal.locator('.day').count(),0);
    await main.click('#login');await cal.locator('.day').first().waitFor();
    // Logout during a delayed request must not resurrect another session's data.
    f.state.delay=80;await todo.evaluate(()=>OMSDesktop.refreshWidgets());await main.click('#logout');await new Promise(r=>setTimeout(r,300));assert.equal(await todo.locator('.task-row').count(),0);f.state.delay=0;
    await main.click('#login');await todo.locator('.task-row').first().waitFor();
    console.log('PASS offline retention, recovery, logout purge and in-flight session race');
    await main.evaluate(()=>OMSDesktop.command('close'));
    assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().filter(w=>w.webContents.getURL().includes('kind=')).every(w=>w.isVisible())),true);
    await app.close();app=await launch();main=app.windows().find(p=>!p.url().includes('kind='))||await app.firstWindow();
    await new Promise(r=>setTimeout(r,600));
    const calAgain=app.windows().find(p=>p.url().includes('kind=calendar'));assert.ok(calAgain);await calAgain.locator('.day').first().waitFor();
    const restored=await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('kind=calendar'));return {bounds:w.getBounds(),pin:w.isAlwaysOnTop()};});assert.equal(restored.pin,true);assert.equal(restored.bounds.width,480);assert.equal(restored.bounds.height,570);
    console.log('PASS close-to-tray, session persistence, widget reopen, size/position and pin restoration');
  }catch(error){if(app){for(const [i,page]of app.windows().entries()){await page.screenshot({path:path.join(out,`failure-${i}.png`)}).catch(()=>{});}}throw error;}finally{if(app)await app.close();await new Promise(r=>f.server.close(r));fs.rmSync(data,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1)});
