import test from 'node:test';
import assert from 'node:assert/strict';
import {monthEnd,discountCap,paceStage,pilotSettings,monthPlans,pilotPlan,daySummary} from '../../supabase/functions/beds24/rate-pilot.mjs';
import {today,dates} from '../../rate-model.mjs';
import {offset} from '../../supabase/functions/beds24/rate-watch.mjs';

const rooms=[{id:1,qty:10}],s={policy:'target',profile:'normal',targets:[90,80,65,50],roomIds:[1],floors:{},min:70,max:250};
const date='2027-04-01',asOf='2027-01-01',row={date,room_id:1,booked:0,available:10,multiplier:100,prices:{price1:100000}};
const month={month:'2027-04',valid:true,occ:10,target:50,pace:0,required:4,stage:3};
const simulate=(r={},m={},settings={},config={},protectedDates=new Set())=>pilotPlan({
 state:{rooms,days:[{...row,...r}],config},settings:{...s,...settings},months:[{...month,...m}],asOf,from:date,to:date,protectedDates,
 strategy:{summary:'test',bands:[0,1,2,3].map(band=>({band,target:80,discount:30,premium:50,weekend:0}))}
})[0];
test('four rolling stay-months include leap day and use KST calendar boundaries',()=>{
 assert.equal(monthEnd('2027-11-30',3),'2028-02-29');
 assert.equal(monthEnd('2027-01-31',3),'2027-04-30');
 for(const [d,expected] of [['2027-01-08',[30,20,10,0]],['2027-01-09',[25,18,9,0]],['2027-02-01',[20,15,7,0]],['2027-03-31',[15,10,5,0]],['2027-04-30',[10,7,3,0]],['2027-05-01',[0,0,0,0]]]){
  assert.deepEqual(['aggressive','normal','minimal','none'].map(x=>discountCap(d,asOf,x)),expected);
 }
 assert.equal(discountCap('2027-02-02','2027-01-31','normal'),20);
 for(const patch of [{targets:[90,80,50]},{targets:[90,80,65,101]},{profile:'other'},{roomIds:[]},{floors:{1:-1}},{min:101},{max:98},{policy:'bad'}])
  assert.throws(()=>pilotSettings({...s,...patch},rooms,today()));
});
test('300 April nights, 50% by January end. Pace increases discount then backs out',()=>{
 let level=0;
 for(const [d,booked,pace,want] of [[1,30,0,1],[15,60,30/14,2],[22,75,15/7,3],[27,129,54/5,2],[28,139,10,1],[29,150,10,0]]){
  level=paceStage(150-booked,pace,31-d,d,level);assert.equal(level,want);
 }
 assert.equal(paceStage(30,5,15,15,0),0);
 const days=dates(date,'2027-04-30'),rows=days.map(d=>({...row,date:d,booked:1,available:9}));
 const bookings=[{arrival:date,departure:'2027-05-01',roomId:1,bookingTime:'2026-12-01',status:'confirmed',price:3000000}];
 const plan=(o={})=>monthPlans({rows,rooms,bookings,asOf,settings:s,now:Date.parse(asOf),...o})[3];
 assert.equal(plan().total,300);assert.equal(plan().booked,30);assert.equal(plan().required,4);
 assert.equal(plan().revpar,10000);assert.equal(plan().stage,1);
 assert.equal(plan({rows:rows.slice(1)}).valid,false);
 assert.equal(plan({last:{months:[{...plan(),trail:[{day:'2026-12-25',booked:37}]}]}}).pace,-1);
 const stalled=plan({rows:rows.map(r=>({...r,managed_multiplier:95,multiplier:95})),last:{months:[{...plan(),since:'2026-12-16'}]}});
 assert.equal(stalled.stalled,true);
});
test('discount caps are absolute. Protect exclusions, surge windows, manual overrides, stock and floors',()=>{
 assert.equal(simulate().target,95);
 const managed={multiplier:95,managed_multiplier:95};
 assert.equal(simulate(managed).target,93);
 assert.equal(simulate({...managed,multiplier:93,managed_multiplier:93}).status,'hold');
 assert.equal(simulate({}, {},{profile:'minimal'}).target,97);
 assert.equal(simulate({}, {},{profile:'none'}).target,100);
 assert.equal(simulate({}, {},{policy:'auto',profile:'minimal'}).target,97);
 assert.equal(simulate({}, {},{policy:'auto',profile:'none'}).target,100);
 assert.equal(simulate({}, {},{floors:{1:98000}}).target,98);
 assert.equal(simulate(managed,{stage:0}).target,100);
 assert.equal(simulate({booked:5,available:5}).target,100);
 for(const x of [simulate({available:null}),simulate({closed:true}),simulate({}, {valid:false}),simulate({multiplier:120}),
  simulate({}, {}, {}, {seasons:[{from:date,to:date}]}),simulate({}, {}, {}, {},new Set([date])),simulate(managed,{stalled:true})])
  assert.equal(x.status,'protected');
 assert.deepEqual(daySummary([simulate(),simulate(managed,{stage:0}),{...simulate(),date:offset(date,1)}]),{up:0,down:1,both:1,protected:0,hold:0});
});
