export const DAY=86400000;
export const groups=[['Mini single',[101,102,103,104]],['Single',[201,202,203,204]],['Double',[301,302,303,304]],['Family',[401,402,403,404]]];
export const rooms=groups.flatMap(g=>g[1]);
export const statusNames=['Checkin','Checkout','Cleaning','Pinsent','VIP'];
export const channelNames={booking:'Booking.com',airbnb:'Airbnb',agoda:'Agoda',direct:'직접 예약'};
export const defaults={price:false,multiplier:false,fill:'half',density:'compact',colors:{booking:'#327fc1',airbnb:'#d57978',agoda:'#9280bb',direct:'#479880'}};
export function iso(v){return new Date(v).toISOString().slice(0,10)}
export function todayStamp(timezone='Asia/Seoul',now=new Date()){
 let parts;try{parts=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now)}catch{parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now)}
 const get=t=>parts.find(p=>p.type===t).value;return Date.parse(`${get('year')}-${get('month')}-${get('day')}T00:00:00Z`);
}
export function sanitizeSettings(s={}){return {price:s.price===true,multiplier:s.multiplier===true,fill:s.fill==='full'?'full':'half',density:s.density==='comfortable'?'comfortable':'compact',colors:Object.fromEntries(Object.keys(defaults.colors).map(k=>[k,/^#[a-f0-9]{6}$/i.test(s.colors?.[k]||'')?s.colors[k]:defaults.colors[k]]))}}
export function sampleBookings(today){const names=['Alex Morgan','김서연','Yuki Tanaka','Daniel Kim','Emma Wilson','박지우','Lin Wei','Sofia Martin','Noah Lee','이하준','Mia Chen','James Park','Hana Sato','Lucas Brown','최윤서','Olivia Han','Leo Wang','김도현','Amelia Clark','Ryan Choi'];const channels=['booking','airbnb','booking','direct','agoda'];let n=0;const list=[];
 rooms.forEach((room,ri)=>{let date=today-35*DAY+(ri%3)*DAY;while(date<today+370*DAY){const nights=1+(n*7+ri)%5;list.push({id:`demo-${n}`,room,name:names[(n+ri*3)%names.length],channel:channels[(n+ri)%5],in:date,out:date+nights*DAY,nights,price:nights*(68000+(ri%4)*9000),statuses:n%11===0?['VIP']:date<today&&date+nights*DAY>today?['Checkin','Pinsent']:[]});date+=(nights+((n+ri)%4===0?2:0))*DAY;n++}});return list;
}
export const maxStack=3;
// Assign the first free lane, reusing it at checkout. The lane count is peak occupancy.
export function stackRoom(rows){
 const ends=[],lanes=new Map();
 for(const b of [...rows].sort((a,b)=>a.in-b.in||a.out-b.out)){
  let lane=ends.findIndex(end=>end<=b.in);
  if(lane<0)lane=ends.length;
  ends[lane]=b.out;
  lanes.set(b.id,lane);
 }
 return {lanes,count:ends.length};
}
export function canMove(bookings,id,room){
 const b=bookings.find(b=>b.id===id);
 if(!b||!rooms.includes(room)||room===b.room)return false;
 const overlapping=bookings.filter(x=>x.room===room&&x.in<b.out&&x.out>b.in);
 return stackRoom([...overlapping,b]).count<=maxStack;
}
export function moveBooking(bookings,id,room){if(!canMove(bookings,id,room))return false;bookings.find(b=>b.id===id).room=room;return true}
export function toggleStatus(b,status){if(!statusNames.includes(status))return;b.statuses=b.statuses||[];if(b.statuses.includes(status)){b.statuses=b.statuses.filter(x=>x!==status);return}if(status==='Checkin')b.statuses=b.statuses.filter(x=>x!=='Checkout');if(status==='Checkout')b.statuses=b.statuses.filter(x=>x!=='Checkin');b.statuses.push(status)}
export function barBounds(b,start,days,fill){const offset=fill==='full'?0:.5;const a=(b.in-start)/DAY+offset,z=(b.out-start)/DAY+offset;return {left:Math.max(0,a),right:Math.min(days,z),arrival:a>=0,departure:z<=days}}
