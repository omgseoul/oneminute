const fs=require('node:fs'),assert=require('node:assert/strict');
module.exports=async({db,owner,p1,p2,t1,t2,id})=>{
 const sql=fs.readFileSync('supabase/setup/beds24_message_sender_labels.sql','utf8');await db.exec(sql);await db.exec(sql);
 const migration=fs.readFileSync('supabase/migrations/20261202080000_beds24_message_sender_roles.sql','utf8');await db.exec(migration);await db.exec(migration);
 const stamp='2026-12-01T00:00:00Z',bid=880001;
 const rows=[
  ['ai','ai:automatic','ai:automatic','sent','ai'],
  ['manual','owner:test','owner:test','sent','owner'],
  ['manual','employee:test','employee:test','sent','staff'],
  ['ai','ai:automatic','owner:test','sent','owner_ai'],
  ['ai','ai:automatic','employee:test','sent','staff_ai'],
  ['manual','owner:test',null,'sent','owner'],
  ['manual','employee:test',null,'sent','staff'],
  ['manual','employee:test','owner:test','sent','owner'],
  ['ai','ai:automatic','ai:automatic','failed','unknown'],
  ['ai','ai:automatic','ai:automatic','draft','unknown']];
 for(let i=0;i<rows.length;i++){
  const [kind,actor,approved,status]=rows[i],mid=880010+i;
  await db.query('insert into omg_private.online_messages(property_id,id,booking_id,source,body,sent_at)values($1,$2,$3,\'host\',\'Identical text\',$4)',[p1,mid,bid,stamp]);
  await db.query('insert into omg_private.online_outbox(id,property_id,booking_id,body,kind,status,actor,approved_by,result)values($1,$2,$3,\'Identical text\',$4,$5,$6,$7,$8)',[id(880010+i),p1,bid,kind,status,actor,approved,JSON.stringify({remote:{id:mid}})]);
 }
 // No evidence, wrong branch/booking, and duplicate evidence must never become AI/staff.
 for(const mid of [880020,880021,880022,880023])await db.query('insert into omg_private.online_messages(property_id,id,booking_id,source,body,sent_at)values($1,$2,$3,\'host\',\'Identical text\',$4)',[p1,mid,bid,stamp]);
 for(const [n,prop,booking,mid] of [[1,p2,bid,880021],[2,p1,bid+1,880022],[3,p1,bid,880023],[4,p1,bid,880023]])await db.query('insert into omg_private.online_outbox(id,property_id,booking_id,body,kind,status,actor,approved_by,result)values($1,$2,$3,\'Identical text\',\'ai\',\'sent\',\'ai:automatic\',\'ai:automatic\',$4)',[id(881000+n),prop,booking,JSON.stringify({remote:{id:mid}})]);
 // Older than the 50-item outbox presentation limit still classifies correctly.
 for(let i=0;i<51;i++)await db.query('insert into omg_private.online_outbox(id,property_id,booking_id,body,kind,status,actor)values($1,$2,$3,\'Other\',\'manual\',\'sent\',\'employee:test\')',[id(882000+i),p1,bid]);
 const result=await owner('peek_thread',{booking_id:bid},t1);
 assert.equal(result.outbox.length,50);
 for(let i=0;i<rows.length;i++)assert.equal(result.messages.find(m=>m.id===880010+i).sender_kind,rows[i][4]);
 for(const mid of [880020,880021,880022,880023])assert.equal(result.messages.find(m=>m.id===mid).sender_kind,'unknown');
 assert(result.messages.every(m=>m.source==='host'&&m.body==='Identical text'));
 assert.equal((await db.query('select count(*)::int n from omg_private.online_messages where property_id=$1 and booking_id=$2 and read_at is not null',[p1,bid])).rows[0].n,0,'peek does not mark read');
 const thread=await owner('thread',{booking_id:bid},t1);assert.deepEqual(thread.messages,result.messages);
 assert.equal((await owner('peek_thread',{booking_id:bid},t2)).messages.length,0,'no cross-property metadata');
 assert.equal((await db.query("select has_function_privilege('anon','omg_private.online_message_sender(uuid,bigint,bigint)','EXECUTE') ok")).rows[0].ok,false);
 console.log('Sender labels: exact provider IDs, AI vs human approval, old history, no body guessing, ambiguous/missing/failed and cross-tenant records, read state passed');
};
