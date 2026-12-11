// Calendar evidence is independent from guest delivery. Retrying this outbox never
// posts a guest message and never removes another system's booking info items.
import {accessCode,assignedUnit} from './web-checkin.mjs';
// Match the property's existing Beds24 key-icon preset. PINSENT is a different
// info code and does not activate an icon configured for PINSET.
const CALENDAR_CODE='PINSET';
export function isPinSentWrite(path,body,scope){
 if(!scope||!Number.isSafeInteger(scope.bookingId)||scope.bookingId<=0||typeof scope.pin!=='string'||!/^[A-Za-z0-9*#-]{4,32}$/.test(scope.pin)||!Array.isArray(scope.infoIds)||scope.infoIds.some(id=>!Number.isSafeInteger(id)||id<=0))return false;
 if(path!=='/bookings'||!Array.isArray(body)||body.length!==1||Object.keys(body[0]).sort().join(',')!=='id,infoItems'||body[0].id!==scope.bookingId)return false;
 const items=body[0].infoItems;
 if(!Array.isArray(items)||!items.length||items.length>20)return false;
 if(!scope.infoIds.length)return items.length===1&&Object.keys(items[0]).sort().join(',')==='code,text'&&items[0].code===CALENDAR_CODE&&items[0].text===scope.pin;
 return items.length===scope.infoIds.length&&new Set(items.map(x=>x.id)).size===items.length&&items.every(x=>Object.keys(x).sort().join(',')==='code,id,text'&&scope.infoIds.includes(x.id)&&x.code===CALENDAR_CODE&&x.text===scope.pin);
}
export function createPinCalendar({rpc,credentials,api,saveBookings}){
 const ctl=(action,data={})=>rpc('pin_calendar_internal',{p_action:action,p_data:data});
 async function process(job){
  try{
   const c=await credentials(job.property_id),path='/bookings?id='+job.booking_id+'&propertyId='+c.beds_property_id+'&includeInfoItems=true';
   const read=async()=>{const v=await api(path,{token:c.secret.token},undefined,{property:job.property_id}),b=v.data?.length===1&&v.data[0];if(!b||Number(b.id)!==Number(job.booking_id)||Number(b.propertyId)!==Number(c.beds_property_id))throw Error('예약 확인 실패');return b;};
   const b=await read();await saveBookings(job.property_id,c,[b]);
   const source=c.password_source||'info:LOCK_PIN';let assigned={unit:{}};
   if(!source.startsWith('info:')){
    const inv=await api('/properties?id='+c.beds_property_id+'&includeAllRooms=true&includeUnitDetails=true',{token:c.secret.token});
    const property=inv.data?.find(p=>Number(p.id)===Number(c.beds_property_id));
    if(!property)throw Error('객실 확인 실패');assigned=assignedUnit(b,property);
   }
   const pin=accessCode(b,assigned,source);if(!pin)throw Error('현재 비밀번호 확인 실패');
   await rpc('pin_delivery_internal',{p_action:'observe',p_property:job.property_id,p_data:{booking_id:job.booking_id,pin}});
   const valid=await ctl('verify',job);if(valid?.ok!==true)return;
   const markers=b=>(b.infoItems||[]).filter(x=>x.code===CALENDAR_CODE&&(!x.bookingId||Number(x.bookingId)===Number(job.booking_id)));
   const existing=markers(b),marked=b=>markers(b).length>0&&markers(b).every(x=>x.text===pin);
   if(!marked(b)){
    const infoIds=existing.map(x=>Number(x.id));
    const infoItems=existing.length?infoIds.map(id=>({id,code:CALENDAR_CODE,text:pin})):[{code:CALENDAR_CODE,text:pin}];
    const body=[{id:Number(job.booking_id),infoItems}],scope={bookingId:Number(job.booking_id),pin,infoIds};
    if(!isPinSentWrite('/bookings',body,scope))throw Error('캘린더 항목 확인 실패');
    await api('/bookings',{token:c.secret.token},body,{pinSent:scope,property:job.property_id});
    if(!marked(await read()))throw Error('캘린더 표시 확인 실패');
   }
   await ctl('finish',{...job,status:'done'});
  }catch(e){if(e.deferred)await rpc('beds24_defer_work',{p_kind:'pin_calendar',p_property:job.property_id,p_data:{booking_id:job.booking_id,lease:job.lease,retry_at:e.retryAt}});else await ctl('finish',{...job,status:'pending'});}
 }
 async function drain(){for(let i=0;i<4;i++){const job=await ctl('claim');if(job?.empty||!job?.booking_id)return;await process(job);}}
 return {drain,process};
}
