(function(){
 'use strict';
 const $=id=>document.getElementById(id),root=$('propertyLodgingInfo');if(!root)return;
 const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let context=null,config=null,version=0,busy=false;
 const pickers=['propertyBedsSource','propertyBedsProperty'].map(id=>window.omgSelectPicker.mount($(id),{title:id==='propertyBedsSource'?'기존 Beds24 연결':'연동 숙소 선택'}));
 const current=ctx=>context===ctx;
 function status(text='',error=false){$('propertyBedsStatus').textContent=text;$('propertyBedsStatus').classList.toggle('error',error);}
 async function request(ctx,action,data={}){
  const response=await fetch(OMG_SUPABASE.url+'/functions/v1/beds24',{method:'POST',headers:{'Content-Type':'application/json',apikey:OMG_SUPABASE.publishableKey},body:JSON.stringify({access_token:ctx.token,action,data:{...data,property_id:ctx.propertyId}}),signal:AbortSignal.timeout(65000)});
  const value=await response.json();if(!response.ok||!value.ok)throw Error(value.message||'Beds24 연결 정보를 확인하지 못했습니다.');return value;
 }
 function controls(){
  const available=!!config;
  $('propertyBedsControls').hidden=!available;
  $('propertyBedsControls').inert=busy;
  $('propertyBedsReload').disabled=$('propertyBedsRoomsReload').disabled=!config?.connected;
  $('propertyBedsProperty').disabled=!config?.connected||!!config?.beds_property_id;
  const mapped=!!config?.beds_property_id;
  $('propertyBedsMappingEditor').hidden=mapped;
  $('propertyBedsPropertyName').hidden=!mapped;
  $('propertyBedsReload').hidden=mapped;
  $('propertyBedsSave').hidden=mapped;
  $('propertyBedsSave').disabled=!config?.connected;
  $('propertyBedsUseRooms').disabled=!config?.beds_property_id;
  pickers.forEach(p=>p.refresh());
 }
 function render(value){
  config=value;const props=value.properties||[],mapped=props.find(p=>String(p.id)===String(value.beds_property_id)),rooms=mapped?.roomTypes||[],quantity=r=>Math.max(Number.isInteger(r.qty)?r.qty:0,(r.units||[]).length);
  $('propertyBedsBadge').textContent=value.connected?'연결됨':'미연결';$('propertyBedsBadge').classList.toggle('connected',!!value.connected);
  $('propertyBedsIntro').hidden=$('propertyBedsConnected').hidden=!!value.connected;
  $('propertyBedsPropertyName').textContent=value.beds_name||mapped?.name||value.property_name||'';
  $('propertyBedsConnected').textContent=value.connected?'등록된 연결을 사용 중입니다.':'연결하면 숙소와 객실 목록을 불러올 수 있습니다.';
  $('propertyBedsCodeFields').open=!value.connected;$('propertyBedsCodeFields').querySelector('summary').textContent=value.connected?'연결 다시 등록':'연결 등록';
  $('propertyBedsReuse').hidden=value.connected||!value.connection_sources?.length;
  $('propertyBedsSource').innerHTML=(value.connection_sources||[]).map(p=>`<option value="${escape(p.id)}">${escape(p.name)}</option>`).join('');
  $('propertyBedsProperty').innerHTML='<option value="">'+(value.connected?'숙소 선택':'Beds24를 먼저 연결하세요')+'</option>'+props.map(p=>`<option value="${escape(p.id)}">${escape(p.name)} · ${escape(p.id)}</option>`).join('');
  $('propertyBedsProperty').value=value.beds_property_id||'';
  $('propertyBedsMappingHelp').textContent='현재 OMS 지점에 해당하는 숙소를 선택하고 저장하세요.';
  $('propertyBedsRoomsSummary').textContent=value.beds_property_id?rooms.length+'종류 · '+rooms.reduce((sum,r)=>sum+quantity(r),0)+'개 객실/유닛':'숙소를 연결하면 객실 구성이 표시됩니다.';
  $('propertyBedsRooms').innerHTML=rooms.map(r=>`<details class="beds-room-type"><summary><span>${escape(r.name||'객실 종류')}</span><small>${quantity(r)||'미확인'}개 ⌄</small></summary><div>${(r.units||[]).length?r.units.map(u=>`<span class="beds-unit">${escape(u.name||'이름 미등록')}${u.name2&&u.name2!==u.name?' · '+escape(u.name2):''}</span>`).join(''):'<p class="help">객실번호가 없습니다. Beds24에서 유닛 이름을 등록하거나 객실 정보에 직접 입력하세요.</p>'}</div></details>`).join('');
  controls();
 }
 async function task(fn){
  if(!context||busy)return;const ctx=context,turn=version;busy=true;$('propertySettingsPicker').inert=true;$('propertyBedsRetry').hidden=true;controls();
  try{await fn(ctx);}catch(error){if(current(ctx)){status(error.name==='TimeoutError'?'연결 확인이 지연되었습니다. 잠시 후 다시 확인하세요.':error.message,true);$('propertyBedsRetry').hidden=false;}}
  finally{if(turn===version){busy=false;controls();$('propertySettingsPicker').inert=false;}}
 }
 async function read(){return task(async ctx=>{status('연결 정보를 확인하고 있습니다…');const value=await request(ctx,'settings');if(current(ctx)){render(value);status();}});}
 window.OMSPropertyBeds24={load(ctx){
  if(context?.propertyId===ctx.propertyId&&context?.token===ctx.token)return;
  context=ctx;config=null;version++;busy=false;$('propertySettingsPicker').inert=false;$('propertyBedsInvite').value='';$('propertyBedsRetry').hidden=true;status();controls();
  if(root.open)read();
 }};
 root.addEventListener('toggle',()=>{if(root.open&&!config)read();});
 $('propertyBedsRetry').onclick=read;
 $('propertyBedsConnect').onclick=()=>task(async ctx=>{
  const code=$('propertyBedsInvite').value.trim();if(code.length<8)throw Error('Beds24 Invite code를 입력해주세요.');status('Beds24 연결을 확인하고 있습니다…');
  try{const value=await request(ctx,'connect',{code});if(current(ctx)){render(value);status('연결되었습니다. 아래에서 이 지점의 숙소를 선택하세요.');}}
  finally{if(current(ctx))$('propertyBedsInvite').value='';}
 });
 $('propertyBedsInvite').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('propertyBedsConnect').click();}};
 $('propertyBedsReuseButton').onclick=()=>task(async ctx=>{const value=await request(ctx,'reuse_connection',{source_property_id:$('propertyBedsSource').value});if(current(ctx)){render(value);status('기존 연결을 등록했습니다. 이 지점에 해당하는 숙소를 선택하세요.');}});
 $('propertyBedsSave').onclick=()=>task(async ctx=>{
  const id=$('propertyBedsProperty').value;if(!id)throw Error('연결할 숙소를 선택해주세요.');
  // Preserve the latest messaging mode when only changing the property mapping.
  const latest=await request(ctx,'settings');await request(ctx,'save_settings',{beds_property_id:id,ai_mode:latest.ai_mode||'off'});
  const value=await request(ctx,'settings');if(current(ctx)){render(value);status('숙소가 연결되었습니다. 객실 정보에 불러온 뒤 저장하면 출퇴근 보고에 사용할 수 있습니다.');}
 });
 for(const id of ['propertyBedsReload','propertyBedsRoomsReload'])$(id).onclick=()=>task(async ctx=>{status('숙소·객실 구성을 읽어오는 중…');const value=await request(ctx,'properties');if(current(ctx)){render(value);status('최신 숙소·객실 구성을 불러왔습니다.');}});
 $('propertyBedsUseRooms').onclick=()=>{if(!config?.beds_property_id||busy)return;const fields=$('lodgingFields');fields.open=true;$('importBedsRooms').click();fields.scrollIntoView({block:'start',behavior:'smooth'});};
})();
