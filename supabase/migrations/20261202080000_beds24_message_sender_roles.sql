-- Separate verified owner/staff sends and human-approved AI drafts.
-- Existing message linkage, successful-send requirement and tenancy remain unchanged.
create or replace function omg_private.online_message_sender(prop uuid,bid bigint,mid bigint)
returns text language sql stable security invoker set search_path='' as $$
 with matched as (
  select kind,actor,approved_by from omg_private.online_outbox
  where property_id=prop and booking_id=bid and status='sent' and result->'remote'->>'id'=mid::text
 ), classified as (
  select case
   when kind='ai' and actor='ai:automatic' and approved_by='ai:automatic' then 'ai'
   when kind='ai' and approved_by ~ '^owner:' then 'owner_ai'
   when kind='ai' and approved_by ~ '^employee:' then 'staff_ai'
   when kind='manual' and coalesce(approved_by,actor) ~ '^owner:' then 'owner'
   when kind='manual' and coalesce(approved_by,actor) ~ '^employee:' then 'staff'
   else 'unknown' end sender_kind from matched
 )
 select case when count(*)=1 then min(sender_kind) else 'unknown' end from classified
$$;
revoke all on function omg_private.online_message_sender(uuid,bigint,bigint) from public,anon,authenticated;
grant execute on function omg_private.online_message_sender(uuid,bigint,bigint) to service_role;

