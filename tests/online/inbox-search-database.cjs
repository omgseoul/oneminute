const fs=require('node:fs'),assert=require('node:assert/strict');
module.exports=async({db,owner,p1,p2,t1,id})=>{
 const sql=fs.readFileSync('supabase/setup/beds24_inbox_search.sql','utf8');await db.exec(sql);await db.exec(sql);
 await db.exec('begin');
 const rejected=async(fn,pattern)=>{await db.exec('savepoint search_rejection');await assert.rejects(fn,pattern);await db.exec('rollback to search_rejection');};
 const day='2026-12-01',room=id(991001),other=id(991002);
 for(const property of [p1,p2]){
  await db.query("insert into omg_private.online_bookings(property_id,id,guest_name,status,arrival,departure,data)values($1,991000,'김민지 SearchGuest','confirmed','2026-12-01','2026-12-03','{}')",[property]);
  for(const [mid,source,body,date] of [[991001,'guest','WiFi 100%_literal','2026-12-01T01:00Z'],[991002,'guest','Thank you','2026-12-01T02:00Z'],[991003,'host','Password reply','2026-12-01T03:00Z'],[991004,'guest','OldKeyword','2026-11-20T01:00Z']])
   await db.query('insert into omg_private.online_messages(property_id,id,booking_id,source,body,sent_at)values($1,$2,991000,$3,$4,$5)',[property,mid,source,body,date]);
 }
 const query=async(search_field,search_query,extra={})=>(await owner('inbox',{search_field,search_query,message_from:day,message_to:day,...extra})).threads.filter(x=>x.booking_id===991000);
 assert.equal((await query('name','searchguest')).length,1);
 assert.equal((await query('name','민지')).length,1);
 assert.equal((await query('name','WiFi')).length,0);
 assert.equal((await query('content','wIfI'))[0].message_id,991001,'older matching message becomes preview');
 assert.equal((await query('content','%_'))[0].message_id,991001,'SQL wildcards are literal characters');
 assert.equal((await query('content',"' OR 1=1 --")).length,0);
 assert.equal((await query('content','OldKeyword')).length,0,'date range remains applied');
 assert.equal((await query('content','Password',{direction:'guest'})).length,0);
 assert.equal((await query('content','Password',{direction:'host'})).length,1);
 assert.equal((await query('name','SearchGuest',{statuses:['cancelled']})).length,0);
 assert.equal((await query('name','SearchGuest',{stay_types:[]})).length,0);
 assert.equal((await query('content','   '))[0].message_id,991003,'empty search preserves normal latest message');
 await rejected(()=>query('unknown','x'),/검색/);await rejected(()=>query('name','x'.repeat(101)),/검색/);
 await rejected(()=>query('name','SearchGuest',{property_id:p2}),/권한/);
 assert.equal((await db.query('select count(*)::int n from omg_private.online_messages where id between 991001 and 991004 and read_at is not null')).rows[0].n,0,'search never marks messages read');
 for(const [rid,prop] of [[room,p1],[other,p2]]){
  await db.query("insert into guest_chat_rooms(id,property_id,guest_name,check_in,check_out,room_number,token_hash,expires_at,ip_hash)values($1,$2,'김민지 QRGuest','2026-12-01','2026-12-03','101',$3,'infinity','fixture')",[rid,prop,'search-'+rid]);
  for(const [n,body,date] of [[1,'WiFi 100%_literal','2026-12-01T01:00Z'],[2,'Thank you','2026-12-01T02:00Z'],[3,'Later outside period','2026-12-02T01:00Z']])await db.query("insert into guest_chat_messages(room_id,client_id,sender_key,sender_name,sender_kind,body,created_at)values($1,$2,'guest:search','Guest','guest',$3,$4)",[rid,id((rid===room?992000:993000)+n),body,date]);
 }
 const qr=async(search_field,search_query,extra={})=>(await db.query('select public.guest_message_inbox($1,$2) v',[t1,JSON.stringify({search_field,search_query,message_from:day,message_to:day,...extra})])).rows[0].v.threads;
 let rows=await qr('content','wifi');assert.equal(rows.length,1);assert.equal(rows[0].booking_id,room);assert.equal(rows[0].preview,'WiFi 100%_literal');
 assert.equal((await qr('name','qrguest')).length,1);assert.equal((await qr('name','민지')).length,1);
 assert.equal((await qr('content','%_')).length,1);assert.equal((await qr('content','wifi',{direction:'host'})).length,0);
 assert.equal((await qr('content','Later')).length,0);assert.equal((await qr('content','wifi',{stay_types:[]})).length,0);
 await rejected(()=>qr('content','wifi',{property_id:p2}),/권한/);await rejected(()=>qr('unknown','x'),/검색/);
 assert.equal((await db.query('select count(*)::int n from guest_chat_reads where room_id=$1',[room])).rows[0].n,0);
 await db.exec('rollback');
 console.log('Inbox search DB: historical matches, Korean/case/literal search, dates/direction/status/stay filters, tenant isolation, validation, read-only and idempotence passed');
};
