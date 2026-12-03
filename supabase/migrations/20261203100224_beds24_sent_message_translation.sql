-- Allow manual translation of saved guest and host replies, including AI replies.
-- Keep automatic translation and guest-language detection guest-only.
do $patch$
declare definition text; needle text; replacement text;
begin
 definition:=pg_get_functiondef('public.translation_control(text,uuid,uuid,jsonb)'::regprocedure);
 needle:=$old$select * into m from omg_private.online_messages where property_id=p_property and id=(p_data->>'message_id')::bigint and source='guest';
   if not found then raise exception '수신 메시지를 찾을 수 없습니다.';end if;$old$;
 replacement:=$new$select * into m from omg_private.online_messages where property_id=p_property and id=(p_data->>'message_id')::bigint and (source='guest' or (source='host' and not coalesce((p_data->>'automatic')::boolean,false)));
   if not found then raise exception '번역할 메시지를 찾을 수 없습니다.';end if;$new$;
 if strpos(definition,replacement)>0 then return;end if;
 if strpos(definition,needle)=0 then raise exception '보낸 메시지 번역의 변경 위치를 확인해주세요.';end if;
 execute replace(definition,needle,replacement);
end $patch$;
