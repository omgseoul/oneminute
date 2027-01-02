import {scanDemand,lastSteps,watchPlan,offset} from './rate-watch.mjs';
import {advisorSettings,buildAdvisorProposal} from './rate-advisor.mjs';
import {today} from './rate-model.mjs';
import {pilotSettings,monthEnd,monthPlans,pilotPlan,daySummary} from './rate-pilot.mjs';

export function createWatch({rpc,ctl,aiCtl,advisor,refresh,payload,apply}){
 const watch=(p_action,p_property,p_data={})=>rpc('oms_rate_watch',{p_action,p_property,p_data});
 const get=p=>watch('get',p);
 const current=p=>ctl('get',p,{from:today(),to:today()});
 async function save(p,d,actor){
  const state=await current(p),old=await get(p);
  const options={...old.options};
  if(d.kind==='pilot'){
   if(typeof d.enabled!=='boolean')throw Error('자동설정 상태를 확인해주세요.');
   if(d.enabled||d.settings){
    const pilot=pilotSettings(d.settings,state.rooms,today());
    Object.assign(options,{pilot,cap:pilot.max,cross:d.cross===true,roomIds:pilot.roomIds,floors:pilot.floors});
   }
   options.mode=d.enabled?'auto':'off';
   // Existing queue uses inclusive ISO dates for eligibility only. Always bound actual reads in reviewPilot.
   if(d.enabled)options.daily={from:today(),to:'9999-12-31',rolling:true};
   else delete options.daily;
  }else if(options.pilot){
   throw Error('AI 요금 자동설정 화면을 새로고침해주세요.');
  }else if(d.kind==='daily'){
   if(d.enabled===false)delete options.daily;
   else{
    if(d.enabled!==true)throw Error('실행 방식을 선택해주세요.');
    options.daily=advisorSettings(d.settings,state.rooms);
    if(options.daily.to>offset(today(),365))throw Error('일반 AI 자동 조정은 1년 이내로 설정해주세요.');
   }
  }else if(d.kind==='surge'){
   if(!['off','auto'].includes(d.mode))throw Error('감시 방식을 확인해주세요.');
   if(d.mode==='off'&&d.cap==null)options.mode='off';
   else{
    const s=advisorSettings({...d.settings,from:today(),to:today()},state.rooms);
    if(!Number.isInteger(d.cap)||d.cap<100||d.cap>1000)throw Error('급등 최고 배율을 확인해주세요.');
    Object.assign(options,{mode:d.mode,cap:d.cap,cross:d.cross===true,roomIds:s.roomIds,floors:s.floors});
   }
  }else throw Error('실행 설정을 확인해주세요.');
  if((d.kind==='surge'?d.mode==='auto':d.enabled===true)&&d.confirm!==true)throw Error('자동 반영을 확인해주세요.');
  await watch('save',p,{actor,options,version:d.version,revision:d.revision});
  return get(p);
 }
 async function reviewPilot(p,input,date,prior,guard,protectedDates=new Set(),losses=[]){
  const settings=pilotSettings(input,prior.rooms,date);
  const range={from:date,to:monthEnd(date,3)};
  await guard();
  // Include the start of this month, and equal-lead comparisons for a manual preview.
  const fresh=await refresh(p,range.from,range.to,63);
  const {rooms,rows,bookings}=fresh;
  if(prior.rooms.length!==rooms.length||rooms.some(r=>!prior.rooms.some(x=>x.id===r.id&&Number(x.qty)===Number(r.qty))))
   throw Error('객실 구성이 변경되어 자동 반영을 보류했습니다.');
  const state=await ctl('get',p,range);
  if(state.revision!==prior.revision)throw Error('요금 설정을 새로고침해주세요.');
  const live=new Set(rows.map(x=>x.room_id+':'+x.date));
  state.days=state.days.filter(x=>live.has(x.room_id+':'+x.date));
  if(!state.days.length)throw Error('기간 내 객실 요금을 확인할 수 없습니다.');
  const prev=await get(p);
  if(settings.roomIds.some(id=>!rooms.some(r=>r.id===id)))throw Error('대상 객실이 변경되었습니다.');
  const sales=bookings.filter(b=>['confirmed','new'].includes(b.status)).map(b=>({
   a:b.arrival,d:b.departure,r:b.roomId,t:b.bookingTime,g:b.masterId>0?b.masterId:b.apiReference||b.bookingTime
  }));
  // PMS can lead local sync. Protect fresh signals even before the event worker sees them.
  for(const x of scanDemand({sales,losses},rooms,date).signals)protectedDates.add(x.date);
  for(const x of prev.report?.signals||[])protectedDates.add(x.date);
  for(const x of prev.report?.prices||[])if(x.target>100)protectedDates.add(x.date);
  for(const x of lastSteps(state.history.filter(h=>h.kind==='surge'&&h.status==='applied')
    .map(h=>({at:h.updated_at,items:h.detail.steps}))).values())if(x.target>x.anchor)protectedDates.add(x.date);
  const months=monthPlans({rows:state.days,rooms,bookings,losses,settings,asOf:date,last:prev.nightly||{}});
  if(!months.some(m=>m.valid))throw Error('월간 예약 또는 객실 자료가 부족해 요금 조정을 보류합니다.');
  state.recentChangeKeys=await aiCtl('recent',p,{...range,hours:23});
  const strategy=settings.policy==='auto'?await advisor(state,{...settings,...range,goal:'balanced',maxStep:5}):
   {summary:'이번 달 말까지의 목표와 최근 7일 예약 속도를 비교했습니다.'};
  await guard();
  const proposals=pilotPlan({state,settings,strategy,months,asOf:date,protectedDates});
  return {proposals,strategy,months,rows:state.days,settings:{...settings,...range},version:prev.version};
 }
 async function preview(p,d,actor){
  const date=today(),state=await current(p);
  if(state.config.mode==='auto')throw Error('기존 규칙 자동 실행을 먼저 중지해주세요.');
  if(state.revision!==d.revision)throw Error('요금 설정을 새로고침해주세요.');
  const lease=await aiCtl('begin',p);
  try{
   const {proposals,strategy,months,settings,rows,version}=await reviewPilot(p,d.settings,date,state,async()=>{});
   const changes=proposals.filter(x=>x.status==='change');
   const detail={from:settings.from,to:settings.to,settings,watchVersion:version,proposals,strategy,
    months,summary:daySummary(proposals),count:changes.length,sample:changes.slice(0,12),
    generated_at:new Date().toISOString(),expires_at:new Date(Date.now()+600000).toISOString(),data_at:rows[0].updated_at};
   const job=await aiCtl('prepare',p,{actor,kind:'ai',expected_revision:d.revision,payload:payload(changes,'after'),previous:payload(changes,'before'),detail});
   return {ok:true,id:job.id,...detail};
  }finally{await aiCtl('end',p,lease);}
 }
 async function process(job){
  const {property:p,config,options:o,today:date,revision,generation,lease}=job;
  const auth={revision,generation,lease},finish={...auth};
  const guard=()=>watch('guard',p,auth);
  async function send(changes,kind,from,to,rows){
   if(!changes.length)return 0;
   if(config.mode==='auto')throw Error('기존 배율 자동 실행을 먼저 중지해주세요.');
   await guard();
   const guards=payload(changes.map(x=>({...x,field:'price1',base:x.base??x.base_price})),'base');
   const valid=new Set(changes.map(x=>x.room_id+':'+x.date));
   const stock=Object.fromEntries(rows.filter(x=>valid.has(x.room_id+':'+x.date)).map(x=>[x.room_id+':'+x.date,x.available]));
   const detail={count:changes.length,from,to,stock,sample:changes.slice(0,12),guards,
    steps:kind==='surge'?changes.map(({room_id,date,target,anchor,raisedAt})=>({room_id,date,target,anchor,raisedAt})):[]};
   const preview=await aiCtl('prepare',p,{expected_revision:revision,actor:'rate:'+kind,kind,detail,
    payload:payload(changes,'after'),previous:payload(changes,'before')});
   const res=await apply(p,preview.id,undefined,guard);
   if(!res.ok)throw Error(res.message);
   return changes.length;
  }
  try{
   const protectedDates=new Set();
   let losses=[];
   if(o.mode==='auto'){
    const data=await watch('data',p,auth),scan=scanDemand(data,job.rooms,date);
    losses=data.losses||[];
    const prior=lastSteps(data.previous),dates=new Set();
    for(const x of scan.signals){
     if(!x.observe&&x.net[3]>0)dates.add(x.date);
     protectedDates.add(x.date);
    }
    for(const x of prior.values())if(x.date>=date&&x.target>x.anchor){
     dates.add(x.date);protectedDates.add(x.date);
    }
    // Fetch fresh PMS data only for actionable ranges. The long scan itself is local.
    const report={from:date,to:scan.end,signals:scan.signals,groups:scan.groups,prices:[],applied:0};
    finish.report=report;
    const windows=[];
    for(const day of [...dates].sort()){
     const prev=windows.at(-1);
     if(prev&&day<=offset(prev.to,4)&&day<offset(prev.from,90))prev.to=day;
     else windows.push({from:day,to:day});
    }
    for(const period of windows){
     await guard();
     const {bookings,rooms,rows}=await refresh(p,period.from,period.to,7);
     if(job.rooms.length!==rooms.length||rooms.some(r=>!job.rooms.some(x=>x.id===r.id&&Number(x.qty)===Number(r.qty)))){
      throw Error('객실 구성이 변경되어 자동 반영을 보류했습니다.');
     }
     const state=await ctl('get',p,period);
     const live=new Set(rows.map(x=>x.room_id+':'+x.date));
     const {changes,results}=watchPlan({scan,prior,rows:state.days.filter(x=>live.has(x.room_id+':'+x.date)),bookings,rooms,options:o,config});
     report.prices.push(...results);
     report.applied+=await send(changes,'surge',period.from,period.to,rows);
    }
   }
   if(job.daily&&o.pilot&&o.mode==='auto'){
    const {proposals,months,settings,rows}=await reviewPilot(p,o.pilot,date,job,guard,protectedDates,losses);
    const changes=proposals.filter(x=>x.status==='change'&&Math.abs(x.target-x.current)*100<=15*x.current);
    const applied=await send(changes,'daily',settings.from,settings.to,rows);
    finish.nightly={date,months,summary:daySummary(proposals),applied,held:proposals.length-applied};
   }else if(job.daily&&!o.pilot){
    const s=advisorSettings({...o.daily,from:date},job.rooms);
    await guard();
    const {rows,rooms}=await refresh(p,s.from,s.to);
    const state=await ctl('get',p,s);
    const live=new Set(rows.map(x=>x.room_id+':'+x.date));
    state.days=state.days.filter(x=>live.has(x.room_id+':'+x.date));
    if(!state.days.length||!s.roomIds.every(id=>rooms.some(r=>r.id===id)))throw Error('자동 조정 대상 객실 자료를 확인해주세요.');
    state.recentChangeKeys=await aiCtl('recent',p,{from:s.from,to:s.to,hours:s.cooldownHours});
    const strategy=await advisor(state,s);
    const proposals=buildAdvisorProposal(state,s,strategy,date).filter(x=>x.status==='change');
    const byKey=new Map(state.days.map(x=>[x.room_id+':'+x.date,x]));
    const changes=proposals.filter(x=>{
     const row=byKey.get(x.key);
     if(!row||protectedDates.has(x.date)||x.target<(config.min||10)||x.target>(config.max||1000))return false;
     if(x.current!==100&&(row.managed_multiplier==null||Math.abs(row.managed_multiplier-x.current)>.01))return false;
     return Math.abs(x.target-x.current)*100<=15*x.current;
    });
    const applied=await send(changes,'daily',s.from,s.to,rows);
    finish.nightly={date,applied,held:proposals.length-applied};
   }
  }catch(e){finish.error=String(e.message||'자동 분석을 다시 시도합니다.').slice(0,180);}
  finally{await watch('finish',p,finish);}
 }
 async function drain(property=null){
  const job=await watch('claim',property);
  if(job?.lease)await process(job);
 }
 return {get,save,drain,preview};
}
