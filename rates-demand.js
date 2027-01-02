const $=id=>document.getElementById(id);
const date=d=>Number(d.slice(5,7))+'/'+Number(d.slice(8));
const money=v=>v==null?'—':Math.round(v).toLocaleString('ko-KR');
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const name=(rooms,id)=>esc(rooms.find(x=>x.id===id)?.name||id);
const pct=n=>n==null?'—':Math.round(n)+'%';
const big=x=>x.status==='change'&&Math.abs(x.target-x.current)*100>15*x.current;
const profiles={aggressive:['적극',30,25,20,15,10],normal:['일반',20,18,15,10,7],minimal:['최소',10,9,7,5,3],none:['할인 안 함',0]};
export function monthReport(months=[]){
 if(!months.length)return '';
 const blocks=months.map(m=>'<div>'+Number(m.month.slice(5))+'월<b>'+(m.valid?pct(m.occ):'—')+'</b>'+(m.target==null?'예약률':'목표 '+m.target+'%')+'</div>').join('');
 const warnings=months.filter(m=>!m.valid||m.stalled).map(m=>Number(m.month.slice(5))+'월 '+(m.valid?'할인 효과 부족 · 판매 조건 확인':'객실 자료 확인 필요'));
 const details=months.map(m=>m.valid?'<p class="note">'+Number(m.month.slice(5))+'월 · 최근 7일 하루 '+m.pace+'실박'+(m.target!=null?' / 필요 '+m.required+'실박':'')+
  (m.revpar!=null?'<br>판매 가능 객실당 예약 매출 약 '+money(m.revpar)+' (숙박일 균등 배분)':'')+'</p>':'').join('');
 return '<div class="pilot-progress">'+blocks+'</div>'+warnings.map(x=>'<p class="note">'+x+'</p>').join('')+
  '<details><summary>예약 속도 · 객실당 예약 매출</summary>'+details+'</details>';
}
export function createMonitor({api,task,getState,getProperty,dirty,today,update,invalidate}){
 let state=null,seq=0,context='',changed=false,saveTimer,roomKey='';
 const toggle=$('watchToggle'),settings=$('watchSettings');
 const selected=k=>settings.querySelector('[data-'+k+'][aria-pressed=true]').dataset[k];
 function choose(k,value){
  for(const b of settings.querySelectorAll('[data-'+k+']'))b.setAttribute('aria-pressed',String(b.dataset[k]===value));
 }
 function explain(){
  const target=selected('policy')==='target',p=profiles[selected('profile')];
  $('pilotTargets').hidden=!target;
  $('strengthLabel').textContent=target?'최대 할인 강도':'할인 강도';
  $('pilotLimit').textContent=p[1]?'최대 할인 · 7일 이내 '+p[1]+'% / 이번 달 '+p[2]+'% / 1개월 후 '+p[3]+'% / 2개월 후 '+p[4]+'% / 3개월 후 '+p[5]+'%':'기본가 아래로 할인하지 않습니다. 급증 인상과 복귀는 유지합니다.';
  const count=$('advisorRooms').querySelectorAll('input:checked').length;
  $('watchCount').textContent=count+' / '+getState().rooms.length;
  $('pilotSummary').textContent=changed?'변경한 설정을 저장해주세요.':(target?'목표 예약률':'AI 자동')+' · '+(p[1]?p[0]+' 할인':p[0])+' · '+count+'개 객실 유형';
 }
 function mark(){
  changed=true;invalidate();explain();clearTimeout(saveTimer);$('saveWatch').textContent='설정 저장';
 }
 for(const k of ['policy','profile'])for(const b of settings.querySelectorAll('[data-'+k+']'))b.onclick=()=>{choose(k,b.dataset[k]);mark();};
 function read(){
  if(!state||context!==getProperty()||toggle.getAttribute('aria-disabled')==='true')throw Error('자동설정 상태를 먼저 확인해주세요.');
  function invalid(msg,field){
   settings.open=true;
   if(field?.closest('#priceConditions'))$('priceConditions').open=true;
   field?.scrollIntoView({block:'center'});throw Error(msg);
  }
  const integer=(field,a,b,msg)=>{
   const n=field.valueAsNumber;
   if(!Number.isInteger(n)||n<a||n>b)invalid(msg,field);return n;
  };
  const policy=selected('policy'),profile=selected('profile');
  const targets=[...settings.querySelectorAll('[data-month-target]')].map((el,i)=>policy==='target'?integer(el,0,100,'월별 목표 예약률을 0~100%로 입력해주세요.'):state.options.pilot?.targets?.[i]??[90,80,65,50][i]);
  const roomIds=[...$('advisorRooms').querySelectorAll('[data-advisor-room]:checked')].map(el=>Number(el.value));
  if(!roomIds.length)invalid('대상 객실을 선택해주세요.',$('advisorRooms'));
  const floors={};
  for(const id of roomIds){
   const el=$('advisorRooms').querySelector('[data-advisor-floor="'+id+'"]');
   if(el.validity.badInput||el.value&&(!Number.isFinite(el.valueAsNumber)||el.valueAsNumber<0||el.valueAsNumber>100000000))invalid('최저 요금을 확인해주세요.',el);
   if(el.valueAsNumber>0)floors[id]=el.valueAsNumber;
  }
  return {policy,profile,targets,roomIds,floors,min:integer($('advisor-min'),10,100,'최저 배율은 10~100 사이 정수입니다.'),max:integer($('watchCap'),100,1000,'최고 배율은 100~1000 사이 정수입니다.')};
 }
 function setToggle(mode){
  const on=mode==='auto',pending=mode==null;
  toggle.setAttribute('aria-checked',String(on));
  toggle.setAttribute('aria-disabled',String(pending));
  toggle.querySelector('span').textContent=pending?'…':on?'ON':'OFF';
  $('watchSettings').querySelector('.watch-body').inert=pending;
 }
 function hideHelp(){
  for(const help of document.querySelectorAll('.watch-help')){
   help.setAttribute('aria-expanded','false');
   $(help.getAttribute('aria-controls')).hidden=true;
  }
 }
 for(const help of document.querySelectorAll('.watch-help'))help.onclick=()=>{
  const note=$(help.getAttribute('aria-controls')),show=note.hidden;
  hideHelp();note.hidden=!show;help.setAttribute('aria-expanded',String(show));
 };
 $('watchSettings').ontoggle=()=>{if(!$('watchSettings').open)hideHelp();};
 function render(v){
  const o=v.options||{},report=v.report||{},signals=report.signals||[],rooms=getState().rooms;
  const active=o.mode==='auto'||o.daily?.to>=today();
  const s=o.pilot||o.daily||getState().config.advisor||{};
  state=v;changed=false;
  roomKey=rooms.map(r=>r.id).join(',');
  setToggle(active?'auto':'off');
  $('watchUpdates').hidden=!active&&!v.error;
  $('watchCap').value=o.cap||s.max||250;
  $('advisor-min').value=s.min||70;
  $('watchCross').checked=!!o.cross;
  choose('policy',s.policy||'auto');choose('profile',s.profile||'normal');
  const month=Number(today().slice(5,7)),labels=['이번 달','1개월 후','2개월 후','3개월 후'];
  $('pilotTargets').querySelector('.pilot-months').innerHTML=(s.targets||[90,80,65,50]).map((n,i)=>
   '<label>'+labels[i]+'<br>'+((month+i-1)%12+1)+'월 (%)<input data-month-target="'+i+'" type="number" value="'+Number(n)+'" min="0" max="100" inputmode="numeric"></label>').join('');
  const ids=o.roomIds||o.daily?.roomIds||rooms.map(r=>r.id);
  $('advisorRooms').innerHTML=rooms.map(r=>{
   const floor=o.pilot?o.pilot.floors[r.id]:Math.max(o.floors?.[r.id]||0,s.floors?.[r.id]||0);
   return '<div class="advisor-room"><label><input type="checkbox" data-advisor-room value="'+r.id+'" '+(ids.includes(r.id)?'checked':'')+'><span>'+esc(r.name)+'</span></label>'+
    '<label><span>최저금액 · '+esc(getState().currency||'통화 확인 필요')+'</span><input data-advisor-floor="'+r.id+'" type="number" min="0" max="100000000" step="any" placeholder="선택" aria-label="'+esc(r.name)+' 최저금액" value="'+(Number(floor)||'')+'"></label></div>';
  }).join('');
  const c=getState().config;
  $('watchLimits').textContent='기존 규칙의 한도('+(c.min||50)+'~'+(c.max||300)+'%)와 객실별 최저금액 중 더 엄격한 기준을 적용합니다.';
  explain();
  const checked=v.checked?new Date(v.checked).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'첫 분석 대기 중';
  const panel=$('watchReport');
  panel.innerHTML=o.mode==='auto'?`<p class="note">${esc(checked)} · ${report.to?'~ '+esc(report.to):'예약 수신 시 갱신'}</p>`:'';
  if(v.error)panel.innerHTML+='<p class="history-warning">'+esc(v.error)+'</p>';
  if(o.mode==='auto'&&report.applied)panel.innerHTML+=`<b>최근 실행 · ${report.applied}건 반영 확인</b>`;
  if(o.mode==='auto'&&signals.length){
   const bands=new Map();
   for(const s of signals){const k=s.from||s.date;if(!bands.has(k))bands.set(k,[]);bands.get(k).push(s);}
   const bandHTML=Array.from(bands.values()).map(list=>{
    const first=list[0],last=list.at(-1);
    const prices=(report.prices||[]).filter(x=>x.date>=first.date&&x.date<=last.date);
    const occupied=list.map(x=>x.occ).sort((a,b)=>a-b);
    return `<details class="surge-band"><summary>${esc(first.date)}${last!==first?' ~ '+date(last.date):''} · ${list.length}일<span>${list.some(x=>x.strong)?'급등':list.every(x=>x.observe)?'관찰':'쏠림'}</span></summary>
    <p class="note">예약률 최고 ${pct(occupied.at(-1))} · 구간 밖 중앙값 ${pct(first.outer)}</p>
    <div class="surge-bars">${list.map(x=>`<div><b>${pct(x.occ)}</b><i style="height:${Math.max(3,Math.round(x.occ*.7))}px"></i>${date(x.date)}</div>`).join('')}</div>
    ${list.map(x=>`<details><summary>${date(x.date)} · ${esc(x.reason)}${x.peer?' · 타 지점 동시 감지':''}</summary>
    <div class="note">평소 같은 요일 ${pct(x.typical)} · ${x.booked}실<br>순증　10분 / 1시간 / 6시간 / 24시간 / 7일<br>${x.net.join(' / ')}건</div>
    ${prices.filter(y=>y.date===x.date).map(y=>`<p class="note">${name(rooms,y.room_id)} · ${y.base?money(y.base*y.current/100)+' → '+money(y.base*y.target/100):'자료 없음'} · ${esc(y.reason)}</p>`).join('')}</details>`).join('')}</details>`;
   });
   panel.innerHTML+=bandHTML.slice(0,3).join('')+(bandHTML.length>3?'<details><summary>외 '+(bandHTML.length-3)+'개 더 보기</summary>'+bandHTML.slice(3).join('')+'</details>':'');
  }else if(v.checked&&!v.error&&o.mode==='auto')panel.innerHTML+='<b>현재 집중된 날짜가 없습니다.</b>';
  $('dailyState').innerHTML=active&&!o.pilot?'<p class="history-warning">기존 자동 실행 중 · OFF로 중지하거나 설정을 저장해 전환하세요.</p>':
   active&&v.lastDaily?'<p class="note">'+v.lastDaily+' · 일반 조정 '+(v.nightly?.applied||0)+'건 반영</p>'+monthReport(v.nightly?.months)+
    (v.nightly?.summary?'<p class="note">인상 '+v.nightly.summary.up+'일 · 인하 '+v.nightly.summary.down+'일 · 혼합 '+v.nightly.summary.both+'일 · 보호 '+v.nightly.summary.protected+'일 · 유지 '+v.nightly.summary.hold+'일</p>':''):'';
  update();
 }
 async function enter(){
  if(!getState()||changed)return;
  const prop=getProperty(),num=++seq;setToggle(null);
  try{
   const v=await api('watch',{});
   if(getProperty()===prop&&num===seq&&!changed&&getState()){
    if(!v.options)throw Error();
    if(state&&v.version!==state.version)invalidate();
    render(v);
   }
  }catch{if(num===seq){state=null;setToggle(null);$('watchUpdates').hidden=false;$('watchReport').textContent='자동설정 상태를 새로고침해주세요.';}}
 }
 function reset(){
  if(context===getProperty()){
   if(state&&roomKey!==getState().rooms.map(r=>r.id).join(','))render(state);
   return;
  }
  context=getProperty();seq++;changed=false;state=null;
  clearTimeout(saveTimer);$('saveWatch').textContent='설정 저장';
  settings.open=false;$('priceConditions').open=false;$('watchCap').value=250;$('watchCross').checked=false;
  setToggle(null);$('watchUpdates').hidden=true;
  for(const id of ['dailyState','advisorRooms','watchReport','watchLimits','watchCount','pilotSummary'])$(id).replaceChildren();
  if(!$('rulesPanel').hidden)enter();
 }
 function save(enabled,settingsOnly=false){
  return task(async()=>{
   if(!state||!getState()||context!==getProperty())throw Error('자동설정 상태를 먼저 새로고침해주세요.');
   const stop=!enabled&&!settingsOnly;
   if(!stop&&dirty())throw Error('자동조정 제외 기간 또는 기존 규칙을 먼저 저장하세요.');
   const input=stop?undefined:read();
   if(enabled){
    const c=getState().config;
    const p=profiles[input.profile];
    const scope=input.policy==='target'?'월별 목표 '+input.targets.join(' / ')+'%':'AI 자동';
    const info=scope+' · '+p[0]+' · 최대 할인 '+Math.min(p[1],100-input.min,100-(c.min||10))+'% · 최고 배율 '+Math.min(input.max,c.max||1000)+'%';
    if(!confirm($('rateProperty').textContent.trim()+' · '+input.roomIds.length+'개 유형\n'+info+'\n급증 시 인상·복귀하고 매일 오전 9시(한국)에 요금을 조정합니다. 조회 기간과 무관하게 끌 때까지 Beds24 판매가에 자동 반영할까요?'))return;
   }
   seq++;
   const req={kind:'pilot',enabled,settings:input,cross:$('watchCross').checked,version:state.version,revision:getState().revision,confirm:enabled};
   try{
    const v=await api('watch_save',req);
    invalidate();render(v);
   }catch(e){
    if(e.name==='TimeoutError'||/다시 조회|새로고침/.test(e.message)){changed=false;await enter();}
    throw e;
   }
   $('rateStatus').classList.remove('error');$('rateStatus').textContent='';
   if(settingsOnly){
    clearTimeout(saveTimer);$('saveWatch').textContent='저장 완료';
    saveTimer=setTimeout(()=>{$('saveWatch').textContent='설정 저장';},1600);
   }else settings.open=false;
  });
 }
 settings.oninput=mark;
 $('watchReload').onclick=()=>{if(!changed||confirm('저장하지 않은 변경을 버리고 다시 조회할까요?')){changed=false;enter();}};
 const active=()=>state?.options.mode==='auto'||state?.options.daily?.to>=today();
 toggle.onclick=()=>{if(toggle.getAttribute('aria-disabled')!=='true'&&state)save(!active());};
 $('saveWatch').onclick=()=>save(!!active(),true);
 setToggle(null);
 return {reset,enter,read,unsaved:()=>changed};
}
export function review(v,rooms,selected,update){
 const host=$('reviewView'),rows=v.proposals,dates=[...new Set(rows.map(x=>x.date))].sort();
 const types=rooms.filter(r=>rows.some(x=>x.room_id===r.id));
 const map=new Map(rows.map(x=>[x.key,x])),byDate=d=>types.map(r=>map.get(r.id+':'+d)).filter(Boolean);
 const changes=rows.filter(x=>x.status==='change'),extra=changes.filter(big);
 const color=x=>!x?'':x.status==='protected'?'lock':x.status!=='change'?'same':x.target>x.current?'raise':'lower';
 let mode='summary',cursor=0,focus=changes[0]?.date||dates[0],delta=false;
 const btn=(k,l,on=false)=>`<button data-review="${k}" aria-pressed="${on}">${l}</button>`;
 const detail=xs=>xs.map(x=>`<label class="review-entry">${x.status==='change'?`<input type="checkbox" data-pick="${x.key}" ${selected.has(x.key)?'checked':''}>`:''}<span>${name(rooms,x.room_id)} · ${date(x.date)}<small>${esc(x.reason)}</small></span><b>${money(x.before_price)} → ${money(x.after_price)}</b></label>`).join('');
 function draw(){
  if(!dates.length){host.innerHTML='';return;}
  const months=[...new Set(dates.map(x=>x.slice(0,7)))];
  const top='<div class="review-switch">'+btn('summary','요약',mode==='summary')+btn('month','달력',mode==='month')+btn('grid','객실별',mode==='grid')+btn('held','보류 '+extra.length,mode==='held')+'</div>';
  const heading=label=>'<div class="watch-line">'+btn('prev','‹')+'<b>'+label+'</b>'+btn('next','›')+'</div>';
  let html='';
  if(mode==='summary'){
   html=`<p class="note">${dates.length}일 × ${types.length}개 유형 · 15% 초과 ${extra.length}건은 기본 선택에서 제외합니다.</p>`+
    months.map(m=>{const all=rows.filter(x=>x.date.startsWith(m));return `<div class="review-total"><b>${m}</b><span>인상 ${all.filter(x=>color(x)==='raise').length} · 인하 ${all.filter(x=>color(x)==='lower').length} · 보호 ${all.filter(x=>color(x)==='lock').length}</span></div>`;}).join('')+
    '<div class="review-switch">'+btn('safe','기본 선택')+btn('wk','금·토만')+btn('all','전체 선택')+'</div>'+
    types.map(r=>{const sub=changes.filter(x=>x.room_id===r.id);return `<label class="review-entry"><input type="checkbox" data-type="${r.id}" ${sub.length&&sub.every(x=>selected.has(x.key))?'checked':''}><span>${esc(r.name)}</span><b>${sub.filter(x=>selected.has(x.key)).length} / ${sub.length}건</b></label>`;}).join('');
  }else if(mode==='held')html=detail(extra)||'<p>15% 초과 항목이 없습니다.</p>';
  else{
   if(mode==='month'){
    const m=months[cursor],ds=dates.filter(d=>d.startsWith(m)),skip=new Date(ds[0]).getUTCDay();
    html=heading(m)+'<div class="review-month">'+[...'일월화수목금토'].map(x=>'<b>'+x+'</b>').join('')+'<i></i>'.repeat(skip)+ds.map(d=>{
     const sub=byDate(d),up=sub.filter(x=>color(x)==='raise').length,down=sub.filter(x=>color(x)==='lower').length;
     return `<button data-focus="${d}" class="${up&&down?'both':up?'raise':down?'lower':sub.every(x=>x.status==='protected')?'lock':'same'} ${d===focus?'focused':''}">${Number(d.slice(8))}<small>${(up?'↑'+up:'')+(down?'↓'+down:'')||'—'}</small></button>`;
    }).join('')+'</div>';
   }else{
    const ds=dates.slice(cursor*7,cursor*7+7);
    html=heading(date(ds[0])+' ~ '+date(ds.at(-1)))+btn('delta',delta?'적용 후 요금 보기':'변경액 보기')+
     '<div class="review-matrix"><div style="grid-template-columns:80px repeat('+ds.length+',minmax(42px,1fr))"><b>객실</b>'+ds.map(d=>'<b>'+date(d)+'</b>').join('')+
     types.map(r=>'<strong>'+esc(r.name)+'</strong>'+ds.map(d=>{
      const x=map.get(r.id+':'+d),v=x?.after_price;
      const value=v==null?'—':delta?v-x.before_price:v;
      return `<button data-focus="${d}" class="${color(x)}">${typeof value==='number'&&v!=null&&getCurrency()==='KRW'?Number((value/10000).toFixed(2)):money(value)}</button>`;
     }).join('')).join('')+'</div></div>';
   }
   html+='<p class="note">파랑 인상 · 초록 인하 · 황색 보호 · 회색 유지'+(mode==='grid'&&getCurrency()==='KRW'?' · 만원':'')+'</p><b>'+focus+'</b>'+detail(byDate(focus));
  }
  host.innerHTML=top+html;
  for(const el of host.querySelectorAll('[data-type]')){
   const sub=changes.filter(x=>x.room_id===Number(el.dataset.type));
   el.indeterminate=!el.checked&&sub.some(x=>selected.has(x.key));
  }
 }
 function getCurrency(){return v.currency;}
 host.onclick=e=>{
  const b=e.target.closest('button');if(!b)return;
  const k=b.dataset.review;
  if(b.dataset.focus)focus=b.dataset.focus;
  else if(['safe','wk','all'].includes(k)){
   selected.clear();for(const x of changes)if(k==='all'||!big(x)&&(k!=='wk'||[5,6].includes(new Date(x.date).getUTCDay())))selected.add(x.key);
   update();
  }else if(k==='delta')delta=!delta;
  else if(k==='prev'||k==='next'){
   const parts=mode==='month'?[...new Set(dates.map(x=>x.slice(0,7)))]:dates.filter((_,i)=>i%7===0);
   cursor=Math.max(0,Math.min(parts.length-1,cursor+(k==='prev'?-1:1)));focus=dates.find(x=>x.startsWith(parts[cursor]));
  }else{mode=k;cursor=mode==='month'?[...new Set(dates.map(x=>x.slice(0,7)))].indexOf(focus.slice(0,7)):Math.floor(dates.indexOf(focus)/7);}
  draw();
 };
 host.onchange=e=>{
  const {pick,type}=e.target.dataset;
  for(const x of changes)if(x.key===pick||x.room_id===Number(type))e.target.checked?selected.add(x.key):selected.delete(x.key);
  update();draw();
 };
 draw();return draw;
}
