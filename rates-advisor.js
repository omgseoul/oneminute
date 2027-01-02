import {createMonitor,review} from './rates-demand.js?v=20270102-demand';
export function createAdvisorUI({api,task,scope,getState,getProperty,reload,hasUnsavedRules=()=>false}){
 const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),day=d=>new Date(d).toISOString().slice(0,10),today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul'}).format(new Date());
 let repaint,scopeKey='',draft=null,selected=new Set(),filter='change',page=0,context=null,revision=null,excluded=[];
 const cash=n=>n==null?'—':new Intl.NumberFormat('ko-KR',{maximumFractionDigits:2}).format(n),percent=n=>cash(n)+'%',time=s=>s?new Date(s).toLocaleString('ko-KR'):'미확인';
 function invalidate(){if(!draft)return;draft=null;selected.clear();$('advisorResults').hidden=true;$('advisorStatus').textContent='설정이 변경됐습니다. AI 제안을 다시 요청해주세요.';updateFooter();}
 document.querySelector('.advisor-settings').addEventListener('input',invalidate);
 for(const id of ['from','to','room'])$(id).addEventListener('input',invalidate);
 function read(watching=false){
  const period=scope();
  if(!watching&&(period.from!==$('from').value||period.to!==$('to').value))throw Error('변경한 기간을 조회한 후 다시 시도해주세요.');
  const roomIds=[...$('advisorRooms').querySelectorAll('[data-advisor-room]:checked')].map(x=>Number(x.value)),floors={};for(const id of roomIds){const value=Number($('advisorRooms').querySelector(`[data-advisor-floor="${id}"]`).value);if(value>0)floors[id]=value;}
  return {goal:$('advisorGoal').value,from:$('advisorFrom').value,to:$('advisorTo').value,roomIds,floors,excluded,...Object.fromEntries(['min','max','maxStep','threshold','cooldownHours'].map(k=>[k,Number($('advisor-'+k).value)]))};
 }
 function render(){
  const state=getState(),prop=getProperty(),period=scope(),sig=JSON.stringify([period,state.rooms.map(r=>r.id)]);
  monitor.reset();
  if(context===prop&&revision===state.revision&&scopeKey===sig)return;
  scopeKey=sig;context=prop;revision=state.revision;draft=null;$('advisorResults').hidden=true;
  const s={goal:'balanced',from:today(),to:day(Date.parse(today())+29*86400000),roomIds:state.config.roomIds?.length?state.config.roomIds:state.rooms.map(r=>r.id),floors:{},excluded:[],min:70,max:250,maxStep:20,threshold:5,cooldownHours:24,...state.config.advisor};
  s.from=period.from<today()?today():period.from;s.to=period.to;
  s.roomIds=period.room?[Number(period.room)]:state.rooms.map(r=>r.id);
  $('periodText').textContent=s.to<s.from?'미래 날짜를 선택하세요':s.from.slice(5)+' ~ '+s.to.slice(5);
  for(const [id,value] of [['advisorGoal',s.goal],['advisorFrom',s.from],['advisorTo',s.to],...['min','max','maxStep','threshold','cooldownHours'].map(k=>['advisor-'+k,s[k]])])$(id).value=value;
  excluded=s.excluded.map(x=>({...x}));drawExcluded();
  $('advisorRooms').innerHTML=state.rooms.map(r=>`<div class="advisor-room"><label><input type="checkbox" data-advisor-room value="${r.id}" ${s.roomIds.includes(r.id)?'checked':''}><span>${esc(r.name)}</span></label><label><span>최저금액 · ${esc(state.currency||'통화 확인 필요')}</span><input data-advisor-floor="${r.id}" type="number" min="0" max="100000000" step="any" placeholder="선택" aria-label="${esc(r.name)} 최저금액" value="${s.floors[r.id]||''}"></label></div>`).join('');
  $('advisorLegacyWarning').hidden=state.config.mode!=='auto';updateFooter();
 }
 function drawExcluded(){$('advisorExcluded').innerHTML=excluded.map((r,i)=>`<button type="button" data-exclude-index="${i}" aria-label="${r.from}부터 ${r.to} 제외 기간 삭제">${r.from} ~ ${r.to} ×</button>`).join('');}
 $('advisorAddExcluded').onclick=()=>{const from=$('advisorExcludeFrom').value,to=$('advisorExcludeTo').value;if(!from||!to||to<from){$('advisorStatus').textContent='제외 기간의 시작일·종료일을 확인해주세요.';return;}invalidate();excluded.push({from,to});drawExcluded();};
 $('advisorExcluded').onclick=e=>{const b=e.target.closest('[data-exclude-index]');if(b){invalidate();excluded.splice(Number(b.dataset.excludeIndex),1);drawExcluded();}};
 function updateFooter(){const expired=draft&&Date.now()>Date.parse(draft.expires_at);$('applyAdvisor').hidden=!draft;$('applyAdvisor').disabled=!selected.size||expired;$('applyAdvisor').textContent=expired?'제안 만료 · 다시 요청해주세요':`선택 ${selected.size}건 적용`;$('requestAdvisor').textContent=$('runChoice').value==='daily'?'매일 자동 조정 시작':draft?'다시 제안 요청':'AI에 맡기기 · 미리보기';}
 function show(v){draft=v;selected=new Set(v.proposals.filter(x=>x.status==='change'&&Math.abs(x.target-x.current)*100<=15*x.current).map(x=>x.key));filter='change';page=0;$('advisorResults').hidden=false;
  $('advisorStrategy').textContent=v.strategy.summary;
  $('advisorMeta').textContent='생성 '+time(v.generated_at)+' · 자료 '+time(v.data_at)+' · 생성 후 10분간 적용 가능';
  $('advisorStats').innerHTML=[['인상',v.proposals.filter(x=>x.status==='change'&&x.target>x.current).length],['인하',v.proposals.filter(x=>x.status==='change'&&x.target<x.current).length],['보호·유지',v.proposals.filter(x=>x.status!=='change').length]].map(([l,n])=>`<div><span>${l}</span><b>${n}건</b></div>`).join('');
  $('advisorTabs').innerHTML=[['change','변경'],['protected','보호'],['hold','유지']].map(([k,l])=>`<button data-advisor-filter="${k}" aria-pressed="${k===filter}">${l} ${v.proposals.filter(x=>x.status===k).length}</button>`).join('');
  $('reviewDetail').open=v.proposals.length<=10;
  repaint=review({...v,currency:getState().currency},getState().rooms,selected,draw);
  draw();$('advisorResults').scrollIntoView({behavior:'smooth',block:'start'});
 }
 function draw(){if(!draft)return;const rows=draft.proposals.filter(x=>x.status===filter),visible=rows.slice(page*20,page*20+20),name=id=>getState().rooms.find(r=>r.id===id)?.name||id;
  $('advisorTabs').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.advisorFilter===filter)));
  $('advisorSelectRow').hidden=filter!=='change'||!rows.length;$('advisorSelectAll').checked=rows.length>0&&rows.every(x=>selected.has(x.key));$('advisorSelectAll').indeterminate=rows.some(x=>selected.has(x.key))&&!$('advisorSelectAll').checked;
  $('advisorList').innerHTML=visible.map(x=>`<details class="advisor-item"><summary>${x.status==='change'?`<input type="checkbox" data-advisor-key="${x.key}" aria-label="${esc(name(x.room_id))} ${x.date} 적용 선택" ${selected.has(x.key)?'checked':''}>`:'<span class="advisor-dot">·</span>'}<span><b>${esc(name(x.room_id))}</b> · ${x.date}<small>${percent(x.current)} → <strong>${percent(x.target)}</strong> · ${cash(x.before_price)} → ${cash(x.after_price)} ${esc(getState().currency||'')}</small></span><span class="advisor-chevron">⌄</span></summary><p>${esc(x.reason)}</p><p class="note">예약률 ${x.occupancy==null?'미확인':percent(x.occupancy)} · 숙박 ${x.lead}일 전<br>기본가 ${cash(x.base_price)} × 배율 · Daily Price 1 기준</p></details>`).join('')||'<p class="note">'+(filter==='change'?'변경할 항목이 없습니다. 보호·유지 탭에서 이유를 확인하세요.':'해당 항목이 없습니다.')+'</p>';
  $('advisorPage').textContent=rows.length?`${page+1} / ${Math.ceil(rows.length/20)}`:'';$('advisorPrev').disabled=page===0;$('advisorNext').disabled=(page+1)*20>=rows.length;$('advisorPaging').hidden=rows.length<=20;updateFooter();
 }
 $('advisorTabs').onclick=e=>{const b=e.target.closest('[data-advisor-filter]');if(b){filter=b.dataset.advisorFilter;page=0;draw();}};
 $('advisorList').onclick=e=>{if(e.target.matches('[data-advisor-key]'))e.stopPropagation();};
 $('advisorList').onchange=e=>{if(e.target.dataset.advisorKey){e.target.checked?selected.add(e.target.dataset.advisorKey):selected.delete(e.target.dataset.advisorKey);repaint?.();updateFooter();const rows=draft.proposals.filter(x=>x.status==='change');$('advisorSelectAll').checked=rows.every(x=>selected.has(x.key));$('advisorSelectAll').indeterminate=selected.size>0&&selected.size<rows.length;}};
 $('advisorSelectAll').onchange=e=>{for(const x of draft.proposals.filter(x=>x.status==='change'))e.target.checked?selected.add(x.key):selected.delete(x.key);repaint?.();draw();};
 $('advisorPrev').onclick=()=>{page--;draw();};$('advisorNext').onclick=()=>{page++;draw();};
 document.querySelectorAll('[data-advisor-days]').forEach(b=>b.onclick=()=>{invalidate();$('advisorFrom').value=today();$('advisorTo').value=day(Date.parse(today())+(Number(b.dataset.advisorDays)-1)*86400000);});
 const monitor=createMonitor({api,task,read,getState,getProperty,dirty:hasUnsavedRules,today,update:updateFooter});
 $('runChoice').onchange=()=>{invalidate();updateFooter();};
 $('requestAdvisor').onclick=()=>$('runChoice').value==='daily'?monitor.saveDaily():task(async()=>{if(hasUnsavedRules())throw Error('특별 기간 또는 기존 규칙 변경을 먼저 저장해주세요.');const settings=read(),rev=getState().revision;draft=null;selected.clear();$('advisorResults').hidden=true;updateFooter();$('advisorStatus').textContent='예약 자료를 확인하고 AI 조정안을 만들고 있습니다…';let v;try{v=await api('propose',{settings,revision:rev,refresh:$('advisorRefresh').checked});}catch(e){$('advisorStatus').textContent=e.message;await reload().catch(()=>{});throw e;}await reload();$('advisorStatus').textContent='제안 생성 완료 · 아직 요금에 반영되지 않았습니다.';show(v);});
 $('applyAdvisor').onclick=()=>task(async()=>{if(hasUnsavedRules())throw Error('특별 기간 또는 기존 규칙 변경을 저장하고 다시 제안받아주세요.');if(!draft||!selected.size)throw Error('적용할 제안을 선택해주세요.');if(Date.now()>Date.parse(draft.expires_at))throw Error('제안이 만료됐습니다. 다시 요청해주세요.');const keys=[...selected],id=draft.id;
 const over=draft.proposals.filter(x=>selected.has(x.key)&&Math.abs(x.target-x.current)*100>15*x.current).length;
 if(over&&!confirm('현재가 대비 15% 초과 '+over+'건을 포함해 총 '+keys.length+'건을 실제로 반영할까요?'))return;$('advisorStatus').textContent='선택한 '+keys.length+'건을 반영하고 확인하고 있습니다…';try{const v=await api('apply',{id,keys});draft=null;selected.clear();$('advisorResults').hidden=true;await reload();$('advisorStatus').textContent=v.message+' · '+keys.length+'건';}catch(e){draft=null;selected.clear();$('advisorResults').hidden=true;await reload().catch(()=>{});$('advisorStatus').textContent=e.message+' 변경 이력에서 반영 상태를 확인해주세요.';throw e;}finally{updateFooter();}});
 setInterval(()=>{if(draft&&!$('requestAdvisor').disabled)updateFooter();},15000);
 return {render,enter:monitor.enter,refreshControls:updateFooter};
}
