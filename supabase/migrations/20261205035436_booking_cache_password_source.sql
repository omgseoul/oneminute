-- Repair the cache fingerprint against the canonical PIN source settings.
do $patch$
declare f text;begin
 f:=pg_get_functiondef('omg_private.booking_detail_cache(text,uuid,bigint,jsonb)'::regprocedure);
 f:=replace(f,'c.password_source','c.source');
 f:=replace(f,'left join omg_private.online_connections c','left join omg_private.web_checkin_settings c');
 if strpos(f,'c.source')=0 or strpos(f,'omg_private.web_checkin_settings c')=0 then raise exception 'Missing booking cache PIN source anchor';end if;
 execute f;
end $patch$;
notify pgrst,'reload schema';
