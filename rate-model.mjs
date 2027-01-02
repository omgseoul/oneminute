// Percentages are absolute multipliers of the unmodified Beds24 daily base rate.
export const dayMs=86400000;
export const iso=d=>new Date(d).toISOString().slice(0,10);
export const today=(tz='Asia/Seoul')=>new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export function dates(from,to){if(!/^\d{4}-\d{2}-\d{2}$/.test(from||'')||!/^\d{4}-\d{2}-\d{2}$/.test(to||'')||!Number.isFinite(Date.parse(from))||iso(from)!==from||iso(to)!==to||to<from||(Date.parse(to)-Date.parse(from))/dayMs>365)throw Error('기간은 올바른 날짜로 최대 366일까지 선택해주세요.');return Array.from({length:(Date.parse(to)-Date.parse(from))/dayMs+1},(_,i)=>iso(Date.parse(from)+i*dayMs));}
export const defaultConfig=()=>({mode:'recommend',scope:'property',horizon:90,min:50,max:300,threshold:5,roomIds:[],rules:[],seasons:[]});
export function validateConfig(input){const c={...defaultConfig(),...input};if(!['off','recommend','auto'].includes(c.mode)||!['property','room'].includes(c.scope))throw Error('운영 방식을 확인해주세요.');for(const [k,min,max] of [['horizon',1,366],['min',10,1000],['max',10,1000],['threshold',1,100]])if(!Number.isInteger(c[k])||c[k]<min||c[k]>max)throw Error('배율 범위와 적용 기간을 확인해주세요.');if(c.min>100||c.max<100||c.min>c.max)throw Error('최저 배율은 100% 이하, 최고 배율은 100% 이상이어야 합니다.');if(!Array.isArray(c.roomIds)||c.roomIds.some(x=>!Number.isSafeInteger(x)||x<=0))throw Error('객실을 선택해주세요.');if(!Array.isArray(c.rules)||c.rules.length>50||!Array.isArray(c.seasons)||c.seasons.length>100)throw Error('규칙이 너무 많습니다.');
 c.rules=c.rules.map(r=>{if(![r.daysFrom,r.daysTo,r.occFrom,r.occTo,r.adjust].every(Number.isFinite)||r.daysFrom<0||r.daysTo>365||r.daysFrom>r.daysTo||r.occFrom<0||r.occTo>100||r.occFrom>=r.occTo||r.adjust< -90||r.adjust>900)throw Error('자동 규칙의 기간·예약률·조정률을 확인해주세요.');if(r.from||r.to)dates(r.from,r.to);return {...r,name:String(r.name||'예약률 규칙').slice(0,60)};});
 for(let i=0;i<c.rules.length;i++)for(let j=0;j<i;j++){const a=c.rules[i],b=c.rules[j];if(Math.max(a.daysFrom,b.daysFrom)<=Math.min(a.daysTo,b.daysTo)&&Math.max(a.occFrom,b.occFrom)<Math.min(a.occTo,b.occTo)&&(!a.from||!b.from||a.from<=b.to&&b.from<=a.to))throw Error('자동 규칙의 기간과 예약률 구간이 겹칩니다. 구간을 나눠주세요.');}
 // Special periods are locks. Older floor/flex/fixed entries protect the actual selling price too.
 c.seasons=c.seasons.map(s=>{dates(s.from,s.to);return {name:String(s.name||'자동조정 제외 기간').slice(0,60),from:s.from,to:s.to};});
 for(let i=0;i<c.seasons.length;i++)for(let j=0;j<i;j++)if(c.seasons[i].from<=c.seasons[j].to&&c.seasons[j].from<=c.seasons[i].to)throw Error('자동조정 제외 기간이 겹칩니다. 날짜를 나눠주세요.');return c;
}
export const isSpecialDate=(config,date)=>(config.seasons||[]).some(s=>s.from<=date&&date<=s.to);
export function recommend(c,date,occupancy,asOf=today()) {
 if(isSpecialDate(c,date))return {multiplier:null,reason:'자동조정 제외 기간 · 현재 요금 보호',protected:true};
 if(occupancy==null)return {multiplier:null,reason:'예약률 미확인 · 변경 보류'};
 const lead=Math.round((Date.parse(date)-Date.parse(asOf))/dayMs);
 const rule=c.rules.find(r=>lead>=r.daysFrom&&lead<=r.daysTo&&occupancy>=r.occFrom&&(occupancy<r.occTo||r.occTo===100&&occupancy<=100)&&(!r.from||date>=r.from&&date<=r.to));
 const target=Math.max(c.min,Math.min(c.max,Math.round(100+(rule?.adjust??0))));
 return {multiplier:target,protected:false,reason:rule?rule.name+' · '+(rule.adjust>0?'+':'')+rule.adjust+'%':'기본 배율'};
}
export function occupancy(rows){if(!rows.length||rows.some(r=>r.available==null||r.booked==null))return null;const booked=rows.reduce((s,r)=>s+r.booked,0),total=rows.reduce((s,r)=>s+r.booked+Math.max(0,r.available),0);return total?Math.min(100,booked/total*100):null;}
export function flattenCalendar(items,from,to){const allowed=new Set(dates(from,to)),out=[];for(const room of items)for(const c of room.calendar||[])for(const date of dates(c.from,c.to||c.from))if(allowed.has(date)){const prices={};for(let i=1;i<=16;i++)prices['price'+i]=typeof c['price'+i]==='number'?c['price'+i]:null;out.push({room_id:Number(room.roomId),date,available:typeof c.numAvail==='number'?c.numAvail:null,multiplier:typeof c.multiplier==='number'?c.multiplier*100:null,prices,closed:c.override==='blackout'});}return out;}
