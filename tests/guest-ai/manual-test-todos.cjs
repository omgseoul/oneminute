const {setup,id}=require('../bot-briefing/setup.cjs'),assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
 const db=await setup({monthly:true});
 for(const n of ['guest_ai_property_selection','guest_ai_manual_rooms','guest_ai_manual_test','beds24_arrival_estimates','guest_ai_usage_history'])await db.exec(fs.readFileSync('supabase/setup/'+n+'.sql','utf8'));
 await db.exec(fs.readFileSync('supabase/migrations/20261127034904_beds24_ai_auto_reply.sql','utf8'));
 await db.exec(`create table public.mission_completions(id uuid primary key default gen_random_uuid(),mission_id uuid,completed_at timestamptz);create table omg_private.booking_icon_presets(property_id uuid primary key,presets jsonb,updated_at timestamptz);create table omg_private.booking_ai_controls(property_id uuid,booking_id bigint,enabled boolean);alter table public.missions add column if not exists completion_mode text default 'all';alter table public.missions add column if not exists owner_completed_at timestamptz;`);
 const p=id(1),p2=id(2),owner=id(3),token=id(4);
 await db.query("insert into properties(id,name,management_number)values($1,'Own',1),($2,'Other',2)",[p,p2]);
 await db.query("insert into owners(id,property_id,display_name)values($1,$2,'Owner')",[owner,p]);
 await db.query("insert into owner_sessions(owner_id,property_id,login_token_hash,token_expires_at)values($1,$2,omg_private.token_hash($3),'infinity')",[owner,p,token]);
 await db.query("insert into omg_private.ai_settings(property_id,data)values($1,$2)",[p,JSON.stringify([{number:'1',category:'시설',title:'변기 막힘',rooms:'전체',answer:'안내'}])]);
 const sql=fs.readFileSync('supabase/migrations/20261208013022_ai_actions_history_icons.sql','utf8');await db.exec(sql);
 const q=async(s,a=[])=>(await db.query(s,a)).rows;
 const first=async(s,a=[])=>(await q(s,a))[0];
 await db.exec(fs.readFileSync('supabase/migrations/20261208052434_ai_manual_test_todos.sql','utf8'));
 const call=async(action,data={},t=token)=>(await first('select public.guest_ai_manual_test($1,$2,$3) v',[t,action,JSON.stringify({property_id:p,...data})])).v;
 await db.query("select public.guest_ai_owner($1,'get',$2)",[token,JSON.stringify({property_id:p})]);
 await db.exec("insert into omg_private.ai_provider(singleton,enabled,vault_id)values(true,true,gen_random_uuid()) on conflict(singleton)do update set enabled=true,vault_id=excluded.vault_id");
 await db.query('update omg_private.ai_wallets set enabled=true,monthly_limit_micro=1000000 where property_id=$1',[p]);
 const topic={number:'95',title:'온수 사용·뜨거운 물이 안 나올 때',rooms:'전체',answer:'',action:'즉시 To do'};
 let seq=200;
 async function prepare(row=topic){await db.exec("update omg_private.ai_manual_tests set created_at=now()-interval '1 minute'");const ident=id(++seq);return call('prepare',{id:ident,data:[row],prompt:'매뉴얼 안내',question:'뜨거운물이 안나와요',room_number:'304'});}
 function result(row=topic,extra={}){return {reply:'',disposition:'urgent',alert_kind:'emergency',followups:[{source:'1',title:row.title,rooms:row.rooms,action:row.action,state:'requested',summary:'온수가 나오지 않아 확인 요청'}],input_tokens:1000,output_tokens:100,...extra};}
 const process=()=>q('select omg_private.ai_action_process()'),tasks=()=>q('select * from missions');
 const preview=await prepare();assert.equal(preview.job.register_todos,true);
 // Saved automation remains off/answer-only. Unsaved editor Action still registers test work.
 assert.equal((await first('select enabled from omg_private.ai_settings where property_id=$1',[p])).enabled,false);
 let v=await call('finish',{id:preview.id,result:result()});assert.equal(v.todos.state,'queued');const charged=v.credits;
 await process();v=await call('status',{id:preview.id});assert.equal(v.todos.state,'ready');assert.equal(v.todos.items[0].state,'task');
 assert.equal((await tasks()).length,1);const task=(await tasks())[0];assert(task.title.startsWith('[모의테스트] 304'));assert(task.description.includes('실제 등록된 업무'));assert(!task.description.includes('guest-chat.html?room='));assert(task.description.includes('guest-ai-settings.html?property_id='+p));assert.equal(task.completion_mode,'any');assert.equal(task.property_id,p);
 await call('finish',{id:preview.id,result:result()});await call('status',{id:preview.id});await process();assert.equal((await tasks()).length,1);assert.equal((await call('status',{id:preview.id})).credits,charged);
 await assert.rejects(()=>call('status',{id:preview.id,property_id:p2}),/권한/);await assert.rejects(()=>call('status',{id:preview.id},id(99)),/로그인/);
 await db.exec('set role anon');await assert.rejects(()=>call('status',{id:preview.id}),/permission/);await assert.rejects(()=>q('select omg_private.ai_manual_test_todos($1,$2)',[p,preview.id]),/permission/);await db.exec('reset role');
 for(const role of ['anon','authenticated']){const rights=await first("select has_function_privilege($1,'public.guest_ai_manual_test(uuid,text,jsonb)','execute') allowed",[role]);assert.equal(rights.allowed,false);}
 // Old previews and failed inference never create work, even if followups are present.
 const old=await prepare();await db.query("update omg_private.ai_manual_tests set job=job-'register_todos' where id=$1",[old.id]);assert.equal((await call('finish',{id:old.id,result:result()})).todos.state,'none');
 const failed=await prepare();await call('finish',{id:failed.id,result:result(topic,{error:'inference failed'})});await process();assert.equal((await tasks()).length,1);
 const only={...topic,action:'답변만',answer:'안내'};const answerOnly=await prepare(only);await call('finish',{id:answerOnly.id,result:result(only)});await process();assert.equal((await tasks()).length,1,'server rejects forged answer-only followups');
 const wrong=await prepare();await call('finish',{id:wrong.id,result:result({...topic,title:'unregistered topic'})});await process();assert.equal((await tasks()).length,1,'validate snapshot title/source/action');
 const waitTopic={...topic,action:'미해결 시 To do',answer:'온수 손잡이를 확인해주세요.'};const waiting=await prepare(waitTopic);
 await call('finish',{id:waiting.id,result:result(waitTopic,{disposition:'answer',reply:'온수 손잡이를 확인해주세요.'})});await process();assert.equal((await tasks()).length,1);assert.equal((await call('status',{id:waiting.id})).todos.items[0].state,'waiting');
 await db.query("update omg_private.ai_action_issues set due_at=now()-interval '1 minute' where conversation=$1",[waiting.id]);await process();assert.equal((await tasks()).length,2);assert((await tasks()).some(t=>t.title.includes('[모의테스트] 304 · 해결 확인')));
 // Task notification failures are retried without rolling back completed AI billing.
 await db.exec("create function public.fixture_task_failure() returns trigger language plpgsql as $$begin raise exception 'notification unavailable';end$$;create trigger fixture_task_failure before insert on missions for each row execute function public.fixture_task_failure();");
 const retry=await prepare();await call('finish',{id:retry.id,result:result()});await process();v=await call('status',{id:retry.id});assert.equal(v.status,'completed');assert.equal(v.todos.state,'retrying');assert(v.credits>0);
 await db.exec('drop trigger fixture_task_failure on missions;update omg_private.ai_action_events set next_attempt_at=now() where processed_at is null');await process();assert.equal((await tasks()).length,3);assert.equal((await call('status',{id:retry.id})).todos.items[0].state,'task');
 // Separate runs have separate test tasks; no real guest/emergency path is invoked.
 for(const table of ['guest_chat_messages','property_messages','omg_private.online_outbox','omg_private.ai_alerts'])assert.equal((await first('select count(*) n from '+table)).n,0,table);
 console.log('PASS: real mock tasks, editor snapshot, idempotency/billing, owner/property authorization, old/failed/answer-only exclusion, unresolved timeout, retry isolation, no guest/emergency delivery');await db.close();
})().catch(e=>{console.error(e.message,e.stack);process.exitCode=1});
