import test,{beforeEach} from 'node:test';import assert from 'node:assert/strict';import {defaultConfig,validateConfig,recommend,occupancy,dates,flattenCalendar} from '../../rate-model.mjs';import {isRateWrite,createRates} from '../../supabase/functions/beds24/rates.mjs';import fs from 'node:fs';
// Keep dated pricing fixtures independent of the real calendar.
beforeEach(t=>t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-01T00:00:00Z')}));
const c=()=>({...defaultConfig(),rules:[{name:'discount',daysFrom:0,daysTo:30,occFrom:0,occTo:30,adjust:-10}],seasons:[{name:'peak',from:'2027-12-24',to:'2027-12-24',multiplier:200,policy:'floor'}]});
test('special periods always leave actual prices alone, including legacy policies',()=>{
 const x=validateConfig(c());
 for(const policy of [undefined,'flex','floor','fixed']){
  x.seasons[0].policy=policy;
  for(const occ of [20,70,null]){
   const rec=recommend(x,'2027-12-24',occ,'2027-12-01');
   assert.equal(rec.multiplier,null);assert.equal(rec.protected,true);
  }
 }
 assert.equal(recommend(x,'2027-12-23',20,'2027-12-01').multiplier,90);
 assert.equal(recommend(x,'2027-12-23',null,'2027-12-01').multiplier,null);
 assert.equal(recommend(x,'2027-12-23',30,'2027-12-01').multiplier,100);
 x.seasons.push({...x.seasons[0]});assert.throws(()=>validateConfig(x),/겹/);
});
test('annual dates, leap dates, overlap validation and occupancy exclusions',()=>{assert.equal(dates('2027-01-01','2027-12-31').length,365);assert.equal(dates('2028-01-01','2028-12-31').length,366);assert.throws(()=>dates('2027-02-29','2027-03-01'));const x=c();x.rules.push({...x.rules[0]});assert.throws(()=>validateConfig(x),/겹/);assert.equal(occupancy([{booked:6,available:2}]),75);assert.equal(occupancy([{booked:0,available:0}]),null);assert.equal(occupancy([{booked:0,available:null}]),null);assert.equal(occupancy([{booked:6,available:-1}]),100);});
test('366-day base update is split per room, verified, and a 367-day preview is rejected before provider calls',async()=>{
 const from='2028-01-01',to='2028-12-31',rooms=Array.from({length:5},(_,i)=>({id:i+1,name:'Room '+(i+1),qty:1}));
 const prices=new Map(rooms.map(r=>[r.id,80000])),writes=[];
 let calls=0,job,state={config:defaultConfig(),rooms,days:[]},finished;
 const engine=createRates({
  credentials:async()=>({beds_property_id:1,secret:{token:'fixture'}}),
  rpc:async(_,a)=>{
   if(a.p_action==='auth')return {key:'owner'};
   if(a.p_action==='cache'){state={...state,...a.p_data};return {};}
   if(a.p_action==='get')return state;
   if(a.p_action==='prepare'){job={id:'annual',...a.p_data};return job;}
   if(['job','claim'].includes(a.p_action))return job;
   if(a.p_action==='finish'){finished=a.p_data;return {};}
   return {};
  },
  api:async(path,headers,body)=>{
   calls++;
   if(body){writes.push(body);for(const room of body)prices.set(room.roomId,room.calendar[0].price1);return [{success:true}];}
   if(path.startsWith('/properties'))return {data:[{id:1,currency:'KRW',roomTypes:rooms}]};
   if(path.startsWith('/bookings'))return {data:[]};
   return {data:rooms.map(r=>({roomId:r.id,calendar:[{from,to,price1:prices.get(r.id),multiplier:1.5,numAvail:1}]}))};
  }
 });
 const args={property_id:'one',kind:'base',from,to,roomIds:rooms.map(r=>r.id),priceSlot:1,weekdays:[0,1,2,3,4,5,6],prices:Object.fromEntries(rooms.map(r=>[r.id,100000]))};
 await assert.rejects(()=>engine.run('rates_preview',{...args,to:'2029-01-01'},'fixture'),/366/);
 assert.equal(calls,0,'over-limit request stops before external data transfer');
 const preview=await engine.run('rates_preview',args,'fixture');assert.equal(preview.count,1830);assert.equal(writes.length,0);
 await engine.run('rates_apply',{property_id:'one',id:preview.id},'fixture');
 assert.equal(writes.length,5);assert.equal(finished.status,'applied');
 assert(writes.every(body=>body.length===1&&body[0].calendar.length===366&&Buffer.byteLength(JSON.stringify(body))<1000000));
 assert(writes.flatMap(body=>body[0].calendar).every(row=>Object.keys(row).sort().join(',')==='from,price1,to'),'base update never changes availability or multiplier');
});
test('calendar multipliers use factor, writes cannot change availability or arbitrary fields',()=>{const r=flattenCalendar([{roomId:1,calendar:[{from:'2027-01-01',to:'2027-01-02',multiplier:2,price1:100,numAvail:4}]}],'2027-01-01','2027-01-02');assert.equal(r.length,2);assert.equal(r[0].multiplier,200);assert(isRateWrite('/inventory/rooms/calendar',[{roomId:1,calendar:[{from:'2027-01-01',to:'2027-01-01',multiplier:2}]}],true));assert(!isRateWrite('/inventory/rooms/calendar',[{roomId:1,calendar:[{from:'2027-01-01',to:'2027-01-01',numAvail:0}]}],true));assert(!isRateWrite('/bookings',[],true));assert.equal(fs.readFileSync('rate-model.mjs','utf8'),fs.readFileSync('supabase/functions/beds24/rate-model.mjs','utf8'));});
test('auth enforced before any provider request',async()=>{let calls=0;const r=createRates({rpc:async()=>{throw Error('권한');},api:async()=>{calls++;},credentials:async()=>{calls++;}});await assert.rejects(()=>r.run('rates_refresh',{property_id:'other',from:'2027-01-01',to:'2027-12-31'},null),/권한/);assert.equal(calls,0);});
test('apply detects external conflict, verifies provider response and never retries uncertain writes',async()=>{for(const scenario of ['conflict','partial','ok']){let value=scenario==='conflict'?1.5:1,writes=0,finish;const job={id:'j',detail:{from:'2027-01-01',to:'2027-01-01'},previous:[{roomId:1,calendar:[{from:'2027-01-01',to:'2027-01-01',multiplier:1}]}],payload:[{roomId:1,calendar:[{from:'2027-01-01',to:'2027-01-01',multiplier:2}]}]};const r=createRates({rpc:async(_,a)=>{if(a.p_action==='auth')return {key:'owner'};if(a.p_action==='claim')return job;if(a.p_action==='finish')finish=a.p_data;return {};},credentials:async()=>({beds_property_id:1,secret:{token:'t'}}),api:async(path,h,body)=>{if(body){writes++;value=2;return scenario==='partial'?[{success:false}]:[{success:true}];}if(path.startsWith('/properties'))return {data:[{id:1,roomTypes:[{id:1,qty:1}]}]};if(path.startsWith('/bookings'))return {data:[]};return {data:[{roomId:1,calendar:[{from:'2027-01-01',multiplier:value,numAvail:1}]}]};}});if(scenario==='partial')await assert.rejects(()=>r.run('rates_apply',{property_id:'p',id:'j'},'t'));else await r.run('rates_apply',{property_id:'p',id:'j'},'t');assert.equal(finish.status,{conflict:'conflict',partial:'uncertain',ok:'applied'}[scenario]);assert.equal(writes,scenario==='conflict'?0:1);}});
test('special period blocks rule changes and still permits explicit manual price editing',async()=>{const cfg={...defaultConfig(),roomIds:[1],seasons:[{name:'holiday',from:'2027-01-01',to:'2027-01-01',multiplier:200,policy:'floor'}]},state={config:cfg,rooms:[{id:1,name:'test'}],days:[{room_id:1,date:'2027-01-01',available:8,booked:2,multiplier:198,prices:{price1:100}}]};let prepared;const engine=createRates({rpc:async(_,a)=>{if(a.p_action==='auth')return {key:'owner'};if(a.p_action==='get')return state;if(a.p_action==='prepare'){prepared=a.p_data;return {id:'j',detail:a.p_data.detail};}return {};},credentials:async()=>({beds_property_id:1,secret:{token:'t'}}),api:async path=>path.startsWith('/properties')?{data:[{id:1,currency:'KRW',roomTypes:[{id:1,name:'test',qty:10}]}]}:path.startsWith('/bookings')?{data:[]}:{data:[{roomId:1,calendar:[{from:'2027-01-01',numAvail:8,multiplier:1.98,price1:100}]}]}});const args={property_id:'p',from:'2027-01-01',to:'2027-01-01',roomIds:[1]};assert.equal((await engine.run('rates_preview',args,'t')).empty,true);assert.equal(prepared,undefined);await engine.run('rates_preview',{...args,kind:'base',priceSlot:1,weekdays:[0,1,2,3,4,5,6],prices:{1:150}},'t');assert.equal(prepared.payload[0].calendar[0].price1,150);assert.equal(prepared.payload[0].calendar[0].multiplier,undefined);assert.equal(prepared.previous[0].calendar[0].price1,100);await assert.rejects(()=>engine.run('rates_preview',{...args,roomIds:[2]},'t'),/객실/);});

test('room comparison preserves weighted totals, independent series and unknown gaps',async()=>{
 const {occupancySeries}=await import('../../rates-occupancy.mjs');
 const rooms=[{id:1,name:'Double'},{id:2,name:'Family'}],days=['2026-12-01','2026-12-02','2026-12-03'];
 const rows=[{date:days[0],room_id:1,booked:1,available:1},{date:days[0],room_id:2,booked:1,available:0},{date:days[1],room_id:1,booked:0,available:2},{date:days[2],room_id:1,booked:null,available:null},{date:days[2],room_id:2,booked:0,available:1}];
 const series=occupancySeries(rooms,rows,days,['total','1','2','1','invalid']);
 assert.deepEqual(series.map(s=>s.key),['total','1','2']);
 assert(Math.abs(series[0].days[0].occupancy-200/3)<1e-10);
 assert.deepEqual(series[1].days.map(d=>d.occupancy),[50,0,null]);
 assert.deepEqual(series[2].days.map(d=>d.occupancy),[100,null,0]);
 assert.equal(series[0].days[1].occupancy,null);assert.equal(series[0].days[2].occupancy,null);
 assert.deepEqual(occupancySeries(rooms,rows,days,[]),[]);
 assert.equal(occupancySeries([],[],days)[0].days[0].occupancy,null);
});
