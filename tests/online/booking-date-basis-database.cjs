const {PGlite}=require('@electric-sql/pglite'),fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const db=new PGlite(),p='00000000-0000-0000-0000-000000000001',other='00000000-0000-0000-0000-000000000002';
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema omg_private;
 create table omg_private.online_connections(property_id uuid primary key,same_day_alert jsonb,synced_at timestamptz);
 create table omg_private.online_bookings(property_id uuid,id bigint,guest_name text,room_name text,arrival date,departure date,booked_at timestamptz,status text,channel text,data jsonb default '{}',primary key(property_id,id));
 create table omg_private.home_booking_cancellations(property_id uuid,booking_id bigint,cancelled_at timestamptz,primary key(property_id,booking_id));
 create function omg_private.pin_delivery_state(uuid,bigint)returns jsonb language sql as $$select '{"active":false,"events":[]}'::jsonb$$;
 create function omg_private.online_is_direct(jsonb,text)returns boolean language sql as $$select $2='Direct'$$;`);
 const sql=fs.readFileSync('supabase/setup/booking_data_date_basis.sql','utf8');assert.equal(sql,fs.readFileSync('supabase/migrations/20261205094650_booking_data_date_basis.sql','utf8'));await db.exec(sql);
 const add=async(id,status,cancel,prop=p)=>{await db.query("insert into omg_private.online_bookings values($1,$2,'Guest','101','2027-01-10','2027-01-12','2026-08-01T01:00Z',$3,'Booking.com','{}')",[prop,id,status]);if(cancel)await db.query('insert into omg_private.home_booking_cancellations values($1,$2,$3)',[prop,id,cancel]);};
 await add(1,'cancelled','2026-12-03T15:00:00Z'); // 12/4 midnight KST
 await add(2,'cancelled','2026-12-04T14:59:59Z'); // 12/4 end KST
 await add(3,'cancelled','2026-12-04T15:00:00Z'); // 12/5 KST
 await add(4,'cancelled',null);await add(5,'confirmed','2026-12-04T01:00Z');await add(6,'black','2026-12-04T01:00Z');await add(7,'cancelled','2026-12-04T01:00Z',other);
 const read=async(data,prop=p)=>(await db.query("select omg_private.online_booking_data($1,'booking_data',$2,'Asia/Seoul') v",[prop,JSON.stringify({from:'2026-12-04',to:'2026-12-04',...data})])).rows[0].v;
 let v=await read({basis:'cancelled',statuses:['confirmed']});assert.deepEqual(v.bookings.map(x=>x.id),[2,1]);assert.equal(v.cancellation_date_source,'oms_observed');assert(v.bookings.every(x=>x.cancellation_observed_at&&!('sort_at'in x)));assert.deepEqual(v.bookings[0].pin_delivery,{active:false});
 assert.equal((await read({basis:'booked',statuses:['cancelled']})).bookings.length,0,'old booking dates do not constrain cancellations');
 assert.deepEqual((await read({basis:'cancelled',cancellation_date_unknown:true})).bookings.map(x=>x.id),[4]);assert.equal((await read({basis:'cancelled',cancellation_date_unknown:true})).bookings[0].cancellation_observed_at,null);
 assert.deepEqual((await read({basis:'cancelled'},other)).bookings.map(x=>x.id),[7],'branch scope');
 v=await read({basis:'arrival',from:'2027-01-10',to:'2027-01-10',statuses:['confirmed']});assert.deepEqual(v.bookings.map(x=>x.id),[5]);assert.equal(v.bookings[0].cancellation_observed_at,null,'restored reservations do not display old cancellations');
 assert.equal((await read({basis:'departure',from:'2027-01-12',to:'2027-01-12',statuses:['cancelled']})).bookings.length,4);assert.equal((await read({basis:'arrival',from:'2027-01-12',to:'2027-01-12'})).bookings.length,0);
 assert.equal((await read({basis:'booked',from:'2026-08-01',to:'2026-08-01',statuses:[]})).bookings.length,0);
 for(const data of [{basis:'bad'},{basis:'booked',cancellation_date_unknown:true},{basis:'cancelled',from:'2026-01-01',to:'2026-12-04'},{basis:'arrival',from:'2026-12-05'}])await assert.rejects(()=>read(data));
 await db.exec(`insert into omg_private.online_bookings select '${p}',g,'Bulk','101','2027-02-01','2027-02-02','2020-01-01','cancelled','Booking.com','{}' from generate_series(100,404) g;`);
 const page1=await read({basis:'cancelled',cancellation_date_unknown:true}),page2=await read({basis:'cancelled',cancellation_date_unknown:true,offset:300});assert.equal(page1.bookings.length,300);assert.equal(page2.bookings.length,6);assert.equal(new Set([...page1.bookings,...page2.bookings].map(x=>x.id)).size,306);
 for(const role of ['anon','authenticated'])assert.equal((await db.query("select has_function_privilege($1,'omg_private.online_booking_data(uuid,text,jsonb,text)','execute') allowed",[role])).rows[0].allowed,false);
 await db.close();console.log('Booking date basis: KST boundaries, old reservations cancelled now, unknown dates, restored/black exclusions, status/branch isolation, pagination and private access passed');
})().catch(e=>{console.error(e);process.exit(1)});
