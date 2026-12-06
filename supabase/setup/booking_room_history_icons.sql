-- Assignment times are OMS observation times, never guessed from bookingTime.
create table omg_private.booking_room_history (
 id bigint generated always as identity primary key,
 property_id uuid not null, booking_id bigint not null,
 room_id text, unit_id text, room_name text not null,
 observed_at timestamptz, source text not null check(source in ('baseline','observed')),
 foreign key(property_id,booking_id) references omg_private.online_bookings(property_id,id) on delete cascade
);
create index booking_room_history_lookup on omg_private.booking_room_history(property_id,booking_id,id);
alter table omg_private.booking_room_history enable row level security;
revoke all on omg_private.booking_room_history from public,anon,authenticated;
create function omg_private.capture_booking_room_history() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and jsonb_build_array(old.data->>'roomId',old.data->>'unitId') is not distinct from jsonb_build_array(new.data->>'roomId',new.data->>'unitId') then return new;end if;
 if tg_op='UPDATE' and not exists(select 1 from omg_private.booking_room_history where property_id=new.property_id and booking_id=new.id) then
  insert into omg_private.booking_room_history(property_id,booking_id,room_id,unit_id,room_name,source)
  values(old.property_id,old.id,old.data->>'roomId',old.data->>'unitId',coalesce(nullif(old.room_name,''),'미배정'),'baseline');
 end if;
 insert into omg_private.booking_room_history(property_id,booking_id,room_id,unit_id,room_name,observed_at,source)
 values(new.property_id,new.id,new.data->>'roomId',new.data->>'unitId',coalesce(nullif(new.room_name,''),'미배정'),clock_timestamp(),'observed');
 return new;
end $$;
revoke all on function omg_private.capture_booking_room_history() from public,anon,authenticated;
create trigger capture_booking_room_history after insert or update of data on omg_private.online_bookings for each row execute function omg_private.capture_booking_room_history();
insert into omg_private.booking_room_history(property_id,booking_id,room_id,unit_id,room_name,source)
 select property_id,id,data->>'roomId',data->>'unitId',coalesce(nullif(room_name,''),'미배정'),'baseline' from omg_private.online_bookings;

-- Beds24 V2 does not expose the account's Info Code Presets. Store an explicit
-- copy per property, entered by an authorized administrator, not inferred codes.
create table omg_private.booking_icon_presets (
 property_id uuid primary key references public.properties(id) on delete cascade,
 presets jsonb not null default '[]' check(jsonb_typeof(presets)='array'),
 updated_at timestamptz not null default now()
);
alter table omg_private.booking_icon_presets enable row level security;
revoke all on omg_private.booking_icon_presets from public,anon,authenticated;
create function omg_private.booking_annotations(p_property uuid,p_booking bigint,p_presets jsonb default null) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from omg_private.online_bookings where property_id=p_property and id=p_booking) then raise exception '예약정보를 찾지 못했습니다.';end if;
 if p_presets is not null then
  if jsonb_typeof(p_presets)<>'array' or jsonb_array_length(p_presets)>100 then raise exception '아이콘 목록을 확인해주세요.';end if;
  if exists(select 1 from jsonb_array_elements(p_presets)x where coalesce(x->>'code','') !~ '^[A-Z0-9_]{1,20}$' or coalesce(x->>'icon','') !~ '^[a-z0-9-]{1,60}$' or x->>'code' like '%PIN%' and x->>'code'<>'PINSET' or length(coalesce(x->>'label',''))>100) then raise exception '아이콘 코드 형식을 확인해주세요. 비밀번호 데이터 코드는 사용할 수 없습니다.';end if;
  if (select count(*)<>count(distinct x->>'code') from jsonb_array_elements(p_presets)x) then raise exception '아이콘 코드가 중복되었습니다.';end if;
  insert into omg_private.booking_icon_presets(property_id,presets) values(p_property,p_presets) on conflict(property_id)do update set presets=excluded.presets,updated_at=now();
 end if;
 return jsonb_build_object('room_history',coalesce((select jsonb_agg(jsonb_build_object('room',room_name,'observed_at',observed_at,'source',source) order by id) from omg_private.booking_room_history where property_id=p_property and booking_id=p_booking),'[]'::jsonb),
 'icon_presets',coalesce((select presets from omg_private.booking_icon_presets where property_id=p_property),'[]'::jsonb));
end $$;
create function public.booking_annotations(p_property uuid,p_booking bigint,p_presets jsonb default null) returns jsonb language sql security invoker set search_path='' begin atomic select omg_private.booking_annotations(p_property,p_booking,p_presets);end;
revoke all on function public.booking_annotations(uuid,bigint,jsonb),omg_private.booking_annotations(uuid,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.booking_annotations(uuid,bigint,jsonb),omg_private.booking_annotations(uuid,bigint,jsonb) to service_role;
notify pgrst,'reload schema';
