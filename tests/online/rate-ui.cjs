const {chromium}=require('playwright'),fs=require('fs'),http=require('http'),path=require('path'),assert=require('node:assert/strict');
(async()=>{
  const root=process.cwd(),server=http.createServer((req,res)=>{
    const f=path.join(root,new URL(req.url,'http://localhost').pathname);
    if(!fs.existsSync(f)||fs.statSync(f).isDirectory())return res.writeHead(404).end();
    res.setHeader('Content-Type',/\.m?js$/.test(f)?'text/javascript':f.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(f));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const browser=await chromium.launch(process.env.OMS_CHROMIUM_PATH?{executablePath:process.env.OMS_CHROMIUM_PATH}:{});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true}),errors=[],calls=[];
    page.on('pageerror',e=>errors.push(e.message));
    let futureMissing=true,failRefresh=false,holdRefresh=false,releaseRefresh,markRefreshStarted;
    let historical=false,historyMissing=new Set(),failHistory=false;
    await page.exposeFunction('historyFixture',args=>{
      const days=[],missing_dates=[];
      for(let n=Date.parse(args.p_from);n<=Math.min(Date.parse(args.p_to),Date.parse('2026-12-10'));n+=86400000){
        const date=new Date(n).toISOString().slice(0,10),missing=historyMissing.has(date);
        if(historical){if(missing)missing_dates.push(date);for(const room of [1,2])days.push({date,room_id:room,source:'booking_history',capacity:room===1?2:1,booked:missing?null:1,available:missing?null:room===1?1:0,history_complete:!missing,updated_at:'2026-12-10T03:00:00Z'});}
      }
      return {data:{ok:true,as_of:'2026-12-11',days,missing_dates,missing_capacity:false,capacity_basis:'current_room_count'}};
    });
    await page.clock.setFixedTime(new Date('2026-12-11T03:00:00Z'));
    await page.addInitScript(()=>{
      window.OMG_SUPABASE={url:'https://api.test',publishableKey:'public'};
      window.omgSession={require:async()=>({sessionKind:'owner',accessToken:'token',propertyId:'p1'})};
      window.omgSupabase={rpc:async(name,args)=>name==='rate_history'?window.historyFixture(args):({data:{ok:true,properties:[{property_id:'p1',property_name:'Seoulnest',is_own:true}]}})};
    });
    let config={mode:'recommend',scope:'property',horizon:90,min:50,max:300,threshold:5,roomIds:[1,2],rules:[],seasons:[]},empty=false,failNextGet=false;
    await page.route('**/*',async route=>{
      const url=route.request().url();
      if(url.includes('api.test')){
        const q=route.request().postDataJSON();calls.push(q);const d=q.data;
        if(q.action==='sync_revenue'){
          if(failHistory){failHistory=false;return route.fulfill({json:{ok:true,complete:false,warning:'요청 제한으로 대기 중입니다.'}});}
          for(let n=Date.parse(d.from);n<=Date.parse(d.to);n+=86400000)historyMissing.delete(new Date(n).toISOString().slice(0,10));
          return route.fulfill({json:{ok:true,complete:true}});
        }
        if(q.action==='rates_refresh'&&failRefresh){failRefresh=false;return route.fulfill({status:429,json:{ok:false,message:'요청 한도로 잠시 대기 중입니다.'}});}
        if(q.action==='rates_save'){config=d.config;return route.fulfill({json:{ok:true}});}
        if(q.action==='rates_preview')return route.fulfill({json:{ok:true,id:'job',from:d.from,to:d.to,count:730,sample:[{room_id:1,date:d.from,field:'price1',before:80000,after:100000,reason:'기본 요금 일괄 입력'}]}});
        if(q.action==='rates_apply')return route.fulfill({json:{ok:true,message:'Beds24 반영을 확인했습니다.'}});
        if(q.action==='rates_get'&&failNextGet){failNextGet=false;return route.fulfill({status:503,json:{ok:false,message:'잠시 후 다시 조회해주세요.'}});}
        if(q.action==='rates_refresh'&&holdRefresh){holdRefresh=false;markRefreshStarted();await new Promise(resolve=>releaseRefresh=resolve);}
        if(q.action==='rates_refresh'&&d.from==='2027-02-01')futureMissing=false;
        const days=[];
        for(let n=Date.parse(d.from);n<=Date.parse(d.to);n+=86400000)for(const room of [1,2]){
          const date=new Date(n).toISOString().slice(0,10),day=new Date(n).getUTCDate();
          if((futureMissing&&date.startsWith('2027-02'))||empty||(date>='2026-12-01'&&date<='2026-12-10'))continue;
          days.push({date,room_id:room,booked:[24,31].includes(day)?8:(day%5)+(room===1?1:3),available:[24,31].includes(day)?0:4,multiplier:date.endsWith('24')?200:date.endsWith('25')?(room===1?110.00000000000001:110):100,prices:{price1:room===1?80000:120000},updated_at:'2026-12-11T03:00:00Z'});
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
    assert.equal(await page.locator('.rate-title').isVisible(),false,'removed intro must leave no empty header row');
    assert.equal(await page.locator('#refresh').evaluate(e=>e.parentElement.className),'rate-filter');
    assert(!await page.getByText('예약 흐름에 맞춰, 날짜별로.',{exact:true}).count());
    assert.deepEqual(await page.locator('[data-tab]').allTextContents(),['예약률','요금 설정','AI 요금 조정','변경 이력']);
    assert(await page.locator('#occupancyPanel').isVisible());assert(!await page.locator('#rateCalendar').isVisible());
    assert.equal(await page.locator('#occupancyDates').evaluate(e=>e.open),false);
    assert.equal(await page.locator('#compare option').first().textContent(),'시점 비교 없음');
    assert(!await page.locator('#chartNote').isVisible(),'basis guidance starts folded');
    const beforeTab=calls.length;await page.locator('[data-tab=calendar]').click();assert(await page.locator('#rateCalendar').isVisible());assert(!await page.locator('#chart').isVisible());
    assert.equal(await page.locator('#rateCalendar [data-day="2026-12-25"] small').innerText(),'110%');
    for(const width of [320,360,390,412,768]){
      await page.setViewportSize({width,height:844});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'price calendar overflow at '+width);
      const filterBoxes=await page.locator('.rate-filter>#room,.rate-filter>#query,.rate-filter>#refresh').evaluateAll(es=>es.map(e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right};}));
      assert(filterBoxes.every(b=>Math.abs(b.y-filterBoxes[0].y)<1&&Math.abs(b.height-filterBoxes[0].height)<1),'room filter, query and refresh share a row and height');
      assert(filterBoxes[1].right<=filterBoxes[2].x&&filterBoxes[2].right<=width,'refresh fits after query at '+width);
      assert(await page.locator('#rateCalendar .day-cell').evaluateAll(cells=>cells.every(c=>c.scrollWidth<=c.clientWidth+1)),'calendar content overflow at '+width);
    }
    await page.setViewportSize({width:390,height:844});
    await page.locator('#rateCalendar').screenshot({path:'/tmp/oms-price-calendar-fit.png'});
    await page.locator('[data-tab=occupancy]').click();assert.equal(calls.length,beforeTab,'tab changes use cached data');

    assert.deepEqual(await page.locator('[data-range]').allTextContents(),['월간','주간','기간']);
    assert.equal(await page.locator('#customRange').isVisible(),false);await period('2026-12-01','2026-12-31');
    assert.equal(await page.locator('#occupancyCalendar .day-cell').count(),31);
    assert.equal(await page.locator('#coverage').innerText(),'21/31일 자료 확인');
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
    await page.locator('#compare').selectOption('year');assert.match(await page.locator('#comparisonNote').innerText(),/아직 없습니다/);
    await page.locator('#compare').selectOption('none');

    const comparisonCalls=calls.length;
    await page.locator('#occupancyRooms button').click();
    assert.equal(await page.locator('#occupancyRooms [data-all]').count(),0);assert.equal(await page.locator('#occupancyRooms [data-value="total"]').locator('..').innerText(),'All');
    const pickerRows=await page.locator('#occupancyRooms .property-picker-option').evaluateAll(es=>es.map(e=>e.getBoundingClientRect().toJSON()));assert.equal(pickerRows[0].y,pickerRows[1].y);assert(pickerRows[1].x>pickerRows[0].x);assert(pickerRows[2].y>pickerRows[0].y);
    await page.screenshot({path:'/tmp/oms-compact-room-picker.png'});
    await page.locator('#occupancyRooms [data-value="1"]').check();await page.locator('#occupancyRooms [data-value="2"]').check();
    await page.locator('#occupancyRooms button').click();
    assert.deepEqual(await page.locator('[data-series]').evaluateAll(es=>es.map(e=>e.dataset.series)),['total','1','2']);
    assert.equal(new Set(await page.locator('.chart-current').evaluateAll(es=>es.map(e=>e.getAttribute('stroke')))).size,3);
    assert.equal(await page.locator('[data-readout]').count(),3);
    await page.locator('#chart svg').focus();await page.keyboard.press('End');
    assert((await page.locator('[data-readout] strong').allTextContents()).every(v=>v==='100.0%'));
    await page.locator('[data-remove-series="total"]').click();assert.equal(await page.locator('[data-series="total"]').count(),0);
    assert.equal(await page.locator('[data-series]').count(),2);
    await page.locator('#occupancyRooms button').click();await page.locator('#occupancyRooms [data-value="total"]').check();await page.locator('#occupancyRooms button').click();
    for(const width of [320,390,768]){await page.setViewportSize({width,height:900});await page.waitForFunction(()=>Math.abs(document.querySelector('#chart svg').viewBox.baseVal.width-document.querySelector('#chart').clientWidth)<1);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.locator('.chart-card').screenshot({path:'/tmp/oms-room-comparison-'+width+'.png'});}
    assert.equal(calls.length,comparisonCalls,'room comparison never calls Beds24 or reloads cache');
    await clickLoad('#query');assert.equal(await page.locator('[data-series]').count(),3,'reloading the period preserves room choices');
    await page.locator('#occupancyRooms button').click();for(const box of await page.locator('#occupancyRooms [data-value]').all())await box.uncheck();await page.locator('#occupancyRooms button').click();
    assert.equal(await page.locator('[data-series]').count(),0);assert.match(await page.locator('#chart').innerText(),/비교할 객실/);
    await page.locator('#occupancyRooms button').click();await page.locator('#occupancyRooms [data-value="total"]').check();await page.locator('#occupancyRooms button').click();
    await page.setViewportSize({width:390,height:844});
    await clickLoad('[data-range=week]');await period('2026-12-07','2026-12-13');
    await clickLoad('#nextRange');await period('2026-12-14','2026-12-20');
    await clickLoad('#previousRange');await period('2026-12-07','2026-12-13');
    await clickLoad('[data-range=month]');await period('2026-12-01','2026-12-31');
    await clickLoad('#previousRange');await period('2026-11-01','2026-11-30');
    await clickLoad('#nextRange');await period('2026-12-01','2026-12-31');
    await clickLoad('#nextRange');await period('2027-01-01','2027-01-31');assert.equal(await page.locator('#rangeLabel').innerText(),'2027년 1월');
    await page.locator('[data-tab=calendar]').click();await page.locator('#room').selectOption('2');await page.locator('[data-tab=occupancy]').click();
    failNextGet=true;await clickLoad('#nextRange');
    assert.equal(await page.locator('#rangeLabel').innerText(),'2027년 1월');assert.equal(await page.locator('#to').inputValue(),'2027-01-31');
    await page.locator('.oms-status-notice:visible').filter({hasText:/다시 조회/}).waitFor();assert.match(await page.locator('.oms-status-notices').innerText(),/다시 조회/);
    const beforeAuto=calls.length;
    holdRefresh=true;const refreshStarted=new Promise(resolve=>markRefreshStarted=resolve);await page.locator('#nextRange').click();
    await page.waitForFunction(()=>document.querySelector('#rangeLabel').textContent.includes('2027년 2월')&&document.querySelector('#chart svg'));
    assert.equal(futureMissing,true,'period paints before external refresh completes');await refreshStarted;assert(releaseRefresh);releaseRefresh();await ready();await period('2027-02-01','2027-02-28');
    assert.equal(futureMissing,false,'moving to an uncached month imports it without refresh');
    assert.equal(calls.slice(beforeAuto).filter(c=>c.action==='rates_refresh').length,1);
    await page.locator('[data-tab=calendar]').click();assert.match(await page.locator('#rateCalendar [data-day="2027-02-01"] strong').innerText(),/만/);
    await page.locator('[data-tab=occupancy]').click();
    await clickLoad('#previousRange');const beforeRevisit=calls.length;await clickLoad('#nextRange');
    assert.equal(calls.slice(beforeRevisit).filter(c=>c.action==='rates_refresh').length,0,'cached revisits do not reimport');
    await clickLoad('#previousRange');

    await clickLoad('[data-range=week]');await period('2026-12-28','2027-01-03');
    assert.match(await page.locator('#rangeHint').innerText(),/2026 – 2027/);
    assert.equal(await page.locator('#room').inputValue(),'2');assert.equal(await page.locator('#occupancyCalendar .day-cell').count(),7);
    assert.deepEqual(await page.locator('#occupancyCalendar .weekday-title').allTextContents(),['월','화','수','목','금','토','일']);
    assert.equal(await page.locator('#occupancyCalendar .day-cell').first().getAttribute('data-day'),'2026-12-28');assert.equal(await page.locator('#rateCalendar .month-card').count(),0);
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
    await page.locator('.oms-status-notice:visible').filter({hasText:/올바른 날짜/}).waitFor();assert.match(await page.locator('.oms-status-notices').innerText(),/올바른 날짜/);
    await page.locator('#compare').selectOption('year');assert.match(await page.locator('#chartReadout').innerText(),/4\/6/); // Editing dates does not relabel loaded data.
    empty=true;failRefresh=true;await custom('2027-05-01','2027-05-31');assert.match(await page.locator('.chart-peak').innerText(),/아직 없습니다/);
    assert.equal(await page.locator('#coverage').innerText(),'0/31일 자료 확인');await page.locator('.oms-status-notice:visible').filter({hasText:/요청 한도/}).waitFor();assert.match(await page.locator('.oms-status-notices').innerText(),/요청 한도/);assert.equal(await page.locator('#from').inputValue(),'2027-05-01');empty=false;
    assert(calls.every(c=>['rates_get','rates_refresh'].includes(c.action)),'period navigation only reads data');
    assert.equal(calls.filter(c=>c.action==='rates_refresh').length,2,'only the missing future ranges is fetched automatically');

    await page.setViewportSize({width:390,height:844});await page.locator('[data-tab=calendar]').click();await page.locator('#room').selectOption('');await page.locator('[data-tab=occupancy]').click();
    await custom('2026-12-01','2026-12-31');await clickLoad('[data-range=month]');
    await page.locator('[data-tab=rules]').click();await page.locator('#legacyRateRules>summary').click();await page.locator('#specialDates>summary').click();await page.locator('#addSeason').click();await page.locator('#addSeason').click();assert.equal(await page.locator('[data-season-index]').count(),1);await page.locator('#addRule').click();await clickLoad('#saveRules');
    assert.equal(config.seasons[0].policy,'floor');assert.equal(config.seasons[0].multiplier,200);assert.equal(config.rules[0].adjust,-10);
    await page.screenshot({path:'/tmp/oms-rates-rules.png',fullPage:true});await page.locator('[data-tab=calendar]').click();
    await custom('2027-01-01','2027-12-31');assert.equal(await page.locator('#rateCalendar .month-card').count(),12);assert(!/%/.test(await page.locator('#rateCalendar').textContent()),'rate month overview shows prices, not occupancy');
    await page.locator('#rateCalendar [data-month="2027-06"]').click();await ready();await period('2027-06-01','2027-06-30');
    assert.equal(await page.locator('[data-range=month]').getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('#rangeLabel').innerText(),'2027년 6월');
    await page.locator('#openBase').click();
    assert.equal(await page.locator('[data-price-id="1"]').inputValue(),'80000','start-day base price is prefilled, without multiplier');
    assert.equal(await page.locator('[data-price-id="2"]').inputValue(),'120000');
    await page.locator('#priceSlot').selectOption('2');assert.equal(await page.locator('[data-price-id="1"]').inputValue(),'','unset price slot remains blank');
    await page.locator('#priceSlot').selectOption('1');assert.equal(await page.locator('[data-price-id="1"]').inputValue(),'80000');
    await page.locator('[data-price-id="1"]').fill('95000');await page.locator('#baseTo').fill('2027-06-29');
    await page.locator('[data-days="weekend"]').click();assert.equal(await page.locator('[data-price-id="1"]').inputValue(),'95000','end date and weekday choices keep edited amounts');
    await page.locator('[data-days="all"]').click();
    await page.locator('#baseNextYear').click();
    await page.waitForFunction(()=>document.querySelector('#baseReference').textContent==='2027-01-01 기준 · Daily Price 1');
    assert.equal(await page.locator('[data-price-id="1"]').inputValue(),'80000','next-year preset loads its start-day values');
    const beforeBaseInvalid=calls.filter(c=>c.action==='rates_preview').length;
    await page.locator('#baseTo').fill('2028-01-02');await page.locator('#baseForm button[type=submit]').click();
    assert(await page.locator('#baseTo').evaluate(e=>!e.checkValidity()));
    assert.equal(calls.filter(c=>c.action==='rates_preview').length,beforeBaseInvalid,'over-limit period cannot reach preview');
    await page.locator('#baseTo').fill('2027-12-31');
    assert(await page.locator('#baseTo').evaluate(e=>e.checkValidity()));

    assert.equal(await page.locator('#baseFrom').inputValue(),'2027-01-01');assert.equal(await page.locator('#baseTo').inputValue(),'2027-12-31');
    await page.locator('[data-price-id="1"]').fill('100000');await page.locator('[data-price-id="2"]').fill('150000');
    await page.screenshot({path:'/tmp/oms-rates-annual.png'});await page.locator('#baseForm button[type=submit]').click();await page.locator('#previewDialog').waitFor();await ready();
    assert.equal(calls.filter(c=>c.action==='rates_apply').length,0);assert.equal(calls.find(c=>c.action==='rates_preview').data.weekdays.length,7);
    await clickLoad('#applyRates');assert.equal(calls.filter(c=>c.action==='rates_apply').length,1);
    historical=true;await custom('2026-11-01','2026-11-30');await page.locator('[data-tab=occupancy]').click();await page.locator('#occupancyDates>summary').click();
    assert.equal(await page.locator('#coverage').innerText(),'30일 자료 확인');assert.equal(await page.locator('#occ').innerText(),'66.7%');
    const beforeHistoryCompare=calls.length;
    await page.locator('#occupancyRooms button').click();for(const box of await page.locator('#occupancyRooms [data-value]').all())await box.check();await page.locator('#occupancyRooms button').click();
    assert.deepEqual(await page.locator('[data-readout] strong').allTextContents(),['66.7%','50.0%','100.0%']);
    assert.equal(calls.length,beforeHistoryCompare,'historical room comparisons use saved bookings');
    await page.locator('[data-remove-series="1"]').click();await page.locator('[data-remove-series="2"]').click();

    assert.match(await page.locator('#historyNote').textContent(),/현재 등록된 객실 수 기준/);
    assert.equal(await page.locator('#openBase').isVisible(),false);assert.equal(await page.locator('#avgMultiplier').isVisible(),false);
    assert.equal(await page.locator('#previewRules').isVisible(),false);assert.equal(await page.locator('#loadHistory').isVisible(),false);
    assert.equal(await page.locator('#occupancyCalendar .day-cell strong').first().innerText(),'67%');
    await page.locator('#occupancyCalendar .day-cell').first().click();assert.equal(await page.locator('#editDay').isVisible(),false);
    assert(!/기본가|예상액|추천|KRW|100000/.test(await page.locator('#dayContent').innerText()));
    assert.match(await page.locator('#dayContent').innerText(),/예약률 50.0%/);await page.locator('[data-close=dayDialog]').click();
    const beforeCached=calls.length;await clickLoad('#refresh');
    assert(calls.slice(beforeCached).every(c=>c.action==='rates_get'),'covered past refresh must not call Beds24');
    await page.screenshot({path:'/tmp/oms-rates-history.png',fullPage:true});
    await page.setViewportSize({width:320,height:844});await page.locator('#occupancyCalendar .day-cell').first().waitFor();
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'history overflows at 320px');
    assert.equal(await page.locator('#occupancyCalendar .day-cell small').first().innerText(),'2/3실');
    await page.screenshot({path:'/tmp/oms-rates-history-320.png',fullPage:true});
    await page.setViewportSize({width:390,height:844});
    historyMissing=new Set(['2026-11-05','2026-11-06','2026-11-20','2026-12-01']);
    failHistory=true;await custom('2026-11-01','2026-12-10');assert.equal(await page.locator('#loadHistory').isVisible(),true);
    assert.match(await page.locator('#historyNote').textContent(),/미조회 4일/);
    const beforeFill=calls.length;failHistory=true;await clickLoad('#loadHistory');
    await page.locator('.oms-status-notice:visible').filter({hasText:/대기 중/}).waitFor();assert.match(await page.locator('.oms-status-notices').innerText(),/대기 중/);assert.equal(historyMissing.size,4);
    assert.equal(calls.slice(beforeFill).filter(c=>c.action==='sync_revenue').length,1,'deferred request stops the import, no retry loop');
    const beforeRetry=calls.length;await clickLoad('#loadHistory');
    assert.equal(historyMissing.size,0);assert.equal(await page.locator('#loadHistory').isVisible(),false);
    const imported=calls.slice(beforeRetry).filter(c=>c.action==='sync_revenue').map(c=>[c.data.from,c.data.to]);
    assert.deepEqual(imported,[['2026-11-05','2026-11-20'],['2026-12-01','2026-12-01']]);
    assert(!calls.slice(beforeRetry).some(c=>c.action==='rates_refresh'),'past import does not call the price calendar');
    await custom('2026-12-01','2026-12-31');const beforeMixed=calls.length;await clickLoad('#refresh');
    const refresh=calls.slice(beforeMixed).find(c=>c.action==='rates_refresh');
    assert.equal(refresh.data.from,'2026-12-11');assert.equal(refresh.data.to,'2026-12-31');
    assert.equal(await page.locator('#coverage').innerText(),'31일 자료 확인');
    await page.locator('[data-tab=calendar]').click();assert.equal(await page.locator('#openBase').isVisible(),true);
    assert.deepEqual(errors,[]);
    const online=fs.readFileSync('online.html','utf8'),home=fs.readFileSync('app.html','utf8');assert(!online.includes('href="rates.html"'));assert(!online.includes('href="revenue.html"'));assert(online.includes('href="#logs"'));assert(home.includes('id="ratesManagement"'));assert(home.indexOf('href="rates.html"')<home.indexOf('href="revenue.html"'));
    console.log('Rates UI: month/week/custom navigation, year/leap/week boundaries, missing-range auto loading, cached revisits, quota failure without retry, query failure rollback, dated chart and peak ties, touch/keyboard, missing data, no overlapping labels at 320–1200, annual bulk, protected rules, cached historical occupancy, no past price estimates, missing-only sequential imports and deferred stop passed');
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

