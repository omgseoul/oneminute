begin;
-- One action implementation for bot notices and the authorized reservation panel.
-- Acknowledgement records what the operator did; it never invents a PIN or a successful lock write.
create or replace function omg_private.auto_message_resolve(did uuid,expected integer,act text,actor_key text)
returns jsonb language plpgsql set search_path='' as $$
declare d omg_private.auto_message_deliveries%rowtype;f omg_private.auto_message_followups%rowtype;
begin
 select * into d from omg_private.auto_message_deliveries where id=did for update;
 select * into f from omg_private.auto_message_followups where delivery_id=did for update;
 if d.id is null or f.delivery_id is null then raise exception '처리할 발송실패 기록을 찾지 못했습니다.';end if;
 if act not in('retry','planned','external','ignored') or act is null then raise exception '처리 방법을 선택해주세요.';end if;
 if f.status in('sent','external','ignored') then return jsonb_build_object('ok',true,'status',f.status,'already',true);end if;
 if d.retry_count is distinct from expected then raise exception '새 발송 시도가 있습니다. 최신 상태를 확인해주세요.';end if;
 if act='retry' then return omg_private.auto_message_queue_retry(d.id,expected,false);end if;
 if d.status='sending' then raise exception '이미 발송 요청 중입니다. 결과를 확인한 뒤 처리해주세요.';end if;
 if d.status='sent' then return jsonb_build_object('ok',true,'status','sent','already',true);end if;
 if act='external' and f.pin_notice and f.booking_signature is distinct from omg_private.pin_booking_signature(f.property_id,f.booking_id) then
  raise exception '예약 객실 또는 일정이 변경되었습니다. 전달한 안내를 확인해주세요.';
 end if;
 -- Mark the disposition before cancelling a leased retry. The notice trigger sees it
 -- and cannot reopen this follow-up or produce another failure notification.
 update omg_private.auto_message_followups set status=act,retry_count=d.retry_count,actor=actor_key,
  resolved_at=case when act='planned' then null else now() end,next_notice_at=now()+interval '30 minutes',updated_at=now() where delivery_id=d.id;
 if d.status in('waiting','preparing') then
  update omg_private.auto_message_deliveries set status='failed',lease=null,leased_until=null,updated_at=now() where id=d.id;
 end if;
 return jsonb_build_object('ok',true,'status',act);
end$$;
revoke all on function omg_private.auto_message_resolve(uuid,integer,text,text) from public,anon,authenticated;

create or replace function public.auto_message_followup(p_token uuid,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a jsonb:=omg_private.guest_actor(p_token);f omg_private.auto_message_followups%rowtype;d omg_private.auto_message_deliveries%rowtype;
begin
 if a is null then raise exception '다시 로그인해주세요.';end if;
 select * into d from omg_private.auto_message_deliveries where id=(p_data->>'delivery_id')::uuid for update;
 select * into f from omg_private.auto_message_followups where delivery_id=d.id for update;
 if f.delivery_id is null then raise exception '처리할 발송실패 알림을 찾지 못했습니다.';end if;
 if not ((a->>'kind'='owner' and omg_private.auto_message_owner_eligible(f.property_id,(a->>'id')::uuid)) or
  (a->>'kind'='staff' and (a->>'property_id')::uuid=f.property_id and exists(
   select 1 from public.property_message_recipients r where r.employee_id=(a->>'id')::uuid and
    (exists(select 1 from omg_private.auto_message_notices n where n.message_id=r.message_id and n.delivery_id=f.delivery_id)
     or exists(select 1 from omg_private.auto_message_reminders n where n.message_id=r.message_id and n.delivery_id=f.delivery_id))))) then raise exception '이 알림의 처리 권한이 없습니다.';end if;
 if p_data->>'action'='state' then return jsonb_build_object('ok',true,'property_id',f.property_id,'booking_id',f.booking_id,'pin_notice',f.pin_notice,'status',f.status,'retry_count',f.retry_count);end if;
 return omg_private.auto_message_resolve(d.id,(p_data->>'retry_count')::integer,p_data->>'action',a->>'key');
end$$;
revoke all on function public.auto_message_followup(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.auto_message_followup(uuid,jsonb) to service_role;

-- Reservation access is checked here as well as by the shared controls RPC.
create or replace function omg_private.booking_message_recovery(p_token uuid,prop uuid,bid bigint,act text default 'get',data jsonb default '{}')
returns jsonb language plpgsql set search_path='' as $$
declare a jsonb:=omg_private.guest_actor(p_token);result jsonb;rows jsonb;
begin
 if a is null or a->>'kind' not in('owner','staff') then raise exception '로그인이 필요합니다.';end if;
 if not coalesce(omg_private.guest_can_access((a->>'property_id')::uuid,prop),false) then raise exception '이 지점의 메시지 권한이 없습니다.';end if;
 if not exists(select 1 from omg_private.online_bookings where property_id=prop and id=bid) then raise exception '예약정보를 찾지 못했습니다.';end if;
 if act<>'get' then
  if not exists(select 1 from omg_private.auto_message_followups where delivery_id=(data->>'delivery_id')::uuid and property_id=prop and booking_id=bid and pin_notice) then raise exception '이 예약의 비밀번호 안내 실패 기록이 아닙니다.';end if;
  result:=omg_private.auto_message_resolve((data->>'delivery_id')::uuid,(data->>'retry_count')::integer,act,a->>'key');
  if result->>'queued'='false' then raise exception '%',coalesce(result->>'message','재전송을 접수하지 못했습니다.');end if;
 end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.updated_at desc),'[]') into rows from (
  select f.delivery_id,d.retry_count,f.status followup,d.status,d.title,f.updated_at,f.resolved_at,f.actor,
   f.next_notice_at,30 retry_minutes,
   (f.status='open' and d.status='failed' and r.enabled and b.status in('new','confirmed') and b.departure>=(now() at time zone coalesce(p.timezone,'Asia/Seoul'))::date and not omg_private.online_is_direct(b.data,b.channel)) auto_retry,
   (f.status in('open','planned') and d.status='failed' and r.enabled and b.status in('new','confirmed') and b.departure>=(now() at time zone coalesce(p.timezone,'Asia/Seoul'))::date and not omg_private.online_is_direct(b.data,b.channel)) can_retry
  from omg_private.auto_message_followups f join omg_private.auto_message_deliveries d on d.id=f.delivery_id
  join omg_private.auto_message_rules r on r.id=d.rule_id join omg_private.online_bookings b on b.property_id=f.property_id and b.id=f.booking_id
  join public.properties p on p.id=f.property_id
  where f.property_id=prop and f.booking_id=bid and f.pin_notice
  order by (f.status in('open','planned')) desc,f.updated_at desc limit 10
 )x;
 return jsonb_build_object('ok',true,'items',rows,'result',result);
end$$;
revoke all on function omg_private.booking_message_recovery(uuid,uuid,bigint,text,jsonb) from public,anon,authenticated;

-- Change message follow-up cadence only, not TTLock attempts or calendar marker retries.
alter table omg_private.auto_message_followups alter column next_notice_at set default now()+interval '30 minutes';
do $patch$ declare f text;sig text;begin
 foreach sig in array array['omg_private.auto_message_notice(uuid,text)','omg_private.auto_message_queue_retry(uuid,integer,boolean)','omg_private.auto_message_followup_scan()','omg_private.auto_message_notice_before_followups(uuid,text)'] loop
  f:=pg_get_functiondef(sig::regprocedure);
  execute replace(replace(f,'interval ''1 hour''','interval ''30 minutes'''),'1시간마다','30분마다');
 end loop;
 f:=pg_get_functiondef('omg_private.auto_message_notice_trigger()'::regprocedure);
 if strpos(f,'Manual disposition wins')=0 then
  execute replace(f,E'begin\n',E'begin\n -- Manual disposition wins over cancellation of a queued/preparing retry.\n if new.status=''failed'' and exists(select 1 from omg_private.auto_message_followups where delivery_id=new.id and status in(''planned'',''external'',''ignored'')) then return new;end if;\n');
 end if;
end $patch$;
-- Existing unresolved jobs adopt the shorter cadence without reopening resolved work.
update omg_private.auto_message_followups set next_notice_at=greatest(now(),next_notice_at-interval '30 minutes')
 where status in('open','planned') and next_notice_at>now()+interval '30 minutes';
notify pgrst,'reload schema';
commit;
