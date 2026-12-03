const {PGlite}=require('@electric-sql/pglite'),fs=require('node:fs'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync(f,'utf8'),id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
(async()=>{const db=new PGlite();try{
 await db.exec(`create role anon;create role authenticated;create schema omg_private;
 create table public.owners(id uuid primary key);create table public.properties(id uuid primary key);
 create table omg_private.fixture_sessions(token uuid,actor jsonb);
 create function omg_private.guest_actor(uuid) returns jsonb language sql as $$select actor from omg_private.fixture_sessions where token=$1$$;`);
 // Apply the real prior preferences schema and RPC, without unrelated PIN changes.
 await db.exec(read('supabase/migrations/20261127071300_home_display_and_delivery_dates.sql').split('create table omg_private.home_booking_cancellations')[0]);
 await db.exec('alter table omg_private.home_display_preferences enable row level security;revoke all on omg_private.home_display_preferences from public,anon,authenticated;');
 await db.exec(read('supabase/migrations/20261127081000_home_today_and_event_branches.sql'));
 for(const n of [1,2]){
  await db.query('insert into public.owners values($1)',[id(n)]);await db.query('insert into public.properties values($1)',[id(n+10)]);
  await db.query('insert into omg_private.fixture_sessions values($1,$2)',[id(n+100),{kind:'owner',id:id(n),property_id:id(n+10)}]);
 }
 await db.query('insert into omg_private.fixture_sessions values($1,$2)',[id(103),{kind:'employee',id:id(3),property_id:id(11)}]);
 const call=async(token,prefs=null,version=3)=>(await db.query(`select public.oms_home_display_v${version}($1,$2,false,null) v`,[token,prefs])).rows[0].v;
 await call(id(101),{sections:['events','staff'],categories:['booking'],today_visible:false},2);
 const sql=read('supabase/setup/home_section_layout.sql');await db.exec(sql);await db.exec(sql);
 assert.deepEqual((await call(id(101))).layout_sections,['menu','cleaning','events','staff'],'existing visibility and order are preserved');
 assert.deepEqual((await call(id(102))).layout_sections,['today','menu','cleaning','staff'],'new account always has the basic menu');
 const order=['events','staff','today','menu','cleaning'];let v=await call(id(101),{layout_sections:order,categories:['booking','ai']});assert.deepEqual(v.layout_sections,order);assert.deepEqual(v.sections,['events','staff']);assert(v.today_visible);assert.deepEqual((await call(id(101))).layout_sections,order);
 for(const layout_sections of [[],['today'],['menu','unknown'],['menu',null],'menu']){v=await call(id(101),{layout_sections,categories:[]});assert.equal(v.ok,false);assert.deepEqual((await call(id(101))).layout_sections,order,'invalid save cannot alter the old layout');}
 v=await call(id(101),{layout_sections:['menu','today','menu'],categories:[]});assert.deepEqual(v.layout_sections,['menu','today'],'duplicates keep first checked order');
 v=await call(id(101),{layout_sections:['menu'],categories:[],property_id:id(12)});assert.deepEqual(v.layout_sections,['menu']);assert.equal(v.today_visible,false);assert.deepEqual(v.sections,[]);
 assert.deepEqual((await call(id(102))).layout_sections,['today','menu','cleaning','staff'],'cannot overwrite another property');
 for(const token of [id(103),id(999)])assert.equal((await call(token,{layout_sections:['menu'],categories:[]})).ok,false);
 assert.equal((await db.query("select has_table_privilege('anon','omg_private.home_display_preferences','select') v")).rows[0].v,false);
 const legacy=await call(id(101),null,2);assert.deepEqual(legacy.sections,[]);assert.equal(legacy.today_visible,false);
 console.log('PASS home layout DB: legacy migration, ordered persistence, mandatory menu, duplicate/invalid input, owner/property isolation and v2 compatibility');
}finally{await db.close();}})().catch(e=>{console.error(e);process.exitCode=1});
