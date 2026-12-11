import assert from 'node:assert/strict';
import {createBedsHandler} from '../../supabase/functions/beds24/handler.mjs';
const prop='00000000-0000-0000-0000-000000000001',token='00000000-0000-0000-0000-000000000002';
let allowed=true,missing=false,calls=[],jobs=[];
const handler=createBedsHandler({env:k=>({SUPABASE_URL:'https://fixture',SUPABASE_SERVICE_ROLE_KEY:'service'})[k],waitUntil:p=>jobs.push(p),fetcher:async(url,o={})=>{
 const d=o.body?JSON.parse(o.body):{};calls.push({url,d});
 if(url.endsWith('/auto_message_booking_template')){if(!allowed)return Response.json({message:'권한 없음'},{status:403});return Response.json(d.p_data.action==='queue'?{ok:true,queued:true,status:'waiting'}:{ok:true,property_id:prop,templates:[{rule_id:'rule',title:'Original welcome',messages:{common:'Original instructions {{비밀번호}}#',ja:'日本語 {{비밀번호}}#'}}]});}
 if(url.endsWith('/auto_message_followup'))return Response.json(d.p_data.action==='state'?{ok:true,property_id:prop,booking_id:10,pin_notice:true,status:'open'}:{ok:true,queued:true,status:'waiting'});
 if(url.endsWith('/auto_message_internal'))return Response.json(d.p_action==='claim'?{empty:true}:[]);
 if(url.endsWith('/online_internal'))return Response.json({beds_property_id:100,secret:{token:'x',refreshToken:'x',expiresAt:Date.now()+999999}});
 if(url.endsWith('/online_sync_control'))return Response.json({skip:false,lease:'00000000-0000-0000-0000-000000000099'});
 if(url.includes('/bookings?'))return Response.json({data:[{id:10,propertyId:100,roomId:20,unitId:1,status:'confirmed',country2:'JP',arrival:'2099-01-01',departure:'2099-01-03',infoItems:missing?[]:[{code:'LOCK_PIN',text:'0123'}]}]});
 if(url.includes('/properties?'))return Response.json({data:[{id:100,roomTypes:[{id:20,units:[{id:1,name:'401'}]}]}]});
 throw Error('Unexpected '+url);
}});
const request=async(action,data)=>{const r=await handler(new Request('https://fixture/beds24',{method:'POST',body:JSON.stringify({access_token:token,action,data:{property_id:prop,booking_id:10,...data}})}));return {status:r.status,...await r.json()};};
allowed=false;assert.equal((await request('auto_message_booking_template',{action:'list'})).status,400);assert(!calls.some(x=>x.url.includes('beds24.com')),'permission check precedes provider access');allowed=true;calls=[];
let result=await request('auto_message_booking_template',{action:'list'});assert.equal(result.templates[0].preview,'日本語 0123#');assert.equal(result.templates[0].language,'ja');assert.equal(result.templates[0].messages,undefined);
missing=true;result=await request('auto_message_booking_template',{action:'list'});assert.equal(result.templates[0].preview,'日本語 {{비밀번호}}#');assert.match(result.templates[0].warning,/준비되면/);
assert.equal((await request('auto_message_booking_template',{action:'queue',rule_id:'rule'})).queued,true);await Promise.all(jobs);jobs=[];
assert.equal((await request('auto_message_followup',{delivery_id:'delivery',retry_count:0,action:'retry'})).queued,true);await Promise.all(jobs);
assert(!calls.some(x=>x.url.includes('/bookings/messages')),'buttons queue the actual automatic template, never a custom PIN-only body');
console.log('Template Edge: authorization first, original localized preview, current leading-zero PIN, missing-data placeholder, shared retry queue and no custom body passed');
