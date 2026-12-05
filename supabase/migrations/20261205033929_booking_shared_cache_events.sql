-- Private, short-lived reservation snapshots. The Edge Function authorizes each
-- request before this service-only cache is consulted; no client table grants.
create table omg_private.booking_detail_cache(
 property_id uuid not null, booking_id bigint not null, basis text not null,
 detail jsonb not null, expires_at timestamptz not null,
 primary key(property_id,booking_id),
 foreign key(property_id,booking_id) references omg_private.online_bookings(property_id,id) on delete cascade
);
alter table omg_private.booking_detail_cache enable row level security;
revoke all on omg_private.booking_detail_cache from public,anon,authenticated;
create function omg_private.booking_detail_cache(p_action text,p_property uuid,p_booking bigint,p_detail jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare fingerprint text;v jsonb;begin
 select md5(jsonb_build_array(b.arrival,b.departure,b.status,b.data,c.password_source,j.state->>'pin')::text) into fingerprint
 from omg_private.online_bookings b left join omg_private.online_connections c on c.property_id=b.property_id
 left join omg_private.iot_jobs j on j.property_id=b.property_id and j.booking_id=b.id
 where b.property_id=p_property and b.id=p_booking;
 if fingerprint is null then return null;end if;
 if p_action='get' then
  select detail into v from omg_private.booking_detail_cache where property_id=p_property and booking_id=p_booking and basis=fingerprint and expires_at>clock_timestamp();return v;
 elsif p_action='set' then
  if jsonb_typeof(p_detail)<>'object' or (p_detail->>'id')::bigint is distinct from p_booking then raise exception 'Invalid reservation snapshot';end if;
  insert into omg_private.booking_detail_cache values(p_property,p_booking,fingerprint,p_detail,clock_timestamp()+interval '5 minutes')
  on conflict(property_id,booking_id) do update set basis=excluded.basis,detail=excluded.detail,expires_at=excluded.expires_at;
  return p_detail;
 else raise exception 'Invalid cache action';end if;
end $$;
create function public.booking_detail_cache(p_action text,p_property uuid,p_booking bigint,p_detail jsonb default null)
returns jsonb language sql security invoker set search_path=''
begin atomic
 select omg_private.booking_detail_cache(p_action,p_property,p_booking,p_detail);
end;
revoke all on function public.booking_detail_cache(text,uuid,bigint,jsonb),omg_private.booking_detail_cache(text,uuid,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.booking_detail_cache(text,uuid,bigint,jsonb),omg_private.booking_detail_cache(text,uuid,bigint,jsonb) to service_role;

-- An opaque wake-up hint, never reservation details, PINs, names or status.
-- Only an authorized booking-controls response supplies the random job topic.
-- A client must re-read the authenticated RPC; a broadcast is not trusted data.
create function omg_private.booking_lock_changed() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status in('done','failed','revoked') and old.status is distinct from new.status then
  begin perform realtime.send('{}'::jsonb,'changed','oms-booking-job:'||new.id::text,false);
  exception when others then null;end; -- delivery hints must never roll back a doorlock result
 end if;return new;
end $$;
revoke all on function omg_private.booking_lock_changed() from public,anon,authenticated;
create trigger booking_lock_changed after update of status on omg_private.iot_jobs for each row execute function omg_private.booking_lock_changed();
do $patch$
declare f text;begin
 f:=pg_get_functiondef('omg_private.booking_controls(uuid,uuid,bigint,text,jsonb)'::regprocedure);
 if strpos(f,'''updated_at'',j.updated_at')=0 then raise exception 'Missing booking controls response anchor';end if;
 execute replace(f,'''updated_at'',j.updated_at','''watch_topic'',case when j.id is not null then ''oms-booking-job:''||j.id::text end,''updated_at'',j.updated_at');
end $patch$;
notify pgrst,'reload schema';
