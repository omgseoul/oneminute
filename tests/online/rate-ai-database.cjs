require('./rate-watch-db.cjs');
const {PGlite}=require('@electric-sql/pglite'),fs=require('fs'),assert=require('node:assert/strict');
(async()=>{const db=new PGlite(),p='00000000-0000-0000-0000-000000000001';try{
await db.exec(`create role anon;create role authenticated;create role service_role;create schema omg_private;create table properties(id uuid primary key);insert into properties values('${p}');create function omg_private.guest_actor(uuid) returns jsonb language sql as $$select '{"kind":"owner"}'::jsonb$$;create function omg_private.can_manage_shared_property(uuid,uuid,text) returns boolean language sql as $$select true$$;`);
await db.exec(fs.readFileSync('supabase/setup/rate_management.sql','utf8'));const sql=fs.readFileSync('supabase/setup/rate_ai_proposals.sql','utf8');await db.exec(sql);await db.exec(sql);
const call=async(fn,action,data={})=>(await db.query(`select public.${fn}($1,$2,$3) v`,[action,p,data])).rows[0].v;
await db.exec('set role anon');await assert.rejects(()=>call('rate_ai_control','begin'),/permission/);await db.exec('reset role');
const lease=await call('rate_ai_control','begin');await assert.rejects(()=>call('rate_ai_control','begin'),/생성 중/);await call('rate_ai_control','end',lease);await assert.rejects(()=>call('rate_ai_control','begin'),/방금/);
const items=[1,2].map(id=>({key:id+':2027-01-01',room_id:id,date:'2027-01-01',field:'multiplier',before:1,after:.9,base_price:100000,status:'change'}));
const make=()=>call('rate_control','prepare',{kind:'ai',payload:[],previous:[],detail:{from:'2027-01-01',to:'2027-01-01',proposals:items,count:2}});
await assert.rejects(()=>call('rate_ai_control','prepare',{kind:'ai',expected_revision:99,payload:[],previous:[],detail:{}}),/설정이 변경/);
const j=await make();await assert.rejects(()=>call('rate_ai_control','claim',{id:j.id,keys:[]}),/선택/);await assert.rejects(()=>call('rate_ai_control','claim',{id:j.id,keys:['other']}),/원본/);
const chosen=await call('rate_ai_control','claim',{id:j.id,keys:[items[1].key]});assert.equal(chosen.status,'sending');assert.equal(chosen.payload.length,1);assert.equal(chosen.payload[0].roomId,2);assert.equal(chosen.previous[0].calendar[0].multiplier,1);assert.equal(chosen.detail.guards[0].calendar[0].price1,100000);assert.equal(chosen.detail.count,1);assert.equal(chosen.detail.proposals,undefined);
await assert.rejects(()=>call('rate_ai_control','claim',{id:j.id,keys:[items[1].key]}));await call('rate_control','finish',{id:j.id,status:'applied'});
assert.deepEqual(await call('rate_ai_control','recent',{from:'2027-01-01',to:'2027-01-01',hours:24}),['2:2027-01-01']);
const stale=await make();await call('rate_control','save',{config:{},revision:0});await assert.rejects(()=>call('rate_ai_control','claim',{id:stale.id,keys:[items[0].key]}),/만료/);
const expired=await make();await db.exec(`update omg_private.rate_changes set created_at=now()-interval '11 minutes' where id='${expired.id}'`);await assert.rejects(()=>call('rate_ai_control','claim',{id:expired.id,keys:[items[0].key]}),/만료/);
console.log('AI pricing database: service-only RPC, request throttling, selected-only atomic claim, replay/expiry/revision protection passed');
}finally{await db.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
