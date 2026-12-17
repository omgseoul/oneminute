-- Separate from OTA bookings, guest messages, locks and automatic delivery.
create table omg_private.pms_workspace (
 home uuid not null references public.properties(id) on delete cascade,
 branch uuid not null references public.properties(id) on delete cascade,
 revision bigint not null default 0, catalog jsonb not null default '[]',
 primary key(home,branch)
);
create table omg_private.pms_trial_stay (
 home uuid not null, branch uuid not null, id text not null, room_id uuid not null,
 arrival date not null, departure date not null, payload jsonb not null,
 primary key(home,branch,id), foreign key(home,branch) references omg_private.pms_workspace on delete cascade,
 check (departure>arrival)
);
create table omg_private.pms_change (
 home uuid not null, branch uuid not null, revision bigint not null, actor uuid not null,
 changed_at timestamptz not null default now(), summary text not null,
 primary key(home,branch,revision),foreign key(home,branch) references omg_private.pms_workspace on delete cascade
);
alter table omg_private.pms_workspace enable row level security;
alter table omg_private.pms_trial_stay enable row level security;
alter table omg_private.pms_change enable row level security;
revoke all on omg_private.pms_workspace,omg_private.pms_trial_stay,omg_private.pms_change from public,anon,authenticated;

create function public.pms_trial(p_access_token uuid,p_branch uuid,p_revision bigint default null,p_data jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare h uuid; actor_id uuid; v bigint; c jsonb; stays jsonb; t jsonb; r jsonb; b jsonb;
 ids uuid[]:='{}'; labels text[]:='{}'; types text[]:='{}'; tid uuid[]:='{}'; room_key uuid;
begin
 select s.property_id,s.owner_id into h,actor_id from public.owner_sessions s join public.owners o on o.id=s.owner_id
 where s.login_token_hash=omg_private.token_hash(p_access_token) and s.token_expires_at>clock_timestamp() and o.active;
 if h is null or p_branch is null or (h<>p_branch and not exists(
 select 1 from public.property_share_requests a where a.requester_property_id=h and a.target_property_id=p_branch
 and a.status='approved' and cardinality(a.requested_permissions)>0)) then
 return jsonb_build_object('ok',false,'code','denied'); end if;
 if p_data is null then
  return jsonb_build_object('ok',true,'workspace',(select jsonb_build_object('revision',w.revision,'catalog',w.catalog,
  'stays',coalesce((select jsonb_agg(s.payload order by s.id) from omg_private.pms_trial_stay s where s.home=h and s.branch=p_branch),'[]'),
  'history',coalesce((select jsonb_agg(x order by x.revision desc) from
   (select revision,changed_at,summary from omg_private.pms_change where home=h and branch=p_branch order by revision desc limit 30)x),'[]'))
  from omg_private.pms_workspace w where w.home=h and w.branch=p_branch));
 end if;
 c:=p_data->'catalog'; stays:=p_data->'stays';
 if jsonb_typeof(c) is distinct from 'array' or jsonb_typeof(stays) is distinct from 'array'
 or octet_length(p_data::text)>2000000 or jsonb_array_length(c) not between 1 and 100 then raise exception 'invalid catalog'; end if;
 for t in select value from jsonb_array_elements(c) loop
  if (t->>'id')::uuid is null or (t->>'id')::uuid=any(tid) or coalesce(length(btrim(t->>'name')),0) not between 1 and 40
   or lower(btrim(t->>'name'))=any(types) or coalesce((t->>'capacity')::int,0) not between 1 and 100
   or coalesce((t->>'price')::int,-1) not between 0 and 999999999
   or coalesce(jsonb_array_length(t->'rooms'),0) not between 1 and 500 then raise exception 'invalid type'; end if;
  if jsonb_typeof(t->'name')<>'string' or jsonb_typeof(t->'price')<>'number' or jsonb_typeof(t->'capacity')<>'number' then raise exception 'invalid fields';end if;
  for r in select value from jsonb_array_elements(t->'rules') loop
   if (r->>'from')::date is null or (r->>'to')::date is null or (r->>'from')::date>(r->>'to')::date
    or coalesce((r->>'percent')::int,0) not between 1 and 1000 or coalesce((r->>'min')::int,0) not between 1 and 365
    or coalesce((r->>'max')::int,0) not between (r->>'min')::int and 365
    or coalesce(r->>'sale','') not in ('open','closed','noin','noout') then raise exception 'invalid rate';end if;
  end loop;
  types:=array_append(types,lower(btrim(t->>'name'))); tid:=array_append(tid,(t->>'id')::uuid);
  for r in select value from jsonb_array_elements(t->'rooms') loop
   room_key:=(r->>'id')::uuid;
   if jsonb_typeof(r->'label')<>'string' or room_key is null or room_key=any(ids) or coalesce(r->>'label','') !~ '^[가-힣a-zA-Z0-9_-]{1,20}$'
    or lower(r->>'label')=any(labels) then raise exception 'invalid room';end if;
   ids:=array_append(ids,room_key); labels:=array_append(labels,lower(r->>'label'));
  end loop;
 end loop;
 if cardinality(ids)>500 or jsonb_array_length(stays)>3000 then raise exception 'limit'; end if;
 insert into omg_private.pms_workspace(home,branch) values(h,p_branch) on conflict do nothing;
 select revision into v from omg_private.pms_workspace where home=h and branch=p_branch for update;
 if v is distinct from p_revision then raise exception 'conflict' using errcode='P0099'; end if;
 for b in select value from jsonb_array_elements(stays) loop
  if jsonb_typeof(b->'in')<>'number' or jsonb_typeof(b->'out')<>'number' or jsonb_typeof(b->'price')<>'number'
   or jsonb_typeof(b->'name')<>'string' or coalesce(b->>'id','') !~ '^new-[0-9a-f-]{36}$' or not coalesce((b->>'roomId')::uuid=any(ids),false)
   or coalesce(length(btrim(b->>'name')),0) not between 1 and 60 or coalesce(b->>'channel','') not in ('direct','booking','airbnb','agoda')
   or coalesce((b->>'price')::int,-1) not between 0 and 999999999 or jsonb_typeof(b->'statuses') is distinct from 'array'
   or not (b->'statuses' <@ '["Checkin","Checkout","Cleaning","Pinsent","VIP"]'::jsonb)
   or (b->>'in')::bigint%86400000<>0 or (b->>'out')::bigint%86400000<>0
   or (b->>'in')::bigint<0 or (b->>'out')::bigint>4102444800000 then raise exception 'invalid stay';end if;
  insert into omg_private.pms_trial_stay values(h,p_branch,b->>'id',(b->>'roomId')::uuid,
    date '1970-01-01'+((b->>'in')::bigint/86400000)::int,date '1970-01-01'+((b->>'out')::bigint/86400000)::int,b)
  on conflict(home,branch,id) do update set room_id=excluded.room_id,arrival=excluded.arrival,departure=excluded.departure,payload=excluded.payload
  where pms_trial_stay.payload<>excluded.payload;
 end loop;
 delete from omg_private.pms_trial_stay s where s.home=h and s.branch=p_branch
 and not exists(select 1 from jsonb_array_elements(stays) x where x->>'id'=s.id);
 if exists(with events as (
 select room_id,arrival d,1 delta from omg_private.pms_trial_stay where home=h and branch=p_branch union all
 select room_id,departure,-1 from omg_private.pms_trial_stay where home=h and branch=p_branch)
 select 1 from (select sum(delta) over(partition by room_id order by d) n from events)x where n>3) then raise exception 'overlap';end if;
 update omg_private.pms_workspace set catalog=c,revision=v+1 where home=h and branch=p_branch;
 insert into omg_private.pms_change(home,branch,revision,actor,summary) values(h,p_branch,v+1,actor_id,left(coalesce(p_data->>'summary','변경'),100));
 return jsonb_build_object('ok',true,'revision',v+1);
exception when sqlstate 'P0099' then return jsonb_build_object('ok',false,'code','conflict');
end $$;
revoke all on function public.pms_trial(uuid,uuid,bigint,jsonb) from public;
grant execute on function public.pms_trial(uuid,uuid,bigint,jsonb) to anon,authenticated;
