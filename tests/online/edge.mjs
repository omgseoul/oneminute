import assert from 'node:assert/strict';
import {createBedsHandler,dateRange,selectBooking,selectMessage,selectProperty} from '../../supabase/functions/beds24/handler.mjs';
const p='00000000-0000-0000-0000-000000000001',token='00000000-0000-0000-0000-000000000002',id='00000000-0000-0000-0000-000000000003';
let calls=[],outboxStatus=null,responseMode='ok',notify=false,hydrate=false,skipSync=false,limited=false,rateLimit=false,metadataCached=false,lastSync=null;
const res=v=>new Response(JSON.stringify(v),{headers:{'Content-Type':'application/json'}});
const fetcher=async(url,options={})=>{const b=options.body?JSON.parse(options.body):{},a=b.p_action;calls.push({url,a,body:b});
 if(url.includes('/rpc/online_sync_control')){if(a==='acquire')return res({lease:'00000000-0000-0000-0000-000000000099'});if(a==='begin')return res(skipSync?{skip:true}:{lease:id,last_success:lastSync});if(a==='check')return res({skip:limited});if(a==='cooldown'){limited=true;return res({skip:true});}if(a==='metadata_needed')return res(metadataCached?[]:b.p_data.ids);return res({ok:true});}
 if(url.includes('/rpc/online_owner')){if(a==='auth'){if(b.p_token!==token)return new Response(JSON.stringify({code:'P0001',message:'관리자'}),{status:400});return res({property_id:b.p_data.property_id||p,actor:'owner:test'});}if(a==='prepare_send'){if(outboxStatus)return res({ok:true,skip:true,status:outboxStatus});outboxStatus='sending';return res({ok:true});}return res({ok:true});}
 if(url.endsWith('/rpc/online_booking_reconcile'))return Response.json([]);
 if(url.includes('/rpc/online_internal')){if(a==='credentials')return res({beds_property_id:100,secret:{token:'secret-access',refreshToken:'secret-refresh',expiresAt:Date.now()+9999999}});if(a==='finish_send')outboxStatus=b.p_data.status;if(a==='push_pending')return res([]);if(a==='webhook'){if(b.p_data.key!=='a'.repeat(64))return new Response(JSON.stringify({code:'P0001',message:'invalid_webhook'}),{status:400});notify=true;}return res({ok:true});}
 if(url.includes('/bookings/messages')&&options.method==='POST'){if(responseMode==='timeout')throw Error('timeout');if(responseMode==='reject')return res([{success:false}]);return res([{success:true,new:{id:500}}]);}
 if(url.includes('/bookings/messages')&&rateLimit)return new Response('{}',{status:429,headers:{'x-five-min-limit-resets-in':'123'}});
 if(url.includes('/bookings/messages'))return res({data:hydrate?[{id:20,bookingId:10,propertyId:100,source:'guest',message:'hello'},{id:21,bookingId:11,propertyId:100,source:'guest',message:'cancel'}]:[],pages:{nextPageExists:false}});
 if(url.includes('/bookings?'))return res({data:hydrate?(url.includes('status=cancelled')?[{id:11,propertyId:100,status:'cancelled'}]:[{id:10,propertyId:100,status:'confirmed'}]):[{id:10,propertyId:100,firstName:'G'}],pages:{nextPageExists:false}});
 throw Error('Unexpected '+url);
};
const env=n=>({SUPABASE_URL:'https://test.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'service'})[n];
const handler=createBedsHandler({env,fetcher,waitUntil:()=>{}});
const request=(action,data={},t=token)=>handler(new Request('https://test.supabase.co/functions/v1/beds24',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,data,access_token:t})}));
assert.throws(()=>dateRange({from:'2026-02-30',to:'2026-03-01',basis:'arrival'}));assert.throws(()=>dateRange({from:'2026-01-01',to:'2026-12-01',basis:'arrival'}));
assert(!('creditCardNumber' in selectBooking({id:1,creditCardNumber:'do not retain'})));assert(!('attachment' in selectMessage({id:1,attachment:'huge'})));
let r=await request('send',{booking_id:10,id,body:'Hi'},p);assert.equal(r.status,400);assert(!calls.some(c=>c.url.startsWith('https://beds24.com')),'auth before outbound access');calls=[];
r=await request('send',{booking_id:10,id,body:'Hi'});assert.equal((await r.json()).status,'sent');await request('send',{booking_id:10,id,body:'Hi'});assert.equal(calls.filter(c=>c.url.endsWith('/bookings/messages')&&Array.isArray(c.body)).length,1,'no duplicate OTA send');
outboxStatus=null;responseMode='timeout';r=await request('send',{booking_id:10,id,body:'Hi'});assert.equal((await r.json()).status,'uncertain');
outboxStatus=null;responseMode='reject';r=await request('send',{booking_id:10,id,body:'Hi'});assert.equal((await r.json()).status,'failed');
r=await handler(new Request(`https://test.supabase.co/functions/v1/beds24/webhook?property=${p}&key=${'b'.repeat(64)}`,{method:'POST',body:JSON.stringify({booking:{id:10}})}));assert.equal(r.status,400);assert(!notify);
r=await handler(new Request('https://test.supabase.co/functions/v1/beds24',{method:'POST',headers:{Origin:'https://evil.test'},body:'{}'}));assert.equal(r.status,403);
calls=[];hydrate=true;r=await request('sync_messages',{property_id:id,statuses:['confirmed']});assert.equal(r.status,200);assert(calls.filter(c=>c.a==='auth').every(c=>c.body.p_data.property_id===id));assert(calls.filter(c=>c.a==='credentials'||c.a==='bookings'||c.a==='messages').every(c=>c.body.p_property===id),'all internal requests use authorized selected branch');assert(calls.some(c=>c.url.includes('/bookings?')&&new URL(c.url).searchParams.getAll('id').length===2),'hydrate booking status in batches');assert(calls.some(c=>c.url.includes('status=cancelled')));assert.deepEqual(calls.find(c=>c.a==='inbox').body.p_data.statuses,['confirmed']);
console.log('online edge: auth first, range validation, minimal data storage, duplicate prevention and ambiguous send handling passed');

calls=[];skipSync=true;r=await request('sync_messages');assert.equal(r.status,200);assert((await r.json()).cached);assert(!calls.some(c=>c.url.startsWith('https://beds24.com')),'sync lease/cooldown returns stored inbox without any Beds24 call');
skipSync=false;rateLimit=true;calls=[];r=await request('sync_messages');let value=await r.json();assert.equal(r.status,200);assert(value.cached&&value.warning.includes('저장된'));assert.equal(value.sync_status,'waiting');assert.equal(value.deferred_reason,'provider_limit');assert(value.retry_at);assert.equal(calls.find(c=>c.a==='finish').body.p_data.deferred_reason,'provider_limit');assert.equal(calls.find(c=>c.a==='cooldown').body.p_data.seconds,125,'provider reset header persisted with margin');
calls=[];r=await request('sync_messages');assert.equal(r.status,200);assert(!calls.some(c=>c.url.startsWith('https://beds24.com')),'other edge invocation obeys persisted cooldown');
limited=false;rateLimit=false;metadataCached=true;calls=[];r=await request('sync_messages');assert.equal(r.status,200);assert(!calls.some(c=>c.url.includes('/bookings?')),'recent booking metadata is not reloaded for the entire inbox');
console.log('online edge cache: duplicate sync suppression, 429 cache fallback, shared cooldown and metadata reuse passed');

lastSync=new Date().toISOString();calls=[];await request('sync_messages');assert(calls.some(c=>c.url.includes('maxAge=2')),'warm sync only fetches overlapping recent days');
// Translation is owner-authorized, cached and completely separate from AI billing.
let translationCalls=[],translationCached=false,translationFinished=false;
const th=createBedsHandler({env,waitUntil:()=>{},fetcher:async(url,options={})=>{
 const b=options.body?JSON.parse(options.body):{};translationCalls.push({url,b,headers:options.headers});
 if(url.endsWith('/rpc/online_owner')){if(b.p_action==='auth'&&b.p_token!==token)return new Response(JSON.stringify({code:'P0001',message:'관리자'}),{status:400});return res({ok:true,property_id:p});}
 if(url.endsWith('/rpc/translation_control')){if(b.p_action==='claim')return res(translationCached?{cached:true,text:'안녕하세요'}:{id,body:'hello',target:'ko',key:'translation-secret',lease:id});translationFinished=true;return res({ok:true});}
 if(url==='https://translation.googleapis.com/language/translate/v2')return res({data:{translations:[{translatedText:'안녕하세요'}]}});
 throw Error('Unexpected translation request');
}});
const trRequest=t=>th(new Request('https://test.supabase.co/functions/v1/beds24',{method:'POST',body:JSON.stringify({action:'translate',access_token:t,data:{message_id:20,property_id:p}})}));
await trRequest(p);assert(!translationCalls.some(c=>c.url.includes('googleapis')),'denied owner never reaches translator');translationCalls=[];
let trResult=await (await trRequest(token)).json();assert.equal(trResult.text,'안녕하세요');assert(translationFinished);assert(!JSON.stringify(trResult).includes('translation-secret'));assert.equal(translationCalls.find(c=>c.url.includes('googleapis')).b.q,'hello','only server-loaded message body sent for translation');assert(!translationCalls.some(c=>c.url.includes('openai')||c.url.includes('guest_ai')));
translationCached=true;translationCalls=[];trResult=await (await trRequest(token)).json();assert(trResult.cached);assert(!translationCalls.some(c=>c.url.includes('googleapis')),'repeat translation has no provider call');
console.log('Translation: tenant authorization, minimal text, no AI credits, cached reuse passed');

// Booking Data validates the selected basis and shares the matching sync lease.
limited=false;rateLimit=false;skipSync=false;calls=[];
r=await request('sync_booking_data',{property_id:id,from:'2026-11-01',to:'2026-11-13',basis:'booked'});assert.equal(r.status,200);
assert.equal(calls.find(c=>c.a==='begin').body.p_data.scope,'bookings:booked:2026-11-01:2026-11-13');
assert(calls.some(c=>c.url.includes('/bookings?')&&new URL(c.url).searchParams.has('bookingTimeFrom')));
assert(!calls.some(c=>c.url.includes('/bookings?')&&new URL(c.url).searchParams.has('arrivalFrom')));
assert.equal(calls.find(c=>c.a==='booking_data').body.p_data.property_id,id);assert(calls.some(c=>c.a==='push_pending'),'booking sync drains newly created same-day alerts');
for(const basis of ['arrival','departure']){calls=[];r=await request('sync_booking_data',{from:'2026-12-04',to:'2026-12-04',basis});assert.equal(r.status,200);assert.equal(calls.find(c=>c.a==='begin').body.p_data.scope,'bookings:'+basis+':2026-12-04:2026-12-04');assert(calls.some(c=>c.url.includes('/bookings?')&&new URL(c.url).searchParams.has(basis+'From')));}
for(const unknown of [false,true]){calls=[];r=await request('sync_booking_data',{from:'2026-12-04',to:'2026-12-04',basis:'cancelled',cancellation_date_unknown:unknown});const value=await r.json();assert.equal(r.status,200);assert(value.history_only);assert(calls.some(c=>c.a==='booking_data'&&c.body.p_data.basis==='cancelled'));assert(!calls.some(c=>c.url.startsWith('https://beds24.com')),'cancellation history never initiates a provider-wide scan');}
for(const data of [{basis:'bad'},{basis:'cancelled',from:'2026-01-01',to:'2026-12-04'}]){calls=[];r=await request('sync_booking_data',{from:'2026-12-04',to:'2026-12-04',...data});assert.equal(r.status,400);assert(!calls.some(c=>c.url.startsWith('https://beds24.com')));}
skipSync=true;calls=[];r=await request('sync_booking_data',{from:'2026-11-01',to:'2026-11-13'});assert((await r.json()).cached);assert(!calls.some(c=>c.url.startsWith('https://beds24.com')));assert(calls.some(c=>c.a==='booking_data'));
for(const action of ['booking_data','booking_data_count','save_booking_alert','save_auto_translation','save_message_alert_draft','save_message_alert']){calls=[];r=await request(action,{property_id:id});assert.equal(r.status,200);assert.equal(calls.at(-1).body.p_data.property_id,id);assert(!calls.some(c=>c.url.startsWith('https://beds24.com')));}
calls=[];r=await request('booking_data_count',{property_id:id},p);assert.equal(r.status,400);assert(!calls.some(c=>c.a==='booking_data_count'),'unauthorized caller cannot read booking counts');
console.log('Booking Data edge: authorized branch, booking-time query, shared sync lease, stored reads and notification draining passed');

calls=[];hydrate=false;skipSync=false;limited=false;rateLimit=false;const checkout=await request('sync_bookings',{basis:'departure',from:'2027-02-01',to:'2027-02-03'});assert.equal(checkout.status,200);const checkoutUrls=calls.filter(c=>c.url.startsWith('https://beds24.com/api/v2/bookings?')).map(c=>new URL(c.url));assert(checkoutUrls.some(u=>u.searchParams.get('departureFrom')==='2027-01-31'&&u.searchParams.get('departureTo')==='2027-02-04'));assert(!checkoutUrls.some(u=>u.searchParams.has('arrivalFrom')));console.log('Check-in list edge: checkout synchronization uses departure bounds');

// Room metadata is reduced to identifiers and display names before caching.
const inventory=selectProperty({id:100,name:'A',token:'never-cache',roomTypes:[{id:10,name:'Double',roomType:'double',qty:2,note:'private',units:[{id:1,name:'501',name2:'Terrace',note:'private'}]}]});
assert.equal(inventory.roomTypes[0].qty,2);assert.equal(inventory.roomTypes[0].units[0].name2,'Terrace');assert(!JSON.stringify(inventory).includes('private'));assert(!JSON.stringify(inventory).includes('never-cache'));
let inventoryCalls=[];const inventoryHandler=createBedsHandler({env,waitUntil:()=>{},fetcher:async(url,o={})=>{const b=o.body?JSON.parse(o.body):{};inventoryCalls.push({url,b});if(url.endsWith('/rpc/online_owner'))return res(b.p_action==='auth'?{property_id:p,actor:'owner'}:{ok:true,properties:[inventory]});if(url.endsWith('/rpc/online_sync_control'))return res({lease:'00000000-0000-0000-0000-000000000099'});if(url.endsWith('/rpc/online_internal'))return res(b.p_action==='credentials'?{secret:{token:'fixture',refreshToken:'fixture',expiresAt:Date.now()+3600000}}:{ok:true});if(url.startsWith('https://beds24.com/api/v2/properties?'))return res({data:[{id:100,name:'A',roomTypes:[{id:10,name:'Double',qty:1,units:[{id:1,name:'501',name2:'Terrace',note:'private'}]}]}],pages:{nextPageExists:false}});throw Error('Unexpected inventory call');}});
const inventoryResponse=await inventoryHandler(new Request('https://test.supabase.co/functions/v1/beds24',{method:'POST',body:JSON.stringify({action:'properties',access_token:token,data:{property_id:p}})}));assert.equal(inventoryResponse.status,200);assert(inventoryCalls.some(c=>c.url.includes('includeAllRooms=true&includeUnitDetails=true')));assert(!JSON.stringify(inventoryCalls.find(c=>c.b.p_action==='inventory').b.p_data.properties).includes('note'));console.log('Inventory edge: explicit full-unit read, minimal retained display metadata and scoped settings response passed');

async function testWebhookReply({mode='automatic', disposition='answer', skipClaim=false, stale=false, timeout=false, contractValid=true}={}){
 const pending=[], writes=[], events=[];
 let claimed=false;
 const webhook=createBedsHandler({env,waitUntil:work=>pending.push(work),fetcher:async(url,options={})=>{
  const body=options.body?JSON.parse(options.body):{}, action=body.p_action;
  if(url.includes('/rpc/online_sync_control'))return res({skip:false,lease:'00000000-0000-0000-0000-000000000099'});
  if(url.includes('/rpc/online_internal')){
   events.push(action);
   if(['booking_push_properties','maintenance','push_pending'].includes(action))return res([]);
   if(action==='claim'){if(claimed)return res({empty:true});claimed=true;return res({property_id:p,booking_id:10});}
   if(action==='credentials')return res({ai_mode:mode,beds_property_id:100,secret:{token:'access',refreshToken:'refresh',expiresAt:Date.now()+600000}});
   if(action==='draft_claim'){
    assert.equal(body.p_data.actor,mode==='automatic'?'ai:automatic':'webhook');
    if(skipClaim)return res({skip:true});
    return res({id,data_revision:5,history:[{role:'user',content:'Check-in time?'}],data:[{id:'1',title:'Check-in',answer:'3 PM'}],alert_rules:{}});
   }
   if(action==='prepare_auto_reply')return res(stale?{skip:true}:{body:'Check-in starts at 3 PM.'});
   if(action==='finish_send')events.push(body.p_data.status);
   return res({ok:true});
  }
  if(url.includes('/rpc/guest_ai_credentials'))return res({enabled:true,key:'fixture'});
  if(url.includes('/v1/responses')&&JSON.parse(options.body).text?.format?.name==='guest_reply_language_check')return res({status:'completed',usage:{input_tokens:10,output_tokens:10},output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({response_contract_valid:contractValid,no_repeated_guidance:true,target_language:'en',matches:true,confident:true})}]}]});
  if(url.includes('/v1/responses'))return res({status:'completed',usage:{input_tokens:10,output_tokens:10},output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({response_type:'new_question',acknowledgment_of:[],reply:'Check-in starts at 3 PM.',disposition,reason:'',alert_kind:disposition==='answer'?'none':'handoff',parts:[{question:'Check-in time?',sources:['1'],needs_human:disposition!=='answer'}]})}]}]});
  if(url.includes('/bookings/messages')&&options.method==='POST'){
   writes.push(body);
   if(timeout)throw Error('timeout');
   return res([{success:true,new:{id:22}}]);
  }
  if(url.includes('/bookings/messages'))return res({data:[]});
  if(url.includes('/bookings?'))return res({data:[{id:10,propertyId:100,status:'confirmed'}]});
  throw Error('Unexpected fixture request '+url);
 }});
 const response=await webhook(new Request(`https://test.supabase.co/functions/v1/beds24/webhook?property=${p}&key=${'a'.repeat(64)}`,{method:'POST',body:JSON.stringify({booking:{id:10},message:{id:20}})}));
 assert.equal(response.status,200);
 await Promise.all(pending);
 return {writes,events};
}
const automatic=await testWebhookReply();
assert.deepEqual(automatic.writes,[[{bookingId:10,message:'Check-in starts at 3 PM.'}]]);
assert(automatic.events.includes('sent'));
assert(automatic.events.indexOf('prepare_auto_reply')>automatic.events.lastIndexOf('draft_finish'));
for(const options of [{mode:'off'},{mode:'approval'},{skipClaim:true},{stale:true},{disposition:'handoff'},{contractValid:false}]){
 const result=await testWebhookReply(options);
 assert(result.events.includes('ack'));assert.equal(result.writes.length,0);
}
const ambiguous=await testWebhookReply({timeout:true});assert.equal(ambiguous.writes.length,1);assert(ambiguous.events.includes('uncertain'));
console.log('Webhook AI auto-send: guarded send, manual approval, stale/handoff suppression and ambiguous provider results passed');

const {draftFailureReason}=await import('../../supabase/functions/beds24/handler.mjs');
assert.match(draftFailureReason(Error('invalid_source'),'validation'),/등록되지 않은 참고 항목/);
assert.match(draftFailureReason(Error('ungrounded_answer'),'validation'),/매뉴얼 근거/);
assert.match(draftFailureReason(Error('sensitive raw output'),'parse'),/형식/);
assert(!draftFailureReason(Error('sensitive raw output'),'parse').includes('sensitive'));
assert.match(draftFailureReason(new DOMException('timeout','TimeoutError'),'request'),/시간 초과/);
assert.match(draftFailureReason(Error('provider_http'),'request',429),/429/);
console.log('AI failures retain safe, specific provider/timeout/format/validation reasons');
