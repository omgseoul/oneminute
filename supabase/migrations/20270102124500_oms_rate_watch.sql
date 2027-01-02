-- Separate from the period selector. No existing property opts in on migration.
create table if not exists omg_private.rate_watch (
 property_id uuid primary key references public.properties(id) on delete cascade,
 options jsonb not null default '{}', actor text, version bigint not null default 0,
 generation bigint not null default 0, due_at timestamptz, lease uuid, lease_until timestamptz,
 report jsonb not null default '{}', checked_at timestamptz, last_error text,
 last_daily date, nightly jsonb not null default '{}'
);
alter table omg_private.rate_watch enable row level security;
revoke all on omg_private.rate_watch from public,anon,authenticated;
create table if not exists omg_private.rate_watch_loss (
 property_id uuid references omg_private.rate_watch on delete cascade, occurred timestamptz default clock_timestamp(),
 arrival date,departure date,booked_at timestamptz
);
create index if not exists rate_watch_loss_time on omg_private.rate_watch_loss(property_id,occurred);
alter table omg_private.rate_watch_loss enable row level security;
revoke all on omg_private.rate_watch_loss from public,anon,authenticated;

-- Queue once per meaningful inventory change. Re-reading a booking is not a sale.
create or replace function omg_private.mark_rate_watch() returns trigger language plpgsql
security definer set search_path='' as $$
declare p uuid:=coalesce(new.property_id,old.property_id);begin
 if tg_op='UPDATE' and (new.status,new.arrival,new.departure,new.data->>'roomId',new.booked_at)
  is not distinct from (old.status,old.arrival,old.departure,old.data->>'roomId',old.booked_at) then return null;end if;
 update omg_private.rate_watch set generation=generation+1,due_at=now()
 where property_id=p and (options->>'mode' in ('watch','auto') or (lease_until>now() and options?'daily'));
 if found and tg_op<>'INSERT' and old.status in ('new','confirmed') and
   (tg_op='DELETE' or new.status not in ('new','confirmed') or (old.arrival,old.departure) is distinct from (new.arrival,new.departure)) then
   insert into omg_private.rate_watch_loss(property_id,arrival,departure,booked_at) values(p,old.arrival,old.departure,old.booked_at);
 end if;
 return null;
exception when others then
 -- Demand analysis must never prevent an upstream booking or cancellation from being saved.
 raise warning 'rate_watch trigger deferred (%)',sqlstate;
 return null;
end $$;
revoke all on function omg_private.mark_rate_watch() from public,anon,authenticated;
create or replace trigger rate_watch_dirty after insert or update or delete on omg_private.online_bookings
 for each row execute function omg_private.mark_rate_watch();

-- Only the existing owner-authenticated Beds24 handler and its internal worker call this RPC.
create or replace function public.oms_rate_watch(p_action text,p_property uuid default null,p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 w omg_private.rate_watch%rowtype; s omg_private.rate_settings%rowtype;
 kst date:=(now() at time zone 'Asia/Seoul')::date; payload jsonb; daily boolean;
begin
 if p_action='claim' then
  select * into w from omg_private.rate_watch where (p_property is null or property_id=p_property)
   and coalesce(lease_until,'-infinity')<now() and due_at<=now()
   and (options->>'mode' in ('watch','auto') or options->'daily'->>'to'>=kst::text)
   order by due_at limit 1 for update skip locked;
  if not found then return null;end if;
  select * into strict s from omg_private.rate_settings where property_id=w.property_id;
  update omg_private.rate_watch set lease=gen_random_uuid(),lease_until=now()+interval '5 minutes'
    where property_id=w.property_id returning * into w;
  daily:=coalesce(w.options->'daily'->>'from'<=kst::text and w.options->'daily'->>'to'>=kst::text
    and (now() at time zone 'Asia/Seoul')::time>='09:00' and w.last_daily is distinct from kst,false);
  return jsonb_build_object('property',w.property_id,'lease',w.lease,'generation',w.generation,'version',w.version,
    'options',w.options,'config',s.config,'rooms',s.rooms,'revision',s.revision,'today',kst,'daily',daily);
 end if;
 if p_property is null then raise exception '지점을 확인해주세요.';end if;
 if p_action='save' then
   perform pg_advisory_xact_lock(hashtextextended(p_property::text,721));
   select * into strict s from omg_private.rate_settings where property_id=p_property;
   if s.revision is distinct from (p_data->>'revision')::bigint then raise exception '요금 설정을 새로고침하세요.';end if;
   if s.config->>'mode'='auto' and (p_data->'options'->>'mode'='auto' or p_data->'options'->'daily'->>'to'>=kst::text)
      then raise exception '기존 자동 배율을 먼저 중지해주세요.';end if;
   if exists(select 1 from omg_private.rate_changes where property_id=p_property and status='sending') then raise exception '요금 전송 후 다시 시도해주세요.';end if;
   insert into omg_private.rate_watch(property_id) values(p_property) on conflict do nothing;
   update omg_private.rate_watch set version=version+1,options=p_data->'options',actor=p_data->>'actor',
     due_at=now(),lease=null,lease_until=null,last_error=null,report='{}',checked_at=null
    where property_id=p_property and version=(p_data->>'version')::bigint;
   if not found then raise exception '감시 설정이 변경되었습니다. 다시 조회해주세요.';end if;
   return jsonb_build_object('ok',true);
 end if;
 select * into w from omg_private.rate_watch where property_id=p_property;
 if p_action='get' then
  return jsonb_build_object('ok',true,'options',coalesce(w.options,'{}'),'version',coalesce(w.version,0),
   'checked',w.checked_at,'error',w.last_error,'report',coalesce(w.report,'{}'),'lastDaily',w.last_daily,'nightly',w.nightly);
 end if;
 if w.lease is null or w.lease is distinct from (p_data->>'lease')::uuid then raise exception '감시 설정을 다시 확인합니다.';end if;
 if p_action='finish' then
  delete from omg_private.rate_watch_loss where property_id=p_property and occurred<now()-interval '7 days';
  update omg_private.rate_watch set lease=null,lease_until=null,checked_at=now(),
   last_error=left(p_data->>'error',200),report=coalesce(p_data->'report',report),
   nightly=coalesce(p_data->'nightly',nightly),last_daily=case when p_data?'nightly' then kst else last_daily end,
   due_at=case when generation<>(p_data->>'generation')::bigint then now()
    when p_data->>'error' is not null then now()+interval '15 minutes'
    else least(now()+interval '6 hours',case when options->'daily'->>'to'>=kst::text then
     ((kst+case when (now() at time zone 'Asia/Seoul')::time>='09:00' then 1 else 0 end)+time '09:00') at time zone 'Asia/Seoul' end) end
    where property_id=p_property and lease=w.lease;
  return jsonb_build_object('ok',true);
 end if;
 if w.generation is distinct from (p_data->>'generation')::bigint or w.lease_until<now()
    or not exists(select 1 from omg_private.rate_settings where property_id=p_property and revision=(p_data->>'revision')::bigint)
    then raise exception '새 예약 또는 설정 변경으로 다시 계산합니다.';end if;
 if p_action='data' then
  -- Rank reservation groups locally, returning no guest names, contact details or booking references.
  select coalesce(jsonb_agg(to_jsonb(x)),'[]') into payload from (
   select b.arrival a,b.departure d,b.booked_at t,b.data->>'roomId' r,
    dense_rank() over(order by coalesce(case when (b.data->>'masterId') ~ '^[1-9][0-9]*$' then 'master:'||(b.data->>'masterId') end,nullif(b.data->>'apiReference',''),b.booked_at::text,b.id::text)) g
   from omg_private.online_bookings b where b.property_id=p_property and b.status in ('new','confirmed')
    and b.departure>kst-63 and b.arrival<b.departure and b.booked_at is not null
  ) x;
  return jsonb_build_object('sales',payload,
   'losses',(select coalesce(jsonb_agg(jsonb_build_object('a',arrival,'d',departure,'t',occurred,'booked',booked_at)),'[]') from omg_private.rate_watch_loss
    where property_id=p_property and occurred>=now()-interval '7 days'),
   'through',(select max(day) from omg_private.rate_days where property_id=p_property and not coalesce((data->>'closed')::boolean,false)),
   'peers',(select coalesce(jsonb_agg(distinct z->>'date'),'[]') from omg_private.rate_watch other
     cross join lateral jsonb_array_elements(other.report->'signals') z
     where other.property_id<>p_property and w.actor=other.actor and w.actor is not null
     and other.options->>'cross'='true' and w.options->>'cross'='true' and other.options->>'mode' in ('watch','auto')
     and other.checked_at>now()-interval '6 hours' and other.last_error is null and z->>'strong'='true'),
   'previous',(select coalesce(jsonb_agg(jsonb_build_object('at',h.updated_at,'items',h.detail->'steps') order by h.updated_at desc),'[]')
    from omg_private.rate_changes h where h.property_id=p_property and h.kind='surge' and h.status='applied' and h.detail->>'to'>=kst::text));
 end if;
 if p_action='guard' then return jsonb_build_object('ok',true);end if;
 raise exception '감시 요청을 확인해주세요.';
end $$;
revoke all on function public.oms_rate_watch(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.oms_rate_watch(text,uuid,jsonb) to service_role;
notify pgrst,'reload schema';
