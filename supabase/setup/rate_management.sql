begin;
create table if not exists omg_private.rate_settings(property_id uuid primary key references public.properties(id) on delete cascade, config jsonb not null default '{}', rooms jsonb not null default '[]', currency text, revision bigint not null default 0, next_at timestamptz not null default now(), lease uuid, leased_until timestamptz, updated_at timestamptz not null default now());
create table if not exists omg_private.rate_days(property_id uuid references public.properties(id) on delete cascade, room_id bigint, day date, data jsonb not null, managed_multiplier numeric, updated_at timestamptz not null default now(), primary key(property_id,room_id,day));
create table if not exists omg_private.rate_snapshots(property_id uuid references public.properties(id) on delete cascade,room_id bigint,day date,observed_on date,booked integer,available integer,primary key(property_id,room_id,day,observed_on));
create table if not exists omg_private.rate_changes(id uuid primary key default gen_random_uuid(),property_id uuid references public.properties(id) on delete cascade, actor text,kind text not null,status text not null default 'preview',revision bigint, payload jsonb not null,previous jsonb not null,detail jsonb not null default '{}',error text,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
create index if not exists rate_changes_property on omg_private.rate_changes(property_id,created_at desc);
alter table omg_private.rate_settings enable row level security;alter table omg_private.rate_days enable row level security;alter table omg_private.rate_snapshots enable row level security;alter table omg_private.rate_changes enable row level security;
revoke all on omg_private.rate_settings,omg_private.rate_days,omg_private.rate_snapshots,omg_private.rate_changes from public,anon,authenticated;
create or replace function public.rate_control(p_action text,p_property uuid default null,p_data jsonb default '{}',p_token uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare a jsonb;s omg_private.rate_settings%rowtype;j omg_private.rate_changes%rowtype;v jsonb;d jsonb;observed date;begin
 if p_action='auth' then
  a:=omg_private.guest_actor(p_token);
  if a is null or a->>'kind'<>'owner' or p_property is null or not coalesce(omg_private.can_manage_shared_property(p_token,p_property,'property_settings'),false) or not coalesce(omg_private.can_manage_shared_property(p_token,p_property,'messages'),false) then raise exception '이 지점의 요금 관리 권한이 없습니다.';end if;
  return a;
 end if;
 if p_action='due' then
  select * into s from omg_private.rate_settings where config->>'mode' in ('auto','recommend') and jsonb_array_length(coalesce(config->'roomIds','[]'))>0 and next_at<=now() and coalesce(leased_until,'-infinity')<now() order by next_at limit 1 for update skip locked;
  if not found then return null;end if;
  update omg_private.rate_settings set lease=gen_random_uuid(),leased_until=now()+interval '15 minutes',next_at=now()+interval '6 hours' where property_id=s.property_id returning * into s;return to_jsonb(s);
 end if;
 insert into omg_private.rate_settings(property_id) values(p_property) on conflict do nothing;
 select * into s from omg_private.rate_settings where property_id=p_property;
 if p_action='get' then
  return jsonb_build_object('ok',true,'config',s.config,'revision',s.revision,'rooms',s.rooms,'currency',s.currency,'days',(select coalesce(jsonb_agg(data||jsonb_build_object('managed_multiplier',managed_multiplier) order by day,room_id),'[]') from omg_private.rate_days where property_id=p_property and day between (p_data->>'from')::date and (p_data->>'to')::date),'history',(select coalesce(jsonb_agg(to_jsonb(x) order by created_at desc),'[]') from (select id,kind,status,error,detail,created_at,updated_at from omg_private.rate_changes where property_id=p_property order by created_at desc limit 60)x),'comparisons',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select day,room_id,observed_on,booked,available from omg_private.rate_snapshots where property_id=p_property and ((observed_on=((now() at time zone 'Asia/Seoul')::date-interval '1 year')::date and day between ((p_data->>'from')::date-interval '1 year')::date and ((p_data->>'to')::date-interval '1 year')::date) or (observed_on=((now() at time zone 'Asia/Seoul')::date-interval '1 month')::date and day between ((p_data->>'from')::date-interval '1 month')::date and ((p_data->>'to')::date-interval '1 month')::date)))x));
 elsif p_action='save' then
  perform pg_advisory_xact_lock(hashtextextended(p_property::text,721));
  if exists(select 1 from omg_private.rate_changes where property_id=p_property and status in('sending','uncertain')) then raise exception '요금 반영 중입니다. 완료 후 설정을 변경해주세요.';end if;
  update omg_private.rate_settings set config=p_data->'config',revision=revision+1,updated_at=now(),next_at=now() where property_id=p_property and revision=(p_data->>'revision')::bigint returning * into s;
  if not found then raise exception '다른 화면에서 설정이 변경되었습니다. 새로고침 후 다시 저장해주세요.';end if;
  return jsonb_build_object('ok',true,'revision',s.revision);
 elsif p_action='cache' then
  update omg_private.rate_settings set rooms=p_data->'rooms',currency=p_data->>'currency' where property_id=p_property;
  observed:=(now() at time zone 'Asia/Seoul')::date;
  insert into omg_private.rate_days(property_id,room_id,day,data,updated_at)
   select p_property,(x->>'room_id')::bigint,(x->>'date')::date,x||jsonb_build_object('updated_at',now()),now() from jsonb_array_elements(p_data->'days')x
   on conflict(property_id,room_id,day) do update set data=excluded.data,updated_at=excluded.updated_at;
  insert into omg_private.rate_snapshots(property_id,room_id,day,observed_on,booked,available)
   select p_property,(x->>'room_id')::bigint,(x->>'date')::date,observed,(x->>'booked')::int,(x->>'available')::int from jsonb_array_elements(p_data->'days')x
   on conflict(property_id,room_id,day,observed_on) do update set booked=excluded.booked,available=excluded.available;
 elsif p_action='prepare' then
  insert into omg_private.rate_changes(property_id,actor,kind,revision,payload,previous,detail) values(p_property,p_data->>'actor',p_data->>'kind',s.revision,p_data->'payload',p_data->'previous',p_data->'detail') returning * into j;return to_jsonb(j);
 elsif p_action='job' then
  select * into j from omg_private.rate_changes where property_id=p_property and id=(p_data->>'id')::uuid; if not found then raise exception '변경 내역을 찾을 수 없습니다.';end if;return to_jsonb(j);
 elsif p_action='claim' then
  perform pg_advisory_xact_lock(hashtextextended(p_property::text,721));
  if exists(select 1 from omg_private.rate_changes where property_id=p_property and status in('sending','uncertain')) then raise exception '다른 요금 변경이 진행 중입니다. 이력을 확인해주세요.';end if;
  update omg_private.rate_changes set status='sending',updated_at=now() where property_id=p_property and id=(p_data->>'id')::uuid and status='preview' and created_at>now()-interval '10 minutes' and revision=s.revision returning * into j;
  if not found then raise exception '미리보기가 만료되었거나 이미 처리되었습니다. 다시 확인해주세요.';end if;return to_jsonb(j);
 elsif p_action='finish' then
  if p_data->>'status' not in ('applied','failed','uncertain','conflict') then raise exception '잘못된 처리 상태';end if;
  update omg_private.rate_changes set status=p_data->>'status',error=left(p_data->>'error',500),updated_at=now() where property_id=p_property and id=(p_data->>'id')::uuid and status in('sending','uncertain');

  if p_data->>'status'='applied' then
   select * into j from omg_private.rate_changes where property_id=p_property and id=(p_data->>'id')::uuid;
   for v in select value from jsonb_array_elements(j.payload) loop for d in select value from jsonb_array_elements(v->'calendar') loop
    if d ? 'multiplier' then update omg_private.rate_days set managed_multiplier=(d->>'multiplier')::numeric*100 where property_id=p_property and room_id=(v->>'roomId')::bigint and day=(d->>'from')::date;end if;
   end loop;end loop;
  end if;
 elsif p_action='release' then
  update omg_private.rate_settings set lease=null,leased_until=null where property_id=p_property and lease=(p_data->>'lease')::uuid;
 else raise exception '지원하지 않는 요금 요청입니다.';
 end if;return jsonb_build_object('ok',true);
end $$;
revoke all on function public.rate_control(text,uuid,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.rate_control(text,uuid,jsonb,uuid) to service_role;
commit;
