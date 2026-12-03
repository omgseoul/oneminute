begin;
do $patch$ declare f text;hook text;begin
 f:=pg_get_functiondef('public.guest_support_rpc(text,jsonb,uuid,uuid,text)'::regprocedure);
 if strpos(f,'-- Selected QR property')=0 then
  hook:=$h$ if p_action in('settings','save_settings','save_preferences') then$h$;
  if strpos(f,hook)=0 then raise exception 'Missing QR settings hook';end if;
  f:=replace(f,hook,$n$ -- Selected QR property: settings and roomless assets only; never chat or account preferences.
 if nullif(p_data->>'property_id','') is not null and
  (p_action in('settings','save_settings') or (p_action in('upload_begin','upload_finish') and nullif(p_data->>'room_id','') is null)) then
  if a is null or a->>'kind'<>'owner' or not coalesce(omg_private.can_manage_shared_property(p_token,(p_data->>'property_id')::uuid,'property_settings'),false) then
   raise exception '이 지점의 QR 설정을 관리할 권한이 없습니다.';
  end if;
  home:=(p_data->>'property_id')::uuid;
 end if;
 if p_action in('settings','save_settings','save_preferences') then$n$);
  f:=replace(f,$h$'accounts',result,'assets'$h$,$n$'accounts',case when home=(a->>'property_id')::uuid then result else '[]'::jsonb end,'assets'$n$);
  f:=replace(f,'omg_private.guest_can_access(home,p.id)',$q$omg_private.guest_can_access((a->>'property_id')::uuid,p.id)$q$);
  execute f;
 end if;
end $patch$;
commit;
