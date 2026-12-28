const {_electron:electron}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {fixture}=require('./fixture.cjs');
(async()=>{
  const f=await fixture(),data=fs.mkdtempSync(path.join(os.tmpdir(),'oms-desktop-test-')),out=path.resolve(__dirname,'../test-output');fs.mkdirSync(out,{recursive:true});
  let app;
  const probeExe=path.join(out,'desktop-probe.exe');if(process.platform==='win32')require('../scripts/native.cjs').compile(path.join(__dirname,'DesktopProbe.cs'),probeExe);
  const probe=(command,handles=[])=>JSON.parse(require('node:child_process').execFileSync(probeExe,[command,...handles],{encoding:'utf8',windowsHide:true,timeout:15000}));
  const matches=(page,kind)=>new URL(page.url()).searchParams.get('kind')===kind;
  const instance=page=>new URL(page.url()).searchParams.get('widget');
  const launch=()=>electron.launch({args:[path.resolve(__dirname,'..')],env:{...process.env,OMS_DESKTOP_TEST:'1',OMS_TEST_ORIGIN:f.origin,OMS_TEST_DATA:data},timeout:60000});
  async function widget(kind){const existing=kind==='calendar'&&app.windows().find(p=>matches(p,kind));if(existing)return existing;const wait=app.waitForEvent('window');await main.evaluate(k=>OMSDesktop.showWidget(k),kind);const page=await wait;await page.waitForLoadState('domcontentloaded');return page;}
  let main;
  try{
    app=await launch();main=await app.firstWindow();await main.locator('#login').waitFor();const labels=await app.evaluate(({Menu})=>Menu.getApplicationMenu().items[0].submenu.items.map(i=>i.label));assert(labels.includes('To do 위젯'));assert(!labels.some(x=>/사업 To do|개인 To do/.test(x)));
    const cal=await widget('calendar'),todo=await widget('todo');let personal=await widget('todo');const todoId=instance(todo),personalId=instance(personal);assert.notEqual(todoId,personalId);
    await cal.getByText('앱에서 로그인하면 일정과 To do가 표시됩니다.').waitFor();
    await main.click('#login');await cal.locator('.day').first().waitFor();await todo.locator('.task-row').first().waitFor();
    await personal.locator('.task-row').first().waitFor();await personal.selectOption('#scope','personal');await personal.waitForFunction(()=>document.querySelectorAll('.task-row').length===1);assert.equal(await personal.locator('.task-row').count(),1);assert.equal(await personal.locator('#scope').inputValue(),'personal');assert.equal(await todo.locator('#scope').inputValue(),'business');const third=await widget('todo');await third.locator('.task-row').first().waitFor();assert.equal(app.windows().filter(p=>p.url().includes('kind=todo')).length,3);await third.selectOption('#property',f.fakeSession.propertyId);await third.reload();await third.locator('.task-row').first().waitFor();assert.equal(await third.locator('#property').inputValue(),f.fakeSession.propertyId);assert.equal(await todo.locator('#property').inputValue(),'');await app.evaluate(({BrowserWindow},id)=>BrowserWindow.getAllWindows().find(w=>new URL(w.webContents.getURL()).searchParams.get('widget')===id).close(),instance(third));
    await personal.locator('.task-check').first().click();await personal.waitForFunction(()=>document.querySelectorAll('.task-row').length===0);assert.deepEqual(f.state.privateCompleted,[f.privateId]);assert.equal(f.state.calls.filter(c=>c.name==='complete_mission').length,0);
    assert.equal(await todo.locator('.task-row').count(),2);assert.equal(await cal.locator('#property option').count(),2);assert.equal(await cal.locator('#days img').count(),0);
    assert.equal(await cal.evaluate(()=>typeof require),'undefined');assert.equal(await cal.evaluate(()=>typeof process),'undefined');
    await assert.rejects(()=>cal.evaluate(()=>OMSDesktop.openPage('calendar',{date:'bad'})));
    const secure=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().every(w=>{const p=w.webContents.getLastWebPreferences();return p.contextIsolation&&p.sandbox&&!p.nodeIntegration;}));assert.equal(secure,true);
    console.log('PASS repeated To do command creates independent windows, scope/property filters and isolated completion');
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
    await main.click('#logout');await todo.locator('#login').waitFor();assert.equal(await todo.locator('.task-row').count(),0);assert.equal(await cal.locator('.day').count(),0);assert.equal(await personal.locator('.task-row').count(),0);
    await main.click('#login');await cal.locator('.day').first().waitFor();
    // Logout during a delayed request must not resurrect another session's data.
    f.state.delay=80;await todo.evaluate(()=>OMSDesktop.refreshWidgets());await main.click('#logout');await new Promise(r=>setTimeout(r,300));assert.equal(await todo.locator('.task-row').count(),0);f.state.delay=0;
    await main.click('#login');await todo.locator('.task-row').first().waitFor();
    console.log('PASS offline retention, recovery, logout purge and in-flight session race');
    // Exercise real Win+D, including z-order: a visible flag alone is insufficient.
    if(process.platform==='win32'){
      await todo.waitForFunction(()=>OMSDesktop.info().then(x=>x.desktopAvailable));
      await app.evaluate(({BrowserWindow},personalId)=>{for(const w of BrowserWindow.getAllWindows()){const u=new URL(w.webContents.getURL());if(u.searchParams.get('kind')==='calendar')w.hide();else if(u.searchParams.get('kind')==='todo')w.setBounds(u.searchParams.get('widget')===personalId?{x:410,y:60,width:340,height:280}:{x:20,y:60,width:360,height:300});else{w.maximize();w.show();w.focus();}}},personalId);
      await new Promise(r=>setTimeout(r,600));
      const handles=await app.evaluate(({BrowserWindow},ids)=>{const all=BrowserWindow.getAllWindows(),pick=id=>all.find(w=>{const u=new URL(w.webContents.getURL());return id?u.searchParams.get('widget')===id:!u.searchParams.has('kind');});return [pick(''),...ids.map(pick)].map(w=>w.getNativeWindowHandle().readBigUInt64LE().toString());},[todoId,personalId]);
      const before=probe('inspect',handles);assert.equal(before.shell,true,'Windows Explorer must be running');assert.equal(before.windows[1].uncovered,false,'widgets stay behind a normal application');
      const shown=probe('wind',handles);console.log('Win+D desktop state',JSON.stringify(shown));require('node:child_process').execFileSync(probeExe,['snapshot',path.join(out,'windows-show-desktop.png')],{windowsHide:true});assert.equal(shown.windows[0].uncovered,false,'ordinary application leaves the desktop');for(const item of shown.windows.slice(1)){assert.equal(item.visible,true);assert.equal(item.minimized,false);assert.equal(item.uncovered,true,'widget must actually appear above the desktop');}
      const returned=probe('wind',handles);console.log('Win+D return state',JSON.stringify(returned));assert.equal(returned.windows[0].minimized,false,'second Win+D restores normal applications');assert.equal(returned.windows[1].uncovered,false,'business widget returns behind normal applications');assert.equal(returned.windows[2].uncovered,false,'personal widget returns behind normal applications');await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('kind=calendar')).showInactive());
      await personal.click('#desktopMode');assert.equal((await personal.evaluate(()=>OMSDesktop.info())).desktop,false);assert.equal((await todo.evaluate(()=>OMSDesktop.info())).desktop,true);await personal.click('#desktopMode');
      console.log('PASS real Win+D keeps both widgets visible without keeping the main application above the desktop');
    }
    const extra=await widget('todo');await extra.locator('#content').waitFor();const closed=extra.waitForEvent('close');await app.evaluate(({BrowserWindow},id)=>BrowserWindow.getAllWindows().find(w=>new URL(w.webContents.getURL()).searchParams.get('widget')===id).close(),instance(extra));await closed;assert.equal(todo.isClosed(),false);assert.equal(personal.isClosed(),false);
    console.log('PASS closing one To do widget leaves the other instances running');
    await main.evaluate(()=>OMSDesktop.command('close'));
    assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().filter(w=>w.webContents.getURL().includes('kind=')).every(w=>w.isVisible())),true);
    await app.close();app=await launch();main=app.windows().find(p=>!p.url().includes('kind='))||await app.firstWindow();
    await new Promise(r=>setTimeout(r,600));
    const calAgain=app.windows().find(p=>p.url().includes('kind=calendar'));assert.ok(calAgain);await calAgain.locator('.day').first().waitFor();
    const restored=await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('kind=calendar'));return {bounds:w.getBounds(),pin:w.isAlwaysOnTop()};});assert.equal(restored.pin,true);assert.equal(restored.bounds.width,480);assert.equal(restored.bounds.height,570);
    const both=app.windows().filter(p=>p.url().includes('kind=todo'));assert.equal(both.length,2);for(const page of both)await page.locator('#content').waitFor();
    const taskWindows=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().filter(w=>w.webContents.getURL().includes('kind=todo')).map(w=>({id:new URL(w.webContents.getURL()).searchParams.get('widget'),bounds:w.getBounds()})));if(process.platform==='win32'){assert.equal(taskWindows.find(w=>w.id===todoId).bounds.width,360);assert.equal(taskWindows.find(w=>w.id===personalId).bounds.width,340);}
    assert.equal(await both.find(p=>instance(p)===personalId).locator('#scope').inputValue(),'personal');assert.equal(await both.find(p=>instance(p)===todoId).locator('#scope').inputValue(),'business');
    console.log('PASS per-instance identities, scope, bounds and open state survive restart');
    console.log('PASS close-to-tray, session persistence, widget reopen, size/position and pin restoration');
  }catch(error){if(app){for(const [i,page]of app.windows().entries()){await page.screenshot({path:path.join(out,`failure-${i}.png`),timeout:2000}).catch(()=>{});}}throw error;}finally{if(app)await app.close();await new Promise(r=>f.server.close(r));fs.rmSync(data,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1)});
