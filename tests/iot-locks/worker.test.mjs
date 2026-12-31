import test from 'node:test';import assert from 'node:assert/strict';
import {createIotService,createIotHandler,choosePin,isSimplePin,pinUpdate,localTime,passcodeName} from '../../supabase/functions/iot-locks/handler.mjs';
const randomDigits=(...pins)=>{let at=0;const digits=pins.join('');return ()=>Number(digits[at++%digits.length]);};
const id='00000000-0000-0000-0000-000000000001',now=Date.parse('2026-11-26T03:00Z');
function fixture({info=[],state={},booking={},failAdd=false,failBeds=false,conflictAfterAdd=false,failVerify=false,rejectAddCode=null,allowRegenerate=false,failList=false,hideNames=false,omitReceipt=false,wrongReceipt=false,failListAfterAdd=false,onRegenerateCheck=()=>{}}={}){
 let book={id:12345,propertyId:10,roomId:20,unitId:1,arrival:'2026-11-26',departure:'2026-11-28',status:'confirmed',firstName:'Guest',phone:'010-2345-6829',infoItems:info,...booking};
 const deletion={missing:false,verified:true,error:false,malformed:false,partial:false,restored:false,foreign:false};
 const locks=new Map([[7,[]],[8,[]]]),calls=[],finishes=[];let current=structuredClone(state),addLost=failAdd,bedsLost=failBeds,readbackLost=failListAfterAdd;
 const settings={enabled:true,days_before:1,create_time:'09:00',start_time:'15:00',end_time:'11:00',pin_strategy:'phone',pin_length:4,mappings:[{kind:'room',room_id:20,unit_id:1,lock_id:7},{kind:'common',lock_id:8}]};
 const rpc=async(name,a)=>{calls.push([name,structuredClone(a)]);if(name==='iot_pin_can_regenerate'){onRegenerateCheck(book);return allowRegenerate;}if(name==='online_sync_control')return a.p_action==='acquire'?{lease:id}:{};if(name==='online_internal')return {beds_property_id:10,secret:{token:'beds',refreshToken:'r',expiresAt:now+3600000}};
  if(a.p_action==='deleted_booking')return deletion.verified?{...book,propertyId:deletion.foreign?99:book.propertyId,status:'cancelled',infoItems:[],oms_deleted:true}:null;
  if(a.p_action==='gate'&&a.p_data.deleted_provider&&deletion.restored)throw Error('삭제 예약 상태가 변경되어 정리를 중지합니다.');
  if(a.p_action==='api_reserve')return {clientId:'app',clientSecret:'secret'};if(a.p_action==='credentials')return {secret:{accessToken:'tt',expiresAt:now+3600000},settings};if(a.p_action==='checkpoint')current=structuredClone(a.p_data.state);if(a.p_action==='finish')finishes.push(a.p_data);return{ok:true};};
 const fetcher=async(url,opt={})=>{const u=new URL(url);calls.push([u.hostname+u.pathname,opt.method||'GET']);if(u.hostname==='beds24.com'){
  if(opt.method!=='POST'&&deletion.missing){if(deletion.error)return Response.json({success:false},{status:403});return Response.json({success:true,...(deletion.malformed?{}:{data:[]}),pages:{nextPageExists:deletion.partial}});}
  if(opt.method==='POST'){const changes=JSON.parse(opt.body)[0].infoItems;for(const i of changes){if(i.id)book.infoItems=book.infoItems.filter(x=>x.id!==i.id);else book.infoItems.push({...i,id:100});}if(bedsLost){bedsLost=false;throw Error('lost response');}return Response.json([{success:true}]);}return Response.json({data:[structuredClone(book)]});}
  const p=new URLSearchParams(opt.body||u.search),lock=Number(p.get('lockId')),rows=locks.get(lock);
  if(u.pathname.endsWith('listKeyboardPwd')){if(failList)throw Error('list unavailable');if(readbackLost&&rows.length){readbackLost=false;throw Error('readback unavailable');}const list=structuredClone(rows);if(hideNames)for(const row of list)delete row.keyboardPwdName;return Response.json({list,pages:1});}
  if(u.pathname.endsWith('/add')){if(rejectAddCode!==null)return Response.json({errcode:rejectAddCode,errmsg:'provider detail'});rows.push({keyboardPwdId:lock*10,keyboardPwd:p.get('keyboardPwd'),keyboardPwdName:p.get('keyboardPwdName'),startDate:Number(p.get('startDate')),endDate:Number(p.get('endDate'))});if(conflictAfterAdd)book.infoItems=[{id:444,code:'LOCK_PIN',text:'external'}];if(addLost){addLost=false;throw Error('lost response');}if(failVerify)rows[0].endDate=0;return Response.json({errcode:0,...(omitReceipt?{}:{keyboardPwdId:wrongReceipt?999:lock*10})});}
  if(u.pathname.endsWith('/change')){Object.assign(rows.find(x=>x.keyboardPwdId===Number(p.get('keyboardPwdId'))),{keyboardPwd:p.get('newKeyboardPwd'),startDate:Number(p.get('startDate')),endDate:Number(p.get('endDate'))});return Response.json({errcode:0});}
  if(u.pathname.endsWith('/delete')){locks.set(lock,rows.filter(x=>x.keyboardPwdId!==Number(p.get('keyboardPwdId'))));return Response.json({errcode:0});}
  throw Error('unexpected '+url);
 };
 const svc=createIotService({rpc,fetcher,now:()=>now});const run=async(attempt=1,overrides={})=>svc.process({id,property_id:id,booking_id:12345,settings,timezone:'Asia/Seoul',state:current,lease:id,attempt,...overrides});
 return {run,calls,finishes,locks,book,settings,deletion,get state(){return current;}};
}
test('Korean local schedule uses exact time and PIN strategies preserve zeros',()=>{
 assert.equal(localTime('2026-11-26','09:00','Asia/Seoul'),Date.parse('2026-11-26T00:00Z'));
 assert.equal(choosePin({phone:'010-1234-0056'},new Set()),'0056');
 for(const pin_strategy of ['booking','beds_booking'])assert.equal(choosePin({id:987654,apiReference:'OTA-121729'},new Set(),{pin_strategy}),'1729');
 assert.equal(choosePin({},new Set(),{pin_strategy:'random_1_6'},randomDigits('0245')),'1356');
 assert.equal(choosePin({phone:'000000000',mobile:'010-7654-9826'},new Set()),'9826');
 assert.equal(choosePin({phone:'010-1234-6829'},new Set(['6829']),{},randomDigits('2405')),'2405');
});
test('simple PIN screening covers repetitions and ascending/descending sequences at every supported length',()=>{
 for(const value of ['0000','1111','1234','4321','3210','7890','0987','1212','12121','112112','123123123','012345678'])assert(isSimplePin(value),value);
 for(let length=4;length<=9;length++){
  assert(isSimplePin('7'.repeat(length)));
  assert(isSimplePin('789012345'.slice(0,length)));
  assert(isSimplePin('210987654'.slice(0,length)));
  assert(isSimplePin('121212121'.slice(0,length)));
  assert(!isSimplePin('005826493'.slice(0,length)));
 }
 for(const value of ['0056','1729','2405','560056','917263'])assert(!isSimplePin(value),value);
 for(const value of ['',null,'123','1234567890','12x4'])assert(isSimplePin(value));
});
test('weak actual phone suffix tries OTA suffix; two weak suffixes fall back to screened random',()=>{
 const settings={pin_strategy:'phone',pin_strategy_secondary:'booking',pin_length:4};
 for(const phone of ['01099991234','01099993210','01099991111','01099991212']){
  assert.equal(choosePin({phone,apiReference:'OTA-921729'},new Set(),settings),'1729');
  assert.equal(choosePin({phone,apiReference:'OTA-923210'},new Set(['2405']),settings,randomDigits('0000','1234','1212','2405','5813')),'5813');
 }
 assert.equal(choosePin({phone:'01099996829',apiReference:'OTA-921729'},new Set(),settings),'6829');
});
for(const info of [[{code:'LOCK_PIN',text:'2468'}],[{code:'LOCK_PIN',text:''}],[{code:'LOCK_PIN',text:'1'},{code:'LOCK_PIN',text:'2'}]])test('any existing Lock info stops before TTLock and preserves values: '+JSON.stringify(info),async()=>{const f=fixture({info});await f.run();assert.equal(f.finishes[0].status,'failed');assert.match(f.finishes[0].error,/기존 Lock info.*삭제한 뒤/);assert(!f.calls.some(x=>x[0].startsWith('euapi.')));assert(!f.calls.some(x=>x[1]?.p_action==='api_reserve'));assert.deepEqual(f.book.infoItems,info);assert.throws(()=>pinUpdate(f.book,'1234'),/기존 Lock info/);});
test('creates room and common door then writes exactly one LOCK_PIN',async()=>{const f=fixture();await f.run();assert.equal(f.finishes.at(-1).status,'done');assert.equal(f.book.infoItems[0].text,'6829');assert.equal(f.locks.get(7).length,1);assert.equal(f.locks.get(8).length,1);assert(f.state.beds_write_intent);});
test('remote add response lost: retry reconciles names, does not duplicate',async()=>{const f=fixture({failAdd:true});await f.run();assert.equal(f.finishes.at(-1).status,'waiting');await f.run(2);assert.equal(f.finishes.at(-1).status,'done');assert.equal(f.locks.get(7).length,1);assert.equal(f.calls.filter(x=>x[0]==='euapi.ttlock.com/v3/keyboardPwd/add').length,2);});
test('Beds response lost: own checkpoint allows safe readback without duplicate writes',async()=>{const f=fixture({failBeds:true});await f.run();assert.equal(f.finishes.at(-1).status,'waiting');await f.run(2);assert.equal(f.finishes.at(-1).status,'done');assert.equal(f.book.infoItems.length,1);assert.equal(f.calls.filter(x=>x[0]==='beds24.com/api/v2/bookings'&&x[1]==='POST').length,1);});
test('concurrent external Lock info is never overwritten or deleted',async()=>{const f=fixture({conflictAfterAdd:true});await f.run();assert.equal(f.finishes.at(-1).status,'failed');assert.equal(f.book.infoItems[0].text,'external');assert(!f.calls.some(x=>x[0]==='beds24.com/api/v2/bookings'&&x[1]==='POST'));});
test('unverified lock registration never writes guest Lock info',async()=>{const f=fixture({failVerify:true});await f.run(3);assert.equal(f.finishes.at(-1).status,'failed');assert.equal(f.book.infoItems.length,0);});
test('room unit mismatch cannot write to another room',async()=>{const f=fixture({booking:{unitId:2}});await f.run(3);assert.equal(f.finishes.at(-1).status,'failed');assert(!f.calls.some(x=>x[0].includes('/add')));});
test('future bookings wait; cancellation and postponement remove only own grants',async()=>{
 const future=fixture({booking:{arrival:'2026-12-10',departure:'2026-12-12'}});await future.run();assert.equal(future.finishes[0].status,'waiting');assert(!future.calls.some(x=>x[0].includes('/add')));
 for(const change of [{status:'cancelled'},{arrival:'2026-12-10',departure:'2026-12-12'}]){const f=fixture();await f.run();f.locks.get(7).push({keyboardPwdId:99,keyboardPwdName:'Other reservation',keyboardPwd:'2222'});Object.assign(f.book,change);await f.run();assert.equal(f.book.infoItems.length,0);assert.equal(f.locks.get(7).length,1);assert.equal(f.locks.get(7)[0].keyboardPwdId,99);assert.equal(f.finishes.at(-1).status,change.status?'revoked':'waiting');}
});
test('ON requires owner authorization, boolean flag and secondary password',async()=>{
 let verified=false;const actions=[];
 const handler=createIotHandler({env:k=>({SUPABASE_URL:'https://db.test',SUPABASE_SERVICE_ROLE_KEY:'service'})[k],fetcher:async(url,opt)=>{const b=JSON.parse(opt.body);actions.push(b);if(url.endsWith('/verify_owner_sensitive_password'))return Response.json({ok:verified});return Response.json({ok:true,property_id:id});}});
 const send=data=>handler(new Request('https://edge.test/iot-locks',{method:'POST',body:JSON.stringify({access_token:id,action:'toggle',data})}));
 assert.equal((await send({enabled:'true'})).status,400);assert.equal((await send({enabled:true})).status,400);assert.equal((await send({enabled:true,sensitive_password:'wrong'})).status,400);verified=true;assert.equal((await send({enabled:true,sensitive_password:'valid'})).status,200);assert(!actions.at(-1).p_data.sensitive_password);
});

test('ordered PIN methods use separate mobile fields and check every candidate for collision',()=>{
 const settings={pin_strategy:'mobile',pin_strategy_secondary:'booking',pin_length:6};
 assert.equal(choosePin({phone:'01011112222',mobile:'01034560056',apiReference:'R-8888917263'},new Set(),settings),'560056');
 assert.equal(choosePin({mobile:'12',apiReference:'R-8888917263'},new Set(),settings),'917263');
 assert.equal(choosePin({mobile:'000000',apiReference:'12'},new Set(),settings,randomDigits('240582')),'240582');
 assert.equal(choosePin({mobile:'01034560056',apiReference:'R-8888917263'},new Set(['560056']),settings),'917263');
 assert.equal(choosePin({mobile:'01034560056',apiReference:'R-8888917263'},new Set(['560056','917263']),settings,randomDigits('240582')),'240582');
 assert.equal(choosePin({phone:'',mobile:'01012345678'},new Set(),{pin_strategy:'phone',pin_strategy_secondary:'none'},randomDigits('2405')),'2405');
 assert.equal(choosePin({},new Set(),{...settings,pin_strategy_secondary:'random_1_6'},randomDigits('024503')),'135614');
 assert.equal(choosePin({},new Set(['2405']),{pin_strategy:'random'},randomDigits('0000','2405','5813')),'5813');
 for(const random of [()=>0,randomDigits('1234'),randomDigits('1212'),randomDigits('2405')])assert.throws(()=>choosePin({},new Set(['2405']),{pin_strategy:'random'},random),/사용 가능한 비밀번호/);
 assert.throws(()=>choosePin({},new Set(),{pin_strategy:'mobile',pin_strategy_secondary:'unknown'}),/생성 방식/);
});
test('worker registers the secondary six-digit code on both locks and Beds24',async()=>{
 const f=fixture({booking:{mobile:'12',apiReference:'REF-917263'}});Object.assign(f.settings,{pin_strategy:'mobile',pin_strategy_secondary:'booking',pin_length:4,pin_length_secondary:6});await f.run();
 assert.equal(f.book.infoItems.find(x=>x.code==='LOCK_PIN').text,'917263');for(const rows of f.locks.values())assert.equal(rows[0].keyboardPwd,'917263');
});

test('two-day schedule still issues for same-day and next-day arrivals',async()=>{
 for(const arrival of ['2026-11-26','2026-11-27']){const f=fixture({booking:{arrival}});f.settings.days_before=2;await f.run();assert.equal(f.finishes.at(-1).status,'done');assert.equal(f.book.infoItems.filter(x=>x.code==='LOCK_PIN').length,1);}
});

test('secondary digit length is independent; final random keeps primary length',()=>{
 const s={pin_strategy:'phone',pin_length:4,pin_strategy_secondary:'mobile',pin_length_secondary:6};
 assert.equal(choosePin({phone:'01012345628',mobile:'01087917263'},new Set(),s),'5628');
 assert.equal(choosePin({phone:'12',mobile:'01087917263'},new Set(),s),'917263');
 assert.equal(choosePin({phone:'12',mobile:'4321'},new Set(),s,randomDigits('2405')),'2405');
 assert.equal(choosePin({mobile:'01087917263'},new Set(['917263']),s,randomDigits('2405')),'2405');
 assert.equal(choosePin({},new Set(),{...s,pin_strategy_secondary:'random_1_6'},randomDigits('024503')),'135614');
 assert.throws(()=>choosePin({},new Set(),{...s,pin_length_secondary:3}),/생성 방식/);
 assert.throws(()=>choosePin({},new Set(),{...s,pin_length_secondary:10}),/생성 방식/);
});

test('log reads stay within mapped property, paginate and count each TTLock request',async()=>{
 const actions=[],requests=[];
 const svc=createIotService({now:()=>now,rpc:async(_,a)=>{actions.push(a.p_action);if(a.p_action==='credentials')return {secret:{accessToken:'test-token',expiresAt:now+3600000},settings:{mappings:[{lock_id:7}]}};if(a.p_action==='api_reserve')return {clientId:'app',clientSecret:'secret'};throw Error('unexpected mutation');},fetcher:async(url,opt)=>{requests.push([new URL(url),opt]);return Response.json({pages:3,list:[{recordId:9,recordType:4,success:1,lockDate:now,keyboardPwd:'0056',username:'Guest',secret:'not exposed'}]});}});
 await assert.rejects(()=>svc.records(id,{lock_id:99}),/지점/);assert.equal(requests.length,0);assert(!actions.includes('api_reserve'));
 const result=await svc.records(id,{lock_id:7,page:2});assert.equal(result.more,true);assert.equal(result.records[0].passcode,'0056');assert.equal(result.records[0].operator,'Guest');assert.equal(result.start_date,now-7*86400000);assert.equal(requests[0][0].searchParams.get('pageSize'),'200');assert.equal(Number(requests[0][0].searchParams.get('startDate')),now-7*86400000);assert.equal(result.records[0].secret,undefined);assert.equal(result.records[0].at,now);assert.equal(actions.filter(a=>a==='api_reserve').length,1);assert.equal(requests[0][0].pathname,'/v3/lockRecord/list');assert.equal(requests[0][0].searchParams.get('pageNo'),'2');assert.equal(requests[0][1].method,'GET');
});

test('new labels include final PIN, guest and MMDD dates; equal names never confer ownership',async()=>{
 const dates={arrival:'2026-12-17',departure:'2026-12-19'};
 assert.equal(passcodeName({...dates,firstName:' Heamin ',lastName:'Lee',apiSource:'airbnb.com'},'0056'),'0056 Heamin Lee 1217-1219');
 assert.equal(passcodeName({arrival:'2026-12-31',departure:'2027-01-02',firstName:'김민수'},'123456'),'123456 김민수 1231-0102');
 assert.equal(passcodeName(dates,'1234'),'1234 이름 미등록 1217-1219');
 const f=fixture({booking:{lastName:'Kim',apiSource:'Booking.com'}});
 f.locks.get(7).push({keyboardPwdId:99,keyboardPwdName:'6829 Guest Kim 1126-1128',keyboardPwd:'2222'});
 await f.run();assert.equal(f.finishes.at(-1).status,'done');assert.equal(f.locks.get(7)[1].keyboardPwdName,'6829 Guest Kim 1126-1128');
 f.book.status='cancelled';await f.run();assert.deepEqual(f.locks.get(7).map(x=>x.keyboardPwdId),[99]);
});
test('label uses collision fallback PIN on every door and preserves leading zeros',async()=>{
 for(const collision of [false,true]){
  const f=fixture({booking:{phone:'01012340056'}});
  if(collision)f.locks.get(7).push({keyboardPwdId:99,keyboardPwdName:'Other',keyboardPwd:'0056'});
  await f.run();assert.equal(f.finishes.at(-1).status,'done');
  const pin=f.book.infoItems[0].text;if(collision)assert.notEqual(pin,'0056');else assert.equal(pin,'0056');
  for(const rows of f.locks.values())assert.equal(rows.at(-1).keyboardPwdName,pin+' Guest 1126-1128');
 }
});
test('existing guest/site label survives retry without renaming or duplicating codes',async()=>{
 const f=fixture({state:{pwd_name:'OMS Guest Booking.com'},failAdd:true});
 await f.run();await f.run(2);assert.equal(f.finishes.at(-1).status,'done');
 for(const rows of f.locks.values()){assert.equal(rows.length,1);assert.equal(rows[0].keyboardPwdName,'OMS Guest Booking.com');}
 f.calls.length=0;await f.run();assert(!f.calls.some(x=>x[0].endsWith('/add')||x[0].endsWith('/change')));
});
test('legacy jobs retain labels and reconcile an interrupted old add',async()=>{
 const f=fixture({state:{pin:'6829',planned_locks:[7]}});
 f.locks.get(7).push({keyboardPwdId:70,keyboardPwdName:'OMS '+id,keyboardPwd:'6829',startDate:localTime('2026-11-26','15:00','Asia/Seoul'),endDate:localTime('2026-11-28','11:00','Asia/Seoul')});
 await f.run();assert.equal(f.finishes.at(-1).status,'done');assert.equal(f.locks.get(7).length,1);assert.equal(f.locks.get(8)[0].keyboardPwdName,'OMS '+id);
});
test('lost add then changed booking dates recovers exact intent before updating the owned ID',async()=>{
 const f=fixture({failAdd:true});await f.run();f.book.departure='2026-11-29';f.book.firstName='Changed';
 await f.run(2);assert.equal(f.finishes.at(-1).status,'done');assert.equal(f.locks.get(7).length,1);
 assert.equal(f.locks.get(7)[0].keyboardPwdName,'6829 Guest 1126-1128');assert.equal(f.locks.get(7)[0].endDate,localTime('2026-11-29','11:00','Asia/Seoul'));
});
test('invalid and oversized log ranges are rejected before any provider call',async()=>{
 const svc=createIotService({now:()=>now,rpc:async()=>{throw Error('unexpected RPC');}});
 for(const range of [{start_date:now-8*86400000,end_date:now},{start_date:'invalid'},{start_date:now,end_date:now-1},{start_date:now-190*86400000,end_date:now-189*86400000}])await assert.rejects(()=>svc.records(id,{lock_id:7,...range}),/조회 기간/);
});

// A known deletion must clean up only its own grants, even though Beds24 no longer has the row.
test('verified deleted booking removes only owned codes without recreating or updating Beds24',async()=>{
 const f=fixture();await f.run();assert.equal(f.finishes.at(-1).status,'done');
 f.locks.get(7).push({keyboardPwdId:999,keyboardPwdName:'Different booking',keyboardPwd:'1111'});f.calls.length=0;f.deletion.missing=true;
 await f.run();assert.equal(f.finishes.at(-1).status,'revoked');assert.deepEqual(f.locks.get(7).map(x=>x.keyboardPwdId),[999]);assert.equal(f.locks.get(8).length,0);assert.equal(f.state.grants.length,0);
 assert(!f.calls.some(x=>x[0]==='beds24.com/api/v2/bookings'&&x[1]==='POST'));assert(!f.calls.some(x=>x[0].endsWith('/add')||x[0].endsWith('/change')));
 assert(f.calls.some(x=>x[1]?.p_action==='gate'&&x[1].p_data.deleted_provider===10),'each delete rechecks the tombstone');
});
for(const mode of ['unverified','error','malformed','partial','foreign','restored'])test('missing booking does not delete grants when '+mode,async()=>{
 const f=fixture();await f.run();f.calls.length=0;f.deletion.missing=true;if(mode==='unverified')f.deletion.verified=false;else f.deletion[mode]=true;
 await f.run(3);assert.equal(f.finishes.at(-1).status,'failed');assert.equal(f.locks.get(7).length,1);assert.equal(f.locks.get(8).length,1);assert(!f.calls.some(x=>x[0].endsWith('/delete')));
});

test('reservation offsets persist across retries, booking changes and original checkout expiry',async()=>{
 const f=fixture();await f.run();const original=f.state.applied_from;
 await f.run(1,{early_hours:2,late_hours:3});
 for(const lock of [7,8]){assert.equal(f.locks.get(lock)[0].startDate,localTime(f.book.arrival,'13:00','Asia/Seoul'));assert.equal(f.locks.get(lock)[0].endDate,localTime(f.book.departure,'14:00','Asia/Seoul'));}
 assert.notEqual(f.state.applied_from,original);const count=f.calls.filter(x=>x[0].endsWith('/change')).length;
 await f.run(1,{early_hours:2,late_hours:3});assert.equal(f.calls.filter(x=>x[0].endsWith('/change')).length,count,'retry does not accumulate offset');
 f.book.departure='2026-11-29';await f.run(1,{early_hours:2,late_hours:3});assert.equal(f.state.applied_until,new Date(localTime('2026-11-29','14:00','Asia/Seoul')).toISOString());
 await f.run(1,{early_hours:0,late_hours:0});assert.equal(f.state.applied_from,original,'zero restores baseline');
 const extended=fixture({booking:{arrival:'2026-11-25',departure:'2026-11-26'}});await extended.run(1,{late_hours:3});assert.equal(extended.finishes.at(-1).status,'done','12:00 now is after original 11:00 checkout but before extended 14:00');
 extended.book.status='cancelled';await extended.run(1,{late_hours:3});assert.equal(extended.finishes.at(-1).status,'revoked','cancellation still revokes extended code');
});


// OTA IDs and internal provider IDs must never be interchangeable.
test('reservation PIN methods use the OTA reference, including legacy primary and secondary settings',()=>{
 for(const method of ['booking','beds_booking']){
  const b={id:987654,apiReference:'AB-001729',mobile:'12'};
  assert.equal(choosePin(b,new Set(),{pin_strategy:method,pin_length:6}),'001729');
  assert.equal(choosePin(b,new Set(),{pin_strategy:'mobile',pin_strategy_secondary:method,pin_length:4}),'1729');
  for(const apiReference of [null,'','AB','12'])assert.equal(choosePin({...b,apiReference},new Set(),{pin_strategy:method},randomDigits('2405')),'2405','missing OTA never falls back to internal ID');
  assert.equal(choosePin(b,new Set(['1729']),{pin_strategy:method},randomDigits('2405')),'2405','OTA collision keeps existing random fallback');
 }
});
test('already issued internal-derived PIN is preserved when the strategy is corrected',async()=>{
 const f=fixture({state:{pin:'2345'},booking:{apiReference:'OTA-008866'}});
 Object.assign(f.settings,{pin_strategy:'beds_booking',pin_strategy_secondary:'none'});
 await f.run();assert.equal(f.state.pin,'2345');assert.equal(f.finishes.at(-1).status,'done');
 const before=structuredClone({pin:f.state.pin,info:f.book.infoItems,locks:[...f.locks]});
 f.settings.pin_strategy='booking';f.book.apiReference='OTA-009977';f.calls.length=0;
 await f.run();assert.deepEqual({pin:f.state.pin,info:f.book.infoItems,locks:[...f.locks]},before);
 assert(!f.calls.some(x=>x[0].endsWith('/add')||x[0].endsWith('/change')||x[0].endsWith('/delete')||(x[0]==='beds24.com/api/v2/bookings'&&x[1]==='POST')));
 assert(!f.calls.some(x=>x[0].includes('/messages')));
});
test('partial issuance retries retain the old PIN after changing to the OTA strategy',async()=>{
 const f=fixture({state:{pin:'2345'},booking:{apiReference:'OTA-008866'},failAdd:true});f.settings.pin_strategy='beds_booking';
 await f.run();assert.equal(f.finishes.at(-1).status,'waiting');
 f.settings.pin_strategy='booking';await f.run(2);assert.equal(f.finishes.at(-1).status,'done');
 assert.equal(f.state.pin,'2345');for(const rows of f.locks.values())assert.equal(rows[0].keyboardPwd,'2345');
});
test('old clients cannot save an internal-ID PIN method',async()=>{
 const actions=[];const handler=createIotHandler({env:k=>({SUPABASE_URL:'https://db.test',SUPABASE_SERVICE_ROLE_KEY:'service'})[k],fetcher:async(url,opt)=>{const b=JSON.parse(opt.body);actions.push(b);return Response.json({ok:true,property_id:id});}});
 const r=await handler(new Request('https://edge.test/iot-locks',{method:'POST',body:JSON.stringify({access_token:id,action:'save',data:{pin_strategy:'beds_booking',pin_strategy_secondary:'beds_booking'}})}));
 assert.equal(r.status,200);assert.equal(actions.at(-1).p_data.pin_strategy,'booking');assert.equal(actions.at(-1).p_data.pin_strategy_secondary,'booking');
 assert.deepEqual(actions.map(x=>x.p_action),['auth','save'],'no job retries or message actions');
});


test('two weak sources produce one screened random PIN shared by all doors and the booking',async()=>{
 const f=fixture({booking:{phone:'01099993210',apiReference:'OTA-991234'},failAdd:true});
 Object.assign(f.settings,{pin_strategy:'phone',pin_strategy_secondary:'booking'});
 await f.run();assert.equal(f.finishes.at(-1).status,'waiting');
 const selected=f.state.pin;assert(!isSimplePin(selected));assert.equal(selected.length,4);
 await f.run(2);assert.equal(f.finishes.at(-1).status,'done');assert.equal(f.state.pin,selected);
 assert.equal(f.book.infoItems[0].text,selected);
 for(const rows of f.locks.values()){assert.equal(rows.length,1);assert.equal(rows[0].keyboardPwd,selected);}
 assert(!f.calls.some(x=>x[0].includes('/messages')));
});
test('primary collision checks secondary against the common entrance before random fallback',async()=>{
 const f=fixture({booking:{phone:'01099996829',apiReference:'OTA-991729'}});
 Object.assign(f.settings,{pin_strategy:'phone',pin_strategy_secondary:'booking'});
 f.locks.get(7).push({keyboardPwdId:700,keyboardPwdName:'Other room guest',keyboardPwd:'6829'});
 f.locks.get(8).push({keyboardPwdId:800,keyboardPwdName:'Other common guest',keyboardPwd:'1729'});
 await f.run();assert.equal(f.finishes.at(-1).status,'done');
 assert(!['6829','1729'].includes(f.state.pin));assert(!isSimplePin(f.state.pin));
 assert.equal(f.locks.get(7)[0].keyboardPwdId,700);assert.equal(f.locks.get(8)[0].keyboardPwdId,800);
});
test('TTLock simple-code rejection is recorded clearly without exposing the PIN',async()=>{
 const f=fixture({rejectAddCode:-2032});await f.run(3);
 assert.equal(f.finishes.at(-1).status,'failed');assert.match(f.finishes.at(-1).error,/단순한 비밀번호.*-2032/);
 assert(!f.finishes.at(-1).error.includes(f.state.pin));assert.equal(f.book.infoItems.length,0);
 for(const rows of f.locks.values())assert.equal(rows.length,0);
});


const rejectedPinState=()=>({pin:'3210',pwd_name:'3210 Guest 1126-1128',planned_locks:[7],grants:[{lock_id:7}],pending_codes:{7:{pin:'3210',start:localTime('2026-11-26','15:00','Asia/Seoul'),end:localTime('2026-11-28','11:00','Asia/Seoul')}}});
test('unissued weak retry re-reads booking and all locks before selecting the secondary PIN',async()=>{
 const f=fixture({state:rejectedPinState(),allowRegenerate:true,booking:{phone:'01099993210',apiReference:'OTA-998263'}});
 Object.assign(f.settings,{pin_strategy_secondary:'booking'});await f.run();
 assert.equal(f.finishes.at(-1).status,'done');assert.equal(f.state.pin,'8263');assert.equal(f.book.infoItems[0].text,'8263');
 for(const rows of f.locks.values()){assert.equal(rows.length,1);assert.equal(rows[0].keyboardPwd,'8263');assert.equal(rows[0].keyboardPwdName,'8263 Guest 1126-1128');}
 const check=f.calls.findIndex(x=>x[0]==='iot_pin_can_regenerate');
 assert.equal(f.calls.slice(0,check).filter(x=>x[0].endsWith('/listKeyboardPwd')).length,2);
 assert(f.calls.slice(check+1).findIndex(x=>x[0]==='beds24.com/api/v2/bookings')<f.calls.slice(check+1).findIndex(x=>x[0].endsWith('/add')));
});
test('candidate recovery uses the latest phone returned by the final booking re-read',async()=>{
 const f=fixture({state:rejectedPinState(),allowRegenerate:true,onRegenerateCheck:book=>{book.phone='01099995826';}});
 await f.run();assert.equal(f.finishes.at(-1).status,'done');assert.equal(f.state.pin,'5826');
});
test('a concurrent new Lock info blocks recovery before any lock write',async()=>{
 const f=fixture({state:rejectedPinState(),allowRegenerate:true,onRegenerateCheck:book=>{book.infoItems=[{id:71,code:'LOCK_PIN',text:'8642'}];}});
 await f.run(3);assert.equal(f.finishes.at(-1).status,'failed');assert.equal(f.book.infoItems[0].text,'8642');
 assert(!f.calls.some(x=>x[0].endsWith('/add')||x[0].endsWith('/change')));
});
for(const lock of [7,9])test('remote registration after lost response freezes weak PIN on attempted door '+lock,async()=>{
 const state=rejectedPinState();state.planned_locks=[lock];state.grants=[{lock_id:lock}];state.pending_codes={[lock]:state.pending_codes[7]};
 const f=fixture({state,allowRegenerate:true});f.locks.set(lock,[{keyboardPwdId:lock*10,keyboardPwd:'3210',keyboardPwdName:state.pwd_name,startDate:state.pending_codes[lock].start,endDate:state.pending_codes[lock].end}]);
 await f.run();assert.equal(f.finishes.at(-1).status,'done');assert.equal(f.state.pin,'3210');
 assert(!f.calls.some(x=>x[0]==='iot_pin_can_regenerate'));assert.equal(f.book.infoItems[0].text,'3210');
});
for(const evidence of [{beds_write_intent:true},{applied_from:'2026-11-26T06:00:00Z'},{applied_until:'2026-11-28T02:00:00Z'},{grants:[{lock_id:7,pwd_id:70}]}])test('journaled issuance evidence freezes weak PIN: '+Object.keys(evidence)[0],async()=>{
 const f=fixture({state:{...rejectedPinState(),...evidence},allowRegenerate:true});await f.run();
 assert.equal(f.state.pin,'3210');assert(!f.calls.some(x=>x[0]==='iot_pin_can_regenerate'));
});
test('recorded delivery evidence or unavailable live lists cannot regenerate a PIN',async()=>{
 const frozen=fixture({state:rejectedPinState(),allowRegenerate:false});await frozen.run();assert.equal(frozen.state.pin,'3210');
 const missing=fixture({state:rejectedPinState(),allowRegenerate:true,failList:true});await missing.run(3);
 assert.equal(missing.finishes.at(-1).status,'failed');assert.equal(missing.state.pin,'3210');
 assert(!missing.calls.some(x=>x[0]==='iot_pin_can_regenerate'||x[0].endsWith('/add')));
});

test('provider receipt identifies nameless list entries and is checkpointed before readback',async()=>{
 const f=fixture({hideNames:true});await f.run();
 assert.equal(f.finishes.at(-1).status,'done');
 assert.deepEqual(f.state.grants,[{lock_id:7,pwd_id:70},{lock_id:8,pwd_id:80}]);
 for(const lock of [7,8]){
  const index=f.calls.findIndex(x=>x[1]?.p_action==='checkpoint'&&x[1].p_data.state.grants.some(g=>g.lock_id===lock&&g.pwd_id===lock*10));
  assert(index>=0);assert(f.calls.slice(index+1).some(x=>x[0]==='euapi.ttlock.com/v3/lock/listKeyboardPwd'));
 }
 assert.equal(f.book.infoItems[0].text,'6829');
});
test('persisted receipt survives a failed nameless readback without another add',async()=>{
 const f=fixture({hideNames:true,failListAfterAdd:true});await f.run();
 assert.equal(f.finishes.at(-1).status,'waiting');assert.equal(f.state.grants[0].pwd_id,70);
 assert.equal(f.book.infoItems.length,0);await f.run(2);
 assert.equal(f.finishes.at(-1).status,'done');
 assert.equal(f.calls.filter(x=>x[0]==='euapi.ttlock.com/v3/keyboardPwd/add').length,2);
});
test('legacy labels use a known provider ID when list names are omitted',async()=>{
 const f=fixture({hideNames:true,state:{pin:'6829',pwd_name:'OMS '+id,grants:[{lock_id:7,pwd_id:70}],planned_locks:[7]}});
 f.locks.get(7).push({keyboardPwdId:70,keyboardPwd:'6829',startDate:localTime('2026-11-26','15:00','Asia/Seoul'),endDate:localTime('2026-11-28','11:00','Asia/Seoul')});
 await f.run();assert.equal(f.finishes.at(-1).status,'done');
 assert.equal(f.calls.filter(x=>x[0]==='euapi.ttlock.com/v3/keyboardPwd/add').length,1);
});
test('providers without an add receipt still require exact name readback',async()=>{
 const f=fixture({omitReceipt:true});await f.run();assert.equal(f.finishes.at(-1).status,'done');
});
for(const options of [{hideNames:true,omitReceipt:true},{hideNames:true,failAdd:true},{hideNames:true,wrongReceipt:true}])test('nameless entries without a matching receipt never authorize guest PIN delivery: '+JSON.stringify(options),async()=>{
 const f=fixture(options);await f.run();assert.equal(f.book.infoItems.length,0);
 await f.run(3);assert.equal(f.finishes.at(-1).status,'failed');assert.equal(f.book.infoItems.length,0);
 assert.equal(f.calls.filter(x=>x[0]==='euapi.ttlock.com/v3/keyboardPwd/add').length,1);
});
test('a receipt does not bypass PIN validity readback',async()=>{
 const f=fixture({hideNames:true,failVerify:true});await f.run(3);
 assert.equal(f.finishes.at(-1).status,'failed');assert.equal(f.state.grants[0].pwd_id,70);
 assert.equal(f.book.infoItems.length,0);
});
