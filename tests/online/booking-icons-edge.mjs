import assert from 'node:assert/strict';
import {parseIconPresets,createBookingIcons} from '../../supabase/functions/beds24/booking-icons.mjs';
const presets=parseIconPresets('PINSET I-key |비번 안내\nCHECKIN I-sign-in-alt\nCHECKOUT I-sign-out-alt');
assert.equal(presets[0].label,'비번 안내');
for(const v of ['LOCK_PIN I-key','DOOR_PIN I-key','BAD <script>','CHECKIN I-key\nCHECKIN I-bell','CHECKIN I-../../x'])assert.throws(()=>parseIconPresets(v));
let records=[{id:1,code:'LOCK_PIN',text:'0123'},{id:2,code:'OTHER',text:'keep'}],writes=[],wrong=false;
const rpc=async(name,args)=>{assert.equal(name,'booking_annotations');assert.equal(args.p_property,'home');return {room_history:[],icon_presets:args.p_presets||presets};};
const api=async(path,headers,body,opts)=>{
 if(path.startsWith('/bookings?'))return {data:[{id:10,propertyId:wrong?999:100,infoItems:records}]};
 assert.equal(path,'/bookings');assert.equal(opts.confirmation.accessToken,'owner');assert.equal(opts.confirmation.password,'secret');writes.push(body);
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
assert.equal(defaults.using_default_presets,true);assert.deepEqual(defaults.icon_presets,[{code:'PINSET',icon:'key',label:'비밀번호 설정'}]);
assert.equal((await svc.metadata('home',10)).using_default_presets,false,'custom catalogs are retained');
const keyResult=await defaultSvc.run('booking_icon_set','home',10,{code:'PINSET',enabled:true,sensitive_password:'secret'},'owner');assert.deepEqual(keyResult.selected,['PINSET']);assert.equal(records.find(x=>x.code==='LOCK_PIN').text,'0123');
console.log('Empty catalog: known PINSET fallback selectable and verified without modifying the password; configured catalogs preserved');
