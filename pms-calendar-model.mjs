export const DAY=86400000;
export const groups=[['Mini single',[101,102,103,104]],['Single',[201,202,203,204]],['Double',[301,302,303,304]],['Family',[401,402,403,404]]];
export const rooms=groups.flatMap(g=>g[1]);
export const statusNames=['Checkin','Checkout','Cleaning','Pinsent','VIP'];
export const channelNames={booking:'Booking.com',airbnb:'Airbnb',agoda:'Agoda',direct:'직접 예약'};
export const defaults={viewSize:'small',price:false,multiplier:false,fill:'half',density:'compact',colors:{booking:'#327fc1',airbnb:'#d57978',agoda:'#9280bb',direct:'#479880'}};
export function iso(v){return new Date(v).toISOString().slice(0,10)}
export function todayStamp(timezone='Asia/Seoul',now=new Date()){
 let parts;try{parts=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now)}catch{parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now)}
 const get=t=>parts.find(p=>p.type===t).value;return Date.parse(`${get('year')}-${get('month')}-${get('day')}T00:00:00Z`);
}
export function sanitizeSettings(s={}){return {viewSize:['small','medium','large'].includes(s.viewSize)?s.viewSize:defaults.viewSize,price:s.price===true,multiplier:s.multiplier===true,fill:s.fill==='full'?'full':'half',density:s.density==='comfortable'?'comfortable':'compact',colors:Object.fromEntries(Object.keys(defaults.colors).map(k=>[k,/^#[a-f0-9]{6}$/i.test(s.colors?.[k]||'')?s.colors[k]:defaults.colors[k]]))}}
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
export function canMove(bookings,id,room,allowed=rooms){
 const b=bookings.find(b=>b.id===id);
 if(!b||!allowed.includes(room)||room===b.room)return false;
 const overlapping=bookings.filter(x=>x.room===room&&x.in<b.out&&x.out>b.in);
 return stackRoom([...overlapping,b]).count<=maxStack;
}
export function moveBooking(bookings,id,room,allowed=rooms){if(!canMove(bookings,id,room,allowed))return false;bookings.find(b=>b.id===id).room=room;return true}
export function toggleStatus(b,status){if(!statusNames.includes(status))return;b.statuses=b.statuses||[];if(b.statuses.includes(status)){b.statuses=b.statuses.filter(x=>x!==status);return}if(status==='Checkin')b.statuses=b.statuses.filter(x=>x!=='Checkout');if(status==='Checkout')b.statuses=b.statuses.filter(x=>x!=='Checkin');b.statuses.push(status)}
export function barBounds(b,start,days,fill){const offset=fill==='full'?0:.5;const a=(b.in-start)/DAY+offset,z=(b.out-start)/DAY+offset;return {left:Math.max(0,a),right:Math.min(days,z),arrival:a>=0,departure:z<=days}}

// Interpolate between the seven-day layout and the original calendar.
export function calendarSize({viewSize,density},mobile,week,viewport,days){
 const mix=viewSize==='large'?1:viewSize==='medium'?0.5:0;
 const between=(a,b)=>a+(b-a)*mix;
 const compactWidth=mobile?52:62,originalWidth=mobile?76:96;
 const compactDay=Math.max(1,viewport-compactWidth)/(mobile||week?7:days);
 const originalDay=Math.max(mobile?86:week?96:48,(viewport-originalWidth)/days);
 const row=density==='comfortable'?48:mobile?40:36;
 const rowHeight=between(row*.81,row);
 return {
  roomWidth:between(compactWidth,originalWidth),
  dayWidth:between(mobile||week?compactDay:Math.max(28.8,compactDay),originalDay),
  rowHeight,
  barHeight:mobile?between(25.11,31):rowHeight-between(8.1,10),
  nameFont:between(mobile?9.9275:10.83,mobile?11:12),
  roomFont:between(mobile?11.4:12.35,mobile?12:13),
  dateFont:between(mobile?13.3:15.2,mobile?14:16)
 };
}

export function dayPolicy(type,date){
 const key=iso(date);
 const rule=type.rules?.findLast(r=>r.from<=key&&key<=r.to);
 const percent=rule?.percent??100;
 return {price:Math.round(type.price*percent/100),percent,min:rule?.min??1,max:rule?.max??365,sale:rule?.sale??'open'};
}
export function quote(type,arrival,departure){
 const nights=(departure-arrival)/DAY;
 if(!Number.isInteger(nights)||nights<1||nights>365)return {error:'숙박 기간은 1~365박으로 선택해 주세요.'};
 const first=dayPolicy(type,arrival);
 if(nights<first.min||nights>first.max)return {error:'이 날짜는 '+first.min+'~'+first.max+'박만 예약할 수 있습니다.'};
 if(first.sale==='noin'||dayPolicy(type,departure).sale==='noout')return {error:'체크인 또는 체크아웃이 제한된 날짜입니다.'};
 let total=0;
 for(let d=arrival;d<departure;d+=DAY){
  const policy=dayPolicy(type,d);
  if(policy.sale==='closed')return {error:'판매 중지 날짜가 포함되어 있습니다.'};
  total+=policy.price;
 }
 return {total};
}

// Checkout is exclusive. Compare demand by type independently of room collisions.
export function assignmentReport(catalog,stays,from,until){
 const byRoom=new Map(),types=new Map(),clashes=new Set(),shortages=[],excess=new Set();
 for(const t of catalog){
  types.set(t.id,{t,rows:[]});
  for(const r of t.rooms)byRoom.set(r.label,{id:t.id,rows:[]});
 }
 const waiting=[];
 for(const b of stays){
  if(b.out<=from||b.in>=until)continue;
  const room=byRoom.get(b.room);
  if(!room)waiting.push(b);
  else room.rows.push(b);
  types.get(room?.id??b.typeId)?.rows.push(b);
 }
 for(const {rows} of byRoom.values()){
  rows.sort((a,b)=>a.in-b.in);
  for(let i=1,end=rows[0];i<rows.length;i++){
   if(rows[i].in<end.out){clashes.add(end.id);clashes.add(rows[i].id)}
   if(rows[i].out>end.out)end=rows[i];
  }
 }
 for(const {t,rows} of types.values()){
  for(let d=from;d<until;d+=DAY){
   const active=rows.filter(b=>b.in<=d&&b.out>d);
   const missing=active.length-t.rooms.length;
   if(missing<=0)continue;
   active.forEach(b=>excess.add(b.id));
   const last=shortages.at(-1);
   if(last?.type===t&&last.end===d&&last.missing===missing)last.end+=DAY;
   else shortages.push({type:t,start:d,end:d+DAY,missing});
  }
 }
 return {waiting,clashes,shortages,excess};
}
export function splitStay(b,cut,newId){
 if(!Number.isInteger((cut-b.in)/DAY)||cut<=b.in||cut>=b.out)throw RangeError('숙박 중간 날짜를 선택해 주세요.');
 const price=Math.round(b.price*(cut-b.in)/(b.out-b.in));
 const group=b.group||b.id;
 return [{...b,group,out:cut,nights:(cut-b.in)/DAY,price,statuses:b.statuses.filter(x=>x!=='Checkout')},
  {...b,group,id:newId,in:cut,nights:(b.out-cut)/DAY,price:b.price-price,statuses:b.statuses.filter(x=>x==='VIP'||x==='Checkout')}];
}
