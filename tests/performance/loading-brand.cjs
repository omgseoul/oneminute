const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const read=f=>fs.readFileSync(f,'utf8');
const fixture=(mode,fast)=>`<!doctype html><html class="omg-booting ${mode==='plain'?'':'oms-shell-page'}" data-omg-ready="manual"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="page-transition.css"><style>html{--oms-header-height:54px;--oms-bottom-height:${mode==='shell'?60:0}px}body{margin:0;font:16px sans-serif}.oms-header{position:fixed;inset:0 0 auto;height:54px;background:#304d70}.oms-nav{position:fixed;inset:auto 0 0;height:60px;background:#eee}main{padding:100px 20px}button{height:36px}</style><script src="page-transition.js"></script></head><body>${mode==='plain'?'':'<header class="oms-header"><button id="headerAction">Header</button></header>'}<main><button id="contentAction">Content</button></main>${mode==='shell'?'<nav class="oms-nav"><button id="navAction">Navigation</button></nav>':''}${fast?'<script>omgTransition.ready()</script>':''}</body></html>`;
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  for(const [width,height] of [[320,720],[390,844],[412,915],[768,900],[800,360]]){
   const page=await browser.newPage({viewport:{width,height}}),errors=[];
   await page.clock.install();page.on('pageerror',e=>errors.push(e.message));
   await page.route('https://oms-loading.test/**',route=>{
    const url=new URL(route.request().url()),name=url.pathname.slice(1);
    if(name==='fixture.html')return route.fulfill({contentType:'text/html',body:fixture(url.searchParams.get('mode'),url.searchParams.has('fast'))});
    return route.fulfill({body:read(name),contentType:name.endsWith('.js')?'application/javascript':'text/css'});
   });
   for(const mode of ['plain','shell','calendar']){
    await page.goto(`https://oms-loading.test/fixture.html?mode=${mode}`);
    assert(await page.locator('#contentAction').isVisible(),'content paints without waiting for data');
    const before=await page.locator('#contentAction').boundingBox();
    await page.clock.fastForward(1000);
    assert.equal(await page.locator('#omsLoadingBrand,img').count(),0,'no second branded splash or image request');
    assert(await page.locator('#omsLoadingStatus').isVisible());
    const state=await page.evaluate(()=>{
     const notice=document.querySelector('#omsLoadingStatus').getBoundingClientRect();
     const nav=document.querySelector('.oms-nav')?.getBoundingClientRect();
     const clickable=id=>{const el=document.getElementById(id),b=el?.getBoundingClientRect();return !b||document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)===el;};
     return {notice:notice.toJSON(),nav:nav?.toJSON(),mask:getComputedStyle(document.documentElement,'::before').content,content:clickable('contentAction'),header:clickable('headerAction'),navigation:clickable('navAction')};
    });
    assert.equal(state.mask,'none');assert(state.content&&state.header&&state.navigation);
    assert(state.notice.bottom<=(state.nav?.top??height)-8,'notice stays above the navigation or bottom inset');
    assert(state.notice.height<50,'loading is a small notice, not another screen');
    assert.deepEqual(await page.locator('#contentAction').boundingBox(),before);
    await page.evaluate(()=>omgTransition.ready());
    assert(await page.locator('#omsLoadingStatus').isHidden());
    assert.deepEqual(await page.locator('#contentAction').boundingBox(),before);
    assert.equal(await page.locator('main').evaluate(e=>getComputedStyle(e).animationName),'none','ready never replays a whole-page fade');
    await page.evaluate(()=>omgTransition.leave());await page.clock.fastForward(1000);
    assert(await page.locator('#contentAction').isVisible(),'outgoing page stays visible');
    assert.equal(await page.locator('#omsLoadingStatus').count(),1);
    await page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
    assert(await page.locator('#omsLoadingStatus').isHidden());
   }
   await page.goto('https://oms-loading.test/fixture.html?mode=plain&fast=1');await page.clock.fastForward(1000);
   assert.equal(await page.locator('#omsLoadingStatus').count(),0,'fast pages have no artificial delay or loading flash');
   await page.emulateMedia({reducedMotion:'reduce'});
   await page.goto('https://oms-loading.test/fixture.html?mode=plain');await page.clock.fastForward(1000);
   assert.equal(await page.locator('#omsLoadingStatus').evaluate(e=>getComputedStyle(e).animationName),'none');
   assert.deepEqual(errors,[]);await page.close();
  }
  // Use the real home markup/CSS with delayed permission and failed-auth states.
  for(const isOwner of [true,false]){
   const page=await browser.newPage({viewport:{width:390,height:844}});
   await page.route('https://oms-home.test/**',r=>{
    const name=new URL(r.request().url()).pathname.slice(1);
    if(name==='app.html')return r.fulfill({contentType:'text/html',body:read(name).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'')});
    return fs.existsSync(name)?r.fulfill({path:name}):r.fulfill({status:404,body:''});
   });
   await page.goto('https://oms-home.test/app.html');
   const firstHeader=await page.locator('.top').boundingBox(),firstNav=await page.locator('.home-bottom').boundingBox();
   await page.evaluate(owner=>{window.omgSession={get:()=>({sessionKind:owner?'owner':'staff'})};},isOwner);
   for(const file of ['page-transition.js','home-recovery.js','oms-shell.js'])await page.addScriptTag({path:file});
   assert.deepEqual(await page.locator('.top').boundingBox(),firstHeader,'header has its final size before deferred scripts load');
   assert.deepEqual(await page.locator('.home-bottom').boundingBox(),firstNav,'navigation has its final size on first paint');
   await page.evaluate(()=>OMSHomeRecovery.start());
   const cards=()=>page.locator('#mainMenu .quick-card:visible').evaluateAll(es=>es.map(e=>e.getBoundingClientRect().toJSON()));
   const before=await cards(),header=await page.locator('.top').boundingBox(),nav=await page.locator('.home-bottom').boundingBox();
   assert.equal(before.length,isOwner?6:4,'role hint only reserves blank card shapes');
   assert(await page.locator('#mainMenu').evaluate(e=>e.inert));
   assert(await page.locator('#mainMenu .copy').first().isHidden(),'unverified role never exposes menu labels');
   assert(await page.locator('.top').isVisible());assert(await page.locator('.home-bottom').isVisible());
   if(isOwner)await page.screenshot({path:'/tmp/oms-single-startup-preview.png'});
   assert.equal(await page.locator('#homeTaskTotal').textContent(),'—','pending counts never become false zero');
   await page.evaluate(()=>OMSHomeRecovery.fatal(new Error('offline')));
   assert(await page.getByRole('button',{name:'다시 시도'}).isVisible());
   assert.deepEqual(await cards(),before,'failed auth retains reserved card sizes');
   assert.deepEqual(await page.locator('.top').boundingBox(),header);assert.deepEqual(await page.locator('.home-bottom').boundingBox(),nav);
   await page.evaluate(owner=>{OMSHomeRecovery.menuLayout(owner);OMSHomeRecovery.ready();omgTransition.ready();},isOwner);
   assert.deepEqual(await cards(),before,'authorized cards replace skeletons at the same positions');
   assert(!(await page.locator('#mainMenu').evaluate(e=>e.inert)));
   assert(await page.locator('#homeServiceStatus').isHidden());
   await page.close();
  }
  console.log('PASS: no second splash; immediate content; fixed slow-load notice; fast load, history, reduced motion; owner/staff skeletons, permission gating and retry stability');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
