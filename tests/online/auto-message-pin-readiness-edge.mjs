import assert from 'node:assert/strict';
import {createAutoMessages} from '../../supabase/functions/beds24/auto-messages.mjs';
const job={id:'delivery',lease:'lease',property_id:'home',booking_id:11,rule:{enabled:true,pin_notice:true,messages:{common:'PIN {{비밀번호}}'}}};
async function run({pin='',checked=true,gate={skip:true,waiting:true},template,postError=false}={}){
 const calls=[],posts=[];
 const worker=createAutoMessages({credentials:async()=>({beds_property_id:100,secret:{token:'secret'}}),saveBookings:async()=>{},messages:async()=>{},
 rpc:async(n,a)=>{calls.push(a);return ['prepare','pin_wait'].includes(a.p_action)?gate:{ok:true};},
 api:async(path,h,body)=>{if(body){posts.push(body);if(postError)throw Error('secret');return [{success:true}];}return path.startsWith('/bookings?')?{data:[{id:11,propertyId:100,roomId:200,unitId:1,status:'confirmed',apiSourceId:19,arrival:'2099-01-01',departure:'2099-01-02',infoItems:pin?[{code:'LOCK_PIN',text:pin}]:[]}]}:{data:[{id:100,roomTypes:[{id:200,units:[{id:1,name:'201'}]}]}]};}});
 await worker.process({...job,rule:{...job.rule,pin_notice:checked,messages:{common:template||job.rule.messages.common}}});return {calls,posts};
}
let r=await run();assert.equal(r.posts.length,0);assert.deepEqual(r.calls.map(c=>c.p_action),['pin_wait']);assert.match(r.calls[0].p_data.problem,/비밀번호 항목이 비어 있음/);
r=await run({checked:false});assert.equal(r.posts.length,0);assert.equal(r.calls.at(-1).p_data.status,'failed');
r=await run({pin:'1234'});assert.equal(r.posts.length,0);assert.equal(r.calls[0].p_action,'prepare','existing PIN still passes authoritative IoT gate');
r=await run({pin:'1234',gate:{ok:true}});assert.equal(r.posts.length,1);assert.equal(r.calls.at(-1).p_data.status,'sent');assert.equal(r.calls[0].p_data.pin,'1234');
r=await run({pin:'1234',gate:{ok:true},template:'Hello'});assert.equal(r.posts.length,1);assert.equal(r.calls[0].p_data.readiness_pin,'1234');assert.equal(r.calls[0].p_data.pin,undefined,'language without PIN must not mark PIN delivered');
r=await run({gate:{}});assert.equal(r.posts.length,0);assert.equal(r.calls.at(-1).p_data.status,'failed','unknown readiness response fails closed');
r=await run({pin:'1234',gate:{ok:true},postError:true});assert.equal(r.posts.length,1);assert.equal(r.calls.at(-1).p_data.status,'uncertain');assert(!JSON.stringify(r.calls.at(-1)).includes('secret'));
console.log('PIN readiness Edge: checked-only wait, controlled reason, final gate, valid send, language-aware evidence, fail closed and uncertain send passed');
