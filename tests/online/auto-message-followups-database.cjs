const {PGlite}=require('@electric-sql/pglite'),fs=require('fs'),assert=require('node:assert/strict');
const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
(async()=>{const db=new PGlite();try{
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema omg_private;create schema cron;
 create function cron.schedule(text,text,text) returns bigint language sql as $$select 1::bigint$$;
 create table properties(id uuid primary key,name text,management_number int,timezone text default 'Asia/Seoul',business_id uuid);
 create table owners(id uuid primary key,property_id uuid,active boolean default true);
 create table property_share_requests(requester_property_id uuid,target_property_id uuid,status text,requested_permissions text[]);
 create table notification_bots(property_id uuid,alert_mode text,display_name text);
 create table property_messages(id uuid primary key default gen_random_uuid(),business_id uuid,property_id uuid,sender_type text,message text,priority text,message_type text,source text,external_message_id text);
 create table property_message_recipients(message_id uuid,recipient_type text,owner_id uuid,recipient_key text);
 create table omg_private.online_connections(property_id uuid,vault_id uuid,beds_property_id bigint);
 create table omg_private.online_bookings(property_id uuid,id bigint,booked_at timestamptz,arrival date,departure date,status text,guest_name text,room_name text,data jsonb default '{}');
 create function omg_private.guest_actor(uuid) returns jsonb language sql as $$select jsonb_build_object('kind','owner','property_id','${id(1)}')$$;
 create function omg_private.can_manage_shared_property(uuid,uuid,text) returns boolean language sql as $$select false$$;
 create function public.get_briefing_push_dispatch(p_message_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$declare m public.property_messages%rowtype;begin
 select * into m from public.property_messages where id=p_message_id and source='bot_briefing';
 return jsonb_build_object('ok',found,'original',true);end$$;`);
 await db.exec(`create function public.list_property_messages(uuid) returns text language sql as $$select case when m.sender_type='system' then '근태관리' else '시스템' end from public.property_messages m limit 1$$;create function public.list_notification_bot_messages(uuid,timestamptz,uuid) returns text language sql as $$select case when m.sender_type='system' then '근태관리' else '시스템' end from public.property_messages m limit 1$$;`);
 await db.exec(fs.readFileSync('supabase/setup/guest_auto_messages.sql','utf8'));
 await db.exec(fs.readFileSync('supabase/setup/auto_message_exception_alerts.sql','utf8'));
 await db.exec(fs.readFileSync('supabase/setup/auto_message_required_values.sql','utf8'));
 await db.exec(`drop function public.list_property_messages(uuid);drop function public.list_notification_bot_messages(uuid,timestamptz,uuid);
 create function public.list_property_messages(uuid) returns jsonb language plpgsql as $$declare v_is_owner boolean:=true;begin return (select jsonb_build_object('message_id',m.id,'property_id',m.property_id,'message',m.message) from public.property_messages m limit 1);end$$;
 create function public.list_notification_bot_messages(uuid,timestamptz,uuid) returns jsonb language plpgsql as $$declare v_is_owner boolean:=true;begin return (select jsonb_build_object('message_id',m.id,'property_id',m.property_id,'message',m.message) from public.property_messages m limit 1);end$$;`);
 await db.exec(fs.readFileSync('supabase/setup/auto_message_targeted_retry.sql','utf8'));
 await db.exec(fs.readFileSync('supabase/setup/auto_message_notice_stay.sql','utf8'));


 await db.exec('alter table omg_private.online_bookings add column channel text;alter table owners add column display_name text;create table employees(id uuid,display_name text);');
 await db.exec(fs.readFileSync('supabase/setup/auto_message_late_booking_channel_alerts.sql','utf8'));
 await db.exec(`create function omg_private.online_owner(uuid,text,jsonb) returns jsonb language sql as $$select to_jsonb(x) from(select b.* from omg_private.online_bookings b)x$$;
 create function omg_private.online_booking_data(uuid,text,jsonb,text) returns jsonb language sql as $$select to_jsonb(x) from(select b.status,b.channel,b.data,b.id from omg_private.online_bookings b)x$$;
 create function omg_private.iot_internal(p_action text,p_property uuid,p_data jsonb) returns jsonb language plpgsql as $$declare j record;begin
   if p_data->>'status' in('done','failed','revoked') then perform omg_private.iot_notice(j.id,p_data->>'status');end if;
 return '{}'::jsonb;end$$;`);
 await db.exec(fs.readFileSync('supabase/setup/pin_delivery_tracking.sql','utf8'));
 await db.exec(`alter table employees add column property_id uuid,add column active boolean default true;alter table property_message_recipients add column employee_id uuid;
 create table work_sessions(employee_id uuid,property_id uuid,status text,checkin_report_at timestamptz,checkout_report_at timestamptz,token_expires_at timestamptz);
 create or replace function omg_private.guest_actor(p_token uuid) returns jsonb language sql as $$select case when p_token='${id(10)}' then jsonb_build_object('kind','owner','property_id','${id(1)}','id','${id(10)}','key','owner:${id(10)}') when p_token='${id(20)}' then jsonb_build_object('kind','staff','property_id','${id(1)}','id','${id(20)}','key','employee:${id(20)}') when p_token='${id(30)}' then jsonb_build_object('kind','owner','property_id','${id(2)}','id','${id(30)}') else null end$$;`);
 await db.exec(fs.readFileSync('supabase/setup/auto_message_followups.sql','utf8'));
 await db.exec(`insert into properties(id,name,management_number) values('${id(1)}','Nest',1),('${id(2)}','Other',2);
 insert into owners(id,property_id) values('${id(10)}','${id(1)}'),('${id(30)}','${id(2)}');
 insert into employees(id,property_id,display_name) values('${id(20)}','${id(1)}','Staff');
 insert into work_sessions values('${id(20)}','${id(1)}','working',now(),null,now()+interval '1 day');
 insert into omg_private.online_connections values('${id(1)}','${id(90)}',100);`);
 const call=async(sql,args=[])=>(await db.query(sql,args)).rows[0]?.v;
 const owner=data=>call("select public.auto_message_owner($1,'save',$2) v",[id(10),JSON.stringify({property_id:id(1),...data})]);
 const ctl=(action,data={})=>call('select public.auto_message_internal($1,$2) v',[action,JSON.stringify(data)]);
 const action=(token,d,act,extra={})=>call('select public.auto_message_followup($1,$2) v',[token,JSON.stringify({delivery_id:d.id,retry_count:d.retry_count,action:act,...extra})]);
 const calendar=(act,data={})=>call('select public.pin_calendar_internal($1,$2) v',[act,JSON.stringify(data)]);
 const count=table=>call(`select count(*)::int v from omg_private.${table}`);
 const rule={id:id(50),revision:0,title:'PIN',trigger:'booking',days:0,send_time:'09:00',messages:{common:'PIN {{비밀번호}}'},pin_notice:true,calendar_pin_sent:true,enabled:true};
 await owner(rule);
 await db.exec("update omg_private.auto_message_rules set enabled_from=now()-interval '2 days'");
 const book=async bid=>{await db.query("insert into omg_private.online_bookings(property_id,id,booked_at,arrival,departure,status,guest_name,room_name,data) values($1,$2,now()-interval '1 minute',current_date+1,current_date+2,'confirmed','Guest','101','{\"roomId\":20,\"unitId\":1}')",[id(1),bid]);return ctl('claim');};
 const fail=async bid=>{const j=await book(bid);assert.equal(j.booking_id,bid);await ctl('finish',{...j,status:'failed',error:'Unsupported channel'});return j;};
 const n=await fail(100);
 assert.equal(await count('auto_message_followups'),1);assert.equal((await action(id(20),n,'state')).status,'open');
 assert.equal((await db.query('select count(*)::int n from property_message_recipients')).rows[0].n,2,'owner and on-duty staff');
 await assert.rejects(()=>action(id(30),n,'ignored'),/권한/);await assert.rejects(()=>action(id(999),n,'ignored'),/로그인/);
 await assert.rejects(()=>action(id(10),{...n,retry_count:7},'ignored'),/최신/);
 await action(id(20),n,'planned');assert.equal(await count('auto_message_reminders'),0);
 await db.exec("update omg_private.auto_message_followups set next_notice_at=now()-interval '1 second'");
 await db.exec('select omg_private.auto_message_followup_scan();select omg_private.auto_message_followup_scan()');
 assert.equal(await count('auto_message_reminders'),1,'one hourly reminder despite concurrent scheduler entry points');
 assert.equal((await ctl('pushes')).length,2,'original and reminder dispatch');
 const mid=(await db.query('select message_id from omg_private.auto_message_reminders')).rows[0].message_id;
 const ctx=await call('select omg_private.auto_message_notice_context($1,$2) v',[mid,id(1)]);assert.equal(ctx.followup,'planned');
 const push=await call('select omg_private.auto_message_push_dispatch($1) v',[mid]);assert.equal(push.recipient_topics.length,2);
 await action(id(20),n,'ignored');await db.exec("update omg_private.auto_message_followups set next_notice_at=now()-interval '1 second';select omg_private.auto_message_followup_scan()");
 assert.equal(await count('auto_message_reminders'),1);assert.equal(await count('pin_calendar_outbox'),0,'ignore never marks sent');
 assert.equal((await call('select omg_private.pin_delivery_state($1,100) v',[id(1)])).state,'excluded');
 assert.equal((await call('select omg_private.auto_message_push_dispatch($1) v',[mid])).recipient_topics.length,0,'resolved pending push suppressed');
 const m=await fail(101);await action(id(10),m,'external',{pin:'0123'});
 assert.equal((await call('select omg_private.pin_delivery_state($1,101) v',[id(1)])).state,'sent');assert.equal(await count('pin_calendar_outbox'),1);
 await action(id(10),m,'external',{pin:'0123'});assert.equal(await count('pin_delivery_events'),1,'double click idempotent');
 let q=await calendar('claim');assert.equal(q.booking_id,101);assert.equal((await calendar('verify',q)).ok,true);
 assert.equal((await calendar('verify',{...q,lease:id(999)})).skip,true);
 await calendar('finish',{...q,status:'pending'});assert.equal((await calendar('claim')).empty,true,'calendar errors back off without guest retry');
 await db.exec("update omg_private.pin_calendar_outbox set next_at=now()-interval '1 second'");q=await calendar('claim');
 await db.exec("update omg_private.online_bookings set arrival=current_date+3 where id=101");assert.equal((await calendar('verify',q)).skip,true,'stale room/stay evidence never marked');
 const sent=await book(102);await ctl('prepare',{...sent,language:'common',pin:'0234'});await ctl('finish',{...sent,status:'sent'});
 assert.equal(await count('pin_calendar_outbox'),2,'confirmed auto send queues calendar mark');
 const uncertain=await book(103);await ctl('prepare',{...uncertain,language:'common',pin:'0345'});await ctl('finish',{...uncertain,status:'uncertain'});
 assert.equal(await count('pin_calendar_outbox'),2,'uncertain send does not mark calendar');
 // Recover only confirmed PIN# sends with matching current-PIN evidence in the
 // actual host message, without resending anything or inventing send timestamps.
 await owner({...rule,revision:1,messages:{common:'Room {{비밀번호}}#'},pin_notice:true,calendar_pin_sent:true});
 await db.exec('create table omg_private.online_messages(property_id uuid,booking_id bigint,source text,body text,sent_at timestamptz)');
 for(const [bid,body,source,offset,status,prop] of [
  [104,'Room 0456#','host',0,'sent',id(1)],
  [105,'Room 9999#','host',0,'sent',id(1)],
  [106,'Room 0456#','guest',0,'sent',id(1)],
  [107,'Room 0456#','host',-60,'sent',id(1)],
  [108,'Room 0456#','host',0,'uncertain',id(1)],
  [109,'https://example.test/0456#','host',0,'sent',id(1)],
  [110,'Room 0456#','host',0,'sent',id(2)]]){
  const missing=await book(bid);await ctl('prepare',{...missing,language:'common'});await ctl('finish',{...missing,status});
  await call("select public.pin_delivery_internal('observe',$1,$2) v",[id(1),JSON.stringify({booking_id:bid,pin:'0456'})]);
  await db.query('insert into omg_private.online_messages select $1,$2,$3,$4,updated_at+($5::integer*interval \'1 second\') from omg_private.auto_message_deliveries where id=$6',[prop,bid,source,body,offset,missing.id]);
 }
 const repairedAt=await call('select updated_at v from omg_private.auto_message_deliveries where booking_id=104');
 const repair=async()=>{await db.exec('begin');await db.query("select set_config('oms.repair_property',$1,true),set_config('oms.repair_from',(now()-interval '1 hour')::text,true),set_config('oms.repair_to',(now()+interval '1 minute')::text,true)",[id(1)]);await db.exec(fs.readFileSync('supabase/maintenance/recover_keypad_pin_evidence.sql','utf8'));await db.exec('commit');};
 await repair();await repair();
 assert.equal(await call("select count(*)::int v from omg_private.pin_delivery_events where actor='system:keypad_evidence_repair'"),1,'repair is scoped and idempotent');
 assert.equal(await call("select count(*)::int v from omg_private.pin_calendar_outbox where booking_id>=104"),1,'only proven send queues marker');
 assert.equal(await call('select status v from omg_private.pin_calendar_outbox where booking_id=104'),'pending');
 assert.equal(String(await call('select created_at v from omg_private.pin_delivery_events where booking_id=104')),String(repairedAt),'original send time retained');
 assert.equal(await call('select count(*)::int v from omg_private.auto_message_deliveries where booking_id>=104 and status in(\'waiting\',\'preparing\',\'sending\')'),0,'repair never retries guest delivery');
 await owner({...rule,revision:2,messages:{common:'hello'},pin_notice:true,calendar_pin_sent:true});
 const gated=(await db.query('select pin_notice,calendar_pin_sent from omg_private.auto_message_rules')).rows[0];assert.deepEqual(gated,{pin_notice:false,calendar_pin_sent:false});
 await db.exec('set role anon');await assert.rejects(()=>action(id(10),m,'state'),/permission/);await assert.rejects(()=>calendar('claim'),/permission/);await assert.rejects(()=>db.query('select * from omg_private.auto_message_followups'),/permission/);await db.exec('reset role');
 console.log('Follow-up database: hourly dedup, planned/ignored/external, tenancy, staff, pushes, PIN evidence, calendar outbox and template gating passed');
 }finally{await db.close();}})().catch(e=>{console.error(e);process.exit(1)});
