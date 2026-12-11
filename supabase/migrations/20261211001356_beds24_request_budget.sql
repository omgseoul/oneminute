begin;
alter table omg_private.auto_message_deliveries add column if not exists provider_wait_started_at timestamptz;
create table if not exists omg_private.beds24_api_budgets (
 account_id uuid primary key, remaining numeric, reset_at timestamptz, blocked_until timestamptz,
 lease uuid, leased_until timestamptz, pace_at timestamptz, property_id uuid,
 feature text, endpoint text, method text, priority int, estimated_cost numeric,
 updated_at timestamptz not null default now()
);
create table if not exists omg_private.beds24_api_costs (
 account_id uuid not null, endpoint text not null, method text not null,
 cost numeric not null, updated_at timestamptz not null default now(),
 primary key(account_id,endpoint,method)
);
create table if not exists omg_private.beds24_api_usage (
 account_id uuid not null, property_id uuid not null, hour timestamptz not null,
 feature text not null, endpoint text not null, method text not null, status int not null,
 requests int not null default 0, credits numeric not null default 0, measured_requests int not null default 0,
 primary key(account_id,property_id,hour,feature,endpoint,method,status)
);
create table if not exists omg_private.beds24_property_metadata (
 property_id uuid primary key, account_id uuid not null, beds_property_id bigint not null,
 data jsonb not null, expires_at timestamptz not null
);
alter table omg_private.beds24_api_budgets enable row level security;
alter table omg_private.beds24_api_costs enable row level security;
alter table omg_private.beds24_api_usage enable row level security;
alter table omg_private.beds24_property_metadata enable row level security;
revoke all on omg_private.beds24_api_budgets,omg_private.beds24_api_costs,omg_private.beds24_api_usage,omg_private.beds24_property_metadata from public,anon,authenticated;

create or replace function omg_private.beds24_api_control(p_action text,p_property uuid,p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare c omg_private.online_connections%rowtype;s omg_private.beds24_api_budgets%rowtype;
 stamp timestamptz:=clock_timestamp(); retry timestamptz; reset_time timestamptz; amount numeric; reserve numeric; measured numeric;
 v_priority int; v_feature text; v_endpoint text; v_method text; metadata jsonb; response_status int;
begin
 select * into c from omg_private.online_connections where property_id=p_property;
 if c.vault_id is null then raise exception 'Beds24 연결을 확인해주세요.';end if;
 if p_action='metadata_get' then
  select data into metadata from omg_private.beds24_property_metadata where property_id=p_property and account_id=c.vault_id and beds_property_id=c.beds_property_id and expires_at>stamp;
  return jsonb_build_object('data',metadata);
 elsif p_action='metadata_set' then
  if (p_data->'data'->>'id')::bigint is distinct from c.beds_property_id then raise exception '숙소 정보가 일치하지 않습니다.';end if;
  -- Whitelist at the storage boundary too. Never persist unit password fields.
  select jsonb_build_object('id',c.beds_property_id,'name',p_data->'data'->>'name','currency',p_data->'data'->>'currency','unitsLoaded',coalesce((p_data->'data'->>'unitsLoaded')::boolean,false),
   'roomTypes',coalesce((select jsonb_agg(jsonb_build_object('id',r->'id','name',r->>'name','qty',r->'qty',
     'units',coalesce((select jsonb_agg(jsonb_build_object('id',u->'id','name',u->>'name')) from jsonb_array_elements(coalesce(r->'units','[]'))u),'[]'::jsonb)))
     from jsonb_array_elements(coalesce(p_data->'data'->'roomTypes','[]'))r),'[]'::jsonb)) into metadata;
  insert into omg_private.beds24_property_metadata values(p_property,c.vault_id,c.beds_property_id,metadata,stamp+interval '5 minutes')
   on conflict(property_id) do update set account_id=excluded.account_id,beds_property_id=excluded.beds_property_id,data=excluded.data,expires_at=excluded.expires_at;
  return jsonb_build_object('ok',true);
 end if;
 insert into omg_private.beds24_api_budgets(account_id) values(c.vault_id) on conflict do nothing;
 select * into s from omg_private.beds24_api_budgets where account_id=c.vault_id for update;
 stamp:=clock_timestamp();
 if p_action='acquire' then
  v_feature:=p_data->>'feature';v_endpoint:=p_data->>'endpoint';v_method:=p_data->>'method';v_priority:=(p_data->>'priority')::int;
  if v_feature not in('online','automatic_message','iot_pin','pin_calendar','rates','web_checkin','booking_reconciliation','arrivals','room_import')
   or v_endpoint !~ '^/[a-zA-Z/]+$' or length(v_endpoint)>80 or v_method not in('GET','POST','PATCH','DELETE') or v_priority not between 0 and 2
   or v_feature is null or v_endpoint is null or v_method is null or v_priority is null then raise exception '요청 분류가 올바르지 않습니다.';end if;
  if s.lease is not null and s.leased_until<=stamp then
   -- A worker may have died after a request reached Beds24. Do not assume the
   -- last recorded balance is still available; wait for that window to end.
   s.blocked_until:=greatest(s.blocked_until,s.reset_at,stamp+interval '30 seconds');s.lease:=null;s.leased_until:=null;
   update omg_private.beds24_api_budgets set blocked_until=s.blocked_until,lease=null,leased_until=null where account_id=c.vault_id;
  end if;
  select greatest(s.blocked_until,next_at) into retry from omg_private.online_sync_state where scope='account:'||c.vault_id;
  retry:=greatest(retry,s.blocked_until);
  if retry>stamp then return jsonb_build_object('skip',true,'reason','limit','retry_at',retry);end if;
  if s.leased_until>stamp then return jsonb_build_object('skip',true,'reason','busy','retry_at',stamp+interval '0.3 seconds');end if;
  if s.reset_at is null or s.reset_at<=stamp then s.remaining:=null;s.reset_at:=null;end if;
  reserve:=case v_priority when 0 then 0 when 1 then 15 else 35 end;
  select cost into amount from omg_private.beds24_api_costs where account_id=c.vault_id and endpoint=v_endpoint and method=v_method and updated_at>stamp-interval '1 day';
  amount:=greatest(1,least(50,coalesce(amount,case when v_endpoint like '/inventory/%' then 10 else 5 end)));
  if s.remaining is not null and s.remaining<amount+reserve then return jsonb_build_object('skip',true,'reason','budget','retry_at',s.reset_at);end if;
  if v_priority>0 and exists(
   select 1 from omg_private.auto_message_deliveries d join omg_private.online_connections conn on conn.property_id=d.property_id
    join omg_private.auto_message_rules r on r.id=d.rule_id
   where conn.vault_id=c.vault_id and r.enabled and d.status in('waiting','preparing','sending') and d.due_at<=stamp
    and (d.status<>'waiting' or d.next_at<=stamp+interval '10 seconds')) then
   return jsonb_build_object('skip',true,'reason','priority','retry_at',stamp+interval '30 seconds');
  end if;
  if v_priority>0 and s.pace_at>stamp then return jsonb_build_object('skip',true,'reason','pace','retry_at',s.pace_at);end if;
  update omg_private.beds24_api_budgets set lease=gen_random_uuid(),leased_until=stamp+interval '30 seconds',
   remaining=s.remaining,reset_at=s.reset_at,property_id=p_property,feature=v_feature,endpoint=v_endpoint,method=v_method,
   priority=v_priority,estimated_cost=amount,updated_at=stamp where account_id=c.vault_id returning * into s;
  return jsonb_build_object('lease',s.lease);
 elsif p_action='record' then
  if s.lease is null or s.lease is distinct from (p_data->>'lease')::uuid or s.property_id<>p_property then return jsonb_build_object('ignored',true);end if;
  response_status:=coalesce((p_data->>'status')::int,0);measured:=(p_data->>'cost')::numeric;
  if measured<0 or measured>100000 or response_status not between 0 and 599 then raise exception '사용량 정보가 올바르지 않습니다.';end if;
  if p_data->>'reset_seconds' is not null then reset_time:=stamp+make_interval(secs=>greatest(1,least(3600,(p_data->>'reset_seconds')::int)));
  else reset_time:=coalesce(s.reset_at,stamp+interval '302 seconds');end if;
  if measured is not null then
   insert into omg_private.beds24_api_costs values(c.vault_id,s.endpoint,s.method,measured,stamp)
   on conflict(account_id,endpoint,method) do update set cost=case when omg_private.beds24_api_costs.updated_at<stamp-interval '1 day' then excluded.cost else greatest(omg_private.beds24_api_costs.cost,excluded.cost) end,updated_at=stamp;
  end if;
  insert into omg_private.beds24_api_usage values(c.vault_id,p_property,date_trunc('hour',stamp),s.feature,s.endpoint,s.method,response_status,1,coalesce(measured,0),case when measured is null then 0 else 1 end)
   on conflict(account_id,property_id,hour,feature,endpoint,method,status) do update set requests=omg_private.beds24_api_usage.requests+1,
    credits=omg_private.beds24_api_usage.credits+excluded.credits,measured_requests=omg_private.beds24_api_usage.measured_requests+excluded.measured_requests;
  amount:=greatest(0,coalesce((p_data->>'remaining')::numeric,coalesce(s.remaining,100)-coalesce(measured,s.estimated_cost,5)));
  retry:=case when response_status=429 then stamp+make_interval(secs=>greatest(2,least(3600,coalesce((p_data->>'cooldown_seconds')::int,302)))) when amount=0 then reset_time else null end;
  update omg_private.beds24_api_budgets set remaining=amount,reset_at=reset_time,blocked_until=greatest(blocked_until,retry),
   lease=null,leased_until=null,pace_at=stamp+interval '0.4 seconds',updated_at=stamp where account_id=c.vault_id;
  delete from omg_private.beds24_api_usage where hour<stamp-interval '30 days';
  delete from omg_private.beds24_property_metadata where expires_at<stamp-interval '1 day';
  return jsonb_build_object('ok',true);
 end if;
 raise exception '지원하지 않는 요청입니다.';
end$$;
revoke all on function omg_private.beds24_api_control(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function omg_private.beds24_api_control(text,uuid,jsonb) to service_role;

-- Preserve the deployed sync cache/authorization behavior while adding the
-- shared permit and telemetry operations to its existing service-only RPC.
do $$declare f text;begin
 select pg_get_functiondef('public.online_sync_control(text,uuid,jsonb)'::regprocedure) into f;
 if strpos(f,'omg_private.beds24_api_control')=0 then
  if strpos(f,' select * into c from omg_private.online_connections where property_id=p_property;')=0 then raise exception 'Missing sync control hook';end if;
  f:=replace(f,' select * into c from omg_private.online_connections where property_id=p_property;',
   ' if p_action in(''acquire'',''record'',''metadata_get'',''metadata_set'') then return omg_private.beds24_api_control(p_action,p_property,p_data);end if;'
   ||E'\n select * into c from omg_private.online_connections where property_id=p_property;');
  execute f;
 end if;
end$$;

-- This transition is used only after an unattempted request or an explicit
-- HTTP 429 rejection. Network failures after POST never reach this RPC.
create or replace function public.beds24_defer_work(p_kind text,p_property uuid,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare d omg_private.auto_message_deliveries%rowtype;j omg_private.iot_jobs%rowtype;pc omg_private.pin_calendar_outbox%rowtype;retry timestamptz;
 reason text:='Beds24 요청 대기 · 제한 해제 후 자동으로 다시 시도합니다.';
begin
 retry:=greatest(now()+interval '15 seconds',least(now()+interval '1 hour',coalesce((p_data->>'retry_at')::timestamptz,now()+interval '1 minute')));
 if p_kind='message' then
  select * into d from omg_private.auto_message_deliveries where id=(p_data->>'id')::uuid and property_id=p_property for update;
  if not found or d.lease is null or d.lease is distinct from (p_data->>'lease')::uuid or d.status not in('preparing','sending') then return jsonb_build_object('skip',true);end if;
  update omg_private.pin_delivery_events set status='failed',error='Beds24 요청 대기 · 전송하지 않음',updated_at=now() where id=d.pin_event_id and status='sending';
  update omg_private.auto_message_deliveries set status='waiting',next_at=retry,lease=null,leased_until=null,pin_event_id=null,
   attempts=greatest(0,attempts-1),provider_wait_started_at=coalesce(provider_wait_started_at,now()),error=reason,updated_at=now() where id=d.id;
 elsif p_kind='pin_calendar' then
  select * into pc from omg_private.pin_calendar_outbox where property_id=p_property and booking_id=(p_data->>'booking_id')::bigint for update;
  if not found or pc.lease is null or pc.lease is distinct from (p_data->>'lease')::uuid then return jsonb_build_object('skip',true);end if;
  update omg_private.pin_calendar_outbox set status='pending',next_at=retry,lease=null,leased_until=null,attempts=greatest(0,attempts-1),error=reason,updated_at=now() where property_id=p_property and booking_id=pc.booking_id;
 elsif p_kind='iot' then
  select * into j from omg_private.iot_jobs where id=(p_data->>'id')::uuid and property_id=p_property for update;
  if not found or j.lease is null or j.lease is distinct from (p_data->>'lease')::uuid or j.status<>'working' then return jsonb_build_object('skip',true);end if;
  update omg_private.iot_jobs set status='waiting',next_at=retry,lease=null,leased_until=null,attempt=greatest(0,attempt-1),error=reason,updated_at=now() where id=j.id;
 else raise exception '지원하지 않는 요청입니다.';end if;
 return jsonb_build_object('ok',true,'retry_at',retry);
end$$;
revoke all on function public.beds24_defer_work(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.beds24_defer_work(text,uuid,jsonb) to service_role;
-- A rate refresh yields to guest delivery, then resumes after the shared wait.
do $$declare f text;old text:='update omg_private.rate_settings set lease=null,leased_until=null where property_id=p_property and lease=(p_data->>''lease'')::uuid;';begin
 select pg_get_functiondef('public.rate_control(text,uuid,jsonb,uuid)'::regprocedure) into f;
 if strpos(f,'p_data->>''retry_at''')=0 then
  if strpos(f,old)=0 then raise exception 'Missing rate release hook';end if;
  execute replace(f,old,'update omg_private.rate_settings set lease=null,leased_until=null,next_at=case when p_data->>''retry_at'' is not null then greatest(now()+interval ''30 seconds'',least(now()+interval ''1 hour'',(p_data->>''retry_at'')::timestamptz)) else next_at end where property_id=p_property and lease=(p_data->>''lease'')::uuid;');
 end if;
end$$;
-- A temporary shared API wait is visible in the delivery log, without creating
-- a new red failure popup on each retry.
do $$declare f text;begin
 select pg_get_functiondef('omg_private.auto_message_notice_trigger()'::regprocedure) into f;
 if strpos(f,'Beds24 요청 대기')=0 then
  if strpos(f,E'begin\n')=0 then raise exception 'Missing notice trigger hook';end if;
  execute replace(f,E'begin\n',E'begin\n if new.status=''waiting'' and new.error like ''Beds24 요청 대기%'' and coalesce(new.provider_wait_started_at,now())>now()-interval ''15 minutes'' then return new;end if;\n');
 end if;
end$$;
-- Complete one automatic guest delivery per shared account before claiming
-- another, so competing workers do not repeatedly read the same prerequisites.
do $$declare f text;old text:='select * into j from omg_private.auto_message_deliveries where status=''waiting'' and next_at<=now() order by next_at,created_at for update skip locked limit 1;';begin
 select pg_get_functiondef('omg_private.auto_message_internal(text,jsonb)'::regprocedure) into f;
 if strpos(f,'beds24_delivery_claim')=0 then
  if strpos(f,old)=0 then raise exception 'Missing automatic message claim hook';end if;
  f:=replace(f,'perform omg_private.auto_message_scan();','if not pg_try_advisory_xact_lock(hashtextextended(''beds24_delivery_claim'',0)) then return jsonb_build_object(''empty'',true);end if; perform omg_private.auto_message_scan();');
  f:=replace(f,old,'select d.* into j from omg_private.auto_message_deliveries d where d.status=''waiting'' and d.next_at<=now() and not exists(select 1 from omg_private.auto_message_deliveries busy join omg_private.online_connections bc on bc.property_id=busy.property_id join omg_private.online_connections dc on dc.property_id=d.property_id and dc.vault_id=bc.vault_id where busy.status in(''preparing'',''sending'')) order by d.next_at,d.created_at for update of d skip locked limit 1;');
  execute f;
 end if;
end$$;
commit;
