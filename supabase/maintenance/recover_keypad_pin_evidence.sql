-- One-time repair. The caller must SET LOCAL oms.repair_property, oms.repair_from
-- and oms.repair_to in a transaction. Never sends or retries a guest message.
-- Only an unchanged rule, a confirmed send and the matching current PIN in the
-- actual host message near that send can restore missing password evidence.
do $repair$
declare d record; restored uuid;
begin
 if current_setting('oms.repair_to')::timestamptz-current_setting('oms.repair_from')::timestamptz not between interval '1 second' and interval '1 day' then
  raise exception 'Repair window must be between one second and one day';
 end if;
 for d in
  select delivery.*,s.fingerprint
  from omg_private.auto_message_deliveries delivery
  join omg_private.auto_message_rules r on r.id=delivery.rule_id
  join omg_private.booking_pin_state s on s.property_id=delivery.property_id and s.booking_id=delivery.booking_id
  where delivery.property_id=current_setting('oms.repair_property')::uuid
   and delivery.updated_at>=current_setting('oms.repair_from')::timestamptz
   and delivery.updated_at<current_setting('oms.repair_to')::timestamptz
   and delivery.status='sent' and delivery.pin_event_id is null and s.configured
   and r.calendar_pin_sent and r.pin_notice and r.revision=delivery.revision and r.updated_at<=delivery.updated_at
   and coalesce(r.messages->>delivery.language,'') like '%{{비밀번호}}#%'
   and exists(
    select 1 from omg_private.online_messages m
    cross join lateral regexp_matches(regexp_replace(m.body,'https?://[^[:space:]]+','','gi'),'(?:^|[^A-Za-z0-9*#-])([0-9]{4,10})#(?:$|[^A-Za-z0-9*#-])','g') code
    where m.property_id=delivery.property_id and m.booking_id=delivery.booking_id and m.source='host'
     and m.sent_at between delivery.updated_at-interval '15 seconds' and delivery.updated_at+interval '15 seconds'
     and md5(s.salt::text||':'||code[1])=s.fingerprint)
  for update of delivery
 loop
  insert into omg_private.pin_delivery_events(id,property_id,booking_id,fingerprint,booking_signature,status,via,title,language,actor,calendar_pin_sent,created_at,updated_at)
  values(gen_random_uuid(),d.property_id,d.booking_id,d.fingerprint,omg_private.pin_booking_signature(d.property_id,d.booking_id),'sent','auto',d.title,d.language,
   'system:keypad_evidence_repair',true,d.updated_at,d.updated_at) returning id into restored;
  update omg_private.auto_message_deliveries set pin_event_id=restored where id=d.id;
 end loop;
end$repair$;
