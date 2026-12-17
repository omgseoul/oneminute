const {PGlite}=require('@electric-sql/pglite'),fs=require('fs'),assert=require('node:assert/strict');
(async()=>{
const db=new PGlite();const p='00000000-0000-0000-0000-000000000001',other='00000000-0000-0000-0000-000000000002';
await db.exec(`create role anon;create role authenticated;create role service_role;create schema omg_private;
create table properties(id uuid primary key,name text,timezone text default 'Asia/Seoul');
create table omg_private.online_messages(property_id uuid,id bigint,booking_id bigint,source text,body text,sent_at timestamptz,attachment_name text,read_at timestamptz);
create table omg_private.online_outbox(id uuid primary key,property_id uuid,booking_id bigint,body text,status text,result jsonb,updated_at timestamptz,original_body text);
create table omg_private.online_bookings(property_id uuid,id bigint,guest_name text,room_name text,arrival date,departure date,status text,channel text);
create table omg_private.online_connections(property_id uuid,synced_at timestamptz);
create table guest_chat_rooms(id uuid primary key,property_id uuid,guest_name text,room_number text,check_in date,check_out date);
create table guest_chat_messages(id uuid default gen_random_uuid(),seq bigint generated always as identity,room_id uuid,sender_kind text,body text,asset_id uuid,created_at timestamptz default now());
create table guest_chat_reads(room_id uuid,actor_key text,last_seq bigint);
create table omg_private.ai_wallets(property_id uuid primary key,enabled boolean default true,balance_micro bigint default 1000000,monthly_limit_micro bigint default 1000000,updated_at timestamptz);
create table omg_private.ai_usage_month(property_id uuid,month date,used_micro bigint default 0,reserved_micro bigint default 0,responses int default 0,input_tokens bigint default 0,output_tokens bigint default 0,primary key(property_id,month));
create table omg_private.ai_jobs(property_id uuid,status text,period date,reserved_micro bigint);
create table omg_private.ai_provider(enabled boolean,vault_id uuid);
create function omg_private.ai_month() returns date language sql as $$select date_trunc('month',now())::date$$;
create function omg_private.ai_refresh_month(uuid) returns void language sql as $$select$$;
create function omg_private.guest_actor(uuid) returns jsonb language sql as $$select case when $1='${p}' then jsonb_build_object('kind','owner','key','owner:1','property_id',$1) else null end$$;
create function omg_private.guest_can_access(uuid,uuid) returns boolean language sql as $$select $1=$2$$;
insert into properties(id,name) values('${p}','test'),('${other}','other');
insert into omg_private.ai_wallets(property_id) values('${p}');insert into omg_private.ai_provider values(true,gen_random_uuid());
insert into omg_private.online_bookings(property_id,id,guest_name) values('${p}',1,'guest'),('${other}',2,'other');`);
const path=fs.readdirSync('supabase/migrations').find(x=>x.endsWith('_guest_reply_status_review.sql'));await db.exec(fs.readFileSync('supabase/migrations/'+path,'utf8'));
await db.exec(`create schema cron;create table cron.job(jobid bigint,jobname text,command text);insert into cron.job values(1,'oms-guest-ai-worker','select 1 where false;');create function cron.alter_job(bigint,command text) returns void language sql as $$update cron.job set command=$2 where jobid=$1$$;`);
const schedule=fs.readdirSync('supabase/migrations').find(x=>x.endsWith('_guest_reply_review_worker_schedule.sql'));await db.exec(fs.readFileSync('supabase/migrations/'+schedule,'utf8'));assert((await db.query('select command from cron.job')).rows[0].command.includes('guest_reply_states'));
const accounting=fs.readdirSync('supabase/migrations').find(x=>x.endsWith('_guest_reply_review_accounting.sql'));await db.exec(fs.readFileSync('supabase/migrations/'+accounting,'utf8'));
const query=async(q,args=[])=> (await db.query(q,args)).rows;
const status=async(action='read',data={})=>(await query('select guest_reply_status($1,$1,\'online\',\'1\',$2,$3) v',[p,action,JSON.stringify(data)]))[0].v;
const finish=async(job,data)=>(await query('select guest_reply_review_finish($1,$2) v',[job.id,JSON.stringify(data)]))[0].v;
const claim=async()=>{await db.exec("update omg_private.guest_reply_states set next_at=now()-interval '1 minute'");return (await query('select guest_reply_review_claim() v'))[0].v;};
let s=await status();assert.equal(s.needs_reply,false);
await db.query("insert into omg_private.online_messages values($1,1,1,'guest','Can I leave bags?',now(),null,null)",[p]);s=await status();assert(s.needs_reply);assert.equal(s.review_state,'pending');
let j=await claim();assert(j.id);assert.equal(j.history[0].content,'Can I leave bags?');
let w=(await query('select balance_micro from omg_private.ai_wallets'))[0].balance_micro;assert(w<1000000);
await finish(j,{needs_reply:true,confident:true,reason:'답변 필요',input_tokens:100,output_tokens:10,cache_write_tokens:80});assert((await status()).needs_reply);
assert((await finish(j,{needs_reply:false,confident:true})).already_finished,'idempotent settlement');
assert.equal(Number((await query('select balance_micro from omg_private.ai_wallets'))[0].balance_micro),999983);
// A sent holding response never optimistically clears the status.
await db.query("insert into omg_private.online_outbox values(gen_random_uuid(),$1,1,'Checking with staff','sent','{}',now(),null)",[p]);assert((await status()).needs_reply);j=await claim();assert.equal(j.history.at(-1).role,'host');
await finish(j,{needs_reply:true,confident:true,reason:'확인 중이라는 안내만 있음'});assert((await status()).needs_reply);
// Real answer reviewed once; no re-review on read receipt or opening details.
await db.query("insert into omg_private.online_messages values($1,2,1,'host','Yes, leave bags in the lobby until 2pm.',now()+interval '1 second',null,null)",[p]);j=await claim();await finish(j,{needs_reply:false,confident:true,reason:'보관 장소와 시간 안내 완료'});s=await status();assert(!s.needs_reply);
await db.exec('update omg_private.online_messages set read_at=now()');assert.equal((await status()).revision,s.revision);assert((await claim()).empty);
// New message arriving during a review invalidates the stale completion.
await db.query("insert into omg_private.online_messages values($1,3,1,'guest','Where is the entrance?',now()+interval '2 seconds',null,null)",[p]);j=await claim();await db.query("insert into omg_private.online_messages values($1,4,1,'guest','Also can someone help?',now()+interval '3 seconds',null,null)",[p]);await finish(j,{needs_reply:false,confident:true,reason:'old'});assert((await status()).needs_reply);assert.equal((await status()).review_state,'pending');
// Manual choice wins over a leased reviewer, until the next actual message.
j=await claim();s=await status();await status('set',{needs_reply:false,revision:s.revision});await finish(j,{needs_reply:true,confident:true,reason:'stale'});assert(!(await status()).needs_reply);
await assert.rejects(()=>status('set',{needs_reply:true,revision:s.revision}),/새 메시지/);
await db.query("insert into omg_private.online_messages values($1,5,1,'guest','New question',now()+interval '4 seconds',null,null)",[p]);assert((await status()).needs_reply);
j=await claim();await finish(j,{needs_reply:false,confident:false,reason:'uncertain'});assert((await status()).needs_reply);
const filtered=(await query("select omg_private.online_inbox_followup($1,'inbox','{\"unreplied_only\":true}','Asia/Seoul') v",[p]))[0].v;assert.equal(filtered.threads.length,1);assert(filtered.threads[0].needs_reply);
await assert.rejects(()=>query("select guest_reply_status($1,$2,'online','2')",[p,other]),/권한/);
await assert.rejects(()=>query("select guest_reply_status($1,$2,'online','1')",[other,p]),/권한/);
await db.exec('set role anon');await assert.rejects(()=>query('select guest_reply_review_claim()'),/permission/);await db.exec('reset role');
// QR messages share the same state engine.
await db.query('insert into guest_chat_rooms(id,property_id) values($1,$2)',[other,p]);await db.query("insert into guest_chat_messages(room_id,sender_kind,body) values($1,'guest','Help please')",[other]);
const qr=(await query("select omg_private.guest_message_inbox($1,'{\"unreplied_only\":true}') v",[p]))[0].v;assert.equal(qr.threads.length,1);assert(qr.threads[0].needs_reply);
// Expired lease is settled conservatively and cannot silently complete a thread.
j=await claim();await db.query("update omg_private.guest_reply_reviews set expires_at=now()-interval '1 second' where id=$1",[j.id]);assert((await claim()).skip);assert.equal((await query('select status from omg_private.guest_reply_reviews where id=$1',[j.id]))[0].status,'finished');
await db.close();console.log('reply status database: permissions, semantic state, races, billing, filters and QR passed');
})().catch(e=>{console.error(e);process.exit(1)});
