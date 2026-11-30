const fs=require('node:fs'),assert=require('node:assert/strict');
module.exports=async({db,owner,internal,p1,p2})=>{
 const previous=fs.readFileSync('supabase/migrations/20261128142441_auto_message_direct_exclusion.sql','utf8');
 await db.exec(previous.slice(previous.indexOf('create function omg_private.online_is_direct'),previous.indexOf('create function omg_private.auto_message_exclude_direct')));
 await db.exec(fs.readFileSync('supabase/migrations/20261130034918_booking_visibility_and_deleted_direct.sql','utf8'));
 const provider=(await internal('credentials')).beds_property_id;
 const day=(await db.query("select (now() at time zone 'Asia/Seoul')::date::text d")).rows[0].d;
 const base={propertyId:provider,firstName:'Reconciliation fixture',arrival:day,departure:day,bookingTime:new Date().toISOString(),status:'confirmed',apiSource:'Direct',apiSourceId:0};
 await internal('bookings',{items:[{...base,id:99010},{...base,id:99011,status:'black'},{...base,id:99012,status:'Black'},{...base,id:99013,apiSource:'Booking.com',apiSourceId:19},{...base,id:99014,propertyId:provider}]});
 const beforeCount=(await owner('booking_data_count')).count;
 await internal('bookings',{items:[{...base,id:99015}]});
 assert.equal((await owner('booking_data_count')).count,beforeCount,'Direct does not inflate same-day counter');
 assert.equal((await db.query('select count(*)::int n from omg_private.online_booking_notices where property_id=$1 and booking_id in(99010,99011,99012,99014,99015)',[p1])).rows[0].n,0,'Direct never creates same-day notification');
 for(const action of ['bookings','booking_data']){
  const rows=(await owner(action,{from:day,to:day,basis:'arrival',statuses:['confirmed','black']})).bookings;
  assert(!rows.some(x=>[99011,99012].includes(x.id)),action+' excludes black even explicitly requested');
  assert(rows.some(x=>x.id===99010),'active Direct stays listed');
 }
 const call=(action,data={},prop=p1)=>db.query('select public.online_booking_reconcile($1,$2,$3) v',[action,prop,JSON.stringify(data)]).then(x=>x.rows[0].v);
 const candidate=(await call('candidates',{booking_id:99010}))[0];assert(candidate);
 assert.deepEqual(await call('candidates',{booking_id:99013}),[],'OTA missing must not be inferred deleted');
 assert.deepEqual(await call('candidates',{booking_id:99011}),[],'black is not a cancellation candidate');
 assert.deepEqual(await call('candidates',{booking_id:99010},p2),[],'tenant boundary');
 const range={from:day,to:day,basis:'arrival',before_sync:new Date(Date.now()+1000).toISOString(),seen:[99010]};
 assert(!(await call('candidates',range)).some(x=>x.id===99010),'seen ID must not be reconciled');
 const data={booking_id:99010,expected_updated_at:candidate.updated_at,beds_property_id:provider};
 await assert.rejects(()=>call('mark_deleted',{...data,beds_property_id:999}),/숙소/);
 assert.equal((await call('mark_deleted',{...data,expected_updated_at:'2000-01-01'})).changed,true,'stale version cannot overwrite a webhook');
 let result=await call('mark_deleted',data);assert.equal(result.detail.status,'cancelled');assert.equal(result.detail.deleted,true);
 const row=(await db.query('select * from omg_private.online_bookings where property_id=$1 and id=99010',[p1])).rows[0];assert.equal(row.status,'cancelled');assert.equal(row.data.status,'cancelled');assert.equal(row.data.oms_reconciliation.reason,'direct_deleted');assert.equal(row.guest_name,base.firstName);
 for(const role of ['anon','authenticated'])assert.equal((await db.query(`select has_function_privilege('${role}','public.online_booking_reconcile(text,uuid,jsonb)','execute') ok`)).rows[0].ok,false);
 assert.equal((await db.query("select has_function_privilege('service_role','public.online_booking_reconcile(text,uuid,jsonb)','execute') ok")).rows[0].ok,true);
 console.log('Booking reconciliation DB: black exclusion, Direct counts/notices, atomic cancellation, provider mapping, tenant/version guards and service-only access passed');
};
