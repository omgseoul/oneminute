begin;
do $patch$ declare f text;old text;begin
 f:=pg_get_functiondef('omg_private.booking_controls(uuid,uuid,bigint,text,jsonb)'::regprocedure);
 if strpos(f,'''message_recovery''')=0 then
  old:='p_action not in(''get'',''ai'',''early'',''late'')';
  if strpos(f,old)=0 then raise exception 'Missing booking action validation';end if;
  f:=replace(f,old,'p_action not in(''get'',''ai'',''early'',''late'',''message_recovery'')');
  old:='select coalesce(timezone,''Asia/Seoul'') into tz';
  if strpos(f,old)=0 then raise exception 'Missing authorized booking hook';end if;
  f:=replace(f,old,'if p_action=''message_recovery'' then perform omg_private.booking_message_recovery(p_token,p_property,p_booking,p_data->>''action'',p_data);end if;'||E'\n '||old);
  old:='''timezone'',tz,';
  if strpos(f,old)=0 then raise exception 'Missing booking result hook';end if;
  f:=replace(f,old,old||E'\n ''message_recovery'',omg_private.booking_message_recovery(p_token,p_property,p_booking),');
  execute f;
 end if;
end $patch$;
notify pgrst,'reload schema';
commit;
