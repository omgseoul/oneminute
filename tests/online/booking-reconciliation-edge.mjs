import assert from 'node:assert/strict';
import {createBookingReconciliation} from '../../supabase/functions/beds24/booking-reconciliation.mjs';
import {createBedsHandler} from '../../supabase/functions/beds24/handler.mjs';
const property='00000000-0000-0000-0000-000000000001',token='00000000-0000-0000-0000-000000000002';
const c={beds_property_id:100,secret:{token:'fixture'}},record={id:10,updated_at:'2026-11-29T00:00:00Z'};
async function run(mode){
 const writes=[],saved=[],paths=[];
 const service=createBookingReconciliation({rpc:async(name,args)=>{assert.equal(name,'online_booking_reconcile');assert.equal(args.p_property,property);if(args.p_action==='candidates')return mode==='unknown'?[]:[record];writes.push(args.p_data);return mode==='race'?{changed:true}:{detail:{id:10,status:'cancelled',deleted:true}};},saveBookings:async(p,conn,rows)=>saved.push(...rows),api:async path=>{
  paths.push(path);const u=new URL('https://fixture'+path);
  if(mode==='timeout')throw Error('timeout');
  if(mode==='forbidden'&&u.pathname==='/properties')throw Error('403');
  if(u.pathname==='/properties')return {success:true,data:[{id:mode==='foreign-property'?200:100}]};
  assert(!u.searchParams.has('propertyId'),'unscoped ID lookup detects moved reservations');
  if(mode==='malformed')return {success:true};
  if(mode==='unsuccessful')return {success:false,data:[]};
  if(mode==='unconfirmed')return {data:[]};
  if(mode==='extra-id')return {success:true,data:[{id:11,propertyId:100}]};
  if(mode==='partial'&&u.searchParams.get('page')==='2')throw Error('page 2 failed');
  if(mode==='partial')return {success:true,data:[],pages:{nextPageExists:true}};
  if(mode==='active'||mode==='moved'||mode==='cancelled'&&u.searchParams.has('status'))return {success:true,data:[{id:10,propertyId:mode==='moved'?200:100,status:mode==='cancelled'?'cancelled':'confirmed'}]};
  return {success:true,data:[]};
 }});
 let result,error;try{result=await service.detail(property,c,10);}catch(e){error=e;}
 return {result,error,writes,saved,paths};
}
let v=await run('deleted');assert.equal(v.result.deleted,true);assert.equal(v.writes.length,1);assert.equal(v.writes[0].expected_updated_at,record.updated_at);assert.equal(v.paths.length,3);
for(const mode of ['timeout','forbidden','foreign-property','malformed','unsuccessful','unconfirmed','extra-id','partial']){v=await run(mode);assert(v.error,mode);assert.equal(v.writes.length,0,mode+' must preserve cached status');}
for(const mode of ['active','cancelled']){v=await run(mode);assert.equal(v.result.status,mode==='active'?'confirmed':'cancelled');assert.equal(v.writes.length,0);assert.equal(v.saved.length,1);}
for(const mode of ['moved','unknown']){v=await run(mode);assert.equal(v.result,null);assert.equal(v.writes.length,0);assert.equal(v.saved.length,0);}
v=await run('race');assert(v.error);assert.equal(v.result,undefined);

// Exercise the authenticated detail route, including its original two scoped reads.
const events=[];let authorized=true,sourceStatus=null;
const handler=createBedsHandler({env:n=>({SUPABASE_URL:'https://fixture',SUPABASE_SERVICE_ROLE_KEY:'service'})[n],fetcher:async(url,o={})=>{
 const b=o.body?JSON.parse(o.body):{};events.push({url,b});
 if(url.endsWith('/online_owner'))return authorized?Response.json({property_id:property}):Response.json({code:'P0001',message:'권한 없음'},{status:403});
 if(url.endsWith('/online_sync_control'))return Response.json({lease:'00000000-0000-0000-0000-000000000099'});
 if(url.endsWith('/online_internal'))return Response.json(b.p_action==='credentials'?{...c,secret:{...c.secret,refreshToken:'fixture',expiresAt:Date.now()+3600000}}:{ok:true});
 if(url.endsWith('/online_booking_reconcile'))return Response.json(b.p_action==='candidates'?[record]:{detail:{id:10,status:'cancelled',deleted:true,pin_delivery:{active:false}}});
 if(url.endsWith('/pin_delivery_internal'))return Response.json({pin_delivery:{active:false}});
 if(url.includes('/properties?'))return Response.json({success:true,data:[{id:100}]});
 if(url.includes('/bookings?'))return Response.json({success:true,data:sourceStatus?[{id:10,propertyId:100,status:sourceStatus}]:[]});
 throw Error('Unexpected '+url);
}});
const request=()=>handler(new Request('https://fixture/beds24',{method:'POST',body:JSON.stringify({access_token:token,action:'booking_detail',data:{property_id:property,booking_id:10}})}));
let response=await request();assert.equal(response.status,200);assert.equal((await response.json()).detail.deleted,true);
sourceStatus='cancelled';response=await request();assert.equal((await response.json()).detail.status,'cancelled','explicit provider cancellation reaches the UI');
authorized=false;events.length=0;response=await request();assert.equal(response.status,400);assert(!events.some(x=>x.url.includes('beds24.com')));
console.log('Booking reconciliation: confirmed absence, cancellation, moved property, auth, malformed/failed/partial reads and concurrent updates passed');
