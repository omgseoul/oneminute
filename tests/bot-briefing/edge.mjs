import test from 'node:test';import assert from 'node:assert/strict';import {buildRequest,validateResult,createBriefingHandler} from '../../supabase/functions/bot-briefing/handler.mjs';
const id='00000000-0000-0000-0000-000000000001',job={id,lease:id,prompt:'시설 문제를 요약',inputs:[{thread_id:'online:1',room_number:'객실 미확인',guest_name:'6081 Hwei Yen Ho',messages:[{id:'1',body:'Room 201 door will not open',sender:'guest',in_period:true},{id:'2',body:'We will check',sender:'host',in_period:true}]}]};
const issue={thread_id:'online:1',evidence_ids:['1'],category:'onsite',urgency:'urgent',status:'unresolved',issue:'문이 열리지 않습니다.',action:'문 상태를 확인해주세요.',reported_room:'201',room_quote:'Room 201'};
test('briefing lists reservation, onsite and cleaning separately',()=>{
 const result=validateResult({issues:[issue,{...issue,category:'cleaning',issue:'수건 교체 필요'}]},job);
 assert.match(result.summary,/■ 예약관리\n보고할 사항 없음/);
 assert.match(result.summary,/■ 현장관리[\s\S]*문이 열리지 않습니다/);
 assert.match(result.summary,/■ 청소[\s\S]*수건 교체 필요/);
});
test('validated evidence, mandatory room, name cleanup; no fabricated rooms or unrelated conversation',()=>{
 const v=validateResult({issues:[issue]},job);assert.match(v.summary,/201 \(대화에서 확인\)/);assert.match(v.summary,/Hwei Yen Ho/);assert.doesNotMatch(v.summary,/6081/);
 assert.equal(validateResult({issues:[{...issue,room_quote:'room 555',reported_room:'555'}]},job).issues[0].room_number,'객실 미확인');
 assert.throws(()=>validateResult({issues:[{...issue,evidence_ids:['other']}]},job),/evidence/);assert.throws(()=>validateResult({issues:[{...issue,thread_id:'other'}]},job),/evidence/);
 assert.match(validateResult({issues:[]},job).summary,/주요 이슈가 없습니다/);assert.equal(buildRequest(job).store,false);assert.equal(buildRequest(job).max_output_tokens,8192);
});
function fixture(mode='ok'){
 const calls=[],pending=[];let claimed=false;const fetcher=async(url,o)=>{const b=JSON.parse(o.body||'{}');calls.push({url,b});if(url.includes('/rpc/')){const n=url.split('/').at(-1);let v={ok:true};if(n==='guest_ai_verify_worker')v=b.p_secret==='x'.repeat(64);if(n==='guest_ai_credentials')v={enabled:true,key:'fixture-server-key'};if(n==='bot_briefing_settings')v={ok:true,id};if(n==='bot_briefing_worker'){if(b.p_action==='claim'){v=claimed?{empty:true}:job;claimed=true;}if(b.p_action==='pushes')v=[];}return Response.json(v);}
 if(url==='https://api.openai.com/v1/responses'){if(mode==='timeout')throw Error('timeout');if(mode==='rate')return Response.json({}, {status:429});return Response.json({status:'completed',id:'response-id',usage:{input_tokens:1000,output_tokens:100,input_tokens_details:{cached_tokens:20}},output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({issues:mode==='bad'?[{...issue,evidence_ids:['invented']}]:[issue]})}]}]});}throw Error(url);};
 const handle=createBriefingHandler({env:k=>({SUPABASE_URL:'https://fixture',SUPABASE_SERVICE_ROLE_KEY:'server-only'}[k]),fetcher,waitUntil:p=>pending.push(p)});return {handle,calls,pending};
}
for(const mode of ['ok','bad','timeout','rate'])test('worker accounting '+mode,async()=>{const f=fixture(mode);const r=await f.handle(new Request('https://fixture/functions/v1/bot-briefing/worker',{method:'POST',headers:{'x-worker-secret':'x'.repeat(64)}}));assert.equal(r.status,202);await Promise.all(f.pending);const end=f.calls.find(x=>x.b.p_action==='finish').b.p_data;assert.equal(end.estimated,mode==='timeout');if(mode==='ok'){assert.equal(end.error,null);assert.equal(end.input_tokens,1000);}else assert.ok(end.error);assert.equal(f.calls.filter(x=>x.url==='https://api.openai.com/v1/responses').length,1);});
test('unauthorized worker never claims data',async()=>{const f=fixture();const r=await f.handle(new Request('https://fixture/functions/v1/bot-briefing/worker',{method:'POST',headers:{'x-worker-secret':'bad'}}));assert.equal(r.status,401);assert.equal(f.calls.length,0);});
test('foreign summaries are rejected while source quotes and names remain valid',()=>{
 for(const text of ['同住客被反锁在房间外，手机也留在房内。','Guest cannot enter the room.','문제: 同住客被反锁在房间外，手机也留在房内。']){
  assert.throws(()=>validateResult({issues:[{...issue,issue:text}]},job),/non_korean_result/);
  assert.throws(()=>validateResult({issues:[{...issue,action:text}]},job),/non_korean_result/);
 }
 assert.match(buildRequest(job).input[0].content,/Every issue and action MUST be written in Korean/);
 assert.match(validateResult({issues:[issue]},job).summary,/Hwei Yen Ho/);
});
