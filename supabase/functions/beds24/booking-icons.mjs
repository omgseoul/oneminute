// Only this internally constructed, already authorized Info Item patch may skip
// secondary-password confirmation. No booking dates, room, PIN or other fields.
export function isBookingIconWrite(path,body,scope){
 if(path!=='/bookings'||!scope||!Array.isArray(body)||body.length!==1)return false;
 const row=body[0];if(Object.keys(row).sort().join(',')!=='id,infoItems'||row.id!==scope.bookingId||!Number.isSafeInteger(row.id)||row.id<=0||!Array.isArray(row.infoItems)||!row.infoItems.length)return false;
 return row.infoItems.every(x=>Object.keys(x).sort().join(',')==='code,text'
  ?x.code===scope.code&&/^[A-Z0-9_]{1,20}$/.test(x.code)&&(!/PIN/.test(x.code)||['PINSET','PINSENT'].includes(x.code))&&x.text==='OMS 아이콘 설정'
  :Object.keys(x).join(',')==='id'&&Number.isSafeInteger(x.id)&&x.id>0&&scope.removeIds?.includes(x.id));
}
export function bookingIconCodes(booking,source='info:LOCK_PIN'){
 const blocked=source.replace(/^info:/,'');
 return [...new Set((booking.infoItems||[]).filter(x=>(!x.bookingId||Number(x.bookingId)===Number(booking.id))&&typeof x.code==='string'&&/^[A-Z0-9_]{1,20}$/.test(x.code)&&x.code!==blocked&&(!/PIN/.test(x.code)||['PINSET','PINSENT'].includes(x.code))).map(x=>x.code))];
}
export function selectBookingIcons(meta,codes=[]){return {...meta,selected:codes.filter(code=>meta.icon_presets?.some(x=>x.code===code))};}
export function parseIconPresets(text){
 if(typeof text!=='string'||text.length>15000)throw Error('Beds24 아이콘 목록을 확인해주세요.');
 const seen=new Set(),result=[];
 for(const line of text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)){
  const m=line.match(/^([A-Z0-9_]{1,20})\s+I-([a-z0-9-]{1,60})(?:\s*\|(.{0,100}))?$/);
  if(!m||seen.has(m[1])||(/PIN/.test(m[1])&&!['PINSET','PINSENT'].includes(m[1])))throw Error('CODE I-icon 형식의 아이콘 목록을 입력해주세요. 중복 코드와 비밀번호 데이터 코드는 사용할 수 없습니다.');
  seen.add(m[1]);result.push({code:m[1],icon:m[2],label:m[3]?.trim()||m[1]});
 }
 if(result.length>100)throw Error('아이콘은 최대 100개입니다.');return result;
}
export function createBookingIcons({api,credentials,rpc,saveBookings}){
 const defaults=[{code:'CHECKIN',icon:'sign-in-alt',label:'체크인'},{code:'CHECKOUT',icon:'sign-out-alt',label:'체크아웃'},{code:'UPGRADE',icon:'arrow-up',label:'업그레이드'},{code:'PINSET',icon:'key',label:'기존 비밀번호 표시'},{code:'PINSENT',icon:'key',label:'비밀번호 안내 발송 완료'},{code:'MIDCLEAN',icon:'broom',label:'중간청소'}];
 const metadata=async(property,id,presets=null)=>{
  const meta=await rpc('booking_annotations',{p_property:property,p_booking:id,p_presets:presets});
  const fallback=!meta.icon_presets?.length;
  return {...meta,using_default_presets:fallback,icon_presets:fallback?defaults:meta.icon_presets};
 };
 async function run(action,property,id,data,accessToken){
  if(action==='booking_icon_presets')return {ok:true,...await metadata(property,id,parseIconPresets(data.presets))};
  const meta=await metadata(property,id),c=await credentials(property);
  const read=async()=>{const v=await api('/bookings?id='+id+'&propertyId='+c.beds_property_id+'&includeInfoItems=true',{token:c.secret.token});const b=v.data?.length===1&&v.data[0];if(!b||Number(b.id)!==id||Number(b.propertyId)!==Number(c.beds_property_id))throw Error('예약 지점과 번호를 확인하지 못했습니다.');return b;};
  let b=await read();
  const matching=(booking,code)=>(booking.infoItems||[]).filter(i=>i.code===code&&(!i.bookingId||Number(i.bookingId)===id));
  if(action==='booking_icon_set'){
   const preset=meta.icon_presets.find(x=>x.code===data.code);
   if(!preset||typeof data.enabled!=='boolean')throw Error('등록된 아이콘을 선택해주세요.');
   if(data.code===(c.password_source||'info:LOCK_PIN').replace(/^info:/,''))throw Error('비밀번호 저장 항목은 아이콘으로 변경할 수 없습니다.');
   const existing=matching(b,data.code);
   if(data.enabled&&!existing.length&&selectBookingIcons(meta,bookingIconCodes(b,c.password_source)).selected.length>=4)throw Error('아이콘은 최대 4개까지 설정할 수 있습니다.');
   const entries=data.enabled?(existing.length?[]:[{code:preset.code,text:'OMS 아이콘 설정'}]):existing.map(i=>({id:Number(i.id)}));
   if(entries.some(x=>'id'in x&&(!Number.isSafeInteger(Number(x.id))||Number(x.id)<=0)))throw Error('Info Item 번호를 확인하지 못했습니다.');
   if(entries.length){
    const v=await api('/bookings',{token:c.secret.token},[{id,infoItems:entries}],{bookingIcon:{bookingId:id,code:preset.code,removeIds:existing.map(x=>Number(x.id))}});
    const rows=Array.isArray(v)?v:v.data;if(rows?.length!==1||rows[0].success!==true)throw Error('아이콘 저장 결과를 확인하지 못했습니다. 다시 열어 현재 상태를 확인해주세요.');
    b=await read();if(Boolean(matching(b,data.code).length)!==data.enabled)throw Error('Beds24 아이콘 반영을 확인하지 못했습니다. 다시 확인해주세요.');
   }
  }
  await saveBookings(property,c,[b]);
  return {ok:true,...selectBookingIcons(meta,bookingIconCodes(b,c.password_source)),icon_codes:bookingIconCodes(b,c.password_source)};
 }
 return {metadata,run};
}
