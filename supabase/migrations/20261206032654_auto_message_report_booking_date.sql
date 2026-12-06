-- Presentation metadata only: keep delivery, retry, receipt and push state untouched.
do $migration$
declare definition text; needle text:='  ||case when j.retry_count>0';
begin
 definition:=pg_get_functiondef('omg_private.auto_message_notice_before_followups(uuid,text)'::regprocedure);
 if position(E'예약일: ' in definition)=0 then
  if position(needle in definition)=0 then raise exception 'auto-message notice format changed';end if;
  definition:=replace(definition,needle,
   $patch$  ||E'\n예약일: '||coalesce(to_char(b.booked_at at time zone coalesce(prop.timezone,'Asia/Seoul'),'YYYY.MM.DD HH24:MI'),'미확인')
  ||case when j.retry_count>0$patch$);
  definition:=replace(definition,
   $needle$when p_kind='recovered' then '지연되었던 메시지가 발송되었습니다.' else$needle$,
   $patch$when p_kind='recovered' then '지연되었던 메시지가 발송되었습니다.'||E'\n발송: '||to_char(j.updated_at at time zone coalesce(prop.timezone,'Asia/Seoul'),'YYYY.MM.DD HH24:MI') else$patch$);
  execute definition;
 end if;
end $migration$;

-- Existing notices can also display the real booking date. No notification is
-- created, re-queued, marked unread, or resent. Scope by BOTH property and booking.
with linked as (
 select message_id,delivery_id from omg_private.auto_message_notices
 union select message_id,delivery_id from omg_private.auto_message_reminders
), dated as (
 select m.id,coalesce(to_char(b.booked_at at time zone coalesce(p.timezone,'Asia/Seoul'),'YYYY.MM.DD HH24:MI'),'미확인') as booked
 from public.property_messages m join linked n on n.message_id=m.id
 join omg_private.auto_message_deliveries d on d.id=n.delivery_id and d.property_id=m.property_id
 join omg_private.online_bookings b on b.property_id=d.property_id and b.id=d.booking_id
 join public.properties p on p.id=m.property_id
 where m.source='auto_message' and m.message not like '%예약일:%'
 and not coalesce((omg_private.property_service_state(p.id)->>'restricted')::boolean,false)
)
update public.property_messages m set message=m.message||E'\n예약일: '||d.booked from dated d where m.id=d.id;
