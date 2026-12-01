-- Literal, case-insensitive inbox search. Keep existing authorization and filters.
-- Bodies include the title text supplied in the channel's message payload.
-- Filter before latest-per-conversation selection so historical matches are visible.
begin;
do $patch$
declare signature text;definition text;needle text;replacement text;begin
 foreach signature in array array['omg_private.online_inbox_followup(uuid,text,jsonb,text)','omg_private.guest_message_inbox(uuid,jsonb)'] loop
  definition:=pg_get_functiondef(signature::regprocedure);
  if strpos(definition,'search_text text:=')>0 then continue;end if;
  if strpos(definition,'result jsonb;begin')=0 then raise exception 'Inbox declaration changed: %',signature;end if;
  definition:=replace(definition,'result jsonb;begin',$decl$result jsonb;search_text text:=btrim(coalesce(p_data->>'search_query',''));search_field text:=coalesce(nullif(p_data->>'search_field',''),'name');begin
 if char_length(search_text)>100 or search_field not in('name','content') then raise exception '검색 대상과 검색어(100자 이내)를 확인해주세요.';end if;
$decl$);
  if signature like '%online_inbox_followup%' then
   needle:=$hook$  order by m.booking_id,m.sent_at desc,m.id desc$hook$;
   replacement:=$replacement$   and (search_text='' or case when search_field='name' then strpos(lower(coalesce(b.guest_name,'')),lower(search_text))>0
    else strpos(lower(coalesce(m.body,'')),lower(search_text))>0 end)
  order by m.booking_id,m.sent_at desc,m.id desc$replacement$;
  else
   needle:=$hook$   order by g.seq desc limit 1)m$hook$;
   replacement:=$replacement$   and (search_text='' or (
    (lo is null or g.created_at >= (lo::timestamp at time zone p.timezone))
    and (hi is null or g.created_at < ((hi+1)::timestamp at time zone p.timezone))
    and case when search_field='name' then strpos(lower(coalesce(r.guest_name,'')),lower(search_text))>0
      else strpos(lower(coalesce(g.body,'')),lower(search_text))>0 end))
   order by g.seq desc limit 1)m$replacement$;
  end if;
  if strpos(definition,needle)=0 then raise exception 'Inbox search hook changed: %',signature;end if;
  definition:=replace(definition,needle,replacement);
  execute definition;
 end loop;
end$patch$;
commit;
