begin;
-- Keep request contention, cache freshness and provider limits separate.
alter table omg_private.online_sync_state add column if not exists last_outcome text;
alter table omg_private.online_sync_state add column if not exists deferred_reason text;
update omg_private.online_sync_state set last_outcome='success' where last_outcome is null and leased_until is null and last_success=updated_at;
create or replace function public.online_sync_control(p_action text,p_property uuid,p_data jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare c omg_private.online_connections%rowtype;s omg_private.online_sync_state%rowtype;k text;account_key text;wait_seconds int;begin
 if p_action in('acquire','record','metadata_get','metadata_set') then return omg_private.beds24_api_control(p_action,p_property,p_data);end if;
 select * into c from omg_private.online_connections where property_id=p_property;
 if c.vault_id is null then raise exception 'Beds24 연결을 확인해주세요.';end if;
 account_key:='account:'||c.vault_id;
 if p_action='metadata_needed' then
  return coalesce((select jsonb_agg(x.id) from (select value::bigint id from jsonb_array_elements_text(p_data->'ids'))x left join omg_private.online_bookings b on b.property_id=p_property and b.id=x.id where b.id is null or b.updated_at<now()-interval '24 hours'),'[]');
 end if;
 if p_action in('check','cooldown') then
  insert into omg_private.online_sync_state(scope)values(account_key) on conflict do nothing;
  if p_action='cooldown' then
   wait_seconds:=greatest(1,least(3600,coalesce((p_data->>'seconds')::int,300)));
   update omg_private.online_sync_state set next_at=greatest(coalesce(next_at,now()),now()+make_interval(secs=>wait_seconds)),deferred_reason=case when p_data->>'reason' in('provider_limit','budget') then p_data->>'reason' else 'limit' end,updated_at=now() where scope=account_key;
  end if;
  select * into s from omg_private.online_sync_state where scope=account_key;
  return jsonb_build_object('skip',coalesce(s.next_at>now(),false),'retry_at',s.next_at,'reason',coalesce(s.deferred_reason,'limit'));
 end if;
 k:=p_property::text||':'||left(p_data->>'scope',150);
 if k is null then raise exception '동기화 범위를 확인해주세요.';end if;
 insert into omg_private.online_sync_state(scope)values(k) on conflict do nothing;
 select * into s from omg_private.online_sync_state where scope=k for update;
 if p_action='begin' then
  if s.leased_until>now() then return jsonb_build_object('skip',true,'reason','in_progress','retry_at',least(s.leased_until,now()+interval '3 seconds'));end if;
  if s.next_at>now() then return jsonb_build_object('skip',true,'reason',case when s.last_outcome='success' then 'recent' else coalesce(s.deferred_reason,'retry_wait') end,'retry_at',s.next_at,'last_success',s.last_success);end if;
  if exists(select 1 from omg_private.online_sync_state where scope=account_key and next_at>now()) then return jsonb_build_object('skip',true,'limited',true,'reason',(select coalesce(deferred_reason,'limit') from omg_private.online_sync_state where scope=account_key),'retry_at',(select next_at from omg_private.online_sync_state where scope=account_key));end if;
  update omg_private.online_sync_state set lease=gen_random_uuid(),leased_until=now()+interval '5 minutes',updated_at=now() where scope=k returning * into s;
  return jsonb_build_object('lease',s.lease,'last_success',s.last_success);
 elsif p_action='finish' then
  update omg_private.online_sync_state set leased_until=null,next_at=case when not coalesce((p_data->>'success')::boolean,false) and p_data->>'deferred_reason' in('busy','pace','in_progress','priority','budget','provider_limit','limit','control') then greatest(now()+interval '2 seconds',least(now()+interval '1 hour',coalesce((p_data->>'retry_at')::timestamptz,now()+interval '60 seconds'))) else now()+make_interval(secs=>case when coalesce((p_data->>'success')::boolean,false) then case when p_data->>'scope' like 'thread:%' then 60 else 300 end else 60 end) end,
   last_outcome=case when coalesce((p_data->>'success')::boolean,false) then 'success' else 'failed' end,
   deferred_reason=case when not coalesce((p_data->>'success')::boolean,false) then p_data->>'deferred_reason' end,last_success=case when coalesce((p_data->>'success')::boolean,false) then now() else last_success end,updated_at=now() where scope=k and lease=(p_data->>'lease')::uuid and leased_until is not null;
 else raise exception '지원하지 않는 요청입니다.';end if;
 return jsonb_build_object('ok',true);
end$$;
revoke all on function public.online_sync_control(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.online_sync_control(text,uuid,jsonb) to service_role;
commit;
