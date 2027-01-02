const {PGlite}=require('@electric-sql/pglite'),fs=require('fs'),assert=require('node:assert/strict');
(async()=>{const db=new PGlite(),p='00000000-0000-0000-0000-000000000001';try{
await db.exec(`create role anon;create role authenticated;create role service_role;create schema omg_private;create table properties(id uuid primary key);insert into properties values('${p}');create function omg_private.guest_actor(uuid) returns jsonb language sql as $$select '{"kind":"owner"}'::jsonb$$;create function omg_private.can_manage_shared_property(uuid,uuid,text) returns boolean language sql as $$select true$$;`);
await db.exec(fs.readFileSync('supabase/setup/rate_management.sql','utf8'));const sql=fs.readFileSync('supabase/setup/rate_ai_proposals.sql','utf8');await db.exec(sql);await db.exec(sql);
await db.exec('create table omg_private.online_bookings (property_id uuid,id bigint,arrival date,departure date,booked_at timestamptz,status text,data jsonb)');
const migration=fs.readFileSync('supabase/migrations/20270102124500_oms_rate_watch.sql','utf8');
await db.exec(migration);await db.exec(migration);
const {createRates}=await import('../../supabase/functions/beds24/rates.mjs');
const {offset}=await import('../../supabase/functions/beds24/rate-watch.mjs');
const {today}=await import('../../supabase/functions/beds24/rate-model.mjs');
const run=async(fn,action,data={},prop=p)=>(await db.query('select public.'+fn+'($1,$2,$3) v',[action,prop,JSON.stringify(data)])).rows[0].v;
const watch=(...args)=>run('oms_rate_watch',...args);
for(const role of ['anon','authenticated']){
 await db.exec('set role '+role);await assert.rejects(()=>watch('get'),/permission/);await db.exec('reset role');
}
const rooms=[{id:1,qty:10,name:'Test'}],night=offset(today(),250),out=offset(night,4);
const bookings=Array.from({length:5},(_,i)=>({propertyId:11,roomId:1,arrival:night,departure:out,bookingTime:new Date(Date.now()-60000).toISOString(),status:'confirmed',apiReference:'X'+i}));
await run('rate_control','cache',{rooms,currency:'KRW',days:[]});
const revision=(await run('rate_control','get',{from:night,to:out})).revision;
assert.equal(await watch('claim'),null);
let changeStock=0,writes=0,prices=Array.from({length:4},(_,i)=>({from:offset(night,i),numAvail:5,price1:100000,multiplier:1}));
let forceDaily=false;
const rates=createRates({
 rpc:(fn,{p_action,p_property,p_data})=>run(fn,p_action,p_data,p_property).then(job=>
    forceDaily&&fn==='oms_rate_watch'&&p_action==='claim'&&job?{...job,daily:true}:job),
 credentials:async()=>({secret:{},beds_property_id:11,omsProperty:p}),
 api:async(path,_,body,opts)=>{
  if(body){
   assert.equal(opts.rateWrite,true);assert.equal(path,'/inventory/rooms/calendar');
   writes++;
   for(const patch of body[0].calendar)prices.find(x=>x.from===patch.from).multiplier=patch.multiplier;
   return [{success:true}];
  }
  if(path.startsWith('/properties?'))return {data:[{id:11,roomTypes:rooms,currency:'KRW'}]};
  if(path.startsWith('/bookings?'))return {data:bookings};
  if(path.startsWith('/inventory/rooms/calendar?')){
    if(changeStock>0&&--changeStock===0)return {data:[{roomId:1,calendar:prices.map(x=>({...x,numAvail:4}))}]};
    return {data:[{roomId:1,calendar:prices}]};
  }
  throw Error('unexpected call');
 }
});
const settings={roomIds:[1]},save=(mode,version,confirm=false)=>rates.run('rates_watch_save',{property_id:p,settings,revision,version,mode,kind:'surge',cap:250,confirm});
await assert.rejects(()=>save('auto',0),/확인/);
await assert.rejects(()=>save('watch',0),/감시 방식/);
const standby=await save('off',0);assert.equal(standby.options.cap,250);assert.equal(standby.options.mode,'off');
assert.equal(await watch('claim'),null);
await save('auto',1,true);
await assert.rejects(()=>save('auto',1,true),/변경/);
const lock=await watch('claim');
assert.ok(lock.lease);assert.equal(await watch('claim'),null);
for(const [i,b] of bookings.entries())await db.query("insert into omg_private.online_bookings values ($1,$2,$3,$4,$5,'confirmed',$6)",[p,i,night,out,b.bookingTime,JSON.stringify(b)]);
await assert.rejects(()=>watch('guard',lock),/새 예약/);
await watch('finish',lock);
const j=await watch('claim'),data=await watch('data',j);
assert.equal(data.sales.length,5);assert(!JSON.stringify(data).includes('X0'));
await db.exec('update omg_private.online_bookings set data=data');
assert.equal((await watch('guard',j)).ok,true);
await watch('finish',j);
let result;
// Quantity changes after preview and before POST must prevent even the first write.
changeStock=2;await save('auto',2,true);await rates.watch();
assert.match((await watch('get')).error,/판매 상태/);assert.equal(writes,0);
await save('auto',3,true);await rates.watch();
result=await watch('get');
assert.equal(result.error,null,result.error);assert.equal(result.report.applied,4);
assert.equal(result.report.signals.length,4);assert.equal(result.report.prices.length,4);
assert(result.report.signals.every(x=>x.strong));
assert.equal(writes,1);assert(prices.every(x=>x.multiplier===1.5));
await save('auto',4,true);await rates.watch();assert.equal(writes,1);
assert.equal((await watch('get')).error,null);
await db.exec("update omg_private.online_bookings set status='cancelled' where id=1");
const k=await watch('claim'),updated=await watch('data',k);
assert.equal(updated.losses.length,1);assert.equal(updated.sales.length,4);
assert.equal(updated.previous[0].items.length,4);
await watch('finish',k);
const stopped=await rates.run('rates_watch_save',{property_id:p,revision,version:5,mode:'off',kind:'surge'});
assert.equal(stopped.options.mode,'off');assert.equal(stopped.options.cap,250);await db.exec('delete from omg_private.online_bookings');
assert.equal(await watch('claim'),null);
// One atomic master switch, rolling calendar, preview-only read, daily run and stop.
// Force the daily flag in the fixture only so CI never depends on the Korean wall clock.
const {monthEnd}=await import('../../supabase/functions/beds24/rate-pilot.mjs');
const pilot={roomIds:[1],policy:'target',targets:[90,80,65,50],profile:'normal',min:70,max:250,floors:{}};
const control=(version,enabled,settings,confirm=false)=>rates.run('rates_watch_save',{property_id:p,revision,version,kind:'pilot',enabled,settings,confirm});
await assert.rejects(()=>control(6,true,pilot),/확인/);
const off=await control(6,false,pilot);
assert.equal(off.options.daily,undefined);assert.equal(await watch('claim'),null);
const on=await control(7,true,pilot,true);
assert.equal(on.options.mode,'auto');assert.equal(on.options.daily.rolling,true);
assert.equal(on.options.pilot.profile,'normal');
await assert.rejects(()=>save('off',8),/새로고침/);
bookings.length=0;
prices=Array.from({length:1+(Date.parse(monthEnd(today(),3))-Date.parse(today()))/86400000},(_,i)=>({from:offset(today(),i),numAvail:10,price1:100000,multiplier:1}));
const draft=await rates.run('rates_propose',{property_id:p,revision,settings:pilot});
assert.equal(draft.months.length,4);assert.equal(draft.proposals.length,prices.length);
assert.equal(draft.settings.to,monthEnd(today(),3));assert.equal(writes,1);
assert.equal(draft.months[3].target,50);assert.equal(draft.proposals.at(-1).target,98);
forceDaily=true;
await rates.watch();
forceDaily=false;
const active=await watch('get');
assert.equal(active.error,null,active.error);
assert.equal(active.nightly.applied,prices.length);assert.equal(writes,2);
assert.equal(prices.at(-1).multiplier,.98);
const paused=await control(8,false);
assert.equal(paused.options.mode,'off');assert.equal(paused.options.daily,undefined);assert.equal(paused.options.pilot.profile,'normal');
assert.equal(await watch('claim'),null);
await assert.rejects(()=>rates.run('rates_apply',{property_id:p,id:draft.id,keys:[draft.proposals[0].key]}),/자동설정/);
assert.equal(writes,2);
console.log('Rate watch database and simulated Beds24: permissions, queue, duplicate events, lease invalidation, 4-night surge, verified writes, replay, cancellation, pause passed');
}finally{await db.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
