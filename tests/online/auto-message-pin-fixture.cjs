const {PGlite}=require('@electric-sql/pglite'),fs=require('fs'),assert=require('node:assert/strict');
const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
module.exports=async()=>{const db=new PGlite();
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

 await db.exec('alter table property_message_recipients add column read_at timestamptz');
 const sameDay=fs.readFileSync('supabase/setup/beds24_booking_data.sql','utf8');
 await db.exec(sameDay.slice(0,sameDay.indexOf('create or replace function omg_private.online_booking_data')));
 await db.exec(sameDay.slice(sameDay.indexOf('create or replace function omg_private.online_same_day_notice'),sameDay.indexOf('create or replace function omg_private.online_booking_pending')));
 await db.exec(fs.readFileSync('supabase/setup/auto_message_direct_exclusion.sql','utf8'));
 // The actual IoT table definitions, without unrelated provider/vault setup.
 const iot=fs.readFileSync('supabase/setup/iot_doorlocks.sql','utf8');
 await db.exec(iot.slice(iot.indexOf('create table omg_private.iot_connections'),iot.indexOf('create table omg_private.iot_api_usage')));
 await db.exec(iot.slice(iot.indexOf('create table omg_private.iot_jobs'),iot.indexOf('create table omg_private.iot_notices')));
 return db;
};
