// Shared across the Beds24 and IoT workers. No tokens, URLs with query values,
// guest content or PINs are included in accounting records.
export function beds24WaitMessage(reason='limit') {
 return ({busy:'다른 Beds24 요청을 처리 중입니다.',pace:'Beds24 요청 간격을 조절 중입니다.',in_progress:'이 대화를 동기화 중입니다.',priority:'자동메시지를 먼저 처리하고 있습니다.',budget:'자동메시지용 호출 여유를 확보하기 위해 조회를 잠시 대기합니다.',provider_limit:'Beds24 호출 한도에 도달해 회복을 기다리고 있습니다.',control:'Beds24 연결 상태를 확인하지 못했습니다.',retry_wait:'Beds24 조회를 다시 준비하고 있습니다.',limit:'Beds24 연결 보호를 위해 잠시 대기합니다.'})[reason]||'Beds24 조회를 잠시 대기합니다.';
}
export class Beds24Deferred extends Error {
 constructor(retryAt,reason='limit') {
  const at=Date.parse(retryAt);
  super(beds24WaitMessage(reason));
  this.name='Beds24Deferred';this.status=429;this.deferred=true;this.notSent=true;
  this.retryAt=new Date(Number.isFinite(at)?at:Date.now()+60000).toISOString();this.reason=reason;
 }
}
const numberHeader=(headers,key)=>{const v=headers.get(key);return v!==null&&v.trim()!==''&&Number.isFinite(Number(v))&&Number(v)>=0?Number(v):null;};
export function responseBudget(response,now=Date.now()) {
 const h=response.headers,reset=numberHeader(h,'x-five-min-limit-resets-in');
 const retry=h.get('retry-after'),parsed=retry!==null?(Number.isFinite(Number(retry))?Number(retry):(Date.parse(retry)-now)/1000):null,seconds=Number.isFinite(parsed)&&parsed>=0?parsed:null;
 return {status:response.status,cost:numberHeader(h,'x-request-cost'),remaining:numberHeader(h,'x-five-min-limit-remaining'),
  reset_seconds:reset===null?null:Math.min(3600,Math.ceil(reset)+2),
  cooldown_seconds:response.status===429?Math.min(3600,Math.max(2,Math.ceil(reset??seconds??300)+2)):null};
}
export function createBeds24Budget({rpc,fetcher=fetch,now=()=>Date.now(),sleep=ms=>new Promise(r=>setTimeout(r,ms))}) {
 const control=(action,p,data={})=>rpc('online_sync_control',{p_action:action,p_property:p,p_data:data});
 async function fetchRequest(property,path,init,{feature='online',priority=1}={}) {
  const endpoint=path.split('?')[0],method=init.method||'GET',start=now();let ticket;
  try {
   const existing=await control('check',property);
   if(existing.skip)throw new Beds24Deferred(existing.retry_at,existing.reason||'limit');
   for(let i=0;i<9;i++) {
    ticket=await control('acquire',property,{feature,priority,endpoint,method});
    if(ticket.lease)break;
    if(!ticket.skip)throw Error('Beds24 request permit missing');
    const delay=Math.max(80,Date.parse(ticket.retry_at)-now());
    if(!['busy','pace'].includes(ticket.reason)||!Number.isFinite(delay)||now()-start+delay>6000)throw new Beds24Deferred(ticket.retry_at,ticket.reason);
    await sleep(Math.min(delay,800));
   }
   if(!ticket?.lease)throw new Beds24Deferred(ticket?.retry_at,'busy');
  } catch(e) {if(e.deferred)throw e;throw new Beds24Deferred(new Date(now()+60000).toISOString(),'control');}
  let response;
  try {response=await fetcher('https://beds24.com/api/v2'+path,init);}
  catch(e) {await control('record',property,{lease:ticket.lease,status:0}).catch(()=>{});throw e;}
  const observation=responseBudget(response,now());
  // A successful provider write stays successful even if recording its usage
  // fails. The durable permit expires conservatively in that case.
  await control('record',property,{lease:ticket.lease,...observation}).catch(()=>{});
  if(response.status===429||observation.remaining===0) {
   const seconds=observation.cooldown_seconds??observation.reset_seconds??302;
   await control('cooldown',property,{seconds,reason:response.status===429?'provider_limit':'budget'}).catch(()=>{});
   if(response.status===429)throw new Beds24Deferred(new Date(now()+seconds*1000).toISOString(),'provider_limit');
  }
  return response;
 }
 return {fetch:fetchRequest,control};
}

// Only stable room labels and currency are reused. Unit password fields, guest
// details, credential material and provider text are deliberately excluded.
export function propertyMetadata(p) {
 return {id:p.id,name:p.name,currency:p.currency,unitsLoaded:true,roomTypes:(p.roomTypes||[]).map(r=>({id:r.id,name:r.name,qty:r.qty,
  units:(r.units||[]).map(u=>({id:u.id,name:u.name}))}))};
}
