import {fitRevenueAmounts,createPropertyRevenueChart,revenueAmountText} from './revenue-charts.mjs?v=20261128-monthly-views';
import {DAY,iso,stamp,validRange,unitFor,channelName,currencyReports,coverage,monthRange,shiftMonth,periodRange,monthsIn} from './revenue-model.mjs?v=20261128-months';
(async()=>{
 const $=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const session=await omgSession.require({allowCompleted:true});if(!session)return;if(session.sessionKind!=='owner'){location.replace('app.html');return;}
 const {data,error}=await omgSupabase.rpc('list_property_shares',{p_access_token:session.accessToken});if(error||!data?.ok)throw Error('지점 목록을 불러오지 못했습니다.');
 const properties=data.properties.filter(p=>p.is_own||['property_settings','messages'].every(k=>(p.permissions||[]).includes(k)));
 const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const name=id=>properties.find(p=>p.property_id===id)?.property_name||'지점';
 const basisLabel=()=>({'staying':'숙박일 기준','arrival':'체크인일 기준','booked':'예약일 기준'})[$('revenueBasis').value];
 let selected=[(properties.find(p=>p.property_id===session.propertyId)||properties.find(p=>p.is_own)||properties[0])?.property_id].filter(Boolean),statuses=['new','confirmed'],channelSelection=null,response=null,busy=false,sequence=0,loadedQuery=null,mode='month',anchor=today(),span=1,columnPage=0;
 const statusLabels={new:'신규',confirmed:'확정',request:'요청',inquiry:'문의',cancelled:'취소',black:'차단',unknown:'미확인'};
 const preferencesKey='oms-revenue-filters:'+String(session.ownerId||session.employeeId||session.propertyId);
 let savedPreferences=null;
 try{
  const saved=JSON.parse(localStorage.getItem(preferencesKey)||'null');
  if(saved&&typeof saved==='object'){
   savedPreferences=saved;
   if(Array.isArray(saved.properties)){const allowed=new Set(properties.map(p=>p.property_id)),ids=[...new Set(saved.properties.filter(id=>allowed.has(id)))];if(ids.length||!saved.properties.length)selected=ids;}
   if(Array.isArray(saved.statuses))statuses=[...new Set(saved.statuses.filter(id=>Object.hasOwn(statusLabels,id)))];
   if(['month','week','day','year','custom'].includes(saved.mode))mode=saved.mode;
   if(typeof saved.anchor==='string'&&validRange(saved.anchor,saved.anchor))anchor=saved.anchor;
   if([1,3,6,12].includes(saved.span))span=saved.span;
   if(['staying','arrival','booked'].includes(saved.basis))$('revenueBasis').value=saved.basis;
   if(Array.isArray(saved.channels))channelSelection=saved.channels.filter(x=>typeof x==='string').slice(0,100);
   if(mode==='custom'&&validRange(saved.from,saved.to)){$('revenueFrom').value=saved.from;$('revenueTo').value=saved.to;}else if(mode==='custom')mode='month';
  }
 }catch{/* Storage may be disabled or contain old values. Use the current account's defaults. */}
 function remember(){try{localStorage.setItem(preferencesKey,JSON.stringify({properties:selected,statuses,channels:channelSelection,mode,anchor,span,from:$('revenueFrom').value,to:$('revenueTo').value,basis:$('revenueBasis').value,unit:$('revenueUnit').value}));}catch{}}
 window.addEventListener('pagehide',remember);
 document.addEventListener('change',e=>{if(e.target.closest('.revenue-filters'))queueMicrotask(remember);});
 const message=(text,error=false)=>{$('revenueStatus').textContent=text;$('revenueStatus').classList.toggle('error',error);};
 const query=()=>({properties:[...selected],from:$('revenueFrom').value,to:$('revenueTo').value,basis:$('revenueBasis').value,statuses:[...statuses]});
 function lock(value){busy=value;document.querySelectorAll('.revenue-filters button,.revenue-filters input,.revenue-filters select,.revenue-import button,.revenue-import input,.revenue-import select').forEach(x=>x.disabled=value);$('revenueProperties').inert=value;$('revenueStatuses').inert=value;}
 function applyPeriod(){
  document.querySelectorAll('[data-period]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.period===mode)));
  document.querySelectorAll('[data-month-span]').forEach(x=>x.setAttribute('aria-pressed',String(Number(x.dataset.monthSpan)===span)));
  $('revenueCustomDates').hidden=mode!=='custom';$('revenueNavigator').hidden=mode==='custom';$('revenueMonthScopes').hidden=mode!=='month';
  if(mode!=='custom'){const r=periodRange(mode,anchor,span);$('revenueFrom').value=r.from;$('revenueTo').value=r.to;$('revenueUnit').value=mode==='year'||mode==='month'?'month':'day';}
  $('revenueUnit').closest('label').hidden=mode==='month';document.querySelector('.revenue-options').classList.toggle('is-monthly',mode==='month');
  const input=$('revenueAnchor');input.type=mode==='year'?'number':mode==='month'?'month':'date';input.value=mode==='year'?anchor.slice(0,4):mode==='month'?anchor.slice(0,7):anchor;
  if(mode==='year'){input.min=1900;input.max=2100;}else{input.removeAttribute('min');input.removeAttribute('max');}
  input.setAttribute('aria-label',mode==='year'?'조회 연도':mode==='month'?'조회 월':'조회 날짜');input.parentElement.classList.toggle('is-year',mode==='year');
  $('revenueAnchorLabel').textContent=mode==='year'?anchor.slice(0,4)+'년':mode==='month'?anchor.slice(0,4)+'년 '+Number(anchor.slice(5,7))+'월':anchor.replaceAll('-','.');
  $('revenueToday').textContent=mode==='year'?'올해':mode==='month'?'이번 달':mode==='week'?'이번 주':'오늘';
  $('revenueSelectedRange').textContent=$('revenueFrom').value.replaceAll('-','.')+' – '+$('revenueTo').value.replaceAll('-','.');
  columnPage=mode==='month'&&span>3?Math.ceil(span/3)-1:0;
 }
 function selectPeriod(next){if(busy)return;mode=next;applyPeriod();if(mode==='custom')$('revenueFrom').focus();else load();}
 function movePeriod(n){if(busy)return;if(mode==='year'){anchor=(Number(anchor.slice(0,4))+n)+'-01-01';}else if(mode==='month'){anchor=shiftMonth(anchor.slice(0,7),n)+'-01';}else anchor=iso(stamp(anchor)+(mode==='week'?7:1)*n*DAY);applyPeriod();load();}
 const propertyPicker=omgPropertySelector.mountMulti({host:$('revenueProperties'),title:'매출 조회 지점',items:properties.map(p=>({value:p.property_id,label:p.property_name})),selectedValues:selected,allLabel:'All',allOptionLabel:'모든 지점',selectionUnit:'개 지점',onChange:ids=>{selected=ids;channelSelection=null;load();}});
 omgPropertySelector.mountMulti({host:$('revenueStatuses'),title:'예약상태',items:Object.entries(statusLabels).map(([value,label])=>({value,label})),selectedValues:statuses,allLabel:'모든 상태',selectionUnit:'개 상태',onChange:ids=>{statuses=ids;load();}});
 const amountFitter=fitRevenueAmounts($('revenueResults'));
 const propertyChart=createPropertyRevenueChart($('revenuePropertyBreakdown'),{name,money,compact,covered,isBusy:()=>busy,onLayout:()=>amountFitter.schedule(),onDrilldown:(property,month)=>{
  selected=[property];propertyPicker.setValues(selected,false);anchor=month+'-01';mode='month';span=1;applyPeriod();load();$('revenueNavigator').scrollIntoView({block:'nearest'});
 }});
 function money(value,currency){if(currency==='UNKNOWN')return '합산 제외';return new Intl.NumberFormat('ko-KR',{style:'currency',currency,...(currency==='USD'?{minimumFractionDigits:0,maximumFractionDigits:0}:{})}).format(value);}
 function compact(value,currency){return new Intl.NumberFormat('ko-KR',{maximumFractionDigits:currency==='USD'?0:2}).format(currency==='KRW'?value/10000:value);}
 function channels(){const names=[...new Set(response.rows.map(r=>channelName(r.channel)))].sort();$('revenueChannels').innerHTML='<label><input type="checkbox" data-channel-all '+(channelSelection===null?'checked':'')+'>전체</label>'+names.map(c=>`<label><input type="checkbox" data-channel="${esc(c)}" ${channelSelection===null||channelSelection.includes(c)?'checked':''}>${esc(c)}</label>`).join('');
  $('revenueChannels').querySelector('[data-channel-all]').onchange=e=>{channelSelection=e.target.checked?null:[];channels();render();remember();};$('revenueChannels').querySelectorAll('[data-channel]').forEach(x=>x.onchange=()=>{channelSelection=[...$('revenueChannels').querySelectorAll('[data-channel]:checked')].map(x=>x.dataset.channel);channels();render();remember();});$('revenueChannelCount').textContent=channelSelection===null?'전체':channelSelection.length+'개 선택';
 }
 function covered(from,to,property){const ps=response.properties.filter(p=>!property||p.id===property);return ps.length>0&&coverage(ps,from,to);}
 function bounds(key,unit){const q=loadedQuery;return {from:iso(Math.max(stamp(key),stamp(q.from))),to:iso(Math.min(stamp(unit==='month'?monthRange(key.slice(0,7)).to:unit==='week'?iso(stamp(key)+6*DAY):key),stamp(q.to)))};}
 function numberCell(amount,currency,ok){return currency==='UNKNOWN'?'—':amount===0&&!ok?'—':compact(amount,currency)+(ok?'':'*');}
 function breakdown(reports,kind){return reports.map(r=>{
  const currency=r.currency,groups=r[kind].slice().sort((a,b)=>b.amount-a.amount),monthly=mode==='month'||$('revenueUnit').value==='month'&&r.buckets.length>1,showTotal=mode!=='month',visible=r.buckets.slice(columnPage*3,columnPage*3+3),max=Math.max(1,...groups.map(g=>g.amount));
  const label=k=>kind==='properties'?name(k):k;
  const pager=monthly&&r.buckets.length>3?`<span class="revenue-column-nav"><button data-columns="-1" aria-label="이전 월 열" ${columnPage===0?'disabled':''}>‹</button>${columnPage+1}/${Math.ceil(r.buckets.length/3)}<button data-columns="1" aria-label="다음 월 열" ${(columnPage+1)*3>=r.buckets.length?'disabled':''}>›</button></span>`:'';
  return `<div class="revenue-currency-group"><div class="revenue-currency-heading"><b>${currency==='UNKNOWN'?'통화 미확인':esc(currency)}</b>${pager}<small>${currency==='KRW'?'단위: 만원':currency==='UNKNOWN'?'금액 합산 제외':'단위: '+esc(currency)}</small></div><table class="revenue-matrix"><thead><tr><th>${kind==='properties'?'지점':'예약사이트'}</th>${monthly?visible.map(b=>`<th>${b.key.slice(2,7).replace('-','.')}</th>`).join(''):''}${showTotal?'<th>합계</th>':''}</tr></thead><tbody>${groups.map(g=>{
   const prop=kind==='properties'?g.key:null,all=covered(loadedQuery.from,loadedQuery.to,prop);
   return `<tr><th title="${esc(label(g.key))}"><span>${esc(label(g.key))}</span>${showTotal?`<i class="revenue-rank" style="--rank:${Math.round(g.amount/max*100)}%"></i>`:''}${kind==='properties'?'<small>'+esc(currency==='UNKNOWN'?'통화 미확인':currency)+'</small>':''}</th>${monthly?visible.map(b=>{const d=bounds(b.key,'month');return `<td title="${esc(money(g.periods[b.key]||0,currency))}">${numberCell(g.periods[b.key]||0,currency,covered(d.from,d.to,prop))}</td>`;}).join(''):''}${showTotal?`<td class="revenue-row-total" title="${esc(money(g.amount,currency))}">${numberCell(g.amount,currency,all)}</td>`:''}</tr>`;
  }).join('')}</tbody><tfoot><tr><th>${currency==='UNKNOWN'?'미확인':showTotal?'합계':'월 합계'}</th>${monthly?visible.map(b=>{const d=bounds(b.key,'month');return `<td>${numberCell(b.amount,currency,covered(d.from,d.to))}</td>`;}).join(''):''}${showTotal?`<td>${numberCell(r.total,currency,covered(loadedQuery.from,loadedQuery.to))}</td>`:''}</tr></tfoot></table></div>`;
 }).join('')||'<p class="note">해당 예약이 없습니다.</p>';}
 function render(){if(!response||!loadedQuery)return;const {from,to,basis}=loadedQuery,unit=mode==='month'?'month':$('revenueUnit').value,reports=currencyReports(response.rows,{from,to,basis,unit,channels:channelSelection});
  const incomplete=!covered(from,to),missing=reports.reduce((n,r)=>n+r.missing,0);
  $('revenueSummary').hidden=mode==='month';
  $('revenueTotals').innerHTML=reports.map(r=>`<div class="revenue-currency-total" data-total-currency="${esc(r.currency)}"><b>${r.currency==='UNKNOWN'?'통화 미확인':esc(r.currency)}</b><strong data-fit-amount>${revenueAmountText(r.currency==='UNKNOWN'?r.count+'건 · 합산 제외':money(r.total,r.currency))}</strong></div>`).join('')||'<strong>해당 예약 없음</strong>';
  $('revenueCount').innerHTML=revenueAmountText(new Intl.NumberFormat('ko-KR').format(reports.reduce((n,r)=>n+r.count,0))+'건');$('revenueNights').textContent=basis==='staying'?reports.reduce((n,r)=>n+r.nights,0)+'박':'예약 총액 기준';$('revenueSummaryNote').textContent=basisLabel()+(loadedQuery.statuses.includes('cancelled')?' · 취소 포함':' · 취소 제외');
  const warnings=[incomplete?'일부 기간 미확인 · * 표시는 저장된 일부 자료의 금액입니다.':null,missing?`통화·금액 미확인 ${missing}건은 금액 합계에서 제외했습니다.`:null].filter(Boolean);$('revenueMissing').hidden=!warnings.length;$('revenueMissing').textContent=warnings.join(' ');
  const chartMonths=['year','month','custom'].includes(mode)?monthsIn(from,to):[];
  const chartReports=chartMonths.length>1&&unit!=='month'?currencyReports(response.rows,{from,to,basis,unit:'month',channels:channelSelection}):reports;
  const present=new Set(reports.flatMap(r=>r.properties.map(p=>p.key)));
  propertyChart.update({reports:chartReports,from,to,months:chartMonths,monthly:mode==='month',propertyOrder:loadedQuery.properties,startPage:mode==='year'?0:Math.max(0,Math.ceil(chartMonths.length/3)-1),emptyProperties:loadedQuery.properties.filter(id=>!present.has(id))});
  $('revenueChannelBreakdown').innerHTML=breakdown(reports,'channels');
  const label=key=>unit==='month'?key.slice(0,7).replace('-','.') :unit==='week'?bounds(key,unit).from.slice(5).replace('-','/')+'–'+bounds(key,unit).to.slice(5).replace('-','/'):key.slice(5).replace('-','/');
  $('revenuePeriods').innerHTML=reports.map(r=>{const max=Math.max(1,...r.buckets.map(b=>b.amount)),known=r.currency!=='UNKNOWN';return `<div class="revenue-currency-group"><div class="revenue-currency-heading"><b>${known?esc(r.currency):'통화 미확인'}</b><small>${r.currency==='KRW'?'단위: 만원':known?'단위: '+esc(r.currency):'금액 합산 제외'}</small></div>${known?`<div class="revenue-chart">${r.buckets.map((b,i)=>{const d=bounds(b.key,unit),ok=covered(d.from,d.to);return `<button type="button" class="revenue-bar ${ok?'':'is-incomplete'}" ${unit==='month'?`data-open-month="${b.key.slice(0,7)}"`:''} title="${esc(label(b.key)+' · '+money(b.amount,r.currency)+(ok?'':' · 일부 자료'))}"><i style="height:${Math.max(2,b.amount/max*90)}px"></i><span>${unit==='month'?Number(b.key.slice(5,7))+'월':r.buckets.length>15&&i%Math.ceil(r.buckets.length/10)?'':esc(label(b.key))}</span></button>`;}).join('')}</div>`:''}<details class="revenue-period-details"${unit==='day'?'':' open'}><summary>${unit==='month'?'월별':unit==='week'?'주별':'일별'} 상세 · ${r.buckets.length}개</summary><table class="revenue-table"><thead><tr><th>기간</th><th>예약</th><th>매출</th></tr></thead><tbody>${r.buckets.map(b=>{const d=bounds(b.key,unit);return `<tr><td>${unit==='month'?`<button class="revenue-month-link" data-open-month="${b.key.slice(0,7)}">${esc(label(b.key))}</button>`:esc(label(b.key))}</td><td>${b.bookings}건</td><td>${numberCell(b.amount,r.currency,covered(d.from,d.to))}</td></tr>`;}).join('')}</tbody>${mode==='month'?'':`<tfoot><tr><th>합계</th><td>${r.count}건</td><td>${numberCell(r.total,r.currency,!incomplete)}</td></tr></tfoot>`}</table></details></div>`;}).join('')||'<p class="note">해당 예약이 없습니다.</p>';
  $('revenueRange').textContent=from.replaceAll('-','.')+' – '+to.replaceAll('-','.');$('revenueResults').hidden=false;amountFitter.schedule();
 }
 function renderCoverage(){const q=loadedQuery,months=monthsIn(q.from,q.to);let complete=0,total=0;$('revenueCoverageDetails').innerHTML=response.properties.map(p=>`<div class="revenue-coverage-property"><b>${esc(name(p.id))}</b><div>${months.map(m=>{const full=monthRange(m),from=full.from<q.from?q.from:full.from,to=full.to>q.to?q.to:full.to,ok=coverage([p],from,to);total++;if(ok)complete++;const partial=(p.coverage||[]).some(c=>c.from<=to&&c.to>=from);return `<button data-import-property="${esc(p.id)}" data-import-month="${m}" class="${ok?'is-loaded':'is-missing'}" title="${esc(from+' ~ '+to)}">${m.slice(2).replace('-','.')} ${ok?'불러옴':partial?'일부':'미확인'}</button>`;}).join('')}</div></div>`).join('');$('revenueCoverage').textContent=`저장 자료 · ${total}개 지점·월 중 ${complete}개 확인`;
 }
 async function load(){remember();const q=query(),turn=++sequence;if(!q.properties.length){message('지점을 선택해주세요.',true);$('revenueResults').hidden=true;return false;}if(!validRange(q.from,q.to)){message('날짜를 확인해주세요. 최대 2년까지 비교할 수 있습니다.',true);$('revenueResults').hidden=true;return false;}
  message('매출을 불러오는 중…');try{const {data,error}=await omgSupabase.rpc('online_revenue',{p_access_token:session.accessToken,p_properties:q.properties,p_from:q.from,p_to:q.to,p_basis:q.basis,p_statuses:q.statuses});if(turn!==sequence)return false;if(error||!data?.ok)throw Error(error?.message||'매출을 불러오지 못했습니다.');response=data;loadedQuery=q;channels();render();renderCoverage();message(data.properties.some(p=>!p.connected)?'Beds24 미연결 지점이 포함되어 있습니다.':'');return true;}catch(e){if(turn!==sequence)return false;response=null;loadedQuery=null;$('revenueResults').hidden=true;message(e.message,true);return false;}}
 function openImport(property,month){if(busy)return;if(!selected.length){message('지점을 선택해주세요.',true);return;}$('revenueImportProperty').innerHTML=selected.map(id=>`<option value="${esc(id)}">${esc(name(id))}</option>`).join('');$('revenueImportProperty').value=selected.includes(property)?property:selected[0];$('revenueImportMonth').value=month||anchor.slice(0,7);$('revenueImportBasis').textContent=basisLabel()+' · 취소 예약도 함께 갱신';$('revenueImportStatus').textContent='';$('revenueImportDialog').showModal();}
 async function sync(){if(busy)return;let range;try{range=monthRange($('revenueImportMonth').value);}catch(e){$('revenueImportStatus').textContent=e.message;return;}const property=$('revenueImportProperty').value;if(!selected.includes(property))return;const basis=$('revenueBasis').value;lock(true);++sequence;const target=name(property)+' · '+$('revenueImportMonth').value;let note='',failed=false;
  $('revenueImportStatus').textContent=target+' 불러오는 중…';try{const res=await fetch(OMG_SUPABASE.url+'/functions/v1/beds24',{method:'POST',headers:{'Content-Type':'application/json',apikey:OMG_SUPABASE.publishableKey},body:JSON.stringify({access_token:session.accessToken,action:'sync_revenue',data:{property_id:property,...range,basis}}),signal:AbortSignal.timeout(120000)}),v=await res.json();
   if(!res.ok||!v.ok)throw Error(v.message||'예약을 불러오지 못했습니다.');if(v.complete===true&&!v.cached)note=target+' 불러오기 완료';else{failed=true;const retry=v.retry_at?new Intl.DateTimeFormat('ko-KR',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Seoul'}).format(new Date(v.retry_at))+' 이후 다시 시도해주세요.':'';note=target+' · 갱신 미완료. '+(v.warning||'저장된 자료를 표시합니다.')+' '+retry;}
  }catch(e){failed=true;note=target+' · 갱신 미완료. '+(e.name==='TimeoutError'?'연결이 지연되었습니다. 해당 월의 완료 여부를 확인한 뒤 다시 시도해주세요.':e.message);}finally{lock(false);$('revenueImportStatus').textContent=note;$('revenueImportStatus').classList.toggle('error',failed);await load();message(note,failed);}
 }
 document.querySelectorAll('[data-period]').forEach(x=>x.onclick=()=>selectPeriod(x.dataset.period));document.querySelectorAll('[data-month-span]').forEach(x=>x.onclick=()=>{span=Number(x.dataset.monthSpan);applyPeriod();load();});
 $('revenuePrev').onclick=()=>movePeriod(-1);$('revenueNext').onclick=()=>movePeriod(1);$('revenueToday').onclick=()=>{anchor=today();applyPeriod();load();};
 $('revenueAnchor').onclick=e=>{if(e.target.type!=='number')try{e.target.showPicker?.();}catch{}};
 $('revenueAnchor').onchange=e=>{const v=e.target.value,next=mode==='year'?v+'-01-01':mode==='month'?v+'-01':v;if(!validRange(next,next)){message('날짜를 확인해주세요.',true);return;}anchor=next;applyPeriod();load();};
 for(const id of ['revenueFrom','revenueTo'])$(id).onchange=()=>{if(validRange($('revenueFrom').value,$('revenueTo').value))$('revenueUnit').value=unitFor($('revenueFrom').value,$('revenueTo').value);columnPage=0;$('revenueResults').hidden=true;message('조회 버튼을 눌러 변경한 기간을 확인하세요.');};
 $('revenueResults').onclick=e=>{const month=e.target.closest('[data-open-month]'),page=e.target.closest('[data-columns]');if(busy)return;if(month){anchor=month.dataset.openMonth+'-01';mode='month';span=1;applyPeriod();load();$('revenueNavigator').scrollIntoView({block:'nearest'});}if(page){columnPage=Math.max(0,columnPage+Number(page.dataset.columns));render();}};
 $('revenueCoverageDetails').onclick=e=>{const b=e.target.closest('[data-import-property]');if(b)openImport(b.dataset.importProperty,b.dataset.importMonth);};
 $('revenueQuery').onclick=()=>{columnPage=0;load();};$('revenueBasis').onchange=load;$('revenueUnit').onchange=()=>{columnPage=0;render();};$('revenueSync').onclick=()=>openImport();$('revenueImportStart').onclick=sync;$('revenueImportDialog').oncancel=e=>{if(busy)e.preventDefault();};applyPeriod();if(mode==='custom'&&['day','week','month'].includes(savedPreferences?.unit))$('revenueUnit').value=savedPreferences.unit;await load();
})().catch(e=>{const el=document.getElementById('revenueStatus');el.textContent=e.message;el.classList.add('error');});
