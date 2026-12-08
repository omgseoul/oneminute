begin;
-- Mock tests use the durable Action worker, but never guest delivery or emergency alerts.
alter table omg_private.ai_action_events drop constraint ai_action_events_channel_check;
alter table omg_private.ai_action_events add constraint ai_action_events_channel_check check(channel in('qr','online','test'));

-- An editor preview must validate against its scoped, immutable input snapshot,
-- including unsaved Actions, rather than the property's live automation settings.
create function omg_private.ai_action_context_topic(prop uuid,ch text,conv text,room text,topic jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
declare result jsonb;begin
 if ch<>'test' then return omg_private.ai_action_topic(prop,room,topic);end if;
 select v into result from omg_private.ai_manual_tests t cross join lateral jsonb_array_elements(t.job->'data')v
 where t.property_id=prop and t.id=conv::uuid and t.status='completed' and t.job->>'register_todos'='true'
 and v->>'id'=coalesce(topic->>'source',topic->>'id') and v->>'title'=topic->>'title' and v->>'rooms'=topic->>'rooms'
 and v->>'action'=topic->>'action' and v->>'action' in('즉시 To do','미해결 시 To do') limit 1;
 return result;
end$$;

create function omg_private.ai_manual_test_capture() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status<>'completed' or old.status='completed' or new.job->>'register_todos' is distinct from 'true'
 or new.result ? 'error' or jsonb_typeof(new.result->'followups') is distinct from 'array' then return new;end if;
 if jsonb_array_length(new.result->'followups')=0 then return new;end if;
 insert into omg_private.ai_action_events(property_id,channel,source_id,conversation,room_number,guest_name,question,payload)
 values(new.property_id,'test',new.id,new.id::text,new.job->>'room_number','모의테스트',left(new.job#>>'{history,0,content}',1500),new.result)
 on conflict(property_id,channel,source_id)do nothing;
 return new;
end$$;
create trigger ai_manual_test_capture after update on omg_private.ai_manual_tests for each row execute function omg_private.ai_manual_test_capture();

-- This helper is reachable only through the existing owner-authorized status RPC.
create function omg_private.ai_manual_test_todos(prop uuid,test_id uuid) returns jsonb language plpgsql stable set search_path='' as $$
declare e omg_private.ai_action_events%rowtype;items jsonb;begin
 select * into e from omg_private.ai_action_events where property_id=prop and channel='test' and source_id=test_id;
 select coalesce(jsonb_agg(jsonb_build_object('title',i.topic->>'title','action',i.topic->>'action',
 'state',case when i.state='task' and m.id is null then 'removed' else i.state end,'mission_id',m.id,'due_at',i.due_at,
 'retrying',i.error is not null) order by i.created_at,i.id),'[]') into items
 from omg_private.ai_action_issues i left join public.missions m on m.id=i.mission_id
 where i.property_id=prop and i.channel='test' and i.conversation=test_id::text;
 return jsonb_build_object('state',case when e.id is null then 'none' when e.processed_at is null then case when e.error is null then 'queued' else 'retrying' end else 'ready' end,'items',items);
end$$;

-- Patch existing service-only RPCs in place, preserving their grants and all live routes.
do $patch$
declare def text;old text;replacement text;begin
 def:=pg_get_functiondef('omg_private.ai_action_allowed(uuid,text,text)'::regprocedure);
 old:='select case when ch=''online'' then';
 replacement:='select case when ch=''test'' then exists(select 1 from omg_private.ai_manual_tests t where t.property_id=prop and t.id=conv::uuid and t.status=''completed'' and t.job->>''register_todos''=''true'') when ch=''online'' then';
 if strpos(def,old)=0 then raise exception 'ai_action_allowed patch anchor missing';end if;
 execute replace(def,old,replacement);

 def:=pg_get_functiondef('omg_private.ai_action_process()'::regprocedure);
 old:='omg_private.ai_action_topic(e.property_id,e.room_number,f)';
 if strpos(def,old)=0 then raise exception 'ai_action_process patch anchor missing';end if;
 execute replace(def,old,'omg_private.ai_action_context_topic(e.property_id,e.channel,e.conversation,e.room_number,f)');

 def:=pg_get_functiondef('omg_private.ai_action_create_task(uuid,boolean)'::regprocedure);
 old:='omg_private.ai_action_topic(i.property_id,i.room_number,i.topic)';
 if strpos(def,old)=0 then raise exception 'ai_action_create_task topic anchor missing';end if;
 def:=replace(def,old,'omg_private.ai_action_context_topic(i.property_id,i.channel,i.conversation,i.room_number,i.topic)');
 old:='url:=case when i.channel=''online'' then';
 if strpos(def,old)=0 then raise exception 'ai_action_create_task URL anchor missing';end if;
 def:=replace(def,old,'url:=case when i.channel=''test'' then ''guest-ai-settings.html?property_id=''||i.property_id when i.channel=''online'' then');
 old:='description:=left(case when confirmation then';
 if strpos(def,old)=0 then raise exception 'ai_action_create_task description anchor missing';end if;
 def:=replace(def,old,'description:=left(case when i.channel=''test'' then ''[모의테스트] 실제 등록된 업무입니다. 테스트 확인 후 완료 처리해주세요.''||E''\n'' else '''' end||case when confirmation then');
 def:=replace(def,'E''\n대화 열기: ''||url','E''\n''||case when i.channel=''test'' then ''AI 설정: '' else ''대화 열기: '' end||url');
 old:='select p.business_id,p.id,left(coalesce(nullif(i.room_number,''''),''객실 확인'')';
 if strpos(def,old)=0 then raise exception 'ai_action_create_task title anchor missing';end if;
 def:=replace(def,old,'select p.business_id,p.id,left(case when i.channel=''test'' then ''[모의테스트] '' else '''' end||coalesce(nullif(i.room_number,''''),''객실 확인'')');
 execute def;

 def:=pg_get_functiondef('public.guest_ai_manual_test(uuid,text,jsonb)'::regprocedure);
 old:='job:=jsonb_build_object(''room_number'',';
 if strpos(def,old)=0 then raise exception 'guest_ai_manual_test job anchor missing';end if;
 def:=replace(def,old,'job:=jsonb_build_object(''register_todos'',true,''room_number'',');
 old:='''credits'',j.charged_micro/1000.0,''usage'',omg_private.ai_summary(prop)';
 if strpos(def,old)=0 then raise exception 'guest_ai_manual_test status anchor missing';end if;
 def:=replace(def,old,'''credits'',j.charged_micro/1000.0,''todos'',omg_private.ai_manual_test_todos(prop,j.id),''usage'',omg_private.ai_summary(prop)');
 execute def;
end$patch$;

revoke all on function omg_private.ai_action_context_topic(uuid,text,text,text,jsonb),omg_private.ai_manual_test_capture(),omg_private.ai_manual_test_todos(uuid,uuid) from public,anon,authenticated;
commit;
