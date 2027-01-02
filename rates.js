import {createBaseRateLoader,limitBaseRange} from './rates-base.mjs?v=20261222-prefill';
import {createAdvisorUI} from './rates-advisor.js?v=20270102-demand';
import {occupancySeries} from './rates-occupancy.mjs?v=20261211-compact-room-picker';
import {dates,today,iso,dayMs,defaultConfig,validateConfig,recommend,occupancy} from './rate-model.mjs?v=20261211-rates';
(async()=>{
const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const session=await omgSession.require({allowCompleted:true});if(!session)return;if(session.sessionKind!=='owner'){location.replace('app.html');return;}
const result=await omgSupabase.rpc('list_property_shares',{p_access_token:session.accessToken});if(result.error||!result.data?.ok)throw Error('지점 정보를 불러오지 못했습니다.');const properties=result.data.properties.filter(p=>p.is_own||['property_settings','messages'].every(k=>(p.permissions||[]).includes(k)));if(!properties.length)throw Error('관리 가능한 지점이 없습니다.');let property=(properties.find(p=>p.property_id===session.propertyId)||properties[0]).property_id,state=null,config=defaultConfig(),dirty=false,busy=false,job=null,daySelection=null;
const nextYear=Number(today().slice(0,4))+1;$('baseNextYear').textContent=nextYear+'년 전체 선택';
let rangeMode='month',rangeAnchor=today(),loadedRange=null,chartDate=null;
let advisorUI;let occupancyPicker;const roomChoices=new Map(),palette=['#2474c4','#d47720','#159180','#8c62c5','#c34f70','#647b25','#48778f','#ae693d'];
const choices=()=>roomChoices.get(property)||['total'];
const occupancyIds=()=>state.rooms.filter(r=>choices().includes('total')||choices().includes(String(r.id))).map(r=>r.id);
function mountOccupancyPicker(){
 const valid=choices().filter(k=>k==='total'||state.rooms.some(r=>String(r.id)===k));roomChoices.set(property,valid);occupancyPicker?.destroy();
 occupancyPicker=omgPropertySelector.mountMulti({host:$('occupancyRooms'),title:'예약률 비교',items:[{value:'total',label:'All'},...state.rooms.map(r=>({value:String(r.id),label:r.name}))],selectedValues:valid,allowSelectAll:false,allLabel:(state.rooms.length+1)+'개 그래프 선택',selectionUnit:'개 그래프',onChange:ids=>{roomChoices.set(property,ids);render();}});
}
const name=id=>state?.rooms.find(r=>r.id===Number(id))?.name||String(id),message=(s='',error=false)=>{$('rateStatus').textContent=s;$('rateStatus').classList.toggle('error',error);};
const cash=n=>n==null?'미설정':new Intl.NumberFormat('ko-KR',{maximumFractionDigits:2}).format(n),short=n=>n==null?'—':state.currency==='KRW'&&n>=10000?(n/10000).toFixed(n%10000?1:0)+'만':cash(n),range=()=>({from:$('from').value,to:$('to').value}),selected=()=>state?.rooms.filter(r=>!$('room').value||r.id===Number($('room').value)).map(r=>r.id)||[];
async function api(action,data={},absolute=false){const r=await fetch(OMG_SUPABASE.url+'/functions/v1/beds24',{method:'POST',headers:{'Content-Type':'application/json',apikey:OMG_SUPABASE.publishableKey},body:JSON.stringify({access_token:session.accessToken,action:absolute?action:'rates_'+action,data:{...data,property_id:property}}),signal:AbortSignal.timeout(180000)});const v=await r.json();if(!r.ok||v.ok===false)throw Error(v.message||'요금 요청에 실패했습니다.');return v;}
const baseRates=createBaseRateLoader({api,getState:()=>state,getProperty:()=>property});
async function task(fn){if(busy)return;busy=true;document.querySelectorAll('button,input,select').forEach(e=>e.disabled=true);$('rateProperty').inert=true;try{document.querySelectorAll('.dialog-status').forEach(e=>e.textContent='처리 중…');await fn();document.querySelectorAll('.dialog-status').forEach(e=>e.textContent='');}catch(e){const m=e.name==='TimeoutError'?'응답이 지연되었습니다. 변경 이력에서 반영 여부를 확인해주세요.':e.message;message(m,true);document.querySelectorAll('dialog[open] .dialog-status').forEach(x=>{x.textContent=m;x.classList.add('error');});}finally{busy=false;document.querySelectorAll('button,input,select').forEach(e=>e.disabled=false);$('rateProperty').inert=false;advisorUI?.refreshControls();}}
function shortDate(date){return Number(date.slice(5,7))+'/'+Number(date.slice(8));}
function dayLabel(date){return shortDate(date)+' ('+'일월화수목금토'[new Date(date).getUTCDay()]+')';}
function chooseRange(kind,anchor=rangeAnchor){
  rangeMode=kind;rangeAnchor=anchor;
  if(kind!=='custom'){
    const date=new Date(anchor),y=date.getUTCFullYear(),m=date.getUTCMonth();
    const from=kind==='month'?iso(Date.UTC(y,m,1)):iso(date.getTime()-((date.getUTCDay()+6)%7)*dayMs);
    const to=kind==='month'?iso(Date.UTC(y,m+1,0)):iso(Date.parse(from)+6*dayMs);
    $('from').value=from;$('to').value=to;
    $('rangeLabel').textContent=kind==='month'?y+'년 '+(m+1)+'월':shortDate(from)+' – '+shortDate(to);
    $('rangeHint').textContent=kind==='week'?from.slice(0,4)+(from.slice(0,4)===to.slice(0,4)?'년':' – '+to.slice(0,4)+'년')+' · 월요일 – 일요일':'';
    $('previousRange').setAttribute('aria-label',kind==='month'?'이전 달':'이전 주');
    $('nextRange').setAttribute('aria-label',kind==='month'?'다음 달':'다음 주');
  }
  $('rangeNavigation').hidden=kind==='custom';$('customRange').hidden=kind!=='custom';
  document.querySelectorAll('[data-range]').forEach(b=>{b.classList.toggle('active',b.dataset.range===kind);b.setAttribute('aria-pressed',String(b.dataset.range===kind));});
}
async function changePeriod(kind,anchor=rangeAnchor){
  const before={...range(),mode:rangeMode,anchor:rangeAnchor};
  chooseRange(kind,anchor);
  try{await load();}catch(e){chooseRange(before.mode,before.anchor);$('from').value=before.from;$('to').value=before.to;throw e;}
}
function movePeriod(step){
  const start=new Date($('from').value);
  const anchor=rangeMode==='month'?iso(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+step,1)):iso(start.getTime()+step*7*dayMs);
  return changePeriod(rangeMode,anchor);
}
function askDiscard(){return !dirty||confirm('저장하지 않은 배율 설정이 있습니다. 변경 내용을 버릴까요?');}
const propertyPicker=omgPropertySelector.mountSingle({host:$('rateProperty'),title:'요금 관리 지점',items:properties.map(p=>({value:p.property_id,label:p.property_name})),value:property,onChange:id=>{if(busy)return;if(!askDiscard()){propertyPicker.setItems(properties.map(p=>({value:p.property_id,label:p.property_name})),property);return;}property=id;dirty=false;state=null;task(()=>load(true));}});
async function pastHistory(period){
  if(period.from>=today())return null;
  const r=await omgSupabase.rpc('rate_history',{p_access_token:session.accessToken,p_property:property,p_from:period.from,p_to:period.to});
  if(r.error||!r.data?.ok)throw Error(r.error?.message||'과거 예약률을 불러오지 못했습니다.');
  return r.data;
}
function mergeHistory(value,past){
  if(!past)return {...value,past:null};
  const byDay=new Map(value.days.map(d=>[d.date+':'+d.room_id,d]));
  for(const d of past.days){
    const key=d.date+':'+d.room_id,stored=byDay.get(key);
    byDay.set(key,{...stored,...d,prices:stored?.prices||{},multiplier:stored?.multiplier??null});
  }
  return {...value,days:[...byDay.values()],past};
}
async function load(reset=false,autoLoad=true){
  const requested=range();dates(requested.from,requested.to);
  message('선택한 기간의 자료를 불러오는 중…');
  let [value,past]=await Promise.all([api('get',requested),pastHistory(requested)]),warning='';
  let firstPaint=true;
  function paint(){
  state=mergeHistory(value,past);loadedRange={...requested,mode:rangeMode};
  if(rangeAnchor<requested.from||rangeAnchor>requested.to)rangeAnchor=requested.from;
  if(firstPaint&&reset||!dirty){config={...defaultConfig(),...state.config};renderConfig();dirty=false;}
  const old=$('room').value;$('room').innerHTML='<option value="">전체 객실</option>'+state.rooms.map(r=>`<option value="${r.id}">${esc(r.name)}</option>`).join('');
  if(state.rooms.some(r=>String(r.id)===old))$('room').value=old;
  mountOccupancyPicker();render();advisorUI?.render();message(warning||(!state.rooms.length?'연결된 객실 정보를 확인할 수 없습니다. 숙소 정보에서 Beds24 연결을 확인해주세요.':''),!!warning);
  }
  paint();firstPaint=false;
  if(autoLoad){
    try{
      // A saved row with no price is genuinely unset; only absent rows need fetching.
      const saved=new Set(value.days.map(d=>d.date+':'+d.room_id));
      const missing=dates(requested.from,requested.to).filter(date=>date>=today()&&(!value.rooms.length||value.rooms.some(r=>!saved.has(date+':'+r.id))));
      if(missing.length){
        message('Beds24에서 선택한 기간의 예약·요금을 불러오는 중…');
        await api('refresh',{from:missing[0],to:missing.at(-1)});
        value=await api('get',requested);
      }
      if(past&&(past.missing_capacity||past.missing_dates?.length)){
        await fillHistory(requested);
        [value,past]=await Promise.all([api('get',requested),pastHistory(requested)]);
      }
    }catch(e){warning=e.message||'자료를 불러오지 못했습니다. 잠시 후 다시 조회해주세요.';}
  }

  paint();

}
async function fillHistory(period){
  let past=await pastHistory(period);if(!past)return 0;
  if(past.missing_capacity){
    message('과거 예약률 계산에 필요한 객실 정보를 확인합니다…');
    await api('refresh',{from:today(),to:today()});past=await pastHistory(period);
    if(past.missing_capacity)throw Error('등록된 객실 수를 확인할 수 없습니다. Beds24 객실 설정을 확인해주세요.');
  }
  // At most one import range per calendar month. Include already cached gaps
  // between missing dates to avoid a request for every isolated missing day.
  const chunks=[];
  for(const day of past.missing_dates){
    const last=chunks.at(-1);
    if(last&&last.to.slice(0,7)===day.slice(0,7))last.to=day;
    else chunks.push({from:day,to:day});
  }
  for(let i=0;i<chunks.length;i++){
    message(`과거 예약 확인 중 · ${i+1}/${chunks.length} (${chunks[i].from} ~ ${chunks[i].to})`);
    const v=await api('sync_revenue',{...chunks[i],basis:'staying'},true);
    if(v.complete!==true)throw Error(v.warning||'과거 예약 조회가 대기 중입니다. 잠시 후 다시 눌러주세요.');
  }
  return chunks.length;
}
async function refreshRange(historyOnly=false){
  const period=historyOnly&&loadedRange?{from:loadedRange.from,to:loadedRange.to}:range();dates(period.from,period.to);
  let count=0;
  try{
    count=await fillHistory(period);
    if(!historyOnly&&period.to>=today()){
      message('Beds24에서 예약·요금을 불러옵니다…');await api('refresh',{from:period.from<today()?today():period.from,to:period.to});
    }
  }catch(e){await load(false,false).catch(()=>{});throw e;}
  await load(false,false);message(period.to<today()||historyOnly?(count?'과거 예약률을 불러왔습니다.':'저장된 예약으로 과거 예약률을 확인했습니다.'):'예약·요금 갱신 완료');
}
function viewRows(){return (state?.days||[]).filter(r=>selected().includes(r.room_id));}
function daily(ids=selected()){const rows=(state?.days||[]).filter(r=>ids.includes(r.room_id)),period=loadedRange||range();return dates(period.from,period.to).map(date=>{const group=rows.filter(r=>r.date===date),complete=group.length===ids.length&&ids.length>0;return {date,rows:group,occupancy:complete?occupancy(group):null};});}
let resizeTimer;window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{if(state&&!$('occupancyPanel').hidden)chart(daily(occupancyIds()));},100);});
function render(){
  const days=daily(occupancyIds()),all=viewRows(),known=days.filter(x=>x.occupancy!=null),weighted=occupancy(known.flatMap(x=>x.rows)),pastOnly=loadedRange.to<today();
  $('occupancySummaryLabel').textContent=choices().includes('total')?'전체 기간 예약률':'선택 객실 기간 예약률';
  $('occ').textContent=weighted==null?'—':weighted.toFixed(1)+'%';
  const mult=all.filter(r=>r.date>=today()&&r.multiplier!=null);$('avgMultiplier').textContent=mult.length?Math.round(mult.reduce((s,r)=>s+r.multiplier,0)/mult.length)+'%':'—';
  $('avgMultiplier').parentElement.hidden=pastOnly;
  $('coverage').textContent=known.length===days.length?days.length+'일 자료 확인':known.length+'/'+days.length+'일 자료 확인';
  const oldest=all.map(r=>r.updated_at).filter(Boolean).sort()[0];
  $('freshness').textContent=(oldest?'자료 갱신 · '+new Date(oldest).toLocaleString('ko-KR'):'저장 자료 없음')+(state.past?' · 과거는 저장 예약·현재 객실 수 기준':' · 예약률은 판매 가능한 재고 기준');
  $('historyNote').hidden=!state.past;
  $('historyNote').textContent=state.past?'과거 예약률은 현재 등록된 객실 수 기준입니다. 당시 객실 수 변경·운영 중단은 반영되지 않습니다.'+(state.past.missing_dates.length?` 미조회 ${state.past.missing_dates.length}일은 예약을 불러오면 표시됩니다.`:'')+(state.past.missing_capacity?' 객실 정보 확인이 필요합니다.':''):'';
  $('loadHistory').hidden=!state.past||(!state.past.missing_dates.length&&!state.past.missing_capacity);
  $('openBase').hidden=pastOnly;$('previewRules').parentElement.hidden=pastOnly;$('priceNote').hidden=pastOnly;
  $('pastPriceNote').hidden=!state.past;
  $('historyWarning').hidden=$('loadHistory').hidden;
  $('historyMissing').textContent=state.past?.missing_capacity?'객실 정보 확인이 필요합니다.':state.past?.missing_dates.length?'미조회 '+state.past.missing_dates.length+'일 · 예약을 불러오면 표시됩니다.':'';
  chart(days);calendar(days,'occupancy');calendar(daily(),'price');history();
}
function shiftDate(date,mode){const x=new Date(date),day=x.getUTCDate();x.setUTCDate(1);if(mode==='year')x.setUTCFullYear(x.getUTCFullYear()-1);else x.setUTCMonth(x.getUTCMonth()-1);const last=new Date(Date.UTC(x.getUTCFullYear(),x.getUTCMonth()+1,0)).getUTCDate();x.setUTCDate(Math.min(day,last));return iso(x);}
function chart(days){
  const peakOpen=$('chart').querySelector('details.chart-peak')?.open,mode=$('compare').value;
  const series=occupancySeries(state.rooms,state.days,days.map(d=>d.date),choices()).map(s=>{
    const index=s.key==='total'?-1:state.rooms.findIndex(r=>String(r.id)===s.key);
    const color=index<0?'#183f6b':palette[index%palette.length],dash=index>=palette.length?'8 3':'';
    const ids=s.key==='total'?state.rooms.map(r=>r.id):[Number(s.key)],at=shiftDate(today(),mode);
    const comparison=days.map(d=>{if(mode==='none')return null;const rows=(state.comparisons||[]).filter(r=>ids.includes(r.room_id)&&r.day===shiftDate(d.date,mode)&&r.observed_on===at);return ids.length&&rows.length===ids.length?occupancy(rows):null;});
    return {...s,color,dash,comparison};
  });
  $('chartSeries').innerHTML=series.map(s=>`<button type="button" data-remove-series="${esc(s.key)}" aria-label="${esc(s.label)} 그래프 제외"><i style="background:${s.color}"></i><span>${esc(s.label)}</span><span aria-hidden="true">×</span></button>`).join('')||'<span class="note">위 필터에서 비교할 객실을 선택하세요.</span>';
  $('chartSeries').querySelectorAll('[data-remove-series]').forEach(b=>b.onclick=()=>{occupancyPicker.setValues(choices().filter(k=>k!==b.dataset.removeSeries));$('occupancyRooms').querySelector('button').focus();});
  const W=Math.max(200,$('chart').clientWidth),H=174,left=32,right=16,top=14,bottom=140,plotWidth=W-left-right;
  const x=i=>days.length===1?left+plotWidth/2:left+i*plotWidth/(days.length-1),y=v=>bottom-v*(bottom-top)/100;
  const path=values=>{let start=true;return values.map((v,i)=>{if(v==null){start=true;return '';}const p=(start?'M':'L')+x(i).toFixed(2)+' '+y(v).toFixed(2);start=false;return p;}).join(' ');};
  const tickCount=Math.min(days.length,Math.max(2,Math.min(9,Math.floor(plotWidth/(days.length<=7?32:48))+1)));
  const ticks=Array.from({length:tickCount},(_,i)=>Math.round(i*(days.length-1)/Math.max(1,tickCount-1)));
  const known=days.filter(d=>d.occupancy!=null),peak=known.length?Math.max(...known.map(d=>d.occupancy)):null,peaks=known.filter(d=>d.occupancy===peak);
  const crossesYear=days[0].date.slice(0,4)!==days.at(-1).date.slice(0,4),label=d=>(crossesYear?d.slice(0,4)+'. ':'')+dayLabel(d);
  const peakSummary=peak==null?'확인된 예약률이 아직 없습니다.':`${choices().includes('total')?'전체':'선택 객실 합산'} 최고 <strong>${peak.toFixed(1)}%</strong> · ${label(peaks[0].date)}${peaks.length>1?' 외 '+(peaks.length-1)+'일':''}`;
  let active=days.findIndex(d=>d.date===chartDate);if(active<0)active=peak==null?0:days.findIndex(d=>d.date===peaks[0].date);
  $('chart').innerHTML=`<svg viewBox="0 0 ${W} ${H}" role="slider" tabindex="0" aria-label="날짜별 객실 예약률 · 좌우 화살표로 날짜 이동" aria-valuemin="1" aria-valuemax="${days.length}">
    ${[0,50,100].map(v=>`<line x1="${left}" x2="${W-right}" y1="${y(v)}" y2="${y(v)}" stroke="#e7eef6"/><text x="0" y="${y(v)+4}" font-size="10" fill="#8291a2">${v}%</text>`).join('')}
    ${series.map(s=>`<g data-series="${esc(s.key)}"><path class="chart-current" d="${path(s.days.map(d=>d.occupancy))}" fill="none" stroke="${s.color}" stroke-width="${s.key==='total'?3:2}" stroke-dasharray="${s.dash}"/>
      ${mode==='none'?'':`<path class="chart-comparison" d="${path(s.comparison)}" fill="none" stroke="${s.color}" stroke-opacity=".55" stroke-width="1.5" stroke-dasharray="4 4"/>`}
      ${s.days.map((d,i)=>d.occupancy==null?'':`<circle cx="${x(i)}" cy="${y(d.occupancy)}" r="${days.length<40?2.5:1.2}" fill="${s.color}"><title>${esc(s.label)} · ${d.date} · ${d.occupancy.toFixed(1)}%</title></circle>`).join('')}</g>`).join('')}
    ${series.length?'':`<text x="${left+plotWidth/2}" y="80" text-anchor="middle" font-size="11" fill="#71859a">비교할 객실을 선택하세요</text>`}
    <g class="chart-axis" fill="#71859a" font-size="10" text-anchor="middle">${ticks.map(i=>`<text x="${x(i)}" y="161" data-date="${days[i].date}">${shortDate(days[i].date)}</text>`).join('')}</g>
    <g id="chartSelection" pointer-events="none"><line y1="${top}" y2="${bottom}" stroke="#71859a" stroke-opacity=".5" stroke-dasharray="3 3"/>${series.map(s=>`<circle data-marker="${esc(s.key)}" r="4" fill="${s.color}" stroke="white" stroke-width="1.5"/>`).join('')}</g>
    </svg><div id="chartReadout" class="chart-readout chart-multi-readout" role="status" aria-live="polite"></div>
    ${series.length?(peaks.length>1?`<details class="chart-peak" ${peakOpen?'open':''}><summary>${peakSummary}</summary><div class="chart-peak-dates">${peaks.map(d=>`<button data-chart-day="${d.date}">${label(d.date)}</button>`).join('')}</div></details>`:`<p class="chart-peak">${peakSummary}</p>`):''}
    <div class="chart-key"><span>${days[0].date} ~ ${days.at(-1).date}</span>${mode==='none'?'':`<span>실선: 현재 자료 · 점선: ${mode==='year'?'전년':'전월'} 시점</span>`}</div>`;
  const svg=$('chart').querySelector('svg'),marker=$('chartSelection'),format=v=>v==null?'미확인':v.toFixed(1)+'%';
  function selectDay(index){
    active=Math.max(0,Math.min(days.length-1,index));const d=days[active];chartDate=d.date;marker.setAttribute('transform',`translate(${x(active)} 0)`);
    series.forEach(s=>{const dot=marker.querySelector(`[data-marker="${s.key}"]`),value=s.days[active].occupancy;dot.setAttribute('cy',y(value??0));dot.setAttribute('opacity',value==null?'0':'1');});
    $('chartReadout').innerHTML=`<div class="chart-readout-date">${label(d.date)}<small>${mode==='none'?'날짜를 누르면 객실별 예약률을 비교합니다.':(mode==='year'?'전년 ':'전월 ')+shortDate(shiftDate(d.date,mode))+'와 비교'}</small></div><div class="chart-readout-values">${series.map(s=>{const entry=s.days[active],v=entry.occupancy;return `<div data-readout="${esc(s.key)}"><span><i style="background:${s.color}"></i>${esc(s.label)}</span><strong style="color:${s.color}">${format(v)}</strong><small>${v==null?'예약 자료 없음':'예약 '+entry.rows.reduce((n,r)=>n+r.booked,0)+' / '+entry.rows.reduce((n,r)=>n+(r.capacity??r.booked+Math.max(0,r.available)),0)+'실'}${mode==='none'?'':' · '+(mode==='year'?'전년 ':'전월 ')+format(s.comparison[active])}</small></div>`;}).join('')}</div>`;
    svg.setAttribute('aria-valuenow',String(active+1));svg.setAttribute('aria-valuetext',d.date+' '+series.map(s=>s.label+' '+format(s.days[active].occupancy)).join(', '));
  }
  selectDay(active);
  svg.onclick=e=>{const rect=svg.getBoundingClientRect(),px=(e.clientX-rect.left)*W/rect.width;selectDay(Math.round((px-left)/plotWidth*(days.length-1)));};
  svg.onkeydown=e=>{const next={ArrowLeft:active-1,ArrowRight:active+1,Home:0,End:days.length-1}[e.key];if(next!==undefined){e.preventDefault();selectDay(next);}};
  $('chart').querySelectorAll('[data-chart-day]').forEach(b=>b.onclick=()=>selectDay(days.findIndex(d=>d.date===b.dataset.chartDay)));
  const hasComparison=series.some(s=>s.comparison.some(v=>v!=null));
  $('comparisonNote').hidden=mode==='none';
  $('comparisonNote').textContent=mode==='none'?'':hasComparison?`${mode==='year'?'전년':'전월'} ${shiftDate(today(),mode)}에 저장한 예약 현황을 점선으로 표시합니다. 최종 실적과 다를 수 있습니다.`:'비교 자료가 아직 없습니다. 점선은 '+shiftDate(today(),mode)+'에 저장한 예약 현황이 있어야 표시됩니다. 객실별 비교는 실선으로 확인하세요.';
  $('chartNote').textContent=(state.past?'과거 예약률은 취소·문의·차단 예약과 체크아웃일을 제외합니다.':'예약률은 예약 객실과 판매 가능한 객실을 기준으로 계산합니다.')+' 전체 합계는 모든 객실의 예약 수와 객실 수로 계산합니다. 빈 구간은 미확인 자료입니다. Beds24 객실 유형에 여러 호실이 있으면 해당 유형을 합산합니다.';
}
const multiplierText=n=>Number.isFinite(Number(n))?new Intl.NumberFormat('ko-KR',{maximumFractionDigits:2,useGrouping:false}).format(Number(n)):'—';
function priceValues(days){return days.flatMap(d=>d.date<today()?[]:d.rows.map(r=>r.prices?.price1==null?null:r.prices.price1*(r.multiplier??100)/100).filter(x=>x!=null));}
function calendar(days,metric){
 const isOccupancy=metric==='occupancy',host=$(isOccupancy?'occupancyCalendar':'rateCalendar'),months=[...new Set(days.map(x=>x.date.slice(0,7)))];
 if(months.length>1&&loadedRange?.mode!=='week'){
  host.innerHTML='<div class="month-cards">'+months.map(m=>{const set=days.filter(d=>d.date.startsWith(m)),known=set.filter(d=>d.occupancy!=null),o=occupancy(known.flatMap(x=>x.rows)),values=priceValues(set);return `<button class="month-card" data-month="${m}">${m.slice(0,4)}년 ${Number(m.slice(5))}월<strong>${isOccupancy?(o==null?'—':o.toFixed(1)+'%'):(values.length?short(Math.min(...values))+'~':'—')}</strong><small>${isOccupancy?known.length+'/'+set.length+'일 확인':values.length?'적용요금 · '+esc(state.currency||''):'요금 자료 없음'} · 상세 ›</small></button>`;}).join('')+'</div>';return;
 }
 host.innerHTML='<div class="month-grid '+(isOccupancy?'occupancy-grid':'price-grid')+'">'+(loadedRange?.mode==='week'?['월','화','수','목','금','토','일']:['일','월','화','수','목','금','토']).map(d=>'<span class="weekday-title">'+d+'</span>').join('')+'<span></span>'.repeat(loadedRange?.mode==='week'?0:new Date(days[0].date).getUTCDay())+days.map(d=>{
  const past=d.date<today(),season=config.seasons.find(s=>s.from<=d.date&&s.to>=d.date),values=priceValues([d]),known=d.occupancy!=null,missing=isOccupancy?!known:!values.length;
  const multipliers=[...new Set(d.rows.map(r=>multiplierText(r.multiplier??100)))],tone=known?'tone-'+Math.min(4,Math.floor(d.occupancy/25)):'';
  return `<button class="day-cell ${isOccupancy?tone:season?'protected':''} ${missing?'missing':''}" data-day="${d.date}" aria-label="${d.date} ${isOccupancy?'예약률':'요금'} 상세"><b>${loadedRange?.mode==='week'?shortDate(d.date):Number(d.date.slice(-2))}</b><strong>${isOccupancy?(known?Math.round(d.occupancy)+'%':'—'):(values.length?short(Math.min(...values))+(Math.max(...values)!==Math.min(...values)?'~':''):'—')}</strong><small>${isOccupancy?(known?d.rows.reduce((n,r)=>n+r.booked,0)+'/'+d.rows.reduce((n,r)=>n+(r.capacity??r.booked+Math.max(0,r.available??0)),0)+'실':'미확인'):(past?'과거':values.length?(multipliers.length===1?multipliers[0]+'%':'배율 혼합'):d.rows.length===selected().length&&d.rows.length?'미설정':'미조회')}</small></button>`;
 }).join('')+'</div>';
}
function history(){const labels={preview:'미적용',sending:'반영 중',applied:'반영 확인',failed:'실패',uncertain:'확인 필요',conflict:'외부 변경'},kinds={surge:'예약 쏠림 조정',daily:'매일 AI 조정',ai:'AI 요금 제안',base:'기본 요금',rules:'배율 조정',restore:'이전 요금 복원',sync_error:'자료 갱신 실패'};$('rateHistory').innerHTML=state.history.length?state.history.map(h=>`<details class="history-entry"><summary><span>${kinds[h.kind]||'요금 변경'} · ${h.detail.count||0}개<small>${new Date(h.created_at).toLocaleString('ko-KR')}</small></span><span>${h.kind==='sync_error'?'갱신 실패':labels[h.status]||h.status} ⌄</span></summary><p>${esc(h.detail.from||'')} ${h.detail.to?'~ '+esc(h.detail.to):''}</p>${h.error||h.detail.message?'<p>'+esc(h.error||h.detail.message)+'</p>':''}${sample(h.detail.sample||[])}${h.status==='applied'?`<button data-restore="${h.id}">변경 전 값으로 복원</button>`:''}${['uncertain','sending'].includes(h.status)?`<button data-verify="${h.id}">Beds24 반영 확인</button>`:''}</details>`).join(''):'<div class="empty-rate">아직 요금 변경 이력이 없습니다.</div>';}
function sample(rows){return rows.map(x=>`<div class="change-row">${esc(name(x.room_id))} · ${esc(x.date)}<strong>${x.field==='multiplier'?(x.before==null?'자동':Math.round(x.before*100)+'%'):cash(x.before)} → ${x.field==='multiplier'?(x.after==null?'자동':Math.round(x.after*100)+'%'):cash(x.after)}</strong>${esc(x.reason)}</div>`).join('');}
function renderConfig(){for(const k of ['mode','scope','horizon','min','max','threshold'])$(k).value=config[k];$('modeBadge').textContent={off:'일시정지',recommend:'추천',auto:'자동'}[config.mode];$('managedRooms').innerHTML=(state?.rooms||[]).map(r=>`<label><input type="checkbox" value="${r.id}" ${config.roomIds.includes(r.id)?'checked':''}>${esc(r.name)}</label>`).join('');renderEditors();}
function renderEditors(){const field=(key,label,value,type='number')=>`<label>${label}<input data-key="${key}" type="${type}" value="${esc(value)}"></label>`;
$('seasonCount').textContent=config.seasons.length+'개';$('seasons').innerHTML=config.seasons.map((s,i)=>`<details class="rule-editor" data-season-index="${i}"><summary>${esc(s.name)} · ${s.multiplier}% · ${{floor:'최저 보호',fixed:'고정',flex:'조정 허용'}[s.policy]}</summary>${field('name','기간 이름',s.name,'text')}<div class="date-grid">${field('from','시작일',s.from,'date')}${field('to','종료일',s.to,'date')}</div><div class="date-grid">${field('multiplier','배율 %',s.multiplier)}<label>적용 방식<select data-key="policy">${[['floor','최저 배율 보호'],['fixed','배율 고정'],['flex','자동 조정 허용']].map(([v,l])=>`<option value="${v}" ${s.policy===v?'selected':''}>${l}</option>`).join('')}</select></label></div><button class="remove" data-remove-season="${i}">기간 삭제</button></details>`).join('')||'<p class="note">특별 기간을 추가해 시즌 배율을 지정하세요.</p>';
$('rules').innerHTML=config.rules.map((r,i)=>`<details class="rule-editor" data-rule-index="${i}"><summary>${esc(r.name)} · ${r.adjust>0?'+':''}${r.adjust}%</summary>${field('name','규칙 이름',r.name,'text')}<div class="date-grid">${field('daysFrom','숙박일까지 최소 일수',r.daysFrom)}${field('daysTo','숙박일까지 최대 일수',r.daysTo)}${field('occFrom','예약률 이상 %',r.occFrom)}${field('occTo','예약률 미만 %',r.occTo)}</div>${field('adjust','배율 조정 % · 할인은 음수',r.adjust)}<div class="date-grid">${field('from','적용 시작 · 비우면 전체',r.from||'','date')}${field('to','적용 종료 · 비우면 전체',r.to||'','date')}</div><button class="remove" data-remove-rule="${i}">규칙 삭제</button></details>`).join('')||'<p class="note">예: 0~30일 이내 · 예약률 30% 미만 → 10% 할인</p>';}
function readConfig(){const c=structuredClone(config);for(const k of ['mode','scope'])c[k]=$(k).value;for(const k of ['horizon','min','max','threshold'])c[k]=Number($(k).value);c.roomIds=[...$('managedRooms').querySelectorAll('input:checked')].map(e=>Number(e.value));return validateConfig(c);}
function openBase(from,to){$('baseFrom').value=from<today()?today():from;$('baseTo').value=to;$('baseRooms').innerHTML=(state?.rooms||[]).map(r=>`<div class="base-room"><label><input type="checkbox" data-base-id="${r.id}" ${!$('room').value||Number($('room').value)===r.id?'checked':''}>${esc(r.name)}</label><input type="number" data-price-id="${r.id}" min="0.01" max="100000000" step="0.01" placeholder="기본 요금" aria-label="${esc(r.name)} 기본 요금"></div>`).join('');$('baseCurrency').textContent='통화: '+(state?.currency||'미확인 · 새로고침 필요');$('baseFrom').min=today();limitBaseRange($('baseFrom'),$('baseTo'));$('baseDialog').showModal();baseRates.load({reset:true});}
async function preview(d){message('현재 요금을 읽고 변경 내용을 계산합니다…');const v=await api('preview',d);if(v.empty){message(v.message);return;}showPreview(v);}
function showPreview(v){job=v;$('previewContent').innerHTML=`<p>${esc(v.from)} ~ ${esc(v.to)}</p><b>${v.count}개 객실·날짜 변경</b>${sample(v.sample||[])}${v.count>12?'<p class="note">처음 12개를 표시합니다. 같은 조건으로 전체에 적용합니다.</p>':''}`;$('baseDialog').close();$('previewDialog').showModal();message('변경 내용을 확인해주세요.');}
function openDay(date,metric='price'){
 daySelection=date;const isOccupancy=metric==='occupancy',past=date<today();$('editDay').hidden=isOccupancy||past;$('dayTitle').textContent=date+' · '+(isOccupancy?'예약 현황':'요금');
 const rows=(isOccupancy?state.days.filter(r=>occupancyIds().includes(r.room_id)):viewRows()).filter(r=>r.date===date),o=occupancy(rows);
 $('dayContent').innerHTML=rows.length?rows.map(r=>{
  if(isOccupancy)return `<div class="day-detail"><b>${esc(name(r.room_id))}</b><br>예약 ${r.booked??'미확인'} · ${past?'현재 등록 객실':'예약 + 판매 가능'} ${r.capacity??(r.booked==null||r.available==null?'미확인':r.booked+Math.max(0,r.available))}<br><b>예약률 ${occupancy([r])==null?'미확인':occupancy([r]).toFixed(1)+'%'}</b></div>`;
  if(past)return '<p class="note">과거 요금은 표시하지 않습니다. 예약률 탭에서 과거 예약 현황을 확인하세요.</p>';
  const rec=recommend(config,date,config.scope==='room'?occupancy([r]):o);return `<div class="day-detail"><b>${esc(name(r.room_id))}</b><br>기본가 ${cash(r.prices.price1)} × 배율 ${multiplierText(r.multiplier??100)}%<br><b>적용요금 ${cash(r.prices.price1==null?null:r.prices.price1*(r.multiplier??100)/100)} ${esc(state.currency||'')}</b><br>Daily Price 1 기준 · 추천 ${rec.multiplier==null?'—':multiplierText(rec.multiplier)}% · ${esc(rec.reason)}${r.multiplier!=null&&r.multiplier!==100&&r.multiplier!==r.managed_multiplier&&!config.seasons.some(s=>s.from<=date&&s.to>=date)?'<br>기존 수동 배율 보호 · 자동 적용 제외':''}</div>`;
 }).join(''):'<p class="note">'+(isOccupancy?'예약':'요금')+' 자료를 먼저 불러오세요.</p>';$('dayDialog').showModal();
}
function selectTab(tab){$('occupancyRooms').hidden=tab!=='occupancy';$('room').hidden=tab==='occupancy';document.querySelectorAll('[data-tab]').forEach(t=>{const active=t.dataset.tab===tab;t.setAttribute('aria-selected',String(active));t.tabIndex=active?0:-1;$(t.dataset.tab+'Panel').hidden=!active;});if(tab==='rules')advisorUI?.enter();if(tab==='occupancy'&&state)chart(daily(occupancyIds()));}
document.querySelectorAll('[data-tab]').forEach(b=>{b.onclick=()=>selectTab(b.dataset.tab);b.onkeydown=e=>{const tabs=[...document.querySelectorAll('[data-tab]')],i=tabs.indexOf(b),next={ArrowRight:(i+1)%tabs.length,ArrowLeft:(i+tabs.length-1)%tabs.length,Home:0,End:tabs.length-1}[e.key];if(next!==undefined){e.preventDefault();tabs[next].focus();selectTab(tabs[next].dataset.tab);}};});
document.querySelectorAll('[data-range]').forEach(b=>b.onclick=()=>{
  if(b.dataset.range===rangeMode)return;
  if(b.dataset.range==='custom'){chooseRange('custom');return;}
  task(()=>changePeriod(b.dataset.range));
});
$('previousRange').onclick=()=>task(()=>movePeriod(-1));$('nextRange').onclick=()=>task(()=>movePeriod(1));
$('query').onclick=()=>task(()=>load());$('refresh').onclick=()=>task(()=>refreshRange());$('loadHistory').onclick=()=>task(()=>refreshRange(true));$('room').onchange=()=>{render();advisorUI?.render()};$('compare').onchange=()=>chart(daily(occupancyIds()));for(const [host,metric] of [['rateCalendar','price'],['occupancyCalendar','occupancy']])$(host).onclick=e=>{const m=e.target.closest('[data-month]'),d=e.target.closest('[data-day]');if(m)task(()=>changePeriod('month',m.dataset.month+'-01'));if(d)openDay(d.dataset.day,metric);};
$('openBase').onclick=()=>openBase(...Object.values(range()));$('editDay').onclick=()=>{$('dayDialog').close();openBase(daySelection,daySelection);};$('baseNextYear').onclick=()=>{$('baseFrom').value=nextYear+'-01-01';$('baseTo').value=nextYear+'-12-31';limitBaseRange($('baseFrom'),$('baseTo'));baseRates.load();};$('priceSlot').innerHTML=Array.from({length:16},(_,i)=>`<option value="${i+1}">Daily Price ${i+1}</option>`).join('');$('weekdays').innerHTML=['일','월','화','수','목','금','토'].map((d,i)=>`<label><input type="checkbox" value="${i}" checked>${d}</label>`).join('');document.querySelectorAll('[data-days]').forEach(b=>b.onclick=()=>document.querySelectorAll('#weekdays input').forEach(x=>x.checked=b.dataset.days==='all'||(b.dataset.days==='weekday'?[0,1,2,3,4]:[5,6]).includes(Number(x.value))));
$('baseFrom').onchange=()=>{limitBaseRange($('baseFrom'),$('baseTo'));baseRates.load();};$('baseTo').oninput=$('baseTo').onchange=()=>limitBaseRange($('baseFrom'),$('baseTo'));$('baseFrom').addEventListener('input',()=>limitBaseRange($('baseFrom'),$('baseTo')));$('priceSlot').onchange=()=>baseRates.load();
$('baseForm').onsubmit=e=>{e.preventDefault();task(async()=>{const from=$('baseFrom').value,to=$('baseTo').value;dates(from,to);const ids=[...document.querySelectorAll('[data-base-id]:checked')].map(x=>Number(x.dataset.baseId)),prices=Object.fromEntries(ids.map(id=>[id,Number(document.querySelector(`[data-price-id="${id}"]`).value)]));await preview({kind:'base',from,to,roomIds:ids,prices,priceSlot:Number($('priceSlot').value),weekdays:[...document.querySelectorAll('#weekdays input:checked')].map(x=>Number(x.value))});});};
$('previewRules').onclick=()=>task(async()=>{if(dirty)throw Error('AI 요금 조정 설정을 먼저 저장해주세요.');const d=range();if(d.from<today())d.from=today();const ids=config.roomIds.filter(id=>selected().includes(id));if(!ids.length)throw Error('AI 요금 조정에서 대상 객실을 선택하고 저장해주세요.');await preview({...d,roomIds:ids});});$('applyRates').onclick=()=>task(async()=>{if(!job)return;const v=await api('apply',{id:job.id});job=null;$('previewDialog').close();await load();message(v.message);});
$('saveAdvisorSeasons').onclick=()=>task(async()=>{const next=validateConfig({...state.config,seasons:config.seasons});await api('save',{config:next,revision:state.revision});dirty=false;await load(true);message('특별 기간 설정을 저장했습니다.');});
$('saveRules').onclick=()=>task(async()=>{const next=readConfig();if(next.mode==='auto'&&config.mode!=='auto'&&!confirm('선택한 객실의 배율을 6시간마다 Beds24에 자동 반영합니다. 같은 날짜를 조정하는 다른 자동 요금 기능을 끄고 시작하세요. 자동 적용을 시작할까요?'))return;await api('save',{config:next,revision:state.revision});dirty=false;await load(true);message('배율 설정을 저장했습니다.');});
$('rulesPanel').addEventListener('input',e=>{if(e.target.closest('.advisor-settings,#advisorResults,#demandPanel'))return;dirty=true;const s=e.target.closest('[data-season-index]'),r=e.target.closest('[data-rule-index]');if(!e.target.dataset.key)return;const target=s?config.seasons[Number(s.dataset.seasonIndex)]:r?config.rules[Number(r.dataset.ruleIndex)]:null;if(target)target[e.target.dataset.key]=e.target.type==='number'?Number(e.target.value):e.target.value;});
$('addSeason').onclick=()=>{
 const start=$('from').value,end=$('to').value;
 if(!start||!end||end<start){message('기간을 먼저 선택해주세요.',true);return;}
 if((Date.parse(end)-Date.parse(start))/dayMs>365){message('특별 기간은 최대 366일입니다.',true);return;}
 const days=dates(start,end),free=d=>!config.seasons.some(s=>s.from<=d&&d<=s.to);
 const from=days.find(free);
 const existing=config.seasons.findIndex(s=>s.from<=end&&start<=s.to&&(!from||s.name==='특별 기간'&&dirty));
 if(existing>=0){
  const el=$('seasons').children[existing];el.open=true;el.scrollIntoView({block:'nearest'});
  message('겹치는 특별 기간을 열었습니다. 날짜를 변경하거나 기존 기간을 수정하세요.');return;
 }
 const boundary=days.find(d=>d>from&&!free(d));
 const to=boundary?iso(Date.parse(boundary)-dayMs):end;
 dirty=true;config.seasons.push({name:'특별 기간',from,to,multiplier:200,policy:'floor'});renderEditors();$('seasons').lastElementChild.open=true;
};
$('addRule').onclick=()=>{dirty=true;config.rules.push({name:'예약률 할인',daysFrom:0,daysTo:30,occFrom:0,occTo:30,adjust:-10});renderEditors();$('rules').lastElementChild.open=true;};$('rulesPanel').onclick=e=>{const s=e.target.closest('[data-remove-season]'),r=e.target.closest('[data-remove-rule]');if(s||r){dirty=true;if(s)config.seasons.splice(Number(s.dataset.removeSeason),1);else config.rules.splice(Number(r.dataset.removeRule),1);renderEditors();}};
$('rateHistory').onclick=e=>{const r=e.target.closest('[data-restore]'),v=e.target.closest('[data-verify]');if(r)task(async()=>showPreview(await api('restore',{id:r.dataset.restore})));if(v)task(async()=>{const res=await api('verify',{id:v.dataset.verify});await load();message(res.message);});};document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>$(b.dataset.close).close());document.querySelectorAll('dialog').forEach(d=>d.addEventListener('cancel',e=>{if(busy)e.preventDefault();}));window.addEventListener('beforeunload',e=>{if(dirty||busy){e.preventDefault();e.returnValue='';}});advisorUI=createAdvisorUI({api,task,scope:()=>({...loadedRange,room:$('room').value}),getState:()=>state,getProperty:()=>property,reload:()=>load(),hasUnsavedRules:()=>dirty});chooseRange('month');await task(()=>load(true));
})().catch(e=>{document.getElementById('rateStatus').textContent=e.message;});

