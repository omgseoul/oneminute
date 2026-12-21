(async()=>{
 const $=id=>document.getElementById(id),session=await omgSession.require({allowCompleted:true});if(!session)return;const guestMode=document.body.hasAttribute('data-guest-inbox'),isStaff=session.sessionKind!=='owner';if(guestMode&&!location.hash)history.replaceState(null,'','#inbox');
 if(guestMode)window.addEventListener('omg:messages-changed',()=>{try{window.OMGNative?.refreshMessageBadge?.();}catch{}});
 const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let settings={},view='',bookingId=null,version=0,activeBasis='arrival',busy=false,sendId=null,sending=false,selectedProperty=null,switching=false,taskCount=0,bookingRows=null,inboxRows=null,selectedProperties=[],branches=[],propertyPicker=null,pickerMode=null,threadProperty=null;
 if(guestMode&&!isStaff&&$('autoMessageLink')){if($('aiMessageLink'))$('aiMessageLink').hidden=false;$('autoMessageLink').hidden=false;$('autoMessageLink').onclick=()=>{$('autoMessageLink').href='guest-auto-messages.html?property='+encodeURIComponent(selectedProperties.length===1?selectedProperties[0]:selectedProperty||session.propertyId);};}
 const bookingDataChecked=new Map(),bookingDetails=new Map();
 const bookingPeriodKey='oms-online-booking-period:'+String(session.ownerId||session.employeeId||session.propertyId);let bookingPeriod={days:7,from:'',to:'',basis:'booked',cancellation_date_unknown:false};
 try{const v=JSON.parse(localStorage.getItem(bookingPeriodKey)||'null');if(v&&(Number.isInteger(v.days)&&v.days>=1&&v.days<=93||v.days===0&&/^\d{4}-\d{2}-\d{2}$/.test(v.from)&&/^\d{4}-\d{2}-\d{2}$/.test(v.to)&&v.to>=v.from&&Date.parse(v.to)-Date.parse(v.from)<=92*86400000))bookingPeriod=v;}catch{}

 if(!['booked','arrival','departure','cancelled'].includes(bookingPeriod.basis))bookingPeriod.basis='booked';bookingPeriod.cancellation_date_unknown=bookingPeriod.basis==='cancelled'&&bookingPeriod.cancellation_date_unknown===true;
 const bookingBasisLabels={booked:'예약일',arrival:'체크인일',departure:'체크아웃일',cancelled:'취소일'};

 const inlinePickers=[];let threadPicker,incomingPicker;
 const settingsCache=new Map(),formPickers=[],resultCache=new Map(),inFlight=new Map(),autoChecked=new Map();
 let messageDays=7,messageFrom="",messageTo="",direction='all',periodType='relative',unreadOnly=false,unrepliedOnly=false;
 let inboxSearch={field:'name',query:''},bookingSearch={field:'name',query:''},bookingDataSnapshot=null;
 const stayOptions={checkin:'오늘체크인',staying:'숙박중',checkout:'오늘체크아웃',other:'그외 기간'},selectedStay=new Set(Object.keys(stayOptions)),openPins=new Map(),reading=new Set();let inboxFilterKey='';
 const threadComposer={body:'',translation:null};
 const preferenceKey='oms-online-period:'+String(session.ownerId||session.employeeId||session.propertyId),composers=new Map(),translated=new Map();let preferenceWrites=Promise.resolve(),preferenceDirty=false;
 function readPeriod(value){if(value&&Number.isInteger(value.days)&&value.days>=0&&value.days<=3650&&(value.days>0||/^\d{4}-\d{2}-\d{2}$/.test(value.from)&&/^\d{4}-\d{2}-\d{2}$/.test(value.to)&&value.to>=value.from)){messageDays=value.days;messageFrom=value.from||'';messageTo=value.to||'';return true;}return false;}
 let hasLocalPeriod=false;try{hasLocalPeriod=readPeriod(JSON.parse(localStorage.getItem(preferenceKey)||'null'));}catch{}
 function savePeriod(){const period={days:messageDays,from:messageFrom,to:messageTo};preferenceDirty=true;try{localStorage.setItem(preferenceKey,JSON.stringify(period));}catch{}preferenceWrites=preferenceWrites.catch(()=>{}).then(()=>call('save_period',{period},session.propertyId)).catch(()=>{status('기간은 이 기기에 저장했습니다. 계정 저장은 연결 후 다시 시도해주세요.');});}
 function periodLabel(){$('periodButton').innerHTML='<span class="period-label">'+escape(messageDays?(messageDays===1?'오늘':messageDays+'일'):'기간설정')+'</span><span aria-hidden="true">⌄</span>';$('periodButton').title=messageDays?'오늘 포함 최근 '+messageDays+'일':messageFrom+' ~ '+messageTo;document.querySelectorAll('[data-days]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.days)===messageDays)));}

 const reservationStates={...(guestMode?{qr:'현장QR'}:{}),new:'신규',confirmed:'확정',request:'요청',inquiry:'문의',cancelled:'취소',unknown:'미확인'};
 let selectedStatuses=new Set(['new','confirmed','request','inquiry',...(guestMode?['qr']:[])]);
 const inboxPreferencesKey='oms-online-inbox-filters:'+String(session.ownerId||session.employeeId||session.propertyId);let rememberedProperties=null,propertiesRestored=false;
 try{const v=JSON.parse(localStorage.getItem(inboxPreferencesKey)||'null');if(v?.version===1){
  if(['all','guest','host'].includes(v.direction))direction=v.direction;
  if(typeof v.unreadOnly==='boolean')unreadOnly=v.unreadOnly;if(typeof v.unrepliedOnly==='boolean')unrepliedOnly=v.unrepliedOnly;
  if(Array.isArray(v.statuses)){selectedStatuses=new Set(v.statuses.filter(x=>Object.hasOwn(reservationStates,x)));if(guestMode&&v.qrVersion!==1)selectedStatuses.add('qr');}
  if(Array.isArray(v.stayTypes)&&v.stayTypes.every(x=>Object.hasOwn(stayOptions,x))){selectedStay.clear();v.stayTypes.forEach(x=>selectedStay.add(x));}
  if(Array.isArray(v.properties)&&v.properties.every(x=>typeof x==='string'))rememberedProperties=[...new Set(v.properties)];
 }}catch{}
 function saveInboxPreferences(){try{localStorage.setItem(inboxPreferencesKey,JSON.stringify({version:1,qrVersion:1,direction,unreadOnly,unrepliedOnly,statuses:[...selectedStatuses],stayTypes:[...selectedStay],properties:propertiesRestored?selectedProperties:rememberedProperties}));}catch{}}
 function restoreInboxProperties(property){if(propertiesRestored)return;propertiesRestored=true;const allowed=new Set(branches.map(p=>String(p.id)));selectedProperties=rememberedProperties===null?[property]:rememberedProperties.filter(id=>allowed.has(id));if(rememberedProperties?.length&&!selectedProperties.length)selectedProperties=[property];}

 const checkinKey='oms-online-checkin-list:'+String(session.ownerId||session.employeeId||session.propertyId);let checkinMode='arrival',checkinSort='latest',checkinPeriod={days:1,from:'',to:''},checkinPeriodType='relative';
 const validDate=d=>{if(typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d))return false;const t=Date.parse(d+'T12:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===d;};
 try{const v=JSON.parse(localStorage.getItem(checkinKey)||'null');if(v&&[1,2].includes(v.version)){const p=v.period;if(p&&(Number.isInteger(p.days)&&p.days>=1&&p.days<=93||p.days===0&&validDate(p.from)&&validDate(p.to)&&p.to>=p.from&&Date.parse(p.to)-Date.parse(p.from)<=92*86400000))checkinPeriod={days:p.days,from:p.from||'',to:p.to||''};if(v.version===2){if(['arrival','staying','departure','period'].includes(v.mode))checkinMode=v.mode;if(['latest','branch'].includes(v.sort))checkinSort=v.sort;}else if(checkinPeriod.days!==1)checkinMode='period';else if(['arrival','staying','departure'].includes(v.basis))checkinMode=v.basis;}}catch{}
 function saveCheckin(){try{localStorage.setItem(checkinKey,JSON.stringify({version:2,mode:checkinMode,sort:checkinSort,period:checkinPeriod}));}catch{}}
 function periodRange(p){const from=p.days?today():p.from,to=p.days?new Date(Date.parse(from+'T12:00:00Z')+(p.days-1)*86400000).toISOString().slice(0,10):p.to;return {from,to};}
 function checkinRange(){return {basis:checkinMode==='period'?'arrival':checkinMode,...periodRange(checkinMode==='period'?checkinPeriod:{days:1}),statuses:[...selectedStatuses]};}
 function renderCheckin(){activeBasis=checkinMode==='period'?'arrival':checkinMode;document.querySelectorAll('#todayTabs button').forEach(b=>{const selected=(b.dataset.basis||'period')===checkinMode;b.classList.toggle('selected',selected);b.setAttribute('aria-pressed',String(selected));});const r=checkinRange();$('checkinRangeLabel').textContent=(checkinMode==='period'?'체크인일':{arrival:'오늘 체크인',staying:'오늘 숙박중',departure:'오늘 체크아웃'}[checkinMode])+' · '+r.from+' ~ '+r.to;document.querySelectorAll('[data-checkin-days]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.checkinDays)===checkinPeriod.days)));const label=checkinSort==='branch'?'지점순':'최신순',next=checkinSort==='branch'?'최신순':'지점순';$('bookingSortLabel').textContent=label;$('bookingSortButton').dataset.sort=checkinSort;$('bookingSortButton').setAttribute('aria-label','정렬: '+label+'. 누르면 '+next+'으로 변경');$('bookingSortButton').title=(checkinSort==='latest'?'예약 발생일 최신순':'지점명순 · 지점 내 최신순')+' · 누르면 '+next+'으로 변경';}
 function checkinType(type){checkinPeriodType=type;const relative=type==='relative';$('checkinRelative').hidden=!relative;$('checkinDates').hidden=relative;$('checkinDays').disabled=!relative;$('dateFrom').disabled=$('dateTo').disabled=relative;$('dateFrom').required=$('dateTo').required=!relative;document.querySelectorAll('[data-checkin-period]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.checkinPeriod===type)));}
 function refreshCheckin(){version++;loadBookings().then(()=>task($('refreshBookings'),()=>loadBookings(true))).catch(e=>status(e.message,true));}
 function applyCheckinPeriod(period){checkinMode='period';checkinPeriod=period;saveCheckin();renderCheckin();closeFilters();refreshCheckin();}
 function initCheckin(){
  $('checkinPeriodButton').onclick=()=>{const open=$('checkinPeriodPanel').hidden,changed=checkinMode!=='period';closeFilters();checkinMode='period';saveCheckin();renderCheckin();$('checkinPeriodPanel').hidden=!open;$('checkinPeriodButton').setAttribute('aria-expanded',String(open));if(open){const r=periodRange(checkinPeriod);$('checkinDays').value=checkinPeriod.days||7;$('dateFrom').value=r.from;$('dateTo').value=r.to;checkinType(checkinPeriod.days?'relative':'dates');const custom=![1,3,7,14].includes(checkinPeriod.days);$('searchForm').hidden=!custom;$('checkinCustomPeriodButton').setAttribute('aria-expanded',String(custom));$('checkinPeriodState').textContent='';}if(changed)refreshCheckin();};
  $('checkinCustomPeriodButton').onclick=()=>{const open=$('searchForm').hidden;$('searchForm').hidden=!open;$('checkinCustomPeriodButton').setAttribute('aria-expanded',String(open));};
  document.querySelectorAll('[data-checkin-days]').forEach(b=>b.onclick=()=>applyCheckinPeriod({days:Number(b.dataset.checkinDays),from:'',to:''}));
  document.querySelectorAll('[data-checkin-period]').forEach(b=>b.onclick=()=>checkinType(b.dataset.checkinPeriod));
  document.querySelectorAll('[data-basis]').forEach(b=>b.onclick=()=>{checkinMode=b.dataset.basis;closeFilters();saveCheckin();renderCheckin();refreshCheckin();});
  $('bookingSortButton').onclick=()=>{checkinSort=checkinSort==='latest'?'branch':'latest';saveCheckin();renderCheckin();if(bookingRows)renderBookings(bookingRows);};
  $('searchForm').onsubmit=e=>{e.preventDefault();let period;if(checkinPeriodType==='relative'){const days=Number($('checkinDays').value);if(!Number.isInteger(days)||days<1||days>93){$('checkinPeriodState').textContent='1~93일 사이로 입력해주세요.';return;}period={days,from:'',to:''};}else{const from=$('dateFrom').value,to=$('dateTo').value;if(!validDate(from)||!validDate(to)||to<from||Date.parse(to)-Date.parse(from)>92*86400000){$('checkinPeriodState').textContent='시작일과 종료일을 최대 93일 이내로 선택해주세요.';return;}period={days:0,from,to};}applyCheckinPeriod(period);};
  checkinType(checkinPeriod.days?'relative':'dates');$('checkinDays').value=checkinPeriod.days||7;renderCheckin();
 }
 // Inventory uses the same cached property list as the existing connection mapping.
 function roomInventory(cfg){return (cfg?.properties||[]).find(p=>String(p.id)===String(cfg.beds_property_id))?.roomTypes||[];}
 function roomQuantity(r){return Math.max(Number.isInteger(r.qty)?r.qty:0,(r.units||[]).length);}

 const cleaningKey='oms-online-cleaning:'+String(session.ownerId||session.employeeId||session.propertyId);let cleaningPeriod={days:7,from:'',to:''},cleaningRooms=false,cleaningTotals=true,cleaningRows=null,cleaningSelection=null,cleaningPage=0;
 try{const v=JSON.parse(localStorage.getItem(cleaningKey)||'null');if(v?.version===1){const p=v.period;if(p&&(Number.isInteger(p.days)&&p.days>=1&&p.days<=93||p.days===0&&validDate(p.from)&&validDate(p.to)&&p.to>=p.from&&Date.parse(p.to)-Date.parse(p.from)<=92*86400000))cleaningPeriod=p;cleaningRooms=v.rooms===true;cleaningTotals=v.totals!==false;}}catch{}
 function saveCleaning(){try{localStorage.setItem(cleaningKey,JSON.stringify({version:1,period:cleaningPeriod,rooms:cleaningRooms,totals:cleaningTotals}));}catch{}}
 function cleaningRange(){return {basis:'departure',...periodRange(cleaningPeriod),statuses:['new','confirmed']};}
 function cleaningLabels(){const r=cleaningRange();$('cleaningPeriodButton').textContent=(cleaningPeriod.days?(cleaningPeriod.days===1?'오늘':cleaningPeriod.days+'일'):'기간설정')+' ⌄';$('cleaningRangeLabel').textContent=r.from+' ~ '+r.to;$('cleaningShowRooms').checked=cleaningRooms;$('cleaningShowTotals').checked=cleaningTotals;$('cleaningDisplayButton').textContent='표시 '+(1+Number(cleaningRooms)+Number(cleaningTotals))+' ⌄';document.querySelectorAll('[data-cleaning-days]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.cleaningDays)===cleaningPeriod.days)));}
 function cleaningUnit(b){
  const cfg=settingsCache.get(b.property_id),rooms=roomInventory(cfg),room=rooms.find(r=>String(r.id)===String(b.data?.roomId)),raw=b.data?.unitId,valid=Number.isSafeInteger(Number(raw))&&Number(raw)>0;
  const sole=(room?.units||[]).length===1&&roomQuantity(room)===1?room.units[0]:null,unit=(room?.units||[]).find(u=>valid&&String(u.id)===String(raw))||(!valid?sole:null),unitId=valid?String(raw):unit?String(unit.id):null,roomId=b.data?.roomId;
  const assigned=!!unitId&&!!roomId,key=assigned?'unit:'+roomId+':'+unitId:'unassigned:'+b.id;
  return {key,assigned,name:unit?.name||b.room_name||(unitId?'유닛 '+unitId:'객실 미배정'),type:room?.name||'',unitId,booking:b.id};
 }
 const arrivalCache=new Map(),arrivalLoads=new Map(),arrivalTimers=new Map(),arrivalRevealed=new Set();
 const arrivalKey=(property,day)=>String(property)+':'+day;
 function arrivalTimeLabel(value){if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(value||''))return '';const [h,m]=value.split(':');return Number(h)+'시'+(m==='00'?'':Number(m)+'분');}
 function selectedArrivalKey(){return cleaningSelection?arrivalKey(cleaningSelection.property,cleaningSelection.day):'';}
 function renderArrivalLabels(){
  const entry=arrivalCache.get(selectedArrivalKey()),visible=!!entry?.checked_at||entry?.status==='running'||arrivalRevealed.has(selectedArrivalKey())||(cleaningSelection?.day>=today()&&cleaningSelection?.day<=new Date(Date.parse(today()+'T12:00:00Z')+2*86400000).toISOString().slice(0,10)),items=new Map((entry?.items||[]).map(i=>[i.room_key,i]));for(const el of $('cleaningList').querySelectorAll('[data-arrival-key]')){const item=items.get(el.dataset.arrivalKey),from=arrivalTimeLabel(item?.time_from),to=arrivalTimeLabel(item?.time_to);el.hidden=!visible;el.textContent=!visible?'':item?.state==='no_checkin'?'체크인없음':item?.state==='known'&&from?'도착예상 '+from+(to&&to!==from?'~'+to:''):'도착예상 -';el.classList.toggle('arrival-known',item?.state==='known'&&!!from);}
  const button=$('arrivalEstimatesButton');if(button){button.disabled=entry?.status==='running';button.textContent=entry?.status==='running'?'확인 중…':'업데이트';}
  const updated=$('arrivalUpdatedAt');if(updated)updated.textContent='예상도착시간 업데이트 : '+(entry?.status==='failed'?'업데이트 실패'+(entry.checked_at?' · '+time(entry.checked_at):''):entry?.checked_at?time(entry.checked_at):!entry?'불러오는 중…':entry.status==='running'?'분석 중…':'아직 업데이트 없음');
  const state=$('arrivalEstimateState');if(state)state.textContent=entry?.status==='running'?'대화·예약 메모를 확인하고 있습니다.':entry?.error||'';
 }
 async function arrivalRequest(action,property,day){if(action==='read'&&window.omgSupabase?.rpc){const {data,error}=await omgSupabase.rpc('get_cleaning_arrivals',{p_access_token:session.accessToken,p_property_id:property,p_day:day});if(error||!data?.ok)throw Error(error?.message||data?.message||'저장된 도착예상을 불러오지 못했습니다.');return data;}let r;try{r=await fetch(OMG_SUPABASE.url+'/functions/v1/online-arrivals',{method:'POST',headers:{apikey:OMG_SUPABASE.publishableKey,'Content-Type':'application/json'},body:JSON.stringify({action,access_token:session.accessToken,data:{property_id:property,day}}),signal:AbortSignal.timeout(20000)});}catch{throw Error('도착예상 연결을 확인해주세요.');}const v=await r.json();if(!r.ok||!v.ok)throw Error(v.message||'도착예상을 확인하지 못했습니다.');return v;}
 function stopArrivalPolling(){for(const timer of arrivalTimers.values())clearTimeout(timer);arrivalTimers.clear();}
 addEventListener('pagehide',stopArrivalPolling);
 async function loadArrivalSelection(force=false,attempt=0){
  if(view!=='cleaning'||!cleaningSelection)return;const {property,day}=cleaningSelection,key=arrivalKey(property,day),cached=arrivalCache.get(key);if(!force&&cached&&cached.status!=='running'&&Date.now()-cached.loadedAt<10000){renderArrivalLabels();return;}if(arrivalLoads.has(key))return arrivalLoads.get(key);
  const promise=(async()=>{try{const v=await arrivalRequest('read',property,day);arrivalCache.set(key,{...v,loadedAt:Date.now()});if(view==='cleaning'&&selectedArrivalKey()===key){renderArrivalLabels();if(v.status==='running'&&attempt<90){clearTimeout(arrivalTimers.get(key));arrivalTimers.set(key,setTimeout(()=>{arrivalTimers.delete(key);if(view==='cleaning'&&selectedArrivalKey()===key)loadArrivalSelection(true,attempt+1);},2000));}}}catch(e){arrivalCache.set(key,{...(arrivalCache.get(key)||{}),status:'failed',error:e.message,loadedAt:Date.now()});if(view==='cleaning'&&selectedArrivalKey()===key)renderArrivalLabels();}finally{arrivalLoads.delete(key);}})();arrivalLoads.set(key,promise);return promise;
 }
 async function startArrivalEstimates(){
  if(!cleaningSelection)return;const {property,day}=cleaningSelection,key=arrivalKey(property,day);arrivalRevealed.add(key);arrivalCache.set(key,{...(arrivalCache.get(key)||{}),status:'running',error:null});renderArrivalLabels();
  try{await arrivalRequest('start',property,day);if(view==='cleaning'&&selectedArrivalKey()===key){await arrivalLoads.get(key);await loadArrivalSelection(true);}}
  catch(e){arrivalCache.set(key,{...(arrivalCache.get(key)||{}),status:'failed',error:e.message});if(view==='cleaning'&&selectedArrivalKey()===key)renderArrivalLabels();}
 }
 function fitCleaningNames(){for(const el of $('cleaningList').querySelectorAll('.cleaning-matrix-name')){el.classList.remove('wrap');el.style.fontSize='12px';if(!el.clientWidth)continue;let size=12;while(size>9&&el.scrollWidth>el.clientWidth){size-=.5;el.style.fontSize=size+'px';}if(el.scrollWidth>el.clientWidth)el.classList.add('wrap');}}
 addEventListener('resize',()=>{if(view==='cleaning')fitCleaningNames();},{passive:true});
 function renderCleaning(v){
  cleaningRows=v;cleaningLabels();const r=cleaningRange(),days=new Map(),list=$('cleaningList');
  for(let t=Date.parse(r.from+'T12:00:00Z');t<=Date.parse(r.to+'T12:00:00Z');t+=86400000)days.set(new Date(t).toISOString().slice(0,10),new Map(selectedProperties.map(id=>[id,new Map()])));
  for(const b of v.bookings||[]){if(!['new','confirmed'].includes(b.status)||!days.has(b.departure)||!days.get(b.departure).has(b.property_id))continue;const u=cleaningUnit(b);days.get(b.departure).get(b.property_id).set(u.key,u);}
  let total=0,unknown=0;const totals=new Map();for(const [day,groups]of days){let count=0;for(const m of groups.values()){count+=m.size;unknown+=[...m.values()].filter(u=>!u.assigned).length;}totals.set(day,count);total+=count;}
  const dates=[...days.keys()];cleaningPage=Math.min(Math.max(0,cleaningPage),Math.max(0,Math.ceil(dates.length/7)-1));const visible=dates.slice(cleaningPage*7,cleaningPage*7+7);
  if(!cleaningSelection||!visible.includes(cleaningSelection.day)||!selectedProperties.includes(cleaningSelection.property))cleaningSelection=selectedProperties.length?{day:visible[0],property:selectedProperties.includes(cleaningSelection?.property)?cleaningSelection.property:selectedProperties[0]}:null;
  const weekday=day=>['일','월','화','수','목','금','토'][new Date(day+'T12:00:00Z').getUTCDay()],units=(day,property)=>[...days.get(day).get(property).values()].sort((a,b)=>a.name.localeCompare(b.name,'ko',{numeric:true}));
  list.innerHTML=selectedProperties.length?`${dates.length>7?`<nav class="cleaning-week-nav" aria-label="청소 일정 날짜 이동"><button type="button" data-cleaning-page="${cleaningPage-1}" ${cleaningPage===0?'disabled':''} aria-label="이전 7일">‹</button><span>${escape(shortDate(visible[0])+' ~ '+shortDate(visible.at(-1)))}</span><button type="button" data-cleaning-page="${cleaningPage+1}" ${cleaningPage>=Math.ceil(dates.length/7)-1?'disabled':''} aria-label="다음 7일">›</button></nav>`:''}<div class="cleaning-matrix-wrap"><table class="cleaning-matrix" aria-label="날짜와 지점별 청소 개수"><colgroup><col class="cleaning-name-column">${visible.map(()=>'<col>').join('')}</colgroup><thead><tr><th scope="col">지점</th>${visible.map(day=>`<th scope="col" class="${day===today()?'is-today':''}" title="${escape(day)}${day===today()?' 오늘':''}"><span>${weekday(day)}</span><strong>${Number(day.slice(-2))}</strong></th>`).join('')}</tr></thead><tbody>${selectedProperties.map(property=>`<tr><th scope="row"><span class="cleaning-matrix-name">${escape(branchName(property))}</span></th>${visible.map(day=>{const rows=units(day,property),selected=cleaningSelection.day===day&&cleaningSelection.property===property;return `<td class="${day===today()?'is-today':''}"><button type="button" class="cleaning-cell ${rows.length?'':'is-zero'}" data-cleaning-day="${escape(day)}" data-cleaning-property="${escape(property)}" aria-pressed="${selected}" aria-label="${escape(day+' '+branchName(property)+' 청소 '+rows.length+'개 · 객실 보기')}">${rows.length}</button>${cleaningRooms&&rows.length?'<span class="cleaning-cell-rooms">'+escape(rows.map(u=>u.name).join(' · '))+'</span>':''}</td>`;}).join('')}</tr>`).join('')}${cleaningTotals?`<tr class="cleaning-total-row"><th scope="row">합계</th>${visible.map(day=>`<td class="${day===today()?'is-today':''}">${totals.get(day)}</td>`).join('')}</tr>`:''}</tbody></table></div><section class="cleaning-selection" aria-label="선택한 일정의 객실"><div class="cleaning-selection-heading"><strong>${escape(shortDate(cleaningSelection.day)+' ('+weekday(cleaningSelection.day)+') · '+branchName(cleaningSelection.property))}</strong><div class="cleaning-selection-tools"><span>청소 ${units(cleaningSelection.day,cleaningSelection.property).length}개</span></div></div><p id="arrivalEstimateState" role="status"></p><div class="cleaning-room-list">${units(cleaningSelection.day,cleaningSelection.property).length?units(cleaningSelection.day,cleaningSelection.property).map(u=>`<div class="cleaning-room-chip"><strong>${escape(u.name)}</strong>${u.type||!u.assigned?'<small>'+escape([u.type,!u.assigned?'배정 확인 · 예약 #'+u.booking:''].filter(Boolean).join(' · '))+'</small>':''}<small class="arrival-label" data-arrival-key="${escape(u.key)}" hidden></small></div>`).join(''):'<p class="note">체크아웃 청소가 없습니다.</p>'}</div><div class="arrival-update-footer"><span id="arrivalUpdatedAt">예상도착시간 업데이트 : 불러오는 중…</span><button id="arrivalEstimatesButton" type="button" aria-label="선택한 날짜 예상도착시간 지금 업데이트">업데이트</button></div></section>`:'<div class="empty">조회할 지점을 선택해주세요.</div>';
  for(const button of list.querySelectorAll('[data-cleaning-day]'))button.onclick=()=>{cleaningSelection={day:button.dataset.cleaningDay,property:button.dataset.cleaningProperty};renderCleaning(cleaningRows);list.querySelector('[data-cleaning-day="'+cleaningSelection.day+'"][data-cleaning-property="'+cleaningSelection.property+'"]')?.focus({preventScroll:true});loadArrivalSelection();};
  for(const button of list.querySelectorAll('[data-cleaning-page]'))button.onclick=()=>{cleaningPage=Number(button.dataset.cleaningPage);renderCleaning(cleaningRows);loadArrivalSelection();};
  if(isStaff)$('arrivalEstimatesButton')?.remove();else if($('arrivalEstimatesButton'))$('arrivalEstimatesButton').onclick=startArrivalEstimates;renderArrivalLabels();
  $('cleaningTotal').textContent='청소 '+total+'개';$('cleaningFreshness').textContent=[v.synced_at?'최근 동기화 '+time(v.synced_at):'저장된 체크아웃 기준',unknown?'배정 확인 '+unknown+'건 포함':'',...(v.warnings||[])].filter(Boolean).join(' · ');fitCleaningNames();requestAnimationFrame(fitCleaningNames);
 }
 let cleaningDisplayedKey='';
 async function loadCleaning(refresh=false){
  const n=version,query=cleaningRange(),key=JSON.stringify(['cleaning',selectedProperties.slice().sort(),query]);
  const store=window.OMSPageState?.open(session,branches.map(p=>p.id).sort());
  if(cleaningDisplayedKey!==key){cleaningDisplayedKey=key;const saved=store?.read(key);if(saved)renderCleaning(saved);else{$('cleaningTotal').textContent='청소 —';}}
  const v=await collect(refresh?'sync_bookings':'bookings',query);if(n!==version)return;renderCleaning(v);if(!v.warnings?.length)store?.write(key,v);await loadArrivalSelection();
 }
 function initCleaning(){
  const panel=$('periodPanel').cloneNode(true),ids={};for(const el of [panel,...panel.querySelectorAll('[id]')]){ids[el.id]='cleaning'+el.id[0].toUpperCase()+el.id.slice(1);el.id=ids[el.id];}
  for(const el of panel.querySelectorAll('[for],[aria-controls]'))for(const attr of ['for','aria-controls'])if(ids[el.getAttribute(attr)])el.setAttribute(attr,ids[el.getAttribute(attr)]);
  for(const el of panel.querySelectorAll('[data-days]')){el.dataset.cleaningDays=el.dataset.days;delete el.dataset.days;}
  for(const el of panel.querySelectorAll('[data-period-type]')){el.dataset.cleaningPeriodType=el.dataset.periodType;delete el.dataset.periodType;}
  panel.querySelector('.filter-help').textContent='체크아웃 기준 · 오늘부터';$('cleaningPeriodAnchor').append(panel);$('cleaningRelativeDays').max=93;
  const relativeLabel=$('cleaningRelativePeriod').querySelector('label');relativeLabel.firstChild.textContent='오늘 포함 앞으로 며칠';panel.querySelectorAll('.filter-help').forEach((el,i)=>{if(i)el.textContent='체크아웃 날짜로 조회합니다. (최대 93일)';});
  const apply=()=>{cleaningPage=0;cleaningSelection=null;saveCleaning();cleaningLabels();closeFilters();version++;loadCleaning().then(()=>task($('refreshCleaning'),()=>loadCleaning(true))).catch(e=>status(e.message,true));};
  for(const name of ['cleaningPeriod','cleaningDisplay'])$(name+'Button').onclick=()=>{const open=$(name+'Panel').hidden;closeFilters();$(name+'Panel').hidden=!open;$(name+'Button').setAttribute('aria-expanded',String(open));if(name==='cleaningPeriod')$('cleaningMessagePeriodForm').hidden=true;};
  panel.querySelectorAll('[data-cleaning-days]').forEach(b=>b.onclick=()=>{cleaningPeriod={days:Number(b.dataset.cleaningDays),from:'',to:''};apply();});
  let type='relative';const setType=value=>{type=value;$('cleaningRelativePeriod').hidden=value!=='relative';$('cleaningAbsolutePeriod').hidden=value!=='dates';$('cleaningRelativeDays').required=value==='relative';$('cleaningRelativeDays').disabled=value!=='relative';$('cleaningMessageFrom').required=$('cleaningMessageTo').required=value==='dates';$('cleaningMessageFrom').disabled=$('cleaningMessageTo').disabled=value!=='dates';panel.querySelectorAll('[data-cleaning-period-type]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.cleaningPeriodType===value)));};
  panel.querySelectorAll('[data-cleaning-period-type]').forEach(b=>b.onclick=()=>setType(b.dataset.cleaningPeriodType));$('cleaningCustomPeriodButton').onclick=()=>{const r=cleaningRange();$('cleaningMessagePeriodForm').hidden=false;$('cleaningRelativeDays').value=cleaningPeriod.days||7;$('cleaningMessageFrom').value=r.from;$('cleaningMessageTo').value=r.to;setType(cleaningPeriod.days?'relative':'dates');};
  $('cleaningMessagePeriodForm').onsubmit=e=>{e.preventDefault();const days=Number($('cleaningRelativeDays').value),from=$('cleaningMessageFrom').value,to=$('cleaningMessageTo').value;if(type==='relative'&&(!Number.isInteger(days)||days<1||days>93)||type==='dates'&&(!validDate(from)||!validDate(to)||to<from||Date.parse(to)-Date.parse(from)>92*86400000)){status('청소 조회 기간을 최대 93일 이내로 선택해주세요.',true);return;}cleaningPeriod={days:type==='relative'?days:0,from:type==='dates'?from:'',to:type==='dates'?to:''};apply();};
  $('cleaningShowTotals').onchange=()=>{cleaningTotals=$('cleaningShowTotals').checked;saveCleaning();if(cleaningRows)renderCleaning(cleaningRows);};$('cleaningShowRooms').onchange=()=>{cleaningRooms=$('cleaningShowRooms').checked;saveCleaning();if(cleaningRows)renderCleaning(cleaningRows);};$('cleaningDisplayDone').onclick=()=>{closeFilters();$('cleaningDisplayButton').focus();};$('refreshCleaning').onclick=e=>task(e.currentTarget,()=>loadCleaning(true));cleaningLabels();
 }
 function collapseInbox(){openPins.clear();$('inboxList').querySelectorAll('details[open]').forEach(el=>el.open=false);delete $('inboxList').dataset.signature;}
 addEventListener('pagehide',collapseInbox);
 const rejectedDrafts=new Set();
 const stateLabel={generating:'AI 생성 중',draft:'승인 대기',sending:'발송 중',sent:'발송 완료',failed:'실패',uncertain:'결과 확인 필요',rejected:'반려',stale:'새 메시지 · 재검토 필요'};
 function status(text='',error=false){$('status').textContent=text;$('status').className=error?'error':'';}
 function messageSenderLabel(m){if(m.source==='host')return ({ai:'숙소 AI',owner:'숙소 관리자',staff:'숙소 직원',owner_ai:'숙소 관리자 · AI 초안',staff_ai:'숙소 직원 · AI 초안'})[m.sender_kind]||'숙소 미확인';return ({guest:'게스트',system:'시스템',internalNote:'내부 메모'})[m.source]||m.source;}
 function time(v){return v?new Date(v).toLocaleString('ko-KR',{timeZone:settings.timezone||'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'—';}
 function today(){return new Intl.DateTimeFormat('en-CA',{timeZone:settings.timezone||'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
 async function rawCall(action,data={},property=selectedProperty){if(action==='settings'&&(guestMode||isStaff))action='guest_settings';data={...data,...(property?{property_id:property}:{})};let r;try{r=await fetch(OMG_SUPABASE.url+'/functions/v1/beds24',{method:'POST',headers:{apikey:OMG_SUPABASE.publishableKey,'Content-Type':'application/json'},body:JSON.stringify({action,data,access_token:session.accessToken}),signal:AbortSignal.timeout(65000)});}catch{throw Error(action==='send'?'연결이 끊겼습니다. 발송 결과를 대화내역·로그에서 확인해주세요. 같은 메시지를 바로 다시 보내지 마세요.':'연결을 확인하고 다시 시도해주세요.');}const v=await r.json();if(!r.ok||!v.ok)throw Error(v.message||'처리하지 못했습니다.');return v;}
 async function call(action,data={},property=selectedProperty){
  const read=['settings','booking_detail','booking_data','booking_data_count','sync_booking_data','inbox','unread','webhook_logs','peek_thread','bookings','logs','thread','sync_messages','sync_bookings'].includes(action),key=JSON.stringify([action,property,data]);
  if(read&&inFlight.has(key))return inFlight.get(key);
  const pending=rawCall(action,data,property);if(read)inFlight.set(key,pending);
  try{return await pending;}finally{if(read&&inFlight.get(key)===pending)inFlight.delete(key);}
 }
 function messageRange(){const end=messageDays?today():messageTo,start=messageDays?new Date(Date.parse(end+'T12:00:00Z')-(messageDays-1)*86400000).toISOString().slice(0,10):messageFrom;return {message_from:start,message_to:end};}
 function stamp(v,property){if(!v)return '시간 미정';const d=new Date(v);if(!Number.isFinite(d.getTime()))return '시간 미정';const parts=new Intl.DateTimeFormat('en-GB',{timeZone:settingsCache.get(property)?.timezone||settings.timezone||'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(d),get=k=>parts.find(p=>p.type===k)?.value;return get('month')+'.'+get('day')+' '+get('hour')+':'+get('minute');}
 function closeFilters(){for(const name of ['period','status','bookingStatus','stay','bookingPeriod','bookingDataStatus','checkinPeriod','cleaningPeriod','cleaningDisplay']){$(name+'Panel').hidden=true;$(name+'Button').setAttribute('aria-expanded','false');}}
 function initInboxFilters(){
  for(const name of ['period','status','bookingStatus','stay'])$(name+'Button').onclick=()=>{const open=$(name+'Panel').hidden;closeFilters();if(name==='period')$('messagePeriodForm').hidden=true;$(name+'Panel').hidden=!open;$(name+'Button').setAttribute('aria-expanded',String(open));};
  document.addEventListener('click',e=>{if(!e.target.closest('.filter-anchor'))closeFilters();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){const active=['period','status','bookingStatus','stay','bookingPeriod','bookingDataStatus','checkinPeriod','cleaningPeriod','cleaningDisplay'].find(n=>!$(n+'Panel').hidden);closeFilters();if(active)$(active+'Button').focus();}});
  const apply=()=>{savePeriod();version++;periodLabel();closeFilters();loadInbox().catch(e=>status(e.message,true));};
  document.querySelectorAll('[data-days]').forEach(b=>b.onclick=()=>{messageDays=Number(b.dataset.days);apply();});
  const type=value=>{periodType=value;$('relativePeriod').hidden=value!=='relative';$('absolutePeriod').hidden=value!=='dates';$('relativeDays').required=value==='relative';$('messageFrom').required=$('messageTo').required=value==='dates';document.querySelectorAll('[data-period-type]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.periodType===value)));};
  document.querySelectorAll('[data-period-type]').forEach(b=>b.onclick=()=>type(b.dataset.periodType));
  $('customPeriodButton').onclick=()=>{const r=messageRange();$('messagePeriodForm').hidden=false;$('messageFrom').value=r.message_from;$('messageTo').value=r.message_to;$('relativeDays').value=messageDays||7;type(messageDays?'relative':'dates');};
  $('messagePeriodForm').onsubmit=e=>{e.preventDefault();if(periodType==='relative'){const n=Number($('relativeDays').value);if(!Number.isInteger(n)||n<1||n>3650){$('relativeDays').reportValidity();return;}messageDays=n;}else{const from=$('messageFrom').value,to=$('messageTo').value;if(!from||!to||to<from){$('messageTo').setCustomValidity('종료일은 시작일 이후로 선택해주세요.');$('messageTo').reportValidity();return;}$('messageTo').setCustomValidity('');messageDays=0;messageFrom=from;messageTo=to;}apply();};$('messageTo').oninput=()=> $('messageTo').setCustomValidity('');
  for(const name of ['status','bookingStatus','stay'])$(name+'Done').onclick=()=>{closeFilters();$(name+'Button').focus();};
  renderStayFilters();
  for(const [id,key] of [['unreadOnlyButton','unread'],['unrepliedOnlyButton','unreplied']])$(id).onclick=()=>{if(key==='unread')unreadOnly=!unreadOnly;else unrepliedOnly=!unrepliedOnly;$(id).setAttribute('aria-pressed',String(key==='unread'?unreadOnly:unrepliedOnly));saveInboxPreferences();version++;loadInbox().catch(e=>status(e.message,true));};
  document.querySelectorAll('[data-direction]').forEach(b=>b.onclick=()=>{direction=b.dataset.direction;document.querySelectorAll('[data-direction]').forEach(t=>t.setAttribute('aria-pressed',String(t===b)));saveInboxPreferences();version++;loadInbox().catch(e=>status(e.message,true));});document.querySelectorAll('[data-direction]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.direction===direction)));$('unreadOnlyButton').setAttribute('aria-pressed',String(unreadOnly));$('unrepliedOnlyButton').setAttribute('aria-pressed',String(unrepliedOnly));periodLabel();
 }
 function renderStayFilters(){
  $('stayLabel').textContent=selectedStay.size===4?'All':'숙박 '+selectedStay.size;
  $('stayFilters').innerHTML=[['all','All'],...Object.entries(stayOptions)].map(([value,label])=>`<label><input type="checkbox" data-stay="${value}" ${(value==='all'?selectedStay.size===4:selectedStay.has(value))?'checked':''}>${label}</label>`).join('');
  for(const input of $('stayFilters').querySelectorAll('input'))input.onchange=()=>{if(input.dataset.stay==='all'){selectedStay.clear();if(input.checked)Object.keys(stayOptions).forEach(k=>selectedStay.add(k));}else if(input.checked)selectedStay.add(input.dataset.stay);else selectedStay.delete(input.dataset.stay);renderStayFilters();saveInboxPreferences();version++;loadInbox().catch(e=>status(e.message,true));};
 }
 function inboxQuery(){return {statuses:[...selectedStatuses].filter(x=>x!=='qr'),direction,...messageRange(),stay_types:[...selectedStay],unread_only:unreadOnly,unreplied_only:unrepliedOnly,...(inboxSearch.query?{search_field:inboxSearch.field,search_query:inboxSearch.query}:{})};}
 function initInboxSearch(){
  document.querySelector('.heading').insertAdjacentHTML('beforeend','<button id="inboxSearchButton" class="icon-refresh" type="button" aria-label="게스트 메시지 검색" title="검색" aria-haspopup="dialog"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"></circle><path d="m16 16 5 5"></path></svg></button>');
  $('refreshInbox').innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M20 12a8 8 0 1 0-2.3 5.7"></path></svg>';
  const actions=$('inboxActions')||document.createElement('div');if(!actions.id)actions.className='inbox-heading-actions';actions.append($('refreshInbox'),$('inboxSearchButton'));if(!actions.id)document.querySelector('.heading').append(actions);
  $('inboxList').insertAdjacentHTML('beforebegin','<div id="inboxSearchSummary" hidden><span id="inboxSearchLabel" role="status"></span><button id="clearInboxSearch" type="button" aria-label="검색 해제">해제 ×</button></div>');
  document.body.insertAdjacentHTML('beforeend',`<dialog id="inboxSearchDialog" aria-labelledby="inboxSearchTitle"><form id="inboxSearchForm"><div class="inbox-search-heading"><h2 id="inboxSearchTitle">메시지 검색</h2><button id="closeInboxSearch" type="button" aria-label="검색창 닫기">×</button></div><fieldset class="inbox-search-fields"><legend class="inbox-search-sr">검색 대상</legend><label><input type="radio" name="inboxSearchField" value="name" checked><span>이름</span></label><label><input type="radio" name="inboxSearchField" value="content"><span>제목·내용</span></label></fieldset><label for="inboxSearchInput" class="inbox-search-sr">검색어</label><input id="inboxSearchInput" type="search" maxlength="100" placeholder="게스트 이름 입력" autocomplete="off" enterkeyhint="search" required><p class="note">현재 선택한 지점·기간·필터 안에서 검색합니다.</p><button type="submit" class="primary">검색</button></form></dialog>`);
  const dialog=$('inboxSearchDialog'),input=$('inboxSearchInput'),form=$('inboxSearchForm');
  const updatePlaceholder=()=>{input.placeholder=form.elements.inboxSearchField.value==='name'?'게스트 이름 입력':'제목 또는 메시지 내용 입력';};
  const apply=()=>{version++;collapseInbox();$('inboxSearchSummary').hidden=!inboxSearch.query;$('inboxSearchLabel').textContent=(inboxSearch.field==='name'?'이름':'제목·내용')+' · '+inboxSearch.query;$('inboxSearchButton').classList.toggle('search-active',!!inboxSearch.query);$('inboxList').innerHTML='<div class="empty" role="status">검색 중…</div>';$('inboxList').dataset.signature='';const n=version;task(null,async()=>{try{await loadInbox();}catch(e){if(n===version)$('inboxList').innerHTML='<div class="empty">검색 결과를 불러오지 못했습니다. 새로고침으로 다시 시도해주세요.</div>';throw e;}});};
  $('inboxSearchButton').onclick=()=>{closeFilters();form.elements.inboxSearchField.value=inboxSearch.field;input.value=inboxSearch.query;input.setCustomValidity('');updatePlaceholder();dialog.showModal();input.focus();};
  $('closeInboxSearch').onclick=()=>dialog.close();
  dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();dialog.close();}});
  dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});
  form.addEventListener('change',updatePlaceholder);input.oninput=()=>input.setCustomValidity('');
  form.onsubmit=e=>{e.preventDefault();const query=input.value.trim();if(!query){input.setCustomValidity('검색어를 입력해주세요.');input.reportValidity();return;}inboxSearch={field:form.elements.inboxSearchField.value,query};dialog.close();apply();};
  $('clearInboxSearch').onclick=()=>{inboxSearch.query='';apply();};
 }
 function initBookingSearch(){
  const refresh=$('refreshBookingData'),actions=document.createElement('div');actions.className='booking-data-actions';refresh.before(actions);actions.append(refresh);
  refresh.innerHTML=$('refreshInbox').innerHTML;
  actions.insertAdjacentHTML('beforeend','<button id="bookingSearchButton" class="icon-refresh" type="button" aria-label="예약 Data 검색" title="검색" aria-haspopup="dialog"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"></circle><path d="m16 16 5 5"></path></svg></button>');
  $('bookingDataList').insertAdjacentHTML('beforebegin','<div id="bookingSearchSummary" hidden><span id="bookingSearchLabel" role="status"></span><button id="clearBookingSearch" type="button" aria-label="예약 검색 해제">해제 ×</button></div>');
  document.body.insertAdjacentHTML('beforeend',`<dialog id="bookingSearchDialog" aria-labelledby="bookingSearchTitle"><form id="bookingSearchForm"><div class="inbox-search-heading"><h2 id="bookingSearchTitle">예약 검색</h2><button id="closeBookingSearch" type="button" aria-label="예약 검색창 닫기">×</button></div><fieldset class="inbox-search-fields"><legend class="inbox-search-sr">검색 대상</legend>${[['name','이름'],['room','객실번호'],['reference','예약번호']].map(([value,label])=>`<label><input type="radio" name="bookingSearchField" value="${value}" ${value==='name'?'checked':''}><span>${label}</span></label>`).join('')}</fieldset><label for="bookingSearchInput" class="inbox-search-sr">예약 검색어</label><input id="bookingSearchInput" type="search" maxlength="100" placeholder="게스트 이름 입력" autocomplete="off" enterkeyhint="search" required><p class="note">현재 선택한 지점·날짜 기준·기간·예약상태 안에서 검색합니다. 예약번호는 예약사이트·Beds24 번호 모두 가능합니다.</p><button type="submit" class="primary">검색</button></form></dialog>`);
  const dialog=$('bookingSearchDialog'),form=$('bookingSearchForm'),input=$('bookingSearchInput'),labels={name:'이름',room:'객실번호',reference:'예약번호'};
  const placeholder=()=>{input.placeholder={name:'게스트 이름 입력',room:'객실번호 입력',reference:'예약사이트 또는 Beds24 예약번호 입력'}[form.elements.bookingSearchField.value];};
  const apply=()=>{$('bookingSearchSummary').hidden=!bookingSearch.query;$('bookingSearchLabel').textContent=labels[bookingSearch.field]+' · '+bookingSearch.query;$('bookingSearchButton').classList.toggle('search-active',!!bookingSearch.query);if(bookingDataSnapshot?.key===bookingSearchScope())renderBookingData(bookingDataSnapshot.value);else task($('refreshBookingData'),()=>loadBookingData());};
  $('bookingSearchButton').onclick=()=>{closeFilters();form.elements.bookingSearchField.value=bookingSearch.field;input.value=bookingSearch.query;input.setCustomValidity('');placeholder();dialog.showModal();input.focus();};
  $('closeBookingSearch').onclick=()=>dialog.close();
  dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();dialog.close();}});
  dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});
  form.addEventListener('change',placeholder);input.oninput=()=>input.setCustomValidity('');
  form.onsubmit=e=>{e.preventDefault();const query=input.value.trim();if(!query){input.setCustomValidity('검색어를 입력해주세요.');input.reportValidity();return;}bookingSearch={field:form.elements.bookingSearchField.value,query};dialog.close();apply();};
  $('clearBookingSearch').onclick=()=>{bookingSearch.query='';apply();};
 }
 function bookingSearchScope(){return JSON.stringify([selectedProperties,bookingRange()]);}
 function matchesBookingSearch(b){
  const normalize=v=>String(v??'').normalize('NFKC').toLocaleLowerCase().replace(/\s+/g,' ').trim(),query=normalize(bookingSearch.query);if(!query)return true;
  const values=bookingSearch.field==='name'?[b.guest_name]:bookingSearch.field==='room'?[b.room_name]:[b.id,b.data?.apiReference,b.data?.reference];
  return values.some(value=>normalize(value).includes(query));
 }
 function replyMarker(){return '<span class="inbox-replied" role="img" aria-label="회신불필요" title="회신불필요"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5 3 11l6 6M3 11h10a7 7 0 0 1 7 7v1"/></svg></span>';}
 function pinOpen(t,el){if((unreadOnly||unrepliedOnly)&&el.isConnected&&el.open)openPins.set(rowKey(t),{...t});}
 function recordReply(t,el){t.replied=false;t.needs_reply=true;t.reply_review_state='pending';pinOpen(t,el);el.querySelector('.inbox-replied')?.remove();delete $('inboxList').dataset.signature;}
 async function markInboxRead(t,el){
  const key=rowKey(t);if(reading.has(key)||Number(t.unread||0)===0||t.source!=='guest')return;reading.add(key);
  try{await call('read_message',{message_id:t.message_id},t.property_id);t.unread=0;pinOpen(t,el);el.querySelector('.inbox-preview-row .badge')?.remove();
   for(const [cacheKey,value] of resultCache){const [property,action]=JSON.parse(cacheKey);if(action==='inbox'&&property===t.property_id)for(const row of value.threads||[])if(row.booking_id===t.booking_id&&row.message_id===t.message_id)row.unread=0;}
   delete $('inboxList').dataset.signature;window.dispatchEvent(new Event('omg:messages-changed'));if(view==='inbox')await loadInbox();
  }catch(e){status('읽음 상태를 저장하지 못했습니다. '+e.message,true);}finally{reading.delete(key);}
 }
 async function task(button,fn){if(button?.disabled)return;const locksBranch=!['searchButton','refreshBookings','refreshInbox','refreshThread','refreshLogs','refreshBookingData','refreshCleaning','searchBookingData','webhookLogsButton'].includes(button?.id);if(locksBranch){taskCount++;lockPicker(true);}const taskVersion=version,text=button?.textContent;if(button){button.disabled=true;button.setAttribute('aria-busy','true');if(!button.classList.contains('icon-refresh'))button.textContent='처리 중…';}try{await fn();}catch(e){if(taskVersion===version)status(e.message,true);}finally{if(button){button.disabled=false;button.removeAttribute('aria-busy');if(!button.classList.contains('icon-refresh'))button.textContent=text;}if(locksBranch)taskCount--;lockPicker(switching||taskCount>0);}}
 function updateSettings(v){settings=v;const aiLink=$('onlineAISettingsLink');if(aiLink)aiLink.href='guest-ai-settings.html?property_id='+encodeURIComponent(v.property_id);renderBookingAlert(v);renderMessageAlertSettings(v);$('webhookLogs').hidden=true;$('webhookLogsButton').setAttribute('aria-expanded','false');renderTranslationSettings(v);selectedProperty=v.property_id;settingsCache.set(v.property_id,v);branches=v.branches||[{id:v.property_id,name:v.property_name}];restoreInboxProperties(v.property_id);$('propertyBedsSettingsLink').href='owner-settings.html?property_id='+encodeURIComponent(v.property_id)+'#propertyLodgingInfo';$('webhookProperty').textContent=v.property_name;$('connectionLabel').textContent=v.beds_property_id?'Beds24 연결됨 · '+v.beds_name:v.connected?'숙소 선택 필요':'Beds24 연결 전';$('lastSync').textContent=v.synced_at?'최근 동기화 '+time(v.synced_at):'';$('aiMode').value=v.ai_mode;$('dataCount').textContent=`현재 지점 안내 DATA ${v.data_count||0}개`;$('webhookUrl').value=v.beds_property_id?OMG_SUPABASE.url+'/functions/v1/beds24/webhook?property='+v.property_id+'&key='+v.webhook_key:'';$('copyWebhook').disabled=!v.beds_property_id;$('webhookStatus').textContent=v.webhook_at?'최근 수신 '+time(v.webhook_at):v.beds_property_id?'아직 수신된 웹훅이 없습니다. Beds24 등록 후 실제 수신을 확인하세요.':'Property 설정 → 숙소 정보에서 Beds24 숙소를 연결하면 주소가 표시됩니다.';formPickers.forEach(p=>p.refresh());mountPropertyPicker();}
 function threadURL(id,property,from=view){return '#thread/'+encodeURIComponent(id)+'?property='+encodeURIComponent(property||selectedProperty)+'&from='+encodeURIComponent(['checkin','today','search','logs','booking-data'].includes(from)?(['today','search'].includes(from)?'checkin':from):'inbox');}
 function rowKey(row){return String(row.property_id||selectedProperty)+':'+String(row.id??row.booking_id);}
 function renderBookings(v,refresh=false){
  bookingRows=v;const rows=(v.bookings||[]).filter(b=>selectedStatuses.has(b.status||'unknown')).sort((a,b)=>(checkinSort==='branch'?String(a.property_name||branchName(a.property_id)).localeCompare(String(b.property_name||branchName(b.property_id)),'ko',{numeric:true}):0)||((Date.parse(b.booked_at)||0)-(Date.parse(a.booked_at)||0))||Number(b.id)-Number(a.id)||String(a.property_id).localeCompare(String(b.property_id))),list=$('bookingList'),opened=new Set([...list.querySelectorAll('details[open]')].map(x=>x.dataset.booking));
  $('bookingCount').textContent=`예약 ${rows.length}건`;
  $('bookingFreshness').textContent=[v.synced_at?'최근 동기화 '+time(v.synced_at):'아직 동기화된 정보가 없습니다.',...(v.warnings||[])].join(' · ');
  const signature=reservationListSignature(rows);if(!refresh&&list.dataset.reservationSignature===signature)return;clearReservationListControls(list);list.dataset.reservationSignature=signature;
  list.innerHTML=rows.length?rows.map(b=>{
   const name=b.guest_name||'이름 미등록',channel=b.channel||'직접 예약',property=b.property_name||branchName(b.property_id),dates=shortDate(b.arrival)+'–'+shortDate(b.departure),key=rowKey(b);
   return `<details class="booking-item" data-booking="${escape(key)}" ${opened.has(key)?'open':''}><summary aria-label="${escape(name+' · '+channel+' · '+(b.arrival||'미정')+' ~ '+(b.departure||'미정')+' · '+property)}"><span class="booking-name" title="${escape(name)}">${escape(name)}</span><span class="booking-room" title="${escape(b.room_name||'객실 미정')}">${escape(b.room_name||'—')}</span><span class="booking-dates" title="${escape(b.arrival)} ~ ${escape(b.departure)}">${escape(dates)}</span><span class="booking-property" title="${escape(property)}">${escape(Array.from(property).slice(0,3).join(''))}</span>${channelMarkup(b,'checkin')}<span class="inbox-chevron" aria-hidden="true">⌄</span></summary>${reservationDetailsMarkup(b)}</details>`;
  }).join(''):'<div class="empty">이 조건으로 저장된 예약이 없습니다.<br>조회·새로고침으로 Beds24 정보를 확인하세요.</div>';bindChannelButtons(list);bindBookingDetails(list,rows,refresh);
 }
 function range(){return checkinRange();}
 async function loadBookings(refresh=false,refreshDetails=refresh){const n=version,d=range();if(refresh)status('Beds24에서 예약정보를 가져오는 중입니다.');const v=await collect(refresh?'sync_bookings':'bookings',d);if(n!==version)return;renderBookings(v,refreshDetails);if(refresh)status(v.warnings?.length?v.warnings.join('\n'):'예약정보를 갱신했습니다.',!!v.warnings?.length);}
 function renderBookingAlert(v){const cfg=v.same_day_alert||{enabled:true,notify_staff:true,staff_mode:'normal',notify_owner:true,owner_mode:'normal'};$('bookingAlertEnabled').checked=cfg.enabled;$('bookingAlertStaff').checked=cfg.notify_staff;$('bookingAlertOwner').checked=cfg.notify_owner;$('bookingStaffMode').value=cfg.staff_mode;$('bookingOwnerMode').value=cfg.owner_mode;}
 async function loadBookingCount(){const n=version,results=await Promise.allSettled(selectedProperties.map(id=>call('booking_data_count',{},id)));if(n!==version||results.some(r=>r.status==='rejected'))return;$('sameDayBadge').textContent=results.reduce((sum,r)=>sum+Number(r.value.count||0),0);}
 function bookingPriceLabel(b){
  const amount=b.data?.price,currency=b.data?.currency;
  if(typeof amount!=='number'||!Number.isFinite(amount)||amount<0)return '금액 미제공';
  const number=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:2}).format(amount);
  if(currency==='KRW')return number+'원';
  if(typeof currency==='string'&&/^[A-Z]{3}$/.test(currency))return new Intl.NumberFormat('ko-KR',{style:'currency',currency,currencyDisplay:'code'}).format(amount);
  return number+' (통화 미확인)';
 }
 const pinLabels={scheduled:'발송 예정',sent:'발송 완료',unsent:'미발송',failed:'발송 실패',unknown:'확인 필요',resend:'재발송 필요',excluded:'발송 제외'};
 const pinBadges={scheduled:'예정',sent:'완료',unsent:'미발송',failed:'실패',unknown:'확인',resend:'재발송',excluded:'—'};
 function pinLabel(v){return pinLabels[v?.state]||'확인 필요';}
 const bookingVersion=b=>JSON.stringify(['icons-v2',b.arrival,b.departure,b.status,b.room_name,b.data?.price,b.data?.apiReference,b.pin_delivery?.configured,b.pin_delivery?.state,b.pin_delivery?.sent_at]);
 async function getReservationDetail(b,force=false){
  const load=async()=>{const v=await call('booking_detail',{booking_id:b.id,...(force?{refresh:true}:{})},b.property_id);if(!v.detail)throw Error('예약 상세정보를 불러오지 못했습니다.');return v.detail;};
  const cached=bookingDetails.get(rowKey(b));
  const detail=window.OMSBookingCache?await OMSBookingCache.read({token:session.accessToken,kind:'detail',id:rowKey(b),version:bookingVersion(b),force,load}):!force&&cached&&cached.version===bookingVersion(b)&&Date.now()-cached.at<300000?cached.detail:await load();
  bookingDetails.set(rowKey(b),{at:Date.now(),version:bookingVersion(b),detail});return detail;
 }
 async function saveReservationIcons(b,detail,value){
  Object.assign(detail,{icon_presets:value.icon_presets,selected:value.selected,icon_codes:value.icon_codes,using_default_presets:value.using_default_presets});
  bookingDetails.set(rowKey(b),{at:Date.now(),version:bookingVersion(b),detail});
  await window.OMSBookingCache?.save({token:session.accessToken,kind:'detail',id:rowKey(b),version:bookingVersion(b),ttl:300000,value:detail});
 }
 async function reservationControl(b,action='get',data={},force=false){
  const request=async()=>{const {data:value,error}=await omgSupabase.rpc('guest_booking_controls',{p_access_token:session.accessToken,p_property_id:b.property_id,p_booking_id:b.id,p_action:action,p_data:data});if(error||!value?.ok)throw Error(error?.message||value?.message||'예약별 설정을 확인하지 못했습니다.');return value;};
  if(!window.OMSBookingCache)return request();const context={token:session.accessToken,kind:'controls',id:rowKey(b),version:bookingVersion(b),ttl:30000};
  if(action==='get')return OMSBookingCache.read({...context,force,load:request});
  const value=await request();await OMSBookingCache.save({...context,value});return value;
 }
 function mountReservationControls(host,b,editable=false){if(!window.OMSBookingControls||!host)return null;return OMSBookingControls.mount(host,{editable,detail:bookingDetails.get(rowKey(b))?.detail||{},read:force=>reservationControl(b,'get',{},force),write:(action,data)=>reservationControl(b,action,data),watch:(topic,onChange,onStatus)=>{if(!omgSupabase.channel)return null;const channel=omgSupabase.channel(topic,{config:{private:false}}).on('broadcast',{event:'changed'},onChange).subscribe(status=>onStatus(status==='SUBSCRIBED'));return ()=>{omgSupabase.removeChannel(channel);};}});}
 let reservationPanelSequence=0;
 const reservationListControls=new WeakMap();
 function clearReservationListControls(list){for(const item of list.querySelectorAll('details[data-booking]')){reservationListControls.get(item)?.destroy();reservationListControls.delete(item);}}
 function reservationListLifecycle(list,action){for(const item of list.querySelectorAll('details[data-booking]'))reservationListControls.get(item)?.[action]();}
 const reservationListSignature=rows=>JSON.stringify(rows.map(b=>[rowKey(b),bookingVersion(b),b.guest_name,b.property_name,b.channel,b.booked_at,b.same_day,b.next_day,b.cancellation_observed_at,b.data?.currency,b.data?.numAdult,b.data?.numChild,b.data?.arrivalTime]));
 function reservationTabsMarkup(b,{prefix='reservation',active='lock',actions=''}={}){
  const channel=bookingChannel(b.channel),stayDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||'')?v.replaceAll('-','.'):v||'미정';
  return `<div class="reservation-tabs" role="tablist" aria-label="예약 상세">${[['Info','예약정보','info'],['Lock','도어락·AI','lock']].map(([id,label,key])=>`<button type="button" id="${prefix}${id}Tab" role="tab" data-reservation-tab="${key}" aria-selected="${active===key}" aria-controls="${prefix}${id}Panel" tabindex="${active===key?0:-1}">${label}</button>`).join('')}</div><section id="${prefix}InfoPanel" class="reservation-panel" role="tabpanel" aria-labelledby="${prefix}InfoTab" ${active==='info'?'':'hidden'}><p class="booking-site-row"><span>예약사이트</span><strong>${channel.icon?`<img src="assets/booking-channels/${channel.icon}.svg" alt="" width="18" height="18">`:''}${escape(channel.full||channel.name)}</strong><span class="status-tag">${escape(reservationStates[b.status]||'미확인')}</span></p><p class="booking-full-dates"><span>체크인 <time datetime="${escape(b.arrival||'')}" title="${escape(b.arrival||'미정')}">${escape(stayDate(b.arrival))}</time></span><span aria-hidden="true">→</span><span>체크아웃 <time datetime="${escape(b.departure||'')}" title="${escape(b.departure||'미정')}">${escape(stayDate(b.departure))}</time></span></p>${b.status==='cancelled'?`<p class="booking-cancellation-date">취소 확인일 · ${b.cancellation_observed_at?escape(time(b.cancellation_observed_at))+' (OMS 확인 기준)':'미확인'}</p>`:''}<div class="booking-contact-details">${bookingDetailMarkup(b)}</div>${b.data?.arrivalTime?'<p class="booking-arrival-time">도착 예정 '+escape(b.data.arrivalTime)+'</p>':''}</section><section id="${prefix}LockPanel" class="reservation-panel reservation-lock-panel" role="tabpanel" aria-labelledby="${prefix}LockTab" ${active==='lock'?'':'hidden'}><div class="booking-controls"></div></section>${actions}<p class="reservation-load-state" role="status"></p>`;
 }
 function bindReservationTabs(host,onChange){
  const tabs=[...host.querySelectorAll('[role=tab]')];const activate=tab=>{for(const t of tabs){const on=t===tab;t.setAttribute('aria-selected',String(on));t.tabIndex=on?0:-1;host.querySelector('#'+t.getAttribute('aria-controls')).hidden=!on;}onChange(tab.dataset.reservationTab);};
  tabs.forEach((tab,i)=>{tab.onclick=()=>activate(tab);tab.onkeydown=e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();const target=tabs[e.key==='Home'?0:e.key==='End'?1:1-i];activate(target);target.focus();}};});
 }
 let expandedBookingKey='',threadDetailLoading=false,threadDetailRequest=0,threadControls=null;
 function threadReservation(b,refresh=false){
  const item=$('threadReservation');if(!item)return;const host=item.querySelector('.thread-reservation-body'),key=rowKey(b);
  if(expandedBookingKey!==key){threadControls?.destroy();threadControls=null;expandedBookingKey=key;threadDetailRequest++;threadDetailLoading=false;item.open=false;host.hidden=true;host.replaceChildren();delete host.dataset.booking;}
  async function load(force=false){
   if(!item.open||threadDetailLoading)return;host.hidden=false;
   if(host.dataset.booking!==key){
    host.innerHTML=reservationTabsMarkup(b);
    host.dataset.booking=key;threadControls=mountReservationControls(host.querySelector('.booking-controls'),b,true);
    bindReservationTabs(host,tab=>{if(tab==='lock')threadControls?.show();else threadControls?.hide();});
   }else if(!force&&host.dataset.version===bookingVersion(b)){bindReplyStatus(host,b);threadControls?.show();return;}
   threadDetailLoading=true;const request=++threadDetailRequest;host.querySelector('.reservation-load-state').textContent='예약 상세정보 확인 중…';
   try{const detail=await getReservationDetail(b,force);if(request!==threadDetailRequest||expandedBookingKey!==key)return;host.dataset.version=bookingVersion(b);host.querySelector('.booking-contact-details').innerHTML=bookingDetailMarkup(b,detail);bindReplyStatus(host,b);window.OMSBookingAnnotations?.bind(host.querySelector('.booking-contact-details'),b,{call,editable:!isStaff,detail,onChange:value=>saveReservationIcons(b,detail,value)});host.querySelector('.reservation-load-state').textContent='';item.querySelector('.reservation-summary-price').textContent=bookingPriceLabel({data:{...b.data,...detail}});threadControls?.setDetail(detail);if(force)threadControls?.refresh(true);
    const history=host.querySelector('.pin-history');if(history)history.onclick=()=>showPinHistory(b,detail);
   }catch(e){if(request===threadDetailRequest){const note=host.querySelector('.reservation-load-state');note.innerHTML=escape(e.message)+' <button type="button" class="text-link">다시 확인</button>';note.querySelector('button').onclick=()=>load(true);}}
   finally{if(request===threadDetailRequest)threadDetailLoading=false;}
  }
  item.ontoggle=()=>{host.hidden=!item.open;if(item.open)load();else threadControls?.hide();};if(item.open)bindReplyStatus(host,b);if(item.open&&(refresh||!host.dataset.booking||host.dataset.version!==bookingVersion(b)))load(refresh);
 }
 function bindReplyStatus(host,b){window.OMSReplyStatus?.bind(host,b,{token:session.accessToken,onChange:()=>{delete $('inboxList').dataset.signature;resultCache.clear();window.dispatchEvent(new Event('omg:messages-changed'));}});}
 function bookingDetailMarkup(b,d={}){
  const value=(v,fallback)=>v!==null&&v!==undefined&&String(v).trim()?v:fallback;
  const rawCountry=String(value(d.country,'')).trim();let country=rawCountry||'-';
  if(/^[a-z]{2}$/i.test(rawCountry)){try{country=new Intl.DisplayNames(['ko'],{type:'region'}).of(rawCountry.toUpperCase())+' ('+rawCountry.toUpperCase()+')';}catch{}}
  const tracked=d.pin_delivery||b.pin_delivery;
  const dateTime=v=>v?new Intl.DateTimeFormat('ko-KR',{timeZone:settingsCache.get(b.property_id)?.timezone||settings.timezone||'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(v)):'—';
  const field=window.OMSBookingAnnotations?.field||((label,v,wide=false)=>`<p class="booking-detail-field${wide?' booking-detail-wide':''}"><span>${label} :</span> <strong>${escape(v)}</strong></p>`);
  const deliveryDate=tracked?.state==='sent'?tracked.sent_at:tracked?.state==='scheduled'?tracked.due_at:null;
  const deliveryLabel=tracked?.state==='sent'?'발송일':'발송예정';
  const pin=tracked?.active?`<div class="booking-pin-field"><span>비밀번호 발송 :</span> <button type="button" class="text-link pin-history" title="${escape(pinLabel(tracked))}" aria-label="${escape(pinLabel(tracked))} 이력">${escape(pinBadges[tracked.state]||'확인')}</button>${deliveryDate?`<small>${deliveryLabel} : ${escape(dateTime(deliveryDate))}</small>`:''}</div>`:'<div class="booking-pin-field"><span>비밀번호 발송 :</span><span>—</span></div>';
  return `<div class="booking-reference-block booking-detail-wide"><div class="booking-reference-numbers">${field('예약번호',d.reference||b.data?.apiReference||'-',true)}${field('Beds24 예약번호',d.id||b.id,true)}</div>${window.OMSBookingAnnotations?.iconPicker(b,d)||''}</div>`+pin+(window.OMSReplyStatus?.markup()||'')
   +field('비밀번호',value(d.password,tracked?.configured===false||d.id&&!d.warning?'미설정':'확인 필요'))
   +field('예약일',dateTime(b.booked_at))
   +field('전화번호',value(d.phone,'없음'))+field('모바일',value(d.mobile,'없음'))
   +field('국적',country)+field('인원',`성인 ${b.data?.numAdult??'—'} · 아동 ${b.data?.numChild??'—'}`)
   +(window.OMSBookingAnnotations?.render(b,d,settingsCache.get(b.property_id)?.timezone||settings.timezone||'Asia/Seoul')||'')
   +(d.deleted?'<p class="note booking-detail-wide">Beds24에서 삭제된 다이렉트 예약 · 취소로 반영했습니다.</p>':'')
   +(d.warning?`<p class="error booking-detail-wide">${escape(d.warning)}</p>`:'');
 }
 function reservationDetailsMarkup(b){
  const property=b.property_name||branchName(b.property_id),prefix='listReservation'+(++reservationPanelSequence);
  const actions=`<div class="booking-detail-actions"><a class="text-link" href="${escape(threadURL(b.id,b.property_id))}">게스트 대화 열기 ›</a><button type="button" class="text-link pin-send" ${b.pin_delivery?.active?'':'hidden'}>비밀번호 보내기</button><button type="button" class="text-link pin-external" ${b.pin_delivery?.active?'':'hidden'}>직접 전달 완료</button></div>`;
  return `<div class="booking-data-details reservation-detail-body"><div class="booking-detail-heading reservation-list-heading"><span class="reservation-summary-text"><strong>${escape(property)} · ${escape(b.room_name||'객실 미정')}</strong></span><b class="reservation-summary-price">${escape(bookingPriceLabel(b))}</b></div>${reservationTabsMarkup(b,{prefix,active:'info',actions})}</div>`;
 }
 function showPinHistory(b,d){
  const v=d.pin_delivery||b.pin_delivery||{},dialog=document.createElement('dialog');dialog.className='pin-dialog';
  dialog.innerHTML=`<form method="dialog"><button class="pin-close" aria-label="닫기">×</button></form><strong>비밀번호 ${escape(pinLabel(v))}</strong><p>발송 완료는 예약사이트가 발송을 접수했다는 뜻이며, 게스트의 읽음 여부는 아닙니다.</p>${v.due_at?`<p>예정 ${escape(time(v.due_at))}</p>`:''}<div>${(v.events||[]).map(e=>`<p><b>${escape(({auto:'자동 발송',manual:'직원 발송',external:'직접 전달'})[e.via]||e.via)} · ${escape(({sent:'완료',external:'완료',failed:'실패',uncertain:'결과 확인 필요',sending:'결과 확인 중'})[e.status]||e.status)}</b><br>${escape(time(e.updated_at))} · ${escape(e.title||'비밀번호 안내')}${e.language?' · '+escape(e.language):''}${e.actor?' · '+escape(e.actor):''}${e.error?'<br>'+escape(e.error):''}</p>`).join('')||'<p>확인 가능한 비밀번호 전달 기록이 없습니다. 외부에서 전달했다면 직접 전달 완료를 눌러 기록해주세요.</p>'}</div>`;
  document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();
 }
 function bindBookingDetails(list,rows,refresh){
  for(const item of list.querySelectorAll('details[data-booking]')){
   const b=rows.find(x=>rowKey(x)===item.dataset.booking),key=rowKey(b),host=item.querySelector('.booking-contact-details'),body=item.querySelector('.reservation-detail-body');let loading=false,controls=null,forceDetail=refresh;
   const showControls=()=>{if(!item.open||body.querySelector('[data-reservation-tab=lock]').getAttribute('aria-selected')!=='true')return;controls=controls||mountReservationControls(body.querySelector('.booking-controls'),b,true);if(controls){reservationListControls.set(item,controls);controls.show();}};
   bindReservationTabs(body,tab=>{if(tab==='lock')showControls();else controls?.hide();});
   if(forceDetail)bookingDetails.delete(key);
   const show=detail=>{if(detail.status){b.status=detail.status;b.data={...b.data,status:detail.status};for(const [cacheKey,value] of resultCache){const [property]=JSON.parse(cacheKey);if(property===b.property_id)for(const row of value.bookings||[])if(String(row.id)===String(b.id)){row.status=detail.status;row.data={...row.data,status:detail.status};}}item.querySelector('.status-tag').textContent=reservationStates[detail.status]||'미확인';if(detail.status==='cancelled'){let flag=item.querySelector('summary .booking-day-tag');if(!flag){flag=document.createElement('span');item.querySelector('summary').prepend(flag);}flag.className='booking-day-tag cancelled';flag.textContent='취소';}if(detail.status==='black'){controls?.destroy();item.remove();return;}}host.innerHTML=bookingDetailMarkup(b,detail);bindReplyStatus(host,b);window.OMSBookingAnnotations?.bind(host,b,{call,editable:!isStaff,detail,onChange:value=>saveReservationIcons(b,detail,value)});controls?.setDetail(detail);const history=host.querySelector('.pin-history');if(history)history.onclick=()=>showPinHistory(b,detail);for(const button of item.querySelectorAll('.pin-send,.pin-external'))button.hidden=!detail.pin_delivery?.active;if(detail.pin_delivery)b.pin_delivery=detail.pin_delivery;if(Object.hasOwn(detail,'price')){const summaryPrice=item.querySelector('.reservation-summary-price');if(summaryPrice)summaryPrice.textContent=bookingPriceLabel({data:detail});}};
   const cached=bookingDetails.get(key);if(cached&&cached.version===bookingVersion(b)&&Date.now()-cached.at<300000)show(cached.detail);
   async function load(){if(!item.open||loading)return;const cached=bookingDetails.get(key);if(cached&&cached.version===bookingVersion(b)&&Date.now()-cached.at<300000){show(cached.detail);return;}
    loading=true;host.innerHTML=bookingDetailMarkup(b)+'<p role="status">예약 상세정보 확인 중…</p>';
    try{const detail=await getReservationDetail(b,forceDetail);forceDetail=false;if(item.isConnected)show(detail);}
    catch(e){if(item.isConnected){host.innerHTML=bookingDetailMarkup(b)+`<p class="error">${escape(e.message)}</p><button type="button" class="text-link booking-detail-retry">다시 확인</button>`;host.querySelector('.booking-detail-retry').onclick=load;}}
    finally{loading=false;}
   }
   const history=host.querySelector('.pin-history');if(history)history.onclick=async()=>{await load();showPinHistory(b,bookingDetails.get(key)?.detail||{});};
   async function deliver(external){
    await load();
    if(!external){
     const dialog=document.createElement('dialog');dialog.className='pin-dialog';
     dialog.innerHTML=`<form method="dialog"><button class="pin-close" aria-label="닫기">×</button></form><strong>비밀번호 안내 보내기</strong><p>${escape(b.guest_name||'게스트')} · ${escape(b.room_name||'객실 미정')}</p><label>자동메시지 양식<select class="pin-template" aria-label="자동메시지 양식"></select></label><label>발송할 양식 미리보기<textarea rows="8" readonly aria-label="발송할 양식 미리보기"></textarea></label><p class="pin-feedback" role="status">등록된 양식을 확인하는 중…</p><button type="button" class="primary pin-confirm" disabled>이 양식으로 발송</button>`;
     document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();
     const select=dialog.querySelector('select'),preview=dialog.querySelector('textarea'),note=dialog.querySelector('.pin-feedback'),send=dialog.querySelector('.pin-confirm');let templates=[];
     try{const result=await call('auto_message_booking_template',{booking_id:b.id,action:'list'},b.property_id);templates=result.templates||[];
      for(const t of templates){const option=document.createElement('option');option.value=t.rule_id;option.textContent=(t.failed?'발송 실패 · ':'')+t.title;select.append(option);}
      const paint=()=>{const t=templates.find(x=>x.rule_id===select.value);preview.value=t?.preview||'';send.disabled=!t||!!t.status&&t.status!=='failed';note.textContent=!t?'등록된 비밀번호 안내 양식이 없습니다. 자동메시지 설정에서 양식을 등록해주세요.':send.disabled?'이미 발송됐거나 처리 중인 양식입니다. 발송 기록을 확인해주세요.':t.warning||'실패한 건은 해당 자동메시지 양식으로 다시 보냅니다. 비밀번호와 예약정보는 발송 직전에 확인합니다.';};select.onchange=paint;paint();
     }catch(e){note.textContent=e.message;}
     send.onclick=async()=>{const t=templates.find(x=>x.rule_id===select.value);if(!t)return;send.disabled=true;select.disabled=true;
      try{const result=await call('auto_message_booking_template',{action:'queue',booking_id:b.id,rule_id:t.rule_id,revision:t.revision,delivery_id:t.delivery_id,retry_count:t.retry_count},b.property_id);
       note.textContent=result.message||'자동메시지 발송을 접수했습니다.';if(result.queued){send.textContent='발송 접수됨';bookingDetails.delete(key);await window.OMSBookingCache?.remove({token:session.accessToken,kind:'detail',id:key});forceDetail=true;await load();}else{send.disabled=false;select.disabled=false;}
      }catch(e){note.textContent=e.message;send.disabled=false;select.disabled=false;}};
     return;
    }
    const d=bookingDetails.get(key)?.detail;if(!d?.password){alert(d?.warning||'비밀번호를 먼저 설정하거나 상세정보를 새로고침해주세요.');return;}
    const dialog=document.createElement('dialog');dialog.className='pin-dialog';dialog.innerHTML=`<form method="dialog"><button class="pin-close" aria-label="닫기">×</button></form><strong>직접 전달 완료</strong><p>${escape(b.guest_name||'게스트')} · ${escape(b.room_name||'객실 미정')} · ${escape(b.arrival)} ~ ${escape(b.departure)}</p><p>예약사이트 앱·전화 등으로 현재 비밀번호를 이미 전달한 경우에만 기록해주세요.</p><p class="pin-feedback" role="status"></p><button type="button" class="primary pin-confirm">전달 완료 기록</button>`;
    document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();const id=crypto.randomUUID();
    dialog.querySelector('.pin-confirm').onclick=async ev=>{ev.target.disabled=true;const note=dialog.querySelector('.pin-feedback');try{
     await call('pin_external',{booking_id:b.id,id,expected_password:d.password},b.property_id);
     bookingDetails.delete(key);await window.OMSBookingCache?.remove({token:session.accessToken,kind:'detail',id:key});forceDetail=true;await load();dialog.close();
    }catch(e){note.textContent=e.message;ev.target.disabled=false;}};
   }
   item.querySelector('.pin-send').onclick=()=>deliver(false);item.querySelector('.pin-external').onclick=()=>deliver(true);
   item.addEventListener('toggle',()=>{if(item.open){load();showControls();}else controls?.hide();});if(item.open)load();
  }
 }
 async function loadBookingData(refresh=false,refreshDetails=refresh){
  const n=version,d=bookingRange();if(!d.from||!d.to||d.to<d.from)throw Error('조회 기간을 확인해주세요.');const v=await collect(refresh?'sync_booking_data':'booking_data',d);if(n!==version)return;
  bookingDataSnapshot={key:bookingSearchScope(),value:v};renderBookingData(v,refreshDetails);await loadBookingCount();
 }
 function renderBookingData(v,refreshDetails=false){
  const list=$('bookingDataList'),opened=new Set([...list.querySelectorAll('details[open]')].map(el=>el.dataset.booking)),params=new URLSearchParams(location.hash.split('?')[1]||'');
  const rows=v.bookings.filter(b=>(cancellationView()?b.status==='cancelled':selectedStatuses.has(b.status||'unknown'))&&matchesBookingSearch(b)).sort((a,b)=>String(bookingFeedValue(b)||'').localeCompare(String(bookingFeedValue(a)||''))||Number(b.id)-Number(a.id));$('bookingDataCount').textContent=(bookingSearch.query?'검색 ':'예약 ')+rows.length+'건';
  const signature=JSON.stringify([reservationListSignature(rows),params.get('booking'),params.get('property'),bookingSearch,bookingRange()]);if(refreshDetails||list.dataset.reservationSignature!==signature){clearReservationListControls(list);list.dataset.reservationSignature=signature;
  list.innerHTML=rows.length?rows.map(b=>{const property=b.property_name||branchName(b.property_id),name=b.guest_name||'이름 미등록',key=rowKey(b),flag=b.status==='cancelled'?'<span class="booking-day-tag cancelled">취소</span>':b.same_day?'<span class="booking-day-tag same-day">당일</span>':b.next_day?'<span class="booking-day-tag next-day">내일</span>':'';return `<details class="booking-data-item" data-booking="${escape(key)}" ${opened.has(key)||params.get('booking')===String(b.id)&&params.get('property')===String(b.property_id)?'open':''}><summary aria-label="${escape(name)} 예약 상세">${flag}<span class="booking-data-name" title="${escape(name)}">${escape(name)}</span><span class="booking-data-booked" title="${escape(bookingFeedTitle(b))}">${escape(bookingFeedDate(b))}</span><span class="booking-data-separator" aria-hidden="true">/</span><span class="booking-data-room" title="${escape(b.room_name||'객실 미정')}">${escape(b.room_name||'—')}</span><span class="booking-data-separator" aria-hidden="true">/</span><span class="booking-data-dates">${escape(shortDate(b.arrival)+'~'+shortDate(b.departure))}</span><span class="booking-data-property" title="${escape(property)}">${escape(Array.from(property).slice(0,3).join(''))}</span>${channelMarkup(b,'bookingdata')}<span class="inbox-chevron" aria-hidden="true">⌄</span></summary>${reservationDetailsMarkup(b)}</details>`;}).join(''):'<div class="empty">'+(bookingSearch.query?'검색 결과가 없습니다. 검색어 또는 조회 필터를 변경해주세요.':'선택한 날짜 기준·기간·예약상태에 해당하는 예약이 없습니다.')+'</div>';bindChannelButtons(list);bindBookingDetails(list,rows,refreshDetails);}
  const range=bookingRange(),rangeLabel=range.from===range.to?range.from.replaceAll('-','.'):[range.from,range.to].map(d=>d.replaceAll('-','.')).join(' ~ ');
  $('bookingDataFreshness').textContent=[cancellationView()?(bookingPeriod.cancellation_date_unknown?'취소일 미확인 · 전체 기간':'취소일 · '+rangeLabel+' · OMS 확인일 기준'):bookingBasisLabels[bookingPeriod.basis]+' · '+rangeLabel,v.warnings.length?v.warnings.join(' · '):v.synced_at?'최근 동기화 '+time(v.synced_at):'저장된 예약 기록'].join(' · ');
 }
 async function maybeSyncBookingData(){const key=JSON.stringify([selectedProperties,bookingRange()]);if(Date.now()-(bookingDataChecked.get(key)||0)<300000)return;bookingDataChecked.set(key,Date.now());await task($('refreshBookingData'),()=>loadBookingData(true,false));}
 function bookingFeedValue(b){return ({booked:b.booked_at,arrival:b.arrival,departure:b.departure,cancelled:b.cancellation_observed_at})[bookingPeriod.basis];}
 function bookingFeedDate(b){const value=bookingFeedValue(b);if(!value)return cancellationView()?'미확인':'—';return shortDate(['arrival','departure'].includes(bookingPeriod.basis)?value:new Intl.DateTimeFormat('en-CA',{timeZone:settingsCache.get(b.property_id)?.timezone||'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value)));}
 function bookingFeedTitle(b){return (cancellationView()?'취소 확인일':bookingBasisLabels[bookingPeriod.basis])+' '+(bookingFeedValue(b)||'미확인');}
 function shortDate(v){const m=String(v||'').match(/^\d{4}-(\d{2})-(\d{2})/);return m?m[1]+'.'+m[2]:'—';}
 function bookingChannel(value){
  const raw=String(value||'').trim(),key=raw.toLowerCase();
  if(/airbnb|에어비/.test(key))return {icon:'airbnb',name:'에어비앤비',full:'Airbnb'};
  if(/booking[. _-]*com|부킹/.test(key))return {icon:'booking',name:'부킹닷컴',full:'Booking.com'};
  if(/agoda|아고다/.test(key))return {icon:'agoda',name:'아고다',full:'Agoda'};
  if(/expedia|익스피디아/.test(key))return {icon:'expedia',name:'익스피디아',full:'Expedia'};
  if(/^(direct(?: booking)?|booking[ _-]?page|manual|직접(?: 예약)?|다이렉트(?: 예약)?)$/i.test(raw))return {icon:'direct',name:'다이렉트 예약',full:'Direct'};
  return {icon:null,name:raw||'출처 미확인',full:'',initial:[...raw][0]?.toUpperCase()||'?'};
 }
 function channelMarkup(t,prefix='inbox'){
  const c=bookingChannel(t.channel),id='channel-'+prefix+'-'+encodeURIComponent(rowKey(t));
  return `<span class="inbox-channel"><button type="button" class="channel-button" data-channel aria-label="예약 출처: ${escape(c.name)} · 전체 이름 보기" aria-expanded="false" aria-controls="${escape(id)}" title="${escape(c.name)}">${c.icon?`<img src="assets/booking-channels/${c.icon}.svg" alt="" width="20" height="20">`:`<span class="channel-initial" aria-hidden="true">${escape(c.initial)}</span>`}</button><span class="channel-popover" id="${escape(id)}" role="tooltip" hidden><strong>${escape(c.name)}</strong>${c.full?`<small>${escape(c.full)}</small>`:''}</span></span>`;
 }
 function bindChannelButtons(root){for(const button of root.querySelectorAll('[data-channel]'))button.onclick=e=>{e.preventDefault();e.stopPropagation();const open=button.getAttribute('aria-expanded')!=='true';closeChannels();button.setAttribute('aria-expanded',String(open));document.getElementById(button.getAttribute('aria-controls')).hidden=!open;};}
 function closeChannels(){document.querySelectorAll('[data-channel][aria-expanded=true]').forEach(b=>{b.setAttribute('aria-expanded','false');document.getElementById(b.getAttribute('aria-controls')).hidden=true;});}
 document.addEventListener('click',e=>{if(!e.target.closest('.inbox-channel'))closeChannels();});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')closeChannels();});
 function updateInboxUnread(rows=inboxRows?.threads||[]){const el=$('unreadOnlyButton');if(el)el.textContent='읽지않음 '+rows.reduce((sum,t)=>sum+(Number(t.unread)||0),0);}
 function renderInbox(v){
  if(sending||[...composers.values()].some(x=>x.busy))return;
  inboxRows=v;const list=$('inboxList'),filterKey=JSON.stringify([selectedProperties,inboxQuery()]);if(filterKey!==inboxFilterKey){openPins.clear();inboxFilterKey=filterKey;}
  const rows=(v.threads||[]).filter(t=>selectedStatuses.has(t.status||'unknown'));
  for(const [key,t] of openPins){if(rows.some(row=>rowKey(row)===key))openPins.delete(key);else if([...list.querySelectorAll('details[open]')].some(el=>el.dataset.booking===key))rows.push(t);else openPins.delete(key);}
  rows.sort((a,b)=>Date.parse(b.sent_at)-Date.parse(a.sent_at)||Number(b.booking_id)-Number(a.booking_id));$('inboxCount').textContent=`대화 ${rows.length}건${v.partial?' · 확인 중':''}`;if(guestMode&&!v.partial&&!v.warnings?.length)updateInboxUnread(rows);
  const signature=JSON.stringify([settings.property_name,rows,selectedProperties.map(id=>[id,incomingTarget(id),autoConfig(id)])]);if(list.dataset.signature===signature)return;
  const opened=new Set([...list.querySelectorAll('details[open]')].map(x=>x.dataset.booking)),focused=document.activeElement?.closest('.inbox-item')?.dataset.booking,editing=document.activeElement?.tagName==='TEXTAREA',selection=editing?[document.activeElement.selectionStart,document.activeElement.selectionEnd]:null;
  list.dataset.signature=signature;
  inlinePickers.splice(0).forEach(p=>p?.destroy?.());
  list.innerHTML=rows.length?rows.map(t=>{if(t.kind==='qr'){const html=OMSGuestInbox.markup(t,{shortDate,time,stamp,rowKey,replyMarker});return opened.has(rowKey(t))?html.replace('<details ','<details open '):html;}
   const name=t.guest_name||'예약 #'+t.booking_id,room=t.room_name||'객실 미정',property=t.property_name||settings.property_name||'지점 미정',dates=shortDate(t.arrival)+' → '+shortDate(t.departure),preview=String(t.preview||''),parsed=parseMessageAttachments(preview),hasAttachments=parsed.attachments.length>0,previewText=parsed.text.split(/<a\b|<img\b/i)[0],previewLabel=previewText.replace(/\s+/g,' ').trim();
   return `<details class="inbox-item" data-booking="${escape(rowKey(t))}" ${opened.has(rowKey(t))?'open':''}><summary aria-label="${escape(name)} 메시지 펼치기"><span class="inbox-reservation"><span class="inbox-name" title="${escape(name)}">${escape(name)}</span><span class="inbox-room" title="${escape(room)}">${escape(room)}</span><span class="inbox-dates" title="체크인 ${escape(t.arrival||'미정')} · 체크아웃 ${escape(t.departure||'미정')}">${escape(dates)}</span><span class="inbox-property" title="${escape(property)}">${escape(Array.from(property).slice(0,3).join(''))}</span>${channelMarkup(t)}<span class="inbox-chevron" aria-hidden="true">⌄</span></span><span class="inbox-preview-row"><time class="inbox-timestamp" datetime="${escape(t.sent_at)}">${escape(stamp(t.sent_at,t.property_id))}</time><span class="inbox-preview">${escape(previewLabel||'첨부 메시지')}</span>${t.drafts?'<span class="inbox-ai">AI 승인</span>':''}${t.unread?`<span class="badge">${Number(t.unread)}</span>`:''}${t.replied?replyMarker():''}</span></summary><div class="inbox-expanded"><div class="inbox-message"><div class="message-meta"><time datetime="${escape(t.sent_at)}">${time(t.sent_at)} · ${t.source==='guest'?'수신':t.source==='host'?'발신':'메시지'}</time>${['guest','host'].includes(t.source)&&preview&&!hasAttachments&&previewLabel?translationControl(t):''}</div>${t.original_body?`<div class="sent-original"><small>원문</small>${renderMessageAttachments(parseMessageAttachments(t.original_body))}</div><small>보낸 번역본</small>`:''}<div class="inbox-full-message">${renderMessageAttachments(hasAttachments?parsed:{...parsed,text:previewText||'첨부 내용은 대화에서 확인해주세요.'})}</div><p class="translation-result" hidden></p><div class="inbox-thread-link"><a class="text-link" href="${escape(threadURL(t.booking_id,t.property_id))}">전체 대화 열기 ›</a></div></div><form class="inline-reply"><div class="reply-heading"><label>답변 작성</label>${translationControlsMarkup()}</div><textarea rows="2" maxlength="4000" aria-label="${escape(name)}에게 답변" placeholder="게스트에게 보낼 답변" required></textarea>${translationComposerMarkup(true)}<div class="actions"><button type="button" data-inline-draft>AI 초안 만들기</button><button type="submit" class="primary">메시지 보내기</button></div><p class="inline-state" role="status"></p></form></div></details>`;
  }).join(''):'<div class="empty">'+(inboxSearch.query?'검색 결과가 없습니다. 검색어 또는 조회 필터를 변경해주세요.':'선택한 기간·예약상태에 해당하는 대화가 없습니다.')+'</div>';
  loadThreadPhotos(list);
  bindInline(rows);if(focused){const el=[...list.querySelectorAll('.inbox-item')].find(x=>x.dataset.booking===focused)?.querySelector(editing?'textarea':'summary');el?.focus({preventScroll:true});if(editing&&el&&selection)el.setSelectionRange(...selection);}
 }
 let inboxRequest=0,inboxDisplayedKey='';
 async function loadInbox(refresh=false){
  if(view==='menu')return;if(guestMode)window.HomeGuestCount?.syncNative(session);
  const n=version,request=++inboxRequest,d=inboxQuery(),key=JSON.stringify(['inbox',selectedProperties.slice().sort(),d]);
  const store=window.OMSPageState?.open(session,branches.map(p=>p.id).sort()),valid=()=>n===version&&request===inboxRequest&&view==='inbox';
  const same=inboxDisplayedKey===key;let restored=false;inboxDisplayedKey=key;
  if(!same){const saved=store?.read(key);if(saved){restored=true;renderInbox(saved);$('inboxFreshness').textContent='이전 내역 · 최신 정보 확인 중…';}else{$('inboxList').innerHTML='<div class="empty" role="status">불러오는 중…</div>';delete $('inboxList').dataset.signature;$('inboxCount').textContent='대화 —';}}
  const v=await collect(refresh?'sync_messages':'inbox',d,partial=>{if(!valid()||!partial.threads.length||restored||same&&inboxRows?.threads?.length)return;renderInbox(partial);$('inboxFreshness').textContent='나머지 대화 확인 중…';});
  if(!valid())return;renderInbox(v);if(!v.warnings?.length)store?.write(key,v);
  $('inboxFreshness').textContent=v.warnings?.length?v.warnings.join(' · '):v.synced_at?'최근 동기화 '+time(v.synced_at):'';$('inboxFreshness').title=$('inboxFreshness').textContent;if(refresh&&!v.warnings?.length)status();
 }

 function maybeSyncInbox(){
  if(view!=='inbox'||document.hidden||$('refreshInbox').disabled)return;
  const now=Date.now(),due=selectedProperties.filter(id=>{const cfg=settingsCache.get(id);return cfg?.beds_property_id&&now-Math.max(autoChecked.get(id)||0,Date.parse(cfg.synced_at)||0)>=300000;});
  if(!due.length)return;selectedProperties.forEach(id=>autoChecked.set(id,now));task($('refreshInbox'),()=>loadInbox(true));
 }

 function cancellationView(){return bookingPeriod.basis==='cancelled';}
 function bookingRange(){const end=bookingPeriod.days?today():bookingPeriod.to,start=bookingPeriod.days?new Date(Date.parse(end+'T12:00:00Z')-(bookingPeriod.days-1)*86400000).toISOString().slice(0,10):bookingPeriod.from;return {basis:bookingPeriod.basis,from:start,to:end,statuses:cancellationView()?['cancelled']:[...selectedStatuses],...(cancellationView()?{cancellation_date_unknown:bookingPeriod.cancellation_date_unknown}:{})};}
 function bookingPeriodLabel(){
  const r=bookingRange(),unknown=cancellationView()&&bookingPeriod.cancellation_date_unknown;
  $('bookingPeriodButton').textContent=(unknown?'취소일 미확인':bookingBasisLabels[r.basis]+' · '+(bookingPeriod.days?(bookingPeriod.days===1?'오늘':bookingPeriod.days+'일'):'기간'))+' ⌄';
  $('bookingPeriodButton').title=unknown?'기간과 관계없이 취소일 기록이 없는 예약':bookingBasisLabels[r.basis]+' '+r.from+' ~ '+r.to;
  const panel=$('bookingPeriodPanel');panel?.querySelectorAll('[data-booking-days]').forEach(b=>{b.setAttribute('aria-pressed',String(Number(b.dataset.bookingDays)===bookingPeriod.days));b.disabled=unknown;});
  panel?.querySelectorAll('[data-booking-basis]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.bookingBasis===r.basis)));
  if($('bookingCancellationOptions')){$('bookingCancellationOptions').hidden=!cancellationView();$('bookingCancellationUnknown').checked=unknown;$('bookingCustomPeriodButton').disabled=unknown;$('bookingMessagePeriodForm').hidden=true;panel.querySelector('.filter-help').textContent=unknown?'기간과 관계없이 취소일 기록이 없는 예약':cancellationView()?'OMS가 취소 상태 변경을 확인한 날짜 기준 · 최대 93일':bookingBasisLabels[r.basis]+' 기준 · 최대 93일';}
 }
 function initBookingFilters(){
  const panel=$('periodPanel').cloneNode(true),ids={};for(const el of [panel,...panel.querySelectorAll('[id]')]){ids[el.id]='booking'+el.id[0].toUpperCase()+el.id.slice(1);el.id=ids[el.id];}
  for(const el of panel.querySelectorAll('[for],[aria-controls]'))for(const attr of ['for','aria-controls'])if(ids[el.getAttribute(attr)])el.setAttribute(attr,ids[el.getAttribute(attr)]);
  for(const el of panel.querySelectorAll('[data-days]')){el.dataset.bookingDays=el.dataset.days;delete el.dataset.days;}
  for(const el of panel.querySelectorAll('[data-period-type]')){el.dataset.bookingPeriodType=el.dataset.periodType;delete el.dataset.periodType;}
  panel.querySelectorAll('.filter-help').forEach(el=>el.textContent='예약일 기준 · 최대 93일');panel.insertAdjacentHTML('afterbegin',`<div class="booking-date-basis" role="group" aria-label="예약 날짜 기준">${Object.entries(bookingBasisLabels).map(([value,label])=>`<button type="button" data-booking-basis="${value}" aria-pressed="false">${label}</button>`).join('')}</div><div id="bookingCancellationOptions" hidden><label><input id="bookingCancellationUnknown" type="checkbox">취소일 미확인 건만 보기</label></div>`);$('bookingPeriodAnchor').append(panel);$('bookingRelativeDays').max=93;
  const apply=()=>{try{localStorage.setItem(bookingPeriodKey,JSON.stringify(bookingPeriod));}catch{}version++;bookingPeriodLabel();renderStatusFilters();closeFilters();loadBookingData().then(maybeSyncBookingData).catch(e=>status(e.message,true));};
  for(const name of ['bookingPeriod','bookingDataStatus'])$(name+'Button').onclick=()=>{const open=$(name+'Panel').hidden;closeFilters();if(name==='bookingPeriod')$('bookingMessagePeriodForm').hidden=true;$(name+'Panel').hidden=!open;$(name+'Button').setAttribute('aria-expanded',String(open));};
  panel.querySelectorAll('[data-booking-basis]').forEach(b=>b.onclick=()=>{bookingPeriod.basis=b.dataset.bookingBasis;bookingPeriod.cancellation_date_unknown=false;apply();$('bookingPeriodButton').click();});
  $('bookingCancellationUnknown').onchange=()=>{bookingPeriod.cancellation_date_unknown=$('bookingCancellationUnknown').checked;apply();};
  panel.querySelectorAll('[data-booking-days]').forEach(b=>b.onclick=()=>{bookingPeriod.days=Number(b.dataset.bookingDays);apply();});
  let periodType='relative';const type=value=>{periodType=value;$('bookingRelativePeriod').hidden=value!=='relative';$('bookingAbsolutePeriod').hidden=value!=='dates';$('bookingRelativeDays').required=value==='relative';$('bookingMessageFrom').required=$('bookingMessageTo').required=value==='dates';panel.querySelectorAll('[data-booking-period-type]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.bookingPeriodType===value)));};
  panel.querySelectorAll('[data-booking-period-type]').forEach(b=>b.onclick=()=>type(b.dataset.bookingPeriodType));
  $('bookingCustomPeriodButton').onclick=()=>{const r=bookingRange();$('bookingMessagePeriodForm').hidden=false;$('bookingMessageFrom').value=r.from;$('bookingMessageTo').value=r.to;$('bookingRelativeDays').value=bookingPeriod.days||7;type(bookingPeriod.days?'relative':'dates');};
  $('bookingMessagePeriodForm').onsubmit=e=>{e.preventDefault();const days=Number($('bookingRelativeDays').value),from=$('bookingMessageFrom').value,to=$('bookingMessageTo').value;
   if(periodType==='relative'&&(!Number.isInteger(days)||days<1||days>93)){status('조회 기간은 최대 93일입니다.',true);return;}
   if(periodType==='dates'&&(!from||!to||to<from||Date.parse(to)-Date.parse(from)>92*86400000)){status('시작일·종료일은 최대 93일 이내로 선택해주세요.',true);return;}
   bookingPeriod={...bookingPeriod,days:periodType==='relative'?days:0,from,to};apply();};
  $('bookingDataStatusDone').onclick=()=>{closeFilters();$('bookingDataStatusButton').focus();};bookingPeriodLabel();
 }
 const normalizeLanguage=code=>{const k=String(code||'').toLowerCase().replace(/_/g,'-');return ['zh','zh-cn','zh-hans'].includes(k)?'zh-cn':['zh-tw','zh-hant','zh-hk'].includes(k)?'zh-tw':({iw:'he',jw:'jv',tl:'fil'})[k]||k.split('-')[0];};
 function autoConfig(property){const cfg=settingsCache.get(property)||{};return {enabled:!!cfg.auto_translate,excluded:cfg.translation_excluded_languages||[]};}
 function cachedIncoming(property,id,body){const value=translated.get(incomingKey(property,id,body)),cfg=autoConfig(property);return value?.automatic&&(!cfg.enabled||cfg.excluded.some(code=>normalizeLanguage(code)===normalizeLanguage(value.source_language)))?null:value;}
 function languageOptions(){return window.OMGTranslationLanguages||Object.entries(languageNames).filter(([code])=>code!=='auto').map(([code,label])=>({code:normalizeLanguage(code),label,english:code}));}
 let excludedDraft=new Set();
 function exclusionLabel(code){return languageOptions().find(x=>x.code===code)?.label||code;}
 function renderAutoSettings(v){$('autoTranslate').checked=!!v.auto_translate;$('excludedLanguagesField').hidden=!v.auto_translate;excludedDraft=new Set(v.translation_excluded_languages||[]);const labels=[...excludedDraft].map(exclusionLabel);$('excludedLanguagesLabel').textContent=labels.length?labels.slice(0,2).join(' · ')+(labels.length>2?' 외 '+(labels.length-2):''):'언어 선택';$('excludedLanguagesCount').textContent=labels.length?labels.length+'개':'';}
 function closeLanguagePicker(){$('excludedLanguagesPanel').hidden=true;$('excludedLanguagesButton').setAttribute('aria-expanded','false');renderAutoSettings(settingsCache.get(selectedProperty)||settings);}
 function renderLanguageChoices(){const q=$('excludedLanguageSearch').value.trim().toLocaleLowerCase(),common=['en','ja','zh-cn','zh-tw','ko','es','fr','vi'],all=languageOptions(),shown=q?all.filter(x=>[x.code,x.label,x.english].join(' ').toLocaleLowerCase().includes(q)):all.filter(x=>common.includes(x.code)||excludedDraft.has(x.code));shown.sort((a,b)=>q?a.label.localeCompare(b.label,'ko'):(common.includes(a.code)?common.indexOf(a.code):100)-(common.includes(b.code)?common.indexOf(b.code):100));
  $('excludedLanguageHeading').textContent=q?'검색 결과 '+shown.length+'개':'주요 언어';$('excludedLanguageChoices').innerHTML=shown.length?shown.map(x=>`<label><input type="checkbox" data-excluded-language="${escape(x.code)}" ${excludedDraft.has(x.code)?'checked':''}>${escape(x.label)}</label>`).join(''):'<p class="filter-help">검색 결과가 없습니다.</p>';
  for(const input of $('excludedLanguageChoices').querySelectorAll('input'))input.onchange=()=>{if(input.checked)excludedDraft.add(input.dataset.excludedLanguage);else excludedDraft.delete(input.dataset.excludedLanguage);$('excludedLanguageSelected').textContent='선택 '+excludedDraft.size+'개';};$('excludedLanguageSelected').textContent='선택 '+excludedDraft.size+'개';
 }
 async function saveAutoSettings(button){const property=selectedProperty,enabled=$('autoTranslate').checked,excluded=[...excludedDraft];await task(button,async()=>{const out=$('autoTranslateState');out.textContent='저장 중…';$('autoTranslate').disabled=$('excludedLanguagesButton').disabled=true;try{const v=await call('save_auto_translation',{enabled,excluded},property),cfg=settingsCache.get(property);Object.assign(cfg,{auto_translate:v.auto_translate,translation_excluded_languages:v.translation_excluded_languages});settingsCache.set(property,cfg);if(selectedProperty===property){settings=cfg;renderAutoSettings(cfg);$('excludedLanguagesPanel').hidden=true;$('excludedLanguagesButton').setAttribute('aria-expanded','false');}out.textContent='저장했습니다.';}catch(e){renderAutoSettings(settingsCache.get(property)||settings);out.textContent=e.message;throw e;}finally{$('autoTranslate').disabled=$('excludedLanguagesButton').disabled=false;}});}
 function initAutoSettings(){
  $('autoTranslate').onchange=()=>{const enabled=$('autoTranslate').checked;$('excludedLanguagesField').hidden=!enabled;if(!enabled)closeLanguagePicker();$('autoTranslate').checked=enabled;saveAutoSettings($('autoTranslate'));};
  $('excludedLanguagesButton').onclick=()=>{const open=$('excludedLanguagesPanel').hidden;closeFilters();if(!open){closeLanguagePicker();return;}excludedDraft=new Set(autoConfig(selectedProperty).excluded);$('excludedLanguageSearch').value='';renderLanguageChoices();$('excludedLanguagesPanel').hidden=false;$('excludedLanguagesButton').setAttribute('aria-expanded','true');$('excludedLanguageSearch').focus();};
  $('excludedLanguageSearch').oninput=renderLanguageChoices;$('excludedLanguageDone').onclick=e=>saveAutoSettings(e.currentTarget);
  document.addEventListener('click',e=>{if(!e.target.closest('#excludedLanguagesField')&&!$('excludedLanguagesPanel').hidden)closeLanguagePicker();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('excludedLanguagesPanel').hidden){closeLanguagePicker();$('excludedLanguagesButton').focus();}});
 }
 const automaticJobs=new Map(),automaticQueue=[];let automaticRunning=0,translationObserver;
 function pumpAutomatic(){while(automaticRunning<2&&automaticQueue.length){const item=automaticQueue.shift();automaticRunning++;Promise.resolve().then(item.run).then(item.resolve,item.reject).finally(()=>{automaticRunning--;pumpAutomatic();});}}
 function automaticIncoming(card,property,id,body,isActive){
  const cfg=autoConfig(property),target=incomingTarget(property);if(!cfg.enabled||!id||!String(body||'').trim()||!isActive())return;
  const key=incomingKey(property,id,body,target),cached=cachedIncoming(property,id,body);if(cached){showIncoming(card.querySelector('.translation-result'),cached,target,body);return;}
  const fingerprint=JSON.stringify([key,[...cfg.excluded].sort()]);let job=automaticJobs.get(fingerprint);
  if(job?.failedAt&&Date.now()-job.failedAt>=120000){automaticJobs.delete(fingerprint);job=null;}
  if(!job){job={};job.promise=new Promise((resolve,reject)=>automaticQueue.push({resolve,reject,run:()=>{if(!isActive()||!autoConfig(property).enabled)return {cancelled:true};return call('translate',{message_id:id,automatic:true},property);}}));automaticJobs.set(fingerprint,job);job.promise.catch(()=>{job.failedAt=Date.now();});pumpAutomatic();}
  job.promise.then(value=>{if(value.cancelled){automaticJobs.delete(fingerprint);return;}if(value.skipped)return;if(!translated.has(key)||translated.get(key).automatic)translated.set(key,{...value,automatic:true});if(card.isConnected&&isActive())showIncoming(card.querySelector('.translation-result'),cachedIncoming(property,id,body),value.target||target,body);}).catch(()=>{/* Keep the original and manual translate control available; do not retry on every poll. */});
 }
 function observeThreadTranslations(messages){translationObserver?.disconnect();const property=threadProperty;const translate=card=>{const m=messages.find(x=>String(x.id)===card.dataset.message);if(m?.source==='guest'&&!card.querySelector('.message-attachments'))automaticIncoming(card,property,m.id,m.body,()=>view==='thread'&&threadProperty===property&&card.isConnected);};
  if(window.IntersectionObserver){translationObserver=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting)translate(entry.target);});for(const card of $('threadMessages').querySelectorAll('.message.guest'))translationObserver.observe(card);}else for(const card of $('threadMessages').querySelectorAll('.message.guest'))translate(card);
 }

 const languageNames={auto:'상대 언어',en:'English',ko:'한국어',ja:'日本語', 'zh-CN':'中文 简体','zh-TW':'中文 繁體',es:'Español',fr:'Français',de:'Deutsch',it:'Italiano',pt:'Português',ru:'Русский',vi:'Tiếng Việt',th:'ไทย',id:'Indonesia',ar:'العربية',hi:'हिन्दी'};
 function chars(n){return Number(n||0).toLocaleString('ko-KR');}
 function usageMarkup(u){if(!u)return '';const percent=u.limit?Math.min(100,Math.round(u.used/u.limit*100)):100;return `<div class="translation-meter ${u.warn||u.full?'warn':''}"><div><span>이번 달 번역</span><strong>${chars(u.used)} / ${chars(u.limit)}자</strong></div><progress value="${percent}" max="100" aria-label="번역 사용량 ${percent}%"></progress><small>남은 제공량 ${chars(u.remaining)}자 · 개인 API ${chars(u.personal_used)}자${u.reserved?' · 처리 중 '+chars(u.reserved)+'자':''}</small>${u.warn||u.full?`<p>${u.full?'기본 제공량을 모두 사용했습니다.':'기본 제공량의 80% 이상을 사용했습니다.'} ${u.personal_connected?'이후 초과분은 개인 API를 사용합니다.':'계속 사용하려면 개인 API 키를 등록해주세요.'}</p>`:''}</div>`;}
 function renderTranslationSettings(v){renderAutoSettings(v);$('incomingLanguage').value=v.incoming_translation_language||'ko';incomingPicker?.refresh();const u=v.translation;$('translationUsage').innerHTML=usageMarkup(u);const labels={valid:'유효 · 연결 확인됨',invalid:'연결 불가 · 키 또는 API 권한 확인 필요',unavailable:'연결 확인 필요 · Google 응답 오류',unchecked:'등록됨 · 연결 확인 필요',unconfigured:'개인 API 미등록'};$('translationStatus').textContent=(labels[u?.personal_status]||'개인 API 미등록')+(u?.personal_checked_at?' · '+time(u.personal_checked_at):'');$('translationCheck').disabled=$('translationRemove').disabled=!u?.personal_connected;}
 function incomingTarget(property){return settingsCache.get(property)?.incoming_translation_language||'ko';}
 function incomingKey(property,id,body,target=incomingTarget(property)){return JSON.stringify([property,id,body,target]);}
 function showIncoming(output,value,target,body){output.hidden=!value||!!value.skipped||!!value.same_language||!value.text||value.text===body;output.textContent=output.hidden?'':(languageNames[target]||target)+' · '+value.text;}
 function translationControl(){return '<button type="button" class="translate-button" data-translate>번역</button>';}
 function translationControlsMarkup(){return `<div class="translation-controls"><select data-target aria-label="답변 번역 언어">${Object.entries(languageNames).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select><button type="button" data-preview-translation>번역</button></div>`;}
 function translationComposerMarkup(compact=false){return `<div class="translation-compose" ${compact?'data-compact="true"':''}>${compact?'':translationControlsMarkup()}<div class="outgoing-preview" hidden><div class="translation-caption">원문은 위 입력란에 유지됩니다.</div><label>전송할 번역본 <span data-target-label></span></label><p data-translated-text></p>${compact?'':'<div class="actions"><button type="button" data-cancel-translation>취소</button><button type="button" class="primary" data-send-translation>번역본 보내기</button></div>'}</div><p class="translation-feedback" role="status"></p></div>`;}

 function resetTranslation(form,c){c.translation=null;form.classList.remove('has-translation-preview');const panel=form.querySelector('.outgoing-preview');if(panel)panel.hidden=true;const button=form.querySelector('[data-preview-translation]');if(button)button.textContent='번역';const feedback=form.querySelector('.translation-feedback');if(feedback)feedback.textContent='';}
 function bindTranslationComposer(form,c,property,booking,run,sendTranslated){
  const root=form.querySelector('.translation-compose'),select=form.querySelector('[data-target]'),panel=root.querySelector('.outgoing-preview'),feedback=root.querySelector('.translation-feedback'),text=root.querySelector('[data-translated-text]');
  select.value=c.target||'auto';const picker=window.omgSelectPicker?.mount(select,{title:'답변 번역 언어'});
  const compact=root.dataset.compact==='true',translateButton=form.querySelector('[data-preview-translation]');
  const render=()=>{form.classList.toggle('has-translation-preview',!!c.translation);if(compact)translateButton.textContent=c.translation?'번역 취소':'번역';panel.hidden=!c.translation;if(c.translation){text.textContent=c.translation.text;root.querySelector('[data-target-label]').textContent='· '+(languageNames[c.translation.target]||c.translation.target);}};render();
  select.onchange=()=>{c.target=select.value;resetTranslation(form,c);};
  translateButton.onclick=e=>{if(compact&&c.translation){resetTranslation(form,c);return;}return run(e.currentTarget,async()=>{const body=form.querySelector('textarea').value.trim();if(!body)throw Error('번역할 답변을 입력해주세요.');feedback.textContent='번역 중…';try{const v=await call('translate_reply',{booking_id:booking,body,target:select.value},property);c.translation={...v,original:body};render();feedback.textContent='번역본을 확인한 뒤 보내기를 누르세요.';}catch(e){feedback.textContent=e.message;throw e;}});};
  if(!compact)root.querySelector('[data-cancel-translation]').onclick=()=>{resetTranslation(form,c);feedback.textContent='';};
  if(!compact)root.querySelector('[data-send-translation]').onclick=e=>run(e.currentTarget,async()=>{if(!c.translation||form.querySelector('textarea').value.trim()!==c.translation.original)throw Error('원문이 바뀌었습니다. 번역을 다시 만들어주세요.');await sendTranslated(c.translation);render();});
  return picker;
 }
 function composer(t){const key=rowKey(t);if(!composers.has(key))composers.set(key,{body:'',id:null,busy:false,state:''});return composers.get(key);}
 function bindInline(rows){
  for(const el of $('inboxList').querySelectorAll('.inbox-item')){
   bindChannelButtons(el);
   const qr=rows.find(x=>rowKey(x)===el.dataset.booking);if(qr?.kind==='qr'){OMSGuestInbox.bind(el,qr,{token:session.accessToken,c:composer(qr),refresh:()=>loadInbox().catch(e=>status(e.message,true)),recordReply,pinOpen,onRead:()=>updateInboxUnread(rows)});continue;}
   const t=rows.find(x=>rowKey(x)===el.dataset.booking),c=composer(t),form=el.querySelector('.inline-reply'),input=form.querySelector('textarea'),state=form.querySelector('.inline-state');input.value=c.body;state.textContent=c.state;form.querySelector('[type=submit]').disabled=!!c.blocked;input.oninput=()=>{c.body=input.value;if(!c.ai)c.id=null;resetTranslation(form,c);};
   const target=incomingTarget(t.property_id),cacheKey=incomingKey(t.property_id,t.message_id,t.preview,target),output=el.querySelector('.translation-result');showIncoming(output,cachedIncoming(t.property_id,t.message_id,t.preview),target,t.preview);
   const translate=el.querySelector('[data-translate]');if(translate)translate.onclick=()=>task(translate,async()=>{const v=await call('translate',{message_id:t.message_id,target},t.property_id);if(v.unconfigured)throw Error('기본정보에서 번역 API 연결을 등록해주세요.');if(v.busy)throw Error('번역 중입니다. 잠시 후 다시 확인해주세요.');translated.set(cacheKey,v);showIncoming(output,v,target,t.preview);});
   const auto=()=>{if(t.source==='guest'&&el.querySelector('[data-translate]'))automaticIncoming(el,t.property_id,t.message_id,t.preview,()=>view==='inbox'&&el.isConnected&&el.open);};if(el.open)auto();
   el.addEventListener('toggle',()=>{if(el.open&&t.message_id){markInboxRead(t,el);auto();}else if(!el.open&&openPins.delete(rowKey(t)))loadInbox().catch(e=>status(e.message,true));});
   async function run(button,fn){if(c.busy)return;c.busy=true;form.querySelectorAll('button').forEach(b=>b.disabled=true);input.disabled=true;try{await task(null,fn);}finally{c.busy=false;form.querySelectorAll('button').forEach(b=>b.disabled=false);form.querySelector('[type=submit]').disabled=!!c.blocked;input.disabled=false;state.textContent=c.state;if(c.refreshInbox){c.refreshInbox=false;loadInbox().catch(e=>status(e.message,true));}}}
   form.querySelector('[data-inline-draft]').onclick=e=>run(e.currentTarget,async()=>{c.state='AI 초안을 만들고 있습니다…';state.textContent=c.state;try{await call('draft',{booking_id:t.booking_id},t.property_id);const v=await call('peek_thread',{booking_id:t.booking_id},t.property_id),d=v.outbox?.find(d=>d.status==='draft');if(!d)throw Error(v.outbox?.[0]?.error||'생성할 초안이 없습니다. 전체 대화를 확인해주세요.');resetTranslation(form,c);c.body=d.body;c.id=d.id;c.ai=true;input.value=c.body;c.state='AI 초안 · 내용을 확인한 뒤 메시지 보내기를 누르세요.';}catch(e){c.state=e.message;throw e;}});
   inlinePickers.push(bindTranslationComposer(form,c,t.property_id,t.booking_id,run));
   form.onsubmit=e=>{e.preventDefault();if(!input.value.trim()||c.busy||c.blocked)return;run(e.submitter,async()=>{if(c.translation&&input.value.trim()!==c.translation.original)throw Error('원문이 바뀌었습니다. 번역을 다시 만들어주세요.');c.body=input.value;c.id ||= crypto.randomUUID();c.state='발송 중…';state.textContent=c.state;try{const v=await call('send',{booking_id:t.booking_id,body:c.translation?.text||c.body,id:c.id,...(c.translation?{translation_id:c.translation.id}:{})},t.property_id);c.blocked=['uncertain','sending'].includes(v.status);if(v.status==='sent'){recordReply(t,el);resetTranslation(form,c);c.body='';c.id=null;c.ai=false;input.value='';c.state='메시지를 발송했습니다.';c.refreshInbox=true;}else c.state=v.error||({'stale':'새 메시지가 도착했습니다. 전체 대화에서 초안을 다시 확인해주세요.','uncertain':'발송 결과 확인 필요 · 전체 대화를 확인해주세요.','sending':'발송 처리 중입니다.','failed':'발송 실패 · 전체 대화에서 확인해주세요.'}[v.status]||'전체 대화에서 처리 결과를 확인해주세요.');}catch(e){c.blocked=true;c.state=e.message;throw e;}});};
  }
 }
 $('webhookLogsButton').onclick=e=>{const open=$('webhookLogs').hidden;$('webhookLogs').hidden=!open;e.currentTarget.setAttribute('aria-expanded',String(open));if(open)task(e.currentTarget,async()=>{const n=version,v=await call('webhook_logs');if(n!==version)return;$('webhookLogList').innerHTML=v.events.length?v.events.map(x=>`<article class="webhook-log"><div><strong>#${escape(x.booking_id)}</strong><span class="status-tag">${escape(({received:'수신',processing:'처리 중',processed:'완료',retrying:'재시도 대기'})[x.status]||x.status)}</span></div><p>${time(x.received_at)} · ${x.event_kind==='message'?'메시지 변경':'예약·메시지 변경 알림'}</p>${x.processed_at?`<p>처리 ${time(x.processed_at)}</p>`:''}${x.error?`<p class="error">${escape(x.error)}</p>`:''}</article>`).join(''):'<p class="note">기록 기능 적용 이후 수신된 웹훅이 없습니다.</p>';});};
 async function keyAction(button,action,data={}){return task(button,async()=>{const out=$('translationKeyResult');out.textContent='API 유효성을 확인하고 있습니다…';try{const v=await call(action,data);settings.translation=v.usage;renderTranslationSettings(settings);out.textContent=action==='remove_translation'?'개인 키 연결을 해제했습니다.':v.usage?.personal_status==='valid'?'유효한 API 키입니다. 연결이 확인되었습니다.':'연결할 수 없습니다. 키와 API 활성화·권한을 확인해주세요.';}catch(e){out.textContent=e.message;throw e;}finally{$('translationKey').value='';}});}
 $('translationForm').onsubmit=e=>{e.preventDefault();keyAction(e.submitter,'save_translation',{key:$('translationKey').value.trim()});};
 $('translationCheck').onclick=e=>keyAction(e.currentTarget,'check_translation');
 $('translationRemove').onclick=e=>keyAction(e.currentTarget,'remove_translation');


 function logCard(d){return `<details class="compact-log"><summary><span class="log-summary-top"><b>${d.kind==='ai'?(d.approved_by==='ai:automatic'?'AI 자동발송':'AI 답변'):'직접 답변'} · #${escape(d.booking_id)}</b><span class="status-tag ${escape(d.status)}">${escape(stateLabel[d.status]||d.status)}</span></span><span class="log-summary-bottom"><small>${escape(d.property_name||branchName(d.property_id||threadProperty))}</small><span>${escape(d.error||d.body||'처리 중')}</span><i aria-hidden="true">⌄</i></span></summary><div class="log-expanded"><p class="item-meta">${escape(d.property_name||branchName(d.property_id||threadProperty))} · ${time(d.created_at)}${d.charged_micro?' · '+Number(d.charged_micro/1000).toFixed(3)+' 크레딧':''}</p>${d.original_body?`<p class="sent-original"><small>원문</small>${escape(d.original_body)}</p><small>보낸 번역본 · ${escape(d.target_language)}</small>`:''}<p class="log-text">${escape(d.body||d.error||(d.status==='failed'?failureSummary(d)[0]:d.status==='generating'?'답변 생성 중':'답변 없음'))}</p>${d.error?`<p class="item-meta">${escape(d.error)}</p>`:''}<details class="log-details"><summary>처리 상세</summary>승인자: ${escape(d.approved_name||d.approved_by||'미승인')}<br>처리시간: ${time(d.updated_at)}<br>판단: ${escape(d.result?.reason||'—')}<br>참고 DATA: ${escape((d.result?.sources||[]).filter(x=>(d.result?.parts||[]).some(p=>p.sources?.includes(String(x.id)))).map(x=>x.title).join(', ')||'—')}</details><p><a class="text-link" href="${escape(threadURL(d.booking_id,d.property_id||threadProperty))}">대화 열기 ›</a></p></div></details>`;}
 function attachmentUrl(value){
  try{
   const url=new URL(value.replace(/&amp;|&#38;|&#x26;/gi,'&'));
   if(url.protocol==='https:'&&!url.username&&!url.password)return url;
  }catch{}
  return null;
 }
 function isAirbnbImage(url){
  return url&&!url.port&&/^a[0-9]+\.muscache\.com$/.test(url.hostname)&&url.pathname.startsWith('/im/pictures-signed/messaging/');
 }
 function parseMessageAttachments(body){
  const attachments=[];
  const text=String(body??'').replace(/<a\b[^<>]*>[\s\S]*?<\/a\s*>|<img\b[^<>]*>/gi,source=>{
   const anchor=source.match(/^<a\b([^<>]*)>/i);
   const image=source.match(/<img\b([^<>]*)>/i);
   const href=anchor?.[1].match(/(?:^|\s)href\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
   const src=image?.[1].match(/(?:^|\s)src\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
   if(!href&&!image)return source;
   const imageUrl=attachmentUrl(src?.[1]??src?.[2]??'');
   const destination=attachmentUrl(href?.[1]??href?.[2]??'')||imageUrl;
   const preview=isAirbnbImage(destination)?(isAirbnbImage(imageUrl)?imageUrl:destination):null;
   const kind=image||preview?'사진':'첨부';
   attachments.push({source,destination,preview,kind});
   return '';
  });
  return {text:attachments.length?text.trim():text,attachments};
 }
 function renderMessageAttachments(parsed){
  if(!parsed.attachments.length)return escape(parsed.text);
  const cards=parsed.attachments.map(({source,destination,preview,kind})=>{
   const icon=kind==='사진'?'🖼️':'📎';
   const sourceBox=label=>`<details class="attachment-source"><summary><span aria-hidden="true">${icon}</span> ${label}</summary><pre>${escape(source)}</pre></details>`;
   const direct=destination?`<a class="attachment-open" href="${escape(destination.href)}" target="_blank" rel="noopener noreferrer"><span aria-hidden="true">${icon}</span> ${kind} 열기</a>`:'';
   const photo=preview?`<a class="message-photo" href="${escape(destination.href)}" target="_blank" rel="noopener noreferrer" aria-label="사진 원본 열기"><img alt="첨부 사진" data-photo-src="${escape(preview.href)}" referrerpolicy="no-referrer"></a>`:'';
   const fallback=preview?sourceBox('Airbnb 사이트에서 직접 확인 필요 · 원본 소스'):direct?direct+sourceBox('원본 소스'):sourceBox(kind+' · 원본 소스');
   return `<div class="message-attachment">${photo}<div class="attachment-actions" ${preview?'hidden':''}>${fallback}</div></div>`;
  }).join('');
  return `${parsed.text?`<div>${escape(parsed.text)}</div>`:''}<div class="message-attachments">${cards}</div>`;
 }
 function loadThreadPhotos(container){
  for(const img of container.querySelectorAll('[data-photo-src]')){
   const link=img.closest('.message-photo');
   img.addEventListener('error',()=>{
    if(img.src!==link.href){img.src=link.href;return;}
    link.hidden=true;
    link.nextElementSibling.hidden=false;
   });
   img.src=img.dataset.photoSrc;
  }
 }
 const renderedThreadMarkup=new WeakMap();
 function failureSummary(d){
  if(d.kind!=='ai')return ['메시지 발송 실패','내용을 확인한 뒤 다시 발송해 주세요.'];
  if(d.result?.disposition==='urgent'||d.result?.alert_kind==='emergency')return ['긴급 문의 · AI 자동답변 실패','즉시 문의 내용을 확인하고 대응해 주세요.'];
  if(d.error||d.result?.error)return [d.body?'AI 답변 발송 실패':'AI 자동답변 생성 실패','수동으로 회신해 주세요.'];
  const reason=String(d.result?.reason||''),manual=/(DATA|매뉴얼|메뉴얼|manual|knowledge|provided (information|data))/i.test(reason),missing=/(없|확인할 수 없|확인되지|찾을 수 없|부족|누락|not (available|provided|found|covered|contain)|no information|missing|lack)/i.test(reason);
  if(manual&&missing)return ['매뉴얼에 없어 자동답변 생성 실패','수동으로 회신해 주세요.'];
  if(d.result?.disposition==='handoff')return ['직원 확인이 필요해 자동답변하지 않았습니다.','문의 내용을 확인하고 수동으로 회신해 주세요.'];
  return ['AI 자동답변 생성 실패','수동으로 회신해 주세요.'];
 }
 function failureNotice(d,unlinked=false){
  const [reason,next]=failureSummary(d),stamp=time(d.updated_at||d.created_at);
  return `<aside class="message host thread-failure${unlinked?' is-unlinked':''}" data-failure="${escape(d.id)}" aria-label="운영자용 실패 안내" title="${escape([stamp,d.error||d.result?.error||d.result?.reason].filter(Boolean).join(' · '))}"><span>${escape(reason)}</span><span>${escape(unlinked&&d.kind==='ai'?'원본 문의를 찾지 못했습니다. 대화를 확인해 주세요.':next)}</span><small>처리 실패 · ${stamp}</small></aside>`;
 }
 function renderThread(v,refresh=false){const b=v.booking;const guestName=b?.guest_name||'예약 #'+bookingId;$('guestName').textContent=guestName;$('guestName').title=guestName;
  if(b){
   const property=branchName(threadProperty),channel=bookingChannel(b.channel||'직접 예약');
   $('guestMeta').innerHTML=`<span class="reservation-summary-text"><strong>${escape(property)} · ${escape(b.room_name||'객실 미정')}</strong><small>${escape(shortDate(b.arrival))}–${escape(shortDate(b.departure))} · ${escape(channel.name)}</small></span><b class="reservation-summary-price">${escape(bookingPriceLabel(b))}</b><span class="reservation-chevron" aria-hidden="true">›</span>`;
   threadReservation({...b,id:b.id||bookingId,property_id:threadProperty},refresh);
  }else {threadControls?.destroy();threadControls=null;const item=$('threadReservation');if(item){item.open=false;const host=item.querySelector('.thread-reservation-body');host.hidden=true;host.replaceChildren();delete host.dataset.booking;}expandedBookingKey='';threadDetailRequest++;threadDetailLoading=false;$('guestMeta').textContent='대화를 새로고침하면 예약정보를 가져옵니다.';}const messages=[...(v.messages||[])].sort((a,b)=>(Date.parse(b.sent_at)||0)-(Date.parse(a.sent_at)||0));const failures=(v.outbox||[]).filter(d=>d.status==='failed');
  const timeline=[...messages.map(m=>({message:m,at:Date.parse(m.sent_at)||0})),...failures.map(d=>{const original=messages.find(m=>m.source==='guest'&&String(m.id)===String(d.based_on));return {failure:d,unlinked:!original,at:Date.parse(d.updated_at||d.created_at)||(original?(Date.parse(original.sent_at)||0)+1:0)};})].sort((a,b)=>b.at-a.at);
  const container=$('threadMessages'),markup=timeline.length?timeline.map(entry=>{if(entry.failure)return failureNotice(entry.failure,entry.unlinked);const m=entry.message;const parsed=parseMessageAttachments(m.body),hasAttachments=parsed.attachments.length>0,target=incomingTarget(threadProperty),cache=hasAttachments?null:cachedIncoming(threadProperty,m.id,m.body),visible=cache&&!cache.same_language&&cache.text&&cache.text!==m.body;return `<div class="message ${escape(m.source==='host'?'host':m.source==='guest'?'guest':'system')}" data-message="${escape(m.id)}">${m.original_body?`<div class="sent-original"><small>원문</small>${renderMessageAttachments(parseMessageAttachments(m.original_body))}</div><small>보낸 번역본</small>`:''}${renderMessageAttachments(parsed)}${m.attachment_name&&!hasAttachments?`<p class="note">첨부: ${escape(m.attachment_name)} · 원본은 Beds24에서 확인</p>`:''}<div class="message-meta"><small>${escape(messageSenderLabel(m))} · ${time(m.sent_at)}</small>${['guest','host'].includes(m.source)&&m.body&&!hasAttachments?translationControl():''}</div><p class="translation-result" ${visible?'':'hidden'}>${visible?escape((languageNames[target]||target)+' · '+cache.text):''}</p></div>`;}).join(''):'<div class="empty">저장된 메시지가 없습니다. 대화를 새로고침하세요.</div>';
  if(renderedThreadMarkup.get(container)!==markup){
   renderedThreadMarkup.set(container,markup);
   container.innerHTML=markup;
   loadThreadPhotos(container);
  }
  container.querySelectorAll('[data-translate]').forEach(button=>button.onclick=()=>task(button,async()=>{const card=button.closest('[data-message]'),m=messages.find(m=>String(m.id)===card.dataset.message),property=threadProperty,target=incomingTarget(property),v=await call('translate',{message_id:m.id,target},property);translated.set(incomingKey(property,m.id,m.body,target),v);showIncoming(card.querySelector('.translation-result'),v,target,m.body);}));

  observeThreadTranslations(messages);
  // Do not replace edited approval text while polling.
  const drafts=v.outbox.filter(d=>d.status==='draft'&&!rejectedDrafts.has(threadProperty+':'+d.id));const signature=drafts.map(x=>x.id+':'+x.updated_at).join('|');if($('drafts').dataset.signature!==signature){$('drafts').dataset.signature=signature;$('drafts').innerHTML=drafts.map(d=>`<section class="card draft" data-draft="${escape(d.id)}"><h3>AI 답변 · 승인 대기</h3><p class="note">${escape(d.result?.reason||'안내 DATA를 참고한 답변입니다.')}<br>수정 후 승인하면 게스트에게 발송됩니다.</p><textarea rows="5" maxlength="4000" aria-label="AI 답변 수정">${escape(d.body)}</textarea><div class="actions"><button data-reject="${escape(d.id)}">반려</button><button data-approve="${escape(d.id)}" class="primary">승인하고 발송</button></div></section>`).join('');$('drafts').querySelectorAll('[data-approve]').forEach(el=>el.onclick=()=>task(el,async()=>{const body=el.closest('.draft').querySelector('textarea').value;await send(body,el.dataset.approve);}));$('drafts').querySelectorAll('[data-reject]').forEach(el=>el.onclick=()=>task(el,async()=>{const property=threadProperty,id=el.dataset.reject,n=version;await call('reject',{id},property);rejectedDrafts.add(property+':'+id);if(n!==version)return;el.closest('.draft').remove();delete $('drafts').dataset.signature;status('AI 답변을 반려했습니다. 게스트에게 발송되지 않습니다.');await loadThread();}));}
  $('sendState').innerHTML=v.outbox.filter(x=>['sending','uncertain','stale','generating'].includes(x.status)).map(logCard).join('');
 }
 const threadSyncKey=()=>view==='thread'?version+':'+threadProperty+':'+bookingId:'';
 const threadSyncRetry=window.OMSOnlineSyncRetry?.create({activeKey:threadSyncKey,retry:()=>loadThread(true,true),show:text=>{if(!sending)status(text);},clear:text=>{if(text&&$('status').textContent===text)status();}});
 addEventListener('pagehide',()=>threadSyncRetry?.stop());
 async function loadThread(refresh=false,automatic=false){
  if(view!=='thread'||!bookingId||!threadProperty)return;
  const n=version,id=bookingId,property=threadProperty,key=threadSyncKey();
  if(refresh&&!automatic)threadSyncRetry?.start(key);
  if(!settingsCache.has(property))settingsCache.set(property,await call('settings',{},property));
  if(n!==version)return;
  const v=await call(refresh?'sync_messages':'thread',{booking_id:id},property);
  if(n!==version||id!==bookingId||property!==threadProperty)return;
  // A deferred response must not trigger a second live booking-details request.
  renderThread(v,refresh&&v.cached!==true);
  if(refresh&&threadSyncRetry)threadSyncRetry.accept(key,v);else if(v.warning)status(v.warning);
 }

 async function send(body,id,translationId){if(sending)return;if(!body.trim())throw Error('답변을 입력해주세요.');sending=true;const n=version,property=threadProperty,targetBooking=bookingId;try{status('메시지를 전송하고 있습니다.');const v=await call('send',{booking_id:targetBooking,body,id,...(translationId?{translation_id:translationId}:{})},property);if(n!==version)return;if(v.status==='sent'){$('replyBody').value='';sendId=null;resetTranslation($('replyForm'),threadComposer);status('Beds24에 메시지를 발송했습니다.');}else{status(v.error||({'stale':'새 메시지가 도착했습니다. 대화를 확인하고 답변을 다시 작성해주세요.','uncertain':'발송 여부를 확인해야 합니다. 대화를 새로고침하세요.','sending':'발송 처리 중입니다. 잠시 후 로그를 확인해주세요.','failed':'발송하지 못했습니다. 로그를 확인해주세요.'})[v.status]||'처리 상태를 확인해주세요.',true);}await loadThread();}finally{sending=false;}}
 async function loadLogs(){const n=version;const v=await collect('logs');if(n!==version)return;if(v.warnings?.length)status(v.warnings.join('\n'),true);$('logList').innerHTML=v.logs.length?v.logs.map(logCard).join(''):'<div class="empty">아직 AI·메시지 처리 기록이 없습니다.</div>';}
 const routeScroll=new Map();let scrollRoute='';
 async function navigate(){if(scrollRoute)routeScroll.set(scrollRoute,{x:scrollX,y:scrollY});const nextScrollRoute=location.hash;scrollRoute=nextScrollRoute;threadSyncRetry?.stop();const navigationVersion=++version;translationObserver?.disconnect();closeLanguagePicker();closeFilters();status();const route=location.hash.slice(1);const nextView=route.startsWith('thread/')?'thread':route.split('?')[0]||(guestMode?'inbox':'menu');if(guestMode&&!['inbox','thread'].includes(nextView)){go('inbox',true);return;}if(isStaff&&['settings','logs'].includes(nextView)){go('',true);return;}if(nextView!=='cleaning'){stopArrivalPolling();arrivalRevealed.clear();}if(view==='inbox'&&nextView!=='inbox')collapseInbox();view=['today','search'].includes(nextView)?'checkin':nextView;if(view==='checkin'&&nextView!==view)history.replaceState({...history.state,online:true},'','#checkin');document.body.dataset.view=view;bookingId=view==='thread'?Number(route.split('/')[1].split('?')[0]):null;const routeParams=new URLSearchParams(route.split('?')[1]||'');threadProperty=view==='thread'?(routeParams.get('property')||selectedProperty):null;if(view==='cleaning'&&routeParams.has('day')&&validDate(routeParams.get('day'))&&branches.some(p=>String(p.id)===routeParams.get('property'))){const day=routeParams.get('day'),property=routeParams.get('property');selectedProperties=[property];cleaningPeriod={days:0,from:day,to:day};cleaningPage=0;cleaningSelection={day,property};}if(view==='thread'&&(!Number.isSafeInteger(bookingId)||bookingId<=0)){location.hash='inbox';return;}
  for(const list of [$('bookingList'),$('bookingDataList')])reservationListLifecycle(list,'hide');
  document.querySelectorAll('.view').forEach(x=>x.hidden=true);if(view==='booking-data'&&routeParams.get('property')&&branches.some(p=>String(p.id)===routeParams.get('property'))){
   selectedProperties=[routeParams.get('property')];
   const day=routeParams.get('day');
   if(routeParams.get('booking')&&validDate(day)){
    bookingPeriod={days:0,from:day,to:day};bookingPeriodLabel();
    for(const key of Object.keys(reservationStates))selectedStatuses.add(key);
    renderStatusFilters();
   }
  }const names={'booking-data':['예약 Data','예약 발생일 기준 · 최신순'],menu:['온라인 관리','예약과 게스트 대화를 한곳에서 관리합니다.'],settings:['기본정보','메세지 연결·알림·AI 응대를 관리합니다.'],cleaning:['청소관리','체크아웃 기준 · 지점별 청소 일정'],checkin:['체크인 list','체크인·숙박중·체크아웃 명단을 조회합니다.'],inbox:[guestMode?'Guest message':'메시지','온라인·현장 QR 게스트 대화'],thread:['게스트 대화','Beds24 대화내역과 AI 초안을 함께 확인합니다.'],logs:['AI 승인·로그','발송 전 승인과 처리 결과를 확인합니다.']};if(!names[view]){location.hash='';return;}$('pageTitle').textContent=names[view][0];$('pageDescription').textContent=names[view][1];$(view==='booking-data'?'bookingDataView':view==='checkin'?'bookingsView':view+'View').hidden=false;mountPropertyPicker();updateBackLink(routeParams);const position=routeScroll.get(nextScrollRoute);if(position&&(position.x||position.y))requestAnimationFrame(()=>{if(navigationVersion===version)scrollTo(position.x,position.y);});
  if(view==='checkin'){renderCheckin();$('checkinPeriodPanel').hidden=true;$('checkinPeriodButton').setAttribute('aria-expanded','false');await loadBookings();reservationListLifecycle($('bookingList'),'show');if(navigationVersion===version&&selectedProperties.length)await task($('refreshBookings'),()=>loadBookings(true,false));}
  else if(view==='cleaning'){cleaningLabels();await loadCleaning();if(navigationVersion===version&&selectedProperties.length)await task($('refreshCleaning'),()=>loadCleaning(true));}
  else if(view==='booking-data'){await loadBookingData();reservationListLifecycle($('bookingDataList'),'show');if(navigationVersion===version)await maybeSyncBookingData();}
  else if(view==='inbox'){await loadInbox();if(navigationVersion===version)maybeSyncInbox();}
  else if(view==='settings'){resetSettingsAccordions();const v=await call('translation_status');settings.translation=v.usage;renderTranslationSettings(settings);}
  else if(view==='thread'){$('replyBody').value='';sendId=null;resetTranslation($('replyForm'),threadComposer);mountThreadTranslation();delete $('drafts').dataset.signature;$('drafts').replaceChildren();await loadThread();if(navigationVersion===version&&threadProperty){document.documentElement.scrollTop=0;document.body.scrollTop=0;await task($('refreshThread'),()=>loadThread(true));}}
  else if(view==='logs')await loadLogs();else if(view==='menu'){updateConnectionSummary();await Promise.all([loadInbox(),loadBookingCount()]);}

 }
 function renderStatusFilters(){
  for(const id of ['bookingStatusFilters','inboxStatusFilters','bookingDataStatusFilters'])$(id).innerHTML=Object.entries(reservationStates).map(([value,label])=>`<label><input type="checkbox" data-reservation-status="${value}" ${(id==='bookingDataStatusFilters'&&cancellationView()?value==='cancelled':selectedStatuses.has(value))?'checked':''} ${id==='bookingDataStatusFilters'&&cancellationView()?'disabled':''}>${label}</label>`).join('');
  $('statusSelectedCount').textContent=$('bookingStatusSelectedCount').textContent=selectedStatuses.size;$('bookingDataStatusSelectedCount').textContent=cancellationView()?1:selectedStatuses.size;$('bookingDataStatusPanel').querySelector('.filter-help').textContent=cancellationView()?'취소일 조회는 취소 예약만 표시합니다.':'복수선택 가능';
  for(const el of document.querySelectorAll('[data-reservation-status]'))el.onchange=()=>{const key=el.dataset.reservationStatus;if(selectedStatuses.has(key))selectedStatuses.delete(key);else selectedStatuses.add(key);renderStatusFilters();saveInboxPreferences();version++;if(view==='inbox')loadInbox().catch(e=>status(e.message,true));else if(view==='booking-data')loadBookingData().catch(e=>status(e.message,true));else if(view==='checkin')loadBookings().catch(e=>status(e.message,true));};
 }
 function branchName(id){return branches.find(p=>String(p.id)===String(id))?.name||settingsCache.get(id)?.property_name||'지점 미정';}
 function lockPicker(locked){$('propertyName').inert=locked;$('propertyName').querySelectorAll('button,input').forEach(el=>el.disabled=locked);}
 function updateConnectionSummary(){if(selectedProperties.length===1){const v=settingsCache.get(selectedProperties[0]);$('connectionLabel').textContent=branchName(selectedProperties[0])+' · '+(v?.beds_property_id?'Beds24 연결됨':'연결 상태는 기본정보에서 확인');}else $('connectionLabel').textContent=selectedProperties.length?selectedProperties.length+'개 지점 통합 조회':'조회할 지점을 선택하세요.';$('lastSync').textContent='';}
 function mountPropertyPicker(){
  const mode=view==='settings'?'single':'multi',signature=JSON.stringify([mode,branches,mode==='single'?selectedProperty:selectedProperties]);
  if(pickerMode===signature)return;propertyPicker?.destroy?.();pickerMode=signature;
  const options={host:$('propertyName'),items:branches.map(p=>({value:String(p.id),label:p.name})),title:'온라인 관리 지점'};
  propertyPicker=mode==='single'?omgPropertySelector.mountSingle({...options,value:selectedProperty,onChange:changeSettingsProperty}):omgPropertySelector.mountMulti({...options,allLabel:'All',allOptionLabel:'모든 지점',selectionUnit:'개 지점',selectedValues:selectedProperties,onChange:ids=>{
   if(switching||taskCount||sending){propertyPicker.setValues(selectedProperties,false);return;}
   if(view==='cleaning'&&location.hash.startsWith('#cleaning?')){
    // A Home shortcut sets the initial branch and date. Once the picker is used,
    // keep that date and let the user's branch selection take precedence.
    history.replaceState(history.state,'','#cleaning');
    saveCleaning();
   }
   selectedProperties=ids;saveInboxPreferences();pickerMode=JSON.stringify(['multi',branches,selectedProperties]);version++;bookingRows=inboxRows=cleaningRows=null;for(const list of [$('bookingList'),$('bookingDataList')]){clearReservationListControls(list);list.replaceChildren();delete list.dataset.reservationSignature;}$('inboxList').replaceChildren();delete $('inboxList').dataset.signature;$('logList').replaceChildren();
   if(view==='thread'){go('inbox',true);return;}if(view==='booking-data'){go('booking-data',true);return;}navigate().catch(e=>status(e.message,true));
  }});lockPicker(switching||taskCount>0);
 }
 async function changeSettingsProperty(next){
  if(next===selectedProperty||switching||taskCount||sending)return;
  switching=true;lockPicker(true);version++;const n=version;status('지점 정보를 불러오고 있습니다.');$('settingsView').inert=true;
  try{const v=await call('settings',{},next);updateSettings(v);if(n===version)status();}
  catch(e){pickerMode=null;mountPropertyPicker();status(e.message,true);}
  finally{switching=false;$('settingsView').inert=false;lockPicker(taskCount>0);}
 }
 // Online and QR sources settle independently; a slow source never hides ready rows.
 async function collectGuestInbox(action,data,onProgress){
  const ids=[...selectedProperties],parts=new Map(),warnings=new Map();let successes=0;
  const snapshot=partial=>{
   const out={bookings:[],logs:[],threads:[...parts.values()].flatMap(v=>v.threads||[]),warnings:[...warnings.values()],synced_at:null,partial};
   const dates=[...parts.values()].map(v=>v.synced_at).filter(Boolean);if(dates.length)out.synced_at=dates.sort()[0];
   out.threads.sort((a,b)=>String(b.sent_at).localeCompare(String(a.sent_at)));return out;
  };
  await Promise.all(ids.map(async id=>{
   const cfgJob=settingsCache.has(id)?Promise.resolve(settingsCache.get(id)):call('settings',{},id).then(v=>{settingsCache.set(id,v);return v;});
   cfgJob.catch(()=>{});
   const run=async(kind,work)=>{
    const key=id+':'+kind;
    try{const result=await work();successes++;parts.set(key,{...result,threads:(result.threads||[]).map(row=>({...row,property_id:id,property_name:branchName(id)}))});if(result.warning)warnings.set(key,branchName(id)+': '+result.warning);}
    catch(e){warnings.set(key,branchName(id)+': '+e.message);}
    onProgress?.(snapshot(true));
   };
   await Promise.all([
    run('online',async()=>{
     const cacheKey=JSON.stringify([id,'inbox',data]);let result;
     try{
      if(action==='sync_messages'){const cfg=await cfgJob;result=await call(cfg.beds_property_id?action:'inbox',data,id);}else result=await call('inbox',data,id);
      if(result.threads?.length===300){result={...result,threads:[...result.threads]};for(let offset=300;;offset+=300){const page=await call('inbox',{...data,offset},id);result.threads.push(...(page.threads||[]));if((page.threads||[]).length<300)break;if(offset>=14700){result.warning='조회량이 많습니다. 기간을 줄여주세요.';break;}}}
      resultCache.set(cacheKey,result);
     }catch(e){
      if(action==='sync_messages'){try{result={...await call('inbox',data,id),warning:e.message+' · 저장된 내역을 표시합니다.'};}catch(_){}}
      if(!result){const cached=resultCache.get(cacheKey);if(!cached)throw e;result={...cached,warning:'연결 지연 · 이전 내역을 표시합니다.'};}
     }
     if(result.synced_at)cfgJob.then(cfg=>settingsCache.set(id,{...cfg,synced_at:result.synced_at})).catch(()=>{});
     return result;
    }),
    ...(selectedStatuses.has('qr')?[run('qr',async()=>({threads:await OMSGuestInbox.load(session.accessToken,id,data)}))]:[]),
    cfgJob.catch(e=>warnings.set(id+':settings',branchName(id)+': '+e.message))
   ]);
  }));
  if(ids.length&&!successes)throw Error('목록을 불러오지 못했습니다. 기존 내역을 유지합니다.');
  return snapshot(false);
 }
 async function collect(action,data={},onProgress){
  if(guestMode&&['inbox','sync_messages'].includes(action))return collectGuestInbox(action,data,onProgress);
  const ids=[...selectedProperties],out={bookings:[],threads:[],logs:[],warnings:[],synced_at:null};
  const results=await Promise.allSettled(ids.map(async id=>{
   let cfg=settingsCache.get(id);if(!cfg){cfg=await call('settings',{},id);settingsCache.set(id,cfg);}
   const qrRows=guestMode&&['inbox','sync_messages'].includes(action)&&selectedStatuses.has('qr')?await OMSGuestInbox.load(session.accessToken,id,data):[];
   const sync=action.startsWith('sync_'),fallback=action==='sync_booking_data'?'booking_data':action==='sync_bookings'?'bookings':'inbox';
   const readAction=sync?fallback:action,cacheKey=JSON.stringify([id,readAction,data]);let result;
   try{
    result=await call(sync&&!cfg.beds_property_id?fallback:action,data,id);
    if(readAction==='inbox'&&result.threads?.length===300){result={...result,threads:[...result.threads]};for(let offset=300;;offset+=300){const page=await call('inbox',{...data,offset},id);result.threads.push(...(page.threads||[]));if((page.threads||[]).length<300)break;if(offset>=14700){result.warning='조회량이 많습니다. 기간을 줄여주세요.';break;}}}
    if(readAction==='booking_data'&&result.bookings?.length===300){result={...result,bookings:[...result.bookings]};for(let offset=300;;offset+=300){const page=await call('booking_data',{...data,offset},id);result.bookings.push(...(page.bookings||[]));if((page.bookings||[]).length<300)break;if(offset>=14700){result.warning='조회량이 많습니다. 기간을 줄여주세요.';break;}}}
    resultCache.set(cacheKey,result);
   }catch(e){
    if(sync){try{result=await call(fallback,data,id);result={...result,warning:e.message+' · 저장된 내역을 표시합니다.'};}catch{}}
    if(!result){const cached=resultCache.get(cacheKey);if(!cached&&qrRows.length)result={threads:[],warning:e.message};if(!cached&&!result)throw e;if(!cached)return {id,cfg,result:{...result,threads:qrRows},unlinked:false};result={...cached,warning:'연결 지연 · 마지막으로 확인한 내역을 표시합니다.'};}
   }
   if(qrRows.length)result={...result,threads:[...(result.threads||[]),...qrRows]};return {id,cfg,result,unlinked:!cfg.beds_property_id&&!guestMode};
  }));
  if(ids.length&&results.every(r=>r.status==='rejected'))throw Error('목록을 불러오지 못했습니다. 기존 내역을 유지합니다.');
  results.forEach((entry,index)=>{
   if(entry.status==='rejected'){out.warnings.push(branchName(ids[index])+': '+entry.reason.message);return;}
   const {id,cfg,result,unlinked}=entry.value;
   for(const key of ['bookings','threads','logs'])out[key].push(...(result[key]||[]).map(row=>({...row,property_id:id,property_name:cfg.property_name})));
   if(result.warning)out.warnings.push(cfg.property_name+': '+result.warning);
   if(result.synced_at)settingsCache.set(id,{...cfg,synced_at:result.synced_at});
   if(result.synced_at&&(!out.synced_at||result.synced_at<out.synced_at))out.synced_at=result.synced_at;
   if(unlinked)out.warnings.push(cfg.property_name+': Property 설정 → 숙소 정보에서 Beds24 숙소를 연결해주세요.');
   if(action!=='booking_data'&&action!=='sync_booking_data'&&result.bookings?.length>=2000)out.warnings.push(cfg.property_name+': 조회 한도 2,000건입니다. 기간을 줄여주세요.');
  });
  out.bookings.sort((a,b)=>String(a.arrival).localeCompare(String(b.arrival))||String(a.guest_name).localeCompare(String(b.guest_name)));
  out.threads.sort((a,b)=>String(b.sent_at).localeCompare(String(a.sent_at)));out.logs.sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
  return out;
 }
 function parentRoute(){if(view!=='thread')return '';const from=new URLSearchParams(location.hash.split('?')[1]||'').get('from');return ['checkin','today','search','logs','booking-data'].includes(from)?(['today','search'].includes(from)?'checkin':from):'inbox';}
 function updateBackLink(){if(guestMode&&view==='inbox'){$('onlineBack').href='app.html';$('onlineBack').textContent='← Home';return;}const route=parentRoute(),back=$('onlineBack');back.href=view==='menu'?'app.html':'#'+route;back.textContent=view==='menu'?'← Home':view==='thread'?'‹ 목록':'‹ 온라인 관리';if(view==='thread'){$('threadView').querySelector('.back').href='#'+route;$('threadView').querySelector('.back').textContent='‹ '+({checkin:'체크인 list',logs:'AI 승인·로그','booking-data':'예약 Data',inbox:'메시지 목록'}[route]);}}
 function go(route,replace=false){
  propertyPicker?.close?.();const url=location.pathname+location.search+(route?'#'+route:'');
  if(replace)history.replaceState({...history.state,online:true},'',url);else if(location.href!==new URL(url,location.href).href)history.pushState({online:true,onlineParent:location.hash.slice(1)},'',url);
  navigate().catch(e=>status(e.message,true));
 }
 document.addEventListener('click',event=>{
  const a=event.target.closest('a[href^="#"]');if(!a||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  event.preventDefault();const route=a.getAttribute('href').slice(1);if(a.id==='onlineBack'||a.classList.contains('back')){propertyPicker?.close?.();if(history.state?.onlineParent===route){history.back();return;}go(route,true);return;}go(route);
 });
 addEventListener('popstate',()=>navigate().catch(e=>status(e.message,true)));
 function closeSettingsHelp(panel){for(const button of panel.querySelectorAll('summary .help-button')){const help=$(button.getAttribute('aria-controls'));if(help)help.hidden=true;button.setAttribute('aria-expanded','false');}}
 function initSettingsAccordions(){
  for(const panel of $('settingsView').querySelectorAll('.settings-accordion')){
   panel.addEventListener('toggle',()=>{if(!panel.open)closeSettingsHelp(panel);});
   for(const button of panel.querySelectorAll(':scope > summary .help-button'))button.onclick=e=>{e.preventDefault();e.stopPropagation();if(!panel.open)return;const help=$(button.getAttribute('aria-controls')),open=help.hidden;help.hidden=!open;button.setAttribute('aria-expanded',String(open));};
  }
 }
 function resetSettingsAccordions(){for(const panel of $('settingsView').querySelectorAll('.settings-accordion')){panel.open=false;closeSettingsHelp(panel);}}
 function defaultMessageAlertSettings(){return {staff:{enabled:false,mode:'normal',scopes:['all']},owner:{enabled:true,mode:'normal',time_enabled:false,from:'21:00',to:'09:00',no_staff_only:false,scopes:['all']}};}
 function messageScopeInputs(role){return $('messageAlert'+role+'Scopes').querySelectorAll('[data-message-scope]');}
 function refreshMessageAlertControls(){for(const role of ['Staff','Owner']){const enabled=$('messageAlert'+role+'Enabled').checked;$('messageAlert'+role+'Mode').disabled=!enabled;messageScopeInputs(role).forEach(input=>input.disabled=!enabled);}
  const owner=$('messageAlertOwnerEnabled').checked;$('messageAlertTimeEnabled').disabled=$('messageAlertNoStaff').disabled=!owner;const time=owner&&$('messageAlertTimeEnabled').checked;$('messageAlertTimeFrom').disabled=$('messageAlertTimeTo').disabled=!time;$('messageAlertNextDay').hidden=!time||$('messageAlertTimeTo').value>=$('messageAlertTimeFrom').value;formPickers.forEach(p=>p.refresh());
 }
 function renderMessageAlertSettings(v){const fallback=defaultMessageAlertSettings(),cfg=v.online_message_alert||v.online_message_alert_draft||fallback;
  for(const role of ['Staff','Owner']){const key=role.toLowerCase(),r={...fallback[key],...cfg[key]};$('messageAlert'+role+'Enabled').checked=r.enabled;$('messageAlert'+role+'Mode').value=r.mode;for(const input of messageScopeInputs(role))input.checked=r.scopes.includes(input.dataset.messageScope);}
  const owner={...fallback.owner,...cfg.owner};$('messageAlertTimeEnabled').checked=owner.time_enabled;$('messageAlertTimeFrom').value=owner.from;$('messageAlertTimeTo').value=owner.to;$('messageAlertNoStaff').checked=owner.no_staff_only;$('messageAlertDraftState').textContent='';delete $('messageAlertDraftState').dataset.state;refreshMessageAlertControls();
 }
 function readMessageAlertSettings(){const cfg={};for(const role of ['Staff','Owner'])cfg[role.toLowerCase()]={enabled:$('messageAlert'+role+'Enabled').checked,mode:$('messageAlert'+role+'Mode').value,scopes:[...messageScopeInputs(role)].filter(input=>input.checked).map(input=>input.dataset.messageScope)};Object.assign(cfg.owner,{time_enabled:$('messageAlertTimeEnabled').checked,from:$('messageAlertTimeFrom').value,to:$('messageAlertTimeTo').value,no_staff_only:$('messageAlertNoStaff').checked});return cfg;}
 function initMessageAlertSettings(){
  for(const role of ['Staff','Owner']){$('messageAlert'+role+'Enabled').onchange=refreshMessageAlertControls;for(const input of messageScopeInputs(role))input.onchange=()=>{if(input.checked)for(const other of messageScopeInputs(role))if(other!==input&&(input.dataset.messageScope==='all'||other.dataset.messageScope==='all'))other.checked=false;};}
  for(const id of ['messageAlertTimeEnabled','messageAlertTimeFrom','messageAlertTimeTo'])$(id).onchange=refreshMessageAlertControls;
  const form=$('messageAlertDraftForm'),state=$('messageAlertDraftState');form.addEventListener('change',()=>{state.textContent='변경사항을 저장해주세요.';state.dataset.state='dirty';});form.addEventListener('input',()=>{state.textContent='변경사항을 저장해주세요.';state.dataset.state='dirty';});
  form.onsubmit=e=>{e.preventDefault();const property=selectedProperty,config=readMessageAlertSettings();task($('saveMessageAlertDraft'),async()=>{form.inert=true;try{const v=await call('save_message_alert',{config},property),cfg=settingsCache.get(property);cfg.online_message_alert=v.online_message_alert||v.online_message_alert_draft;cfg.online_message_alert_draft=cfg.online_message_alert;settingsCache.set(property,cfg);if(selectedProperty===property){settings=cfg;renderMessageAlertSettings(cfg);state.textContent='저장했습니다. 이후 알림부터 적용됩니다.';state.dataset.state='saved';}}finally{form.inert=false;}});};
 }

 renderStatusFilters();initInboxFilters();initBookingFilters();initAutoSettings();initSettingsAccordions();initMessageAlertSettings();
 $('settingsForm').onsubmit=e=>{e.preventDefault();task(e.submitter,async()=>{await call('save_settings',{beds_property_id:settings.beds_property_id,ai_mode:$('aiMode').value});updateSettings(await call('settings'));status('AI 응대 설정을 저장했습니다.');});};
 $('copyWebhook').onclick=e=>task(e.currentTarget,async()=>{try{await navigator.clipboard.writeText($('webhookUrl').value);status(settings.property_name+' 지점의 웹훅 주소를 복사했습니다.');}catch{$('webhookUrl').focus();$('webhookUrl').select();status('주소를 선택했습니다. 길게 눌러 복사하거나 Ctrl+C를 누르세요.');}});
 initCheckin();initCleaning();initInboxSearch();initBookingSearch();
 $('refreshBookingData').onclick=e=>task(e.currentTarget,()=>loadBookingData(true));
 $('saveBookingAlert').onclick=e=>task(e.currentTarget,async()=>{const config={enabled:$('bookingAlertEnabled').checked,notify_staff:$('bookingAlertStaff').checked,staff_mode:$('bookingStaffMode').value,notify_owner:$('bookingAlertOwner').checked,owner_mode:$('bookingOwnerMode').value};const v=await call('save_booking_alert',{config});settings.same_day_alert=v.same_day_alert;settingsCache.set(selectedProperty,settings);$('bookingAlertState').textContent='알림 설정을 저장했습니다.';});
 $('refreshBookings').onclick=e=>task(e.currentTarget,()=>loadBookings(true));$('refreshInbox').onclick=e=>task(e.currentTarget,()=>loadInbox(true));$('refreshThread').onclick=e=>task(e.currentTarget,()=>loadThread(true));$('refreshLogs').onclick=e=>task(e.currentTarget,loadLogs);
 $('makeDraft').onclick=e=>task(e.currentTarget,async()=>{status('AI가 이 지점의 안내 DATA로 답변을 작성하고 있습니다.');await call('draft',{booking_id:bookingId},threadProperty);await loadThread();status('생성 결과를 확인해주세요. 승인 전에는 발송되지 않습니다.');});
 function mountThreadTranslation(){
  threadPicker?.destroy?.();const form=$('replyForm');form.querySelector('.translation-compose')?.remove();form.querySelector('.translation-controls')?.remove();form.querySelector('.reply-heading').insertAdjacentHTML('beforeend',translationControlsMarkup());$('replyBody').insertAdjacentHTML('afterend',translationComposerMarkup(true));
  threadPicker=bindTranslationComposer(form,threadComposer,threadProperty,bookingId,(button,fn)=>task(null,async()=>{sending=true;form.querySelectorAll('button').forEach(b=>b.disabled=true);$('replyBody').disabled=true;try{await fn();}finally{sending=false;form.querySelectorAll('button').forEach(b=>b.disabled=false);$('replyBody').disabled=false;}}));
 }

 $('replyBody').oninput=()=>{sendId=null;resetTranslation($('replyForm'),threadComposer);};$('replyForm').onsubmit=e=>{e.preventDefault();const tr=threadComposer.translation;task($('sendButton'),()=>{if(tr&&$('replyBody').value.trim()!==tr.original)throw Error('원문이 바뀌었습니다. 번역을 다시 만들어주세요.');sendId ||= crypto.randomUUID();return send(tr?.text||$('replyBody').value,sendId,tr?.id);});};
 $('incomingLanguage').innerHTML=Object.entries(languageNames).filter(([value])=>value!=='auto').map(([value,label])=>`<option value="${value}">${label}</option>`).join('');
 incomingPicker=omgSelectPicker.mount($('incomingLanguage'),{title:'기본 번역 언어'});
 $('incomingLanguage').onchange=()=>task(null,async()=>{const property=selectedProperty,select=$('incomingLanguage'),target=select.value;select.disabled=true;$('incomingLanguageState').textContent='저장 중…';try{const v=await call('save_translation_language',{target},property),cfg=settingsCache.get(property);cfg.incoming_translation_language=v.incoming_translation_language;settingsCache.set(property,cfg);if(selectedProperty===property)settings=cfg;$('incomingLanguageState').textContent='저장했습니다.';}catch(e){$('incomingLanguageState').textContent=e.message;throw e;}finally{select.value=incomingTarget(property);select.disabled=false;incomingPicker?.refresh();}});
 for(const id of ['aiMode','bookingStaffMode','bookingOwnerMode','messageAlertStaffMode','messageAlertOwnerMode'])formPickers.push(omgSelectPicker.mount($(id),{title:({aiMode:'온라인 메시지 AI 응대',dateBasis:'조회 기준',bookingStaffMode:'직원 당일 예약 알림',bookingOwnerMode:'관리자 당일 예약 알림',messageAlertStaffMode:'온라인 메시지 근로자 알림 강도',messageAlertOwnerMode:'온라인 메시지 관리자 알림 강도'})[id]}));
 const initialRoute=location.hash.slice(1);if(initialRoute&&!history.state?.online){history.replaceState({online:true},'',location.pathname+location.search);if(initialRoute.startsWith('thread/')){const from=new URLSearchParams(initialRoute.split('?')[1]||'').get('from'),parent=['checkin','today','search','logs','booking-data'].includes(from)?(['today','search'].includes(from)?'checkin':from):'inbox';history.pushState({online:true,onlineParent:''},'','#'+parent);history.pushState({online:true,onlineParent:parent},'','#'+initialRoute);}else history.pushState({online:true,onlineParent:''},'','#'+initialRoute);}else history.replaceState({...history.state,online:true},'',location.href);
 if(isStaff){document.querySelectorAll('#menuView a[href="#settings"],#menuView a[href="#logs"],#menuView a[href="revenue.html"],#menuView a[href="rates.html"]').forEach(el=>el.hidden=true);$('arrivalEstimatesButton')?.remove();}
 document.body.classList.remove('online-initializing');document.body.dataset.role=isStaff?'staff':'owner';
 const propertyFromAI=!isStaff&&!guestMode&&initialRoute==='settings'?new URLSearchParams(location.search).get('property_id'):null;
 const initialSettings=await call('settings',{},propertyFromAI||undefined);if(!preferenceDirty&&!hasLocalPeriod&&readPeriod(initialSettings.message_period)){try{localStorage.setItem(preferenceKey,JSON.stringify(initialSettings.message_period));}catch{}}periodLabel();updateSettings(initialSettings);await navigate();if(propertyFromAI&&view==='settings')$('settingsForm').closest('details').open=true;
 setInterval(async()=>{if(document.hidden||busy||sending||switching)return;busy=true;try{if(view==='thread')await loadThread();else if(view==='inbox'){await loadInbox();maybeSyncInbox();}else if(view==='logs')await loadLogs();else if(view==='booking-data')await loadBookingData();else if(view==='cleaning'){cleaningLabels();await loadCleaning();}else if(view==='checkin'){renderCheckin();await loadBookings();}else if(view==='menu'){updateConnectionSummary();await Promise.all([loadInbox(),loadBookingCount()]);}}catch{/* foreground actions show actionable errors */}finally{busy=false;}},12000);
})().catch(e=>{document.body.classList.remove('online-initializing');const el=document.getElementById('status');el.textContent=e.message;el.className='error';});

