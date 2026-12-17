-- Include stay dates in the notification snapshot for web AND native/offline push popups.
-- Read the already-synchronized reservation; no Beds24 request is needed.
do $migration$
declare definition text; needle text:='  ||case when j.retry_count>0';
begin
 definition:=pg_get_functiondef('omg_private.auto_message_notice_before_followups(uuid,text)'::regprocedure);
 if position('체크인: ' in definition)=0 then
  if position(needle in definition)=0 then raise exception 'auto-message notice format changed';end if;
  execute replace(definition,needle,
   $patch$  ||E'\n체크인: '||coalesce(to_char(b.arrival,'YYYY.MM.DD'),'미확인')
  ||E'\n체크아웃: '||coalesce(to_char(b.departure,'YYYY.MM.DD'),'미확인')
  ||case when j.retry_count>0$patch$);
 end if;
end $migration$;

-- Enrich existing authorized notices without resetting read/push/delivery state.
with linked as (
 select message_id,delivery_id from omg_private.auto_message_notices
 union select message_id,delivery_id from omg_private.auto_message_reminders
), dated as (
 select m.id,coalesce(to_char(b.arrival,'YYYY.MM.DD'),'미확인') as arrival,
 coalesce(to_char(b.departure,'YYYY.MM.DD'),'미확인') as departure
 from public.property_messages m join linked n on n.message_id=m.id
 join omg_private.auto_message_deliveries d on d.id=n.delivery_id and d.property_id=m.property_id
 join omg_private.online_bookings b on b.property_id=d.property_id and b.id=d.booking_id
 where m.source='auto_message' and m.message not like '%체크인:%'
 and not coalesce((omg_private.property_service_state(m.property_id)->>'restricted')::boolean,false)
)
update public.property_messages m set message=m.message||E'\n체크인: '||d.arrival||E'\n체크아웃: '||d.departure
from dated d where m.id=d.id;
