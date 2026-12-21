const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const fixture=(mode,fast)=>`<!doctype html><html class="omg-booting ${mode==='plain'?'':'oms-shell-page'}" data-omg-ready="manual"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="page-transition.css"><style>html{--oms-header-height:54px;--oms-bottom-height:${mode==='calendar'?0:60}px}body{margin:0;font:16px sans-serif}.oms-header{position:fixed;inset:0 0 auto;height:54px;background:#304d70}.oms-nav{position:fixed;inset:auto 0 0;height:60px;background:#eee}main{padding:100px 20px}button{height:36px}</style><script src="page-transition.js"></script></head><body>${mode==='plain'?'':'<header class="oms-header"><button id="headerAction">Header</button></header>'}<main><button id="contentAction">Content</button></main>${mode==='shell'?'<nav class="oms-nav"><button id="navAction">Navigation</button></nav>':''}${fast?'<script>omgTransition.ready()</script>':''}</body></html>`;
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  for(const [width,height] of [[320,720],[390,844],[412,915],[768,900],[800,360]]){
   const page=await browser.newPage({viewport:{width,height}}),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('https://oms-loading.test/**',route=>{
    const url=new URL(route.request().url()),name=url.pathname.slice(1);
    if(name==='fixture.html')return route.fulfill({contentType:'text/html',body:fixture(url.searchParams.get('mode'),url.searchParams.has('fast'))});
    return route.fulfill({body:fs.readFileSync(name),contentType:name.endsWith('.js')?'application/javascript':name.endsWith('.svg')?'image/svg+xml':'text/css'});
   });
   for(const mode of ['plain','shell','calendar']){
    await page.goto(`https://oms-loading.test/fixture.html?mode=${mode}`);
    const before=await page.locator('#contentAction').boundingBox();
    await page.locator('#omsLoadingBrand').waitFor({state:'visible'});
    await page.waitForFunction(()=>document.querySelector('.oms-loading-logo').complete&&document.querySelector('.oms-loading-logo').naturalWidth>0);
    assert.equal(await page.locator('.oms-loading-label').textContent(),'불러오는 중');
    assert.equal(await page.locator('.oms-loading-dots span').count(),3);
    const state=await page.evaluate(()=>{
     const box=s=>{const b=document.querySelector(s).getBoundingClientRect();return {top:b.top,bottom:b.bottom,left:b.left,right:b.right};};
     const clickable=id=>{const b=document.getElementById(id)?.getBoundingClientRect();return !b||!!document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)?.closest('#'+id);};
     return {background:getComputedStyle(document.documentElement,'::before').backgroundColor,logo:box('.oms-loading-logo'),dots:box('.oms-loading-dots'),label:box('.oms-loading-label'),layer:box('#omsLoadingBrand'),overflow:document.documentElement.scrollWidth>innerWidth,header:clickable('headerAction'),nav:clickable('navAction')};
    });
    assert.equal(state.background,'rgb(255, 255, 255)');assert(!state.overflow);
    assert(state.logo.left>=0&&state.logo.right<=width);
    assert(state.logo.bottom+8<state.dots.top,'logo and status remain separated');
    assert(state.label.bottom<=state.layer.bottom,'status fits above navigation');
    assert(state.header&&state.nav,'loading artwork never intercepts navigation');
    assert.deepEqual(await page.locator('#contentAction').boundingBox(),before);
    await page.evaluate(()=>omgTransition.ready());
    assert(await page.locator('#omsLoadingBrand').isHidden());
    assert.deepEqual(await page.locator('#contentAction').boundingBox(),before,'no position shift during reveal');
    await page.waitForTimeout(200);await page.evaluate(()=>omgTransition.ready());
    assert(!(await page.locator('html').getAttribute('class')).includes('omg-revealing'),'repeated readiness never restarts the transition');
    await page.evaluate(()=>omgTransition.leave());await page.locator('#omsLoadingBrand').waitFor({state:'visible'});
    assert.equal(await page.locator('#omsLoadingBrand').count(),1,'one reusable loading layer');
    await page.evaluate(()=>dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
    assert(await page.locator('#omsLoadingBrand').isHidden(),'history return clears the leaving state');
   }
   await page.goto('https://oms-loading.test/fixture.html?mode=plain&fast=1');await page.waitForTimeout(240);
   assert.equal(await page.locator('#omsLoadingBrand').count(),0,'fast pages do not wait to display a logo');
   assert(!(await page.locator('html').getAttribute('class')).includes('omg-booting'));
   await page.emulateMedia({reducedMotion:'reduce'});
   await page.goto('https://oms-loading.test/fixture.html?mode=plain');await page.locator('#omsLoadingBrand').waitFor({state:'visible'});
   assert.equal(await page.locator('.oms-loading-dots span').first().evaluate(e=>getComputedStyle(e).animationName),'none');
   assert.deepEqual(errors,[]);await page.close();
  }
  console.log('PASS: white OMS badge, three dots, fast/slow load, fixed layout, accessible navigation, history return, reduced motion, and five viewport sizes');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
