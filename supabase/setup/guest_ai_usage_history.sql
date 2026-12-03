begin;
-- Read through ai_owner only, after its existing property-settings authorization.
create or replace function omg_private.ai_usage_history(prop uuid) returns jsonb
language sql stable set search_path='' as $$
 with history as (
  select j.id,j.created_at,'qr'::text channel,j.status,j.charged_micro/1000.0 credits,j.estimated,
   j.reason,null::text error,null::text disposition,r.room_number,r.guest_name,
   m.body question,a.body reply,'[]'::jsonb parts,'[]'::jsonb sources
  from omg_private.ai_jobs j
  left join public.guest_chat_rooms r on r.id=j.room_id and r.property_id=prop
  left join public.guest_chat_messages m on m.id=j.message_id and m.room_id=r.id
  left join public.guest_chat_messages a on a.room_id=r.id and a.client_id=j.id and a.sender_key='ai:oms'
  where j.property_id=prop
  union all
  select o.id,o.created_at,'online',o.status,o.charged_micro/1000.0,coalesce((o.result->>'estimated')::boolean,false),
   o.result->>'reason',o.error,o.result->>'disposition',b.room_name,b.guest_name,m.body,
   coalesce(nullif(o.body,''),o.result->>'reply'),coalesce(o.result->'parts','[]'),
   coalesce((select jsonb_agg(s) from jsonb_array_elements(coalesce(o.result->'sources','[]')) s
    where exists(select 1 from jsonb_array_elements(coalesce(o.result->'parts','[]')) p,
     jsonb_array_elements_text(coalesce(p->'sources','[]')) ref where ref=s->>'id')),'[]')
  from omg_private.online_outbox o
  left join omg_private.online_bookings b on b.property_id=o.property_id and b.id=o.booking_id
  left join omg_private.online_messages m on m.property_id=o.property_id and m.id=o.based_on
  where o.property_id=prop and o.kind='ai'
  union all
  select t.id,t.created_at,'test',t.status,t.charged_micro/1000.0,coalesce((t.result->>'estimated')::boolean,false),
   t.result->>'reason',t.result->>'error',t.result->>'disposition',t.job->>'room_number',null,
   t.job#>>'{history,0,content}',t.result->>'reply',coalesce(t.result->'parts','[]'),coalesce(t.result->'sources','[]')
  from omg_private.ai_manual_tests t where t.property_id=prop
  union all
  select r.id,coalesce(r.checked_at,r.day::timestamp at time zone 'Asia/Seoul'),'arrival',r.status,r.charged_micro/1000.0,false,
   '도착 예정 시간 분석 · 게스트에게 답변을 보내는 기능이 아닙니다.',r.error,null,null,null,
   r.day::text||' 도착 예정 시간 분석',null,'[]','[]'
  from omg_private.online_arrival_runs r where r.property_id=prop and (r.charged_micro>0 or r.reserved_micro>0 or r.error is not null)
 ) select coalesce(jsonb_agg(to_jsonb(h) order by created_at desc,id),'[]')
 from (select * from history order by created_at desc,id limit 50) h
$$;
revoke all on function omg_private.ai_usage_history(uuid) from public,anon,authenticated;

do $patch$ declare f text;old text;begin
 f:=pg_get_functiondef('omg_private.ai_owner(uuid,text,jsonb)'::regprocedure);
 old:=$old$(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from(select created_at,status,charged_micro/1000.0 credits,reason,estimated from omg_private.ai_jobs where property_id=home order by created_at desc limit 30)x)$old$;
 if strpos(f,'omg_private.ai_usage_history(home)')=0 then
  if strpos(f,old)=0 then raise exception 'Missing AI history hook';end if;
  execute replace(f,old,'omg_private.ai_usage_history(home)');
 end if;
end $patch$;
commit;
