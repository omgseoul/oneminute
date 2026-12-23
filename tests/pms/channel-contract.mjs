import test from 'node:test';
import assert from 'node:assert/strict';
import {bookingIdentity,planChannexARI,classifyARIResponse} from '../../supabase/functions/_shared/channel-contract.mjs';
const P='11111111-1111-4111-8111-111111111111',C='22222222-2222-4222-8222-222222222222',R='33333333-3333-4333-8333-333333333333';
const ctx={propertyId:P,channexPropertyId:C,currency:'KRW',today:'2026-12-23',roomTypes:{room:{propertyId:P,channexId:R}},ratePlans:{plan:{propertyId:P,channexId:R,currency:'KRW'}}};
const av=(date='2026-12-23',availability=2)=>({kind:'availability',propertyId:P,entityId:'room',date,availability});
const rate=(values={rate:'123000'})=>({kind:'restrictions',propertyId:P,entityId:'plan',date:'2026-12-23',currency:'KRW',values});
test('identities preserve leading zeros and never substitute internal IDs',()=>{
 assert.deepEqual(bookingIdentity('beds24',{id:12,apiReference:'000007'}),{provider:'beds24',providerBookingId:'12',siteReference:'000007'});
 assert.equal(bookingIdentity('beds24',{id:12}).siteReference,null);
 assert.equal(bookingIdentity('channex',{id:R,attributes:{booking_id:C,unique_id:'BDC-123',ota_reservation_code:'0009'}}).providerBookingId,C);
 assert.equal(bookingIdentity('channex',{id:R,attributes:{unique_id:'BDC-123'}}).siteReference,null);
 assert.throws(()=>bookingIdentity('other',{id:1}));
});
test('availability and restrictions are separate, zero availability retained',()=>{
 const plan=planChannexARI(ctx,[av(undefined,0),rate()]);
 assert.equal(plan[0].path,'/api/v1/availability');assert.equal(plan[0].body.values[0].availability,0);
 assert.equal(plan[1].path,'/api/v1/restrictions');assert.equal(plan[1].body.values[0].rate,'123000');
 assert.equal(plan[1].body.values[0].property_id,C);
});
test('coalesce changes per room/day, retain independent restriction fields',()=>{
 const plan=planChannexARI(ctx,[av(),av(undefined,5),rate(),rate({stop_sell:false})]);
 assert.equal(plan[0].body.values.length,1);assert.equal(plan[0].body.values[0].availability,5);
 assert.equal(plan[1].body.values[0].rate,'123000');assert.equal(plan[1].body.values[0].stop_sell,false);
});
test('unknown mappings, foreign property, missing/zero price, wrong currency rejected',()=>{
 for(const bad of [{...av(),propertyId:C},{...av(),entityId:'unknown'},{...av(),availability:-1},rate({rate:123}),rate({rate:'0'}),rate({rate:'12.3'}),rate({rate:null}),{...rate(),currency:'USD'},rate({unknown:true}),rate({stop_sell:'false'})])assert.throws(()=>planChannexARI(ctx,[bad]));
 assert.throws(()=>planChannexARI({...ctx,roomTypes:{room:{propertyId:C,channexId:R}}},[av()]));
});
test('dates use explicit property-local today; invalid, past and >365 days rejected',()=>{
 for(const date of ['2026-02-30','2026-12-22','2027-12-23','bad'])assert.throws(()=>planChannexARI(ctx,[av(date)]));
 assert.equal(planChannexARI(ctx,[av('2027-12-22')]).length,1);
});
test('365 daily values batch without losing entries',()=>{
 const changes=Array.from({length:365},(_,i)=>av(new Date(Date.parse(ctx.today)+i*86400000).toISOString().slice(0,10)));
 const result=planChannexARI(ctx,changes);assert.equal(result.length,4);assert.equal(result.reduce((n,b)=>n+b.body.values.length,0),365);
});
test('USD decimal strings retain major units',()=>{
 const usd={...ctx,currency:'USD',ratePlans:{plan:{propertyId:P,channexId:R,currency:'USD'}}};
 assert.equal(planChannexARI(usd,[{...rate({rate:'123.45'}),currency:'USD'}])[0].body.values[0].rate,'123.45');
});
test('200 with warnings is review, 429/5xx retry, accepted is not OTA confirmation',()=>{
 assert.equal(classifyARIResponse(200,{data:[{id:R}],meta:{warnings:[{}]}}),'review');
 assert.equal(classifyARIResponse(200,{}),'review');assert.equal(classifyARIResponse(200,{data:[],meta:{warnings:[]}}),'review');
 assert.equal(classifyARIResponse(429,{}),'retry');assert.equal(classifyARIResponse(503,{}),'retry');assert.equal(classifyARIResponse(401,{}),'failed');
 assert.equal(classifyARIResponse(200,{data:[{id:R}],meta:{warnings:[]}}),'accepted');
});
