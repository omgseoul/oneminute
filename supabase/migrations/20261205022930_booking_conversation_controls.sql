-- Per-conversation opt-out and reservation-specific lock validity.
create table omg_private.booking_ai_controls(
 property_id uuid not null references public.properties(id) on delete cascade,
 booking_id bigint not null, enabled boolean not null default true,
 enabled_after timestamptz, updated_at timestamptz not null default clock_timestamp(), actor text,
 primary key(property_id,booking_id),
 foreign key(property_id,booking_id) references omg_private.online_bookings(property_id,id) on delete cascade
);
alter table omg_private.booking_ai_controls enable row level security;
revoke all on omg_private.booking_ai_controls from public,anon,authenticated;
alter table omg_private.iot_jobs
 add column early_hours integer not null default 0 check(early_hours between 0 and 720),
 add column late_hours integer not null default 0 check(late_hours between 0 and 720);

create function omg_private.booking_ai_allowed(prop uuid,bid bigint,mid bigint) returns boolean
language sql stable set search_path='' as $$
 select not exists(select 1 from omg_private.booking_ai_controls c where c.property_id=prop and c.booking_id=bid
  and (not c.enabled or c.enabled_after is not null and not exists(
   select 1 from omg_private.online_messages m where m.property_id=prop and m.booking_id=bid and m.id=mid
    and m.sent_at>c.enabled_after and m.created_at>c.enabled_after)));
$$;

-- Preserve existing channel, schedule, budget and freshness checks at generation AND send.
do $patch$
declare f text;old text;due text;begin
 f:=pg_get_functiondef('omg_private.online_ai_eligible(uuid,bigint,bigint)'::regprocedure);
 old:='where c.property_id=p_property and c.ai_mode=';
 if strpos(f,old)=0 then raise exception 'Missing online AI eligibility anchor';end if;
 execute replace(f,old,'where omg_private.booking_ai_allowed(p_property,p_booking,p_message) and c.property_id=p_property and c.ai_mode=');
 due:='due_at=(b.arrival-c.days_before+c.create_time) at time zone coalesce(p.timezone,''Asia/Seoul'')';
 -- Reconciliation and observed booking changes must retain the reservation offsets.
 f:=pg_get_functiondef('omg_private.iot_scan()'::regprocedure);
 old:='valid_from=(b.arrival+c.start_time) at time zone coalesce(p.timezone,''Asia/Seoul''),valid_until=(b.departure+c.end_time) at time zone coalesce(p.timezone,''Asia/Seoul'')';
 if strpos(f,old)=0 then raise exception 'Missing IOT scan validity anchor';end if;
 if strpos(f,due)=0 then raise exception 'Missing IOT due time anchor';end if;
 f:=replace(f,due,'due_at=least((b.arrival-c.days_before+c.create_time) at time zone coalesce(p.timezone,''Asia/Seoul''),((b.arrival+c.start_time) at time zone coalesce(p.timezone,''Asia/Seoul''))-make_interval(hours=>j.early_hours))');
 execute replace(f,old,'valid_from=((b.arrival+c.start_time) at time zone coalesce(p.timezone,''Asia/Seoul''))-make_interval(hours=>j.early_hours),valid_until=((b.departure+c.end_time) at time zone coalesce(p.timezone,''Asia/Seoul''))+make_interval(hours=>j.late_hours)');
 f:=pg_get_functiondef('omg_private.iot_internal(text,uuid,jsonb)'::regprocedure);
 if strpos(f,old)=0 then raise exception 'Missing IOT observation validity anchor';end if;
 if strpos(f,due)=0 then raise exception 'Missing IOT due time anchor';end if;
 f:=replace(f,due,'due_at=least((b.arrival-c.days_before+c.create_time) at time zone coalesce(p.timezone,''Asia/Seoul''),((b.arrival+c.start_time) at time zone coalesce(p.timezone,''Asia/Seoul''))-make_interval(hours=>j2.early_hours))');
 execute replace(f,old,'valid_from=((b.arrival+c.start_time) at time zone coalesce(p.timezone,''Asia/Seoul''))-make_interval(hours=>j2.early_hours),valid_until=((b.departure+c.end_time) at time zone coalesce(p.timezone,''Asia/Seoul''))+make_interval(hours=>j2.late_hours)');
end $patch$;

-- An immutable last-confirmed interval survives requested changes and partial provider failures.
update omg_private.iot_jobs set state=state||jsonb_build_object('applied_from',valid_from,'applied_until',valid_until)
 where status='done' and not state ? 'applied_from';

create function omg_private.booking_controls(p_token uuid,p_property uuid,p_booking bigint,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a jsonb;c omg_private.iot_connections%rowtype;j omg_private.iot_jobs%rowtype;b omg_private.online_bookings%rowtype;
 ai omg_private.booking_ai_controls%rowtype;tz text;available boolean;can_lock boolean;reason text;hours integer;
 baseline_from timestamptz;baseline_until timestamptz;target_from timestamptz;target_until timestamptz;locked boolean;
begin
 a:=omg_private.guest_actor(p_token);
 if a is null or a->>'kind' not in('owner','staff') then raise exception '로그인이 필요합니다.';end if;
 if not coalesce(omg_private.guest_can_access((a->>'property_id')::uuid,p_property),false) then raise exception '이 지점의 메시지 권한이 없습니다.';end if;
 if p_action not in('get','ai','early','late') or p_action is null then raise exception '지원하지 않는 요청입니다.';end if;
 select * into b from omg_private.online_bookings where property_id=p_property and id=p_booking;
 if not found then raise exception '예약정보를 찾지 못했습니다.';end if;
 select coalesce(timezone,'Asia/Seoul') into tz from public.properties where id=p_property;
 if p_action='ai' then
  if jsonb_typeof(p_data->'enabled') is distinct from 'boolean' then raise exception 'AI 사용 여부를 확인해주세요.';end if;
  perform pg_advisory_xact_lock(hashtextextended(p_property::text||':'||p_booking,909));
  select * into ai from omg_private.booking_ai_controls where property_id=p_property and booking_id=p_booking for update;
  if coalesce(ai.enabled,true) is distinct from (p_data->>'enabled')::boolean then
   insert into omg_private.booking_ai_controls(property_id,booking_id,enabled,enabled_after,actor)
    values(p_property,p_booking,(p_data->>'enabled')::boolean,clock_timestamp(),a->>'key')
    on conflict(property_id,booking_id) do update set enabled=excluded.enabled,enabled_after=excluded.enabled_after,updated_at=clock_timestamp(),actor=excluded.actor;
   -- Already-running generation is settled normally; final send eligibility rejects its old basis.
   update omg_private.online_outbox set status='stale',error='대화별 AI 설정 변경',updated_at=clock_timestamp()
    where property_id=p_property and booking_id=p_booking and actor='ai:automatic' and status='draft';
  end if;
 end if;
 can_lock:=a->>'kind'='owner' and coalesce(omg_private.can_manage_shared_property(p_token,p_property,'property_settings'),false)
  and coalesce(omg_private.can_manage_shared_property(p_token,p_property,'messages'),false);
 if p_action in('early','late') then
  if not can_lock then raise exception '도어락 설정 권한이 필요합니다.';end if;
  select * into c from omg_private.iot_connections where property_id=p_property for update;
  select * into j from omg_private.iot_jobs where property_id=p_property and booking_id=p_booking for update;
 else
  select * into c from omg_private.iot_connections where property_id=p_property;
  select * into j from omg_private.iot_jobs where property_id=p_property and booking_id=p_booking;
 end if;
 baseline_from:=(b.arrival+c.start_time) at time zone tz;baseline_until:=(b.departure+c.end_time) at time zone tz;
 available:=coalesce(c.enabled and c.vault_id is not null and exists(select 1 from omg_private.iot_platform_config where enabled and vault_id is not null)
  and exists(select 1 from jsonb_array_elements(c.mappings) m where m->>'kind'='room' and m->>'room_id'=b.data->>'roomId' and m->>'unit_id'=b.data->>'unitId'),false);
 reason:=case when not available then 'TTLock 자동발급 연동이 필요합니다.' when not can_lock then '관리자 도어락 설정 권한이 필요합니다.'
  when b.status not in('new','confirmed') then '유효한 예약만 시간을 변경할 수 있습니다.'
  when j.status='revoked' then '이미 종료된 도어락 비밀번호입니다.' when j.status='working' then '도어락에 적용 중입니다.' else null end;
 if p_action in('early','late') then
  if reason is not null then raise exception '%',reason;end if;
  if jsonb_typeof(p_data->'hours') is distinct from 'number' or (p_data->>'hours') !~ '^[0-9]{1,3}$' then raise exception '0~720 사이의 정수 시간을 입력해주세요.';end if;
  hours:=(p_data->>'hours')::integer;if hours>720 then raise exception '0~720 사이의 정수 시간을 입력해주세요.';end if;
  if baseline_from is null or baseline_until is null then raise exception '체크인·체크아웃 날짜를 확인해주세요.';end if;
  if j.id is not null and p_data ? 'revision' and (p_data->>'revision')::integer<>j.revision then raise exception '다른 곳에서 설정이 변경되었습니다. 새로고침 후 다시 적용해주세요.';end if;
  target_from:=baseline_from-make_interval(hours=>case when p_action='early' then hours else coalesce(j.early_hours,0) end);
  target_until:=baseline_until+make_interval(hours=>case when p_action='late' then hours else coalesce(j.late_hours,0) end);
  if target_until<=clock_timestamp() or target_until<=target_from then raise exception '사용 종료 시간이 지났습니다. 예약 날짜를 확인해주세요.';end if;
  if j.id is null then
   insert into omg_private.iot_jobs(property_id,booking_id,fingerprint,due_at,valid_from,valid_until,early_hours,late_hours)
    values(p_property,p_booking,md5(jsonb_build_array(b.arrival,b.departure,b.status,b.data->'roomId',b.data->'unitId',c.revision)::text),
     least((b.arrival-c.days_before+c.create_time) at time zone tz,target_from),target_from,target_until,
     case when p_action='early' then hours else 0 end,case when p_action='late' then hours else 0 end);
  elsif (case when p_action='early' then j.early_hours else j.late_hours end)<>hours or j.status='failed' then
   update omg_private.iot_jobs set early_hours=case when p_action='early' then hours else early_hours end,
    late_hours=case when p_action='late' then hours else late_hours end,valid_from=target_from,valid_until=target_until,
    due_at=least((b.arrival-c.days_before+c.create_time) at time zone tz,target_from),
    status='waiting',attempt=0,error=null,next_at=clock_timestamp(),revision=revision+1,updated_at=clock_timestamp()
    where id=j.id;
  end if;
  select * into j from omg_private.iot_jobs where property_id=p_property and booking_id=p_booking;
 end if;
 select * into ai from omg_private.booking_ai_controls where property_id=p_property and booking_id=p_booking;
 return jsonb_build_object('ok',true,'property_id',p_property,'booking_id',p_booking,'timezone',tz,
  'ai',jsonb_build_object('enabled',coalesce(ai.enabled,true),'enabled_after',ai.enabled_after,
   'channel_enabled',exists(select 1 from omg_private.online_connections oc join omg_private.ai_settings s using(property_id) where oc.property_id=p_property and oc.ai_mode='automatic' and s.online_enabled)),
  'lock',jsonb_build_object('available',available,'can_edit',available and can_lock and reason is null,'reason',reason,
   'early_hours',coalesce(j.early_hours,0),'late_hours',coalesce(j.late_hours,0),'revision',j.revision,'status',j.status,'error',j.error,
   'start',j.state->>'applied_from','end',j.state->>'applied_until',
   'requested_start',coalesce(j.valid_from,baseline_from),'requested_end',coalesce(j.valid_until,baseline_until),
   'base_start',baseline_from,'base_end',baseline_until,'updated_at',j.updated_at));
end $$;

create function public.guest_booking_controls(p_access_token uuid,p_property_id uuid,p_booking_id bigint,p_action text default 'get',p_data jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
 select omg_private.booking_controls(p_access_token,p_property_id,p_booking_id,p_action,p_data);
$$;
revoke all on function omg_private.booking_ai_allowed(uuid,bigint,bigint) from public,anon,authenticated;
revoke all on function omg_private.booking_controls(uuid,uuid,bigint,text,jsonb),public.guest_booking_controls(uuid,uuid,bigint,text,jsonb) from public;
grant execute on function omg_private.booking_controls(uuid,uuid,bigint,text,jsonb),public.guest_booking_controls(uuid,uuid,bigint,text,jsonb) to anon,authenticated,service_role;
notify pgrst,'reload schema';
