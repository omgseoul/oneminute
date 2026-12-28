import test from 'node:test';import assert from 'node:assert/strict';
import {dateKey,calendarDays,addDays,monthShift,itemsForDay,orderTasks} from '../../calendar-widget-model.mjs';
test('property timezone and month/year boundaries are independent of Windows timezone',()=>{
  assert.equal(dateKey('2026-12-31T16:00:00Z','Asia/Seoul'),'2027-01-01');assert.equal(dateKey('2026-12-31T16:00:00Z','America/New_York'),'2026-12-31');
  assert.equal(monthShift('2026-12-31',1),'2027-01-01');assert.equal(addDays('2028-02-28',1),'2028-02-29');
});
test('calendar shows full weeks and two-week mode retains the selected period',()=>{
  assert.equal(calendarDays('2026-12-28').length,35);assert.equal(calendarDays('2026-12-28')[0],'2026-11-29');
  assert.equal(calendarDays('2027-05-01').length,42);assert.equal(calendarDays('2026-12-28','fortnight').length,14);
});
test('midnight-exclusive events, multi-day events and overdue tasks render on correct days',()=>{
  const events=[{id:'e',start_at:'2026-12-27T15:00:00Z',end_at:'2026-12-28T15:00:00Z'}],tasks=[{id:'t',due_at:'2026-12-27T14:59:00Z'}];
  assert.deepEqual(itemsForDay(events,tasks,'2026-12-28','Asia/Seoul','2026-12-28').map(x=>x.id),['e','t']);
  assert.equal(itemsForDay(events,tasks,'2026-12-29','Asia/Seoul','2026-12-28').length,0);
});
test('overdue before urgent future, immutable sorting',()=>{
  const rows=[{id:'future',priority:'urgent',due_at:'2027-01-02T00:00:00Z'},{id:'late',priority:'normal',due_at:'2026-12-26T00:00:00Z'}];
  assert.equal(orderTasks(rows,'Asia/Seoul',Date.parse('2026-12-28T00:00:00Z'))[0].id,'late');assert.equal(rows[0].id,'future');
});
