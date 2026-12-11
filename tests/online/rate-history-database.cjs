const {PGlite}=require('@electric-sql/pglite'),fs=require('fs'),assert=require('node:assert/strict');
(async()=>{
 const db=new PGlite(),p='00000000-0000-0000-0000-000000000001',other='00000000-0000-0000-0000-000000000003',token='00000000-0000-0000-0000-000000000002';
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema omg_private;
   create table public.properties(id uuid primary key,timezone text);insert into properties values('${p}','Asia/Seoul'),('${other}','Asia/Seoul');
   create function omg_private.guest_actor(uuid) returns jsonb language sql as $$select case when $1='${token}' then '{"kind":"owner"}'::jsonb else null end$$;
   create function omg_private.can_manage_shared_property(uuid,uuid,text) returns boolean language sql as $$select $1='${token}' and $2='${p}'$$;
   create table omg_private.rate_settings(property_id uuid,rooms jsonb);
   create table omg_private.online_sync_state(scope text,last_success timestamptz);
   create table omg_private.online_bookings(property_id uuid,id bigint,arrival date,departure date,status text,data jsonb,updated_at timestamptz default now(),primary key(property_id,id));
   create index on omg_private.online_bookings(property_id,arrival);create index on omg_private.online_bookings(property_id,departure);
   insert into omg_private.rate_settings values('${p}','[{"id":1,"name":"Double","qty":2},{"id":2,"name":"Single","qty":1}]');
   insert into omg_private.online_sync_state values
    ('${p}:bookings:staying:2020-02-27:2020-02-28',now()),('${p}:bookings:staying:2020-02-29:2020-02-29',now()),
    ('${p}:bookings:arrival:2020-03-01:2020-03-31',now()),('${other}:bookings:staying:2020-03-01:2020-03-31',now());
   insert into omg_private.online_bookings(property_id,id,arrival,departure,status,data) values
    ('${p}',1,'2020-02-27','2020-02-29','confirmed','{"roomId":1,"price":99999,"guestName":"private"}'),
    ('${p}',2,'2020-02-28','2020-03-01','new','{"roomId":1}'),
    ('${p}',3,'2020-02-27','2020-03-02','cancelled','{"roomId":1}'),
    ('${p}',4,'2020-02-26','2020-02-28','confirmed','{"roomId":2}'),
    ('${p}',5,'2020-02-27','2020-03-02','black','{"roomId":2}'),
    ('${p}',6,'2020-02-27','2020-03-02','inquiry','{"roomId":2}'),
    ('${p}',7,'2020-02-27','2020-03-02','request','{"roomId":2}'),
    ('${p}',8,'2020-02-28','2020-02-28','confirmed','{"roomId":1}'),
    ('${other}',9,'2020-02-27','2020-03-02','confirmed','{"roomId":1}');`);
  const sql=fs.readFileSync('supabase/setup/rate_history.sql','utf8');await db.exec(sql);await db.exec(sql);
  const read=async(from='2020-02-27',to='2020-03-01',t=token,property=p)=>(await db.query('select public.rate_history($1,$2,$3,$4) v',[t,property,from,to])).rows[0].v;
  await assert.rejects(()=>read(undefined,undefined,null),/권한/);await assert.rejects(()=>read(undefined,undefined,token,other),/권한/);
  await assert.rejects(()=>read('2020-01-01','2021-01-01'),/366/);await assert.rejects(()=>read('2020-03-01','2020-02-01'),/366/);
  await db.exec('set role anon');await assert.rejects(()=>db.query('select * from omg_private.online_bookings'),/permission/);
  let v=await read();assert.equal(v.days.length,8);assert.deepEqual(v.missing_dates,['2020-03-01']);assert.equal(v.capacity_basis,'current_room_count');
  const row=(d,id)=>v.days.find(x=>x.date===d&&x.room_id===id);
  assert.equal(row('2020-02-27',1).booked,1);assert.equal(row('2020-02-27',1).available,1);
  assert.equal(row('2020-02-28',1).booked,2);assert.equal(row('2020-02-28',1).available,0);
  assert.equal(row('2020-02-28',2).booked,0);assert.equal(row('2020-02-28',2).available,1);
  assert.equal(row('2020-02-29',1).booked,1);assert.equal(row('2020-03-01',1).booked,null);
  assert.equal(row('2020-03-01',1).history_complete,false);
  assert(!/price|guestName|private|currency|multiplier/.test(JSON.stringify(v)),'no financial data or guest details');
  await db.exec('reset role');
  // Webhook/import changes are reflected on the next read without stale aggregate caches.
  await db.exec(`update omg_private.online_bookings set status='cancelled' where property_id='${p}' and id=2`);
  v=await read();assert.equal(row('2020-02-28',1).booked,1);
  await db.exec(`update omg_private.rate_settings set rooms='[{"id":1,"qty":0},{"id":2}]' where property_id='${p}'`);
  v=await read();assert.equal(v.missing_capacity,true);assert(v.days.every(x=>x.booked===null&&x.available===null));
  await db.exec(`update omg_private.rate_settings set rooms='[]' where property_id='${p}'`);
  v=await read();assert.equal(v.missing_capacity,true);assert.equal(v.days.length,0);
  const future=(await db.query("select ((now() at time zone 'Asia/Seoul')::date+1)::text d")).rows[0].d;
  v=await read(future,future);assert.equal(v.days.length,0);assert.equal(v.missing_dates.length,0);
  console.log('Historical occupancy database: tenant/session authorization, overlapping nights, checkout exclusion, cancellations, zero vs unqueried dates, leap day, live cache changes, missing capacity, no prices/PII and 366-day limit passed');
 }finally{await db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
