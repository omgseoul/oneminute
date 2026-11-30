// Absence in a date-filtered response is not evidence of cancellation. Recheck
// known Direct IDs without date/property filters, including cancelled bookings.
export function createBookingReconciliation({rpc,api,saveBookings}){
 const state=(action,property,data)=>rpc('online_booking_reconcile',{p_action:action,p_property:property,p_data:data});
 async function repair(property,c,records){
  const results=new Map();
  for(let offset=0;offset<records.length;offset+=50){
   const batch=records.slice(offset,offset+50),ids=new Set(batch.map(x=>Number(x.id))),found=new Map();
   const query=new URLSearchParams({includeInfoItems:'true'});for(const id of ids)query.append('id',String(id));
   for(const suffix of ['', '&status=cancelled']){
    let page=1;while(page<=100){
     const v=await api('/bookings?'+query+suffix+'&page='+page,{token:c.secret.token});
     // Deletion inference requires an explicitly successful, complete response.
     if(v.success!==true||!Array.isArray(v.data)||v.data.some(x=>!ids.has(Number(x.id))))throw Error('예약 삭제 여부를 확인하지 못했습니다.');
     for(const b of v.data){if(!Number.isSafeInteger(Number(b.propertyId))||Number(b.propertyId)<=0)throw Error('예약 숙소를 확인하지 못했습니다.');found.set(Number(b.id),b);}
     if(v.pages?.nextPageExists!==true)break;
     if(++page>100)throw Error('예약 삭제 여부를 확인하지 못했습니다.');
    }
   }
   const current=[...found.values()].filter(b=>Number(b.propertyId)===Number(c.beds_property_id));
   if(current.length){await saveBookings(property,c,current);for(const b of current)results.set(Number(b.id),{id:Number(b.id),status:b.status});}
   const absent=batch.filter(b=>!found.has(Number(b.id)));
   if(!absent.length)continue;
   const access=await api('/properties?id='+c.beds_property_id,{token:c.secret.token});
   if(access.success!==true||!Array.isArray(access.data)||access.data.length!==1||Number(access.data[0].id)!==Number(c.beds_property_id))throw Error('숙소 접근 권한을 확인하지 못해 예약 상태를 유지합니다.');
   for(const record of absent){
    const result=await state('mark_deleted',property,{booking_id:record.id,expected_updated_at:record.updated_at,beds_property_id:c.beds_property_id});
    if(!result?.detail)throw Error('예약 정보가 변경되었습니다. 다시 확인해주세요.');
    results.set(Number(record.id),result.detail);
   }
  }
  return results;
 }
 return {
  async detail(property,c,id){const records=await state('candidates',property,{booking_id:id});if(!Array.isArray(records))throw Error('저장된 예약을 확인하지 못했습니다.');if(!records.length)return null;return (await repair(property,c,records)).get(Number(id))||null;},
  async range(property,c,range,seen){const records=await state('candidates',property,{...range,seen:[...seen]});if(!Array.isArray(records))throw Error('저장된 예약을 확인하지 못했습니다.');if(records.length)await repair(property,c,records);}
 };
}
