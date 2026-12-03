const fs=require('node:fs'),assert=require('node:assert/strict');
module.exports=async({db,owner,p1,p2})=>{
 const sql=fs.readFileSync('supabase/setup/beds24_sent_message_translation.sql','utf8');await db.exec(sql);await db.exec(sql);
 const ctl=async(action,data={},property=p1)=>(await db.query('select public.translation_control($1,$2,null,$3::jsonb) v',[action,property,JSON.stringify(data)])).rows[0].v;
 await db.query("insert into omg_private.online_messages(property_id,id,booking_id,source,body,sent_at)values($1,93001,10,'host','Your room is ready.',now()),($1,93002,10,'host','The dryer is above the washing machine.',now()),($1,93003,10,'host','감사합니다.',now()),($1,93004,10,'system','Private system event',now()),($1,93005,10,'internalNote','Private note',now())",[p1]);
 const latest=await ctl('latest_guest',{booking_id:10});assert(![93001,93002,93003,93004,93005].includes(Number(latest.message_id)),'host replies never become the guest-language source');
 for(const [message_id,body] of [[93001,'Your room is ready.'],[93002,'The dryer is above the washing machine.']]){
  const v=await ctl('claim',{message_id,body:'forged client body',booking_id:999,target:'ko'});assert(v.lease);assert.equal(v.body,body);assert.equal(v.target,'ko');
  await ctl('finish',{id:v.id,lease:v.lease,text:'번역한 답변입니다.',source_language:'en',charged:true});
  const before=(await db.query('select sum(used+reserved+personal) n from omg_private.translation_usage where property_id=$1',[p1])).rows[0].n;
  const cached=await ctl('claim',{message_id,target:'ko'});assert(cached.cached&&!cached.lease);assert.equal(cached.text,'번역한 답변입니다.');
  assert.equal((await db.query('select sum(used+reserved+personal) n from omg_private.translation_usage where property_id=$1',[p1])).rows[0].n,before);
  await assert.rejects(()=>ctl('claim',{message_id},p2),/번역할 메시지/);
  await assert.rejects(()=>ctl('claim',{message_id,automatic:true}),/번역할 메시지/);
 }
 assert((await ctl('claim',{message_id:93003,target:'ko'})).same_language);
 for(const message_id of [93004,93005,999999])await assert.rejects(()=>ctl('claim',{message_id}),/번역할 메시지/);
 for(const role of ['anon','authenticated'])assert.equal((await db.query("select has_function_privilege($1,'public.translation_control(text,uuid,uuid,jsonb)','execute') v",[role])).rows[0].v,false);
 console.log('Sent translation DB: saved host replies, cache/no extra charge, same-language bypass, property isolation, guest-only automation and restricted roles passed');
};
