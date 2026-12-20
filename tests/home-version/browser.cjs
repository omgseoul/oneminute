const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{const browser=await chromium.launch({headless:true,...(process.env.OMS_CHROMIUM_PATH?{executablePath:process.env.OMS_CHROMIUM_PATH}:{})});try{
 for(const width of [320,390,768])for(const scenario of ['current','new','older','offline','browser']){
  const page=await browser.newPage({viewport:{width,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(scenario=>{window.updateClicks=0;if(scenario!=='browser')window.OMGNative={getAppInfo:()=>JSON.stringify({version_name:'0.18.6',version_code:1203}),checkForUpdate:()=>updateClicks++};},scenario);
  let next=scenario==='new'?1204:scenario==='older'?1202:1203;
  await page.route('**/*',route=>{const file=new URL(route.request().url()).pathname.slice(1);
   if(file==='app.html'){let html=fs.readFileSync(file,'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'');html=html.replace('</body>','<a data-apk-download></a><script>document.getElementById("appShell").classList.add("ready");document.documentElement.classList.remove("omg-booting");</script><script src="home-fluent.js"></script><script src="oms-shell.js"></script><script src="apk-download.js"></script></body>');return route.fulfill({contentType:'text/html',body:html});}
   if(file==='downloads/oms-update.json')return scenario==='offline'?route.abort():route.fulfill({json:{version_name:next===1204?'0.18.7':'0.18.6',version_code:next,apk_url:'https://omgworks24.com/downloads/OMS-test.apk'}});
   if(!file.includes('..')&&fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({path:file});return route.fulfill({status:204,body:''});
  });
  await page.goto('https://omgworks24.com/app.html');await page.waitForFunction(()=>document.getElementById('appVersion').textContent==='Ver 18.6');
  if(scenario!=='offline')await page.waitForFunction(()=>document.querySelector('[data-apk-download]').hasAttribute('href'));
  assert.equal(await page.locator('#homeMoreButton').count(),0);
  assert.equal(await page.locator('#appShell>.top #appVersion').count(),1,'version sits below the header');
  assert.equal(await page.locator('#homeAccountActions').count(),0,'the old footer is removed');
  assert.equal(await page.locator('#appVersionUpdate').isVisible(),scenario==='new');
  const top=await page.locator('#appShell>.top').boundingBox(),summary=await page.locator('.home-metrics').boundingBox();
  assert.equal(top.y,0,'The navy header reaches the top in web and native bridge modes');
  assert.equal(await page.locator('.home-heading').count(),0);assert.equal(summary.y-top.y-top.height,13,'Summary follows the shared header with half the previous 26px gap');
  assert(top.height>=40,'Home actions retain their touch area');
  assert.equal(await page.locator('[data-check-app-update]').count(),0);assert.equal(await page.locator('.attendance-progress').count(),0);
  const box=await page.locator('.app-version').boundingBox();assert(box.x>=0&&box.x+box.width<=width);assert.equal(await page.locator('#appVersion').evaluate(e=>getComputedStyle(e).fontSize),'7px');
  assert(box.y>=top.y+top.height&&box.y+box.height<=summary.y,'version fits the existing gap above the metrics');
  assert.equal(await page.locator('.top-actions .logout').getAttribute('onclick'),'logoutWorkApp()');
  assert.equal(await page.locator('.top-actions .logout').innerText(),'log\nout');
  assert.equal(await page.locator('.top-actions .logout').getAttribute('aria-label'),'로그아웃');
  assert.equal(await page.locator('#appShell>.top').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(70, 97, 127)');
  assert(await page.locator('.home-wordmark').evaluate(e=>e.complete&&e.naturalWidth>0),'white/light-gray OMS wordmark is loaded');
  assert.deepEqual(await page.locator('.app-version').evaluate(e=>[...e.children].map(n=>n.id)),['appVersionUpdate','appVersion']);
  if(scenario==='new'){const update=await page.locator('#appVersionUpdate').boundingBox(),version=await page.locator('#appVersion').boundingBox();assert(update.x+update.width<=version.x,'update button appears left of the version');assert(update.height<=box.height,'update button keeps the existing row height');}
  assert.equal(await page.locator('.top-actions>.logout:last-child').count(),1);
  if(scenario==='new'){await page.locator('#appVersionUpdate').click();assert.equal(await page.evaluate(()=>updateClicks),1);await page.screenshot({path:'/tmp/oms-home-version-'+width+'.png'});next=1203;await page.evaluate(()=>dispatchEvent(new Event('pageshow')));await page.waitForFunction(()=>document.getElementById('appVersionUpdate').hidden);assert.equal(await page.locator('#appVersion').textContent(),'Ver 18.6');}
  assert.deepEqual(errors,[]);console.log('PASS home version '+width+' '+scenario);await page.close();
 }
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});

