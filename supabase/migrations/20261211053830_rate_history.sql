begin;

-- Historical occupancy reads existing reservation records. No price reconstruction,
-- provider requests, new snapshots, or writes occur in this function.
create or replace function public.rate_history(p_access_token uuid,p_property uuid,p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor jsonb;local_day date;end_day date;room_data jsonb;result jsonb;
begin
 actor:=omg_private.guest_actor(p_access_token);
 if actor is null or actor->>'kind'<>'owner' or p_property is null
  or not coalesce(omg_private.can_manage_shared_property(p_access_token,p_property,'property_settings'),false)
  or not coalesce(omg_private.can_manage_shared_property(p_access_token,p_property,'messages'),false)
 then raise exception '이 지점의 요금 관리 권한이 없습니다.';end if;
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>365
 then raise exception '기간은 올바른 날짜로 최대 366일까지 선택해주세요.';end if;
 select (now() at time zone coalesce(nullif(p.timezone,''),'Asia/Seoul'))::date into local_day
 from public.properties p where p.id=p_property;
 end_day:=least(p_to,local_day-1);
 select s.rooms into room_data from omg_private.rate_settings s where s.property_id=p_property;
 room_data:=coalesce(room_data,'[]'::jsonb);
 with rooms as materialized (
  select (r->>'id')::bigint room_id,
   case when r->>'qty' ~ '^[0-9]+$' and (r->>'qty')::numeric between 1 and 100000
    then (r->>'qty')::int end capacity
  from jsonb_array_elements(room_data)r where r->>'id' ~ '^[0-9]+$'
 ), ranges as materialized (
  select split_part(s.scope,':',4)::date first_day,split_part(s.scope,':',5)::date last_day,s.last_success
  from omg_private.online_sync_state s
  where s.scope like p_property::text||':bookings:staying:%' and s.last_success is not null
   and s.scope ~ ':[0-9]{4}-[0-9]{2}-[0-9]{2}:[0-9]{4}-[0-9]{2}-[0-9]{2}$'
 ), days as materialized (
  select p_from+n as day,(select max(r.last_success) from ranges r where p_from+n between r.first_day and r.last_day) covered_at
  from generate_series(0,end_day-p_from)n
 ), bookings as materialized (
  select b.id,b.data->>'roomId' room_id,b.arrival,b.departure,b.status,b.updated_at
  from omg_private.online_bookings b
  where b.property_id=p_property and b.arrival<=end_day and b.departure>p_from and b.departure>b.arrival
 ), totals as (
  select d.day,d.covered_at,r.room_id,r.capacity,
   count(b.id) filter(where b.status in('new','confirmed'))::int booked,
   greatest(d.covered_at,max(b.updated_at)) updated_at
  from days d cross join rooms r left join bookings b
   on b.room_id=r.room_id::text and b.arrival<=d.day and b.departure>d.day
  group by d.day,d.covered_at,r.room_id,r.capacity
 ) select jsonb_build_object(
  'ok',true,'as_of',local_day,'capacity_basis','current_room_count','rooms',room_data,
  'days',coalesce((select jsonb_agg(jsonb_build_object(
   'date',t.day,'room_id',t.room_id,'source','booking_history','capacity',t.capacity,
   'history_complete',t.covered_at is not null and t.capacity is not null,
   'booked',case when t.covered_at is not null and t.capacity is not null then t.booked end,
   'available',case when t.covered_at is not null and t.capacity is not null then greatest(0,t.capacity-t.booked) end,
   'updated_at',t.updated_at
  ) order by t.day,t.room_id) from totals t),'[]'::jsonb),
  'missing_dates',coalesce((select jsonb_agg(day order by day) from days where covered_at is null),'[]'::jsonb),
  'missing_capacity',not exists(select 1 from rooms) or exists(select 1 from rooms where capacity is null)
 ) into result;
 return result;
end $$;
revoke all on function public.rate_history(uuid,uuid,date,date) from public;
grant execute on function public.rate_history(uuid,uuid,date,date) to anon,authenticated,service_role;
comment on function public.rate_history(uuid,uuid,date,date) is 'Owner-authorized cached historical occupancy by current room capacity. Successful stay-range imports distinguish zero bookings from missing records. No financial or guest data is returned.';
commit;
