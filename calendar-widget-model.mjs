// Date keys are property-local calendar dates, never the PC's local timezone.
export function dateKey(value=Date.now(),zone='Asia/Seoul') {
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(value)).map(x=>[x.type,x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
export function addDays(key,n) { const d=new Date(key+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10); }
export function monthShift(key,n) { const d=new Date(key.slice(0,7)+'-01T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+n);return d.toISOString().slice(0,10); }
export function calendarDays(key,mode='month') {
  const first=mode==='fortnight'?key:key.slice(0,7)+'-01';
  const start=addDays(first,-new Date(first+'T12:00:00Z').getUTCDay());
  const count=mode==='fortnight'?14:Math.ceil((new Date(first+'T12:00:00Z').getUTCDay()+new Date(Date.UTC(+key.slice(0,4),+key.slice(5,7),0)).getUTCDate())/7)*7;
  return Array.from({length:count},(_,i)=>addDays(start,i));
}
export function itemsForDay(events,tasks,day,zone,today) {
  const rows=events.filter(e=>e.start_at&&e.end_at&&dateKey(e.start_at,zone)<=day&&dateKey(new Date(e.end_at).getTime()-1,zone)>=day).map(e=>({...e,kind:'event'}));
  for(const t of tasks){const due=t.due_at?dateKey(t.due_at,zone):null;if(due===day||day===today&&(due&&due<today||!due&&t.timing==='today'))rows.push({...t,kind:'task'});}
  return rows;
}
export function orderTasks(tasks,zone,now=Date.now()) {
  const today=dateKey(now,zone),priority={urgent:0,important:1,normal:2};
  const overdue=t=>!!t.due_at&&dateKey(t.due_at,zone)<today;
  return [...tasks].sort((a,b)=>Number(overdue(b))-Number(overdue(a))||(priority[a.priority]??2)-(priority[b.priority]??2)||String(a.due_at||'9999').localeCompare(String(b.due_at||'9999')));
}
