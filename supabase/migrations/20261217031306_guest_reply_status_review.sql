-- Reply completion is independent of read receipts and message direction.
create table omg_private.guest_reply_states (
 property_id uuid not null references public.properties(id) on delete cascade,
 channel text not null check(channel in ('online','qr')), thread_id text not null,
 needs_reply boolean not null default true, revision bigint not null default 1,
 review_state text not null default 'pending' check(review_state in ('pending','reviewing','ready','manual','error')),
 reason text not null default '답변 내용 확인 중', actor text, attempts int not null default 0,
 next_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 primary key(property_id,channel,thread_id)
);
alter table omg_private.guest_reply_states enable row level security;
create index guest_reply_pending on omg_private.guest_reply_states(next_at) where review_state='pending';
create table omg_private.guest_reply_reviews (
 id uuid primary key default gen_random_uuid(), property_id uuid not null references public.properties(id) on delete cascade,
 channel text not null, thread_id text not null, revision bigint not null,
 status text not null default 'leased' check(status in ('leased','finished')), expires_at timestamptz not null default now()+interval '90 seconds',
 period date not null, reserved_micro bigint not null, charged_micro bigint, result jsonb, created_at timestamptz not null default now(), finished_at timestamptz
);
alter table omg_private.guest_reply_reviews enable row level security;
create unique index guest_reply_one_lease on omg_private.guest_reply_reviews(property_id,channel,thread_id) where status='leased';
revoke all on omg_private.guest_reply_states,omg_private.guest_reply_reviews from public,anon,authenticated;

create function omg_private.reply_touch(p_property uuid,p_channel text,p_thread text) returns void language sql security definer set search_path='' as $$
 insert into omg_private.guest_reply_states(property_id,channel,thread_id,next_at) values(p_property,p_channel,p_thread,now()+interval '15 seconds')
 on conflict(property_id,channel,thread_id) do update set needs_reply=true,revision=guest_reply_states.revision+1,review_state='pending',reason='답변 내용 확인 중',actor=null,attempts=0,next_at=now()+interval '15 seconds',updated_at=now();
$$;
create function omg_private.reply_message_changed() returns trigger language plpgsql security definer set search_path='' as $$
declare prop uuid;begin
 if tg_table_name='online_messages' then
  if new.source not in ('guest','host') or new.sent_at<now()-interval '14 days' then return new;end if;
  if tg_op='UPDATE' then if (old.body,old.source,old.sent_at,old.attachment_name) is not distinct from (new.body,new.source,new.sent_at,new.attachment_name) then return new;end if;end if;
  perform omg_private.reply_touch(new.property_id,'online',new.booking_id::text);
 elsif tg_table_name='online_outbox' then
  if new.status<>'sent' then return new;end if;
  if tg_op='UPDATE' then if old.status='sent' and old.body is not distinct from new.body then return new;end if;end if;
  perform omg_private.reply_touch(new.property_id,'online',new.booking_id::text);
 else
  if new.sender_kind not in ('guest','owner','staff','ai') or new.created_at<now()-interval '14 days' then return new;end if;
  if tg_op='UPDATE' then if (old.body,old.asset_id) is not distinct from (new.body,new.asset_id) then return new;end if;end if;
  select property_id into prop from public.guest_chat_rooms where id=new.room_id;
  perform omg_private.reply_touch(prop,'qr',new.room_id::text);
 end if;return new;
end$$;
create trigger reply_message_changed after insert or update on omg_private.online_messages for each row execute function omg_private.reply_message_changed();
create trigger reply_outbox_changed after insert or update on omg_private.online_outbox for each row execute function omg_private.reply_message_changed();
create trigger reply_qr_changed after insert or update on public.guest_chat_messages for each row execute function omg_private.reply_message_changed();

create function public.guest_reply_status(p_access_token uuid,p_property_id uuid,p_channel text,p_thread_id text,p_action text default 'read',p_data jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare a jsonb:=omg_private.guest_actor(p_access_token);s omg_private.guest_reply_states%rowtype;has_guest boolean;begin
 if a is null or a->>'kind' not in ('owner','staff') or not coalesce(omg_private.guest_can_access((a->>'property_id')::uuid,p_property_id),false) then raise exception '이 지점의 메시지 권한이 없습니다.';end if;
 if p_channel not in ('online','qr') or p_action not in ('read','set') then raise exception '올바르지 않은 요청입니다.';end if;
 if p_channel='online' then
  if not exists(select 1 from omg_private.online_bookings where property_id=p_property_id and id::text=p_thread_id) then raise exception '예약을 찾을 수 없습니다.';end if;
  select exists(select 1 from omg_private.online_messages where property_id=p_property_id and booking_id=p_thread_id::bigint and source='guest') into has_guest;
 else
  if not exists(select 1 from public.guest_chat_rooms where property_id=p_property_id and id::text=p_thread_id) then raise exception '대화를 찾을 수 없습니다.';end if;
  select exists(select 1 from public.guest_chat_messages where room_id=p_thread_id::uuid and sender_kind='guest') into has_guest;
 end if;
 insert into omg_private.guest_reply_states(property_id,channel,thread_id,needs_reply,review_state,reason) values(p_property_id,p_channel,p_thread_id,has_guest,case when has_guest then 'pending' else 'ready' end,case when has_guest then '답변 내용 확인 중' else '수신한 게스트 메시지 없음' end) on conflict do nothing;
 select * into s from omg_private.guest_reply_states where property_id=p_property_id and channel=p_channel and thread_id=p_thread_id for update;
 if p_action='set' then
  if jsonb_typeof(p_data->'needs_reply') is distinct from 'boolean' then raise exception '회신상태를 선택해주세요.';end if;
  if (p_data->>'revision')::bigint is distinct from s.revision then raise exception '새 메시지 또는 상태 변경이 있습니다. 확인 후 다시 선택해주세요.';end if;
  update omg_private.guest_reply_states set needs_reply=(p_data->>'needs_reply')::boolean,revision=revision+1,review_state='manual',reason='직원이 직접 지정',actor=a->>'key',updated_at=now() where property_id=p_property_id and channel=p_channel and thread_id=p_thread_id returning * into s;
 end if;
 return jsonb_build_object('ok',true,'needs_reply',s.needs_reply,'revision',s.revision,'review_state',s.review_state,'reason',s.reason,'updated_at',s.updated_at);
end$$;
revoke all on function public.guest_reply_status(uuid,uuid,text,text,text,jsonb) from public;
grant execute on function public.guest_reply_status(uuid,uuid,text,text,text,jsonb) to anon,authenticated,service_role;

create function public.guest_reply_review_finish(p_id uuid,p_result jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare j omg_private.guest_reply_reviews%rowtype;cost bigint;it bigint;ot bigint;ct bigint;good boolean;begin
 select * into j from omg_private.guest_reply_reviews where id=p_id for update;
 if not found or j.status<>'leased' then return jsonb_build_object('ok',true,'already_finished',true);end if;
 perform 1 from omg_private.ai_wallets where property_id=j.property_id for update;
 it:=greatest(0,coalesce((p_result->>'input_tokens')::bigint,0));ot:=greatest(0,coalesce((p_result->>'output_tokens')::bigint,0));ct:=least(it,greatest(0,coalesce((p_result->>'cached_tokens')::bigint,0)));
 cost:=least(j.reserved_micro,case when coalesce((p_result->>'estimated')::boolean,false) then j.reserved_micro else ceil((it-ct)*0.10+ct*0.01+ot*0.50)::bigint end);
 update omg_private.ai_wallets set balance_micro=balance_micro+j.reserved_micro-cost,updated_at=now() where property_id=j.property_id;
 update omg_private.ai_usage_month set reserved_micro=greatest(0,reserved_micro-j.reserved_micro),used_micro=used_micro+cost,responses=responses+case when cost>0 then 1 else 0 end,input_tokens=input_tokens+it,output_tokens=output_tokens+ot where property_id=j.property_id and month=j.period;
 good:=jsonb_typeof(p_result->'needs_reply')='boolean' and coalesce((p_result->>'confident')::boolean,false) and not(p_result?'error');
 update omg_private.guest_reply_states set needs_reply=case when good then (p_result->>'needs_reply')::boolean else true end,
 review_state=case when good then 'ready' when attempts<2 then 'pending' else 'error' end,
 reason=case when good then left(coalesce(p_result->>'reason','답변 내용 확인 완료'),300) else '자동 검토 미완료 · 직원 확인 필요' end,next_at=now()+interval '2 minutes',updated_at=now()
 where property_id=j.property_id and channel=j.channel and thread_id=j.thread_id and revision=j.revision and review_state='reviewing';
 update omg_private.guest_reply_reviews set status='finished',charged_micro=cost,result=p_result,finished_at=now() where id=j.id;
 return jsonb_build_object('ok',true);
end$$;

create function public.guest_reply_review_claim() returns jsonb language plpgsql security definer set search_path='' as $$
declare s omg_private.guest_reply_states%rowtype;j omg_private.guest_reply_reviews%rowtype;w omg_private.ai_wallets%rowtype;h jsonb;reservation bigint;v_month date;has_guest boolean;begin
 select * into j from omg_private.guest_reply_reviews where status='leased' and expires_at<now() order by expires_at limit 1;
 if found then return public.guest_reply_review_finish(j.id,'{"estimated":true,"error":"timeout"}')||'{"skip":true}'::jsonb;end if;
 select q.* into s from omg_private.guest_reply_states q where q.review_state='pending' and q.next_at<=now() and not exists(select 1 from omg_private.guest_reply_reviews x where x.property_id=q.property_id and x.channel=q.channel and x.thread_id=q.thread_id and x.status='leased') order by q.next_at for update skip locked limit 1;
 if not found then return '{"ok":true,"empty":true}'::jsonb;end if;
 if s.channel='online' then
  select coalesce(jsonb_agg(to_jsonb(x) order by x.at,x.message_id),'[]') into h from (
   select * from (
    select m.id::text message_id,m.sent_at at,case when m.source='guest' then 'guest' else 'host' end role,left(m.body,2000) content,length(m.body)>2000 truncated,m.attachment_name is not null attachment from omg_private.online_messages m where m.property_id=s.property_id and m.booking_id=s.thread_id::bigint and m.source in ('guest','host')
    union all
    select o.id::text,o.updated_at,'host',left(o.body,2000),length(o.body)>2000,false from omg_private.online_outbox o where o.property_id=s.property_id and o.booking_id=s.thread_id::bigint and o.status='sent' and not exists(select 1 from omg_private.online_messages m where m.property_id=o.property_id and m.booking_id=o.booking_id and m.source='host' and (m.id::text=o.result->'remote'->>'id' or m.body=o.body and abs(extract(epoch from m.sent_at-o.updated_at))<300))
   )z order by at desc,message_id desc limit 32
  )x;
 else
  select coalesce(jsonb_agg(to_jsonb(x) order by x.at,x.message_id),'[]') into h from(select m.seq::text message_id,m.created_at at,case when m.sender_kind='guest' then 'guest' else 'host' end role,left(m.body,2000) content,length(m.body)>2000 truncated,m.asset_id is not null attachment from public.guest_chat_messages m where m.room_id=s.thread_id::uuid and m.sender_kind in ('guest','owner','staff','ai') order by m.seq desc limit 32)x;
 end if;
 select exists(select 1 from jsonb_array_elements(h) x where x->>'role'='guest') into has_guest;
 if not has_guest and ((s.channel='online' and exists(select 1 from omg_private.online_messages where property_id=s.property_id and booking_id=s.thread_id::bigint and source='guest')) or (s.channel='qr' and exists(select 1 from public.guest_chat_messages where room_id=s.thread_id::uuid and sender_kind='guest'))) then update omg_private.guest_reply_states set needs_reply=true,review_state='error',reason='최근 대화만으로 판단 불가 · 직원 확인 필요' where property_id=s.property_id and channel=s.channel and thread_id=s.thread_id;return '{"ok":true,"skip":true}'::jsonb;end if;
 if not has_guest then update omg_private.guest_reply_states set needs_reply=false,review_state='ready',reason='수신한 게스트 메시지 없음',updated_at=now() where property_id=s.property_id and channel=s.channel and thread_id=s.thread_id;return '{"ok":true,"skip":true}'::jsonb;end if;
 reservation:=ceil((octet_length(h::text)+8000)*0.125+768*0.50)::bigint;
 perform omg_private.ai_refresh_month(s.property_id);
 select * into w from omg_private.ai_wallets where property_id=s.property_id for update;
 v_month:=omg_private.ai_month();insert into omg_private.ai_usage_month(property_id,month) values(s.property_id,v_month) on conflict do nothing;
 if w.property_id is null or not w.enabled or w.balance_micro-coalesce((select sum(reserved_micro) from omg_private.ai_jobs where property_id=s.property_id and status='leased' and period=v_month),0)<reservation or w.monthly_limit_micro-(select used_micro+reserved_micro from omg_private.ai_usage_month where property_id=s.property_id and month=v_month)<reservation or not exists(select 1 from omg_private.ai_provider where enabled and vault_id is not null) then
  update omg_private.guest_reply_states set needs_reply=true,review_state='error',reason='AI 연결·사용 한도 확인 필요 · 직접 상태를 선택할 수 있습니다.',updated_at=now() where property_id=s.property_id and channel=s.channel and thread_id=s.thread_id;return '{"ok":true,"skip":true}'::jsonb;
 end if;
 update omg_private.ai_wallets set balance_micro=balance_micro-reservation where property_id=s.property_id;
 update omg_private.ai_usage_month set reserved_micro=reserved_micro+reservation where property_id=s.property_id and month=v_month;
 insert into omg_private.guest_reply_reviews(property_id,channel,thread_id,revision,period,reserved_micro) values(s.property_id,s.channel,s.thread_id,s.revision,v_month,reservation) returning * into j;
 update omg_private.guest_reply_states set review_state='reviewing',attempts=attempts+1 where property_id=s.property_id and channel=s.channel and thread_id=s.thread_id;
 return jsonb_build_object('ok',true,'id',j.id,'history',h,'previous_reason',s.reason);
end$$;
revoke all on function public.guest_reply_review_claim(),public.guest_reply_review_finish(uuid,jsonb),omg_private.reply_touch(uuid,text,text),omg_private.reply_message_changed() from public,anon,authenticated;
grant execute on function public.guest_reply_review_claim(),public.guest_reply_review_finish(uuid,jsonb) to service_role;

-- Existing active threads are reviewed once; opening a list never invokes the model.
insert into omg_private.guest_reply_states(property_id,channel,thread_id)
select distinct property_id,'online',booking_id::text from omg_private.online_messages where sent_at>=now()-interval '7 days'
on conflict do nothing;
insert into omg_private.guest_reply_states(property_id,channel,thread_id)
select distinct r.property_id,'qr',r.id::text from public.guest_chat_rooms r join public.guest_chat_messages m on m.room_id=r.id where m.created_at>=now()-interval '7 days' and m.sender_kind<>'system'
on conflict do nothing;

CREATE OR REPLACE FUNCTION omg_private.online_inbox_followup(p_property uuid, p_action text, p_data jsonb, p_timezone text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare v_from date:=nullif(p_data->>'message_from','')::date;v_to date:=nullif(p_data->>'message_to','')::date;tz text:=coalesce(nullif(p_timezone,''),'Asia/Seoul');local_day date;result jsonb;search_text text:=btrim(coalesce(p_data->>'search_query',''));search_field text:=coalesce(nullif(p_data->>'search_field',''),'name');begin
 if char_length(search_text)>100 or search_field not in('name','content') then raise exception '검색 대상과 검색어(100자 이내)를 확인해주세요.';end if;

 if (v_from is null)<>(v_to is null) or v_to<v_from then raise exception '조회 기간을 확인해주세요.';end if;
 if coalesce(p_data->>'direction','all') not in('all','guest','host') then raise exception '수신·발신 구분을 확인해주세요.';end if;
 if p_data ? 'stay_types' and (jsonb_typeof(p_data->'stay_types')<>'array' or exists(select 1 from jsonb_array_elements_text(p_data->'stay_types') x where x not in('checkin','staying','checkout','other'))) then raise exception '숙박 구분을 확인해주세요.';end if;
 local_day:=(now() at time zone tz)::date;
 if p_action='unread' then
  return jsonb_build_object('ok',true,'unread',(select count(*) from omg_private.online_messages m where m.property_id=p_property and m.source='guest' and m.read_at is null and (v_from is null or m.sent_at >= (v_from::timestamp at time zone tz) and m.sent_at < ((v_to+1)::timestamp at time zone tz))));
 end if;
 with latest as (
  select distinct on(m.booking_id) m.booking_id,m.sent_at,m.body preview,m.id message_id,m.source,
   coalesce(b.guest_name,'예약 #'||m.booking_id) guest_name,b.room_name,b.arrival,b.departure,b.status,b.channel
  from omg_private.online_messages m left join omg_private.online_bookings b on b.property_id=m.property_id and b.id=m.booking_id
  where m.property_id=p_property and (coalesce(p_data->>'direction','all')='all' or m.source=p_data->>'direction')
   and (v_from is null or m.sent_at >= (v_from::timestamp at time zone tz) and m.sent_at < ((v_to+1)::timestamp at time zone tz))
   and (not (p_data ? 'statuses') or coalesce(nullif(b.status,''),'unknown') in(select jsonb_array_elements_text(p_data->'statuses')))
   and (not (p_data ? 'stay_types')
    or p_data->'stay_types' ? 'checkin' and b.arrival=local_day
    or p_data->'stay_types' ? 'staying' and b.arrival<local_day and b.departure>local_day
    or p_data->'stay_types' ? 'checkout' and b.departure=local_day
    or p_data->'stay_types' ? 'other' and not(coalesce(b.arrival=local_day,false) or coalesce(b.arrival<local_day and b.departure>local_day,false) or coalesce(b.departure=local_day,false)))
   and (search_text='' or case when search_field='name' then strpos(lower(coalesce(b.guest_name,'')),lower(search_text))>0
    else strpos(lower(coalesce(m.body,'')),lower(search_text))>0 end)
  order by m.booking_id,m.sent_at desc,m.id desc
 ), enriched as (
  select l.*,u.unread,g.sent_at last_guest_at,
   coalesce(not rs.needs_reply,g.id is null) replied,rs.review_state reply_review_state,rs.reason reply_reason,
   (select count(*) from omg_private.online_outbox o where o.property_id=p_property and o.booking_id=l.booking_id and o.status='draft') drafts,
   (select o.original_body from omg_private.online_outbox o where o.property_id=p_property and o.booking_id=l.booking_id and o.status='sent' and o.original_body is not null and l.source='host' and ((o.result->'remote'->>'id')=l.message_id::text or ((o.result->'remote'->>'id') is null and o.body=l.preview and abs(extract(epoch from o.updated_at-l.sent_at))<300)) order by o.updated_at desc limit 1) original_body
  from latest l left join omg_private.guest_reply_states rs on rs.property_id=p_property and rs.channel='online' and rs.thread_id=l.booking_id::text
  left join lateral(select m.id,m.sent_at from omg_private.online_messages m where m.property_id=p_property and m.booking_id=l.booking_id and m.source='guest' order by m.sent_at desc,m.id desc limit 1)g on true
  cross join lateral(select count(*) unread from omg_private.online_messages m where m.property_id=p_property and m.booking_id=l.booking_id and m.source='guest' and m.read_at is null and (v_from is null or m.sent_at >= (v_from::timestamp at time zone tz) and m.sent_at < ((v_to+1)::timestamp at time zone tz)))u
 ), selected as (
  select e.*,not e.replied needs_reply from enriched e
  where (not coalesce((p_data->>'unread_only')::boolean,false) or e.unread>0)
   and (not coalesce((p_data->>'unreplied_only')::boolean,false) or not e.replied)
  order by e.sent_at desc,e.booking_id desc limit 300 offset greatest(0,least(15000,coalesce((p_data->>'offset')::int,0)))
 )select coalesce(jsonb_agg(to_jsonb(s) order by s.sent_at desc,s.booking_id desc),'[]') into result from selected s;
 return jsonb_build_object('ok',true,'threads',result,'synced_at',(select synced_at from omg_private.online_connections where property_id=p_property));
end$function$

;

CREATE OR REPLACE FUNCTION omg_private.guest_message_inbox(p_access_token uuid, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a jsonb:=omg_private.guest_actor(p_access_token);home uuid;prop uuid;lo date;hi date;result jsonb;search_text text:=btrim(coalesce(p_data->>'search_query',''));search_field text:=coalesce(nullif(p_data->>'search_field',''),'name');begin
 if char_length(search_text)>100 or search_field not in('name','content') then raise exception '검색 대상과 검색어(100자 이내)를 확인해주세요.';end if;

 if a is null then raise exception '직원 로그인이 필요합니다.';end if;
 home:=(a->>'property_id')::uuid;prop:=nullif(p_data->>'property_id','')::uuid;
 if prop is not null and not coalesce(omg_private.guest_can_access(home,prop),false) then raise exception '이 지점의 메시지 권한이 없습니다.';end if;
 lo:=nullif(p_data->>'message_from','')::date;hi:=nullif(p_data->>'message_to','')::date;
 if hi<lo then raise exception '조회 기간을 확인해주세요.';end if;
 select coalesce(jsonb_agg(to_jsonb(page) order by page.sent_at desc,page.booking_id),'[]') into result from (select * from (
  select 'qr' kind,r.id::text booking_id,r.property_id,p.name property_name,r.guest_name,r.room_number room_name,r.check_in arrival,r.check_out departure,'qr' status,
   m.id::text message_id,m.seq,case when m.sender_kind='guest' then 'guest' else 'host' end source,m.created_at sent_at,
   case when m.body='' and m.asset_id is not null then '사진' else m.body end preview,
   (select count(*) from public.guest_chat_messages u where u.room_id=r.id and u.sender_kind='guest' and u.seq>coalesce((select gr.last_seq from public.guest_chat_reads gr where gr.room_id=r.id and gr.actor_key=a->>'key'),0)) unread,
   coalesce(not rs.needs_reply,not exists(select 1 from public.guest_chat_messages g where g.room_id=r.id and g.sender_kind='guest')) replied,
   coalesce(rs.needs_reply,exists(select 1 from public.guest_chat_messages g where g.room_id=r.id and g.sender_kind='guest')) needs_reply,
   rs.review_state reply_review_state,rs.reason reply_reason
  from public.guest_chat_rooms r join public.properties p on p.id=r.property_id
  left join omg_private.guest_reply_states rs on rs.property_id=r.property_id and rs.channel='qr' and rs.thread_id=r.id::text
  cross join lateral(select g.* from public.guest_chat_messages g where g.room_id=r.id and g.sender_kind<>'system'
   and (coalesce(p_data->>'direction','all')='all' or (p_data->>'direction'='guest' and g.sender_kind='guest') or (p_data->>'direction'='host' and g.sender_kind in('staff','owner','ai')))
   and (search_text='' or (
    (lo is null or g.created_at >= (lo::timestamp at time zone p.timezone))
    and (hi is null or g.created_at < ((hi+1)::timestamp at time zone p.timezone))
    and case when search_field='name' then strpos(lower(coalesce(r.guest_name,'')),lower(search_text))>0
      else strpos(lower(coalesce(g.body,'')),lower(search_text))>0 end))
   order by g.seq desc limit 1)m
  where coalesce(omg_private.guest_can_access(home,r.property_id),false) and (prop is null or r.property_id=prop)
   and (lo is null or (m.created_at at time zone p.timezone)::date>=lo) and (hi is null or (m.created_at at time zone p.timezone)::date<=hi)
   and (not(p_data?'stay_types') or case
     when r.check_in=(now() at time zone p.timezone)::date then 'checkin'
     when r.check_out=(now() at time zone p.timezone)::date then 'checkout'
     when r.check_in<(now() at time zone p.timezone)::date and r.check_out>(now() at time zone p.timezone)::date then 'staying' else 'other' end in(select jsonb_array_elements_text(p_data->'stay_types')))
 )x where (not coalesce((p_data->>'unread_only')::boolean,false) or x.unread>0) and (not coalesce((p_data->>'unreplied_only')::boolean,false) or not x.replied) order by x.sent_at desc,x.booking_id limit 300 offset greatest(0,least(coalesce((p_data->>'offset')::int,0),15000)))page;
 return jsonb_build_object('ok',true,'threads',result,'properties',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name)),'[]') from public.properties p where omg_private.guest_can_access(home,p.id)));
end$function$

;
-- Reserve initial generation, one correction and two language checks.
do $budget$
declare d text;old text;updated text;name text;begin
 for name,old,updated in select * from (values
 ('omg_private.ai_claim()', 'reservation:=ceil(', 'reservation:=2*ceil('),
 ('omg_private.online_internal(text,uuid,jsonb)', 'v_res:=ceil(', 'v_res:=2*ceil('),
 ('public.guest_ai_manual_test(uuid,text,jsonb)', 'reserve:=ceil(', 'reserve:=2*ceil(')
 )v(n,o,u) loop
  if to_regprocedure(name) is null then continue;end if;
  d:=pg_get_functiondef(to_regprocedure(name));
  if position(old in d)=0 then raise exception 'Language review budget expression changed: %',name;end if;
  d:=replace(d,old,updated);
  if name='omg_private.ai_claim()' then
   d:=replace(d,'2048*0.50)::bigint;','2048*0.50)::bigint+ceil((octet_length(history::text)+24000)*0.25+1536*0.50)::bigint;');
   d:=replace(d,'interval ''90 seconds''','interval ''180 seconds''');
  elsif name like '%online_internal%' then
   d:=replace(d,'interval ''90 seconds''','interval ''180 seconds''');
   d:=replace(d,'2048*0.5)::bigint;','2048*0.5)::bigint+ceil((octet_length(history::text)+24000)*0.25+1536*0.50)::bigint;');
  else
   d:=replace(d,'2048*0.50)::bigint;','2048*0.50)::bigint+ceil((octet_length(job::text)+24000)*0.25+1536*0.50)::bigint;');
   d:=replace(d,'interval ''2 minutes''','interval ''3 minutes''');
  end if;execute d;
 end loop;
end$budget$;
