import test from 'node:test';import assert from 'node:assert/strict';
import {createBeds24Budget,Beds24Deferred,responseBudget,propertyMetadata} from '../../supabase/functions/_shared/beds24-budget.mjs';
import {createAutoMessages} from '../../supabase/functions/beds24/auto-messages.mjs';
test('header accounting distinguishes missing and zero and respects provider reset',()=>{
 assert.equal(responseBudget(new Response('{}')).remaining,null);
 const x=responseBudget(new Response('{}',{status:429,headers:{'x-five-min-limit-remaining':'0','x-five-min-limit-resets-in':'123','x-request-cost':'3.5'}}));
 assert.equal(x.remaining,0);assert.equal(x.cooldown_seconds,125);assert.equal(x.cost,3.5);
 assert(!JSON.stringify(propertyMetadata({id:1,roomTypes:[{units:[{id:1,name:'101',name2:'PIN'}]}]})).includes('PIN'));
});
test('shared gate stops before network and records actual usage without sensitive query or body',async()=>{
 let blocked=true,network=0,records=[];
 const rpc=async(n,{p_action,p_data})=>{if(p_action==='check')return{skip:blocked,retry_at:new Date(Date.now()+120000).toISOString()};if(p_action==='acquire')return{lease:'permit'};if(p_action==='record')records.push(p_data);return{ok:true};};
 const b=createBeds24Budget({rpc,fetcher:async()=>{network++;return new Response('{}',{headers:{'x-request-cost':'4','x-five-min-limit-remaining':'96','x-five-min-limit-resets-in':'299'}});}});
 await assert.rejects(b.fetch('p','/bookings?id=SECRET',{method:'GET'}),e=>e.deferred&&e.notSent);assert.equal(network,0);
 blocked=false;await b.fetch('p','/bookings?id=SECRET',{method:'GET',headers:{token:'PRIVATE'}});assert.equal(network,1);assert.equal(records[0].cost,4);assert(!JSON.stringify(records).match(/SECRET|PRIVATE/));
});
test('HTTP 429 is safe to defer; a lost POST response is never classified safe to retry',async()=>{
 const rpc=async(n,{p_action})=>p_action==='acquire'?{lease:'permit'}:{ok:true};
 const b=createBeds24Budget({rpc,fetcher:async()=>new Response('{}',{status:429,headers:{'retry-after':'2'}})});
 await assert.rejects(b.fetch('p','/bookings/messages',{method:'POST'}),e=>e.deferred&&e.notSent);
 const lost=createBeds24Budget({rpc,fetcher:async()=>{throw Error('lost response');}});
 await assert.rejects(lost.fetch('p','/bookings/messages',{method:'POST'}),e=>!e.deferred&&e.message==='lost response');
});
test('automatic delivery waits before send and after explicit refusal, but preserves uncertain after timeout',async()=>{
 for(const mode of ['before','rejected','lost']){
  const calls=[];let sends=0;
  const svc=createAutoMessages({rpc:async(n,a)=>{calls.push({n,...a});if(a.p_action==='prepare')return{ok:true};return{ok:true};},credentials:async()=>({beds_property_id:10,secret:{token:'x'}}),saveBookings:async()=>{},messages:async()=>{},
   api:async(path,h,body)=>{if(mode==='before')throw new Beds24Deferred(new Date(Date.now()+120000).toISOString());if(path.startsWith('/bookings?'))return{data:[{id:1,propertyId:10,status:'confirmed',departure:'2099-01-01',apiSourceId:19}]};if(body){sends++;if(mode==='rejected')throw new Beds24Deferred(new Date(Date.now()+120000).toISOString());throw Error('network');}throw Error('unexpected');}});
  await svc.process({id:'j',lease:'l',property_id:'p',booking_id:1,rule:{enabled:true,messages:{common:'Welcome'}}});
  if(mode==='lost'){assert.equal(calls.at(-1).p_data.status,'uncertain');assert(!calls.some(x=>x.n==='beds24_defer_work'));}
  else{assert(calls.some(x=>x.n==='beds24_defer_work'));assert(!calls.some(x=>x.p_action==='finish'));assert.equal(sends,mode==='before'?0:1);}
 }
});

test('contention and reserve messages never claim actual provider exhaustion',async()=>{
 for(const reason of ['busy','pace','priority','budget','control','limit'])assert(!new Beds24Deferred(new Date().toISOString(),reason).message.includes('한도'));
 let reason;const rpc=async(n,{p_action,p_data})=>{if(p_action==='acquire')return{lease:'permit'};if(p_action==='cooldown')reason=p_data.reason;return{};};
 const b=createBeds24Budget({rpc,fetcher:async()=>new Response('{}',{status:429})});
 await assert.rejects(b.fetch('p','/bookings',{}),e=>e.reason==='provider_limit'&&e.message.includes('한도'));assert.equal(reason,'provider_limit');
});
