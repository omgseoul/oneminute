import {isSpecialDate,dayMs,iso} from './rate-model.mjs';
const hour=3600000, spans=[1/6,1,6,24,168];
export const offset=(date,n)=>iso(Date.parse(date)+n*dayMs);
const median=xs=>{
 if(!xs.length)return null;
 const a=xs.slice().sort((a,b)=>a-b),m=a.length>>1;
 return a.length%2?a[m]:(a[m-1]+a[m])/2;
};
const unique=xs=>new Set(xs.map(b=>b.g)).size;
const sig=(b,now,h)=>b.ts<=now&&now-b.ts<=h*hour;
export function scanDemand({sales=[],losses=[],peers=[],through},rooms,today,now=Date.now()){
 const capacity=rooms.reduce((s,r)=>s+Number(r.qty),0);
 const ids=new Set(rooms.map(r=>String(r.id)));
 const nights=new Map(),departures=new Map(),peer=new Set(peers);
 let end=through&&through>offset(today,539)?through:offset(today,539);
 const start=offset(today,-63);
 function index(rows,map){
  for(const row of rows){
   if(!row.a||!row.d||row.a>=row.d||row.d<=start)continue;
   const b={...row,ts:Date.parse(row.t)};
   if(!Number.isFinite(b.ts))continue;
   // Stay nights are [arrival, departure). Never count a checkout as another sale.
   if(row.d>end)end=offset(row.d,-1);
   for(let d=row.a<start?start:row.a;d<row.d;d=offset(d,1)){
    if(!map.has(d))map.set(d,[]);
    map.get(d).push(b);
   }
  }
 }
 if(!rooms.length||rooms.some(r=>!Number.isInteger(Number(r.qty))||Number(r.qty)<1))throw Error('객실 수를 새로고침해주세요.');
 index(sales,nights);index(losses,departures);
 const daily=new Map();
 // Compare the same weekday at equal lead time, not with the previous night of the concert.
 for(let date=offset(today,-7);date<=offset(end,7);date=offset(date,1)){
  const bs=nights.get(date)||[],lost=departures.get(date)||[],history=[],pace=[];
  for(let i=1;i<=8;i++){
   const asOf=now-i*7*dayMs,prior=(nights.get(offset(date,-7*i))||[]).filter(b=>b.ts<=asOf);
   history.push(prior.length*100/capacity);
   pace.push(spans.map(h=>unique(prior.filter(b=>sig(b,asOf,h)))));
  }
  const typical=median(history),occ=Math.min(100,bs.length*100/capacity);
  const net=spans.map(h=>unique(bs.filter(b=>sig(b,now,h)))-lost.filter(b=>sig(b,now,h)&&!(Date.parse(b.booked)>=now-h*hour)).length);
  const usual=spans.map((_,j)=>median(pace.map(x=>x[j])));
  const lead=Math.round((Date.parse(date)-Date.parse(today))/dayMs);
  const fast=net[0]>=2+usual[0]||net[1]>=2+usual[1]||net[2]>=3+usual[2]||net[3]>=4+usual[3]||net[4]>=6+usual[4];
  const candidate=occ-typical>=20||fast||(lead>=180&&net[2]>=2+usual[2]);
  const valid=bs.length<=capacity&&bs.every(b=>ids.has(String(b.r)));
  daily.set(date,{date,lead,occ,typical,net,usual,fast,candidate,valid,groups:unique(bs),booked:bs.length,peer:peer.has(date)});
 }
 const signals=[],groups=[];
 for(const x of daily.values()){
  if(x.date<today||x.date>end)continue;
  if(!x.candidate){
   if(x.peer&&x.net[3]>0)signals.push({...x,observe:true,strong:false,reason:'타 지점 동시 쏠림 · 관찰'});
   continue;
  }
  let last=groups.at(-1);
  if(!last||offset(last.to,1)!==x.date){
   last={from:x.date,to:x.date,items:[]};groups.push(last);
  }
  last.to=x.date;last.items.push(x);
 }
 for(const span of groups){
  const side=(base,dir)=>Array.from({length:7},(_,i)=>daily.get(offset(base,(i+1)*dir)))
    .filter(x=>x?.valid&&!x.candidate&&x.date>=today&&x.date<=end).map(x=>x.occ);
  const l=side(span.from,-1),r=side(span.to,1);
  const outer=l.length>=3&&r.length>=3?median([...l,...r]):null;
  for(const x of span.items){
   const delta=outer==null?null:x.occ-outer;
   const strong=delta!==null&&delta>=40&&x.occ-x.typical>=20&&x.net[1]>=3+x.usual[1];
   const observe=!x.valid||capacity<5||x.groups<2||x.occ>=100||delta===null||delta<10;
   const reason=!x.valid?'객실 자료 확인':x.occ>=100?'매진':x.groups<2?'단일 예약·단체 확인':
    capacity<5?'소규모 지점 검토':delta===null?'비교 자료 부족':delta<10?'주변과 유사':strong?'급등':'예약 집중';
   signals.push({...x,outer,from:span.from,to:span.to,strong:strong&&!observe,observe,reason});
  }
 }
 signals.sort((a,b)=>a.date.localeCompare(b.date));
 return {end,signals,groups:groups.map(g=>({from:g.from,to:g.to})),nights,daily};
}
export function lastSteps(previous=[]){
 const map=new Map();
 for(const record of previous)for(const step of record.items||[]){
  const key=step.room_id+':'+step.date;
  if(!map.has(key))map.set(key,{...step,at:Date.parse(record.at)});
 }
 return map;
}
// Validate the actual unsold inventory and qualifying sales against the PMS before changing a multiplier.
export function watchPlan({scan,prior,rows,bookings,rooms,options,config,now=Date.now()}){
 const changes=[],results=[],active=bookings.filter(b=>['confirmed','new'].includes(b.status));
 const ids=new Set(options.roomIds);
 const group=b=>String(b.masterId>0?b.masterId:b.apiReference||b.bookingTime||'unknown');
 for(const row of rows){
  const date=row.date,id=row.room_id,key=id+':'+date,old=prior.get(key),day=scan.daily.get(date);
  const signal=scan.signals.find(x=>x.date===date);
  if(!ids.has(id)||!day||(!signal&&!old))continue;
  const current=Math.round((row.multiplier??100)*10000)/10000,base=row.prices?.price1;
  const out={room_id:id,date,current,base,target:current,reason:'유지'};
  results.push(out);
  if(isSpecialDate(config,date)){out.reason='자동조정 제외 기간 · 현재 요금 보호';continue;}
  if(!base||row.closed||!(row.available>0)){
   out.reason='판매 불가';continue;
  }
  if((current!==100&&(row.managed_multiplier==null||Math.abs(row.managed_multiplier-current)>.01))||(old&&Math.abs(current-old.target)>.01)){
   out.reason='수동 요금 보호';continue;
  }
  const same=active.filter(b=>b.arrival<=date&&date<b.departure);
  const own=same.filter(b=>Number(b.roomId)===id);
  const online=scan.nights.get(date)||[];
  if(!day.valid||same.length!==day.booked||rooms.some(r=>{
   const fresh=same.filter(b=>Number(b.roomId)===r.id).length;
   return fresh!==online.filter(b=>Number(b.r)===r.id).length||fresh>Number(r.qty);
  })){out.reason='예약 자료 불일치';continue;}
  const lower=Math.max(config.min||10,options.pilot?.min||10,Math.ceil((options.floors[id]||0)/base*100));
  const cap=Math.min(options.cap,config.max||1000);
  const anchor=old?.anchor??current;
  const latest=Math.max(0,...own.map(b=>Date.parse(b.bookingTime)||0));
  let target=current,reason='';
  const quietHours=day.lead>=180?336:day.lead>=91?168:day.lead>=31?72:day.lead>=8?48:24;
  const tight=day.lead>=91&&day.occ>=80;
  if(old&&current>anchor&&!tight&&now-old.at>=24*hour&&now-Math.max(old.raisedAt||old.at,latest)>=quietHours*hour&&day.net[3]<=0){
   // A new sale restarts the quiet period. Subsequent returns are at most daily.
   target=Math.max(anchor,current-10);reason='수요 둔화 · 단계 복귀';
  }else if(signal&&!signal.observe&&own.length&&new Set(same.map(group)).size>=2){
   // If the neighbouring stock seen by the PMS disagrees with our local comparison, wait.
   const edges=[signal.from,signal.to].flatMap((edge,i)=>Array.from({length:7},(_,n)=>offset(edge,(n+1)*(i?1:-1))));
   if(edges.some(d=>{
    const ref=scan.daily.get(d);
    return ref&&ref.lead>=0&&d<=scan.end&&!ref.candidate&&active.filter(b=>b.arrival<=d&&d<b.departure).length!==ref.booked;
   })){out.reason='주변 예약 자료 불일치';continue;}
   const recent=same.filter(b=>sig({ts:Date.parse(b.bookingTime)},now,1));
   const burst=signal.strong&&new Set(recent.map(group)).size>=3;
   if(old&&current>anchor){
    // A booking received late at an older rate must not advance the ladder.
    // Without a comparable one-night rate we hold rather than infer a paid rate from stay totals.
    const sold=own.some(b=>Date.parse(b.bookingTime)>old.at&&Date.parse(b.bookingTime)<=now&&b.departure===offset(date,1)&&b.arrival===date&&
     Number(b.price)>=base*current/100-0.01);
    if(!sold||day.net[1]<=0){out.reason=tight?'장기 고예약률 유지':'인상가 추가 판매 대기';continue;}
    const bump=current-anchor;
    target=anchor+(bump<50&&day.occ>=50?50:bump>=50&&bump<80&&day.occ>=60?80:bump>=80&&bump<110&&day.occ>=70?110:bump>=110&&day.occ>=80?150:bump);
    reason='인상가 추가 예약';
   }else if(latest>Math.max(old?.at||0,now-24*hour)&&day.net[3]>0){
    target=anchor+(burst&&day.occ>=50?50:day.fast||day.lead>=180?20:10);
    reason=burst?'예약 급등':'예약 쏠림';
   }
  }
  if(current>cap||lower>cap||current<lower){out.reason='요금 한도 확인';continue;}
  target=Math.max(lower,Math.min(cap,target));
  if(target===current)continue;
  Object.assign(out,{target,reason});
  changes.push({...out,field:'multiplier',anchor,raisedAt:target>current?now:old?.raisedAt||old?.at,before:row.multiplier==null?null:current/100,after:target/100});
 }
 return {changes,results};
}
