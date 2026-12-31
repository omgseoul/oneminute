const assert=require('node:assert/strict'),fs=require('fs'),fixture=require('./auto-message-pin-fixture.cjs');
const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
(async()=>{const db=await fixture();try{
 for(const name of ['auto_message_pin_readiness','auto_message_hourly_retry'])await db.exec(fs.readFileSync('supabase/setup/'+name+'.sql','utf8'));
 // Preserve the deployed 30-minute retry interval while applying targeted patches.
 await db.exec(`do $$declare f text;begin f:=pg_get_functiondef('omg_private.auto_message_queue_retry(uuid,integer,boolean)'::regprocedure);execute replace(f,'1 hour','30 minutes');end$$;`);
 const migration=fs.readFileSync('supabase/setup/auto_message_pin_retry_refresh.sql','utf8');await db.exec(migration);await db.exec(migration);
 const call=async(sql,args=[])=>(await db.query(sql,args)).rows[0]?.v;
 const ctl=(action,data={})=>call('select public.auto_message_internal($1,$2) v',[action,JSON.stringify(data)]);
 const row=j=>call('select to_jsonb(d) v from omg_private.auto_message_deliveries d where id=$1',[j.id]);
 const iot=bid=>call('select to_jsonb(j) v from omg_private.iot_jobs j where property_id=$1 and booking_id=$2',[id(1),bid]);
 const retry=(j,automatic=true)=>call('select omg_private.auto_message_queue_retry($1,$2,$3) v',[j.id,j.retry_count,automatic]);
 await call("select public.auto_message_owner($1,'save',$2) v",[id(10),JSON.stringify({property_id:id(1),id:id(50),revision:0,title:'PIN',trigger:'booking',days:0,send_time:'09:00',messages:{common:'PIN {{비밀번호}}'},pin_notice:true,calendar_pin_sent:true,enabled:true})]);
 await db.exec(`update omg_private.auto_message_rules set enabled_from=now()-interval '2 days';insert into omg_private.iot_connections(property_id,enabled,mappings) values('${id(1)}',true,'[{"kind":"room","room_id":20,"unit_id":1,"lock_id":7}]');`);
 const failed=async(bid,unit=1)=>{
  await db.query(`insert into omg_private.online_bookings(property_id,id,booked_at,arrival,departure,status,guest_name,room_name,data,channel) values($1,$2,now()-interval '1 minute',current_date+1,current_date+2,'confirmed','Synthetic Guest','101',jsonb_build_object('roomId',20,'unitId',$3::integer,'apiSourceId',19),'Booking.com')`,[id(1),bid,unit]);
  await db.query(`insert into omg_private.iot_jobs(property_id,booking_id,fingerprint,due_at,valid_from,valid_until,status,state,error,attempt)
   select b.property_id,b.id,md5(jsonb_build_array(b.arrival,b.departure,b.status,b.data->'roomId',b.data->'unitId',c.revision)::text),now()-interval '1 day',now(),now()+interval '2 days','failed','{"pin":"3210","planned_locks":[7],"grants":[{"lock_id":7}]}','Old provider failure',3
   from omg_private.online_bookings b join omg_private.iot_connections c on c.property_id=b.property_id where b.id=$1`,[bid]);
  const j=await ctl('claim');assert.equal(j.booking_id,bid);await ctl('finish',{...j,status:'failed',error:'Old PIN failure'});return j;
 };
 let a=await failed(100),other=await failed(101);const original=(await iot(100)).state;
 assert.equal((await retry(a)).queued,true);assert.equal((await retry(a)).queued,false,'duplicate click cannot reset IoT twice');
 assert.equal((await iot(100)).status,'waiting');assert.equal((await iot(100)).attempt,0);assert.equal((await iot(100)).revision,2);assert.deepEqual((await iot(100)).state,original);
 assert.equal((await iot(101)).status,'failed','unrelated reservation untouched');
 assert(await call("select next_notice_at between now()+interval '29 minutes' and now()+interval '31 minutes' v from omg_private.auto_message_followups where delivery_id=$1",[a.id]));
 a=await ctl('claim');assert.equal(a.automatic_retry,true);
 assert.equal((await ctl('pin_wait',{...a,problem:'예약 비밀번호 항목이 비어 있음'})).waiting,true,'automatic retry allows bounded wait for IoT requery');
 const started=(await row(a)).pin_wait_started_at;
 await db.query("update omg_private.iot_jobs set status='done',state=state||'{\"pin\":\"8263\"}' where booking_id=100");
 a=await ctl('claim');assert.equal(a.booking_id,100);assert.equal((await row(a)).pin_wait_started_at,started);
 assert.equal((await ctl('prepare',{...a,pin:'3210'})).failed,true,'stale PIN cannot be sent after a new registration');
 a=await row(a);assert.equal((await retry(a)).queued,true);assert.equal((await iot(100)).status,'done','completed registration is never reset');
 a=await ctl('claim');assert.equal((await ctl('prepare',{...a,pin:'8263'})).ok,true);await ctl('finish',{...a,status:'sent'});
 assert.equal((await retry(a)).queued,false,'sent messages cannot be replayed');
 assert.equal(await call("select count(*)::int v from omg_private.pin_delivery_events where booking_id=100 and status='sent'"),1);
 const wrongUnit=await failed(102,2);assert.equal((await retry(wrongUnit)).queued,true);assert.equal((await iot(102)).status,'failed','same room type but another unit is not remapped');
 // Keep unrelated pending delivery out of the next claim.
 await db.query("update omg_private.auto_message_deliveries set status='failed' where id=$1",[wrongUnit.id]);
 let deadline=await failed(103);assert.equal((await retry(deadline)).queued,true);deadline=await ctl('claim');await ctl('pin_wait',{...deadline});
 await db.query("update omg_private.auto_message_deliveries set pin_wait_started_at=now()-interval '11 minutes' where id=$1",[deadline.id]);await db.exec('select omg_private.auto_message_scan()');
 assert.equal((await row(deadline)).status,'failed','retry cannot wait forever');
 let ordinary=await failed(104);await db.query("update omg_private.auto_message_deliveries set template_snapshot=template_snapshot||'{\"pin_notice\":false}' where id=$1",[ordinary.id]);
 assert.equal((await retry(ordinary)).queued,true);assert.equal((await iot(104)).status,'failed','non-PIN retries cannot schedule lock work');
 await db.query("update omg_private.auto_message_deliveries set status='failed' where id=$1",[ordinary.id]);
 const off=await failed(105);await db.exec('update omg_private.iot_connections set enabled=false');assert.equal((await retry(off)).queued,true);assert.equal((await iot(105)).status,'failed');await db.exec('update omg_private.iot_connections set enabled=true');
 await db.query("update omg_private.auto_message_deliveries set status='failed' where id=$1",[off.id]);
 // The regeneration guard never returns a code and requires a live worker lease.
 const lockJob=await iot(101),lease=id(800);
 await db.query("update omg_private.iot_jobs set status='working',lease=$1,leased_until=now()+interval '4 minutes' where id=$2",[lease,lockJob.id]);
 const allowed=(token=lease)=>call('select public.iot_pin_can_regenerate($1,$2) v',[lockJob.id,token]);
 assert.equal(await allowed(),true);assert.equal(await allowed(id(801)),false);assert.equal(await allowed(null),false);
 for(const status of ['sending','sent','uncertain','external']){
  await db.query("insert into omg_private.pin_delivery_events(id,property_id,booking_id,status,via) values($1,$2,101,$3,'manual')",[id(900),id(1),status]);
  assert.equal(await allowed(),false,status+' evidence freezes PIN');await db.query('delete from omg_private.pin_delivery_events where id=$1',[id(900)]);
 }
 await db.query("insert into omg_private.booking_pin_state(property_id,booking_id,configured) values($1,101,true)",[id(1)]);assert.equal(await allowed(),false);
 await db.exec('update omg_private.booking_pin_state set configured=false where booking_id=101');assert.equal(await allowed(),true);
 for(const state of [{...lockJob.state,beds_write_intent:true},{...lockJob.state,applied_from:'2027-01-01'},{...lockJob.state,applied_until:'2027-01-02'},{...lockJob.state,grants:[{lock_id:7,pwd_id:70}]}]){
  await db.query('update omg_private.iot_jobs set state=$1 where id=$2',[JSON.stringify(state),lockJob.id]);assert.equal(await allowed(),false);
 }
 await db.query('update omg_private.iot_jobs set state=$1 where id=$2',[JSON.stringify(lockJob.state),lockJob.id]);
 await db.query("update omg_private.auto_message_deliveries set status='sent' where id=$1",[other.id]);assert.equal(await allowed(),false,'historical PIN sends without ledger still freeze PIN');
 await db.query("update omg_private.auto_message_deliveries set status='failed' where id=$1",[other.id]);assert.equal(await allowed(),true);
 await db.query("update omg_private.iot_jobs set leased_until=now()-interval '1 second' where id=$1",[lockJob.id]);assert.equal(await allowed(),false);
 assert.equal(await call("select has_function_privilege('anon','public.iot_pin_can_regenerate(uuid,uuid)','execute') v"),false);
 assert.equal(await call("select has_function_privilege('authenticated','public.iot_pin_can_regenerate(uuid,uuid)','execute') v"),false);
 assert.equal(await call("select has_function_privilege('service_role','public.iot_pin_can_regenerate(uuid,uuid)','execute') v"),true);
 assert.equal(await call("select has_function_privilege('anon','omg_private.auto_message_retry_iot(uuid)','execute') v"),false);
 console.log('PIN retry refresh: idempotent migration, scoped IoT requeue, 30-minute cadence, bounded wait, fresh matching PIN send, duplicate protection, mapped unit/OFF/non-PIN exclusions, delivery evidence and service-only lease guard passed');
}finally{await db.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
