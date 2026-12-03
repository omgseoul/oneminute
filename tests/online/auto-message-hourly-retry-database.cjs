const assert=require('node:assert/strict'),fs=require('fs'),fixture=require('./auto-message-pin-fixture.cjs');
const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
(async()=>{const db=await fixture();try{
 await db.exec(fs.readFileSync('supabase/setup/auto_message_pin_readiness.sql','utf8'));
 const migration=fs.readFileSync('supabase/setup/auto_message_hourly_retry.sql','utf8');await db.exec(migration);await db.exec(migration);
 const call=async(sql,args=[])=>(await db.query(sql,args)).rows[0]?.v;
 const ctl=(action,data={})=>call('select public.auto_message_internal($1,$2) v',[action,JSON.stringify(data)]);
 const row=j=>call('select to_jsonb(d) v from omg_private.auto_message_deliveries d where id=$1',[j.id]);
 const follow=j=>call('select to_jsonb(f) v from omg_private.auto_message_followups f where delivery_id=$1',[j.id]);
 const scan=()=>db.exec('select omg_private.auto_message_followup_scan()');
 const due=j=>db.query("update omg_private.auto_message_followups set next_notice_at=now()-interval '1 second' where delivery_id=$1",[j.id]);
 const count=j=>call('select count(*)::int v from omg_private.auto_message_notices where delivery_id=$1',[j.id]);
 const act=(j,action,token=id(10))=>call('select public.auto_message_followup($1,$2) v',[token,JSON.stringify({delivery_id:j.id,retry_count:j.retry_count,action})]);
 await call("select public.auto_message_owner($1,'save',$2) v",[id(10),JSON.stringify({property_id:id(1),id:id(50),revision:0,title:'Original check-in',trigger:'booking',days:0,send_time:'09:00',messages:{common:'Welcome {{이름}}. Original instructions: {{비밀번호}}#'},pin_notice:true,calendar_pin_sent:true,enabled:true})]);
 await db.exec("update omg_private.auto_message_rules set enabled_from=now()-interval '2 days'");
 const book=async bid=>{await db.query("insert into omg_private.online_bookings(property_id,id,booked_at,arrival,departure,status,guest_name,room_name,data,channel) values($1,$2,now()-interval '1 minute',current_date+1,current_date+2,'confirmed','Guest','101','{\"roomId\":20,\"unitId\":1,\"apiSourceId\":19}','Booking.com')",[id(1),bid]);const j=await ctl('claim');assert.equal(j.booking_id,bid);return j;};
 const fail=async bid=>{const j=await book(bid);await ctl('finish',{...j,status:'failed',error:'OLD PIN FAILURE'});return j;};
 let a=await fail(100);const firstNotice=await call('select message_id v from omg_private.auto_message_notices where delivery_id=$1 limit 1',[a.id]);
 await db.query("update omg_private.auto_message_deliveries set created_at=now()-interval '2 hours',due_at=now()-interval '2 hours' where id=$1",[a.id]);
 await due(a);await scan();await scan();assert.equal((await row(a)).status,'waiting');assert.equal((await row(a)).retry_count,1);assert.equal(await count(a),1,'queueing is not another failure notice');
 assert.equal((await call('select omg_private.auto_message_push_dispatch($1) v',[firstNotice])).recipient_topics.length,0,'old queued failure push suppressed');
 a=await ctl('claim');assert.equal(a.automatic_retry,true);assert.equal(await count(a),1,'old creation time cannot emit a false blocked notice before retry');assert.equal((await ctl('pin_wait',{...a,problem:'예약 비밀번호 항목이 비어 있음'})).failed,true,'hourly checks report current missing value without a second 10-minute window');
 assert.match((await row(a)).error,/재전송 점검 결과.*비밀번호 항목이 비어 있음/);assert.equal(await count(a),2);await scan();assert.equal((await row(a)).retry_count,1,'not before next hour');
 await db.exec("update omg_private.auto_message_rules set messages='{\"common\":\"CHANGED {{비밀번호}}\"}',revision=revision+1,title='Changed'");
 await due(a);await scan();a=await ctl('claim');assert.match(a.rule.messages.common,/Original instructions/,'original template survives rule edits');
 const {createAutoMessages}=await import('../../supabase/functions/beds24/auto-messages.mjs');const posts=[];
 const worker=createAutoMessages({rpc:async(n,args)=>ctl(args.p_action,args.p_data),credentials:async()=>({beds_property_id:100,secret:{token:'secret'}}),saveBookings:async()=>{},messages:async()=>{},api:async(path,headers,body)=>{if(body){posts.push(body);return [{success:true}];}return path.startsWith('/bookings?')?{data:[{id:100,propertyId:100,roomId:20,unitId:1,status:'confirmed',apiSourceId:19,firstName:'Guest',arrival:'2099-01-01',departure:'2099-01-02',infoItems:[{code:'LOCK_PIN',text:'0123'}]}]}:{data:[{id:100,roomTypes:[{id:20,units:[{id:1,name:'101'}]}]}]};}});
 await worker.process(a);assert.equal(posts.length,1);assert.equal(posts[0][0].message,'Welcome Guest. Original instructions: 0123#');assert.equal((await row(a)).status,'sent');assert.equal((await follow(a)).status,'sent');await due(a);await scan();assert.equal(posts.length,1);
 let b=await fail(101);const result=await act(b,'retry',id(20));assert.equal(result.queued,true,'on-duty staff can retry an authorized notice');assert.equal((await act(b,'retry',id(20))).queued,false,'double tap is idempotent');
 await assert.rejects(()=>act(b,'retry',id(30)),/권한/);b=await ctl('claim');assert.equal(b.automatic_retry,false);await ctl('finish',{...b,status:'sent'}); // cannot mark sent before prepare
 assert.equal((await row(b)).status,'preparing');await ctl('prepare',{...b,pin:'0123'});await ctl('finish',{...b,status:'sent'});
 for(const [bid,action] of [[102,'ignored'],[103,'external'],[104,'planned']]){let j=await fail(bid);if(action==='external')await call('select public.auto_message_followup($1,$2) v',[id(10),JSON.stringify({delivery_id:j.id,retry_count:0,action,pin:'0123'})]);else await act(j,action);await due(j);await scan();assert.equal((await row(j)).retry_count,0,action+' is not an automatic retry');}
 for(const [bid,change] of [[105,"status='cancelled'"],[106,"departure=current_date-1"],[107,"data=data||'{\"apiSourceId\":0}'"]]){let j=await fail(bid);await db.exec('update omg_private.online_bookings set '+change+' where id='+bid);await due(j);await scan();assert.equal((await follow(j)).status,'ignored');assert.equal((await row(j)).retry_count,0);}
 let u=await book(108);await ctl('prepare',{...u,pin:'0123'});await ctl('finish',{...u,status:'uncertain'});await due(u);await scan();assert.equal((await row(u)).status,'uncertain');assert.equal((await row(u)).retry_count,0);
 assert.match(await call('select m.message v from property_messages m join omg_private.auto_message_reminders n on n.message_id=m.id where n.delivery_id=$1 order by n.created_at desc limit 1',[u.id]),/전송 결과가 불명확/);
 let legacy=await fail(109);await db.query("update omg_private.auto_message_deliveries set template_snapshot=null,revision=revision-1 where id=$1",[legacy.id]);await due(legacy);await scan();assert.equal((await row(legacy)).retry_count,0,'unknown historic template is never invented');
 let stopped=await fail(110);await db.exec('update omg_private.auto_message_rules set enabled=false');await due(stopped);await scan();assert.equal((await follow(stopped)).status,'ignored');await db.exec('update omg_private.auto_message_rules set enabled=true');
 // Template booking endpoint reuses established online authorization and never accepts a body.
 await db.exec(`create or replace function omg_private.online_owner(p_token uuid,p_action text,p_data jsonb) returns jsonb language plpgsql as $$begin if p_token<>'${id(10)}' or p_data->>'property_id'<>'${id(1)}' or p_data->>'request_action'<>'send' then raise exception '권한';end if;return jsonb_build_object('property_id','${id(1)}');end$$`);
 const template=data=>call('select public.auto_message_booking_template($1,$2) v',[id(10),JSON.stringify({property_id:id(1),booking_id:100,...data})]);
 assert.equal((await template({action:'list'})).templates[0].messages.common,'Welcome {{이름}}. Original instructions: {{비밀번호}}#');
 assert.equal((await template({action:'queue',rule_id:id(50),delivery_id:a.id,retry_count:a.retry_count})).queued,false,'already sent template cannot be replayed');
 await db.query("insert into omg_private.online_bookings(property_id,id,booked_at,arrival,departure,status,guest_name,room_name,data,channel) values($1,111,now(),current_date+1,current_date+2,'confirmed','Guest','101','{\"roomId\":20,\"unitId\":1,\"apiSourceId\":19}','Booking.com')",[id(1)]);
 const choices=await template({action:'list',booking_id:111});const choice=choices.templates[0];assert.equal(choice.failed,false);
 assert.equal((await template({action:'queue',booking_id:111,rule_id:choice.rule_id,revision:choice.revision})).queued,true);
 assert.equal((await template({action:'queue',booking_id:111,rule_id:choice.rule_id,revision:choice.revision})).queued,false,'double click does not create a second send');
 const fresh=await ctl('claim');assert.equal(fresh.booking_id,111);assert.match(fresh.rule.messages.common,/CHANGED/,'new sends use the registered template');
 await assert.rejects(()=>template({action:'invalid',booking_id:111}),/지원하지 않는/);
 await ctl('finish',{...fresh,status:'failed',error:'Temporary failure'});await due(fresh);await scan();const moved=await ctl('claim');
 await db.exec("update omg_private.auto_message_rules set trigger='checkin_before',days=1;update omg_private.online_bookings set arrival=current_date+7,departure=current_date+8 where id=111");
 assert.equal((await ctl('prepare',{...moved,pin:'0123'})).skip,true);assert.equal((await row(moved)).status,'waiting');assert.equal((await row(moved)).automatic_retry,false,'postponed stay returns to scheduled delivery');
 assert.equal(await call("select has_function_privilege('anon','omg_private.auto_message_queue_retry(uuid,int,boolean)','execute') v"),false);
 console.log('Hourly retry: fresh state and reason, exact template snapshot, eventual send, hourly limit, duplicates, staff auth, resolved/planned/cancelled/direct/expired exclusions, uncertain protection and template endpoint passed');
}finally{await db.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
