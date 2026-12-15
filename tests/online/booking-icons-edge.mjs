import assert from 'node:assert/strict';
import {parseIconPresets,createBookingIcons,isBookingIconWrite,bookingIconCodes} from '../../supabase/functions/beds24/booking-icons.mjs';
assert.equal(parseIconPresets('PINSENT I-key |발송 완료')[0].code,'PINSENT');
const presets=parseIconPresets('PINSET I-key |비번 안내\nCHECKIN I-sign-in-alt\nCHECKOUT I-sign-out-alt');
assert.equal(presets[0].label,'비번 안내');
for(const v of ['LOCK_PIN I-key','DOOR_PIN I-key','BAD <script>','CHECKIN I-key\nCHECKIN I-bell','CHECKIN I-../../x'])assert.throws(()=>parseIconPresets(v));
let records=[{id:1,code:'LOCK_PIN',text:'0123'},{id:2,code:'OTHER',text:'keep'}],writes=[],wrong=false;
const rpc=async(name,args)=>{assert.equal(name,'booking_annotations');assert.equal(args.p_property,'home');return {room_history:[],icon_presets:args.p_presets||presets};};
const api=async(path,headers,body,opts)=>{
 if(path.startsWith('/bookings?'))return {data:[{id:10,propertyId:wrong?999:100,infoItems:records}]};
 assert.equal(path,'/bookings');assert.equal(opts.confirmation,undefined);assert(isBookingIconWrite(path,body,opts.bookingIcon));writes.push(body);
 for(const x of body[0].infoItems)if(x.code)records.push({...x,id:10});else records=records.filter(r=>r.id!==x.id);
 return [{success:true}];
};
const svc=createBookingIcons({api,rpc,credentials:async()=>({beds_property_id:100,secret:{token:'token'}}),saveBookings:async()=>{}});
let v=await svc.run('booking_icon_set','home',10,{code:'CHECKIN',enabled:true,sensitive_password:'secret'},'owner');assert.deepEqual(v.selected,['CHECKIN']);assert.equal(writes.length,1);
await svc.run('booking_icon_set','home',10,{code:'CHECKIN',enabled:true},'owner');assert.equal(writes.length,1,'idempotent selection');
await svc.run('booking_icon_set','home',10,{code:'CHECKIN',enabled:false,sensitive_password:'secret'},'owner');assert.deepEqual(records,[{id:1,code:'LOCK_PIN',text:'0123'},{id:2,code:'OTHER',text:'keep'}]);
await assert.rejects(()=>svc.run('booking_icon_set','home',10,{code:'LOCK_PIN',enabled:false},'owner'));
wrong=true;await assert.rejects(()=>svc.run('booking_icon_set','home',10,{code:'CHECKIN',enabled:true},'owner'));assert.equal(writes.length,2,'wrong property never written');
console.log('Icons: presets validation, exact scoped writes, original info/PIN preserved, idempotency and verification passed');

// The shared Edge entry point must authorize each requested property/action
// before reading provider credentials or attempting any mutation.
const {createBedsHandler}=await import('../../supabase/functions/beds24/handler.mjs');
let providerCalls=0;
const handler=createBedsHandler({env:k=>({SUPABASE_URL:'https://fixture',SUPABASE_SERVICE_ROLE_KEY:'service'})[k],fetcher:async(url,o)=>{
 if(url.endsWith('/online_owner')){const b=JSON.parse(o.body);assert.equal(b.p_data.request_action,'booking_icon_set');return Response.json({code:'P0001',message:'관리자 설정 권한이 필요합니다.'},{status:403});}
 providerCalls++;throw Error('Unauthorized operation reached provider');
}});
const denied=await handler(new Request('https://fixture/beds24',{method:'POST',body:JSON.stringify({action:'booking_icon_set',access_token:'00000000-0000-0000-0000-000000000001',data:{property_id:'00000000-0000-0000-0000-000000000002',booking_id:10,code:'CHECKIN',enabled:true}})}));
assert.equal(denied.status,400);assert.equal(providerCalls,0);

// Existing properties without a separately registered OMS catalog retain the known key option.
wrong=false;
const defaultSvc=createBookingIcons({api,credentials:async()=>({beds_property_id:100,secret:{token:'token'}}),rpc:async()=>({room_history:[],icon_presets:[]}),saveBookings:async()=>{}});
const defaults=await defaultSvc.metadata('home',10);
assert.equal(defaults.using_default_presets,true);assert.deepEqual(defaults.icon_presets.map(x=>[x.code,x.icon]),[['CHECKIN','sign-in-alt'],['CHECKOUT','sign-out-alt'],['UPGRADE','arrow-up'],['PINSET','key'],['PINSENT','key'],['MIDCLEAN','broom']]);
assert.equal((await svc.metadata('home',10)).using_default_presets,false,'custom catalogs are retained');
const keyResult=await defaultSvc.run('booking_icon_set','home',10,{code:'PINSET',enabled:true,sensitive_password:'secret'},'owner');assert.deepEqual(keyResult.selected,['PINSET']);assert.equal(records.find(x=>x.code==='LOCK_PIN').text,'0123');
console.log('Empty catalog: known PINSET fallback selectable and verified without modifying the password; configured catalogs preserved');

const scope={bookingId:10,code:'CHECKIN',removeIds:[9]},valid=[{id:10,infoItems:[{code:'CHECKIN',text:'OMS 아이콘 설정'}]}];assert(isBookingIconWrite('/bookings',valid,scope));
for(const body of [[{...valid[0],roomId:4}],[{id:10,infoItems:[{code:'LOCK_PIN',text:'1234'}]}],[{id:10,infoItems:[{id:1}]}],[{id:11,infoItems:valid[0].infoItems}],[{id:10,infoItems:[{code:'CHECKIN',text:'OMS 아이콘 설정',id:9}]}]])assert.equal(isBookingIconWrite('/bookings',body,scope),false);
assert.equal(isBookingIconWrite('/bookings',valid,undefined),false);assert.equal(isBookingIconWrite('/bookings',valid,{...scope,code:'OTHER'}),false);
assert.deepEqual(bookingIconCodes({id:10,infoItems:[{code:'PINSET'},{code:'LOCK_PIN'},{code:'DOOR_PIN'},{code:'PINSET'},{code:'CHECKIN',bookingId:11}]}),['PINSET']);
records=[...['A','B','C','D'].map((code,i)=>({id:i+1,code})),{id:9,code:'LOCK_PIN',text:'0123'}];
const five=createBookingIcons({api,credentials:async()=>({beds_property_id:100,secret:{token:'token'}}),rpc:async()=>({icon_presets:['A','B','C','D','E'].map(code=>({code,icon:'star'}))}),saveBookings:async()=>{}});
const count=writes.length;await assert.rejects(()=>five.run('booking_icon_set','home',10,{code:'E',enabled:true},'owner'),/4개/);assert.equal(writes.length,count);
await five.run('booking_icon_set','home',10,{code:'A',enabled:false},'owner');await five.run('booking_icon_set','home',10,{code:'E',enabled:true},'owner');assert.equal(records.find(x=>x.code==='LOCK_PIN').text,'0123');
console.log('Four-icon limit, scoped password-free payload guard and sensitive Info Item protection passed');

// Exercise the real API wrapper: icon writes skip sensitive-password RPC only
// after property authorization, while unrelated fields cannot enter the payload.
const home='00000000-0000-0000-0000-000000000002',ownerToken='00000000-0000-0000-0000-000000000001';
let authorized=false,sensitiveChecks=0,providerWrites=0,liveItems=[{id:1,code:'LOCK_PIN',text:'0473'}],detailSnapshot={id:10,icon_codes:[]};
const integrated=createBedsHandler({env:k=>({SUPABASE_URL:'https://fixture',SUPABASE_SERVICE_ROLE_KEY:'service'})[k],fetcher:async(url,o={})=>{
 const b=o.body?JSON.parse(o.body):{};
 if(url.endsWith('/online_owner')){assert.equal(b.p_token,ownerToken);assert.equal(b.p_data.property_id,home);assert.equal(b.p_data.request_action,'booking_icon_set');authorized=true;return Response.json({property_id:home});}
 if(url.endsWith('/verify_owner_sensitive_password')){sensitiveChecks++;throw Error('Unexpected secondary-password requirement');}
 if(url.endsWith('/booking_annotations'))return Response.json({icon_presets:[{code:'PINSET',icon:'key',label:'열쇠'}]});
 if(url.endsWith('/online_internal')){assert(authorized);if(b.p_action==='credentials')return Response.json({beds_property_id:100,secret:{token:'provider',refreshToken:'refresh',expiresAt:Date.now()+900000}});return Response.json({ok:true});}
 if(url.endsWith('/online_sync_control'))return Response.json({skip:false,lease:'00000000-0000-0000-0000-000000000099'});
 if(url.endsWith('/pin_delivery_internal'))return Response.json({ok:true});
 if(url.endsWith('/booking_detail_cache')){if(b.p_action==='set')detailSnapshot=b.p_detail;return Response.json(detailSnapshot);}
 if(url.includes('/bookings?'))return Response.json({data:[{id:10,propertyId:100,infoItems:liveItems}]});
 if(url.endsWith('/bookings')){assert(authorized);providerWrites++;assert.deepEqual(Object.keys(b[0]).sort(),['id','infoItems']);for(const item of b[0].infoItems)if(item.code)liveItems.push({...item,id:2});else liveItems=liveItems.filter(x=>x.id!==item.id);return Response.json([{success:true}]);}
 throw Error('Unexpected '+url);
}});
for(const enabled of [true,false]){authorized=false;const response=await integrated(new Request('https://fixture/beds24',{method:'POST',body:JSON.stringify({action:'booking_icon_set',access_token:ownerToken,data:{property_id:home,booking_id:10,code:'PINSET',enabled,roomId:999,infoItems:[{id:1}]}})}));assert.equal(response.status,200);const result=await response.json();assert.deepEqual(result.selected,enabled?['PINSET']:[]);assert.deepEqual(detailSnapshot.icon_codes,enabled?['PINSET']:[]);}
assert.equal(sensitiveChecks,0);assert.equal(providerWrites,2);assert.deepEqual(liveItems,[{id:1,code:'LOCK_PIN',text:'0473'}]);
console.log('Authorized add/delete integration: no secondary-password RPC, unrelated client fields ignored, provider readback and detail-cache update passed');
