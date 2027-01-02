const {chromium}=require('playwright'),fs=require('fs'),http=require('http'),path=require('path'),assert=require('node:assert/strict');
(async()=>{
  const root=process.cwd(),server=http.createServer((req,res)=>{
    const f=path.join(root,new URL(req.url,'http://localhost').pathname);
    if(!fs.existsSync(f)||fs.statSync(f).isDirectory())return res.writeHead(404).end();
    res.setHeader('Content-Type',/\.m?js$/.test(f)?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html');res.end(fs.readFileSync(f));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true}),errors=[],calls=[];
    page.on('pageerror',e=>errors.push(e.message));
    let watch={ok:true,options:{mode:"off"},version:0};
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
        if(q.action==='rates_watch')return route.fulfill({json:watch});
        if(q.action==='rates_watch_save'){
          watch={ok:true,options:{...watch.options,mode:d.enabled?'auto':'off',...(d.settings?{cap:d.settings.max,cross:d.cross,pilot:d.settings,roomIds:d.settings.roomIds}:{})},version:d.version+1,
           report:{signals:[{date:'2027-09-10',occ:50,net:[1,3,3,3,3],strong:true}]}};
          return route.fulfill({json:watch});
        }
        if(q.action==='rates_propose'){
 config.advisor=d.settings;
 const generated='2026-12-11T03:00:00Z';return route.fulfill({json:{ok:true,id:'ai-job',count:2,generated_at:generated,data_at:generated,expires_at:'2026-12-11T03:10:00Z',strategy:{summary:'임박한 날짜의 낮은 예약률은 완만하게 할인합니다.'},proposals:[
 {key:'1:2026-12-20',room_id:1,date:'2026-12-20',current:100,target:90,base_price:100000,before_price:100000,after_price:90000,occupancy:20,lead:9,status:'change',reason:'9일 전 · 예약률 20% / 목표 60%'},
 {key:'2:2026-12-21',room_id:2,date:'2026-12-21',current:100,target:115,base_price:100000,before_price:100000,after_price:115000,occupancy:90,lead:10,status:'change',reason:'높은 예약률'},
 {key:'1:2026-12-24',room_id:1,date:'2026-12-24',current:200,target:200,base_price:100000,before_price:200000,after_price:200000,occupancy:20,lead:13,status:'protected',reason:'자동조정 제외 기간 · 현재 요금 보호'}]}});
 }
 if(q.action==='rates_save'){config=d.config;return route.fulfill({json:{ok:true}});}
        if(q.action==='rates_preview')return route.fulfill({json:{ok:true,id:'job',from:d.from,to:d.to,count:730,sample:[{room_id:1,date:d.from,field:'price1',before:80000,after:100000,reason:'기본 요금 일괄 입력'}]}});
        if(q.action==='rates_apply')return route.fulfill({json:{ok:true,message:'Beds24 반영을 확인했습니다.'}});
        if(q.action==='rates_get'&&failNextGet){failNextGet=false;return route.fulfill({status:503,json:{ok:false,message:'잠시 후 다시 조회해주세요.'}});}
        const days=[];
        for(let n=Date.parse(d.from);n<=Date.parse(d.to);n+=86400000)for(const room of [1,2]){
          const date=new Date(n).toISOString().slice(0,10),day=new Date(n).getUTCDate();
          if(empty||(date>='2026-12-01'&&date<='2026-12-10'))continue;
          days.push({date,room_id:room,booked:[24,31].includes(day)?8:(day%5)+(room===1?1:3),available:[24,31].includes(day)?0:4,multiplier:date.endsWith('24')?200:100,prices:{price1:room===1?80000:120000},updated_at:'2026-12-11T03:00:00Z'});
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
    await page.locator('[data-tab=rules]').click();
    const toggle=page.getByRole('switch',{name:'AI 요금 자동설정'});
    await toggle.getByText('OFF').waitFor();
    assert.equal(await page.locator('#watchMode,#advisorAddExcluded,#advisorExcluded,#advisorExcludeFrom').count(),0);
    assert(await page.evaluate(()=>document.querySelector('#requestAdvisor').getBoundingClientRect().bottom<=document.querySelector('.oms-nav').getBoundingClientRect().top),'preview button clears OMS navigation');
    assert(await page.evaluate(()=>document.querySelector('.rate-tabs').getBoundingClientRect().top-document.querySelector('.rate-range').getBoundingClientRect().bottom<6));
    const capture=async name=>page.screenshot({path:'/tmp/oms-auto-'+name+'.png'});
    await capture('home');
    await page.locator('#specialDates>summary').click();
    await page.locator('#addSeason').click();
    for(const width of [320,360,390,430,768]){
      await page.setViewportSize({width,height:844});
      assert(await page.evaluate(()=>{
        const [card,add,save]=['specialDates','addSeason','saveAdvisorSeasons'].map(id=>document.getElementById(id).getBoundingClientRect());
        return save.right<card.right&&add.left>card.left&&save.left>add.right&&save.top===add.top&&document.documentElement.scrollWidth<=innerWidth;
      }),'both exclusion actions fit '+width);
      if(width===360)await capture('exclude');
    }
    await clickLoad('#saveAdvisorSeasons');
    assert.equal(config.seasons[0].name,'자동조정 제외 기간');
    await page.locator('#specialDates>summary').click();
    await page.locator('#watchSettings>summary').click();
    await page.locator('[data-policy=target]').click();
    assert.equal(await page.locator('[data-month-target]').count(),4);
    await page.locator('[data-month-target="3"]').fill('55');
    await page.locator('[data-profile=minimal]').click();
    await page.locator('#priceConditions>summary').click();
    for(const width of [320,390,768]){
     await page.setViewportSize({width,height:844});
     assert(await page.evaluate(()=>{
      const label=document.querySelector('label[for="watchCap"]').getBoundingClientRect(),box=document.querySelector('#watchCap').getBoundingClientRect();
      return label.height<21&&label.right<box.left&&box.width<=75&&Math.abs((box.y+box.height/2)-(label.y+label.height/2))<3&&document.documentElement.scrollWidth<=innerWidth;
     }),'compact inline cap');
    }
    await page.setViewportSize({width:390,height:844});
    await capture('targets');
    const capHelp=page.locator('#capHelp'),crossHelp=page.locator('#crossHelp');
    assert(!await capHelp.isVisible()&&!await crossHelp.isVisible());
    await page.locator('[aria-controls=capHelp]').click();assert(await capHelp.isVisible());
    await page.locator('[aria-controls=crossHelp]').click();assert(!await capHelp.isVisible()&&await crossHelp.isVisible());
    await page.locator('#watchCap').fill('220');
    await page.locator('#watchCross').check();
    await clickLoad('#saveWatch');
    assert.equal(await page.locator('#watchSettings').evaluate(e=>e.open),true);
    await page.locator('#watchSettings>summary').click();
    const requests=()=>calls.filter(x=>x.action==='rates_watch_save').map(x=>x.data);
    assert.equal(requests()[0].kind,'pilot');assert.equal(requests()[0].settings.profile,'minimal');
    assert.deepEqual(requests()[0].settings.targets,[90,80,65,55]);
    assert.equal(requests()[0].enabled,false);assert.equal(requests()[0].settings.max,220);
    assert.equal(await toggle.getAttribute('aria-checked'),'false');
    page.once('dialog',d=>d.dismiss());await toggle.click();await ready();assert.equal(requests().length,1);
    page.once('dialog',d=>d.accept());await toggle.click();await ready();
    assert.equal(requests()[1].enabled,true);assert.equal(requests()[1].settings.max,220);assert.equal(requests()[1].cross,true);
    assert.equal(await toggle.getAttribute('aria-checked'),'true');
    assert.equal(await page.locator('#rateStatus').textContent(),'');
    assert.equal(await page.locator('#watchSettings').evaluate(e=>e.open),false);
    await page.locator('.surge-band summary').first().click();
    assert.match(await page.locator('#watchReport').innerText(),/2027-09-10/);
    await toggle.click();await ready();assert.equal(requests()[2].enabled,false);assert.equal(await toggle.getAttribute('aria-checked'),'false');
    assert.equal(await page.locator('#legacyRateRules').evaluate(e=>e.open),false);
    assert.equal(await page.locator('#advisorGoal,#runChoice').count(),0);
    await page.locator('#watchSettings>summary').click();
    assert.equal(await page.locator('[data-month-target="3"]').inputValue(),'55');
    await page.locator('[data-profile=aggressive]').click();await page.locator('[data-advisor-floor="1"]').fill('80000');
    await page.locator('#requestAdvisor').click();await page.locator('#advisorResults').waitFor();await ready();
    await page.locator('#reviewView [data-review=month]').click();
    assert.equal(await page.locator('.review-month button').count(),3);
    await page.locator('#reviewView [data-review=grid]').click();
    assert.match(await page.locator('.review-matrix').innerText(),/스탠다드/);
    await page.locator('#reviewView [data-review=summary]').click();
    const proposed=calls.find(x=>x.action==='rates_propose');assert.equal(proposed.data.settings.profile,'aggressive');assert.equal(proposed.data.settings.floors[1],80000);assert.equal(proposed.data.settings.policy,'target');
    assert.equal(calls.filter(x=>x.action==='rates_apply').length,0,'request never applies prices');
    assert.equal(await page.locator('#advisorList .advisor-item').count(),2);assert.match(await page.locator('#advisorStatus').innerText(),/아직 요금에 반영되지/);
    await page.locator('[data-advisor-key="2:2026-12-21"]').uncheck();assert.match(await page.locator('#applyAdvisor').innerText(),/1건/);
    await page.locator('[data-advisor-filter=protected]').click();assert.match(await page.locator('#advisorList').innerText(),/200%/);assert.equal(await page.locator('#advisorList input').count(),0);
    await page.locator('#advisorList summary').click();assert.match(await page.locator('#advisorList').innerText(),/자동조정 제외 기간 · 현재 요금 보호/);
    await page.locator('[data-advisor-filter=change]').click();
    for(const width of [320,390,768]){await page.setViewportSize({width,height:900});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.locator('#rulesPanel').screenshot({path:'/tmp/oms-ai-proposal-'+width+'.png'});}
    await page.locator('#applyAdvisor').click();await ready();assert.deepEqual(calls.find(x=>x.action==='rates_apply').data.keys,['1:2026-12-20']);assert.match(await page.locator('#advisorStatus').innerText(),/반영.*1건/);assert.equal(await page.locator('#advisorResults').isVisible(),false);
    await page.locator('#requestAdvisor').click();await page.locator('#advisorResults').waitFor();await ready();
    await page.locator('[data-advisor-floor="1"]').fill('90000');assert.equal(await page.locator('#advisorResults').isVisible(),false);assert.equal(await page.locator('#applyAdvisor').isVisible(),false);
    await page.locator('#requestAdvisor').click();await page.locator('#advisorResults').waitFor();await ready();await page.locator('#advisorSelectAll').uncheck();assert.equal(await page.locator('#applyAdvisor').isDisabled(),true);
    await page.locator('#advisorSelectAll').check();await page.clock.setFixedTime(new Date('2026-12-11T03:11:00Z'));await page.locator('#applyAdvisor').click();assert.equal(calls.filter(x=>x.action==='rates_apply').length,1);await page.locator('.oms-status-notice:visible').filter({hasText:/만료/}).waitFor();assert.match(await page.locator('.oms-status-notices').innerText(),/만료/);
    assert.deepEqual(errors,[]);console.log('AI pricing UI: compact settings, request-only proposal, per-item approval, protected reasons, no extra provider calls, expiry and mobile layouts passed');
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

