begin;

-- Patch only list predicates; preserve the deployed authorization and PIN rules.
do $patch$ declare f text;needle text;begin
 f:=pg_get_functiondef('omg_private.online_owner(uuid,text,jsonb)'::regprocedure);
 needle:='from omg_private.online_bookings b where b.property_id=home and (not';
 if strpos(f,needle)=0 then raise exception 'Missing check-in list predicate';end if;
 execute replace(f,needle,'from omg_private.online_bookings b where b.property_id=home and lower(coalesce(b.status,''''))<>''black'' and (not');
 f:=pg_get_functiondef('omg_private.online_booking_data(uuid,text,jsonb,text)'::regprocedure);
 needle:='from omg_private.online_bookings b where b.property_id=prop and (not';
 if strpos(f,needle)=0 then raise exception 'Missing booking-data list predicate';end if;
 f:=replace(f,needle,'from omg_private.online_bookings b where b.property_id=prop and lower(coalesce(b.status,''''))<>''black'' and (not');
 needle:='b.property_id=prop and b.arrival=local_day';
 if strpos(f,needle)=0 then raise exception 'Missing same-day counter predicate';end if;
 execute replace(f,needle,'b.property_id=prop and not omg_private.online_is_direct(b.data,b.channel) and b.arrival=local_day');
end$patch$;

-- Only the service-side Beds24 handler may supply verified provider absence.
-- Compare the cached version to avoid overwriting a concurrent webhook refresh.
create function public.online_booking_reconcile(p_action text,p_property uuid,p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare provider bigint;tz text;first_day date;last_day date;bid bigint;result jsonb;b omg_private.online_bookings;
begin
 select c.beds_property_id,coalesce(p.timezone,'Asia/Seoul') into provider,tz
 from omg_private.online_connections c join public.properties p on p.id=c.property_id where c.property_id=p_property;
 if provider is null then raise exception '숙소 연결을 확인해주세요.';end if;
 bid:=(p_data->>'booking_id')::bigint;
 if p_action='candidates' then
  if bid is null then
   first_day:=(p_data->>'from')::date;last_day:=(p_data->>'to')::date;
   if first_day is null or last_day is null or last_day<first_day or last_day-first_day>92 or coalesce(p_data->>'basis','') not in('arrival','departure','staying','booked') or p_data->>'before_sync' is null then raise exception '예약 조회 범위를 확인해주세요.';end if;
  end if;
  select coalesce(jsonb_agg(to_jsonb(x)),'[]') into result from (
   select ob.id,ob.updated_at from omg_private.online_bookings ob
   where ob.property_id=p_property and (ob.data->>'propertyId')::bigint=provider
    and omg_private.online_is_direct(ob.data,ob.channel)
    and (ob.status in('new','confirmed','request') or bid is not null and ob.status='cancelled')
    and case when bid is not null then ob.id=bid else
     ob.updated_at<(p_data->>'before_sync')::timestamptz
     and not exists(select 1 from jsonb_array_elements_text(coalesce(p_data->'seen','[]')) i where i.value=ob.id::text)
     and case p_data->>'basis' when 'booked' then (ob.booked_at at time zone tz)::date between first_day and last_day
      when 'departure' then ob.departure between first_day and last_day
      when 'staying' then ob.arrival<=last_day and ob.departure>first_day
      else ob.arrival between first_day and last_day end end
   order by ob.updated_at,ob.id limit 2000
  )x;
  return result;
 elsif p_action='mark_deleted' then
  if provider is distinct from (p_data->>'beds_property_id')::bigint then raise exception '숙소 연결이 변경되었습니다.';end if;
  select * into b from omg_private.online_bookings ob where ob.property_id=p_property and ob.id=bid for update;
  if not found or not omg_private.online_is_direct(b.data,b.channel) or (b.data->>'propertyId')::bigint is distinct from provider
   or coalesce(b.status,'') not in('new','confirmed','request','cancelled') or b.updated_at is distinct from (p_data->>'expected_updated_at')::timestamptz then return jsonb_build_object('ok',false,'changed',true);end if;
  update omg_private.online_bookings set status='cancelled',data=data||jsonb_build_object('status','cancelled','oms_reconciliation',jsonb_build_object('reason','direct_deleted','checked_at',now())),updated_at=now()
   where property_id=p_property and id=bid;
  return jsonb_build_object('ok',true,'detail',jsonb_build_object('id',bid,'status','cancelled','deleted',true,'pin_delivery',jsonb_build_object('active',false)));
 end if;
 raise exception '지원하지 않는 예약 확인 작업입니다.';
end$$;
revoke all on function public.online_booking_reconcile(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.online_booking_reconcile(text,uuid,jsonb) to service_role;
commit;
