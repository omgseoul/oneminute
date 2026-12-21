const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const pages=['calendar','mission','messages','attendance','owner-settings','staff-management','online','guest-messages','guest-ai-settings','guest-auto-messages','guest-support-settings','iot-lock-settings','home-display-settings','employee-profile','contracts','task-manager','report','rates','revenue','platform-admin'];
(async()=>{const browser=await chromium.launch({headless:true});try{
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://notice.test/**',r=>{const file=new URL(r.request().url()).pathname.slice(1);if(!fs.existsSync(file))return r.fulfill({status:204,body:''});if(file.endsWith('.html'))return r.fulfill({contentType:'text/html',body:fs.readFileSync(file,'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'')});return r.fulfill({path:file});});
 const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 const layout=()=>page.evaluate(()=>({scroll:document.documentElement.scrollHeight,boxes:[...document.querySelectorAll('main,main>*,main>section>*,main form>*')].filter(e=>!e.matches('[data-oms-status]')&&getComputedStyle(e).position!=='fixed').map(e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height];})}));
 for(const name of pages){
  await page.goto('https://notice.test/'+name+'.html');
  // Source text must not create a row even before the deferred shell runs.
  const initial=await page.locator('[data-oms-status]').first().evaluate(e=>({position:getComputedStyle(e).position,height:e.getBoundingClientRect().height}));
  assert.equal(initial.position,'fixed',name+' pre-script notice is outside layout');assert.equal(initial.height,0);
  if(['online','guest-messages'].includes(name))assert.equal(await page.locator('#sendState[data-oms-status]').count(),0,'interactive sending cards remain in their own view');
  await page.addScriptTag({path:'oms-shell.js'});
  await page.evaluate(()=>{document.documentElement.classList.remove('omg-booting');document.getElementById('shell')?.classList.add('ready');for(const id of ['newMission','taskManagerLink'])document.getElementById(id)?.removeAttribute('hidden');for(const e of document.querySelectorAll('[data-oms-status]')){e.textContent='';for(let p=e;p;p=p.parentElement){p.hidden=false;if(p.tagName==='DETAILS')p.open=true;}}});
  for(const width of [320,390,768]){
   await page.setViewportSize({width,height:844});await settle();const before=await layout();
   await page.locator('[data-oms-status]').first().evaluate(e=>{e.textContent='이전 내역 · 최신 정보 확인 중…';});await settle();
   const host=page.locator('.oms-status-notices');assert(await host.isVisible(),name+' notice shown');
   assert.deepEqual(await layout(),before,name+' loading notice never moves content');
   const box=await host.boundingBox(),nav=await page.locator('.oms-bottom,.property-bottom,.home-bottom').boundingBox();
   assert(Math.abs(nav.y-box.y-box.height-8)<1,name+' notice sits just above footer');assert(box.x>=0&&box.x+box.width<=width,name+' notice fits viewport');
   if(name==='mission'){const actions=await page.locator('.oms-floating-actions').boundingBox();assert(box.x+box.width<=actions.x-4,'notice never covers floating task buttons '+JSON.stringify({width,box,actions}));}
   await page.evaluate(()=>document.documentElement.classList.add('omg-revealing'));await settle();
   assert.equal((await host.boundingBox()).y,box.y,name+' fixed notice does not inherit page entrance transform');
   await page.evaluate(()=>document.documentElement.classList.remove('omg-revealing'));await settle();
   await page.locator('[data-oms-status]').first().evaluate(e=>{e.textContent='연결이 지연되었습니다. '.repeat(15)+'<b>안내</b>';e.classList.add('error');});await settle();
   assert.deepEqual(await layout(),before,name+' multiline/error notice never moves content');assert.equal(await host.locator('b').count(),0,'notice content stays text');
   await page.locator('[data-oms-status]').first().evaluate(e=>{e.textContent='';e.classList.remove('error');});await settle();assert(await host.isHidden());assert.deepEqual(await layout(),before,name+' clearing notice never moves content');
  }
  console.log('PASS fixed notices '+name);
 }
 await page.goto('https://notice.test/messages.html');await page.addScriptTag({path:'oms-shell.js'});
 await page.evaluate(()=>{document.documentElement.classList.remove('omg-booting');const pane=document.createElement('section');pane.id='fixturePane';pane.hidden=true;pane.innerHTML='<p id="reportError">보고를 불러오는 중입니다.</p>';document.querySelector('main').append(pane);});await settle();
 const host=page.locator('.oms-status-notices');assert(await host.isHidden(),'inactive tab feedback stays hidden');
 await page.locator('#fixturePane').evaluate(e=>e.hidden=false);await settle();assert.equal(await host.innerText(),'보고를 불러오는 중입니다.');
 await page.locator('#reportError').evaluate(e=>e.firstChild.nodeValue='다시 시도해주세요.');await settle();assert.equal(await host.innerText(),'다시 시도해주세요.');
 await page.locator('#fixturePane').evaluate(e=>e.hidden=true);await settle();assert(await host.isHidden(),'switching away hides old tab feedback');
 await page.locator('#fixturePane').evaluate(e=>e.hidden=false);await settle();await page.locator('#fixturePane').evaluate(e=>e.remove());await settle();assert(await host.isHidden(),'removed sources cannot leave stale feedback');
 await page.goto('https://notice.test/mission.html');await page.addScriptTag({path:'oms-shell.js'});
 await page.evaluate(()=>{document.documentElement.classList.remove('omg-booting');document.querySelector('#message').textContent='데이터를 불러오는 중입니다.';document.querySelector('#editorOverlay').hidden=false;document.querySelector('#saveMission').addEventListener('click',event=>{event.preventDefault();window.fixtureSaved=true;});});await settle();
 await page.locator('#saveMission').click({timeout:3000});assert(await page.evaluate(()=>window.fixtureSaved),'background loading notice cannot block dialog save');
 await page.goto('https://notice.test/calendar.html');await page.addScriptTag({path:'oms-shell.js'});
 await page.evaluate(()=>{document.documentElement.classList.remove('omg-booting');document.querySelector('#eventDialog').showModal();document.querySelector('#eventFormMessage').textContent='제목을 입력해주세요.';});await settle();
 assert(await page.locator('#eventFormMessage').isVisible(),'dialog validation remains in its own form');assert(await page.locator('.oms-status-notices').isHidden());
 assert.deepEqual(errors,[]);console.log('PASS hidden tabs, dynamic sources, removed sources and dialog-local validation');
 }finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
