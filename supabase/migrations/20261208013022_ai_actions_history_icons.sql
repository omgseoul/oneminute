begin;
-- New metadata only: no answers, scopes, channels or prompts are changed.
alter table omg_private.ai_jobs add column if not exists result jsonb;
CREATE OR REPLACE FUNCTION omg_private.ai_manual_normalize(rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare r jsonb;result jsonb:='[]';scope text;act text;begin
 if jsonb_typeof(rows) is distinct from 'array' or jsonb_array_length(rows)>200 or octet_length(rows::text)>60000 then raise exception 'DATA는 200행, 총 60KB까지 입력할 수 있습니다.';end if;
 for r in select * from jsonb_array_elements(rows) loop
  if length(btrim(coalesce(r->>'title',''))) not between 1 and 120 or length(coalesce(r->>'answer',''))>4000 or length(coalesce(r->>'number',''))>40 or length(coalesce(r->>'category',''))>80 or length(coalesce(r->>'rooms',''))>1000 then raise exception '제목·답변·객실번호의 길이를 확인해주세요.';end if;
  act:=coalesce(nullif(btrim(r->>'action'),''),'답변만');if act not in('답변만','즉시 To do','미해결 시 To do') then raise exception 'Action 값을 확인해주세요.';end if;
  scope:=coalesce(nullif(btrim(r->>'rooms'),''),'전체');
  if scope<>'전체' and (not exists(select from regexp_split_to_table(scope,'[,，;、\n]+')t where btrim(t)<>'') or exists(select from regexp_split_to_table(scope,'[,，;、\n]+')t where omg_private.ai_room_key(t)='' or length(omg_private.ai_room_key(t))>40 or t='전체')) then raise exception '객실번호는 전체 또는 101,102,401처럼 입력해주세요.';end if;
  result:=result||jsonb_build_array(jsonb_build_object('number',btrim(coalesce(r->>'number','')),'category',btrim(coalesce(r->>'category','')),'title',btrim(r->>'title'),'action',act,'rooms',scope,'answer',btrim(coalesce(r->>'answer',''))));
 end loop;
 if octet_length(result::text)>60000 then raise exception 'DATA 총 용량은 60KB 이내로 입력해주세요.';end if;
 return result;
end$function$;

CREATE OR REPLACE FUNCTION omg_private.ai_manual_data(rows jsonb, room text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 with entries as(select n,v,coalesce(nullif(btrim(v->>'rooms'),''),'전체') scope,omg_private.ai_room_key(room) roomkey from jsonb_array_elements(rows) with ordinality x(v,n)),
 candidates as(select *,scope='전체' common,exists(select from regexp_split_to_table(scope,'[,，;、\n]+')t where omg_private.ai_room_key(t)=roomkey and roomkey<>'') matched from entries)
 select coalesce(jsonb_agg(jsonb_build_object('id',n::text,'number',v->>'number','category',v->>'category','title',v->>'title','action',coalesce(v->>'action','답변만'),'rooms',scope,'answer',v->>'answer') order by n),'[]') from candidates c
 where (nullif(btrim(v->>'answer'),'') is not null or coalesce(v->>'action','답변만') in ('즉시 To do','미해결 시 To do')) and (matched or common) and not (common and exists(select from candidates s where s.scope<>'전체' and lower(btrim(s.v->>'title'))=lower(btrim(c.v->>'title')) and (s.matched or c.roomkey='')))
$function$;


-- Preserve saved Actions when an older 2/5-column client uploads the same topic.
create or replace function omg_private.ai_manual_merge_actions(incoming jsonb,existing jsonb) returns jsonb language sql immutable set search_path='' as $$
 select coalesce(jsonb_agg(case when v ? 'action' then v else v||jsonb_build_object('action',coalesce((select case when count(*)=1 then min(x->>'action') end from jsonb_array_elements(existing)x where x->>'title'=v->>'title' and coalesce(x->>'rooms','전체')=coalesce(v->>'rooms','전체') and (coalesce(v->>'number','')='' or x->>'number'=v->>'number')),'답변만')) end order by n),'[]') from jsonb_array_elements(incoming) with ordinality a(v,n)
$$;
update omg_private.ai_settings set data=(select coalesce(jsonb_agg(v||jsonb_build_object('action','답변만') order by n),'[]') from jsonb_array_elements(data) with ordinality x(v,n)),revision=revision+1,updated_at=now();
create or replace function omg_private.ai_history_source(prop uuid, ch text default null, ident uuid default null) returns setof jsonb language sql volatile set search_path='' as $$
 with history as (
  select j.id,j.created_at,'qr'::text channel,j.status,j.charged_micro/1000.0 credits,j.estimated,
   j.reason,null::text error,j.result->>'disposition' disposition,r.room_number,r.guest_name,
   m.body question,a.body reply,coalesce(j.result->'parts','[]'::jsonb) parts,coalesce(j.result->'sources','[]'::jsonb) sources
  from omg_private.ai_jobs j
  left join public.guest_chat_rooms r on r.id=j.room_id and r.property_id=prop
  left join public.guest_chat_messages m on m.id=j.message_id and m.room_id=r.id
  left join public.guest_chat_messages a on a.room_id=r.id and a.client_id=j.id and a.sender_key='ai:oms'
  where j.property_id=prop
  union all
  select o.id,o.created_at,'online',o.status,o.charged_micro/1000.0,coalesce((o.result->>'estimated')::boolean,false),
   o.result->>'reason',o.error,o.result->>'disposition',b.room_name,b.guest_name,m.body,
   coalesce(nullif(o.body,''),o.result->>'reply'),coalesce(o.result->'parts','[]'),
   coalesce((select jsonb_agg(s) from jsonb_array_elements(coalesce(o.result->'sources','[]')) s
    where exists(select 1 from jsonb_array_elements(coalesce(o.result->'parts','[]')) p,
     jsonb_array_elements_text(coalesce(p->'sources','[]')) ref where ref=s->>'id')),'[]')
  from omg_private.online_outbox o
  left join omg_private.online_bookings b on b.property_id=o.property_id and b.id=o.booking_id
  left join omg_private.online_messages m on m.property_id=o.property_id and m.id=o.based_on
  where o.property_id=prop and o.kind='ai'
  union all
  select t.id,t.created_at,'test',t.status,t.charged_micro/1000.0,coalesce((t.result->>'estimated')::boolean,false),
   t.result->>'reason',t.result->>'error',t.result->>'disposition',t.job->>'room_number',null,
   t.job#>>'{history,0,content}',t.result->>'reply',coalesce(t.result->'parts','[]'),coalesce(t.result->'sources','[]')
  from omg_private.ai_manual_tests t where t.property_id=prop
  union all
  select r.id,coalesce(r.checked_at,r.day::timestamp at time zone 'Asia/Seoul'),'arrival',r.status,r.charged_micro/1000.0,false,
   '도착 예정 시간 분석 · 게스트에게 답변을 보내는 기능이 아닙니다.',r.error,null,null,null,
   r.day::text||' 도착 예정 시간 분석',null,'[]','[]'
  from omg_private.online_arrival_runs r where r.property_id=prop and (r.charged_micro>0 or r.reserved_micro>0 or r.error is not null)
 ) select to_jsonb(h) from history h where (ch is null or h.channel=ch) and (ident is null or h.id=ident) order by h.created_at desc,h.id;
$$;

-- Bounded display/export history; operational delivery and credit ledgers stay intact.
create table omg_private.ai_history_records(
 property_id uuid not null references public.properties(id) on delete cascade,
 channel text not null,id uuid not null,created_at timestamptz not null,payload jsonb not null,
 primary key(property_id,channel,id));
create index ai_history_records_order on omg_private.ai_history_records(property_id,created_at desc,id,channel);
alter table omg_private.ai_history_records enable row level security;
revoke all on omg_private.ai_history_records from public,anon,authenticated;
create or replace function omg_private.ai_history_capture() returns trigger language plpgsql security definer set search_path='' as $$
declare ch text:=tg_argv[0];v jsonb;begin
 if ch='online' then if new.kind<>'ai' then return new;end if;end if;
 perform pg_advisory_xact_lock(hashtextextended(new.property_id::text||':ai-history',0));
 select x into v from omg_private.ai_history_source(new.property_id,ch,new.id)x;
 if v is not null then
 insert into omg_private.ai_history_records values(new.property_id,ch,new.id,(v->>'created_at')::timestamptz,v)
 on conflict(property_id,channel,id)do update set payload=excluded.payload;
 delete from omg_private.ai_history_records h where h.property_id=new.property_id and (h.channel,h.id) in
 (select channel,id from omg_private.ai_history_records where property_id=new.property_id order by created_at desc,id,channel offset 1000);
 end if;return new;
end$$;
create trigger ai_history_capture after insert or update on omg_private.ai_jobs for each row execute function omg_private.ai_history_capture('qr');
create trigger ai_history_capture after insert or update on omg_private.online_outbox for each row execute function omg_private.ai_history_capture('online');
create trigger ai_history_capture after insert or update on omg_private.ai_manual_tests for each row execute function omg_private.ai_history_capture('test');
create trigger ai_history_capture after insert or update on omg_private.online_arrival_runs for each row execute function omg_private.ai_history_capture('arrival');
insert into omg_private.ai_history_records(property_id,channel,id,created_at,payload)
 select p.id,x.v->>'channel',(x.v->>'id')::uuid,(x.v->>'created_at')::timestamptz,x.v from public.properties p cross join lateral
 (select v from omg_private.ai_history_source(p.id) v limit 1000)x;
create or replace function omg_private.ai_history_page(prop uuid, page integer default 1, review_only boolean default false, export_all boolean default false) returns jsonb language plpgsql stable set search_path='' as $$
declare total integer;pages integer;pg integer;items jsonb;begin
 select count(*) into total from omg_private.ai_history_records h where property_id=prop and (not review_only or coalesce(h.payload->>'error','')<>'' or h.payload->>'disposition' in('handoff','urgent') or h.payload->>'status' in('failed','handoff','uncertain'));
 pages:=greatest(1,ceil(total/20.0)::integer);pg:=least(greatest(coalesce(page,1),1),pages);
 select coalesce(jsonb_agg(payload order by created_at desc,id,channel),'[]') into items from
 (select * from omg_private.ai_history_records h where property_id=prop and (not review_only or coalesce(h.payload->>'error','')<>'' or h.payload->>'disposition' in('handoff','urgent') or h.payload->>'status' in('failed','handoff','uncertain')) order by created_at desc,id,channel limit case when export_all then 1000 else 20 end offset case when export_all then 0 else (pg-1)*20 end)x;
 return jsonb_build_object('ok',true,'history',items,'history_meta',jsonb_build_object('page',pg,'pages',pages,'total',total,'page_size',20,'limit',1000));
end$$;
create or replace function omg_private.ai_usage_history(prop uuid) returns jsonb language sql stable set search_path='' as $$ select omg_private.ai_history_page(prop)->'history' $$;
CREATE OR REPLACE FUNCTION omg_private.ai_owner(p_token uuid, p_action text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a jsonb;home uuid;rows jsonb;item jsonb;v_mode text;st time;et time;begin
 a:=omg_private.guest_actor(p_token);if a is null or a->>'kind'<>'owner' then raise exception '관리자 로그인이 필요합니다.';end if;home:=(a->>'property_id')::uuid;
 if nullif(p_data->>'property_id','') is not null then
  home:=(p_data->>'property_id')::uuid;
  if not coalesce(omg_private.can_manage_shared_property(p_token,home,'property_settings'),false) then
   raise exception '이 지점의 AI 설정을 관리할 권한이 없습니다.';
  end if;
 end if;
 insert into omg_private.ai_settings(property_id) values(home) on conflict do nothing;insert into omg_private.ai_wallets(property_id) values(home) on conflict do nothing;
 if p_action in('history','history_export') then return omg_private.ai_history_page(home,coalesce((p_data->>'page')::integer,1),case when p_action='history_export' then false else coalesce((p_data->>'review_only')::boolean,false) end,p_action='history_export');end if;
 if p_action='save' then
  rows:=omg_private.ai_manual_normalize(omg_private.ai_manual_merge_actions(coalesce(p_data->'data','[]'),(select data from omg_private.ai_settings where property_id=home)));v_mode:=coalesce(p_data->>'mode','always');st:=nullif(p_data->>'start_time','')::time;et:=nullif(p_data->>'end_time','')::time;
  if jsonb_typeof(rows)<>'array' or jsonb_array_length(rows)>200 or octet_length(rows::text)>60000 then raise exception 'DATA는 200행, 총 60KB까지 입력할 수 있습니다.';end if;
  if v_mode not in('always','no_staff','schedule') or (v_mode='schedule' and(st is null or et is null or st=et)) then raise exception '사용 조건과 서로 다른 시작·종료 시간을 선택해주세요.';end if;
  if length(btrim(coalesce(p_data->>'prompt',''))) not between 1 and 8000 then raise exception '프롬프트는 1~8,000자로 입력해주세요.';end if;
  for item in select value from jsonb_array_elements(rows) loop if length(btrim(coalesce(item->>'title',''))) not between 1 and 120 or length(coalesce(item->>'answer',''))>4000 then raise exception '제목은 1~120자, 답변은 4,000자 이내로 입력해주세요.';end if;end loop;
  if coalesce((p_data->>'enabled')::boolean,false) and not exists(select 1 from jsonb_array_elements(rows)j where length(btrim(coalesce(j->>'answer','')))>0) then raise exception '자동답변 DATA를 하나 이상 입력해주세요.';end if;

  if coalesce((p_data->>'online_enabled')::boolean,(select online_enabled from omg_private.ai_settings where property_id=home),false)
     and not exists(select from jsonb_array_elements(rows) j where btrim(coalesce(j->>'answer',''))<>'') then
   raise exception '자동답변 DATA를 하나 이상 입력해주세요.';
  end if;
  update omg_private.ai_settings set
   online_enabled_at=case when not coalesce((p_data->>'online_enabled')::boolean,online_enabled) then null
      when not online_enabled then clock_timestamp() else online_enabled_at end,
   online_enabled=coalesce((p_data->>'online_enabled')::boolean,online_enabled),
   handoff_config=case when p_data ? 'handoff_config' then omg_private.ai_validate_alert_config(p_data->'handoff_config') else handoff_config end,emergency_config=case when p_data ? 'emergency_config' then omg_private.ai_validate_alert_config(p_data->'emergency_config') else emergency_config end,enabled=coalesce((p_data->>'enabled')::boolean,false),mode=v_mode,start_time=st,end_time=et,prompt=btrim(p_data->>'prompt'),data=rows,revision=revision+1,updated_at=now(),updated_by=a->>'key' where property_id=home;
 elsif p_action<>'get' then raise exception '지원하지 않는 요청입니다.';end if;
 return jsonb_build_object('ok',true,'settings',(select to_jsonb(s) from omg_private.ai_settings s where property_id=home),'usage',omg_private.ai_summary(home),'default_prompt',omg_private.ai_default_prompt(),'provider_ready',exists(select 1 from omg_private.ai_provider where enabled and vault_id is not null),'qr_enabled',exists(select 1 from public.guest_support_config where property_id=home and enabled and chat_enabled),'timezone',(select timezone from public.properties where id=home),'history',omg_private.ai_usage_history(home),'history_meta',omg_private.ai_history_page(home)->'history_meta');
end$function$;


-- Explicit standard presets, retaining all existing custom codes and mappings.
create or replace function omg_private.ai_standard_icons() returns jsonb language sql immutable set search_path='' as $$
 select '[{"code":"CHECKIN","icon":"sign-in-alt","label":"체크인"},{"code":"CHECKOUT","icon":"sign-out-alt","label":"체크아웃"},{"code":"UPGRADE","icon":"arrow-up","label":"업그레이드"},{"code":"PINSET","icon":"key","label":"비밀번호 설정"},{"code":"MIDCLEAN","icon":"broom","label":"중간청소"}]'::jsonb
$$;
insert into omg_private.booking_icon_presets(property_id,presets)
 select id,omg_private.ai_standard_icons() from public.properties
 on conflict(property_id) do update set presets=excluded.presets||(select coalesce(jsonb_agg(v),'[]') from jsonb_array_elements(booking_icon_presets.presets)v where not exists(select 1 from jsonb_array_elements(excluded.presets)e where e->>'code'=v->>'code')),updated_at=now();

CREATE OR REPLACE FUNCTION omg_private.ai_finish(p_id uuid, p_lease uuid, p_result jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare j omg_private.ai_jobs%rowtype;r public.guest_chat_rooms%rowtype;cost bigint;it bigint;ot bigint;ct bigint;wt bigint;ev uuid;disposition text;txt text;why text;v_estimated boolean;begin
 select * into j from omg_private.ai_jobs where id=p_id;if not found then return jsonb_build_object('ok',false);end if;
 select * into r from public.guest_chat_rooms where id=j.room_id for update;
 select * into j from omg_private.ai_jobs where id=p_id for update;
 if j.status<>'leased' or j.lease_id is distinct from p_lease then return jsonb_build_object('ok',true,'already_finished',true);end if;
 perform 1 from omg_private.ai_wallets where property_id=j.property_id for update;
 v_estimated:=coalesce((p_result->>'estimated')::boolean,false);it:=greatest(0,coalesce((p_result->>'input_tokens')::bigint,0));ot:=greatest(0,coalesce((p_result->>'output_tokens')::bigint,0));ct:=least(it,greatest(0,coalesce((p_result->>'cached_tokens')::bigint,0)));
 wt:=least(it-ct,greatest(0,coalesce((p_result->>'cache_write_tokens')::bigint,0)));
 cost:=case when v_estimated then j.reserved_micro else ceil((it-ct-wt)*0.10+ct*0.01+wt*0.125+ot*0.50)::bigint end;
 -- The documented rate and a byte-count upper bound reserve enough for this model.
 -- If a provider violates that bound, debit only the reserved amount and flag review.
 if cost>j.reserved_micro then cost:=j.reserved_micro;v_estimated:=true;end if;
 update omg_private.ai_wallets set balance_micro=balance_micro-cost,updated_at=now() where property_id=j.property_id;
 update omg_private.ai_usage_month set reserved_micro=reserved_micro-j.reserved_micro,used_micro=used_micro+cost,responses=responses+case when cost>0 then 1 else 0 end,input_tokens=input_tokens+it,output_tokens=output_tokens+ot where property_id=j.property_id and month=j.period;
 disposition:=coalesce(p_result->>'disposition','handoff');why:=left(coalesce(p_result->>'reason','직원 확인이 필요합니다.'),500);txt:=left(btrim(coalesce(p_result->>'reply','')),4000);
 if r.assigned_key is not null or r.ai_paused or r.status<>'open' or r.expires_at<=now() or not omg_private.ai_active(r.property_id) then
  update omg_private.ai_jobs set status='cancelled',reason='직원 대응 또는 자동답변 조건 변경',charged_micro=cost,input_tokens=it,output_tokens=ot,cached_tokens=ct,cache_write_tokens=wt,estimated=v_estimated,provider_response_id=p_result->>'response_id',finished_at=now() where id=j.id;
  return jsonb_build_object('ok',true,'discarded',true);
 end if;
 if disposition not in('answer','handoff','urgent') or txt='' then disposition:='handoff';txt:='';end if;
 if disposition='handoff' or coalesce(p_result->>'alert_kind',case when disposition='urgent' then 'emergency' when disposition='handoff' then 'handoff' else 'none' end) in('handoff','emergency') then
  ev:=omg_private.ai_alert(r.id,j.message_id,coalesce(p_result->>'alert_kind',case when disposition='urgent' then 'emergency' else 'handoff' end)='emergency',why);
 end if;
 if disposition in('answer','urgent') and txt<>'' then
 insert into public.guest_chat_messages(room_id,client_id,sender_key,sender_name,sender_kind,body)values(r.id,j.id,'ai:oms','OMS AI','ai',txt) on conflict(room_id,sender_key,client_id) do nothing;
 update public.guest_chat_rooms set updated_at=now() where id=r.id;
 end if;
 update omg_private.ai_jobs set result=p_result,status=case when disposition='answer' then 'completed' else 'handoff' end,reason=why,reply_topic=case when disposition='answer' then left(nullif(btrim(p_result->>'reply_topic'),''),120) end,charged_micro=cost,input_tokens=it,output_tokens=ot,cached_tokens=ct,cache_write_tokens=wt,estimated=v_estimated,provider_response_id=p_result->>'response_id',finished_at=now() where id=j.id;
 return jsonb_build_object('ok',true,'event_id',ev);
end$function$;

;

-- Durable task queue: provider delivery and billing never depend on task notifications.
create table omg_private.ai_action_events(
 id uuid primary key default gen_random_uuid(),property_id uuid not null references public.properties(id) on delete cascade,
 channel text not null check(channel in('qr','online')),source_id uuid not null,conversation text not null,
 room_number text,guest_name text,question text,payload jsonb not null,created_at timestamptz not null default now(),
 processed_at timestamptz,error text,attempts int not null default 0,next_attempt_at timestamptz not null default now(),
 unique(property_id,channel,source_id));
create index ai_action_events_pending on omg_private.ai_action_events(next_attempt_at,created_at) where processed_at is null;
create table omg_private.ai_action_issues(
 id uuid primary key default gen_random_uuid(),property_id uuid not null references public.properties(id) on delete cascade,
 channel text not null,conversation text not null,topic_key text not null,topic jsonb not null,
 room_number text,guest_name text,question text,summary text,
 state text not null check(state in('waiting','task','resolved','closed','cancelled')),
 due_at timestamptz,last_event_at timestamptz not null,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 mission_id uuid references public.missions(id) on delete set null,error text);
create unique index ai_action_issues_open on omg_private.ai_action_issues(property_id,channel,conversation,topic_key) where state in('waiting','task');
create index ai_action_issues_due on omg_private.ai_action_issues(due_at) where state='waiting';
alter table omg_private.ai_action_events enable row level security;
alter table omg_private.ai_action_issues enable row level security;
revoke all on omg_private.ai_action_events,omg_private.ai_action_issues from public,anon,authenticated;

create function omg_private.ai_action_capture() returns trigger language plpgsql security definer set search_path='' as $$
declare p jsonb;conv text;room text;guest text;q text;source_time timestamptz;begin
 p:=new.result;
 if jsonb_typeof(p->'followups') is distinct from 'array' or jsonb_array_length(p->'followups')=0 then return new;end if;
 if tg_argv[0]='online' then
  if new.kind<>'ai' or new.actor not in('ai:automatic','webhook') or new.status not in('draft','failed','sent') or new.error is not null then return new;end if;
  conv:=new.booking_id::text;
  select b.room_name,b.guest_name into room,guest from omg_private.online_bookings b where b.property_id=new.property_id and b.id=new.booking_id;
  select m.body,m.sent_at into q,source_time from omg_private.online_messages m where m.property_id=new.property_id and m.id=new.based_on;
 else
  if new.status not in('completed','handoff') then return new;end if;
  conv:=new.room_id::text;
  select r.room_number,r.guest_name into room,guest from public.guest_chat_rooms r where r.id=new.room_id;
  select m.body,m.created_at into q,source_time from public.guest_chat_messages m where m.id=new.message_id;
 end if;
 insert into omg_private.ai_action_events(property_id,channel,source_id,conversation,room_number,guest_name,question,payload,created_at)
 values(new.property_id,tg_argv[0],new.id,conv,room,guest,left(q,1500),p,coalesce(source_time,now())) on conflict(property_id,channel,source_id)do nothing;
 return new;
end$$;
create trigger ai_action_capture after update on omg_private.ai_jobs for each row execute function omg_private.ai_action_capture('qr');
create trigger ai_action_capture after update on omg_private.online_outbox for each row execute function omg_private.ai_action_capture('online');

-- Re-read settings at execution time; changed/removed topics cannot create stale work.
create function omg_private.ai_action_topic(prop uuid,room text,topic jsonb) returns jsonb language sql stable set search_path='' as $$
 select v from omg_private.ai_settings s cross join lateral jsonb_array_elements(omg_private.ai_manual_data(s.data,room))v
 where s.property_id=prop and (s.enabled or s.online_enabled) and v->>'title'=topic->>'title' and v->>'rooms'=topic->>'rooms'
 and v->>'action'=topic->>'action' and v->>'action' in('즉시 To do','미해결 시 To do') limit 1
$$;
create function omg_private.ai_action_allowed(prop uuid,ch text,conv text) returns boolean language sql stable set search_path='' as $$
 select case when ch='online' then
 exists(select 1 from omg_private.online_bookings b join omg_private.ai_settings s on s.property_id=b.property_id
 where b.property_id=prop and b.id=conv::bigint and s.online_enabled and lower(coalesce(b.status,'')) not in('cancelled','canceled','black','request cancelled')
 and not exists(select 1 from omg_private.booking_ai_controls c where c.property_id=prop and c.booking_id=b.id and not c.enabled))
 else exists(select 1 from public.guest_chat_rooms r join omg_private.ai_settings s on s.property_id=r.property_id where s.enabled and r.id=conv::uuid and r.property_id=prop and r.status='open' and not r.ai_paused and r.expires_at>now() and r.assigned_key is null) end
$$;

create function omg_private.ai_action_create_task(issue_id uuid,confirmation boolean default false) returns uuid language plpgsql security definer set search_path='' as $$
declare i omg_private.ai_action_issues%rowtype;m uuid;description text;url text;begin
 select * into i from omg_private.ai_action_issues where id=issue_id for update;
 if i.mission_id is not null then return i.mission_id;end if;
 if i.state<>'waiting' or not omg_private.ai_action_allowed(i.property_id,i.channel,i.conversation) or omg_private.ai_action_topic(i.property_id,i.room_number,i.topic) is null then
 update omg_private.ai_action_issues set state='cancelled',updated_at=now() where id=i.id;return null;end if;
 url:=case when i.channel='online' then 'guest-messages.html#thread/'||i.conversation||'?property='||i.property_id else 'guest-chat.html?room='||i.conversation end;
 description:=left(case when confirmation then 'AI 안내 후 해결 여부 확인이 필요합니다. (30분 경과)' else '게스트 요청 · AI 자동 등록' end||E'\n'||coalesce(i.guest_name,'게스트')||' · '||coalesce(i.room_number,'객실 확인 필요')||E'\n문의 항목: '||(i.topic->>'title')||E'\n요청: '||coalesce(i.summary,'')||E'\n게스트 원문: '||left(coalesce(i.question,''),700)||E'\n접수: '||to_char(i.created_at at time zone 'Asia/Seoul','YYYY.MM.DD HH24:MI')||E'\n대화 열기: '||url,2000);
 insert into public.missions(business_id,property_id,title,description,timing,priority,target_employee_ids,completion_mode,creator_type,photo_required,active,due_at)
 select p.business_id,p.id,left(coalesce(nullif(i.room_number,''),'객실 확인')||' · '||case when confirmation then '해결 확인 · ' else '' end||(i.topic->>'title'),100),description,'today','normal','[]'::jsonb,'any','owner',false,true,((now() at time zone coalesce(p.timezone,'Asia/Seoul'))::date+time '23:59:59') at time zone coalesce(p.timezone,'Asia/Seoul') from public.properties p where p.id=i.property_id returning id into m;
 update omg_private.ai_action_issues set state='task',mission_id=m,error=null,updated_at=now() where id=i.id;
 return m;
end$$;

create function omg_private.ai_action_process() returns jsonb language plpgsql security definer set search_path='' as $$
declare e omg_private.ai_action_events%rowtype;i omg_private.ai_action_issues%rowtype;f jsonb;topic jsonb;k text;counted int:=0;last_time timestamptz;begin
 -- A single short worker prevents an older provider result overwriting a newer event.
 if not pg_try_advisory_xact_lock(hashtextextended('oms-ai-actions-worker',0)) then return jsonb_build_object('busy',true);end if;
 for e in select * from omg_private.ai_action_events where processed_at is null and next_attempt_at<=now() order by created_at,id limit 100 for update skip locked loop
  begin
   if omg_private.ai_action_allowed(e.property_id,e.channel,e.conversation) then
    for f in select value from jsonb_array_elements(e.payload->'followups') loop
     if f->>'state' not in('requested','unresolved','resolved') then continue;end if;
     topic:=omg_private.ai_action_topic(e.property_id,e.room_number,f);if topic is null then continue;end if;
     k:=md5((topic->>'title')||E'\n'||(topic->>'rooms'));
     select max(last_event_at) into last_time from omg_private.ai_action_issues where property_id=e.property_id and channel=e.channel and conversation=e.conversation and topic_key=k;
     if last_time>e.created_at then continue;end if;
     select * into i from omg_private.ai_action_issues where property_id=e.property_id and channel=e.channel and conversation=e.conversation and topic_key=k and state in('waiting','task') for update;
     if i.id is not null and i.mission_id is not null and (exists(select 1 from public.missions where id=i.mission_id and (not active or owner_completed_at is not null)) or exists(select 1 from public.mission_completions where mission_id=i.mission_id)) then
      update omg_private.ai_action_issues set state='closed',updated_at=now() where id=i.id;i:=null;
     end if;
     if f->>'state'='resolved' then
      if i.id is not null then
       if i.mission_id is null then update omg_private.ai_action_issues set state='resolved',last_event_at=e.created_at,updated_at=now() where id=i.id;
       else update public.missions set description=left(description,1500)||E'\n게스트 해결 확인: '||left(f->>'summary',400),updated_at=now() where id=i.mission_id;
        update omg_private.ai_action_issues set last_event_at=e.created_at,updated_at=now() where id=i.id;
       end if;
      else
       insert into omg_private.ai_action_issues(property_id,channel,conversation,topic_key,topic,room_number,guest_name,summary,state,last_event_at)
       values(e.property_id,e.channel,e.conversation,k,topic,e.room_number,e.guest_name,f->>'summary','resolved',e.created_at);
      end if;continue;
     end if;
     if i.id is null then
      insert into omg_private.ai_action_issues(property_id,channel,conversation,topic_key,topic,room_number,guest_name,question,summary,state,due_at,last_event_at)
      values(e.property_id,e.channel,e.conversation,k,topic,e.room_number,e.guest_name,e.question,f->>'summary','waiting',e.created_at+interval '30 minutes',e.created_at) returning * into i;
     else
      update omg_private.ai_action_issues set summary=f->>'summary',last_event_at=e.created_at,updated_at=now() where id=i.id;
      if i.mission_id is not null then update public.missions set description=left(description,1500)||E'\n추가 요청: '||left(f->>'summary',400),updated_at=now() where id=i.mission_id;end if;
     end if;
     if topic->>'action'='즉시 To do' or f->>'state'='unresolved' or nullif(btrim(topic->>'answer'),'') is null or e.payload->>'disposition'<>'answer' then perform omg_private.ai_action_create_task(i.id,false);end if;
    end loop;
   end if;
   update omg_private.ai_action_events set processed_at=now(),error=null where id=e.id;counted:=counted+1;
  exception when others then
   update omg_private.ai_action_events set attempts=attempts+1,error=left(sqlerrm,500),next_attempt_at=now()+interval '1 minute'*least(60,attempts+1) where id=e.id;
  end;
 end loop;
 for i in select * from omg_private.ai_action_issues where state='waiting' and due_at<=now() order by due_at limit 100 for update skip locked loop
  begin perform omg_private.ai_action_create_task(i.id,true);
  exception when others then update omg_private.ai_action_issues set error=left(sqlerrm,500),due_at=now()+interval '5 minutes' where id=i.id;end;
 end loop;
 return jsonb_build_object('processed',counted);
end$$;
select cron.schedule('oms-ai-actions','* * * * *','select omg_private.ai_action_process();');

-- Every new helper is internal-only; authenticated clients use existing checked RPCs.
revoke all on function omg_private.ai_manual_merge_actions(jsonb,jsonb),omg_private.ai_history_source(uuid,text,uuid),omg_private.ai_history_capture(),omg_private.ai_history_page(uuid,int,boolean,boolean),omg_private.ai_standard_icons(),omg_private.ai_action_capture(),omg_private.ai_action_topic(uuid,text,jsonb),omg_private.ai_action_allowed(uuid,text,text),omg_private.ai_action_create_task(uuid,boolean),omg_private.ai_action_process() from public,anon,authenticated;
commit;
