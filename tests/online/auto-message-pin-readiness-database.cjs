const assert=require('node:assert/strict'),fs=require('fs');
const fixture=require('./auto-message-pin-fixture.cjs');
const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
(async()=>{const db=await fixture();try{
 const migration=fs.readFileSync('supabase/setup/auto_message_pin_readiness.sql','utf8');
 await db.exec(migration);await db.exec(migration);
 const call=async(sql,args=[])=>(await db.query(sql,args)).rows[0]?.v;
 const ctl=(action,data={})=>call('select public.auto_message_internal($1,$2) v',[action,JSON.stringify(data)]);
 const row=j=>call('select to_jsonb(d) v from omg_private.auto_message_deliveries d where id=$1',[j.id]);
 const notices=j=>call('select count(*)::int v from omg_private.auto_message_notices where delivery_id=$1',[j.id]);
 const scan=()=>db.exec('select omg_private.auto_message_scan()');
 await call("select public.auto_message_owner($1,'save',$2) v",[id(10),JSON.stringify({property_id:id(1),id:id(50),revision:0,title:'PIN',trigger:'booking',days:0,send_time:'09:00',messages:{common:'PIN {{비밀번호}}'},pin_notice:true,calendar_pin_sent:true,enabled:true})]);
 await db.exec("update omg_private.auto_message_rules set enabled_from=now()-interval '2 days'");
 const book=async bid=>{await db.query("insert into omg_private.online_bookings(property_id,id,booked_at,arrival,departure,status,guest_name,room_name,data,channel) values($1,$2,now()-interval '1 minute',current_date+1,current_date+2,'confirmed','Guest','101','{\"roomId\":20,\"unitId\":1,\"apiSourceId\":19}','Booking.com')",[id(1),bid]);const j=await ctl('claim');assert.equal(j.booking_id,bid);return j;};
 const claim=async j=>{await db.query("update omg_private.auto_message_deliveries set next_at=now()-interval '1 second' where id=$1",[j.id]);const n=await ctl('claim');assert.equal(n.id,j.id);return n;};
 const wait=j=>ctl('pin_wait',{...j,problem:'예약 비밀번호 항목이 비어 있음'});
 let a=await book(100);assert.equal((await wait(a)).waiting,true);
 let d=await row(a);assert.equal(d.status,'waiting');assert.equal(d.error,null);assert(d.pin_wait_started_at);assert.equal(await notices(a),0);
 assert.equal((await ctl('prepare',{...a,pin:'1234'})).skip,true,'old lease cannot send');
 assert.equal((await ctl('prepare',{id:a.id,pin:'1234'})).skip,true,'null lease cannot send');
 a=await claim(a);const start=(await row(a)).pin_wait_started_at;await wait(a);assert.equal((await row(a)).pin_wait_started_at,start,'polling keeps original deadline');
 await db.query("update omg_private.auto_message_deliveries set created_at=now()-interval '8 minutes',due_at=now()-interval '8 minutes' where id=$1",[a.id]);
 // Keep due calculation stable while testing the 5-minute generic watchdog.
 await db.query("update omg_private.online_bookings set booked_at=(select due_at from omg_private.auto_message_deliveries where id=$1) where id=100",[a.id]);
 await scan();assert.equal(await notices(a),0,'no blocked notice while PIN is pending');
 a=await claim(a);assert.equal((await ctl('prepare',{...a,pin:'1234',language:'common',pin_in_body:true})).ok,true);await ctl('finish',{...a,status:'sent'});
 assert.equal((await row(a)).status,'sent');assert.equal(await call('select count(*)::int v from omg_private.pin_delivery_events where booking_id=100'),1);
 assert.equal((await ctl('prepare',{...a,pin:'1234'})).skip,true,'never duplicate sending');
 let b=await book(101);await wait(b);await db.query("update omg_private.auto_message_deliveries set pin_wait_started_at=now()-interval '10 minutes' where id=$1",[b.id]);await scan();await scan();
 assert.equal((await row(b)).status,'failed');assert.match((await row(b)).error,/10분 대기 초과.*예약 비밀번호 항목이 비어 있음/);assert.equal(await notices(b),1,'one terminal notice');
 await call("select public.auto_message_owner($1,'retry',$2) v",[id(10),JSON.stringify({property_id:id(1),targets:[{id:b.id,retry_count:0}]})]);
 assert.equal((await row(b)).pin_wait_started_at,null);b=await ctl('claim');await wait(b);assert((await row(b)).pin_wait_started_at>start,'manual retry starts new deadline');
 // One mapped OMS doorlock. A pre-existing PIN must still wait for current setup.
 await db.query("insert into omg_private.iot_connections(property_id,enabled,mappings) values($1,true,'[{\"kind\":\"room\",\"room_id\":20,\"unit_id\":1,\"lock_id\":99}]')",[id(1)]);
 const iot=async(bid,status,pin='1234',stale=false)=>db.query(`insert into omg_private.iot_jobs(property_id,booking_id,fingerprint,due_at,valid_from,valid_until,status,state)
 select b.property_id,b.id,case when $4 then 'stale' else md5(jsonb_build_array(b.arrival,b.departure,b.status,b.data->'roomId',b.data->'unitId',c.revision)::text) end,now(),now(),now()+interval '1 day',$2,jsonb_build_object('pin',$3::text)
 from omg_private.online_bookings b join omg_private.iot_connections c on c.property_id=b.property_id where b.id=$1
 on conflict(property_id,booking_id) do update set fingerprint=excluded.fingerprint,status=excluded.status,state=excluded.state`,[bid,status,pin,stale]);
 let c=await book(102);await iot(102,'working');assert.equal((await ctl('prepare',{...c,pin:'1234'})).waiting,true);
 assert.match((await row(c)).pin_wait_reason,/도어락 비밀번호 설정 완료/);assert.equal(await notices(c),0);
 const cstart=(await row(c)).pin_wait_started_at;await iot(102,'done');assert.equal((await row(c)).pin_wait_started_at,cstart);
 c=await ctl('claim');assert.equal(c.booking_id,102);assert.equal((await ctl('prepare',{...c,pin:'9999'})).waiting,true);assert.match((await row(c)).pin_wait_reason,/일치하지 않음/);
 c=await claim(c);assert.equal((await ctl('prepare',{...c,pin:'1234',pin_in_body:true})).ok,true);await ctl('finish',{...c,status:'sent'});
 let e=await book(103);await iot(103,'failed','secret');assert.equal((await wait(e)).failed,true);assert.match((await row(e)).error,/비밀번호 설정 실패/);assert(!JSON.stringify(await row(e)).includes('secret'));
 let f=await book(104);await iot(104,'failed','secret',true);assert.equal((await wait(f)).waiting,true,'stale failure does not fail a current booking');
 // A stalled worker resumes, but the 10-minute deadline remains unchanged.
 f=await claim(f);await db.query("update omg_private.auto_message_deliveries set leased_until=now()-interval '1 second' where id=$1",[f.id]);await scan();assert.equal((await row(f)).status,'waiting');assert.equal(await notices(f),0);
 f=await ctl('claim');await wait(f);
 await db.query("update omg_private.online_bookings set status='cancelled' where id=104");await scan();assert.equal((await row(f)).status,'skipped');assert.doesNotMatch((await row(f)).error,/10분/);
 let g=await book(105);await wait(g);await db.query("update omg_private.online_bookings set data=data||'{\"apiSourceId\":0}' where id=105");await scan();assert.equal((await row(g)).status,'skipped');assert.equal(await notices(g),0);
 let h=await book(106);await wait(h);await db.query("update omg_private.online_bookings set arrival=arrival+1 where id=106");await scan();assert.equal((await row(h)).pin_wait_started_at,null,'changed stay resets dependency deadline');h=await ctl('claim');assert.equal(h.booking_id,106);await wait(h);
 let i=await book(107);await iot(107,'done');assert.equal((await ctl('prepare',{...i,readiness_pin:'1234'})).ok,true);await ctl('finish',{...i,status:'sent'});
 assert.equal(await call('select count(*)::int v from omg_private.pin_delivery_events where booking_id=107'),0,'readiness alone cannot prove PIN transmission');
 let k=await book(108);await wait(k);k=await claim(k);await iot(108,'done');await db.query("update omg_private.auto_message_deliveries set pin_wait_started_at=now()-interval '10 minutes' where id=$1",[k.id]);
 assert.equal((await ctl('prepare',{...k,pin:'1234'})).failed,true,'ready PIN arriving after deadline cannot send');assert.equal(await notices(k),1);
 await db.exec("update omg_private.auto_message_rules set pin_notice=false,revision=revision+1");await scan();assert.equal((await row(h)).pin_wait_started_at,null,'unchecked rules leave the PIN wait');
 // Final gate requeues a revised rule instead of sending an old template.
 h=await claim(h);assert.equal((await ctl('prepare',{...h})).skip,true);h=await claim(h);assert.equal((await ctl('prepare',{...h})).ok,true);await ctl('finish',{...h,status:'uncertain'});await scan();assert.equal((await row(h)).status,'uncertain');
 const logs=await call("select public.auto_message_owner($1,'list',$2) v",[id(10),JSON.stringify({property_id:id(1)})]);assert(logs.logs.every(l=>Object.hasOwn(l,'pin_wait_deadline')));assert(!JSON.stringify(logs).includes('1234'));
 assert.equal(await call("select has_function_privilege('anon','omg_private.auto_message_pin_gate(uuid,uuid,text,text)','execute') v"),false);
 console.log('PIN readiness DB: idempotent migration, wait/deadline, no false alerts, ready-only send, current IoT completion, stale PIN/job, leases, retry, cancellation, Direct, revisions, redaction and ACL passed');
}finally{await db.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
