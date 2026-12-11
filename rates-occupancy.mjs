import {occupancy} from './rate-model.mjs?v=20261211-rates';

// A total is weighted by inventory; missing room data must never look like zero.
export function occupancySeries(rooms,rows,dayList,choices=['total']){
 const ids=rooms.map(r=>Number(r.id)),byDay=new Map();
 for(const row of rows){if(!byDay.has(row.date))byDay.set(row.date,new Map());byDay.get(row.date).set(Number(row.room_id),row);}
 const chosen=new Set(choices.map(String));
 return ['total',...rooms.map(r=>String(r.id))].filter(key=>chosen.has(key)).flatMap(key=>{
  const room=rooms.find(r=>String(r.id)===key);if(key!=='total'&&!room)return [];
  const selected=key==='total'?ids:[Number(room.id)];
  return [{key,label:key==='total'?'전체 합계':room.name,days:dayList.map(date=>{
   const group=selected.map(id=>byDay.get(date)?.get(id)).filter(Boolean);
   return {date,rows:group,occupancy:selected.length&&group.length===selected.length?occupancy(group):null};
  })}];
 });
}
