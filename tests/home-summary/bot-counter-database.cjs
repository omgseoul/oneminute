const fs=require('fs'),assert=require('node:assert/strict');
module.exports=async({db,rpc,q,id,o,s1,s2})=>{
 await db.exec(fs.readFileSync('supabase/setup/home_bot_counter.sql','utf8'));
 await db.exec(fs.readFileSync('supabase/setup/home_bot_counter.sql','utf8'));
 // The older group-chat fixture predates QR chat types.
 await db.exec('alter table public.property_messages drop constraint property_messages_message_type_check');
 // Mirror the production legacy aggregate, including its guest and self exclusions.
 await db.exec(`create or replace function omg_private.guest_message_summary(uuid,jsonb) returns jsonb language sql as $$
 select jsonb_build_object('ok',true,'unread',7,'messenger_unread',count(*))
 from public.property_message_recipients r join public.property_messages m on m.id=r.message_id
 where r.recipient_key=omg_private.guest_actor($1)->>'key' and r.read_at is null
 and coalesce(m.source,'')<>'beds24' and coalesce(m.message_type,'')<>'guest_chat'
 and (case m.sender_type when 'owner' then 'owner:'||m.sender_owner_id when 'staff' then 'employee:'||m.sender_employee_id else '' end) is distinct from omg_private.guest_actor($1)->>'key' $$`);
 const summary=t=>rpc('home_message_summary',[t,{},null,false]);
 assert.equal((await summary(id(88888))).code,'invalid_session');
 for(const [token,key,kind,actor] of [[o,'owner:'+id(21),'owner',id(21)],[s1,'employee:'+id(31),'employee',id(31)]]){
  const baseline=await summary(token),other=await summary(s2);
  const messages=[];
  for(const [type,source,sender,body] of [
   ['general','staff_chat','staff','human'],['general','reminder','system','reminder'],
   ['announcement',null,'owner','notice'],['general',null,'owner','[OMS-CONTRACT:'+id(93333)+']'],
   ['general','beds24','system','online guest'],['guest_chat',null,'system','QR guest']
  ]){
   const mid=id(93000+messages.length+(kind==='owner'?0:100));messages.push(mid);
   await q('insert into property_messages(id,business_id,property_id,sender_type,sender_employee_id,sender_owner_id,message,message_type,source,priority) values($1,$2,$3,$4,$5,$6,$7,$8,$9,\'normal\')',[mid,id(1),id(11),sender,sender==='staff'?id(32):null,sender==='owner'?id(22):null,body,type,source]);
   await q('insert into property_message_recipients(message_id,recipient_key,recipient_type,owner_id,employee_id) values($1,$2,$3,$4,$5)',[mid,key,kind,kind==='owner'?actor:null,kind==='employee'?actor:null]);
  }
  let value=await summary(token);
  assert.equal(value.bot_unread,baseline.bot_unread+3,'system, notice and contract belong to bot');
  assert.equal(value.staff_chat_unread,baseline.staff_chat_unread+1,'only human chat increases red badge');
  assert.equal(value.bot_unread+value.staff_chat_unread,value.staff_unread,'legacy/native total is preserved');
  assert.deepEqual(await summary(s2),other,'other account is isolated');
  await q('update property_message_recipients set read_at=now() where message_id=$1',[messages[1]]);
  value=await summary(token);assert.equal(value.bot_unread,baseline.bot_unread+2);assert.equal(value.staff_chat_unread,baseline.staff_chat_unread+1);
  await q('update property_message_recipients set read_at=now() where message_id=$1',[messages[0]]);
  value=await summary(token);assert.equal(value.bot_unread,baseline.bot_unread+2);assert.equal(value.staff_chat_unread,baseline.staff_chat_unread);
 }
 console.log('PASS owner/staff bot split, contract/notice classification, guest exclusions, independent read changes, account isolation and legacy totals');
};
