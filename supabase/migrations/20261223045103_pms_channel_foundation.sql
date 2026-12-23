begin;
-- Additive preparation data only. No trigger or write to the operational Beds24 tables.
create table omg_private.pms_entity (
 id uuid primary key default gen_random_uuid(),
 property_id uuid not null references public.properties(id) on delete cascade,
 kind text not null check(kind in ('room_type','unit','rate_plan','booking')),
 data jsonb not null default '{}' check(jsonb_typeof(data)='object'),
 observed_at timestamptz,
 prepared_at timestamptz not null default now(),
 unique(property_id,id,kind)
);
create table omg_private.pms_external_id (
 property_id uuid not null,
 provider text not null check(provider in ('beds24','channex')),
 provider_property_id text not null check(length(provider_property_id)>0),
 kind text not null,
 external_id text not null check(length(external_id)>0),
 entity_id uuid not null,
 present boolean not null default true,
 primary key(property_id,provider,provider_property_id,kind,external_id),
 foreign key(property_id,entity_id,kind) references omg_private.pms_entity(property_id,id,kind) on delete cascade
);
create index pms_external_id_entity on omg_private.pms_external_id(property_id,entity_id,kind);
create table omg_private.pms_rate_observation (
 property_id uuid not null references public.properties(id) on delete cascade,
 provider text not null check(provider in ('beds24','channex')),
 provider_property_id text not null,
 room_type_id uuid not null,
 kind text not null default 'room_type' check(kind='room_type'),
 day date not null,
 data jsonb not null,
 currency text,
 observed_at timestamptz not null,
 primary key(property_id,provider,provider_property_id,room_type_id,day),
 foreign key(property_id,room_type_id,kind) references omg_private.pms_entity(property_id,id,kind) on delete cascade
);
create index pms_rate_observation_room on omg_private.pms_rate_observation(property_id,room_type_id,kind);
create table omg_private.pms_channel_preparation (
 property_id uuid primary key references public.properties(id) on delete cascade,
 prepared_at timestamptz not null,
 report jsonb not null
);
alter table omg_private.pms_entity enable row level security;
alter table omg_private.pms_external_id enable row level security;
alter table omg_private.pms_rate_observation enable row level security;
alter table omg_private.pms_channel_preparation enable row level security;
revoke all on omg_private.pms_entity,omg_private.pms_external_id,omg_private.pms_rate_observation,omg_private.pms_channel_preparation from public,anon,authenticated;

-- Caller holds a per-property transaction lock. Site reference is NEVER an identity key.
create function omg_private.pms_prepare_entity(p_property uuid,p_source text,p_kind text,p_external text,p_data jsonb,p_observed timestamptz)
returns uuid language plpgsql set search_path='' as $$
declare entity uuid;
begin
 select entity_id into entity from omg_private.pms_external_id
 where property_id=p_property and provider='beds24' and provider_property_id=p_source and kind=p_kind and external_id=p_external;
 if entity is null then
  insert into omg_private.pms_entity(property_id,kind,data,observed_at) values(p_property,p_kind,p_data,p_observed) returning id into entity;
  insert into omg_private.pms_external_id(property_id,provider,provider_property_id,kind,external_id,entity_id)
  values(p_property,'beds24',p_source,p_kind,p_external,entity);
 else
  update omg_private.pms_entity set data=p_data,observed_at=p_observed,prepared_at=now() where id=entity and property_id=p_property;
  update omg_private.pms_external_id set present=true where property_id=p_property and provider='beds24' and provider_property_id=p_source and kind=p_kind and external_id=p_external;
 end if;
 return entity;
end $$;
revoke all on function omg_private.pms_prepare_entity(uuid,text,text,text,jsonb,timestamptz) from public,anon,authenticated;

create function omg_private.pms_prepare_beds24(p_property uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c record; inventory jsonb; r jsonb; u jsonb; b record; rid uuid; uid uuid; result jsonb; rooms jsonb; skipped integer;
begin
 if p_property is null then raise exception '지점이 필요합니다.'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pms-prepare:'||p_property::text,0));
 select beds_property_id::text as source,properties,synced_at into c from omg_private.online_connections where property_id=p_property;
 if c.source is null then raise exception 'Beds24 연결 정보를 먼저 확인해 주세요.'; end if;
 select value into inventory from jsonb_array_elements(c.properties) where value->>'id'=c.source;
 if inventory is null or jsonb_typeof(inventory->'roomTypes') is distinct from 'array' then raise exception '객실 정보가 없습니다. 숙소정보에서 Beds24 정보를 먼저 새로고침해 주세요.'; end if;
 -- Soft-retire missing source bindings; keep IDs for cancelled/deleted bookings and rollback.
 update omg_private.pms_external_id set present=false where property_id=p_property and provider='beds24';
 for r in select value from jsonb_array_elements(inventory->'roomTypes') loop
  if coalesce(r->>'id','') !~ '^[1-9][0-9]*$' then raise exception '객실 타입 ID를 확인해 주세요.'; end if;
  rid:=omg_private.pms_prepare_entity(p_property,c.source,'room_type',r->>'id',jsonb_build_object('name',r->>'name','quantity',r->'qty','category',r->>'roomType'),c.synced_at);
  for u in select value from jsonb_array_elements(coalesce(r->'units','[]')) loop
   if coalesce(u->>'id','') !~ '^[1-9][0-9]*$' then raise exception '객실 ID를 확인해 주세요.'; end if;
   -- Unit numbers are only unique within their Beds24 room type. Exclude name2 (may contain PINs).
   perform omg_private.pms_prepare_entity(p_property,c.source,'unit',(r->>'id')||':'||(u->>'id'),jsonb_build_object('name',u->>'name','room_type_id',rid),c.synced_at);
  end loop;
 end loop;
 for b in select * from omg_private.online_bookings where property_id=p_property and data->>'propertyId'=c.source loop
  select entity_id into rid from omg_private.pms_external_id where property_id=p_property and provider='beds24' and provider_property_id=c.source and kind='room_type' and external_id=b.data->>'roomId' and present;
  select entity_id into uid from omg_private.pms_external_id where property_id=p_property and provider='beds24' and provider_property_id=c.source and kind='unit' and external_id=(b.data->>'roomId')||':'||(b.data->>'unitId') and present;
  perform omg_private.pms_prepare_entity(p_property,c.source,'booking',b.id::text,
   jsonb_build_object('site_reference',nullif(btrim(b.data->>'apiReference'),''),'channel',b.channel,'source_channel',b.data->>'apiSource',
    'arrival',b.arrival,'departure',b.departure,'source_status',b.status,'room_type_id',rid,'unit_id',uid),b.updated_at);
 end loop;
 select count(*) into skipped from omg_private.online_bookings where property_id=p_property and (data->>'propertyId') is distinct from c.source;
 delete from omg_private.pms_rate_observation where property_id=p_property and provider='beds24';
 insert into omg_private.pms_rate_observation(property_id,provider,provider_property_id,room_type_id,day,data,currency,observed_at)
 select d.property_id,'beds24',c.source,e.entity_id,d.day,
  jsonb_build_object('prices',d.data->'prices','multiplier',d.data->'multiplier','available',d.data->'available','booked',d.data->'booked','closed',d.data->'closed'),s.currency,d.updated_at
 from omg_private.rate_days d join omg_private.pms_external_id e on e.property_id=d.property_id and e.provider='beds24' and e.provider_property_id=c.source and e.kind='room_type' and e.external_id=d.room_id::text and e.present
 left join omg_private.rate_settings s on s.property_id=d.property_id where d.property_id=p_property;
 select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'name',e.data->>'name','quantity',e.data->'quantity') order by e.data->>'name'),'[]') into rooms
 from omg_private.pms_entity e join omg_private.pms_external_id x on x.property_id=e.property_id and x.entity_id=e.id and x.kind=e.kind
 where e.property_id=p_property and x.provider='beds24' and x.present and e.kind='room_type';
 select jsonb_build_object(
  'ok',true,'mode','preparation_only','channex_connected',false,'outbound_enabled',false,'prepared_at',now(),'inventory_observed_at',c.synced_at,
  'source_property_id',c.source,'room_types',rooms,
  'counts',jsonb_build_object('room_types',count(*) filter(where e.kind='room_type'),'units',count(*) filter(where e.kind='unit'),'bookings',count(*) filter(where e.kind='booking')),
  'issues',jsonb_build_object('bookings_missing_site_reference',count(*) filter(where e.kind='booking' and e.data->>'site_reference' is null),
   'bookings_unmapped_room',count(*) filter(where e.kind='booking' and e.data->>'room_type_id' is null),
   'bookings_invalid_dates',count(*) filter(where e.kind='booking' and (e.data->>'arrival' is null or e.data->>'departure' is null or e.data->>'arrival'>=e.data->>'departure')),
   'bookings_wrong_or_missing_source',skipped),
  'rates',(select jsonb_build_object('rows',count(*),'first_day',min(day),'last_day',max(day),'oldest_observed_at',min(observed_at),
    'missing_currency',count(*) filter(where currency is null or currency !~ '^[A-Z]{3}$'),
    'missing_prices',count(*) filter(where data->'prices' is null or data->'prices' in ('null'::jsonb,'{}'::jsonb)),
    'unmapped_rows',(select count(*) from omg_private.rate_days where property_id=p_property)-count(*)) from omg_private.pms_rate_observation where property_id=p_property and provider='beds24')
 ) into result from omg_private.pms_entity e join omg_private.pms_external_id x on x.property_id=e.property_id and x.entity_id=e.id and x.kind=e.kind
 where e.property_id=p_property and x.provider='beds24' and x.present;
 insert into omg_private.pms_channel_preparation values(p_property,now(),result) on conflict(property_id) do update set prepared_at=excluded.prepared_at,report=excluded.report;
 return result;
end $$;
revoke all on function omg_private.pms_prepare_beds24(uuid) from public,anon,authenticated;
grant execute on function omg_private.pms_prepare_beds24(uuid) to service_role;

create function public.pms_channel_preparation(p_access_token uuid,p_property uuid,p_action text default 'read')
returns jsonb language plpgsql security definer set search_path='' as $$
declare a jsonb; result jsonb; source text;
begin
 a:=omg_private.guest_actor(p_access_token);
 if a is null or a->>'kind' is distinct from 'owner' or p_property is null
  or not coalesce(omg_private.can_manage_shared_property(p_access_token,p_property,'property_settings'),false)
  or not coalesce(omg_private.can_manage_shared_property(p_access_token,p_property,'messages'),false)
 then raise exception '이 지점의 숙소정보와 메시지 관리 권한이 필요합니다.'; end if;
 if p_action='prepare' then return omg_private.pms_prepare_beds24(p_property); end if;
 if p_action is distinct from 'read' then raise exception '지원하지 않는 요청입니다.'; end if;
 select report into result from omg_private.pms_channel_preparation where property_id=p_property;
 select beds_property_id::text into source from omg_private.online_connections where property_id=p_property;
 return coalesce(result,jsonb_build_object('ok',true,'mode','preparation_only','channex_connected',false,'outbound_enabled',false))
  ||jsonb_build_object('source_changed',result is not null and source is distinct from result->>'source_property_id');
end $$;
revoke all on function public.pms_channel_preparation(uuid,uuid,text) from public;
grant execute on function public.pms_channel_preparation(uuid,uuid,text) to anon,authenticated,service_role;
comment on table omg_private.pms_entity is 'Channel-neutral preparation snapshots, not authoritative inventory or a live booking ledger. Trial stays never imported.';
notify pgrst,'reload schema';
commit;
