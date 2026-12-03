-- Store the full home layout separately so older clients keep their v2 contract.
alter table omg_private.home_display_preferences add column if not exists layout_sections text[];

create or replace function public.oms_home_display_v3(p_access_token uuid,p_preferences jsonb default null,p_feed boolean default false,p_property_ids uuid[] default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor jsonb:=omg_private.guest_actor(p_access_token);
 owner_key uuid:=(actor->>'id')::uuid;
 property_key uuid:=(actor->>'property_id')::uuid;
 layout text[]; legacy jsonb; result jsonb;
begin
 if actor->>'kind' is distinct from 'owner' then return jsonb_build_object('ok',false,'message','관리자 로그인이 필요합니다.');end if;
 if p_preferences is not null then
  if jsonb_typeof(p_preferences->'layout_sections') is distinct from 'array'
   or jsonb_typeof(p_preferences->'categories') is distinct from 'array' then
   return jsonb_build_object('ok',false,'message','홈화면 항목을 확인해주세요.');
  end if;
  if exists(select 1 from jsonb_array_elements(p_preferences->'layout_sections') x(value)
    where jsonb_typeof(value)<>'string' or value#>>'{}' not in ('today','menu','cleaning','events','staff')) then
   return jsonb_build_object('ok',false,'message','홈화면 항목을 확인해주세요.');
  end if;
  select array(select value from jsonb_array_elements_text(p_preferences->'layout_sections') with ordinality x(value,n)
   group by value order by min(n)) into layout;
  if not ('menu'=any(layout)) then return jsonb_build_object('ok',false,'message','기본메뉴는 반드시 선택해주세요.');end if;
  legacy:=jsonb_build_object('sections',array(select value from unnest(layout) with ordinality x(value,n) where value in ('events','staff') order by n),
   'today_visible','today'=any(layout),'categories',p_preferences->'categories');
  result:=public.oms_home_display_v2(p_access_token,legacy,p_feed,p_property_ids);
  if not coalesce((result->>'ok')::boolean,false) then return result;end if;
  update omg_private.home_display_preferences set layout_sections=layout where owner_id=owner_key and property_id=property_key;
 else
  result:=public.oms_home_display_v2(p_access_token,null,p_feed,p_property_ids);
  if not coalesce((result->>'ok')::boolean,false) then return result;end if;
  select h.layout_sections into layout from omg_private.home_display_preferences h where h.owner_id=owner_key and h.property_id=property_key;
  if layout is null then
   layout:=(case when coalesce((result->>'today_visible')::boolean,true) then array['today'] else array[]::text[] end)
    ||array['menu','cleaning']||array(select jsonb_array_elements_text(result->'sections'));
  end if;
 end if;
 return result||jsonb_build_object('layout_sections',layout);
end $$;
revoke all on function public.oms_home_display_v3(uuid,jsonb,boolean,uuid[]) from public;
grant execute on function public.oms_home_display_v3(uuid,jsonb,boolean,uuid[]) to anon,authenticated;
