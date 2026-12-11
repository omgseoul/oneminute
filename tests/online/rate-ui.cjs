const {chromium}=require('playwright'),fs=require('fs'),http=require('http'),path=require('path'),assert=require('node:assert/strict');
(async()=>{
  const root=process.cwd(),server=http.createServer((req,res)=>{
    const f=path.join(root,new URL(req.url,'http://localhost').pathname);
    if(!fs.existsSync(f)||fs.statSync(f).isDirectory())return res.writeHead(404).end();
    res.setHeader('Content-Type',/\.m?js$/.test(f)?'text/javascript':f.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(f));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true}),errors=[],calls=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.clock.setFixedTime(new Date('2026-12-11T03:00:00Z'));
    await page.addInitScript(()=>{
      window.OMG_SUPABASE={url:'https://api.test',publishableKey:'public'};
      window.omgSession={require:async()=>({sessionKind:'owner',accessToken:'token',propertyId:'p1'})};
      window.omgSupabase={rpc:async()=>({data:{ok:true,properties:[{property_id:'p1',property_name:'Seoulnest',is_own:true}]}})};
    });
    let config={mode:'recommend',scope:'property',horizon:90,min:50,max:300,threshold:5,roomIds:[1,2],rules:[],seasons:[]},empty=false,failNextGet=false;
    await page.route('**/*',async route=>{
      const url=route.request().url();
      if(url.includes('api.test')){
        const q=route.request().postDataJSON();calls.push(q);const d=q.data;
        if(q.action==='rates_save'){config=d.config;return route.fulfill({json:{ok:true}});}
        if(q.action==='rates_preview')return route.fulfill({json:{ok:true,id:'job',from:d.from,to:d.to,count:730,sample:[{room_id:1,date:d.from,field:'price1',before:80000,after:100000,reason:'기본 요금 일괄 입력'}]}});
        if(q.action==='rates_apply')return route.fulfill({json:{ok:true,message:'Beds24 반영을 확인했습니다.'}});
        if(q.action==='rates_get'&&failNextGet){failNextGet=false;return route.fulfill({status:503,json:{ok:false,message:'잠시 후 다시 조회해주세요.'}});}
        const days=[];
        for(let n=Date.parse(d.from);n<=Date.parse(d.to);n+=86400000)for(const room of [1,2]){
          const date=new Date(n).toISOString().slice(0,10),day=new Date(n).getUTCDate();
          if(empty||(date>='2026-12-01'&&date<='2026-12-10'))continue;
          days.push({date,room_id:room,booked:[24,31].includes(day)?8:(day%5)+1,available:[24,31].includes(day)?0:4,multiplier:date.endsWith('24')?200:100,prices:{price1:room===1?80000:120000},updated_at:'2026-12-11T03:00:00Z'});
        }
        return route.fulfill({json:{ok:true,config,revision:0,currency:'KRW',rooms:[{id:1,name:'스탠다드 더블'},{id:2,name:'패밀리 트리플'}],days,history:[],comparisons:[]}});
      }
      if(/cdn.jsdelivr|supabase-config|supabase-client|rpc-transport/.test(url))return route.fulfill({body:'',contentType:'text/javascript'});
      return route.continue();
    });
    const ready=()=>page.waitForFunction(()=>!document.querySelector('#query').disabled&&document.querySelector('#chart svg'));
    const clickLoad=async selector=>{await page.locator(selector).click();await ready();};
    const period=async(from,to)=>{
      assert.equal(await page.locator('#from').inputValue(),from);assert.equal(await page.locator('#to').inputValue(),to);
      const last=calls.filter(c=>c.action==='rates_get').at(-1);assert.equal(last.data.from,from);assert.equal(last.data.to,to);
    };
    const custom=async(from,to)=>{
      await page.locator('[data-range=custom]').click();await page.locator('#from').fill(from);await page.locator('#to').fill(to);await clickLoad('#query');
    };
    const checkChartLabels=async()=>{
      const positions=await page.locator('.chart-axis text').evaluateAll(nodes=>nodes.map(n=>({text:n.textContent,x:n.getBoundingClientRect().x,right:n.getBoundingClientRect().right})));
      for(let i=1;i<positions.length;i++)assert(positions[i].x>=positions[i-1].right+2,'chart dates must not overlap: '+JSON.stringify(positions));
    };
    await page.goto('http://127.0.0.1:'+server.address().port+'/rates.html');await ready();
    assert.match(await page.locator('#rateProperty').innerText(),/Seoulnest/);
    assert.deepEqual(await page.locator('[data-range]').allTextContents(),['월간','주간','기간']);
    assert.equal(await page.locator('#customRange').isVisible(),false);await period('2026-12-01','2026-12-31');
    assert.equal(await page.locator('.day-cell').count(),31);
    assert.equal(await page.locator('#coverage').innerText(),'21/31');
    assert.match(await page.locator('.chart-peak').innerText(),/최고 100.0% · 12\/24.*외 1일/);
    assert.match(await page.locator('#chartReadout').innerText(),/12\/24.*\n.*100.0%/s);
    assert.equal(await page.locator('.chart-axis text').first().getAttribute('data-date'),'2026-12-01');
    assert.equal(await page.locator('.chart-axis text').last().getAttribute('data-date'),'2026-12-31');
    for(const width of [320,390,768,1200]){
      await page.setViewportSize({width,height:900});
      await page.waitForFunction(()=>Math.abs(document.querySelector('#chart svg').viewBox.baseVal.width-document.querySelector('#chart').clientWidth)<1);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow at '+width);await checkChartLabels();
      await page.screenshot({path:'/tmp/oms-rates-'+width+'.png',fullPage:true});
    }
    await page.setViewportSize({width:390,height:844});
    await page.waitForFunction(()=>Math.abs(document.querySelector('#chart svg').viewBox.baseVal.width-document.querySelector('#chart').clientWidth)<1);
    await page.locator('#chart').evaluate(n=>n.scrollIntoView({block:'center'}));
    await page.locator('.chart-peak summary').click();await page.locator('[data-chart-day="2026-12-31"]').click();
    assert.match(await page.locator('#chartReadout').innerText(),/12\/31/);
    await page.locator('#chart svg').focus();await page.keyboard.press('Home');
    assert.match(await page.locator('#chartReadout').innerText(),/12\/1.*미확인/s); // Missing dates remain gaps, never zero.
    await page.keyboard.press('End');assert.match(await page.locator('#chartReadout').innerText(),/12\/31.*100.0%/s);
    await page.keyboard.press('ArrowLeft');assert.match(await page.locator('#chartReadout').innerText(),/12\/30/);
    await page.locator('#chart svg').tap({position:{x:32,y:80}});assert.match(await page.locator('#chartReadout').innerText(),/12\/1/);
    await page.locator('#compare').selectOption('year');assert.match(await page.locator('#chartNote').innerText(),/아직 없습니다/);
    await page.locator('#compare').selectOption('none');

    await clickLoad('[data-range=week]');await period('2026-12-07','2026-12-13');
    await clickLoad('#nextRange');await period('2026-12-14','2026-12-20');
    await clickLoad('#previousRange');await period('2026-12-07','2026-12-13');
    await clickLoad('[data-range=month]');await period('2026-12-01','2026-12-31');
    await clickLoad('#previousRange');await period('2026-11-01','2026-11-30');
    await clickLoad('#nextRange');await period('2026-12-01','2026-12-31');
    await clickLoad('#nextRange');await period('2027-01-01','2027-01-31');assert.equal(await page.locator('#rangeLabel').innerText(),'2027년 1월');
    await page.locator('#room').selectOption('2');
    failNextGet=true;await clickLoad('#nextRange');
    assert.equal(await page.locator('#rangeLabel').innerText(),'2027년 1월');assert.equal(await page.locator('#to').inputValue(),'2027-01-31');
    assert.match(await page.locator('#rateStatus').innerText(),/다시 조회/);
    await clickLoad('[data-range=week]');await period('2026-12-28','2027-01-03');
    assert.match(await page.locator('#rangeHint').innerText(),/2026 – 2027/);
    assert.equal(await page.locator('#room').inputValue(),'2');assert.equal(await page.locator('.day-cell').count(),7);
    assert.deepEqual(await page.locator('.weekday-title').allTextContents(),['월','화','수','목','금','토','일']);
    assert.equal(await page.locator('.day-cell').first().getAttribute('data-day'),'2026-12-28');assert.equal(await page.locator('.month-card').count(),0);
    await page.setViewportSize({width:320,height:844});
    await page.waitForFunction(()=>document.querySelectorAll('.chart-axis text').length===7);await checkChartLabels();
    await page.screenshot({path:'/tmp/oms-rates-week-320.png',fullPage:true});
    await clickLoad('#nextRange');await period('2027-01-04','2027-01-10');
    await clickLoad('#previousRange');await period('2026-12-28','2027-01-03');
    await custom('2028-02-15','2028-02-20');assert.equal(await page.locator('#rangeNavigation').isVisible(),false);
    await clickLoad('[data-range=month]');await period('2028-02-01','2028-02-29');
    await clickLoad('#nextRange');await period('2028-03-01','2028-03-31');
    await clickLoad('#previousRange');await period('2028-02-01','2028-02-29');
    await custom('2027-04-06','2027-04-06');assert.equal(await page.locator('.chart-axis text').count(),1);
    assert.match(await page.locator('#chartReadout').innerText(),/4\/6/);assert(!/NaN|Infinity/.test(await page.locator('#chart').innerHTML()));
    const beforeInvalid=calls.length;
    await page.locator('#to').fill('2027-04-05');await clickLoad('#query');assert.equal(calls.length,beforeInvalid);
    assert.match(await page.locator('#rateStatus').innerText(),/올바른 날짜/);
    await page.locator('#compare').selectOption('year');assert.match(await page.locator('#chartReadout').innerText(),/4\/6/); // Editing dates does not relabel loaded data.
    empty=true;await custom('2027-05-01','2027-05-31');assert.match(await page.locator('.chart-peak').innerText(),/아직 없습니다/);
    assert.equal(await page.locator('#coverage').innerText(),'0/31');empty=false;
    assert(calls.every(c=>c.action==='rates_get'),'period navigation only reads the OMS cache');

    await page.setViewportSize({width:390,height:844});await page.locator('#room').selectOption('');
    await custom('2026-12-01','2026-12-31');await clickLoad('[data-range=month]');
    await page.locator('[data-tab=rules]').click();await page.locator('[data-season="12-24"]').click();await page.locator('#addRule').click();await clickLoad('#saveRules');
    assert.equal(config.seasons[0].policy,'floor');assert.equal(config.seasons[0].multiplier,200);assert.equal(config.rules[0].adjust,-10);
    await page.screenshot({path:'/tmp/oms-rates-rules.png',fullPage:true});await page.locator('[data-tab=calendar]').click();
    await custom('2027-01-01','2027-12-31');assert.equal(await page.locator('.month-card').count(),12);await checkChartLabels();
    await page.locator('[data-month="2027-06"]').click();await ready();await period('2027-06-01','2027-06-30');
    assert.equal(await page.locator('[data-range=month]').getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('#rangeLabel').innerText(),'2027년 6월');
    await page.locator('#openBase').click();await page.locator('#baseNextYear').click();
    assert.equal(await page.locator('#baseFrom').inputValue(),'2027-01-01');assert.equal(await page.locator('#baseTo').inputValue(),'2027-12-31');
    await page.locator('[data-price-id="1"]').fill('100000');await page.locator('[data-price-id="2"]').fill('150000');
    await page.screenshot({path:'/tmp/oms-rates-annual.png'});await page.locator('#baseForm button[type=submit]').click();await page.locator('#previewDialog').waitFor();await ready();
    assert.equal(calls.filter(c=>c.action==='rates_apply').length,0);assert.equal(calls.find(c=>c.action==='rates_preview').data.weekdays.length,7);
    await clickLoad('#applyRates');assert.equal(calls.filter(c=>c.action==='rates_apply').length,1);
    assert.deepEqual(errors,[]);
    const html=fs.readFileSync('online.html','utf8');assert(html.indexOf('href="rates.html"')<html.indexOf('href="revenue.html"'));assert(html.indexOf('href="revenue.html"')<html.indexOf('href="#logs"'));
    console.log('Rates UI: month/week/custom navigation, year/leap/week boundaries, cache-only reads, query failure rollback, dated chart and peak ties, touch/keyboard, missing data, no overlapping labels at 320–1200, annual bulk and protected rules passed');
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
