const $=id=>document.getElementById(id);
const date=d=>Number(d.slice(5,7))+'/'+Number(d.slice(8));
const money=v=>v==null?'—':Math.round(v).toLocaleString('ko-KR');
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const name=(rooms,id)=>esc(rooms.find(x=>x.id===id)?.name||id);
const pct=n=>n==null?'—':Math.round(n)+'%';
const big=x=>x.status==='change'&&Math.abs(x.target-x.current)*100>15*x.current;
export function createMonitor({api,task,getState,getProperty,read,dirty,today,update}){
 let state=null,seq=0,context='',changed=false;
 const modeLabel={off:'꺼짐',watch:'감지 중',auto:'자동 반영'};
 function render(v){
  const o=v.options||{},report=v.report||{},signals=report.signals||[],rooms=getState().rooms;
  const daily=o.daily?.to>=today()?o.daily:null;
  $('watchBadge').textContent=v.error?'확인 필요':modeLabel[o.mode||'off'];
  $('watchMode').value=o.mode||'off';$('watchCap').value=o.cap||250;
  $('watchCross').checked=!!o.cross;
  $('watchRooms').innerHTML='<b>감시할 객실 유형</b>'+rooms.map(r=>`<label class="advisor-check"><input type="checkbox" data-watch-room value="${r.id}" ${(!o.roomIds||o.roomIds.includes(r.id))?'checked':''}>${esc(r.name)}</label>`).join('');
  $('watchLimits').textContent=o.mode&&o.mode!=='off'?'저장된 최저금액 '+(Object.entries(o.floors||{}).map(([id,n])=>(rooms.find(r=>r.id===Number(id))?.name||id)+' '+money(n)).join(', ')||'없음')+' · 제외 기간 '+((o.excluded||[]).map(x=>x.from+' ~ '+x.to).join(', ')||'없음'):'';
  const checked=v.checked?new Date(v.checked).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'첫 분석 대기 중';
  const panel=$('watchReport');
  panel.innerHTML=o.mode&&o.mode!=='off'?`<p class="note">${esc(checked)} · ${report.to?'~ '+esc(report.to):'예약 수신 시 갱신'}</p>`:'';
  if(v.error)panel.innerHTML+='<p class="history-warning">'+esc(v.error)+'</p>';
  if(o.mode==='auto'&&report.applied)panel.innerHTML+=`<b>최근 실행 · ${report.applied}건 반영 확인</b>`;
  if(signals.length){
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
  }else if(v.checked&&!v.error&&o.mode!=='off')panel.innerHTML+='<b>현재 집중된 날짜가 없습니다.</b>';
  $('dailyState').innerHTML=(daily?`<div class="watch-line"><span>매일 오전 9시 · ${date(daily.from)} ~ ${date(daily.to)}</span><button id="stopDaily">중지</button></div>`:'')+(v.lastDaily?`<p class="note">${v.lastDaily} · 자동 반영 ${v.nightly?.applied||0}건 · 보류 ${v.nightly?.held||0}건</p>`:'');
  if($('stopDaily'))$('stopDaily').onclick=()=>save('daily',false);
  state=v;changed=false;update();
 }
 async function enter(force=false){
  if(!getState())return;
  if(changed&&!force)return;
  const prop=getProperty(),num=++seq;
  try{
   const v=await api('watch',{});
   if(getProperty()===prop&&num===seq&&!changed&&v.options&&getState())render(v);
  }catch{if(num===seq){$('watchBadge').textContent='조회 실패';$('watchReport').textContent='감시 상태를 새로고침해주세요.';}}
 }
 function reset(){
  if(context===getProperty()){
   if(!changed&&state&&$('watchRooms').querySelectorAll('input').length!==getState().rooms.length)render(state);
   return;
  }
  context=getProperty();seq++;changed=false;state=null;
  $('watchSettings').open=false;$('watchMode').value='off';$('watchCap').value=250;$('watchCross').checked=false;
  $('watchBadge').textContent='확인 중';$('runChoice').value='once';
  for(const id of ['dailyState','watchRooms','watchReport','watchLimits'])$(id).replaceChildren();
  if(!$('rulesPanel').hidden)enter();
 }
 function save(kind,enabled){
  return task(async()=>{
   if(!state)throw Error('감시 상태를 먼저 새로고침해주세요.');
   const isWatch=kind==='surge',mode=$('watchMode').value,stop=isWatch?mode==='off':!enabled;
   if(!stop&&dirty())throw Error('특별 기간 또는 기존 규칙을 먼저 저장하세요.');
   const settings=stop?{}:read(isWatch);
   if(isWatch&&!stop){
    settings.roomIds=[...$('watchRooms').querySelectorAll(':checked')].map(x=>Number(x.value));
    settings.floors={};
    for(const id of settings.roomIds){
     const value=Number($('advisorRooms').querySelector('[data-advisor-floor="'+id+'"]').value);
     if(value>0)settings.floors[id]=value;
    }
   }
   const cap=Number($('watchCap').value);
   if(isWatch&&!stop&&state.options?.mode&&state.options.mode!=='off'&&(
     Object.entries(state.options.floors||{}).some(([id,n])=>settings.roomIds.includes(+id)&&n>(settings.floors[id]||0))||
     (state.options.excluded||[]).some(x=>!settings.excluded.some(y=>y.from<=x.from&&x.to<=y.to))
   )&&!confirm('저장된 최저금액 또는 제외 기간 일부가 해제됩니다. 현재 화면의 조건으로 변경할까요?'))return;
   const auto=!stop&&(!isWatch||mode==='auto');
   if(auto){
    const what=isWatch?'조회 기간에 관계없이 예약 쏠림을 감시하고 인상 및 복귀합니다. 최고 배율 '+Math.min(cap,getState().config.max||1000)+'%.':
     settings.from+' ~ '+settings.to+' 매일 오전 9시(한국) AI 계산 후 현재가 대비 ±15% 이내만 자동 반영합니다.';
    if(!confirm($('rateProperty').textContent.trim()+' · '+settings.roomIds.length+'개 유형\n'+what+'\nBeds24 실제 판매가를 자동 변경할까요?'))return;
   }
   seq++;
   const v=await api('watch_save',{kind,enabled,mode,cap,cross:$('watchCross').checked,settings,version:state.version,revision:getState().revision,confirm:auto});
   if(kind==='daily')$('runChoice').value='once';
   render(v);$('watchSettings').open=false;
   $('advisorStatus').textContent=stop?'자동 실행을 중지했습니다.':'설정을 저장했습니다.';
  });
 }
 $('watchSettings').oninput=()=>{changed=true;};
 $('watchReload').onclick=()=>{changed=false;enter(true);};
 $('saveWatch').onclick=()=>save('surge');
 return {reset,enter,saveDaily:()=>save('daily',true)};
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
