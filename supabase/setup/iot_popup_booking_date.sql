-- Attach booking time to read/push presentations without changing stored messages,
-- read receipts, push delivery state or the existing tenant/recipient checks.
create or replace function omg_private.iot_popup_body(p_message uuid,p_property uuid,p_body text)
returns text language sql stable set search_path='' as $$
 select coalesce((
  select replace(p_body,E'\\n',E'\n')||E'\n예약일: '||
   coalesce(to_char(b.booked_at at time zone coalesce(p.timezone,'Asia/Seoul'),'MM.DD HH24:MI'),'미확인')
  from omg_private.iot_notices n join omg_private.iot_jobs j on j.id=n.job_id
  join omg_private.online_bookings b on b.property_id=j.property_id and b.id=j.booking_id
  join public.properties p on p.id=j.property_id
  where n.message_id=p_message and j.property_id=p_property
  limit 1
 ),p_body)
$$;
revoke all on function omg_private.iot_popup_body(uuid,uuid,text) from public,anon,authenticated;

do $migration$
declare signature text;def text;needle text:=$n$'message',m.message$n$;replacement text:=$n$'message',case when m.source='iot_lock' then omg_private.iot_popup_body(m.id,m.property_id,m.message) else m.message end$n$;
begin
 for signature in select unnest(array['public.list_property_messages(uuid)','public.list_notification_bot_messages(uuid,timestamptz,uuid)','omg_private.iot_push_dispatch(uuid)']) loop
  def:=pg_get_functiondef(signature::regprocedure);
  if strpos(def,replacement)>0 then continue;end if;
  if strpos(def,needle)=0 then raise exception 'Missing IOT booking time presentation hook: %',signature;end if;
  execute replace(def,needle,replacement);
 end loop;
end$migration$;
