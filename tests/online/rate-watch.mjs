import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scanDemand,offset,lastSteps,watchPlan} from '../../supabase/functions/beds24/rate-watch.mjs';
const today='2027-01-02',now=Date.parse(today+'T03:00:00Z'),night='2027-09-10',rooms=[{id:1,qty:10}];
const sales=(n=5,a=night,len=1)=>Array.from({length:n},(_,i)=>({a,d:offset(a,len),r:'1',g:i+1,t:new Date(now-60000-i*1000).toISOString()}));
const scan=(s,more={})=>scanDemand({sales:s,...more},rooms,today,now);
const props=(s=sales())=>({scan:scan(s),prior:new Map(),rows:[{date:night,room_id:1,available:10-s.length,multiplier:100,prices:{price1:100000}}],
 bookings:s.map(x=>({arrival:x.a,departure:x.d,apiReference:'ref'+x.g,bookingTime:x.t,price:150000,roomId:1,status:'confirmed'})),
 rooms,options:{roomIds:[1],cap:250,floors:{},excluded:[]},config:{},now});
test('isolated night, concert range, one-day break, date boundaries',()=>{
 const {signals,groups,end}=scan(sales(5,night,4));
 assert.equal(end,offset(today,539));
 assert.deepEqual(groups,[{from:night,to:offset(night,3)}]);
 assert.deepEqual(signals.map(x=>[x.strong,x.occ,x.outer]),Array(4).fill([true,50,0]));
 assert.equal(scan([...sales(),...sales(4,offset(night,2))]).groups.length,2);
 assert.equal(scan(sales(4,offset(today,600))).end,offset(today,600));
 assert.equal(scan([],{through:offset(today,700)}).end,offset(today,700));
 assert.equal(scan(sales(5,offset(today,539))).signals[0].observe,true);
 assert.deepEqual(scan(sales()).signals[0].net,[5,5,5,5,5]);
 assert.equal(scan(sales(),{losses:sales(4)}).signals[0].strong,false);
 assert.equal(scan(sales(1),{peers:[night]}).signals[0].observe,true);
 const lost=sales(1)[0];
 // Active bookings already omit a new sale cancelled during this same window.
 assert.equal(scan(sales(),{losses:[{...lost,booked:lost.t}]}).signals[0].net[1],5);
 assert.equal(scan(sales(),{losses:[{...lost,booked:'2026-12-01'}]}).signals[0].net[1],4);
});
test('one party, missing stock, stale bookings, manual settings and caps',()=>{
 const plan=p=>watchPlan(p).changes.map(x=>x.target);
 assert.deepEqual(plan(props()),[150]);
 assert.deepEqual(plan(props(sales(2))),[120]);
 assert.deepEqual(plan(props(sales().map(x=>({...x,g:1})))),[]);
 for(const edit of [
  p=>p.bookings.pop(),p=>p.rows[0].available=0,p=>p.rows[0].multiplier=120,
  p=>p.config.seasons=[{from:night,to:night,policy:'fixed'}],p=>p.options.floors[1]=170000,
  p=>p.config.seasons=[{from:night,to:night}],p=>p.config.seasons=[{from:night,to:night,policy:'flex'}],p=>p.bookings.forEach(b=>b.masterId=1)]){
  const p=props();edit(p);assert.deepEqual(plan(p),[]);
 }
 const p=props();p.options.cap=135;assert.deepEqual(plan(p),[135]);
});
test('a repeated scan cannot compound. Require new sales at the increased price; long lead holds for two weeks',()=>{
 const p=props(sales(6));
 const row=p.rows[0];row.multiplier=row.managed_multiplier=150;
 const step={date:night,room_id:1,target:150,anchor:100};
 const prior=at=>lastSteps([{at:new Date(at).toISOString(),items:[step]}]);
 p.prior=prior(now-1000);
 assert.equal(watchPlan(p).changes.length,0);
 p.prior=prior(now-60500);p.bookings[0].price=100000;
 assert.equal(watchPlan(p).changes.length,0);
 p.bookings[0].price=150000;assert.equal(watchPlan(p).changes[0].target,180);
 p.now+=25*3600000;p.scan=scanDemand({sales:sales(6)},rooms,offset(today,1),p.now);
 assert.equal(watchPlan(p).changes.length,0);
 p.now+=13*86400000;p.scan=scanDemand({sales:sales(6)},rooms,offset(today,14),p.now);
 assert.equal(watchPlan(p).changes[0].target,140);
 p.config.seasons=[{from:night,to:night}];assert.equal(watchPlan(p).changes.length,0,'special date stops unwind');
});

import {createWatch} from '../../supabase/functions/beds24/rate-watch-worker.mjs';
import {today as kstDate} from '../../supabase/functions/beds24/rate-model.mjs';
test('staged increases stop at the cap, including with more than one new reservation per scan',()=>{
 for(const [count,current,expected] of [[6,150,180],[7,180,210],[8,210,250],[9,250,250]]){
  const p=props(sales(count));
  p.rows[0].multiplier=p.rows[0].managed_multiplier=current;
  p.bookings.forEach(x=>x.price=current*1000);
  p.prior=lastSteps([{at:new Date(now-120000).toISOString(),items:[{date:night,room_id:1,anchor:100,target:current}]}]);
  assert.equal(watchPlan(p).results[0].target,expected);
 }
});
test('daily job only applies fresh, eligible changes under the review threshold and rechecks the lease',async()=>{
 const date=kstDate(),to=offset(date,1),settings={roomIds:[1],from:date,to,maxStep:25};
 const job={property:'test',config:{},today:date,revision:1,generation:1,lease:'lock',rooms,options:{daily:settings},daily:true};
 const rows=[date,to].map((date,i)=>({date,room_id:1,available:10-i*4,booked:i*4,prices:{price1:100000},multiplier:100}));
 let preview,finish,checks=0;
 const watcher=createWatch({
  rpc:async(_,{p_action,p_data})=>{
   if(p_action==='claim')return job;
   if(p_action==='guard'){checks++;return {ok:true};}
   if(p_action==='finish'){finish=p_data;return {ok:true};}
   throw Error('unexpected');
  },
  refresh:async()=>({rooms,rows}),
  ctl:async()=>({config:{},rooms,days:rows,history:[]}),
  aiCtl:async(action,p,data)=>{if(action==='recent')return [];preview=data;return {id:'job'};},
  advisor:async()=>({summary:'test',bands:[0,1,2,3].map(band=>({band,target:80,discount:20,premium:25,weekend:0}))}),
  payload:(c)=>c,apply:async(p,id,keys,guard)=>{assert.equal(id,'job');await guard();return {ok:true};}
 });
 await watcher.drain();
 assert.equal(finish.error,undefined,finish.error);
 assert.equal(preview.kind,'daily');assert.equal(preview.payload.length,1);
 assert.equal(preview.payload[0].date,to);
 assert.deepEqual(finish.nightly,{date,applied:1,held:1});assert(checks>=3);
});
