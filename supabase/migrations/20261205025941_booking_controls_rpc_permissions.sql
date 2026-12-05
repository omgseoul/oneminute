-- Bind the internal function at definition time, as with the existing duty/briefing
-- RPCs. Keep SECURITY INVOKER and private schema isolation; the internal function
-- still validates the OMS session, property access and doorlock permissions.
create or replace function public.guest_booking_controls(p_access_token uuid,p_property_id uuid,p_booking_id bigint,p_action text default 'get',p_data jsonb default '{}')
returns jsonb language sql security invoker set search_path=''
begin atomic
 select omg_private.booking_controls(p_access_token,p_property_id,p_booking_id,p_action,p_data);
end;
revoke all on function public.guest_booking_controls(uuid,uuid,bigint,text,jsonb) from public;
grant execute on function public.guest_booking_controls(uuid,uuid,bigint,text,jsonb) to anon,authenticated,service_role;
notify pgrst,'reload schema';
