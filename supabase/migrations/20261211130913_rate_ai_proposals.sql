begin;
create table if not exists omg_private.rate_ai_requests(
 property_id uuid primary key references public.properties(id) on delete cascade,
 lease uuid, leased_until timestamptz, last_requested_at timestamptz
);
alter table omg_private.rate_ai_requests enable row level security;
revoke all on omg_private.rate_ai_requests from public,anon,authenticated;
create or replace function public.rate_ai_control(p_action text,p_property uuid,p_data jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare r omg_private.rate_ai_requests%rowtype;j omg_private.rate_changes%rowtype;keys jsonb;patch jsonb;prev jsonb;guards jsonb;items jsonb;begin
 perform pg_advisory_xact_lock(hashtextextended(p_property::text,721));
 if p_action='begin' then
  insert into omg_private.rate_ai_requests(property_id) values(p_property) on conflict do nothing;
  select * into r from omg_private.rate_ai_requests where property_id=p_property for update;
  if r.leased_until>now() then raise exception 'AI 제안을 생성 중입니다. 잠시 기다려주세요.';end if;
  if r.last_requested_at>now()-interval '30 seconds' then raise exception '방금 요청한 제안을 확인하거나 잠시 후 다시 요청해주세요.';end if;
  update omg_private.rate_ai_requests set lease=gen_random_uuid(),leased_until=now()+interval '4 minutes',last_requested_at=now() where property_id=p_property returning * into r;
  return jsonb_build_object('lease',r.lease);
 elsif p_action='end' then
  update omg_private.rate_ai_requests set lease=null,leased_until=null where property_id=p_property and lease=(p_data->>'lease')::uuid;
  return jsonb_build_object('ok',true);
 elsif p_action='prepare' then
  if not exists(select 1 from omg_private.rate_settings where property_id=p_property and revision=(p_data->>'expected_revision')::bigint) then raise exception '제안 생성 중 설정이 변경되었습니다. 다시 요청해주세요.';end if;
  return public.rate_control('prepare',p_property,p_data);
 elsif p_action='recent' then
  return (select coalesce(jsonb_agg(distinct (entry->>'roomId')||':'||(calday->>'from')),'[]') from omg_private.rate_changes h cross join lateral jsonb_array_elements(h.payload)entry cross join lateral jsonb_array_elements(entry->'calendar')calday where h.property_id=p_property and h.status='applied' and h.updated_at>now()-make_interval(hours=>least(168,greatest(0,(p_data->>'hours')::int))) and calday->>'from'>=p_data->>'from' and calday->>'from'<=p_data->>'to');
 elsif p_action='claim' then
  keys:=p_data->'keys';
  if jsonb_typeof(keys) is distinct from 'array' or jsonb_array_length(keys)=0 or jsonb_array_length(keys)>36600 then raise exception '적용할 제안을 선택해주세요.';end if;
  select * into j from omg_private.rate_changes where property_id=p_property and id=(p_data->>'id')::uuid for update;
  if not found or j.kind<>'ai' then raise exception 'AI 제안을 다시 요청해주세요.';end if;
  if exists(select 1 from jsonb_array_elements(keys) k where jsonb_typeof(k)<>'string' or not exists(select 1 from jsonb_array_elements(j.detail->'proposals') x where x->>'status'='change' and x->'key'=k)) then raise exception '선택한 제안이 원본과 다릅니다.';end if;
  -- The existing claim atomically checks expiry, revision, replays and uncertain writes.
  perform public.rate_control('claim',p_property,jsonb_build_object('id',j.id));
  select coalesce(jsonb_agg(x),'[]') into items from jsonb_array_elements(j.detail->'proposals') x where keys ? (x->>'key') and x->>'status'='change';
  select coalesce(jsonb_agg(jsonb_build_object('roomId',id,'calendar',cal)),'[]') into patch from (
   select (x->>'room_id')::bigint id,jsonb_agg(jsonb_build_object('from',x->>'date','to',x->>'date','multiplier',x->'after')) cal from jsonb_array_elements(items)x group by (x->>'room_id')::bigint)t;
  select coalesce(jsonb_agg(jsonb_build_object('roomId',id,'calendar',cal)),'[]') into prev from (
   select (x->>'room_id')::bigint id,jsonb_agg(jsonb_build_object('from',x->>'date','to',x->>'date','multiplier',x->'before')) cal from jsonb_array_elements(items)x group by (x->>'room_id')::bigint)t;
  select coalesce(jsonb_agg(jsonb_build_object('roomId',id,'calendar',cal)),'[]') into guards from (
   select (x->>'room_id')::bigint id,jsonb_agg(jsonb_build_object('from',x->>'date','to',x->>'date','price1',x->'base_price')) cal from jsonb_array_elements(items)x group by (x->>'room_id')::bigint)t;
  update omg_private.rate_changes set payload=patch,previous=prev,detail=(detail-'proposals')||jsonb_build_object('count',jsonb_array_length(items),'sample',jsonb_path_query_array(items,'$[0 to 11]'),'selected_keys',keys,'guards',guards) where id=j.id returning * into j;
  return to_jsonb(j);
 end if;
 raise exception '지원하지 않는 AI 요금 요청입니다.';
end $$;
revoke all on function public.rate_ai_control(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.rate_ai_control(text,uuid,jsonb) to service_role;
-- Keep large draft rows out of the ordinary screen history response.
do $$declare f text;old text:='select id,kind,status,error,detail,created_at,updated_at from omg_private.rate_changes';begin
 f:=pg_get_functiondef('public.rate_control(text,uuid,jsonb,uuid)'::regprocedure);
 if strpos(f,old)>0 then execute replace(f,old,'select id,kind,status,error,detail - ''proposals'' - ''guards'' as detail,created_at,updated_at from omg_private.rate_changes');end if;
end $$;
commit;
