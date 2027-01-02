import {dayMs,dates,iso,occupancy,isSpecialDate} from './rate-model.mjs';
import {advisorBands,advisorSettings,validateStrategy} from './rate-advisor.mjs';
import {offset} from './rate-watch.mjs';

// Calendar offsets are relative to the property clock. Never roll 31 Jan into March.
export const monthEnd=(d,n=0)=>iso(Date.UTC(+d.slice(0,4),+d.slice(5,7)+n,0));
const index=d=>Number(d.slice(0,4))*12+Number(d.slice(5,7));
const leadDays=(d,t)=>Math.round((Date.parse(d)-Date.parse(t))/dayMs);
const limits={aggressive:[25,20,15,10,30],normal:[18,15,10,7,20],minimal:[9,7,5,3,10],none:[0,0,0,0,0]};
const stages=['할인 없음','최소','일반','적극'];
const round=n=>Math.round(n*100)/100;
const key=r=>r.room_id+':'+r.date;
export function discountCap(date,asOf,profile){
 const n=index(date)-index(asOf),lead=leadDays(date,asOf);
 return lead<0||n>3?0:limits[profile][lead<=7?4:n];
}
export function pilotSettings(input,rooms,asOf){
 const {policy,profile,targets,roomIds,floors={},min=70,max=250}=input||{};
 if(!['auto','target'].includes(policy)||typeof profile!=='string'||!Object.hasOwn(limits,profile))throw Error('조정 방식과 할인 강도를 확인해주세요.');
 if(!Array.isArray(targets)||targets.length!==4||targets.some(v=>!Number.isInteger(v)||v<0||v>100))
  throw Error('월별 목표 예약률을 0~100%로 입력해주세요.');
 const s=advisorSettings({roomIds,floors,min,max,from:asOf,to:monthEnd(asOf,3)},rooms);
 return {policy,profile,targets,roomIds:s.roomIds,floors:s.floors,min,max};
}

// The deadline for ALL four stay months is the end of the current month.
// Only accelerate when recent net pickup falls short. Step back on recovery.
export function paceStage(remaining,pace,daysLeft,dayOfMonth,previous=0){
 if(remaining<=0)return 0;
 const ratio=pace*daysLeft/remaining;
 const desired=ratio>=1.05?0:ratio>=.8?1:ratio>=.5?2:3;
 const ramp=dayOfMonth<=7?1:dayOfMonth<=15?2:3;
 return Math.max(0,Math.min(previous+1,ramp,Math.max(previous-1,desired)));
}
export function monthPlans({rows,rooms,bookings,losses=[],settings:s,asOf,now=Date.now(),last={}}){
 const ids=new Set(s.roomIds),inventory=rooms.filter(r=>ids.has(r.id));
 const byKey=new Map(rows.map(r=>[key(r),r]));
 const inventoryKey=inventory.map(r=>r.id+':'+r.qty).sort().join(',');
 const daysLeft=Math.max(1,leadDays(monthEnd(asOf),asOf));
 const active=bookings.filter(b=>ids.has(+b.roomId)&&['confirmed','new'].includes(b.status));
 const after=now-7*dayMs;
 return Array.from({length:4},(_,i)=>{
  const to=monthEnd(asOf,i),month=to.slice(0,7),from=month+'-01';
  const nights=dates(from,to);
  let total=0,booked=0,recent=0,complete=true,discounted=false,revenue=0,reliable=true;
  const old=last.months?.find(m=>m.month===month&&m.inventoryKey===inventoryKey);
  for(const room of inventory){
   const qty=Number(room.qty),own=active.filter(b=>Number(b.roomId)===room.id);
   if(!Number.isInteger(qty)||qty<=0)complete=false;
   for(const date of nights){
    const row=byKey.get(room.id+':'+date);
    const stays=own.filter(b=>b.arrival<=date&&date<b.departure);
    if(date>=asOf&&(!row||row.available==null||row.booked!==stays.length))complete=false;
    // Past nights use physical capacity. Only open inventory and sold nights count going forward.
    const cap=date<asOf?qty:stays.length+Math.max(0,row?.closed?0:row?.available||0);
    if(stays.length>qty||cap>qty)complete=false;
    total+=cap;booked+=stays.length;
    if(date>=asOf&&row?.managed_multiplier<100&&row?.managed_multiplier!=null&&Math.abs(row.managed_multiplier-row.multiplier)<.01)discounted=true;
    for(const b of stays){
     const at=Date.parse(b.bookingTime);
     if(!Number.isFinite(at)||at>now)complete=false;
     if(at>=after&&at<=now)recent++;
     if(b.price==null||!Number.isFinite(+b.price)||+b.price<0)reliable=false;
     else revenue+=Number(b.price)/leadDays(b.departure,b.arrival);
    }
   }
  }
  // The cancellation feed is property-wide. With a subset, prefer its own daily snapshots.
  if(inventory.length===rooms.length)for(const loss of losses){
   if(Date.parse(loss.t)>=after&&Date.parse(loss.booked)<after)
    recent-=nights.filter(d=>d>=loss.a&&d<loss.d).length;
  }
  const trail=(old?.trail||[]).filter(x=>x.day>=offset(asOf,-14)&&x.day<asOf);
  const week=trail.find(x=>x.day===offset(asOf,-7));
  if(week)recent=booked-week.booked;
  const pace=recent/7,target=s.targets[i],remaining=Math.max(0,Math.ceil(total*target/100)-booked);
  const valid=complete&&total>0&&Number.isFinite(total);
  const start=discounted?(old?.since||asOf):null;
  const stalled=!!start&&start<=offset(asOf,-14)&&recent<=0&&!trail.some(x=>x.booked<booked);
  let stage=valid?paceStage(remaining,pace,daysLeft,+asOf.slice(8),old?.stage||0):0;
  if(stalled)stage=Math.min(stage,old?.stage||0);
  if(valid)trail.push({day:asOf,booked});
  return {month,inventoryKey,valid,booked,total,occ:valid?round(100*booked/total):null,
   target:s.policy==='target'?target:null,required:valid?round(remaining/daysLeft):null,pace:round(pace),
   stage,stalled,since:start,trail,revpar:valid&&reliable?round(revenue/total):null};
 });
}
export function pilotPlan({state,settings:s,strategy,months,asOf,protectedDates=new Set(),from=asOf,to=monthEnd(asOf,3)}){
 if(s.policy==='auto')validateStrategy(strategy);
 const rows=new Map(state.days.map(r=>[key(r),r])),recent=new Set(state.recentChangeKeys||[]);
 const plans=new Map(months.map(m=>[m.month,m])),config=state.config||{};
 const ids=s.roomIds,all=state.rooms.map(r=>r.id);
 return dates(from,to).flatMap(date=>{
  const lead=leadDays(date,asOf),month=plans.get(date.slice(0,7));
  const group=all.map(id=>rows.get(id+':'+date)),propertyOcc=group.every(Boolean)?occupancy(group):null;
  return ids.map(room_id=>{
   const k=room_id+':'+date,r=rows.get(k),current=round(r?.multiplier??100),base=r?.prices?.price1;
   const occ=r?occupancy([r]):null,price=base>0?round(base*current/100):null;
   const item={room_id,date,key:k,field:'multiplier',lead,current,target:current,occupancy:occ,
    base_price:base??null,before_price:price,after_price:price,before:r?.multiplier==null?null:r.multiplier/100,after:current/100};
   const hold=(reason,status='protected')=>({...item,reason,status});
   if(isSpecialDate(config,date))return hold('자동조정 제외 기간 · 현재 요금 보호');
   if(protectedDates.has(date))return hold('예약률 급증 감시 중 · 일반 조정 제외');
   if(!r||occ==null||!(base>0)||propertyOcc==null)return hold('예약률 또는 기본 요금 자료 부족');
   if(r.closed||!(r.available>0))return hold('판매 중단 또는 잔여 객실 없음');
   if(current!==100&&(r.managed_multiplier==null||Math.abs(current-r.managed_multiplier)>.01))return hold('수동 배율 보호');
   if(recent.has(k))return hold('최근 요금 변경 · 다음 점검까지 대기');
   if(!month)return hold('4개월 이후 · 급증 감시만 적용','hold');
   if(!month.valid)return hold('월간 예약·객실 자료 확인 필요');
   const cap=discountCap(date,asOf,s.profile);
   const lower=Math.max(s.min,config.min||10,Math.ceil((s.floors[room_id]||0)*100/base));
   const upper=Math.min(s.max,config.max||1000);
   if(current<lower||current>upper||lower>upper)return hold('현재 요금과 배율 한도 확인');
   // Blend sparse room types with the property signal. Never discount a busy date.
   const demand=Math.max(occ,propertyOcc),weight=Math.min(1,(r.booked+r.available)/5);
   const blended=occ*weight+propertyOcc*(1-weight);
   let discount=0,premium=0,why='';
   if(s.policy==='target'){
    discount=Math.round(cap*[0,.35,.7,1][month.stage]);
    why=month.month+' 예약률 '+month.occ+'% / 목표 '+month.target+'% · 하루 '+month.pace+'실박 / 필요 '+month.required+'실박 · '+stages[month.stage];
   }else{
    const band=strategy.bands.find(x=>lead>=advisorBands[x.band][0]&&lead<=advisorBands[x.band][1]);
    if(!band)return hold('조정 기간 밖');
    const gap=Math.max(0,(band.target-blended)/band.target);
    discount=Math.round(cap*gap*Math.min(1,band.discount/Math.max(1,limits.normal[lead<=7?4:index(date)-index(asOf)])));
    if(blended>band.target)premium=Math.round((blended-band.target)/(100-band.target)*band.premium);
    // Do not chase empty inventory when incoming reservations are already on pace.
    if(month.pace>0&&month.occ+100*month.pace*Math.max(1,leadDays(monthEnd(asOf),asOf))/month.total>=band.target)discount=0;
    if([5,6].includes(new Date(date).getUTCDay()))discount=Math.max(0,discount-Math.round(band.weekend));
    why=lead+'일 전 · 객실 예약률 '+round(occ)+'% · 지점 '+round(propertyOcc)+'%';
   }
   if(demand>=80||demand>=month.occ+20)discount=0;
   if(month.stalled&&discount>Math.max(0,100-current))return hold('14일간 할인 효과 부족 · 판매 조건 확인');
   const raw=Math.max(lower,100-cap,Math.min(upper,100+premium-discount));
   // Smooth changes across midnight and month boundaries, including returns from a previous profile.
   const step=Math.min(5,Math.floor(current*.15));
   const target=Math.max(current-step,Math.min(current+step,raw));
   if(Math.abs(target-current)<.01)return hold(why+' · 유지','hold');
   return {...item,target,after:target/100,after_price:round(base*target/100),status:'change',reason:why+' · 기본가의 '+target+'%'};
  });
 });
}

export function daySummary(proposals){
 const byDate=new Map();
 for(const r of proposals){
  const prior=byDate.get(r.date);
  const type=r.status==='change'?(r.target>r.current?'up':'down'):r.status;
  if(!prior||prior==='hold'||type==='up'||type==='down')
   byDate.set(r.date,prior==='both'||prior==='up'&&type==='down'||prior==='down'&&type==='up'?'both':type);
 }
 return Object.fromEntries(['up','down','both','protected','hold'].map(k=>[k,[...byDate.values()].filter(x=>x===k).length]));
}
