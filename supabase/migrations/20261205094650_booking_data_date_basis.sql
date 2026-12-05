begin;

-- Keep cancellation timestamps as OMS-observed transitions. Do not fabricate
-- cancellation dates for records that were already cancelled on first import.
create index if not exists home_booking_cancellations_date_idx
 on omg_private.home_booking_cancellations(property_id,cancelled_at desc,booking_id desc);

create or replace function omg_private.online_booking_data(prop uuid,action text,p_data jsonb,tz text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 first_day date;last_day date;zone text:=coalesce(nullif(tz,''),'Asia/Seoul');
 local_day date:=(now() at time zone zone)::date;cfg jsonb;result jsonb;
 basis text:=coalesce(nullif(p_data->>'basis',''),'booked');
 unknown_date boolean:=coalesce((p_data->>'cancellation_date_unknown')::boolean,false);
begin
 if action='save_booking_alert' then
  cfg:=p_data->'config';
  if jsonb_typeof(cfg)<>'object' or coalesce(cfg->>'staff_mode','') not in('weak','normal','strong','urgent') or coalesce(cfg->>'owner_mode','') not in('weak','normal','strong','urgent') then raise exception '당일 예약 알림 설정을 확인해주세요.';end if;
  cfg:=jsonb_build_object('enabled',coalesce((cfg->>'enabled')::boolean,false),'notify_staff',coalesce((cfg->>'notify_staff')::boolean,false),'staff_mode',cfg->>'staff_mode','notify_owner',coalesce((cfg->>'notify_owner')::boolean,false),'owner_mode',cfg->>'owner_mode');
  update omg_private.online_connections set same_day_alert=cfg where property_id=prop;return jsonb_build_object('ok',true,'same_day_alert',cfg);
 elsif action='booking_data_count' then
  return jsonb_build_object('ok',true,'count',(select count(*) from omg_private.online_bookings b where b.property_id=prop and not omg_private.online_is_direct(b.data,b.channel) and b.arrival=local_day and b.booked_at >= (local_day::timestamp at time zone zone) and b.booked_at < ((local_day+1)::timestamp at time zone zone) and b.status in('new','confirmed','request')));
 end if;
 if action<>'booking_data' or basis not in('booked','arrival','departure','cancelled') or unknown_date and basis<>'cancelled' then raise exception '조회 기준을 확인해주세요.';end if;
 first_day:=(p_data->>'from')::date;last_day:=(p_data->>'to')::date;
 if first_day is null or last_day is null or last_day<first_day or last_day-first_day>92 then raise exception '조회 기간은 최대 93일입니다.';end if;
 select coalesce(jsonb_agg(to_jsonb(x)-'sort_at' order by x.sort_at desc nulls last,x.id desc),'[]') into result from(
  select b.id,b.guest_name,b.room_name,b.arrival,b.departure,b.booked_at,b.status,b.channel,b.data,
   omg_private.pin_delivery_state(b.property_id,b.id)-'events' as pin_delivery,
   b.arrival=(b.booked_at at time zone zone)::date same_day,
   b.arrival=(b.booked_at at time zone zone)::date+1 next_day,
   case when b.status='cancelled' then c.cancelled_at end as cancellation_observed_at,
   case basis when 'arrival' then b.arrival::timestamp at time zone zone when 'departure' then b.departure::timestamp at time zone zone when 'cancelled' then c.cancelled_at else b.booked_at end as sort_at
  from omg_private.online_bookings b
  left join omg_private.home_booking_cancellations c on c.property_id=b.property_id and c.booking_id=b.id
  where b.property_id=prop and lower(coalesce(b.status,''))<>'black'
   and case when basis='cancelled' then b.status='cancelled' else
    not(p_data ? 'statuses') or coalesce(nullif(b.status,''),'unknown') in(select jsonb_array_elements_text(p_data->'statuses')) end
   and case basis
    when 'arrival' then b.arrival between first_day and last_day
    when 'departure' then b.departure between first_day and last_day
    when 'cancelled' then case when unknown_date then c.cancelled_at is null else c.cancelled_at >= (first_day::timestamp at time zone zone) and c.cancelled_at < ((last_day+1)::timestamp at time zone zone) end
    else b.booked_at >= (first_day::timestamp at time zone zone) and b.booked_at < ((last_day+1)::timestamp at time zone zone) end
  order by sort_at desc nulls last,b.id desc limit 300 offset greatest(0,least(15000,coalesce((p_data->>'offset')::int,0)))
 )x;
 return jsonb_build_object('ok',true,'bookings',result,'date_basis',basis,'cancellation_date_source','oms_observed','synced_at',(select synced_at from omg_private.online_connections where property_id=prop));
end$$;
revoke all on function omg_private.online_booking_data(uuid,text,jsonb,text) from public,anon,authenticated;
grant execute on function omg_private.online_booking_data(uuid,text,jsonb,text) to service_role;
commit;
