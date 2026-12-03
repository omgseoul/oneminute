-- Optional completion notices only; failures remain mandatory.
alter table public.notification_bots
 add column if not exists notify_lock_set boolean not null default true,
 add column if not exists notify_lock_delete boolean not null default true;

do $migration$
declare f text; needle text;
begin
 f:=pg_get_functiondef('public.notification_bot_settings(uuid,text,uuid,jsonb)'::regprocedure);
 if position('notify_lock_set' in f)=0 then
  needle:=$n$  insert into public.notification_bots(property_id,display_name,profile_image,alert_mode) values(v_target,v_name,v_image,v_mode)
  on conflict(property_id) do update set display_name=excluded.display_name,profile_image=excluded.profile_image,alert_mode=excluded.alert_mode,updated_at=now();$n$;
  if position(needle in f)=0 then raise exception 'notification_bot_settings save anchor changed';end if;
  f:=replace(f,needle,$r$  if (p_data ? 'notify_lock_set' and jsonb_typeof(p_data->'notify_lock_set') is distinct from 'boolean')
    or (p_data ? 'notify_lock_delete' and jsonb_typeof(p_data->'notify_lock_delete') is distinct from 'boolean') then
   return jsonb_build_object('ok',false,'message','알림 항목을 확인해주세요.');
  end if;
  insert into public.notification_bots(property_id,display_name,profile_image,alert_mode,notify_lock_set,notify_lock_delete)
  values(v_target,v_name,v_image,v_mode,coalesce((p_data->>'notify_lock_set')::boolean,true),coalesce((p_data->>'notify_lock_delete')::boolean,true))
  on conflict(property_id) do update set display_name=excluded.display_name,profile_image=excluded.profile_image,alert_mode=excluded.alert_mode,
   notify_lock_set=case when p_data ? 'notify_lock_set' then excluded.notify_lock_set else notification_bots.notify_lock_set end,
   notify_lock_delete=case when p_data ? 'notify_lock_delete' then excluded.notify_lock_delete else notification_bots.notify_lock_delete end,updated_at=now();$r$);
  needle:=$n$'alert_mode',coalesce(b.alert_mode,'normal')) into v_bot$n$;
  if position(needle in f)=0 then raise exception 'notification_bot_settings get anchor changed';end if;
  f:=replace(f,needle,$r$'alert_mode',coalesce(b.alert_mode,'normal'),'notify_lock_set',coalesce(b.notify_lock_set,true),'notify_lock_delete',coalesce(b.notify_lock_delete,true)) into v_bot$r$);
  execute f;
 end if;
 f:=pg_get_functiondef('omg_private.iot_notice(uuid,text)'::regprocedure);
 if position('notify_lock_set' in f)=0 then
  needle:=$n$ if nid is null then return;end if;$n$;
  if position(needle in f)=0 then raise exception 'iot_notice deduplication anchor changed';end if;
  f:=replace(f,needle,needle||$r$
 -- Record suppressed completions as handled, so enabling later cannot replay them.
 if exists(select 1 from public.notification_bots nb where nb.property_id=j.property_id
   and ((p_kind='done' and not nb.notify_lock_set) or (p_kind='revoked' and not nb.notify_lock_delete))) then
  update omg_private.iot_notices set pushed_at=now() where id=nid;
  return;
 end if;$r$);
  execute f;
 end if;
end;$migration$;
