begin;
-- Read-only, service-only permission for regenerating a never-issued candidate.
-- The worker separately reconciles live Beds24 info and every attempted TTLock door.
create or replace function public.iot_pin_can_regenerate(p_job uuid,p_lease uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from omg_private.iot_jobs j join omg_private.iot_connections c on c.property_id=j.property_id
  where j.id=p_job and j.status='working' and j.lease=p_lease and j.leased_until>now() and c.enabled
   and nullif(j.state->>'pin','') is not null
   and coalesce((j.state->>'beds_write_intent')::boolean,false)=false
   and nullif(j.state->>'applied_from','') is null and nullif(j.state->>'applied_until','') is null
   and not exists(select 1 from jsonb_array_elements(coalesce(j.state->'grants','[]'::jsonb))g where nullif(g->>'pwd_id','') is not null)
   and not exists(select 1 from omg_private.booking_pin_state s where s.property_id=j.property_id and s.booking_id=j.booking_id and s.configured)
   and not exists(select 1 from omg_private.pin_delivery_events e where e.property_id=j.property_id and e.booking_id=j.booking_id and e.status in('sending','sent','uncertain','external'))
   and not exists(select 1 from omg_private.auto_message_deliveries d join omg_private.auto_message_rules r on r.id=d.rule_id
    where d.property_id=j.property_id and d.booking_id=j.booking_id and d.status in('sending','sent','uncertain')
     and coalesce((d.template_snapshot->>'pin_notice')::boolean,r.pin_notice,false))
 )
$$;
revoke all on function public.iot_pin_can_regenerate(uuid,uuid) from public,anon,authenticated;
grant execute on function public.iot_pin_can_regenerate(uuid,uuid) to service_role;

-- Called only after normal retry eligibility/template checks, while the delivery is locked.
-- SKIP LOCKED avoids reversing the IoT-worker -> delivery lock order.
create or replace function omg_private.auto_message_retry_iot(p_delivery uuid)
returns void language plpgsql set search_path='' as $$
declare job_id uuid;
begin
 select j.id into job_id
 from omg_private.auto_message_deliveries d
 join omg_private.auto_message_rules r on r.id=d.rule_id
 join omg_private.iot_connections c on c.property_id=d.property_id and c.enabled
 join omg_private.online_bookings b on b.property_id=d.property_id and b.id=d.booking_id
 join omg_private.iot_jobs j on j.property_id=d.property_id and j.booking_id=d.booking_id
 where d.id=p_delivery and d.status='failed' and r.enabled
  and coalesce((omg_private.auto_message_template(d.id)->>'pin_notice')::boolean,false)
  and b.status in('new','confirmed') and not omg_private.online_is_direct(b.data,b.channel)
  and j.status='failed' and j.valid_until>now()
  and exists(select 1 from jsonb_array_elements(c.mappings)m where m->>'kind'='room' and m->>'room_id'=b.data->>'roomId' and m->>'unit_id'=b.data->>'unitId')
 for update of j skip locked;
 if job_id is not null then
  update omg_private.iot_jobs set status='waiting',attempt=0,revision=revision+1,next_at=now(),error=null,lease=null,leased_until=null,updated_at=now() where id=job_id;
 end if;
end$$;
revoke all on function omg_private.auto_message_retry_iot(uuid) from public,anon,authenticated;

do $patch$
declare f text;hook text;
begin
 f:=pg_get_functiondef('omg_private.auto_message_queue_retry(uuid,integer,boolean)'::regprocedure);
 if strpos(f,'perform omg_private.auto_message_retry_iot(d.id);')=0 then
  hook:=' update omg_private.auto_message_deliveries set status=''waiting'',retry_count=retry_count+1';
  if strpos(f,hook)=0 then raise exception 'Missing PIN retry queue hook';end if;
  execute replace(f,hook,E' perform omg_private.auto_message_retry_iot(d.id);\n'||hook);
 end if;
 f:=pg_get_functiondef('omg_private.auto_message_pin_gate(uuid,uuid,text,text)'::regprocedure);
 if strpos(f,'iot_pending boolean')=0 then
  hook:='terminal boolean:=false; ready boolean:=false;';
  if strpos(f,hook)=0 then raise exception 'Missing PIN readiness variables';end if;
  f:=replace(f,hook,hook||' iot_pending boolean:=false;');
  hook:=$h$  elsif j.status<>'done' then
   ready:=false;reason:='도어락 비밀번호 설정 완료를 기다리는 중';$h$;
  if strpos(f,hook)=0 then raise exception 'Missing current IoT pending gate';end if;
  f:=replace(f,hook,$h$  elsif j.status<>'done' then
   iot_pending:=j.status in('waiting','working');
   ready:=false;reason:='도어락 비밀번호 재조회·등록 확인 중';$h$);
  hook:=' if d.automatic_retry then';
  if strpos(f,hook)=0 then raise exception 'Missing automatic retry readiness gate';end if;
  f:=replace(f,hook,' if d.automatic_retry and not iot_pending then');
  execute f;
 end if;
end$patch$;
commit;
