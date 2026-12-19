-- Keep v3 clients compatible while storing independent task and calendar panels.
alter table omg_private.home_display_preferences add column if not exists split_layout_sections text[];
alter table omg_private.home_display_preferences add column if not exists updated_at timestamptz not null default now();

create or replace function omg_private.touch_home_display_preferences()
returns trigger language plpgsql set search_path='' as $$
begin new.updated_at:=clock_timestamp();return new;end $$;
revoke all on function omg_private.touch_home_display_preferences() from public,anon,authenticated;
drop trigger if exists home_display_preferences_updated on omg_private.home_display_preferences;
create trigger home_display_preferences_updated before insert or update on omg_private.home_display_preferences
for each row execute function omg_private.touch_home_display_preferences();

create or replace function public.oms_home_display_v4(p_access_token uuid,p_preferences jsonb default null,p_feed boolean default false,p_property_ids uuid[] default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor jsonb:=omg_private.guest_actor(p_access_token);
 owner_key uuid:=(actor->>'id')::uuid;
 property_key uuid:=(actor->>'property_id')::uuid;
 layout text[]; projected text[]; legacy text[]; result jsonb;
begin
 if actor->>'kind' = 'staff' and property_key is not null then
  if p_preferences is not null then
   return jsonb_build_object('ok',false,'message','홈화면 설정은 관리자만 변경할 수 있습니다.');
  end if;
  -- Read only the current workplace's most recently saved administrator layout.
  -- Feed content and shared-property choices remain owner-only.
  select h.split_layout_sections,coalesce(h.layout_sections,
   (case when h.today_visible then array['today'] else array[]::text[] end)||array['menu','cleaning']||h.sections)
   into layout,legacy
  from omg_private.home_display_preferences h join public.owners o on o.id=h.owner_id
  where h.property_id=property_key and o.property_id=property_key and o.active
  order by h.updated_at desc,h.owner_id limit 1;
  legacy:=coalesce(legacy,array['today','menu','cleaning','staff']);
  select array(select value from (
   select case when value in ('tasks','schedule') then 'today' else value end as value,n
   from unnest(layout) with ordinality x(value,n)
  ) x group by value order by min(n)) into projected;
  if layout is null or projected is distinct from legacy then
   select array(select expanded.value from unnest(legacy) with ordinality old(value,n)
    cross join lateral unnest(case when old.value='today' then array['tasks','schedule'] else array[old.value] end) with ordinality expanded(value,m)
    order by old.n,expanded.m) into layout;
  end if;
  return jsonb_build_object('ok',true,'property_id',property_key,'layout_sections',layout);
 end if;
 if actor->>'kind' is distinct from 'owner' then return jsonb_build_object('ok',false,'message','관리자 로그인이 필요합니다.');end if;
 if p_preferences is not null then
  if jsonb_typeof(p_preferences->'layout_sections') is distinct from 'array'
   or jsonb_typeof(p_preferences->'categories') is distinct from 'array' then
   return jsonb_build_object('ok',false,'message','홈화면 항목을 확인해주세요.');
  end if;
  if exists(select 1 from jsonb_array_elements(p_preferences->'layout_sections') x(value)
   where jsonb_typeof(value)<>'string' or value#>>'{}' not in ('tasks','schedule','menu','cleaning','events','staff')) then
   return jsonb_build_object('ok',false,'message','홈화면 항목을 확인해주세요.');
  end if;
  select array(select value from jsonb_array_elements_text(p_preferences->'layout_sections') with ordinality x(value,n)
   group by value order by min(n)) into layout;
  if not ('menu'=any(layout)) then return jsonb_build_object('ok',false,'message','기본메뉴는 반드시 선택해주세요.');end if;
  select array(select value from (
   select case when value in ('tasks','schedule') then 'today' else value end as value,n
   from unnest(layout) with ordinality x(value,n)
  ) x group by value order by min(n)) into projected;
  result:=public.oms_home_display_v3(p_access_token,jsonb_build_object('layout_sections',projected,'categories',p_preferences->'categories'),p_feed,p_property_ids);
  if not coalesce((result->>'ok')::boolean,false) then return result;end if;
  update omg_private.home_display_preferences set split_layout_sections=layout where owner_id=owner_key and property_id=property_key;
 else
  result:=public.oms_home_display_v3(p_access_token,null,p_feed,p_property_ids);
  if not coalesce((result->>'ok')::boolean,false) then return result;end if;
  select h.split_layout_sections into layout from omg_private.home_display_preferences h where h.owner_id=owner_key and h.property_id=property_key;
  legacy:=array(select jsonb_array_elements_text(result->'layout_sections'));
  select array(select value from (
   select case when value in ('tasks','schedule') then 'today' else value end as value,n
   from unnest(layout) with ordinality x(value,n)
  ) x group by value order by min(n)) into projected;
  -- A legacy client may have saved a different layout after the last v4 save.
  if layout is null or projected is distinct from legacy then
   select array(select expanded.value from unnest(legacy) with ordinality old(value,n)
    cross join lateral unnest(case when old.value='today' then array['tasks','schedule'] else array[old.value] end) with ordinality expanded(value,m)
    order by old.n,expanded.m) into layout;
  end if;
 end if;
 return result||jsonb_build_object('layout_sections',layout);
end $$;
revoke all on function public.oms_home_display_v4(uuid,jsonb,boolean,uuid[]) from public;
grant execute on function public.oms_home_display_v4(uuid,jsonb,boolean,uuid[]) to anon,authenticated;
