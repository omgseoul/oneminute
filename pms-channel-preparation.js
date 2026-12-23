const $=id=>document.getElementById(id);
const counts=new Intl.NumberFormat('ko-KR');
const time=value=>value?new Date(value).toLocaleString('ko-KR'):'확인 필요';
let session,version=0;
function status(message){$('status').textContent=message;$('status').hidden=!message;}
function item(list,label,value){const li=document.createElement('li');li.textContent=label+' · '+counts.format(value||0)+'건';list.append(li);}
function render(report){
 $('report').hidden=!report.prepared_at;
 $('prepared').textContent=report.prepared_at?'자료 갱신 '+time(report.prepared_at)+' · 객실 원본 '+time(report.inventory_observed_at):'준비 자료 갱신을 눌러 현재 저장된 자료를 확인하세요.';
 if(!report.prepared_at)return;
 $('types').textContent=counts.format(report.counts.room_types);
 $('units').textContent=counts.format(report.counts.units);
 $('bookings').textContent=counts.format(report.counts.bookings);
 const issues=$('issues');issues.replaceChildren();
 if(report.source_changed){const li=document.createElement('li');li.textContent='연결 숙소가 변경되었습니다. 준비 자료를 다시 갱신해 주세요.';issues.append(li);}
 if(Date.now()-Date.parse(report.prepared_at)>86400000){const li=document.createElement('li');li.textContent='하루 이상 지난 준비 자료입니다. 다시 갱신해 주세요.';issues.append(li);}
 for(const [key,label] of Object.entries({bookings_missing_site_reference:'사이트 예약번호 미확인',bookings_unmapped_room:'객실 타입 연결 미확인',bookings_invalid_dates:'예약 날짜 확인 필요',bookings_wrong_or_missing_source:'숙소 불일치·미확인으로 제외'}))item(issues,label,report.issues[key]);
 for(const [key,label] of Object.entries({missing_currency:'요금 통화 미확인',missing_prices:'요금값 미확인',unmapped_rows:'객실 미연결 요금'}))item(issues,label,report.rates[key]);
 $('rates').textContent=`${counts.format(report.rates.rows)}개 객실·날짜 자료 · ${report.rates.first_day||'—'} ~ ${report.rates.last_day||'—'}`;
 $('roomTypes').replaceChildren(...report.room_types.map(r=>{const li=document.createElement('li'),name=document.createElement('span'),qty=document.createElement('small');name.textContent=r.name||'이름 미확인';qty.textContent=r.quantity==null?'수량 미확인':r.quantity+'실';li.append(name,qty);return li;}));
}
async function load(action='read'){
 const turn=++version,property=$('property').value;
 $('prepare').disabled=true;$('property').disabled=true;
 status(action==='prepare'?'준비 자료 갱신 중…':'준비 자료 확인 중…');
 if(action==='read'){$('report').hidden=true;$('prepared').textContent='';}
 try{
  const {data,error}=await window.omgSupabase.rpc('pms_channel_preparation',{p_access_token:session.accessToken,p_property:property,p_action:action});
  if(turn!==version)return;
  if(error||!data?.ok)throw Error(error?.message||'자료를 확인하지 못했습니다.');
  render(data);status(action==='prepare'?'준비 자료를 갱신했습니다.': '');
 }catch(e){if(turn===version){$('report').hidden=true;status(e.message);}}
 finally{if(turn===version){$('prepare').disabled=false;$('property').disabled=false;}}
}
async function init(){
 try{
  session=await window.omgSession.require({allowCompleted:true});if(!session)return;
  if(session.sessionKind!=='owner'){location.replace('app.html');return;}
  const {data,error}=await window.omgSupabase.rpc('list_property_shares',{p_access_token:session.accessToken});
  if(error||!data?.ok)throw Error('지점 목록을 확인하지 못했습니다. 새로고침해 주세요.');
  const properties=data.properties.filter(p=>p.is_own||(p.permissions?.includes('property_settings')&&p.permissions?.includes('messages')));
  if(!properties.length)throw Error('관리 가능한 지점이 없습니다.');
  $('property').replaceChildren(...properties.map(p=>new Option(p.property_name,p.property_id)));
  if(properties.some(p=>p.property_id===session.propertyId))$('property').value=session.propertyId;
  $('accessState').hidden=true;$('app').hidden=false;
  $('property').addEventListener('change',()=>load());$('prepare').addEventListener('click',()=>load('prepare'));
  await load();
 }catch(e){$('accessState').textContent=e.message;}
}
init();
