-- Classify only messages linked to a successful OMS send by the provider message ID.
-- External/legacy sends and ambiguous records stay unknown; wording is not evidence.
create index if not exists online_outbox_sent_remote on omg_private.online_outbox
 (property_id,booking_id,((result->'remote'->>'id'))) where status='sent';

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

-- Add presentation metadata after the existing session/property authorization.
-- Keep source, translated originals, message order, read cursors and outbox unchanged.
do $patch$
declare f text;anchor text:='from(select id,source,body,sent_at,attachment_name';replacement text;begin
 f:=pg_get_functiondef('omg_private.online_owner(uuid,text,jsonb)'::regprocedure);
 if strpos(f,'online_message_sender(home,bid,id)')=0 then
  if (length(f)-length(replace(f,anchor,'')))/length(anchor)<>1 then raise exception 'Thread sender projection changed';end if;
  replacement:=anchor||',case when source=''host'' then omg_private.online_message_sender(home,bid,id) else null end sender_kind';
  execute replace(f,anchor,replacement);
 end if;
end $patch$;
