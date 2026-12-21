import {assignmentReport,splitStay,dayPolicy,quote,calendarSize,stackRoom,maxStack,DAY,groups,rooms,statusNames,channelNames,defaults,iso,todayStamp,sanitizeSettings,sampleBookings,canMove,moveBooking,toggleStatus,barBounds} from './pms-calendar-model.mjs?v=20261218-pms11';
import {statusIcon,channelIcon} from './pms-calendar-icons.mjs?v=20261218-pms11';

const $=id=>document.getElementById(id),mobile=()=>innerWidth<=700;
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const read=k=>{try{return JSON.parse(localStorage.getItem(k))}catch{return null}},write=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}};
let session,today,start,mode='week',settings,settingsKey,dataKey,bookings,days=7,dayWidth=100,folded=mobile(),armed=null,menuId=null,detailId=null,drag=null,hold=null,suppressClickUntil=0,toastTimer,scrollFrame;
const short=v=>{const d=new Date(v);return `${d.getUTCMonth()+1}.${d.getUTCDate()}`};
const full=v=>iso(v).replaceAll('-','.');
function notify(text){clearTimeout(toastTimer);$('toast').textContent=text;$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,3200)}
let branches=[],selected=[],draft=null;
const byBranch=id=>branches.find(p=>p.id===id);
async function loadBranches(config){
 const own={property_id:session.propertyId||config.property?.property_id||'own',property_name:config.property?.property_name||'본지점',is_own:true};
 let list=[];
 try{
  const {data,error}=await window.omgSupabase.rpc('list_property_shares',{p_access_token:session.accessToken});
  if(error||!data?.ok)throw Error();
  list=data.properties.filter(p=>p.is_own||p.permissions?.length);
 }catch{notify('지점 목록을 불러오지 못해 본지점만 표시합니다.')}
 if(!list.some(p=>p.is_own))list.unshift(own);
 branches=list.map(p=>({id:String(p.property_id),name:p.property_name||'본지점',own:p.is_own}));
 const saved=read(settingsKey+'-branches');
 selected=Array.isArray(saved)?[...new Set(saved.filter(id=>byBranch(id)))]:[];
 if(!selected.length)selected=[branches.find(p=>p.own).id];
 const control=window.omgPropertySelector.mountStatic({
  host:$('branchPicker'),properties:list,alwaysShow:true,
  async onChange(ids){
   disarm();hideMenu();
   selected=[...selected.filter(id=>ids.includes(id)),...ids.filter(id=>!selected.includes(id))];
   write(settingsKey+'-branches',selected);
   const version=++branchVersion;showOrder();$('viewport').scrollTop=0;
   $('syncState').hidden=false;$('syncState').textContent='선택한 지점 불러오는 중…';$('viewport').inert=true;
   await fetchSpaces();if(version!==branchVersion)return;const previous=bookings;const known=new Set(previous.map(b=>b.branch));loadBookings();bookings=bookings.filter(b=>!known.has(b.branch)).concat(previous);render();$('viewport').inert=false;const failed=selected.some(id=>unavailable.has(id));$('syncState').hidden=!failed&&!writes.size;$('syncState').textContent=failed?'지점 정보를 불러오지 못했습니다. 새로고침해 주세요.':writes.size?'서버 저장 중…':'';
  }
 });
 control.setSelectedIds(selected,false);
 function showOrder(){
  const root=control.root;
  for(const input of root.querySelectorAll('input[data-id]')){
   const rank=selected.indexOf(input.dataset.id)+1;
   const label=input.closest('label');
   if(rank)label.dataset.order=String(rank);
   else delete label.dataset.order;
  }
  if(selected.length<branches.length||branches.length===1){
   const name=byBranch(selected[0]).name;
   root.querySelector('.property-picker-name').textContent=name;
   const button=root.querySelector('button');
   button.title=selected.map(id=>byBranch(id).name).join(', ');
   button.setAttribute('aria-label','지점 선택 · '+button.title);
  }
 }
 showOrder();
}
// Each managing property has a separate sandbox for each branch.
const spaceLoads=new Map(), loadedSpaces=new Set();
let branchVersion=0;
const spaces=new Map(), unavailable=new Set(), writes=new Map(), assignmentReady=new Set();
const catalogFor=id=>spaces.get(id)?.catalog;
const layout=id=>catalogFor(id)?.map(t=>[t.name,t.rooms.map(r=>r.label)])||groups;
const numbers=id=>layout(id).flatMap(g=>g[1]);
const roomNumber=row=>spaces.has(row.dataset.branch)?row.dataset.room:Number(row.dataset.room);
const roomType=(id,room)=>catalogFor(id)?.find(t=>t.rooms.some(r=>r.label===room));
const stayType=b=>roomType(b.branch,b.room)||catalogFor(b.branch)?.find(t=>t.id===b.typeId);
const stayLabel=b=>b.room==null?"미배정":b.room+"호";
const roomId=(id,room)=>roomType(id,room)?.rooms.find(r=>r.label===room)?.id;
async function trial(id,extra={}){
 const {data,error}=await window.omgSupabase.rpc('pms_trial',{p_access_token:session.accessToken,p_branch:id,...extra});
 if(error||!data?.ok)throw Error(data?.code==='conflict'?'다른 기기에서 수정했습니다. 새로고침 후 다시 시도해 주세요.':'서버 연결 또는 지점 권한을 확인해 주세요.');
 return data;
}
async function fetchSpaces(ids=selected){
 await Promise.all(branches.filter(p=>ids.includes(p.id)).map(async p=>{
  // Local preview fixtures use non-UUID branch identifiers.
  if(!/^[0-9a-f-]{36}$/i.test(p.id)||loadedSpaces.has(p.id))return;
  if(spaceLoads.has(p.id))return spaceLoads.get(p.id);
  const job=(async()=>{try{
   const {workspace,format}=await trial(p.id);
   if(format===2)assignmentReady.add(p.id);
   if(workspace){spaces.set(p.id,workspace);if(bookings)bookings=bookings.filter(b=>b.branch!==p.id).concat(savedStays(p.id));}loadedSpaces.add(p.id);unavailable.delete(p.id);
  }catch{unavailable.add(p.id)}finally{spaceLoads.delete(p.id)}})();spaceLoads.set(p.id,job);return job;
 }));
}
function savedStays(id){
 const w=spaces.get(id),labels=new Map(w.catalog.flatMap(t=>t.rooms.map(r=>[r.id,r.label])));
 return w.stays.map(b=>({...b,room:labels.get(b.roomId)??null,typeId:b.typeId||w.catalog.find(t=>t.rooms.some(r=>r.id===b.roomId))?.id,branch:id,nights:(b.out-b.in)/DAY,statuses:[...b.statuses]}));
}
function persist(id,summary,catalog=catalogFor(id)){
 const w=spaces.get(id);
 const stays=structuredClone(w?bookings.filter(b=>b.branch===id).map(b=>{
  const {room,branch,...values}=b;
  return {...values,roomId:room==null?null:roomId(id,room),typeId:stayType(b)?.id};
 }):[]);
 const data={catalog,stays,summary,format:2};
 const job=(writes.get(id)||Promise.resolve()).then(async()=>{
  if(unavailable.has(id))throw Error('새로고침 후 다시 시도해 주세요.');
  const {revision}=await trial(id,{p_revision:w?.revision||0,p_data:data});
  const history=[{summary,changed_at:new Date().toISOString()},...(w?.history||[])].slice(0,30);
  const updated={revision,catalog,stays,history};
  if(w)Object.assign(w,updated);else spaces.set(id,updated);
 });
 writes.set(id,job);
 $('syncState').hidden=false;$('syncState').textContent='서버 저장 중…';
 return job.catch(e=>{
  unavailable.add(id);
  if(spaces.has(id))bookings=bookings.filter(b=>b.branch!==id).concat(savedStays(id));
  render();
  $('syncState').textContent='저장 실패 · '+e.message;
  throw e;
 }).finally(()=>{
  if(writes.get(id)===job)writes.delete(id);
  if(!writes.size&&!unavailable.size)$('syncState').hidden=true;
 });
}
function saveStay(b,summary){
 if(!spaces.has(b.branch)){saveDemo();return}
 persist(b.branch,summary).catch(e=>notify(e.message));
}
window.addEventListener('beforeunload',e=>{if(writes.size){e.preventDefault();e.returnValue=''}});
let editor,site,original;
const newRoom=()=>({id:crypto.randomUUID(),label:''});
const newType=()=>({id:crypto.randomUUID(),name:'',capacity:2,price:68000,rooms:[newRoom()]});
function openSite(id){
 site=id;$('siteChoice').value=id;
 const saved=spaces.get(id);
 editor=structuredClone(saved?.catalog||[newType()]);
 original=JSON.stringify(editor);
 $('roomHelp').textContent=saved?'같은 관리 계정의 기기에서 공유됩니다. 예약이 있는 객실은 삭제할 수 없습니다.':'저장하면 이 지점은 예시 달력 대신 빈 달력으로 시작합니다. 기존 기기 예시 예약은 옮기지 않습니다.';
 $('roomError').textContent=unavailable.has(id)?'서버를 확인할 수 없습니다. 새로고침해 주세요.':'';
 $('changes').innerHTML=saved?.history.map(h=>'<p>'+esc(new Date(h.changed_at).toLocaleString('ko-KR'))+' · '+esc(h.summary)+'</p>').join('')||'<p>아직 변경 이력이 없습니다.</p>';
 drawEditor();
}
function countRooms(){
 $('roomCount').textContent=editor.length+'개 타입 · '+editor.reduce((sum,t)=>sum+t.rooms.length,0)+'실';
 $('saveRooms').disabled=unavailable.has(site)||!editor.length||original===JSON.stringify(editor);
}
function ruleEditor(t){
 const items=t.rules||[];
 return `<details ${t.expand?'open':''}><summary>기간별 가격 배율 · 판매 제한 (${items.length})</summary>
 <p>종료일 포함 · 겹치는 날짜는 아래 설정을 우선 적용합니다. 기존 예약 금액은 유지됩니다.</p>
 ${items.map((r,k)=>`<div class="rule" data-rule="${k}">
 <div class="line"><label>시작일<input type="date" data-key="from" value="${esc(r.from)}"></label><label>종료일<input type="date" data-key="to" value="${esc(r.to)}"></label></div>
 <div class="line"><label>가격 배율(%)<input type="number" data-key="percent" value="${esc(r.percent)}"></label><label>최소 숙박(박)<input type="number" data-key="min" value="${esc(r.min)}"></label><label>최대 숙박(박)<input type="number" data-key="max" value="${esc(r.max)}"></label></div>
 <div class="line"><label>판매 상태<select data-key="sale">${Object.entries({open:'판매 가능',closed:'판매 중지',noin:'체크인 제한',noout:'체크아웃 제한'}).map(([key,label])=>`<option value="${key}" ${r.sale===key?'selected':''}>${label}</option>`).join('')}</select></label></div>
 <button data-op="dropRule">기간 삭제</button></div>`).join('')}
 <button data-op="rule">＋ 기간 추가</button></details>`;
}
function drawEditor(){
 const actions=(i,n)=>'<button data-op="up" aria-label="위로" '+(!i?'disabled':'')+'>↑</button><button data-op="down" aria-label="아래로" '+(i===n-1?'disabled':'')+'>↓</button><button class="remove" data-op="remove">삭제</button>';
 $('catalog').innerHTML=editor.map((t,i)=>`<section data-type="${i}">
 <div class="line"><b>객실 타입 ${i+1}</b>${actions(i,editor.length)}</div>
 <div class="line"><label>타입명<input data-key="name" value="${esc(t.name)}" maxlength="40" placeholder="싱글"></label>
 <label>정원<input data-key="capacity" type="number" min="1" max="100" value="${esc(t.capacity)}"></label>
 <label>기본가(원)<input data-key="price" type="number" min="0" max="999999999" value="${esc(t.price)}"></label></div>
 ${t.rooms.map((r,j)=>`<div class="line" data-index="${j}"><input aria-label="객실번호" placeholder="101 또는 R1" maxlength="20" data-key="label" value="${esc(r.label)}">${actions(j,t.rooms.length)}</div>`).join('')}
 <button data-op="add" class="add-room">＋ 객실 추가</button>${ruleEditor(t)}</section>`).join('');
 countRooms();
}
function setupRooms(){
 const dialog=$('roomsDialog'),picker=$('siteChoice');
 const discard=()=>original===JSON.stringify(editor)||confirm('저장하지 않은 변경사항을 버릴까요?');
 $('manageRooms').onclick=()=>{
  if(writes.size)return notify('저장이 끝난 뒤 다시 열어 주세요.');
  hideMenu();disarm();if(mobile())sidebar(true);
  picker.innerHTML=branches.map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  openSite(selected[0]);dialog.showModal();
 };
 picker.onchange=async()=>{if(!discard()){picker.value=site;return;}const id=picker.value;dialog.inert=true;try{await fetchSpaces([id]);openSite(id);}finally{dialog.inert=false;}};
 $('exitRooms').onclick=()=>{if(discard())dialog.close()};
 dialog.oncancel=e=>{if(dialog.inert||!discard())e.preventDefault()};
 $('addType').onclick=()=>{editor.push(newType());drawEditor();$('catalog').lastElementChild.querySelector('input').focus()};
 $('catalog').oninput=e=>{
  const el=e.target,t=editor[el.closest('section').dataset.type],row=el.closest('[data-index]');
  $('roomError').textContent='';
  const rule=el.closest('[data-rule]');
  const item=rule?t.rules[rule.dataset.rule]:row?t.rooms[row.dataset.index]:t;
  item[el.dataset.key]=el.type==='number'&&el.value!==''?Number(el.value):el.value;
  countRooms();
 };
 $('catalog').onclick=e=>{
  const op=e.target.dataset.op;if(!op)return;
  const i=Number(e.target.closest('section').dataset.type),row=e.target.closest('[data-index]');
  const list=row?editor[i].rooms:editor,k=row?Number(row.dataset.index):i;
  if(op==='rule'||op==='dropRule'){
   const t=editor[i];t.rules??=[];t.expand=true;
   if(op==='rule')t.rules.push({from:iso(start),to:iso(start+6*DAY),percent:100,min:1,max:365,sale:'open'});
   else t.rules.splice(Number(e.target.closest('[data-rule]').dataset.rule),1);
   drawEditor();return;
  }
  if(op==='add')editor[i].rooms.push(newRoom());
  else if(op==='remove'){
   const removed=row?[list[k]]:list[k].rooms;
   if(spaces.get(site)?.stays.some(b=>removed.some(r=>r.id===b.roomId)||(!row&&b.typeId===list[k].id)))return alert('예약이 있는 객실은 먼저 예약을 이동해 주세요.');
   if(!confirm('선택한 항목을 목록에서 삭제할까요?'))return;
   list.splice(k,1);
  }else{const n=k+(op==='up'?-1:1);[list[k],list[n]]=[list[n],list[k]]}
  drawEditor();
  if(op==='add')$('catalog').children[i].querySelector('[data-index]:last-of-type input').focus();
 };
 $('saveRooms').onclick=async()=>{
  const data=structuredClone(editor),names=new Set(),labels=new Set();
  const fail=msg=>{$('roomError').textContent=msg;$('roomError').scrollIntoView({block:'nearest'})};
  if(data.length>100)return fail('최대 100개 타입까지 등록할 수 있습니다.');
  for(const t of data){
   delete t.expand;
   if((t.rules||[]).some(r=>!r.from||!r.to||r.from>r.to||![r.percent,r.min,r.max].every(Number.isInteger)||r.percent<1||r.percent>1000||r.min<1||r.min>r.max||r.max>365))return fail('기간과 배율(1~1000%), 숙박 제한(1~365박)을 확인해 주세요.');
   t.name=t.name.trim();
   if(!t.name||names.has(t.name.toLowerCase()))return fail('타입명을 중복 없이 입력해 주세요.');
   names.add(t.name.toLowerCase());
   if(!Number.isInteger(t.capacity)||t.capacity<1||t.capacity>100||!Number.isInteger(t.price)||t.price<0||t.price>999999999)return fail('정원은 1~100명, 기본가는 0~999,999,999원으로 입력해 주세요.');
   if(!t.rooms.length)return fail('타입마다 객실을 한 개 이상 추가해 주세요.');
   for(const r of t.rooms){
    r.label=r.label.trim();
    if(!/^[가-힣a-zA-Z0-9_-]{1,20}$/.test(r.label)||labels.has(r.label.toLowerCase()))return fail('객실번호는 중복 없이 한글, 영문, 숫자, - 또는 _로 입력해 주세요.');
    labels.add(r.label.toLowerCase());
   }
  }
  if(labels.size>500)return fail('지점당 최대 500실까지 등록할 수 있습니다.');
  dialog.inert=true;
  try{
   await persist(site,'객실 구성 변경 · '+labels.size+'실',data);
   bookings=bookings.filter(b=>b.branch!==site).concat(savedStays(site));
   dialog.close();render();notify(byBranch(site).name+' 객실을 저장했습니다.');
  }catch(e){fail(e.message)}finally{dialog.inert=false}
 };
}

function branchKey(p){return p.own?dataKey:dataKey+':'+p.id}
function saveDemo(){
 for(const p of branches){
  if(spaces.has(p.id)||unavailable.has(p.id))continue;
  const rows=bookings.filter(b=>b.branch===p.id).map(b=>b.id.startsWith('new-')?b:{id:b.id,room:b.room,statuses:b.statuses});
  write(branchKey(p),{day:iso(today),rows});
 }
}
function loadBookings(reset=false){
 bookings=branches.flatMap((p,i)=>{
  if(spaces.has(p.id))return savedStays(p.id);
  if(unavailable.has(p.id)||/^[0-9a-f-]{36}$/i.test(p.id)&&!loadedSpaces.has(p.id))return [];
  const sample=sampleBookings(today-i*DAY).map(b=>({...b,branch:p.id,id:p.own?b.id:'site-'+p.id+'-'+b.id}));
  const saved=reset?null:read(branchKey(p));
  if(saved?.day!==iso(today)||!Array.isArray(saved.rows))return sample;
  const map=new Map(saved.rows.map(r=>[r?.id,r]));
  const restored=sample.map(b=>({...b,room:map.get(b.id)?.room??b.room}));
  for(const r of map.values()){
   if(typeof r?.id==='string'&&/^new-[a-f0-9-]+$/.test(r.id)&&typeof r.name==='string'&&Object.hasOwn(channelNames,r.channel)&&
    Number.isFinite(r.price)&&Number.isFinite(r.in)&&Number.isFinite(r.out)&&r.out>r.in&&r.out<=8640000000000000&&r.in>=-8640000000000000)
    restored.push({...r,branch:p.id,nights:(r.out-r.in)/DAY});
  }
  for(const b of restored){
   const flags=map.get(b.id)?.statuses;
   b.statuses=Array.isArray(flags)?flags.filter(s=>statusNames.includes(s)):[];
  }
  return restored.some(b=>!rooms.includes(b.room))||rooms.some(room=>stackRoom(restored.filter(b=>b.room===room)).count>maxStack)?sample:restored;
 });
}
const rate=d=>[0,6].includes(new Date(d).getUTCDay())?120:100;
const nightly=(room,d,id)=>spaces.has(id)?dayPolicy(roomType(id,room),d).price:(68000+groups.findIndex(([,rs])=>rs.includes(room))*9000)*rate(d)/100;
function metrics(room,dates,branch){
 const row=(key,label,value)=>`<div class="metric-row" data-metric="${key}"><div class="corner">${label}</div>${dates.map(d=>`<div class="metric">${value(d)}</div>`).join('')}</div>`;
 return (settings.price?row('price','가격',d=>nightly(room,d,branch).toLocaleString('ko-KR')):'')+
 (settings.multiplier?row('multiplier','가격 배율',d=>(spaces.has(branch)?dayPolicy(roomType(branch,room),d).percent:rate(d))+'%'):'');
}
function occupied(branch,room,a,z){
 return bookings.some(b=>b.branch===branch&&b.room===room&&b.in<z&&b.out>a);
}
function openNew(cell){
 const row=cell.closest('.room-row'),branch=row.dataset.branch,room=roomNumber(row),date=Number(cell.dataset.date);
 if(occupied(branch,room,date,date+DAY))return notify('이미 예약된 날짜입니다.');
 hideMenu();disarm();draft={branch,room,typeId:roomType(branch,room)?.id};
 $('stayForm').reset();$('newError').textContent='';
 $('newTitle').textContent=byBranch(branch).name+' · '+room+'호';
 $('newIn').value=iso(date);$('newOut').value=$('newOut').min=iso(date+DAY);
 $('newPrice').value=nightly(room,date,branch);
 showForm(false);
}
function draftType(){return draft.room==null?catalogFor(draft.branch)?.find(t=>t.id===draft.typeId):roomType(draft.branch,draft.room)}
function showForm(edit){
 $('newTypeField').hidden=draft.room!=null;
 if(draft.room==null){$('newType').innerHTML=catalogFor(draft.branch).map(t=>`<option value="${esc(t.id)}"${t.id===draft.typeId?' selected':''}>${esc(t.name)}</option>`).join('');}
 $('newStay').querySelector('header b').textContent=edit?'예약 수정':draft.copy?'예약 복사':'새 예약';
 $('stayForm').querySelector('button').textContent=edit?'변경 저장':draft.copy?'미배정 예약으로 저장':'가상 예약 생성';
 $('newStay').querySelector('.demo-note').textContent=draft.copy?'원본은 그대로 유지됩니다. 날짜나 객실 타입을 바꾸면 금액을 다시 계산합니다. 체크인과 발송 상태는 복사되지 않습니다.':spaces.has(draft.branch)?'관리 계정에 저장되는 가상 예약입니다. 실제 고객 정보는 입력하지 마세요.':'이 기기에서만 사용하는 가상 예약입니다. 예시 이름을 입력해 주세요.';
 $('newStay').showModal();
}
function setupCreation(){
 $('newChannel').innerHTML=['direct','booking','airbnb','agoda'].map(k=>`<option value="${k}">${channelNames[k]}</option>`).join('');
 $('dismissNew').onclick=()=>$('newStay').close();$('newStay').oncancel=e=>{if($('newStay').inert)e.preventDefault()};
 $('newType').onchange=()=>{draft.typeId=$('newType').value;$('newIn').onchange()};
 $('newIn').onchange=$('newOut').onchange=()=>{
  const a=$('newIn').valueAsNumber;
  if(!Number.isFinite(a))return;
  $('newOut').min=iso(a+DAY);
  if(!($('newOut').valueAsNumber>a))$('newOut').value=iso(a+DAY);
  const nights=($('newOut').valueAsNumber-a)/DAY;
  if(spaces.has(draft.branch)){
   const q=quote(draftType(),a,$('newOut').valueAsNumber);
   $('newError').textContent=q.error||'';$('newPrice').value=q.total??'';return;
  }
  const week=nightly(draft.room,0,draft.branch)*5+nightly(draft.room,2*DAY,draft.branch)*2;
  let price=Math.floor(nights/7)*week;
  for(let i=0;i<nights%7;i++)price+=nightly(draft.room,a+i*DAY,draft.branch);
  $('newPrice').value=price;
 };
 $('stayForm').onsubmit=async e=>{
  e.preventDefault();
  if(unavailable.has(draft.branch)||writes.has(draft.branch))return;
  const a=$('newIn').valueAsNumber,z=$('newOut').valueAsNumber,name=$('newName').value.trim();
  const error=msg=>$('newError').textContent=msg;
  if(!name)return error('이름을 입력해 주세요.');
  if(!(z>a))return error('체크아웃은 체크인 이후로 선택해 주세요.');
  const old=draft.edit?bookings.find(b=>b.id===draft.edit):null;
  if(spaces.has(draft.branch)&&(!old||a!==old.in||z!==old.out||old.typeId!==draft.typeId)){
   const q=quote(draftType(),a,z);
   if(q.error)return error(q.error);
  }
  const inUse=bookings.some(b=>b!==old&&b.branch===draft.branch&&b.room===draft.room&&b.in<z&&b.out>a);
  if(draft.room!=null&&inUse&&(!old||a!==old.in||z!==old.out))return error('선택한 기간에 기존 예약이 있습니다.');
  if(!Number.isInteger($('newPrice').valueAsNumber)||$('newPrice').valueAsNumber<0)return error('금액을 확인해 주세요.');
  const b=old||{branch:draft.branch,room:draft.room,id:'new-'+crypto.randomUUID(),created:Date.now()+9*3600000,statuses:[]};
  Object.assign(b,{typeId:draft.typeId,name,in:a,out:z,nights:(z-a)/DAY,channel:$('newChannel').value,price:$('newPrice').valueAsNumber});
  if(!old)bookings.push(b);
  if(spaces.has(b.branch)){
   $('newStay').inert=true;
   try{await persist(b.branch,stayLabel(b)+' 예약 '+(old?'수정':draft.copy?'복사':'생성'))}
   catch(e){return error(e.message)}
   finally{$('newStay').inert=false}
  }else saveDemo();
  $('newStay').close();
  if(old||draft.copy)closeDetail();
  if(z<=start||a>=start+days*DAY)start=a;
  render();if($('assignmentDialog').open)drawAssignment();notify(old?'가상 예약을 수정했습니다.':draft.copy?'미배정 예약으로 복사했습니다.':'가상 예약을 생성했습니다.');
 };
}
function branchReport(id){
 return assignmentReport(catalogFor(id),bookings.filter(b=>b.branch===id),start,start+days*DAY);
}
function drawAssignment(){
 const id=$('assignmentBranch').value,configured=spaces.has(id)&&assignmentReady.has(id)&&!unavailable.has(id);
 $('assignmentPeriod').textContent=full(start)+' ~ '+full(start+(days-1)*DAY)+' · 가상 예약';
 $('newWaiting').disabled=!configured||writes.has(id);
 if(!configured){
  $('assignmentSummary').textContent=!assignmentReady.has(id)?'객실 배정 기능은 서버 업데이트 후 사용할 수 있습니다.':'객실 관리에서 객실 구성을 먼저 저장해 주세요.';
  $('assignmentList').innerHTML='';return;
 }
 const r=branchReport(id),rows=bookings.filter(b=>b.branch===id&&b.in<start+days*DAY&&b.out>start);
 $('assignmentSummary').innerHTML=`<div><strong>${r.waiting.length}</strong>미배정</div><div><strong>${r.clashes.size}</strong>중복 예약</div><div><strong>${r.shortages.length}</strong>타입 초과 기간</div>`;
 const warnings=r.shortages.map(x=>`<p class="shortage">${esc(x.type.name)} · ${short(x.start)}~${short(x.end-DAY)} · ${x.missing}실 부족</p>`).join('');
 const groups=[['미배정 예약',r.waiting],['객실 중복 예약',rows.filter(b=>r.clashes.has(b.id))],['기타 타입 초과 예약',rows.filter(b=>r.excess.has(b.id)&&!r.clashes.has(b.id)&&b.room!=null)]];
 $('assignmentList').innerHTML=warnings+groups.map(([title,items])=>`<h3>${title}</h3>${items.length?items.sort((a,b)=>a.in-b.in).map(b=>`<div class="assignment-item"><div><b>${esc(b.name)}</b><small>${short(b.in)}~${short(b.out)} · ${esc(stayType(b)?.name||'')} · ${esc(stayLabel(b))}</small></div><button data-detail="${esc(b.id)}">상세</button><button data-res="${esc(b.id)}">배정 ›</button></div>`).join(''):'<p>없음</p>'}`).join('');
}
function openAssignments(){
 if(mobile())sidebar(true);hideMenu();disarm();
 $('assignmentBranch').innerHTML=selected.map(id=>`<option value="${esc(id)}">${esc(byBranch(id).name)}</option>`).join('');
 $('assignmentBranch').value=selected.find(id=>spaces.has(id)&&!unavailable.has(id))||selected[0];
 drawAssignment();$('assignmentDialog').showModal();
}
let assigning=null,splitting=null;
function openAssignStay(b){
 if(!assignmentReady.has(b.branch)||unavailable.has(b.branch)||writes.has(b.branch))return notify('저장이 끝난 뒤 다시 시도해 주세요.');
 assigning=b.id;
 $('assignTitle').textContent=b.name+' · 객실 배정';
 $('assignDates').textContent=short(b.in)+'~'+short(b.out)+' · '+stayLabel(b);
 $('assignRoom').innerHTML='<option value="">객실 선택</option>'+catalogFor(b.branch).map(t=>`<optgroup label="${esc(t.name)}">${t.rooms.map(r=>{
  const same=r.label===b.room,over=bookings.some(x=>x!==b&&x.branch===b.branch&&x.room===r.label&&x.in<b.out&&x.out>b.in);
  const allowed=same||canMove(bookings.filter(x=>x.branch===b.branch),b.id,r.label,numbers(b.branch));
  return `<option value="${esc(r.label)}"${same?' selected':''}${allowed?'':' disabled'}>${esc(r.label)}${over?' (중복 예약)':''}</option>`;
 }).join('')}</optgroup>`).join('');
 $('assignError').textContent='';$('releaseRoom').disabled=b.room==null || b.statuses.includes('Checkin') || b.statuses.includes('Checkout');
 $('assignStay').showModal();
}
async function finishAssignment(room){
 const b=bookings.find(b=>b.id===assigning);
 if(!b||writes.has(b.branch)||unavailable.has(b.branch))return;
 const old=stayType(b),target=room==null?old:roomType(b.branch,room);
 const error=msg=>$('assignError').textContent=msg;
 if(!target)return error('객실 타입을 확인해 주세요.');
 if(room===b.room){$('assignStay').close();return}
 if(room==null&&(b.statuses.includes('Checkin')||b.statuses.includes('Checkout')))return error('체크인한 예약은 미배정으로 변경할 수 없습니다.');
 if(room!=null&&!canMove(bookings.filter(x=>x.branch===b.branch),b.id,room,numbers(b.branch)))return error('객실 동시 예약은 최대 3건까지 가능합니다.');
 if(old?.id!==target.id&&!confirm('객실 타입을 '+old?.name+'에서 '+target.name+'으로 변경할까요?'))return;
 if(room!=null&&bookings.some(x=>x!==b&&x.branch===b.branch&&x.room===room&&x.in<b.out&&x.out>b.in)&&!confirm('선택한 객실에는 겹치는 예약이 있습니다. 그래도 배정할까요?'))return;
 // Room assignment changes neither dates nor booking amount.
 b.room=room;b.typeId=target.id;b.statuses=b.statuses.filter(s=>s!=='Pinsent');
 $('assignStay').inert=true;
 try{
  await persist(b.branch,stayLabel(b)+' 객실 배정 변경');
  $('assignStay').close();render();
  if($('assignmentDialog').open)drawAssignment();
  if($('reservationDialog').open){$('roomHeading').textContent=byBranch(b.branch).name+' · '+stayLabel(b);$('summaryRow').querySelector('span').textContent=stayLabel(b);renderInfo()}
  notify('객실 배정을 저장했습니다.');
 }catch(e){error(e.message);if($('assignmentDialog').open)drawAssignment()}finally{$('assignStay').inert=false}
}
function openSplit(b){
 if(!assignmentReady.has(b.branch)||unavailable.has(b.branch)||writes.has(b.branch)||b.out-b.in<=DAY||b.statuses.includes('Checkout'))return;
 splitting=b.id;$('splitRange').textContent=b.name+' · '+short(b.in)+'~'+short(b.out);
 $('splitDate').min=$('splitDate').value=iso(b.in+DAY);$('splitDate').max=iso(b.out-DAY);
 $('splitError').textContent='';$('splitDialog').showModal();
}
function setupAssignments(){
 $('assignments').onclick=$('openAssignments').onclick=openAssignments;
 $('closeAssignments').onclick=()=>$('assignmentDialog').close();
 $('assignmentBranch').onchange=drawAssignment;
 $('assignmentList').onclick=e=>{
  const el=e.target.closest('[data-res]');const b=el&&bookings.find(b=>b.id===el.dataset.res);
  if(b)openAssignStay(b);
  else if(e.target.closest('[data-detail]'))openDetail(e.target.closest('[data-detail]').dataset.detail);
 };
 $('newWaiting').onclick=()=>{
  const branch=$('assignmentBranch').value,t=catalogFor(branch)?.[0];
  if(!t||!assignmentReady.has(branch)||unavailable.has(branch)||writes.has(branch))return;
  draft={branch,room:null,typeId:t.id};$('stayForm').reset();
  $('newTitle').textContent=byBranch(branch).name+' · 미배정';
  $('newIn').value=iso(start);$('newOut').min=$('newOut').value=iso(start+DAY);$('newError').textContent='';
  $('newPrice').value=dayPolicy(t,start).price;showForm(false);
 };
 $('closeAssignStay').onclick=()=>$('assignStay').close();
 $('assignStay').oncancel=e=>{if($('assignStay').inert)e.preventDefault()};
 $('assignForm').onsubmit=e=>{e.preventDefault();finishAssignment($('assignRoom').value)};
 $('releaseRoom').onclick=()=>{if(confirm('객실만 해제하시겠습니까? 예약은 유지됩니다.'))finishAssignment(null)};
 $('closeSplit').onclick=()=>$('splitDialog').close();
 $('splitDialog').oncancel=e=>{if($('splitDialog').inert)e.preventDefault()};
 $('splitForm').onsubmit=async e=>{
  e.preventDefault();const b=bookings.find(x=>x.id===splitting);
  if(!b||writes.has(b.branch)||unavailable.has(b.branch))return;
  const error=msg=>$('splitError').textContent=msg;
  try{
   const [first,last]=splitStay(b,$('splitDate').valueAsNumber,'new-'+crypto.randomUUID());
   last.room=null;last.typeId=stayType(b).id;
   bookings=bookings.filter(x=>x!==b).concat(first,last);
   $('splitDialog').inert=true;
   await persist(b.branch,'숙박 분할 · '+short(last.in));
   $('splitDialog').close();closeDetail();render();notify('숙박을 두 구간으로 분할했습니다.');
  }catch(e){error(e.message)}finally{$('splitDialog').inert=false}
 };
}

const palette=[...Object.values(defaults.colors),'#4b9fc1','#5468c5','#bf6393','#d89146','#a59442','#63965b','#518d97','#64748b'];
function drawColors(colors){
 $('channelColors').innerHTML=Object.entries(channelNames).map(([key,name])=>{
  const label=esc(name)+' 색상',color=colors[key];
  const picker=mobile()?`<input type="color" data-channel="${key}" aria-label="${label}" value="${color}">`:
   `<button type="button" data-channel="${key}" value="${color}" aria-label="${label}" aria-expanded="false" style="background:${color}"></button>`;
  return `<div class="color-row"><span>${name}</span>${picker}</div>`;
 }).join('');
 for(const el of $('channelColors').querySelectorAll('button[data-channel]')){
  el.onclick=()=>{
   const opened=el.getAttribute('aria-expanded')==='true';
   $('channelColors').querySelector('.palette')?.remove();
   $('channelColors').querySelectorAll('button[data-channel]').forEach(b=>b.setAttribute('aria-expanded','false'));
   if(opened)return;
   el.setAttribute('aria-expanded','true');
   const box=document.createElement('div');
   box.className='palette';
   box.innerHTML=palette.map((c,i)=>`<button type="button" style="background:${c}" aria-label="${['파랑','코랄','보라','초록','하늘','남색','분홍','주황','황금','연두','청록','회색'][i]}" value="${c}">${c===el.value?'✓':''}</button>`).join('');
   box.onclick=e=>{
    if(!e.target.matches('button'))return;
    el.style.background=el.value=e.target.value;
    el.setAttribute('aria-expanded','false');box.remove();el.focus();
   };
   el.parentElement.after(box);
   box.scrollIntoView({block:'nearest'});
  };
 }
}
function colorStyle(key){const c=settings.colors[key];return `background:${c}38;color:#24405b;box-shadow:inset 0 -2px ${c}70`}
function sidebar(v){folded=v;document.body.classList.toggle('collapsed',v);$('menu').setAttribute('aria-label',v?'사이드바 펼치기':'사이드바 숨기기');$('menu').innerHTML=v?'<svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16"/></svg>':'<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m7-12-3 4 3 4"/></svg>';write(settingsKey+'-sidebar',v);requestAnimationFrame(render)}
function disarm(){armed=null;$('moveNotice').hidden=true;document.querySelectorAll('.move-armed').forEach(e=>e.classList.remove('move-armed'))}
function fitRoomNumbers(){
 const labels=[...document.querySelectorAll('#grid .room-label>span')];
 const sizes=labels.map(span=>{
  const limit=span.parentElement.clientWidth-4;
  const measured=span.getBoundingClientRect().width;
  return measured>limit?Math.floor(parseFloat(getComputedStyle(span).fontSize)*limit/measured*10)/10:null;
 });
 labels.forEach((span,i)=>{if(sizes[i])span.style.fontSize=sizes[i]+'px'});
}
function render(){if(!bookings||drag)return;const vp=$('viewport'),x=vp.scrollLeft,y=vp.scrollTop;days=mode==='week'?7:new Date(Date.UTC(new Date(start).getUTCFullYear(),new Date(start).getUTCMonth()+1,0)).getUTCDate();
 const size=calendarSize(settings,mobile(),mode==='week',vp.clientWidth,days);
 const {roomWidth,rowHeight,barHeight}=size;
 const barInset=(rowHeight-barHeight)/2;
 dayWidth=size.dayWidth;
 const style=$('grid').style;
 style.setProperty('--bar-height',barHeight+'px');
 style.setProperty('--name-size',size.nameFont+'px');
 style.setProperty('--number-size',size.roomFont+'px');
 style.setProperty('--date-size',size.dateFont+'px');
 $('grid').classList.toggle('narrow-days',dayWidth<44);
  document.documentElement.style.setProperty('--room',roomWidth+'px');document.documentElement.style.setProperty('--row',rowHeight+'px');document.documentElement.style.setProperty('--day',dayWidth+'px');const dates=Array.from({length:days},(_,i)=>start+i*DAY),classes=d=>([0,6].includes(new Date(d).getUTCDay())?' weekend':'')+(d===today?' today-col':'');$('dateRange').textContent=`${new Date(start).getUTCFullYear()}.${short(start)} – ${short(start+(days-1)*DAY)}`;
 let html='<div class="grid-head"><div class="head-main"><div class="corner">객실</div><div class="dates">'+dates.map(d=>`<div class="day${classes(d)}" title="${full(d)}${d===today?' Today':''}"><b>${new Date(d).getUTCDate()}</b><span>${'일월화수목금토'[new Date(d).getUTCDay()]}</span></div>`).join('')+'</div></div>';
 html+='</div>';
 let waitingCount=0,clashCount=0,shortageCount=0;
 for(const branch of selected){
  const issue=spaces.has(branch)?branchReport(branch):null;
  if(issue){waitingCount+=issue.waiting.length;clashCount+=issue.clashes.size;shortageCount+=issue.shortages.length;}
  if(selected.length>1)html+=`<div class="branch-title" data-site="${esc(branch)}"><b>${esc(byBranch(branch).name)}</b></div>`;
 if(unavailable.has(branch)){html+='<div class="calendar-foot">서버 저장 상태를 확인할 수 없습니다. 새로고침해 주세요.</div>';continue}
 for(const [type,groupRooms] of layout(branch)){const label=type.split(' ').map((word,index)=>Array.from(word,(c,i)=>`<span${index&&i===0?' class="word-start"':''}>${esc(c)}</span>`).join('')).join('');html+=`<div class="room-group"><div class="type-rail" title="${esc(type)}" aria-label="${esc(type)}"><div aria-hidden="true">${label}</div></div><div class="room-rows">`;
  for(const room of groupRooms){
   const visible=bookings.filter(b=>b.branch===branch&&b.room===room&&b.out+(settings.fill==='half'?DAY/2:0)>start&&b.in<start+days*DAY);
   const {lanes,count}=stackRoom(visible);
   const policy=roomType(branch,room);
   html+=`<div class="room-row" style="height:${Math.max(1,count)*rowHeight}px" data-branch="${esc(branch)}" data-room="${room}"><div class="room-label${count>1?' overlap':''}" title="${esc(room)}"><span>${esc(room)}</span></div><div class="track" style="width:${days*dayWidth}px">`+dates.map(d=>`<div data-date="${d}" class="cell${classes(d)}${policy&&dayPolicy(policy,d).sale==='closed'?' closed-day':''}"></div>`).join('');for(const b of visible){const bound=barBounds(b,start,days,settings.fill),width=(bound.right-bound.left)*dayWidth-3;if(width<3)continue;html+=`<button class="booking${issue?.clashes.has(b.id)?' conflict-bar':''}${width<38?' short-bar':''}${bound.arrival?' arrival':''}${bound.departure?' departure':''}${armed===b.id?' move-armed':''}" data-id="${b.id}" style="top:${barInset+lanes.get(b.id)*rowHeight}px;left:${bound.left*dayWidth+1}px;width:${width}px;${colorStyle(b.channel)}" aria-label="${room}호 ${esc(b.name)}, ${full(b.in)} 체크인, ${full(b.out)} 체크아웃${b.statuses.length?', '+b.statuses.join(', '):''}" title="${esc(b.name)} · ${short(b.in)}–${short(b.out)} · ${channelNames[b.channel]}"><span class="status-icons">${b.statuses.map(statusIcon).join('')}</span><span class="name">${esc(b.name)}</span></button>`}html+='</div></div>'}html+='</div></div>'+metrics(groupRooms[0],dates,branch)}
 }
 html+='<div class="calendar-foot">시뮬레이션 · 가상 예약 / 실제 예약 미반영</div>';$('grid').style.width=(roomWidth+days*dayWidth)+'px';$('grid').innerHTML=html;
 const configured=selected.some(id=>spaces.has(id)&&assignmentReady.has(id)&&!unavailable.has(id));
 $('assignmentNotice').hidden=!configured;
 $('openAssignments').textContent='객실 배정 · 미배정 '+waitingCount+' · 중복 '+clashCount+' · 초과 기간 '+shortageCount+' ›';
 fitRoomNumbers();
 for(const rail of document.querySelectorAll('.type-rail')){
  const label=rail.firstElementChild;
  while(label.offsetHeight>rail.clientHeight&&label.children.length>1){
   label.lastElementChild.remove();label.lastElementChild.textContent='…';
  }
 }
 if($('assignmentDialog').open)drawAssignment();
 vp.scrollTo(x,y);for(const id of ['week','month']){$(id).classList.toggle('active',mode===id);$(id).setAttribute('aria-pressed',String(mode===id))}}
function changePeriod(){disarm();hideMenu();$('viewport').scrollTo(0,0);render()}
function shift(n){if(mode==='week')start+=n*7*DAY;else{const d=new Date(start),last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+n+1,0)).getUTCDate();start=Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+n,Math.min(d.getUTCDate(),last))}changePeriod()}
function openSettings(){$('settingsDialog').returnValue='';hideMenu();disarm();if(mobile())sidebar(true);$('showPrice').checked=settings.price;$('showMultiplier').checked=settings.multiplier;$('fillMode').value=settings.fill;$('density').value=settings.density;$('settingsDialog').querySelector(`input[name="viewSize"][value="${settings.viewSize}"]`).checked=true;drawColors(settings.colors);$('settingsDialog').showModal();$('settingsDialog').scrollTop=0}
function hideMenu(){menuId=null;$('bookingMenu').hidden=true;document.querySelector('.status-parent').classList.remove('open');$('statusMenuButton').setAttribute('aria-expanded','false')}
function openMenu(id,x,y){if(drag)return;const b=bookings.find(b=>b.id===id);if(!b)return;menuId=id;$('armMove').innerHTML=armed===id?'객실이동 취소':'객실이동 <small>1회</small>';$('statusSubmenu').innerHTML=statusNames.map(s=>`<button role="menuitemcheckbox" data-status="${s}" aria-checked="${b.statuses.includes(s)}">${statusIcon(s)}${s}<span>${b.statuses.includes(s)?'✓':''}</span></button>`).join('');const menu=$('bookingMenu');menu.hidden=false;menu.classList.toggle('flip',!mobile()&&x+350>innerWidth);menu.style.left=Math.min(Math.max(8,x),innerWidth-menu.offsetWidth-8)+'px';menu.style.top=Math.min(Math.max(8,y),innerHeight-(mobile()?316:252)-8)+'px';$('armMove').focus();suppressClickUntil=Date.now()+350}
const demoDetails=new Map();
const current=()=>bookings.find(b=>b.id===detailId);
function facts(b){
 if(!demoDetails.has(b.id)){
  const number=Array.from(b.id).reduce((v,c)=>(v*31+c.charCodeAt(0))%90000000,0)+10000000;
  demoDetails.set(b.id,{number,code:String(number).slice(-4),reply:'회신불필요',ai:false,booked:b.id.startsWith('new-')?(Number.isFinite(b.created)&&Math.abs(b.created)<8640000000000000?b.created:null):b.in-30*DAY+9*3600000});
 }
 return demoDetails.get(b.id);
}
function renderInfo(){
 const b=current(),d=facts(b),sent=b.statuses.includes('Pinsent');
 const field=(label,value)=>`<p class="booking-detail-field"><span>${label} :</span><strong>${esc(value)}</strong></p>`;
 const site=channelNames[b.channel],state=b.statuses.includes('Checkout')?'체크아웃':b.statuses.includes('Checkin')?'체크인':'신규';
 const stamp=t=>t?short(t)+'. '+new Date(t).toISOString().slice(11,16):'—';
 const badges=b.statuses.map(statusIcon).join('');
 $('infoPanel').innerHTML=`
 <p class="booking-site-row"><span>예약사이트</span><strong>${channelIcon(b.channel)}${site}</strong><span class="status-tag">${state}</span></p>
 <p class="booking-full-dates"><span>체크인 <time>${full(b.in)}</time></span><span>→</span><span>체크아웃 <time>${full(b.out)}</time></span></p>
 <div class="booking-contact-details">
  <div class="booking-reference-block booking-detail-wide">
   <div>${field('예약번호','SIM-'+d.number)}${field('Beds24 예약번호','—')}</div>
   <button id="editFlags" aria-label="예약 아이콘 설정" aria-expanded="false">${badges}<span>＋</span></button>
  </div>
  <div id="flags" class="booking-detail-wide" hidden>${statusNames.map(s=>`<button data-flag="${s}" aria-pressed="${b.statuses.includes(s)}">${statusIcon(s)}${s}</button>`).join('')}</div>
  <div class="booking-pin-field"><span>비밀번호 발송 :</span>${sent?`<span class="pin-history" title="${d.manual?'직접 전달 완료':'발송 완료'}">완료</span>`:'<span>—</span>'}${sent?`<small>발송일 : ${stamp(d.sentAt)}</small>`:''}</div>
  <label class="replyLabel">회신상태 :<select id="replyState">${['회신불필요','회신필요','회신완료'].map(v=>`<option ${v===d.reply?'selected':''}>${v}</option>`).join('')}</select></label>
  ${field('비밀번호',d.code||'미설정')}${field('예약일',stamp(d.booked))}
  ${field('전화번호','없음')}${field('모바일','없음')}
  ${field('국적','—')}${field('인원','성인 2 · 아동 0')}
  <div class="booking-detail-wide roomHistory">${field('객실배정내역',stayLabel(b))}<small>시각 미확인</small>${b.group?field('연결 숙박','SIM-'+facts(bookings.find(x=>x.id===b.group)||b).number):''}</div>
 </div>`;
 if(spaces.has(b.branch)){
  $('infoPanel').insertAdjacentHTML('beforeend','<div id="stayActions"><button id="editTrial">예약 수정</button><button id="copyTrial">예약 복사</button><button id="assignTrial">객실 배정</button><button id="splitTrial">숙박 분할</button><button id="cancelTrial">예약 취소</button></div>');
  function fillStay(copy){
   if(writes.has(b.branch)||unavailable.has(b.branch))return notify('저장 상태를 확인해 주세요.');
   draft={branch:b.branch,room:copy?null:b.room,typeId:stayType(b)?.id,edit:copy?null:b.id,copy};
   $('stayForm').reset();
   $('newTitle').textContent=byBranch(b.branch).name+' · '+stayLabel(draft);
   $('newName').value=b.name;$('newChannel').value=b.channel;
   $('newIn').value=iso(b.in);$('newOut').min=iso(b.in+DAY);$('newOut').value=iso(b.out);
   $('newPrice').value=b.price;$('newError').textContent='';showForm(!copy);
  }
  $('editTrial').onclick=()=>fillStay(false);
  $('copyTrial').onclick=()=>fillStay(true);
  $('copyTrial').hidden=$('assignTrial').hidden=$('splitTrial').hidden=!assignmentReady.has(b.branch);
  $('assignTrial').onclick=()=>openAssignStay(b);
  $('splitTrial').disabled=b.out-b.in<=DAY||b.statuses.includes('Checkout');
  $('splitTrial').onclick=()=>openSplit(b);
  $('cancelTrial').onclick=()=>{
   if(!confirm(stayLabel(b)+' 가상 예약을 취소할까요?'))return;
   bookings=bookings.filter(x=>x!==b);saveStay(b,stayLabel(b)+' 예약 취소');closeDetail();render();
  };
 }
 $('replyState').onchange=e=>d.reply=e.target.value;
 $('editFlags').onclick=()=>{
  $('flags').hidden=!$('flags').hidden;
  $('editFlags').setAttribute('aria-expanded',String(!$('flags').hidden));
 };
 $('flags').onclick=e=>{
  const item=e.target.closest('[data-flag]');if(!item)return;
  if(b.room==null&&['Checkin','Checkout','Pinsent'].includes(item.dataset.flag))return notify('먼저 객실을 배정해 주세요.');
  toggleStatus(b,item.dataset.flag);saveStay(b,b.room+'호 상태 변경');render();renderInfo();
 };
 $('demoCode').value=d.code;$('demoAI').checked=d.ai;
}
function expandCard(open){
 $('summaryRow').setAttribute('aria-expanded',String(open));
 $('reservationBody').hidden=!open;
}
function openDetail(id,push=true){
 hideMenu();disarm();
 const b=bookings.find(b=>b.id===id);if(!b)return;
 detailId=id;
 const property=byBranch(b.branch).name;
 $('summaryRow').innerHTML=`<strong>${esc(b.name)}</strong><span>${esc(b.room??'미배정')}</span><span>${short(b.in)}–${short(b.out)}</span><span>${esc(Array.from(property).slice(0,3).join(''))}</span>${channelIcon(b.channel)}`;
 $('roomHeading').textContent=property+' · '+stayLabel(b);
 $('price').textContent='KRW '+b.price.toLocaleString('ko-KR');
 $('chatText').value='';$('demoFeedback').textContent='';
 $('openThread').href='#thread/'+encodeURIComponent(id)+'?property='+encodeURIComponent(b.branch);
 renderInfo();tab('info');viewThread(false);
 $('reservationDialog').showModal();
 if(push)history.pushState({pmsReservation:id},'','#'+encodeURIComponent(id));
}
function viewThread(open){
 $('calendarBack').textContent=open?'‹ 예약정보':'‹ 달력으로';
 $('chatPanel').hidden=!open;
 $('detailActions').hidden=open;
 expandCard(!open);
 $('reservationDialog').scrollTop=0;
 if(open)showChat();
}
function tab(name){
 for(const key of ['info','lock']){
  $(key+'Panel').hidden=name!==key;
  $(key+'Tab').setAttribute('aria-selected',String(name===key));
 }
}
function closeDetail(){
 if(history.state?.pmsThread)history.go(-2);
 else if(history.state?.pmsReservation)history.back();
 else $('reservationDialog').close();
}
function bindDetails(){
 $('summaryRow').onclick=()=>expandCard($('reservationBody').hidden);
 $('calendarBack').onclick=()=>history.back();
 $('closeReservation').onclick=closeDetail;
 $('reservationDialog').addEventListener('cancel',e=>{e.preventDefault();history.back()});
 $('reservationDialog').onclick=e=>{
  if(e.target!==$('reservationDialog'))return;
  const r=e.target.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeDetail();
 };
 window.addEventListener('popstate',e=>{
  if(!$('reservationDialog').open){
   if(e.state?.pmsReservation&&bookings.some(b=>b.id===e.state.pmsReservation&&selected.includes(b.branch))){
    openDetail(e.state.pmsReservation,false);viewThread(!!e.state.pmsThread);
   }
   return;
  }
  if(e.state?.pmsReservation===detailId){viewThread(!!e.state.pmsThread);if(!e.state.pmsThread)tab('info');}
  else $('reservationDialog').close();
 });
 $('infoTab').onclick=()=>tab('info');$('lockTab').onclick=()=>tab('lock');
 $('openThread').onclick=e=>{
  e.preventDefault();
  history.pushState({pmsReservation:detailId,pmsThread:true},'',e.currentTarget.href);
  viewThread(true);
 };
 $('demoCode').onchange=e=>{
  facts(current()).code=e.target.value.replace(/\D/g,'');renderInfo();
 };
 $('demoAI').onchange=e=>facts(current()).ai=e.target.checked;
 function deliver(manual){
  const b=current(),d=facts(b);
  if(b.room==null){$('demoFeedback').textContent='먼저 객실을 배정해 주세요.';return}
  if(!d.code){$('demoFeedback').textContent='도어락·AI에서 가상 번호를 입력해 주세요.';return}
  if(!manual)chats.set(detailId,[...(chats.get(detailId)||[]),'[모의 발송] '+b.room+'호 비밀번호 '+d.code]);
  d.manual=manual;d.sentAt=Date.now()+9*3600000;
  if(!b.statuses.includes('Pinsent'))toggleStatus(b,'Pinsent');
  saveStay(b,b.room+'호 상태 변경');render();renderInfo();
  $('demoFeedback').textContent=manual?'가상 예약에 직접 전달 완료로 기록했습니다.':'가상 대화방에만 전송했습니다.';
 }
 $('sendDemoPin').onclick=()=>deliver(false);
 $('manualDemoPin').onclick=()=>deliver(true);
}
const chats=new Map();
function showChat(){
 const b=bookings.find(b=>b.id===detailId);
 $('chatName').textContent=b.room+'호 · '+b.name;
 const log=$('chatLog');
 log.replaceChildren();
 for(const text of ['체크인은 몇 시부터 가능한가요?',...(chats.get(detailId)||[])]){
  const bubble=document.createElement('div');
  bubble.textContent=text;
  log.append(bubble);
 }
 log.scrollTop=log.scrollHeight;
}
function targetAt(x,y){const bounds=$('viewport').getBoundingClientRect();if(x<bounds.left||x>bounds.right||y<bounds.top+document.querySelector('.grid-head').offsetHeight||y>bounds.bottom)return null;const row=document.elementFromPoint(x,y)?.closest('.room-row');return row&&row.dataset.branch===drag.branch?roomNumber(row):null}
function drawDrag(){if(!drag)return;const vp=$('viewport'),rect=vp.getBoundingClientRect(),top=rect.top+document.querySelector('.grid-head').offsetHeight;if(drag.y<top+30)vp.scrollTop-=5;else if(drag.y>rect.bottom-30)vp.scrollTop+=5;drag.el.style.transform=`translateY(${drag.y-drag.startY+vp.scrollTop-drag.scrollY}px)`;document.querySelectorAll('.drop-valid,.drop-invalid').forEach(e=>e.classList.remove('drop-valid','drop-invalid'));drag.target=targetAt(drag.x,drag.y);if(drag.target){const row=document.querySelector(`.room-row[data-branch="${CSS.escape(drag.branch)}"][data-room="${drag.target}"]`);row?.classList.add(canMove(drag.rows,drag.id,drag.target,numbers(drag.branch))?'drop-valid':'drop-invalid')}scrollFrame=requestAnimationFrame(drawDrag)}
function cancelHold(){if(hold){clearTimeout(hold.timer);hold=null}}
const typeFor=(room,id)=>layout(id).find(([,numbers])=>numbers.includes(room))?.[0];
function commitMove(active){
 const stay=active.rows.find(b=>b.id===active.id);
 if(spaces.has(active.branch)){
  const q=quote(roomType(active.branch,active.target),stay.in,stay.out);
  if(q.error)return notify(q.error);
 }
 if(!moveBooking(active.rows,active.id,active.target,numbers(active.branch))){
  notify('같은 객실에 겹치는 예약은 최대 3건까지 가능합니다.');
  return;
 }
 stay.typeId=roomType(active.branch,active.target)?.id;if(spaces.has(active.branch))stay.statuses=stay.statuses.filter(s=>s!=='Pinsent');saveStay(stay,active.target+'호로 이동');render();notify(active.target+'호로 이동 · 날짜 유지');
}
function finishDrag(e,cancelled=false){
 if(!drag)return;
 const active=drag;
 if(!cancelled)active.target=targetAt(active.x,e.clientY);
 drag=null;cancelAnimationFrame(scrollFrame);
 if(active.el.hasPointerCapture(active.pointer))active.el.releasePointerCapture(active.pointer);
 disarm();render();suppressClickUntil=Date.now()+600;
 if(cancelled)return notify('객실 이동을 취소했습니다.');
 const booking=active.rows.find(b=>b.id===active.id);
 if(!active.target||active.target===booking.room)return notify('다른 객실로 드래그해 주세요.');
 if(!canMove(active.rows,active.id,active.target,numbers(active.branch)))return notify('같은 객실에 겹치는 예약은 최대 3건까지 가능합니다.');
 const from=typeFor(booking.room,active.branch),to=typeFor(active.target,active.branch);
 if(from===to)return commitMove(active);
 const dialog=$('typeChange');
 $('moveFrom').textContent=from+' · '+booking.room+'호';
 $('moveTo').textContent=to+' · '+active.target+'호';
 $('moveStay').textContent=booking.name+' · '+short(booking.in)+'–'+short(booking.out);
 dialog.returnValue='';
 dialog.addEventListener('close',()=>{
  if(dialog.returnValue==='confirm')commitMove(active);
 },{once:true});
 dialog.showModal();
}
function bind(){
 // Also recalculate when the vertical scrollbar appears or the sidebar changes.
 let lastWidth=0;
 new ResizeObserver(()=>{
  const width=$('viewport').clientWidth;
  if(width&&width!==lastWidth){lastWidth=width;render()}
 }).observe($('viewport'));
 document.fonts.ready.then(()=>render());
 // A completed drag can suppress the browser's next synthesized click.
 // Only accept a fresh single touch that starts and ends on the same button.
 const typeDialog=$('typeChange');
 typeDialog.addEventListener('touchend',e=>{
  const button=e.target.closest('button');
  if(!button||!typeDialog.open||e.touches.length||e.changedTouches.length!==1)return;
  const touch=e.changedTouches[0];
  if(document.elementFromPoint(touch.clientX,touch.clientY)?.closest('button')!==button)return;
  e.preventDefault();
  typeDialog.close(button.value);
 },{passive:false});
 setupCreation();setupAssignments();
 for(const area of [$('grid'),$('bookingMenu'),$('moveNotice')]){
  for(const event of ['selectstart','copy','dragstart','contextmenu'])area.addEventListener(event,e=>e.preventDefault());
 }
 window.addEventListener('pointerup',cancelHold);
 window.addEventListener('pointercancel',cancelHold);

 $('menu').onclick=()=>sidebar(!folded);document.querySelector('.backdrop').onclick=()=>sidebar(true);$('calendarNav').onclick=()=>sidebar(true);$('displaySettings').onclick=$('menuSettings').onclick=openSettings;$('prev').onclick=()=>shift(-1);$('next').onclick=()=>shift(1);$('today').onclick=()=>{const nextToday=todayStamp(session.timezone);if(nextToday!==today){today=nextToday;loadBookings()}start=today;changePeriod()};for(const id of ['week','month'])$(id).onclick=()=>{mode=id;changePeriod()};$('dateRange').onclick=()=>{$('datePop').returnValue='';$('dateInput').value=iso(start);$('datePop').showModal()};$('datePop').addEventListener('close',()=>{if($('datePop').returnValue==='apply'&&$('dateInput').value){start=Date.parse($('dateInput').value+'T00:00:00Z');changePeriod()}});
 $('settingsDialog').addEventListener('close',()=>{if($('settingsDialog').returnValue!=='save')return;const leftDay=$('viewport').scrollLeft/dayWidth;
 settings=sanitizeSettings({viewSize:$('settingsDialog').querySelector('input[name="viewSize"]:checked').value,price:$('showPrice').checked,multiplier:$('showMultiplier').checked,fill:$('fillMode').value,density:$('density').value,colors:Object.fromEntries([...document.querySelectorAll('[data-channel]')].map(e=>[e.dataset.channel,e.value]))});write(settingsKey,settings);render();$('viewport').scrollLeft=leftDay*dayWidth});$('resetColors').onclick=()=>drawColors(defaults.colors);$('resetDemo').onclick=()=>{disarm();loadBookings(true);chats.clear();demoDetails.clear();saveDemo();render();notify('기기 예시만 초기화했습니다. 서버 예약은 유지됩니다.')};$('cancelMove').onclick=()=>{disarm();render()};
 $('grid').addEventListener('contextmenu',e=>{const el=e.target.closest('.booking');if(el&&e.pointerType!=='touch'&&menuId!==el.dataset.id){e.preventDefault();cancelHold();openMenu(el.dataset.id,e.clientX,e.clientY)}});$('grid').onclick=e=>{const el=e.target.closest('.booking');if(!el||menuId===el.dataset.id||Date.now()<suppressClickUntil||armed===el.dataset.id)return;openDetail(el.dataset.id)};
 $('grid').addEventListener('pointerdown',e=>{const el=e.target.closest('.booking');if(e.button!==0)return;
 if(!el){
  const cell=e.target.closest('.cell');if(!cell)return;
  cancelHold();if(e.isTrusted)cell.setPointerCapture(e.pointerId);
  hold={x:e.clientX,y:e.clientY,timer:setTimeout(()=>{hold=null;openNew(cell)},500)};
  return;
 }
 if(armed===el.dataset.id){e.preventDefault();cancelHold();el.setPointerCapture(e.pointerId);const branch=el.closest('.room-row').dataset.branch;drag={branch,rows:bookings.filter(b=>b.branch===branch),el,id:el.dataset.id,pointer:e.pointerId,startY:e.clientY,y:e.clientY,x:e.clientX,scrollY:$('viewport').scrollTop,target:null};el.classList.add('dragging');drawDrag();return}if(e.pointerType==='touch'){cancelHold();hold={x:e.clientX,y:e.clientY,timer:setTimeout(()=>{hold=null;openMenu(el.dataset.id,e.clientX,e.clientY)},500)}}});
 $('grid').addEventListener('pointermove',e=>{if(drag){e.preventDefault();drag.y=e.clientY;return}if(hold&&Math.hypot(e.clientX-hold.x,e.clientY-hold.y)>9)cancelHold()});$('grid').addEventListener('pointerup',e=>{cancelHold();finishDrag(e)});$('grid').addEventListener('pointercancel',e=>{cancelHold();finishDrag(e,true)});$('viewport').addEventListener('scroll',()=>{cancelHold();if(!drag)hideMenu()});
 $('armMove').onclick=()=>{const id=menuId;if(id===armed){disarm();hideMenu();render();return}armed=id;hideMenu();$('moveNotice').hidden=false;$('moveNotice').querySelector('span').textContent='선택한 예약을 위·아래로 드래그 · 날짜 고정 · 최대 3건 · 1회';render()};$('statusMenuButton').onclick=()=>{const p=document.querySelector('.status-parent');p.classList.toggle('open');$('statusMenuButton').setAttribute('aria-expanded',String(p.classList.contains('open')))};$('statusSubmenu').onclick=e=>{const item=e.target.closest('[data-status]');if(!item||!menuId)return;toggleStatus(bookings.find(b=>b.id===menuId),item.dataset.status);saveStay(bookings.find(b=>b.id===menuId),'예약 상태 변경');hideMenu();render()};$('statusMenuButton').onkeydown=e=>{if(e.key==='ArrowRight'){document.querySelector('.status-parent').classList.add('open');$('statusSubmenu').querySelector('button').focus()}};
 document.addEventListener('pointerdown',e=>{if(!e.target.closest('#bookingMenu')&&!$('bookingMenu').hidden)hideMenu()});document.addEventListener('keydown',e=>{if(e.key==='Escape'){cancelHold();hideMenu();if(drag)finishDrag(e,true);else{disarm();render()}}});window.addEventListener('blur',()=>{cancelHold();if(drag)finishDrag(null,true)});window.addEventListener('resize',()=>{hideMenu();if(drag)finishDrag(null,true);render()});
 bindDetails();
 $('chatForm').onsubmit=e=>{
  e.preventDefault();
  const text=$('chatText').value.trim();
  if(!text)return;
  chats.set(detailId,[...(chats.get(detailId)||[]),text]);
  $('chatText').value='';
  showChat();
 };
}
async function init(){try{window.omgWorkConfig.preload?.(window.omgSession.get?.()?.accessToken);session=await window.omgSession.require({allowCompleted:true});if(!session)return;if(session.sessionKind!=='owner'){location.replace('app.html');return}const config=await window.omgWorkConfig.load(session.accessToken);if(!config.can_manage){location.replace('app.html');return}settingsKey=`oms-pms-sim-v1:${session.ownerId||'owner'}:${session.propertyId||config.property?.property_id||'property'}`;today=todayStamp(session.timezone);start=today;dataKey=settingsKey+':data';await loadBranches(config);await fetchSpaces();setupRooms();settings=sanitizeSettings(read(settingsKey)||{});loadBookings();const savedSidebar=read(settingsKey+'-sidebar');if(!mobile()&&typeof savedSidebar==='boolean')folded=savedSidebar;$('accessState').hidden=true;$('app').hidden=false;bind();sidebar(folded)}catch(e){$('accessState').textContent='관리자 권한을 확인하지 못했습니다. ';const a=document.createElement('a');a.href='app.html';a.textContent='OMS 홈으로';$('accessState').append(a)}}
init();

