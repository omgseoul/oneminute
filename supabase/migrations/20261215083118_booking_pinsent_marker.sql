begin;
create or replace function omg_private.booking_annotations(p_property uuid,p_booking bigint,p_presets jsonb default null) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from omg_private.online_bookings where property_id=p_property and id=p_booking) then raise exception '예약정보를 찾지 못했습니다.';end if;
 if p_presets is not null then
  if jsonb_typeof(p_presets)<>'array' or jsonb_array_length(p_presets)>100 then raise exception '아이콘 목록을 확인해주세요.';end if;
  if exists(select 1 from jsonb_array_elements(p_presets)x where coalesce(x->>'code','') !~ '^[A-Z0-9_]{1,20}$' or coalesce(x->>'icon','') !~ '^[a-z0-9-]{1,60}$' or x->>'code' like '%PIN%' and x->>'code' not in ('PINSET','PINSENT') or length(coalesce(x->>'label',''))>100) then raise exception '아이콘 코드 형식을 확인해주세요. 비밀번호 데이터 코드는 사용할 수 없습니다.';end if;
  if (select count(*)<>count(distinct x->>'code') from jsonb_array_elements(p_presets)x) then raise exception '아이콘 코드가 중복되었습니다.';end if;
  insert into omg_private.booking_icon_presets(property_id,presets) values(p_property,p_presets) on conflict(property_id)do update set presets=excluded.presets,updated_at=now();
 end if;
 return jsonb_build_object('room_history',coalesce((select jsonb_agg(jsonb_build_object('room',room_name,'observed_at',observed_at,'source',source) order by id) from omg_private.booking_room_history where property_id=p_property and booking_id=p_booking),'[]'::jsonb),
 'icon_presets',coalesce((select presets from omg_private.booking_icon_presets where property_id=p_property),'[]'::jsonb));
end $$;

-- Existing explicit icon catalogs retain legacy markers and gain the new sent marker.
update omg_private.booking_icon_presets set presets=presets||jsonb_build_array(jsonb_build_object('code','PINSENT','icon','key','label','비밀번호 안내 발송 완료')),updated_at=now()
where not exists(select 1 from jsonb_array_elements(presets) x where x->>'code'='PINSENT')
 and exists(select 1 from jsonb_array_elements(presets) x where x->>'code'='PINSET');
commit;
