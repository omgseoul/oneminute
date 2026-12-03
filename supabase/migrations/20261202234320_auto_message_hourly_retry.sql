begin;
alter table omg_private.auto_message_deliveries
 add column if not exists automatic_retry boolean not null default false,
 add column if not exists template_snapshot jsonb;

-- Store only template text/placeholders, never the rendered message or PIN.
create or replace function omg_private.auto_message_template(did uuid) returns jsonb language sql stable set search_path='' as $$
 select coalesce(d.template_snapshot,case when d.revision=r.revision then jsonb_build_object('messages',r.messages,'title',r.title,'pin_notice',r.pin_notice,'calendar_pin_sent',r.calendar_pin_sent) end)
 from omg_private.auto_message_deliveries d join omg_private.auto_message_rules r on r.id=d.rule_id where d.id=did
$$;

create or replace function omg_private.auto_message_queue_retry(did uuid,expected int,automatic boolean default false) returns jsonb language plpgsql set search_path='' as $$
declare d omg_private.auto_message_deliveries%rowtype;r omg_private.auto_message_rules%rowtype;f omg_private.auto_message_followups%rowtype;snapshot jsonb;
begin
 select * into d from omg_private.auto_message_deliveries where id=did for update;
 select * into f from omg_private.auto_message_followups where delivery_id=did for update;
 if d.id is null or f.delivery_id is null or d.status<>'failed' or d.retry_count is distinct from expected or f.status not in('open','planned') or (automatic and f.status<>'open') then return jsonb_build_object('ok',true,'queued',false,'message','이미 처리되었거나 최신 실패 기록이 아닙니다.');end if;
 select * into r from omg_private.auto_message_rules where id=d.rule_id;
 if not r.enabled then return jsonb_build_object('ok',true,'queued',false,'message','자동메시지 설정이 중지되었습니다.');end if;
 if not exists(select 1 from omg_private.online_bookings b join public.properties p on p.id=b.property_id where b.property_id=d.property_id and b.id=d.booking_id
  and b.status in('new','confirmed') and b.departure>=(now() at time zone coalesce(p.timezone,'Asia/Seoul'))::date and not omg_private.online_is_direct(b.data,b.channel)) then
  return jsonb_build_object('ok',true,'queued',false,'message','취소·체크아웃·다이렉트 예약은 재전송 대상이 아닙니다.');end if;
 snapshot:=omg_private.auto_message_template(d.id);
 if snapshot is null then return jsonb_build_object('ok',true,'queued',false,'message','실패 후 양식이 변경되어 원래 양식을 확인할 수 없습니다. 자동메시지 설정을 확인해주세요.');end if;
 update omg_private.auto_message_deliveries set status='waiting',retry_count=retry_count+1,manual_retry=true,automatic_retry=automatic,
  template_snapshot=snapshot,title=snapshot->>'title',revision=r.revision,next_at=now(),lease=null,leased_until=null,error=null,language=null,
  pin_wait_started_at=null,pin_wait_reason=null,pin_wait_signature=null,updated_at=now() where id=d.id;
 update omg_private.auto_message_followups set next_notice_at=now()+interval '1 hour',updated_at=now() where delivery_id=d.id;
 return jsonb_build_object('ok',true,'queued',true,'status','waiting','delivery_id',d.id,'retry_count',d.retry_count+1,'message','실패한 자동메시지 양식으로 재전송을 접수했습니다.');
end$$;

create or replace function omg_private.auto_message_followup_scan() returns void language plpgsql security definer set search_path='' as $$
declare d omg_private.auto_message_deliveries%rowtype;f omg_private.auto_message_followups%rowtype;r omg_private.auto_message_rules%rowtype;
 b omg_private.online_bookings%rowtype;p public.properties%rowtype;result jsonb;mid uuid;body text;reason text;
begin
 -- Match worker/manual-action lock order: delivery first, then follow-up.
 for d in select x.* from omg_private.auto_message_deliveries x join omg_private.auto_message_followups q on q.delivery_id=x.id
  where q.status in('open','planned') and q.next_notice_at<=now() order by q.next_notice_at for update of x skip locked limit 100 loop
  select * into f from omg_private.auto_message_followups where delivery_id=d.id for update skip locked;
  if not found or f.status not in('open','planned') or f.next_notice_at>now() then continue;end if;
  if d.status in('waiting','preparing','sending') then continue;end if;
  select * into r from omg_private.auto_message_rules where id=d.rule_id;
  select * into b from omg_private.online_bookings where property_id=d.property_id and id=d.booking_id;
  select * into p from public.properties where id=d.property_id;
  if d.status='sent' then
   update omg_private.auto_message_followups set status='sent',resolved_at=now(),updated_at=now() where delivery_id=d.id;continue;
  end if;
  if not coalesce(r.enabled,false) or b.id is null or b.status not in('new','confirmed') or b.departure<(now() at time zone coalesce(p.timezone,'Asia/Seoul'))::date
   or omg_private.online_is_direct(b.data,b.channel) or d.status='skipped' then
   update omg_private.auto_message_followups set status='ignored',actor='system:ineligible',resolved_at=now(),updated_at=now() where delivery_id=d.id;continue;
  end if;
  if f.status='open' and d.status='failed' then
   result:=omg_private.auto_message_queue_retry(d.id,d.retry_count,true);
   if (result->>'queued')::boolean then continue;end if;
   reason:=result->>'message';
  elsif d.status='uncertain' then reason:='전송 결과가 불명확합니다. 중복 발송을 막기 위해 게스트 대화에서 발송 여부를 확인해주세요.';
  else reason:='직접 전송 예정으로 지정된 건입니다. 전달 후 완료 처리해주세요.';end if;
  -- These are current action-required notices, never a copy of an old failure body.
  body:='[자동메시지 발송 확인]'||E'\n'||p.name||' · 객실 '||coalesce(b.room_name,'미정')||E'\n예약 #'||d.booking_id
   ||E'\n게스트: '||coalesce(b.guest_name,'이름 미등록')||E'\n메시지: '||d.title||E'\n사유: '||reason
   ||E'\n점검 시각: '||to_char(now() at time zone coalesce(p.timezone,'Asia/Seoul'),'YYYY.MM.DD HH24:MI');
  insert into public.property_messages(business_id,property_id,sender_type,message,priority,message_type,source,external_message_id)
   values(p.business_id,p.id,'system',body,'normal','general','auto_message',gen_random_uuid()::text) returning id into mid;
  insert into omg_private.auto_message_reminders(delivery_id,message_id,retry_count) values(d.id,mid,d.retry_count);
  insert into public.property_message_recipients(message_id,recipient_type,owner_id,recipient_key)
   select mid,'owner',o.id,'owner:'||o.id from public.owners o where omg_private.auto_message_owner_eligible(p.id,o.id);
  perform omg_private.auto_message_followup_recipients(p.id,mid);
  update omg_private.auto_message_followups set next_notice_at=now()+interval '1 hour' where delivery_id=d.id;
 end loop;
end$$;

do $patch$ declare f text;old text;begin
 f:=pg_get_functiondef('omg_private.auto_message_scan()'::regprocedure);
 -- Requeued old failures are new work: their original creation time is not a delay.
 f:=replace(f,$n$and created_at<now()-interval '5 minutes'$n$,$n$and updated_at<now()-interval '5 minutes'$n$);execute f;
 f:=pg_get_functiondef('omg_private.auto_message_internal(text,jsonb)'::regprocedure);
 old:='  return to_jsonb(j)||jsonb_build_object';
 if strpos(f,'template_snapshot=')=0 then
  if strpos(f,old)=0 then raise exception 'Missing claim template hook';end if;
  f:=replace(f,old,$n$  if j.template_snapshot is null then
   update omg_private.auto_message_deliveries set template_snapshot=jsonb_build_object('messages',r.messages,'title',r.title,'pin_notice',r.pin_notice,'calendar_pin_sent',r.calendar_pin_sent) where id=j.id returning * into j;
  end if;
  r.messages:=j.template_snapshot->'messages';r.title:=j.template_snapshot->>'title';r.pin_notice:=(j.template_snapshot->>'pin_notice')::boolean;r.calendar_pin_sent:=(j.template_snapshot->>'calendar_pin_sent')::boolean;
$n$||old);
  old:=$n$  if r.pin_notice then$n$;
  if strpos(f,old)=0 then raise exception 'Missing readiness hook';end if;
  f:=replace(f,old,$n$  if j.automatic_retry and not exists(select 1 from omg_private.auto_message_followups where delivery_id=j.id and status='open') then
   update omg_private.auto_message_deliveries set status='skipped',error='이미 전달 완료 또는 직접 처리로 지정된 건입니다.',lease=null,leased_until=null,updated_at=now() where id=j.id;
   return jsonb_build_object('skip',true);
  end if;
  if j.template_snapshot is not null then r.pin_notice:=(j.template_snapshot->>'pin_notice')::boolean;r.calendar_pin_sent:=(j.template_snapshot->>'calendar_pin_sent')::boolean;end if;
$n$||old);
  f:=replace(f,$n$case when j.manual_retry then 'failed' else 'skipped' end$n$,$n$case when j.manual_retry and not j.automatic_retry then 'failed' else 'skipped' end$n$);
  old:='  why:=case when not r.enabled';
  if strpos(f,old)=0 then raise exception 'Missing current schedule gate';end if;
  f:=replace(f,old,$n$  if j.automatic_retry and due>now() then
   update omg_private.auto_message_deliveries set status='waiting',manual_retry=false,automatic_retry=false,due_at=due,next_at=due,revision=r.revision,
    pin_wait_started_at=null,pin_wait_reason=null,pin_wait_signature=null,error=null,lease=null,leased_until=null,updated_at=now() where id=j.id;
   return jsonb_build_object('skip',true);
  end if;
$n$||old);
  execute f;
 end if;
 f:=pg_get_functiondef('omg_private.auto_message_pin_gate(uuid,uuid,text,text)'::regprocedure);
 if strpos(f,'d.automatic_retry')=0 then
  old:=' started:=coalesce(started,now());';if strpos(f,old)=0 then raise exception 'Missing bounded PIN gate';end if;
  execute replace(f,old,$n$ if d.automatic_retry then
  update omg_private.auto_message_deliveries set status='failed',error='비밀번호 확인 불가: 재전송 점검 결과 · '||reason||'. 발송하지 않았습니다.',pin_wait_reason=reason,lease=null,leased_until=null,updated_at=now() where id=d.id;
  return jsonb_build_object('skip',true,'failed',true);
 end if;
$n$||old);
 end if;
 f:=pg_get_functiondef('public.auto_message_followup(uuid,jsonb)'::regprocedure);
 if strpos(f,'auto_message_queue_retry')=0 then
  old:=$n$ if act not in('planned','ignored','external')$n$;if strpos(f,old)=0 then raise exception 'Missing followup action hook';end if;
  execute replace(f,old,$n$ if act='retry' then return omg_private.auto_message_queue_retry(d.id,(p_data->>'retry_count')::integer,false);end if;
$n$||old);
 end if;
 f:=pg_get_functiondef('omg_private.auto_message_owner(uuid,text,jsonb)'::regprocedure);
 if strpos(f,'automatic_retry=false')=0 then
  old:=$n$    update omg_private.auto_message_deliveries x set status='waiting',$n$;
  if strpos(f,old)=0 then raise exception 'Missing owner retry hook';end if;
  execute replace(f,old,$n$    if omg_private.auto_message_template(d.id) is null then raise exception '실패 당시의 자동메시지 양식을 확인할 수 없습니다.';end if;
    update omg_private.auto_message_deliveries x set automatic_retry=false,template_snapshot=omg_private.auto_message_template(d.id),status='waiting',$n$);
 end if;
 f:=pg_get_functiondef('omg_private.auto_message_notice_trigger()'::regprocedure);
 if strpos(f,'new.automatic_retry')=0 then execute replace(f,$n$ elsif new.status='sent' and new.late_booking$n$,$n$ elsif new.status='sent' and new.automatic_retry then perform omg_private.auto_message_notice(new.id,'recovered');
 elsif new.status='sent' and new.late_booking$n$);end if;
 f:=pg_get_functiondef('omg_private.auto_message_notice_before_followups(uuid,text)'::regprocedure);
 f:=replace(f,'연동 문제 해결 후에는 이 실패 건만 재전송할 수 있습니다.','미해결 건은 1시간마다 최신 상태를 확인해 같은 양식으로 재전송합니다. 전송 다시 시도로 바로 재시도할 수도 있습니다.');
 execute f;
 f:=pg_get_functiondef('omg_private.pin_send_resolved()'::regprocedure);
 if strpos(f,'new.via<>''auto'' or delivery_id')=0 then
  old:='and booking_signature=new.booking_signature;';
  if strpos(f,old)=0 then raise exception 'Missing PIN resolution hook';end if;
  execute replace(f,old,$n$and booking_signature=new.booking_signature
   and (new.via<>'auto' or delivery_id in(select id from omg_private.auto_message_deliveries where pin_event_id=new.id));$n$);
 end if;
 f:=pg_get_functiondef('omg_private.auto_message_push_dispatch(uuid)'::regprocedure);
 if strpos(f,'retry_count<>d.retry_count')=0 then
  old:=' -- A queued reminder may have been resolved before push dispatch.';
  if strpos(f,old)=0 then raise exception 'Missing push suppression hook';end if;
  execute replace(f,old,$n$ if exists(select 1 from omg_private.auto_message_deliveries d join (
   select delivery_id,retry_count from omg_private.auto_message_notices where message_id=m.id and kind='terminal'
   union all select delivery_id,retry_count from omg_private.auto_message_reminders where message_id=m.id
  ) n on n.delivery_id=d.id where n.retry_count<>d.retry_count or d.status in('waiting','preparing','sending')) then
   return jsonb_build_object('ok',true,'message_id',m.id,'message',m.message,'recipient_topics','[]'::jsonb,'recipient_modes','{}'::jsonb);end if;
$n$||old);
 end if;
end$patch$;

-- Booking-list PIN sends use this same rule/delivery queue and permission boundary.
create or replace function public.auto_message_booking_template(p_token uuid,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare a jsonb;prop uuid;bid bigint:=(p_data->>'booking_id')::bigint;r omg_private.auto_message_rules%rowtype;d omg_private.auto_message_deliveries%rowtype;result jsonb;
begin
 a:=omg_private.online_owner(p_token,'auth',jsonb_build_object('property_id',p_data->>'property_id','request_action','send'));prop:=(a->>'property_id')::uuid;
 if prop is null then raise exception '메시지 발송 권한을 확인해주세요.';end if;
 if coalesce(p_data->>'action','list') not in('list','queue') then raise exception '지원하지 않는 요청입니다.';end if;
 if not exists(select 1 from omg_private.online_bookings where property_id=prop and id=bid) then raise exception '예약을 찾을 수 없습니다.';end if;
 if coalesce(p_data->>'action','list')='list' then
  select coalesce(jsonb_agg(x order by x.failed desc,x.title),'[]') into result from (
   select rr.id rule_id,rr.revision,dd.id delivery_id,dd.retry_count,dd.status,coalesce(dd.status='failed',false) failed,
    coalesce(dd.template_snapshot->>'title',rr.title) title,
    coalesce(dd.template_snapshot->'messages',rr.messages) messages
   from omg_private.auto_message_rules rr left join omg_private.auto_message_deliveries dd on dd.rule_id=rr.id and dd.booking_id=bid
   where rr.property_id=prop and rr.enabled and (rr.pin_notice or (dd.template_snapshot->>'pin_notice')::boolean)
  )x;
  return jsonb_build_object('ok',true,'property_id',prop,'templates',result);
 end if;
 select * into r from omg_private.auto_message_rules where id=(p_data->>'rule_id')::uuid and property_id=prop and enabled;
 if not found then raise exception '사용 중인 자동메시지 양식을 선택해주세요.';end if;
 -- The unique rule/booking constraint also serializes simultaneous first sends.
 select * into d from omg_private.auto_message_deliveries where rule_id=r.id and booking_id=bid for update;
 if found then
  if d.id is distinct from nullif(p_data->>'delivery_id','')::uuid then return jsonb_build_object('ok',true,'queued',false,'message','발송 기록이 변경되었습니다. 다시 확인해주세요.');end if;
  return omg_private.auto_message_queue_retry(d.id,(p_data->>'retry_count')::int,false);
 end if;
 if r.revision is distinct from (p_data->>'revision')::int or not r.pin_notice then raise exception '자동메시지 양식이 변경되었습니다. 다시 확인해주세요.';end if;
 if not exists(select 1 from omg_private.online_bookings booking join public.properties property on property.id=booking.property_id where booking.property_id=prop and booking.id=bid
  and booking.status in('new','confirmed') and booking.departure>=(now() at time zone coalesce(property.timezone,'Asia/Seoul'))::date and not omg_private.online_is_direct(booking.data,booking.channel)) then raise exception '발송 가능한 예약이 아닙니다.';end if;
 insert into omg_private.auto_message_deliveries(rule_id,property_id,booking_id,title,revision,due_at,status,manual_retry,template_snapshot)
 values(r.id,prop,bid,r.title,r.revision,now(),'waiting',true,jsonb_build_object('messages',r.messages,'title',r.title,'pin_notice',r.pin_notice,'calendar_pin_sent',r.calendar_pin_sent))
 on conflict(rule_id,booking_id) do nothing returning * into d;
 return jsonb_build_object('ok',true,'queued',d.id is not null,'status','waiting','message','등록된 자동메시지 양식으로 발송을 접수했습니다.');
end$$;
revoke all on function omg_private.auto_message_template(uuid),omg_private.auto_message_queue_retry(uuid,int,boolean),public.auto_message_booking_template(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.auto_message_booking_template(uuid,jsonb) to service_role;

-- Capture recoverable legacy templates before rules can change; never invent old text.
update omg_private.auto_message_deliveries d set template_snapshot=omg_private.auto_message_template(d.id)
 where d.status in('failed','waiting','preparing') and d.template_snapshot is null;
-- Existing unresolved failures are checked by the normal worker after rollout.
update omg_private.auto_message_followups f set next_notice_at=now()
 from omg_private.auto_message_deliveries d where d.id=f.delivery_id and d.status='failed' and f.status='open';
commit;
