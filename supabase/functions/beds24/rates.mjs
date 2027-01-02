import {createWatch} from './rate-watch-worker.mjs';
import {advisorSettings,buildAdvisorProposal} from './rate-advisor.mjs';
import {dates,iso,today,dayMs,defaultConfig,validateConfig,recommend,occupancy,flattenCalendar} from './rate-model.mjs';
export function isRateWrite(path,body,permit){return permit===true&&path==='/inventory/rooms/calendar'&&Array.isArray(body)&&body.length>0&&body.every(r=>Number.isSafeInteger(r.roomId)&&r.roomId>0&&Object.keys(r).every(k=>['roomId','calendar'].includes(k))&&Array.isArray(r.calendar)&&r.calendar.length>0&&r.calendar.every(d=>typeof d.from==='string'&&typeof d.to==='string'&&Object.entries(d).every(([k,v])=>['from','to'].includes(k)||k==='multiplier'&&(v===null||typeof v==='number'&&v>=0.1&&v<=10)||/^price([1-9]|1[0-6])$/.test(k)&&(v===null||typeof v==='number'&&v>0&&v<=100000000))));}
export function createRates({rpc,api,credentials,advisor}){
 const aiCtl=(action,p,data={})=>rpc('rate_ai_control',{p_action:action,p_property:p,p_data:data});
 const ctl=(action,p,data={},token=null)=>rpc('rate_control',{p_action:action,p_property:p,p_data:data,p_token:token});
 async function list(path,c){let rows=[];for(let n=1;n<=100;n++){const v=await api(path+(path.includes('?')?'&':'?')+'page='+n,{token:c.secret.token},undefined,{property:c.omsProperty});if(!Array.isArray(v.data))throw Error('Beds24 자료 형식을 확인해주세요.');rows.push(...v.data);if(v.pages?.nextPageExists!==true)return rows;}throw Error('자료가 많습니다. 기간을 나눠주세요.');}
 async function calendar(p,from,to,c){return flattenCalendar(await list('/inventory/rooms/calendar?propertyId='+c.beds_property_id+'&startDate='+from+'&endDate='+to+'&includeNumAvail=true&includePrices=true&includeMultiplier=true&includeOverride=true',c),from,to);}
 async function refresh(p,from,to,pad=0){dates(from,to);const c=await credentials(p);if(!c.beds_property_id)throw Error('Beds24 숙소 연결이 필요합니다.');const props=await list('/properties?id='+c.beds_property_id+'&includeAllRooms=true',c),prop=props.find(x=>Number(x.id)===Number(c.beds_property_id));if(!prop)throw Error('숙소 정보를 확인할 수 없습니다.');const rooms=(prop.roomTypes||[]).map(r=>({id:Number(r.id),name:String(r.name||r.id),qty:r.qty}));if(!rooms.length)throw Error('연결된 객실이 없습니다.');
 const rows=await calendar(p,from,to,c);if(rows.some(r=>!rooms.some(x=>x.id===r.room_id)))throw Error('객실 연결이 일치하지 않습니다.');const bookings=await list('/bookings?propertyId='+c.beds_property_id+'&arrivalTo='+iso(Date.parse(to)+(1+pad)*dayMs)+'&departureFrom='+iso(Date.parse(from)-(1+pad)*dayMs),c);if(bookings.some(b=>Number(b.propertyId)!==Number(c.beds_property_id)))throw Error('예약 숙소가 일치하지 않습니다.');
 for(const r of rows){r.booked=bookings.filter(b=>['new','confirmed'].includes(b.status)&&Number(b.roomId)===r.room_id&&b.arrival<=r.date&&b.departure>r.date).length;if(r.closed)r.available=0;}
 // Missing calendar entries must remain unknown, never a fabricated 0% occupancy.
 await ctl('cache',p,{rooms,currency:prop.currency||null,days:rows});return {c,rows,rooms,bookings};}
 function selected(state,d){const ids=(d.roomIds?.length?d.roomIds:state.config.roomIds||[]).map(Number);if(!ids.length||ids.some(id=>!state.rooms.some(r=>r.id===id)))throw Error('대상 객실을 선택해주세요.');return [...new Set(ids)];}
 function planned(state,d,asOf){const ids=selected(state,d);if(ids.some(id=>!(state.config.roomIds||[]).includes(id)))throw Error('자동 관리 대상으로 저장한 객실만 적용할 수 있습니다.');const rows=state.days.filter(r=>ids.includes(r.room_id)&&r.date>=asOf),config=validateConfig(state.config),changes=[];
 for(const r of rows){if(r.available==null||r.closed)continue;const group=config.scope==='room'?[r]:rows.filter(x=>x.date===r.date);if(group.length!==(config.scope==='room'?1:ids.length))continue;const rec=recommend(config,r.date,occupancy(group),asOf);if(rec.multiplier==null)continue;
 if(r.multiplier!=null&&r.multiplier!==100&&(r.managed_multiplier==null||Math.abs(r.multiplier-r.managed_multiplier)>0.01))continue;
 const current=r.multiplier??100,mandatory=current<config.min||current>config.max;if(Math.abs(current-rec.multiplier)<0.01||!mandatory&&Math.abs(current-rec.multiplier)<config.threshold)continue;
 changes.push({room_id:r.room_id,date:r.date,field:'multiplier',before:r.multiplier==null?null:r.multiplier/100,after:rec.multiplier/100,reason:rec.reason});}return changes;}
 function payload(changes,key){const map=new Map();for(const x of changes){if(!map.has(x.room_id))map.set(x.room_id,[]);let c=map.get(x.room_id).find(d=>d.from===x.date);if(!c){c={from:x.date,to:x.date};map.get(x.room_id).push(c);}c[x.field]=x[key];}return [...map].map(([roomId,calendar])=>({roomId,calendar}));}
 async function prepare(p,d,actor,kind='rules'){const ds=dates(d.from,d.to);const {c}=await refresh(p,d.from,d.to);const asOf=today(c.timezone||'Asia/Seoul');if(d.from<asOf)throw Error('지난 날짜의 판매 요금은 변경할 수 없습니다.');const state=await ctl('get',p,d);if(actor==='rate:automatic'&&state.config.mode!=='auto')return {ok:true,empty:true};let changes=[];
 if(kind==='base'){const field='price'+Number(d.priceSlot);if(!/^price([1-9]|1[0-6])$/.test(field)||!Array.isArray(d.weekdays)||!d.weekdays.length||d.weekdays.some(n=>!Number.isInteger(n)||n<0||n>6))throw Error('요금 항목과 요일을 선택해주세요.');const ids=selected(state,d);for(const id of ids){const price=Number(d.prices?.[id]);if(!Number.isFinite(price)||price<=0||price>100000000)throw Error('선택한 모든 객실의 기본 요금을 입력해주세요.');for(const date of ds.filter(x=>d.weekdays.includes(new Date(x).getUTCDay()))){const row=state.days.find(x=>x.room_id===id&&x.date===date);if(!row)throw Error('일부 날짜의 기존 요금 자료가 없습니다. 기간을 나누어 다시 읽어주세요.');if(row.prices[field]!==price)changes.push({room_id:id,date,field,before:row.prices[field],after:price,reason:'기본 요금 일괄 입력'});}}}
 else changes=planned(state,d,asOf);
 if(!changes.length)return {ok:true,empty:true,message:'변경할 요금이 없습니다. 기존 수동 배율은 보호됩니다.'};
 const job=await ctl('prepare',p,{actor,kind,payload:payload(changes,'after'),previous:payload(changes,'before'),detail:{count:changes.length,from:d.from,to:d.to,sample:changes.slice(0,12)}});return {ok:true,id:job.id,...job.detail};}
 async function propose(p,d,actor){
  let state=await ctl('get',p,d.settings||{});const settings=advisorSettings(d.settings,state.rooms);
  if(state.config.mode==='auto')throw Error('기존 자동 실행을 일시정지한 뒤 AI 제안을 요청해주세요.');
  const lease=await aiCtl('begin',p);
  try{
   const saved=await ctl('save',p,{config:{...state.config,advisor:settings},revision:d.revision});
   const expected=dates(settings.from,settings.to).length*settings.roomIds.length,rows=state.days.filter(r=>settings.roomIds.includes(r.room_id));
   if(d.refresh===true||rows.length!==expected||rows.some(r=>!r.updated_at||Date.now()-Date.parse(r.updated_at)>6*3600000))await refresh(p,settings.from,settings.to);
   state=await ctl('get',p,settings);
   if(!state.days.some(r=>settings.roomIds.includes(r.room_id)&&occupancy([r])!=null&&r.prices?.price1>0))throw Error('예약률과 기본 요금 자료를 먼저 불러와주세요.');
   if(!advisor)throw Error('AI 제안 연결을 확인해주세요.');
   state.recentChangeKeys=await aiCtl('recent',p,{from:settings.from,to:settings.to,hours:settings.cooldownHours});
   const strategy=await advisor(state,settings),proposals=buildAdvisorProposal(state,settings,strategy),changes=proposals.filter(x=>x.status==='change');
   const detail={from:settings.from,to:settings.to,count:changes.length,proposals,settings,strategy,sample:changes.slice(0,12),generated_at:new Date().toISOString(),expires_at:new Date(Date.now()+10*60000).toISOString(),data_at:state.days.filter(r=>settings.roomIds.includes(r.room_id)).map(r=>r.updated_at).filter(Boolean).sort()[0]||null};
   const job=await aiCtl('prepare',p,{actor,kind:'ai',expected_revision:saved.revision,payload:payload(changes,'after'),previous:payload(changes,'before'),detail});
   return {ok:true,id:job.id,...detail};
  }finally{await aiCtl('end',p,lease);}
 }
 const matches=(rows,patch)=>patch.every(r=>r.calendar.every(c=>{const row=rows.find(x=>x.room_id===r.roomId&&x.date===c.from);return row&&Object.keys(c).filter(k=>!['from','to'].includes(k)).every(k=>{const v=k==='multiplier'?(row.multiplier==null?null:row.multiplier/100):row.prices[k];return v===c[k]||typeof v==='number'&&typeof c[k]==='number'&&Math.abs(v-c[k])<0.00001;});}));
 async function apply(p,id,keys,guard){const original=await ctl('job',p,{id});if(['daily','surge'].includes(original?.kind)&&!guard)throw Error('자동 작업은 다시 실행할 수 없습니다.');if(original?.kind==='ai'&&original.detail?.watchVersion!=null&&(await watch.get(p)).version!==original.detail.watchVersion)throw Error('자동설정이 변경되어 다시 미리보기가 필요합니다.');if(original?.kind==='ai'&&!Array.isArray(keys))throw Error('적용할 AI 제안을 선택해주세요.');const job=Array.isArray(keys)?await aiCtl('claim',p,{id,keys}):await ctl('claim',p,{id});let wrote=false;try{const c=await credentials(p),from=job.detail.from,to=job.detail.to;const before=await calendar(p,from,to,c);if(!matches(before,job.previous)||job.detail.guards&&!matches(before,job.detail.guards)){await ctl('finish',p,{id,status:'conflict',error:'Beds24 요금이 미리보기 이후 변경되었습니다. 다시 확인해주세요.'});return {ok:false,message:'기존 요금이 변경되었습니다. 미리보기를 다시 만들어주세요.'};}
 if(guard){
  await guard();
  for(const room of job.payload)for(const d of room.calendar){
   const row=before.find(r=>r.room_id===room.roomId&&r.date===d.from);
   const snapshot=job.detail.stock?.[room.roomId+':'+d.from];
   if(!row||row.closed||!(row.available>0)||row.available!==snapshot||row.date<today())throw Error('판매 상태가 변경되었습니다.');
  }
 }
 for(const part of job.payload){if(guard&&wrote)await guard();let res;try{res=await api('/inventory/rooms/calendar',{token:c.secret.token},[part],{rateWrite:true,property:p});wrote=true;}catch(e){if(!e.notSent)wrote=true;throw e;}if(!Array.isArray(res)||!res.length||res.some(x=>x.success!==true||x.errors?.length))throw Error('일부 요금의 반영을 확인하지 못했습니다. 이력에서 반영 확인을 눌러주세요.');}
 const after=await calendar(p,from,to,c);if(!matches(after,job.payload))throw Error('전송 후 Beds24 값이 일치하지 않습니다. 반영 확인이 필요합니다.');await ctl('finish',p,{id,status:'applied'});await refresh(p,from,to).catch(()=>{});return {ok:true,message:'Beds24 반영을 확인했습니다.'};
 }catch(e){await ctl('finish',p,{id,status:wrote?'uncertain':'failed',error:e.message});throw e;}}
 async function run(action,d,token){const p=d.property_id,a=await ctl('auth',p,{},token);if(action==='rates_watch')return watch.get(p);if(action==='rates_watch_save')return watch.save(p,d,a.key);if(action==='rates_get'){dates(d.from,d.to);return ctl('get',p,d);}if(action==='rates_refresh'){await refresh(p,d.from,d.to);return ctl('get',p,d);}if(action==='rates_save'){const config=validateConfig(d.config);const s=await ctl('get',p,{from:today(),to:today()});if(config.roomIds.some(id=>!s.rooms.some(r=>r.id===id)))throw Error('객실 구성을 다시 읽어주세요.');if(config.mode==='auto'){
  const o=(await watch.get(p)).options;
  if(o.mode==='auto'||o.daily?.to>=today())throw Error('AI 요금 자동설정을 먼저 꺼주세요.');
 }if(config.mode==='auto'&&(!config.roomIds.length||!config.rules.length))throw Error('자동 적용할 객실과 규칙을 설정해주세요.');return ctl('save',p,{config,revision:d.revision});}
 if(action==='rates_propose')return d.settings?.policy?watch.preview(p,d,a.key):propose(p,d,a.key);
 if(action==='rates_preview')return prepare(p,d,a.key,d.kind==='base'?'base':'rules');if(action==='rates_apply')return apply(p,d.id,d.keys);
 if(action==='rates_verify'){const j=await ctl('job',p,{id:d.id});if(!['uncertain','sending'].includes(j.status))throw Error('반영 확인 대상이 아닙니다.');if(j.status==='sending'&&Date.now()-Date.parse(j.updated_at)<15*60000)throw Error('아직 처리 중입니다. 잠시 후 확인해주세요.');const c=await credentials(p),rows=await calendar(p,j.detail.from,j.detail.to,c);const status=matches(rows,j.payload)?'applied':matches(rows,j.previous)?'failed':'uncertain';await ctl('finish',p,{id:j.id,status,error:status==='uncertain'?'일부 반영 또는 외부 변경이 있습니다. Beds24 값과 이력을 확인해주세요.':null});return {ok:true,message:status==='applied'?'반영 확인 완료':status==='failed'?'반영되지 않았습니다. 새 미리보기로 다시 적용할 수 있습니다.':'일부 값이 다릅니다. 이력을 확인해주세요.'};}
 if(action==='rates_restore'){const j=await ctl('job',p,{id:d.id});if(j.status!=='applied')throw Error('완료된 변경만 복원할 수 있습니다.');const setting=await ctl('get',p,j.detail);if(setting.config.mode==='auto')throw Error('자동 배율을 일시정지한 뒤 복원해주세요.');if(j.detail.from<today())throw Error('지난 날짜가 포함된 변경은 자동 복원할 수 없습니다.');const c=await credentials(p),rows=await calendar(p,j.detail.from,j.detail.to,c);if(!matches(rows,j.payload))throw Error('이후 변경된 요금이 있어 복원하지 않았습니다.');const next=await ctl('prepare',p,{actor:a.key,kind:'restore',payload:j.previous,previous:j.payload,detail:{...j.detail,restores:j.id,sample:(j.detail.sample||[]).map(x=>({...x,before:x.after,after:x.before,reason:'이전 값 복원'}))}});return {ok:true,id:next.id,...next.detail};}throw Error('지원하지 않는 요금 요청입니다.');}
 async function drain(){const job=await ctl('due',null);if(!job)return;const p=job.property_id;let retryAt;try{const c=validateConfig(job.config),from=today(),to=iso(Date.parse(from)+(c.horizon-1)*dayMs);if(c.mode==='auto'){const preview=await prepare(p,{from,to,roomIds:c.roomIds},'rate:automatic');if(preview.id)await apply(p,preview.id);}else await refresh(p,from,to);}catch(e){if(e.deferred)retryAt=e.retryAt;else await ctl('prepare',p,{actor:'rate:automatic',kind:'sync_error',payload:[],previous:[],detail:{message:e.message}});}finally{await ctl('release',p,{lease:job.lease,...(retryAt?{retry_at:retryAt}:{})});}}
 const watch=createWatch({rpc,ctl,aiCtl,advisor,refresh,payload,apply});
 return {run,drain,watch:watch.drain};
}
