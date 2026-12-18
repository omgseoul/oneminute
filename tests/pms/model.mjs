import test from 'node:test';import assert from 'node:assert/strict';import {quote,calendarSize,stackRoom,DAY,todayStamp,barBounds,moveBooking,canMove,toggleStatus,sanitizeSettings} from '../../pms-calendar-model.mjs';
test('Today uses property timezone, including UTC date boundary',()=>{assert.equal(new Date(todayStamp('Asia/Seoul',new Date('2026-12-16T18:00Z'))).toISOString().slice(0,10),'2026-12-17')});
test('Room move preserves dates and allows overlap, permits checkout boundary',()=>{const rows=[{id:'a',room:101,in:0,out:2*DAY,statuses:[]},{id:'b',room:102,in:DAY,out:3*DAY},{id:'c',room:103,in:2*DAY,out:4*DAY}];assert.equal(canMove(rows,'a',102),true);assert.equal(moveBooking(rows,'a',103),true);assert.deepEqual([rows[0].in,rows[0].out],[0,2*DAY]);assert.equal(moveBooking(rows,'a',999),false)});
test('Half/full visual occupancy never mutates reservation dates',()=>{const b={in:DAY,out:3*DAY};assert.deepEqual(barBounds(b,0,7,'half'),{left:1.5,right:3.5,arrival:true,departure:true});assert.equal(barBounds(b,0,7,'full').left,1);assert.equal(barBounds(b,2*DAY,7,'half').arrival,false);assert.equal(b.in,DAY)});
test('Status toggles, Checkin and Checkout are mutually exclusive, Pinsent carries no PIN',()=>{const b={statuses:['Checkin','Pinsent']};toggleStatus(b,'Checkout');assert.deepEqual(b.statuses,['Pinsent','Checkout']);toggleStatus(b,'VIP');toggleStatus(b,'VIP');assert.equal(b.statuses.includes('VIP'),false);assert.equal('pin' in b,false)});
test('Invalid stored color/setting values cannot become styles',()=>{const s=sanitizeSettings({fill:'oops',colors:{booking:'red;background:url(x)',airbnb:'#abcdef'}});assert.equal(s.fill,'half');assert.equal(s.colors.booking,'#327fc1');assert.equal(s.colors.airbnb,'#abcdef')});
test('Limit simultaneous stays, not the total number touched by a long stay',()=>{
 const rows=[0,1,2,3].map(i=>({id:String(i),room:101,in:i,out:i+1}));
 for(const room of [102,103,104])rows.push({id:String(room),room,in:0,out:4});
 assert.ok(moveBooking(rows,'102',101));
 assert.ok(moveBooking(rows,'103',101));
 assert.equal(stackRoom(rows.filter(b=>b.room===101)).count,3);
 assert.equal(moveBooking(rows,'104',101),false);
 assert.equal(rows.at(-1).room,104);
 assert.ok(moveBooking(rows,'103',103));
 assert.ok(moveBooking(rows,'104',101));
});
test('Calendar sizes preserve the original and compact layouts with a midpoint',()=>{
 assert.equal(sanitizeSettings({}).viewSize,'small');
 assert.equal(sanitizeSettings({viewSize:'invalid'}).viewSize,'small');
 for(const mobile of [true,false])for(const week of [true,false])for(const density of ['compact','comfortable']){
  const [small,medium,large]=['small','medium','large'].map(viewSize=>calendarSize(sanitizeSettings({viewSize,density}),mobile,week,mobile?384:1280,week?7:31));
  for(const key of Object.keys(small))assert.ok(Math.abs(medium[key]-(small[key]+large[key])/2)<.001);
  assert.equal(large.roomWidth,mobile?76:96);
  assert.equal(large.rowHeight,density==='comfortable'?48:mobile?40:36);
  if(mobile)assert.equal(large.dayWidth,86);
  if(week)assert.ok(Math.abs(small.dayWidth*7+small.roomWidth-(mobile?384:1280))<.01);
 }
});
test('Trial prices and restrictions use occupied nights and arrival limits',()=>{
 const a=Date.parse('2026-12-18'),rule={from:'2026-12-18',to:'2026-12-18',percent:120,min:2,max:3};
 const type={price:60000,rules:[rule]};
 assert.equal(quote(type,a,a+2*DAY).total,132000);
 assert.ok(quote(type,a,a+DAY).error);
 assert.ok(quote(type,a,a+4*DAY).error);
 type.rules.push({...rule,sale:'closed'});
 assert.ok(quote(type,a,a+2*DAY).error);
 assert.equal(quote(type,a-DAY,a).total,60000);
 type.rules.at(-1).sale='noout';
 assert.ok(quote(type,a-DAY,a).error);
});
import {assignmentReport,splitStay} from '../../pms-calendar-model.mjs';
test('Split preserves total and checkout boundary over multiple segments',()=>{
 const b={id:'a',price:10001,in:0,out:3*DAY,statuses:['Checkin','VIP']};
 const [a,z]=splitStay(b,DAY,'b');
 assert.equal(a.out,z.in);assert.equal(a.price+z.price,b.price);
 assert.deepEqual(z.statuses,['VIP']);assert.equal(z.group,a.group);
 assert.throws(()=>splitStay(b,b.out,'bad'));
 assert.throws(()=>splitStay(b,0,'bad'));
});
test('Type demand includes waiting stays, room conflicts and adjacent stays differ',()=>{
 const cat=[{id:'t',rooms:[{label:'R1'},{label:'R2'}]}];
 const stay=(id,room,a,b)=>({id,room,typeId:'t',in:a*DAY,out:b*DAY});
 const rows=[stay('a','R1',0,2),stay('b','R1',1,3),stay('c','R1',3,4)];
 let r=assignmentReport(cat,rows,0,5*DAY);
 assert.deepEqual([...r.clashes],['a','b']);assert.equal(r.shortages.length,0);
 rows.push(stay('d',null,0,4));r=assignmentReport(cat,rows,0,5*DAY);
 assert.equal(r.waiting.length,1);assert.equal(r.shortages.length,1);
 assert.equal(r.shortages[0].start,DAY);assert.equal(r.shortages[0].end,2*DAY);
 assert.equal(r.shortages[0].missing,1);
 assert.equal(assignmentReport(cat,rows,2*DAY,3*DAY).clashes.size,0);
});
