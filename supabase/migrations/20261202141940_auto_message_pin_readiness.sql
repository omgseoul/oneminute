begin;
-- Keep the original delivery identity: waits never create duplicate send attempts.
alter table omg_private.auto_message_deliveries
 add column if not exists pin_wait_started_at timestamptz,
 add column if not exists pin_wait_reason text,
 add column if not exists pin_wait_signature text;
create index if not exists auto_message_pin_wait_deadline on omg_private.auto_message_deliveries(pin_wait_started_at)
 where pin_wait_started_at is not null and status in('waiting','preparing');

-- Only called after the normal final-send validation under the delivery row lock.
-- No provider error, PIN or message body is stored in the readiness diagnostics.
create or replace function omg_private.auto_message_pin_gate(p_id uuid,p_lease uuid,p_pin text,p_problem text)
returns jsonb language plpgsql set search_path='' as $$
declare d omg_private.auto_message_deliveries%rowtype; b omg_private.online_bookings%rowtype;
 c omg_private.iot_connections%rowtype; j omg_private.iot_jobs%rowtype;
 reason text; started timestamptz; sig text; terminal boolean:=false; ready boolean:=false;
begin
 select * into d from omg_private.auto_message_deliveries where id=p_id for update;
 if not found or p_lease is null or d.lease is distinct from p_lease or d.status<>'preparing' or d.leased_until is null or d.leased_until<=now() then return jsonb_build_object('skip',true);end if;
 select * into b from omg_private.online_bookings where property_id=d.property_id and id=d.booking_id;
 sig:=omg_private.pin_booking_signature(d.property_id,d.booking_id)||':'||d.revision;
 started:=case when d.pin_wait_signature=sig then d.pin_wait_started_at end;
 reason:=case when p_problem in('예약의 객실 배정을 확인하지 못함','객실 비밀번호 형식이 올바르지 않음','객실 비밀번호 항목이 비어 있음','예약 비밀번호 항목을 조회하지 못함','예약 비밀번호 항목이 비어 있음','예약 비밀번호 항목에 서로 다른 값이 있어 충돌','예약 비밀번호 항목에 빈 값 또는 잘못된 형식이 있음','비밀번호 조회 위치 설정이 올바르지 않음') then p_problem else '예약 비밀번호 항목이 아직 확인되지 않음' end;
 ready:=coalesce(p_pin ~ '^[A-Za-z0-9*#-]{4,32}$',false);
 select * into c from omg_private.iot_connections where property_id=d.property_id and enabled;
 if found and exists(select 1 from jsonb_array_elements(c.mappings)m where m->>'kind'='room' and m->>'room_id'=b.data->>'roomId') then
  -- Do not lock the IoT row: the IoT completion trigger also touches deliveries.
  select * into j from omg_private.iot_jobs where property_id=d.property_id and booking_id=d.booking_id;
  if not found or j.fingerprint is distinct from md5(jsonb_build_array(b.arrival,b.departure,b.status,b.data->'roomId',b.data->'unitId',c.revision)::text) then
   ready:=false;reason:='현재 예약에 맞는 도어락 비밀번호 설정을 기다리는 중';
  elsif j.status='failed' then
   ready:=false;terminal:=true;reason:='도어락 비밀번호 설정 실패 · IOT 도어락 처리 기록을 확인해주세요';
  elsif j.status<>'done' then
   ready:=false;reason:='도어락 비밀번호 설정 완료를 기다리는 중';
  elsif ready and p_pin is distinct from j.state->>'pin' then
   ready:=false;reason:='설정된 도어락 비밀번호와 예약 비밀번호가 일치하지 않음';
  elsif not ready then
   reason:='도어락 설정은 완료됐으나 예약 비밀번호 반영을 확인하지 못함';
  end if;
 end if;
 -- A ready PIN after the persisted deadline must not resurrect a timed-out attempt.
 if terminal or (started is not null and started+interval '10 minutes'<=now()) then
  update omg_private.auto_message_deliveries set status='failed',error=case when terminal then '비밀번호 설정 실패: '||reason||'. 발송하지 않았습니다.' else '비밀번호 확인 불가: 10분 대기 초과 · '||reason||'. 발송하지 않았습니다.' end,
   pin_wait_reason=reason,lease=null,leased_until=null,updated_at=now() where id=d.id;
  return jsonb_build_object('skip',true,'failed',true);
 elsif ready then return jsonb_build_object('ok',true);
 end if;
 started:=coalesce(started,now());
 update omg_private.auto_message_deliveries set status='waiting',error=null,pin_wait_started_at=started,pin_wait_signature=sig,pin_wait_reason=reason,
  next_at=least(now()+interval '1 minute',started+interval '10 minutes'),lease=null,leased_until=null,updated_at=now() where id=d.id;
 return jsonb_build_object('skip',true,'waiting',true);
end$$;

-- Wake only this reservation's unsent waiting messages, never historical failures.
create or replace function omg_private.auto_message_pin_wake() returns trigger language plpgsql set search_path='' as $$
begin
 if new.status in('done','failed') then
  update omg_private.auto_message_deliveries set next_at=now()
   where id in(select id from omg_private.auto_message_deliveries where property_id=new.property_id and booking_id=new.booking_id
    and status='waiting' and pin_wait_started_at is not null for update skip locked);
 end if;
 return new;
end$$;
drop trigger if exists auto_message_pin_wake on omg_private.iot_jobs;
create trigger auto_message_pin_wake after insert or update of status on omg_private.iot_jobs
 for each row execute function omg_private.auto_message_pin_wake();
revoke all on function omg_private.auto_message_pin_gate(uuid,uuid,text,text),omg_private.auto_message_pin_wake() from public,anon,authenticated;
CREATE OR REPLACE FUNCTION omg_private.auto_message_internal(p_action text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare j omg_private.auto_message_deliveries%rowtype; r omg_private.auto_message_rules%rowtype; b omg_private.online_bookings%rowtype; due timestamptz; original_due timestamptz; tz text; why text; readiness jsonb;begin
 if p_action='pushes' then return coalesce((select jsonb_agg(jsonb_build_object('id',id,'message_id',message_id)) from(select id,message_id from (select id,message_id,created_at from omg_private.auto_message_notices where pushed_at is null and message_id is not null union all select id,message_id,created_at from omg_private.auto_message_reminders where pushed_at is null) q order by created_at limit 20)x),'[]');end if;
 if p_action='pushed' then update omg_private.auto_message_reminders set pushed_at=now() where id=(p_data->>'id')::uuid; update omg_private.auto_message_notices set pushed_at=now() where id=(p_data->>'id')::uuid;return jsonb_build_object('ok',true);end if;
 if p_action='claim' then
  perform omg_private.auto_message_scan();
  select * into j from omg_private.auto_message_deliveries where status='waiting' and next_at<=now() order by next_at,created_at for update skip locked limit 1;
  if not found then return jsonb_build_object('empty',true);end if;
  update omg_private.auto_message_deliveries set status='preparing',lease=gen_random_uuid(),leased_until=now()+interval '90 seconds',attempts=attempts+1,updated_at=now() where id=j.id returning * into j;
  select * into r from omg_private.auto_message_rules where id=j.rule_id;
  return to_jsonb(j)||jsonb_build_object('rule',to_jsonb(r),'timezone',(select timezone from public.properties where id=j.property_id));
 end if;
 select * into j from omg_private.auto_message_deliveries where id=(p_data->>'id')::uuid for update;
 if not found or j.lease is null or j.lease is distinct from (p_data->>'lease')::uuid then return jsonb_build_object('skip',true);end if;
 if p_action in('prepare','pin_wait','exclude_direct','finish') and j.status='preparing' and exists(select 1 from omg_private.online_bookings direct_booking where direct_booking.property_id=j.property_id and direct_booking.id=j.booking_id and omg_private.online_is_direct(direct_booking.data,direct_booking.channel)) then
  update omg_private.auto_message_deliveries set status='skipped',error='다이렉트 예약 · 자동메시지 제외',lease=null,leased_until=null,updated_at=now() where id=j.id;
  return jsonb_build_object('ok',true,'skip',true,'excluded',true);
 end if;
 if p_action='exclude_direct' then return jsonb_build_object('skip',true);end if;
 if p_action in('prepare','pin_wait') then
  if j.status<>'preparing' or (j.leased_until is null or j.leased_until<=now()) then return jsonb_build_object('skip',true);end if;
  select * into r from omg_private.auto_message_rules where id=j.rule_id for update;
  select * into b from omg_private.online_bookings where property_id=j.property_id and id=j.booking_id;
  select coalesce(timezone,'Asia/Seoul') into tz from public.properties where id=j.property_id;
  original_due:=omg_private.auto_message_due(r.trigger,r.days,r.send_time,b.booked_at,b.arrival,tz);
  due:=omg_private.auto_message_effective_due(r.trigger,r.days,r.send_time,b.booked_at,b.arrival,tz);
  why:=case when not r.enabled then '자동 발송 설정이 중지되었습니다.' when b.status is null or b.status not in('new','confirmed') then '예약이 취소되었거나 발송 가능한 상태가 아닙니다.'
    when not j.manual_retry and due<r.enabled_from then '예약 변경 또는 설정 변경으로 예정된 발송 시점이 지났습니다.'
    when not j.manual_retry and due>=((b.departure+1)::timestamp at time zone tz) then '발송 예정일이 체크아웃 이후입니다.' end;
  if why is not null then update omg_private.auto_message_deliveries set status=case when j.manual_retry then 'failed' else 'skipped' end,error=why,updated_at=now() where id=j.id;return jsonb_build_object('skip',true);end if;
  if due is null and not j.manual_retry then update omg_private.auto_message_deliveries set status='waiting',error='예약일 또는 체크인 날짜를 확인하지 못했습니다.',next_at=now()+interval '5 minutes',lease=null,updated_at=now() where id=j.id;return jsonb_build_object('skip',true);end if;
  if r.revision<>j.revision or (not j.manual_retry and (due>now() or due is distinct from j.due_at)) then
   update omg_private.auto_message_deliveries set status='waiting',pin_wait_started_at=null,pin_wait_reason=null,pin_wait_signature=null,revision=r.revision,title=r.title,due_at=case when j.manual_retry then j.due_at else due end,next_at=case when j.manual_retry then now() else greatest(now()+interval '1 minute',due) end,lease=null,updated_at=now() where id=j.id;return jsonb_build_object('skip',true);
  end if;

  if r.pin_notice then
   readiness:=omg_private.auto_message_pin_gate(j.id,j.lease,coalesce(p_data->>'readiness_pin',p_data->>'pin'),p_data->>'problem');
   if readiness->>'ok' is distinct from 'true' then return readiness;end if;
  end if;
  if p_action='pin_wait' then
   update omg_private.auto_message_deliveries set status='waiting',next_at=now()+interval '1 minute',lease=null,leased_until=null,updated_at=now() where id=j.id;
   return jsonb_build_object('skip',true);
  end if;
  if nullif(p_data->>'pin','') is not null then
   perform omg_private.pin_observe(j.property_id,j.booking_id,p_data->>'pin');
   insert into omg_private.pin_delivery_events(id,property_id,booking_id,fingerprint,booking_signature,status,via,title,language)
    select gen_random_uuid(),j.property_id,j.booking_id,s.fingerprint,omg_private.pin_booking_signature(j.property_id,j.booking_id),'sending','auto',j.title,p_data->>'language'
    from omg_private.booking_pin_state s where s.property_id=j.property_id and s.booking_id=j.booking_id
    returning id into j.pin_event_id;
   update omg_private.auto_message_deliveries set pin_event_id=j.pin_event_id where id=j.id; update omg_private.pin_delivery_events set calendar_pin_sent=r.calendar_pin_sent where id=j.pin_event_id;
  end if;
   update omg_private.auto_message_deliveries set status='sending',language=p_data->>'language',scheduled_at=original_due,late_booking=coalesce(r.trigger='checkin_before' and original_due<b.booked_at,false),updated_at=now() where id=j.id;return jsonb_build_object('ok',true);
 elsif p_action='finish' then
  if j.status='preparing' and p_data->>'status' in('waiting','skipped','failed') then
   update omg_private.auto_message_deliveries set status=case when p_data->>'status'='waiting' then 'failed' else p_data->>'status' end,next_at=now()+interval '5 minutes',lease=null,leased_until=null,error=left(p_data->>'error',200),updated_at=now() where id=j.id;
  elsif j.status='sending' and p_data->>'status' in('sent','failed','uncertain') then

   update omg_private.pin_delivery_events set status=p_data->>'status',error=left(p_data->>'error',200),updated_at=now()
    where id=j.pin_event_id and status='sending';
    update omg_private.auto_message_deliveries set status=p_data->>'status',error=left(p_data->>'error',200),updated_at=now() where id=j.id;
  end if;
 else raise exception '지원하지 않는 요청입니다.';end if;
 return jsonb_build_object('ok',true);
end$function$
;
CREATE OR REPLACE FUNCTION omg_private.auto_message_scan()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin perform omg_private.auto_message_exclude_direct(); perform omg_private.auto_message_followup_scan();
 update omg_private.auto_message_deliveries set status='uncertain',error='발송 응답이 끊겨 성공 여부를 확인하지 못했습니다.',updated_at=now() where status='sending' and updated_at<now()-interval '3 minutes';
 update omg_private.auto_message_deliveries set status='failed',lease=null,leased_until=null,error='예약정보 확인 시간이 초과되어 발송하지 않았습니다. 연동 상태를 확인해주세요.',updated_at=now() where status='preparing' and leased_until<now() and pin_wait_started_at is null;
 -- Refresh pending dates before aging jobs out, so a postponed check-in isn't expired.
 update omg_private.auto_message_deliveries d set pin_wait_started_at=null,pin_wait_reason=null,pin_wait_signature=null,due_at=omg_private.auto_message_effective_due(r.trigger,r.days,r.send_time,b.booked_at,b.arrival,coalesce(p.timezone,'Asia/Seoul')),
  next_at=greatest(now(),omg_private.auto_message_effective_due(r.trigger,r.days,r.send_time,b.booked_at,b.arrival,coalesce(p.timezone,'Asia/Seoul'))),revision=r.revision,title=r.title,
  scheduled_at=omg_private.auto_message_due(r.trigger,r.days,r.send_time,b.booked_at,b.arrival,coalesce(p.timezone,'Asia/Seoul')),
  late_booking=coalesce(r.trigger='checkin_before' and omg_private.auto_message_due(r.trigger,r.days,r.send_time,b.booked_at,b.arrival,coalesce(p.timezone,'Asia/Seoul'))<b.booked_at,false)
 from omg_private.auto_message_rules r,omg_private.online_bookings b,public.properties p
 where d.rule_id=r.id and d.property_id=b.property_id and d.booking_id=b.id and p.id=d.property_id and d.status='waiting' and not d.manual_retry
  and omg_private.auto_message_effective_due(r.trigger,r.days,r.send_time,b.booked_at,b.arrival,coalesce(p.timezone,'Asia/Seoul')) is not null
  and d.due_at is distinct from omg_private.auto_message_effective_due(r.trigger,r.days,r.send_time,b.booked_at,b.arrival,coalesce(p.timezone,'Asia/Seoul'));
 update omg_private.auto_message_deliveries d set status=case when d.manual_retry then 'failed' else 'skipped' end,error='자동 발송 설정이 중지되었습니다.',updated_at=now()
 from omg_private.auto_message_rules r where r.id=d.rule_id and not r.enabled and d.status='waiting';
 -- Reset readiness only for a changed booking/rule, never on a polling attempt.
 update omg_private.auto_message_deliveries d set pin_wait_started_at=null,pin_wait_reason=null,pin_wait_signature=null,next_at=now()
 from omg_private.auto_message_rules r where r.id=d.rule_id and d.status in('waiting','preparing') and d.pin_wait_started_at is not null
  and (not r.pin_notice or d.pin_wait_signature is distinct from omg_private.pin_booking_signature(d.property_id,d.booking_id)||':'||r.revision);
 update omg_private.auto_message_deliveries d set status=case when d.manual_retry then 'failed' else 'skipped' end,
  error=case when not r.enabled then '자동 발송 설정이 중지되었습니다.' else '예약이 취소되었거나 체크아웃하여 발송 대상에서 제외되었습니다.' end,
  lease=null,leased_until=null,updated_at=now()
 from omg_private.auto_message_rules r,omg_private.online_bookings b,public.properties p
 where r.id=d.rule_id and b.property_id=d.property_id and b.id=d.booking_id and p.id=d.property_id
  and d.status in('waiting','preparing') and d.pin_wait_started_at is not null
  and (not r.enabled or b.status not in('new','confirmed') or b.departure<(now() at time zone coalesce(p.timezone,'Asia/Seoul'))::date);
 update omg_private.auto_message_deliveries set status='failed',lease=null,leased_until=null,
  error='비밀번호 확인 불가: 10분 대기 초과 · '||coalesce(pin_wait_reason,'비밀번호 준비를 확인하지 못함')||'. 발송하지 않았습니다.',updated_at=now()
 where status in('waiting','preparing') and pin_wait_started_at<=now()-interval '10 minutes';
 -- A crashed lookup can resume within the same deadline without a false failure.
 update omg_private.auto_message_deliveries set status='waiting',next_at=now(),lease=null,leased_until=null,updated_at=now()
 where status='preparing' and leased_until<now() and pin_wait_started_at is not null;
 update omg_private.auto_message_deliveries set status='skipped',error='24시간 동안 발송하지 못해 재시도 기한이 지났습니다.',updated_at=now() where status='waiting' and not manual_retry and due_at<now()-interval '24 hours';
 insert into omg_private.auto_message_deliveries(rule_id,property_id,booking_id,title,revision,due_at,scheduled_at,late_booking,status,error)
 select r.id,r.property_id,b.id,r.title,r.revision,coalesce(t.due,now()),
  omg_private.auto_message_due(r.trigger,r.days,r.send_time,b.booked_at,b.arrival,coalesce(p.timezone,'Asia/Seoul')),
  coalesce(r.trigger='checkin_before' and omg_private.auto_message_due(r.trigger,r.days,r.send_time,b.booked_at,b.arrival,coalesce(p.timezone,'Asia/Seoul'))<b.booked_at,false),
  case when reason.value is null or t.due is null then 'waiting' else 'skipped' end,reason.value
 from omg_private.auto_message_rules r join public.properties p on p.id=r.property_id join omg_private.online_bookings b on b.property_id=r.property_id
 cross join lateral(select omg_private.auto_message_effective_due(r.trigger,r.days,r.send_time,b.booked_at,b.arrival,coalesce(p.timezone,'Asia/Seoul')) due)t
 cross join lateral(select case
  when t.due is null then '예약일 또는 체크인 날짜가 없어 발송 시점을 계산할 수 없습니다.'
  when t.due<r.enabled_from then '자동메시지 사용을 시작하기 전에 발송 시점이 지났습니다.'
  when t.due>=((b.departure+1)::timestamp at time zone coalesce(p.timezone,'Asia/Seoul')) then '발송 예정일이 체크아웃 이후여서 발송 대상에서 제외되었습니다.'
  when t.due<now()-interval '24 hours' then '동기화 또는 처리 지연으로 발송 가능 기간을 놓쳤습니다.' end value)reason
 where r.enabled and b.status in('new','confirmed') and not omg_private.online_is_direct(b.data,b.channel) and (b.departure is null or b.departure>=(now() at time zone coalesce(p.timezone,'Asia/Seoul'))::date or b.booked_at>=r.enabled_from)
  and (t.due<=now() or reason.value is not null)
  and not exists(select 1 from omg_private.auto_message_deliveries d where d.rule_id=r.id and d.booking_id=b.id)
 order by coalesce(t.due,now()) limit 300 on conflict(rule_id,booking_id) do nothing;
 update omg_private.auto_message_deliveries set error='자동 발송 처리가 5분 이상 지연되고 있습니다.',updated_at=now()
 where status='waiting' and pin_wait_started_at is null and error is null and due_at<now()-interval '5 minutes' and created_at<now()-interval '5 minutes';
end$function$
;
CREATE OR REPLACE FUNCTION omg_private.auto_message_notice_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if new.status='waiting' and new.pin_wait_started_at is null and nullif(new.error,'') is not null then perform omg_private.auto_message_notice(new.id,'blocked');
 elsif new.status in('failed','uncertain','skipped') and (new.status<>'skipped' or coalesce(new.error,'')<>'자동 발송 설정이 중지되었습니다.') then perform omg_private.auto_message_notice(new.id,'terminal');
 elsif new.status='sent' and new.late_booking then perform omg_private.auto_message_notice(new.id,'exception');
 elsif new.status='sent' and exists(select 1 from omg_private.auto_message_notices where delivery_id=new.id and retry_count=new.retry_count and kind='blocked') then perform omg_private.auto_message_notice(new.id,'recovered');end if;
 return new;
end$function$
;
CREATE OR REPLACE FUNCTION omg_private.auto_message_owner(p_token uuid, p_action text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a jsonb; home uuid; r omg_private.auto_message_rules%rowtype; k text; v jsonb; rid uuid; d omg_private.auto_message_deliveries%rowtype; targets jsonb; target jsonb; expected integer; results jsonb:='[]'; queued integer:=0; begin
 a:=omg_private.guest_actor(p_token);
 if a is null or a->>'kind'<>'owner' then raise exception '관리자 로그인이 필요합니다.';end if;
 home:=coalesce(nullif(p_data->>'property_id','')::uuid,(a->>'property_id')::uuid);
 if home<>(a->>'property_id')::uuid and (not coalesce(omg_private.can_manage_shared_property(p_token,home,'property_settings'),false) or not coalesce(omg_private.can_manage_shared_property(p_token,home,'messages'),false)) then raise exception '이 지점의 자동메시지 설정 권한이 없습니다.';end if;
 if p_action='retry' then
  targets:=p_data->'targets';
  if nullif(p_data->>'notice_id','') is not null then
   select jsonb_build_array(jsonb_build_object('id',n.delivery_id,'retry_count',n.retry_count)) into targets
   from omg_private.auto_message_notices n join omg_private.auto_message_deliveries x on x.id=n.delivery_id
   where n.message_id=(p_data->>'notice_id')::uuid and x.property_id=home and n.kind='terminal';
  end if;
  if jsonb_typeof(targets) is distinct from 'array' or jsonb_array_length(targets) not between 1 and 50 then raise exception '재전송할 실패 건을 선택해주세요.';end if;
  if exists(select 1 from jsonb_array_elements(targets) t where not exists(select 1 from omg_private.auto_message_deliveries x where x.id=(t->>'id')::uuid and x.property_id=home)) then raise exception '이 지점의 발송 기록이 아닙니다.';end if;
  -- Deterministic row locks and an expected attempt number make double taps and old notices idempotent.
  for d in select x.* from omg_private.auto_message_deliveries x where x.property_id=home and x.id in(select (t->>'id')::uuid from jsonb_array_elements(targets)t) order by x.id for update loop
   select t into target from jsonb_array_elements(targets)t where (t->>'id')::uuid=d.id limit 1;
   expected:=(target->>'retry_count')::integer;
   if exists(select 1 from omg_private.online_bookings b where b.property_id=d.property_id and b.id=d.booking_id and omg_private.online_is_direct(b.data,b.channel)) then
    results:=results||jsonb_build_array(jsonb_build_object('id',d.id,'queued',false,'message','다이렉트 예약은 자동메시지 대상에서 제외됩니다.'));
   elsif d.status<>'failed' or expected is distinct from d.retry_count then
    results:=results||jsonb_build_array(jsonb_build_object('id',d.id,'queued',false,'message','이미 처리되었거나 최신 실패 기록이 아닙니다.'));
   elsif not exists(select 1 from omg_private.auto_message_rules where id=d.rule_id and enabled) then
    results:=results||jsonb_build_array(jsonb_build_object('id',d.id,'queued',false,'message','자동메시지 설정을 먼저 켜주세요.'));
   else
    update omg_private.auto_message_deliveries x set status='waiting',pin_wait_started_at=null,pin_wait_reason=null,pin_wait_signature=null,retry_count=x.retry_count+1,manual_retry=true,next_at=now(),lease=null,leased_until=null,error=null,language=null,
     revision=retry_rule.revision,title=retry_rule.title,updated_at=now()
    from omg_private.auto_message_rules retry_rule where x.id=d.id and retry_rule.id=x.rule_id;
    queued:=queued+1;results:=results||jsonb_build_array(jsonb_build_object('id',d.id,'queued',true,'message','이 예약의 재전송을 접수했습니다.'));
   end if;
  end loop;
 end if;
 if p_action in('save','toggle') then
  rid:=(p_data->>'id')::uuid;
  if rid is null then raise exception '메시지 식별자를 확인해주세요.';end if;
  select * into r from omg_private.auto_message_rules where id=rid for update;
  if found and r.property_id<>home then raise exception '이 지점의 메시지가 아닙니다.';end if;
  if r.id is not null and r.revision<>coalesce((p_data->>'revision')::int,0) then raise exception '다른 화면에서 수정되었습니다. 다시 열어주세요.';end if;
  if p_action='toggle' then
   if r.id is null then raise exception '메시지를 찾지 못했습니다.';end if;
   update omg_private.auto_message_rules set enabled=(p_data->>'enabled')::boolean,
    enabled_from=case when not enabled and (p_data->>'enabled')::boolean then now() else enabled_from end,
    revision=revision+1,updated_at=now() where id=rid;
  else
   if length(btrim(coalesce(p_data->>'title',''))) not between 1 and 80 then raise exception '제목을 1~80자로 입력해주세요.';end if;
   if coalesce(p_data->>'trigger','') not in('booking','booking_after','checkin_before','checkin_after') or coalesce((p_data->>'days')::integer,-1) not between 0 and 365 then raise exception '발송 시기와 일수를 확인해주세요.';end if;
   if p_data->>'trigger'='booking_after' and (p_data->>'days')::integer<1 then raise exception '예약 후는 1일부터 설정할 수 있습니다.';end if;
   if jsonb_typeof(p_data->'messages') is distinct from 'object' or length(btrim(coalesce(p_data->'messages'->>'common',''))) not between 1 and 4000 then raise exception '공통 메시지를 1~4,000자로 입력해주세요.';end if;
   for k,v in select * from jsonb_each(p_data->'messages') loop
    if k not in('common','ja','en','zh-CN','zh-TW','ko','fr','de','es','it','pt','ru','th','vi','id') or jsonb_typeof(v)<>'string' or length(btrim(v#>>'{}')) not between 1 and 4000 then raise exception '언어별 메시지를 확인해주세요.';end if;
    if exists(select 1 from regexp_matches(v#>>'{}','\{\{([^{}]+)\}\}','g') m where m[1] not in('이름','체크인','체크아웃','비밀번호','객실')) then raise exception '지원하지 않는 자동 입력 요소입니다.';end if;
   end loop;
   if coalesce((p_data->>'enabled')::boolean,false) and not exists(select 1 from omg_private.online_connections where property_id=home and vault_id is not null and beds_property_id is not null) then raise exception '먼저 이 지점의 Beds24 연결을 설정해주세요.';end if;
   insert into omg_private.auto_message_rules(id,property_id,title,trigger,days,send_time,messages,enabled)
    values(rid,home,btrim(p_data->>'title'),p_data->>'trigger',(p_data->>'days')::integer,coalesce(nullif(p_data->>'send_time','')::time,'09:00'),p_data->'messages',coalesce((p_data->>'enabled')::boolean,false))
   on conflict(id) do update set title=excluded.title,trigger=excluded.trigger,days=excluded.days,send_time=excluded.send_time,messages=excluded.messages,enabled=excluded.enabled,
    enabled_from=case when not auto_message_rules.enabled and excluded.enabled then now() else auto_message_rules.enabled_from end,
    revision=auto_message_rules.revision+1,updated_at=now();
   update omg_private.auto_message_rules set pin_notice=coalesce((p_data->>'pin_notice')::boolean,true) and messages::text like '%{{비밀번호}}%',
 calendar_pin_sent=coalesce((p_data->>'calendar_pin_sent')::boolean,false) and messages::text like '%{{비밀번호}}%' where id=rid;
 
  end if;
 elsif p_action not in('list','retry') then raise exception '지원하지 않는 요청입니다.';end if;
 return jsonb_build_object('ok',true,'retry_queued',queued,'retry_results',results,'property_id',home,'timezone',(select timezone from public.properties where id=home),
 'branches',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name) order by p.management_number),'[]') from public.properties p where p.id=(a->>'property_id')::uuid or (omg_private.can_manage_shared_property(p_token,p.id,'property_settings') and omg_private.can_manage_shared_property(p_token,p.id,'messages'))),
 'rules',(select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]') from omg_private.auto_message_rules x where property_id=home),
 'logs',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from(select log_delivery.id,log_delivery.booking_id,log_delivery.title,log_delivery.status,log_delivery.language,log_delivery.error,log_delivery.updated_at,log_delivery.retry_count,log_delivery.manual_retry,log_delivery.late_booking,log_delivery.scheduled_at,log_delivery.pin_wait_started_at,log_delivery.pin_wait_reason,log_delivery.pin_wait_started_at+interval '10 minutes' pin_wait_deadline,
 coalesce(nullif(btrim(regexp_replace(b.guest_name,'[0-9０-９]','','g')),''),'이름 미등록') guest_name,b.channel,b.room_name,b.arrival,b.departure,b.data->>'apiReference' booking_reference,
 (log_delivery.status='failed' and exists(select 1 from omg_private.auto_message_rules log_rule where log_rule.id=log_delivery.rule_id and log_rule.enabled)) can_retry
 from omg_private.auto_message_deliveries log_delivery left join omg_private.online_bookings b on b.property_id=log_delivery.property_id and b.id=log_delivery.booking_id
 where log_delivery.property_id=home order by log_delivery.updated_at desc,log_delivery.id limit 50)x));
end$function$
;
commit;
