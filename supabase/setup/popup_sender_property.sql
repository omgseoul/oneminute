-- Display the sending bot's property, never the recipient's selected/home property.
-- Patch only presentation fields; preserve eligibility, retry, read and sharing rules.
do $migration$
declare spec record; definition text; patched text;
begin
 for spec in select * from (values
  ('public.get_briefing_push_dispatch(uuid)', $old$name||' · 브리핑'$old$, $new$concat_ws(' · ',name,(select p.name from public.properties p where p.id=m.property_id))$new$),
  ('omg_private.auto_message_push_dispatch(uuid)', $old$name||' · 자동메시지'$old$, $new$concat_ws(' · ',name,(select p.name from public.properties p where p.id=m.property_id))$new$),
  ('omg_private.iot_push_dispatch(uuid)', $old$name||' · 도어락'$old$, $new$concat_ws(' · ',name,(select p.name from public.properties p where p.id=m.property_id))$new$),
  ('public.get_chat_push_dispatch(uuid)', $old$'sender_label',v_bot_name,$old$, $new$'sender_label',concat_ws(' · ',v_bot_name,(select p.name from public.property_messages pm join public.properties p on p.id=pm.property_id where pm.id=p_message_id)),$new$),
  ('public.get_reminder_push_dispatch(uuid)', $old$'sender_label',v_name,$old$, $new$'sender_label',concat_ws(' · ',v_name,(select p.name from public.properties p where p.id=v_message.property_id)),$new$)
 ) as changes(signature,needle,replacement)
 loop
  definition:=pg_get_functiondef(spec.signature::regprocedure);
  if strpos(definition,spec.replacement)>0 then continue;end if;
  if (length(definition)-length(replace(definition,spec.needle,'')))/length(spec.needle)<>1 then
   raise exception 'Popup sender anchor changed: %',spec.signature;
  end if;
  patched:=replace(definition,spec.needle,spec.replacement);
  execute patched;
 end loop;
end $migration$;
