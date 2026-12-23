// Pure, offline contract. No credentials, network calls, activation or delivery side effects.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY=86400000;
function requireValue(ok,message){if(!ok)throw new Error(message);}
function dateStamp(value){requireValue(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value),'Invalid date');const n=Date.parse(value+'T00:00:00Z');requireValue(Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===value,'Invalid date');return n;}
function text(value){return typeof value==='string'&&value.trim()?value.trim():null;}
export function bookingIdentity(provider,record){
 requireValue(['beds24','channex'].includes(provider),'Unknown provider');
 const a=record.attributes||record;
 const id=provider==='beds24'?record.id:(a.booking_id||record.id);
 requireValue((typeof id==='string'&&id.length>0)||(provider==='beds24'&&Number.isSafeInteger(id)&&id>0),'Missing provider booking ID');
 return {provider,providerBookingId:String(id),siteReference:text(provider==='beds24'?a.apiReference:a.ota_reservation_code)};
}
// Major-unit decimal strings prevent the Channex integer/minor-unit ambiguity.
function money(value,currency){
 requireValue(typeof value==='string'&&/^(0|[1-9][0-9]*)(\.[0-9]{1,3})?$/.test(value)&&/[1-9]/.test(value),'Rate must be a positive decimal string');
 const digits={KRW:0,JPY:0,USD:2,EUR:2,AUD:2,GBP:2}[currency];
 requireValue(digits!==undefined,'Currency needs explicit precision configuration');
 requireValue((value.split('.')[1]||'').length<=digits,'Invalid currency precision');return value;
}
/** context maps OMS IDs to reviewed Channex IDs. Input is FINAL sell price, not Beds24 base price. */
export function planChannexARI(context,changes,{batchSize=100}={}){
 requireValue(UUID.test(context.propertyId)&&UUID.test(context.channexPropertyId),'Missing property mapping');
 requireValue(Number.isInteger(batchSize)&&batchSize>0&&batchSize<=100,'Invalid batch size');
 const today=dateStamp(context.today),groups={availability:new Map(),restrictions:new Map()};
 requireValue(Array.isArray(changes)&&changes.length<=10000,'Invalid change list');
 for(const change of changes){
  const day=dateStamp(change.date);
  requireValue(change.propertyId===context.propertyId,'Cross-property update');
  requireValue(day>=today&&day<today+365*DAY,'Outside 365-day planning window');
  requireValue(['availability','restrictions'].includes(change.kind),'Unknown change kind');
  const availability=change.kind==='availability';
  const mapping=(availability?context.roomTypes:context.ratePlans)?.[change.entityId];
  requireValue(mapping?.propertyId===context.propertyId&&UUID.test(mapping?.channexId),'Missing entity mapping');
  const value={property_id:context.channexPropertyId,[availability?'room_type_id':'rate_plan_id']:mapping.channexId,date:change.date};
  if(availability){
   requireValue(Number.isInteger(change.availability)&&change.availability>=0,'Invalid availability');
   value.availability=change.availability;
  }else{
   const allowed=['rate','min_stay_arrival','min_stay_through','max_stay','closed_to_arrival','closed_to_departure','stop_sell'];
   requireValue(change.values&&Object.keys(change.values).length>0&&Object.keys(change.values).every(k=>allowed.includes(k)),'Unsupported restriction');
   for(const [key,v] of Object.entries(change.values)){
    if(key==='rate'){
     requireValue(change.currency===context.currency&&mapping.currency===context.currency,'Currency mismatch');
     value.rate=money(v,context.currency);
    }else if(['closed_to_arrival','closed_to_departure','stop_sell'].includes(key)){
     requireValue(typeof v==='boolean','Invalid restriction boolean');value[key]=v;
    }else{requireValue(Number.isInteger(v)&&v>=(key==='max_stay'?0:1),'Invalid stay restriction');value[key]=v;}
   }
  }
  const key=mapping.channexId+':'+change.date;
  groups[change.kind].set(key,{...groups[change.kind].get(key),...value});
 }
 return Object.entries(groups).flatMap(([route,values])=>{
  const list=[...values.values()].sort((a,b)=>a.date.localeCompare(b.date));const batches=[];
  for(let i=0;i<list.length;i+=batchSize)batches.push({method:'POST',path:'/api/v1/'+route,body:{values:list.slice(i,i+batchSize)}});
  return batches;
 });
}
// HTTP 200 is not sufficient: Channex can reject individual entries via meta.warnings.
export function classifyARIResponse(status,body){
 if(status===429||status>=500)return 'retry';
 if(status<200||status>=300)return 'failed';
 if(!Array.isArray(body?.meta?.warnings)||body.meta.warnings.length||!Array.isArray(body.data)||!body.data.length)return 'review';
 return 'accepted'; // accepted for processing, NOT confirmed on the OTA
}
