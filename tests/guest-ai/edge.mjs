import assert from 'node:assert/strict';
import {createGuestAIHandler,buildRequest,validateAnswer,emergencyHint,MODEL,SERVICE_DATA} from '../../supabase/functions/guest-ai/handler.mjs';
const job={id:'fixture-job',lease_id:'fixture-lease',prompt:'정중한 말투',data:[{id:'1',title:'위치',answer:'종로8길15 4층'},{id:'2',title:'체크인',answer:'15시'}],history:[{role:'user',content:'거기가 어디예요? 체크인은 언제 가능한가요?'}]};
const answer={response_type:'new_question',acknowledgment_of:[],reply:'종로8길15 4층에 있으며, 체크인은 오후 3시부터 가능합니다.',disposition:'answer',reason:'위치와 체크인 안내',parts:[{question:'위치',sources:['1'],needs_human:false},{question:'체크인',sources:['2'],needs_human:false}]};
const request=buildRequest(job);assert.equal(request.model,MODEL);assert.equal(request.store,false);assert.equal(request.text.format.strict,true);assert(request.input[0].content.includes('EACH question'));assert(request.input[1].content[0].text.includes('체크인'));assert.equal(validateAnswer(answer,job).reply,answer.reply);
assert.deepEqual(request.prompt_cache_options,{mode:'explicit',ttl:'30m'});
assert.deepEqual(request.input[1].content[0].prompt_cache_breakpoint,{mode:'explicit'});
assert(!request.input[1].content[1].prompt_cache_breakpoint,'changing conversation must not incur cache writes');
const followup=buildRequest({...job,history:[...job.history,{role:'assistant',content:answer.reply},{role:'user',content:'체크아웃은요?'}]});
assert.equal(followup.input[1].content[0].text,request.input[1].content[0].text,'follow-up preserves shared prefix exactly');
assert.notEqual(followup.input[1].content[1].text,request.input[1].content[1].text);
const changedPrompt=buildRequest({...job,prompt:'답변은 두 문장 이내로 작성하세요.'});assert.notEqual(changedPrompt.input[0].content,request.input[0].content);
const changedData=buildRequest({...job,data:job.data.map(r=>r.id==='2'?{...r,answer:'16시'}:r)});assert.notEqual(changedData.input[1].content[0].text,request.input[1].content[0].text);assert(changedData.input[1].content[0].text.includes('16시'));
assert.equal(buildRequest({...job,data:job.data.map(r=>({answer:r.answer,id:r.id,title:r.title}))}).input[1].content[0].text,request.input[1].content[0].text,'object key order cannot invalidate cache');
const removed=buildRequest({...job,data:[job.data[0]]});assert(!removed.input[1].content[0].text.includes('15시'),'deleted DATA does not linger');
assert.notEqual(buildRequest({...job,data:[{id:'1',title:'위치',answer:'다른 지점 주소'}]}).input[1].content[0].text,request.input[1].content[0].text,'different branch facts never reuse a mismatched prefix');
const identity={response_type:'new_question',acknowledgment_of:[],reply:'저는 이 숙소의 AI 안내 도우미입니다. 궁금한 숙소 정보를 물어보세요.',disposition:'answer',reason:'AI 자기소개',parts:[{question:'넌 누구냐',sources:['service:identity'],needs_human:false}]};
assert.equal(validateAnswer(identity,{...job,data:[],history:[{role:'user',content:'넌 누구냐'}]}).disposition,'answer');
for(const source of SERVICE_DATA){assert(request.input[0].content.includes(source.id));assert.equal(validateAnswer({...identity,parts:[{question:'기본 대화',sources:[source.id],needs_human:false}]},{...job,data:[]}).disposition,'answer');}
assert.equal(validateAnswer({...answer,parts:[...identity.parts,...answer.parts]},job).disposition,'answer','identity can be combined with several property questions');
assert.throws(()=>validateAnswer({...answer,parts:[...identity.parts,{question:'주차 요금',sources:[],needs_human:false}]},job),/ungrounded_answer/,'a grounded identity must not hide an unsupported second answer');
assert.throws(()=>validateAnswer({...identity,parts:[{question:'넌 누구냐',sources:['service:invented'],needs_human:false}]},job),/invalid_source/);
const partial={...answer,disposition:'handoff',reply:'위치는 종로8길15 4층입니다. 주차는 직원 확인이 필요합니다.',parts:[answer.parts[0],{question:'주차',sources:[],needs_human:true}]};assert.equal(validateAnswer(partial,job).disposition,'handoff');assert.throws(()=>validateAnswer({...partial,disposition:'answer'},job));assert.throws(()=>validateAnswer({...answer,parts:[{question:'위치',sources:['other-property'],needs_human:false}]},job));assert.throws(()=>validateAnswer(answer,{...job,has_attachment:true}));assert(emergencyHint('가스 냄새가 나요'));assert(!emergencyHint('체크인은 몇 시인가요?'));
const env=n=>({SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only-fixture',PUSH_ADMIN_SECRET:'internal-fixture'}[n]);
function setup({provider='ok',jobOverride={},output=answer,operator=true,contractValid=true}={}){let claimed=false,calls=[],settled,background;const fetcher=async(url,options={})=>{calls.push({url,options});const body=options.body?JSON.parse(options.body):{};const res=(v,status=200)=>new Response(JSON.stringify(v),{status});
 if(url.endsWith('/auth/v1/user'))return res({id:'00000000-0000-0000-0000-000000000001'});
 if(url.endsWith('/guest_ai_platform'))return operator?res({ok:true,provider:{ready:true}}):res({code:'P0001',message:'운영센터 권한이 필요합니다.'},400);
 if(url.includes('/v1/models/'))return res({id:MODEL});
 if(url.endsWith('/guest_reply_review_claim'))return res({empty:true});
 if(url.endsWith('/guest_ai_claim')){if(claimed)return res({empty:true});claimed=true;return res({...job,...jobOverride});}
 if(url.endsWith('/guest_ai_credentials'))return res({enabled:true,key:'sk-fixture_not_real_secret'});
 if(url==='https://api.openai.com/v1/responses'){if(body.text?.format?.name==='guest_reply_language_check')return res({status:'completed',usage:{input_tokens:20,output_tokens:10},output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({response_contract_valid:contractValid,no_repeated_guidance:true,target_language:'ko',matches:true,confident:true})}]}]});if(provider==='timeout')throw Error('network timeout');if(provider==='rejected')return res({},429);if(provider==='truncated')return new Response('{',{status:200});return res({id:'resp-fixture',status:'completed',usage:{input_tokens:1000,output_tokens:100,input_tokens_details:{cached_tokens:100,cache_write_tokens:200}},output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(output)}]}]});}
 if(url.endsWith('/guest_ai_finish')){settled=body.p_result;return res({ok:true,event_id:body.p_result.disposition==='answer'?null:'event-fixture'});}
 if(url.endsWith('/guest_ai_pending_alerts'))return res([]);
 if(url.includes('/dispatch-notification/'))return res({ok:true});
 if(url.endsWith('/guest_ai_verify_worker'))return res(false);
 throw Error('Unexpected mock path '+url);
 };const handler=createGuestAIHandler({env,fetcher,waitUntil:p=>background=p});return {handler,calls,get settled(){return settled;},async run(){const r=await handler(new Request('https://fixture.supabase.co/functions/v1/guest-ai/worker',{method:'POST',headers:{'x-webhook-secret':'internal-fixture'}}));assert.equal(r.status,202);await background;}};}
let t=setup();await t.run();assert.equal(t.settled.reply,answer.reply);assert.equal(t.settled.cache_write_tokens,200);assert.equal(t.calls.filter(c=>c.url==='https://api.openai.com/v1/responses').length,2);
t=setup({jobOverride:{history:[{role:'user',content:'넌 누구냐'}]},output:identity});await t.run();assert.equal(t.settled.disposition,'answer');assert(!t.calls.some(c=>c.url.includes('/dispatch-notification/')),'basic conversation must not call staff');
t=setup({output:partial});await t.run();assert.equal(t.settled.disposition,'handoff');assert(t.calls.some(c=>c.url.includes('/dispatch-notification/')));
t=setup({provider:'timeout'});await t.run();assert(t.settled.estimated);assert.equal(t.settled.disposition,'handoff');
t=setup({provider:'truncated'});await t.run();assert(t.settled.estimated,'truncated successful body cannot silently release reserved cost');
t=setup({provider:'rejected'});await t.run();assert.equal(t.settled.estimated,false);
t=setup({jobOverride:{history:[{role:'user',content:'방에 불이 났어요'}]}});await t.run();assert.equal(t.settled.disposition,'urgent');assert(!t.calls.some(c=>c.url==='https://api.openai.com/v1/responses'),'obvious emergency escalates without paid call');
t=setup();assert.equal((await t.handler(new Request('https://fixture.supabase.co/functions/v1/guest-ai/worker',{method:'POST'}))).status,401);assert(!t.calls.length);
const connect=()=>new Request('https://fixture.supabase.co/functions/v1/guest-ai',{method:'POST',headers:{'Content-Type':'application/json',origin:'https://omgworks24.com'},body:JSON.stringify({action:'connect',platform_token:'fixture-jwt',data:{key:'sk-test_only_not_real_api_key'}})});
t=setup({operator:false});assert.equal((await t.handler(connect())).status,400);assert(!t.calls.some(c=>c.url.includes('api.openai.com')),'nonoperator must not trigger provider verification');
t=setup();assert.equal((await t.handler(connect())).status,200);assert(t.calls.some(c=>c.url.includes('/v1/models/')));assert(!t.calls.some(c=>c.url.endsWith('/v1/responses')),'connecting key is not a billable generation');
console.log('PASS edge: multi-question and partial grounding, source validation, emergency, one paid call, token accounting, timeout handling, worker auth, operator-only API connection');

const rules={handoff:{enabled:true,script:'Fixture unknown inquiry rule',notify_staff:true,notify_owner:true},emergency:{enabled:true,script:'Fixture door or water emergency rule',notify_staff:true,notify_owner:true}};
const configured={...job,alert_rules:rules,support_policy:'Previous property policy'};
const merged=buildRequest(configured);
assert(merged.input[0].content.includes(job.prompt));for(const c of Object.values(rules))assert.equal(merged.input[0].content.split(c.script).length,2,'each script included once');
assert.equal(merged.input.filter(x=>x.role==='developer').length,1);
assert.notEqual(buildRequest({...configured,alert_rules:{...rules,handoff:{...rules.handoff,script:'Updated rule'}}}).input[0].content,merged.input[0].content,'edits invalidate stable prefix');
assert.throws(()=>validateAnswer(answer,configured),/invalid_alert_kind/);
assert.equal(validateAnswer({...partial,alert_kind:'none'},configured).alert_kind,'none');
assert.equal(validateAnswer({...partial,alert_kind:'emergency'},configured).disposition,'urgent');
const oneCall=setup({jobOverride:{alert_rules:rules,history:[{role:'user',content:'문이 안 열려요'}]},output:{...partial,alert_kind:'emergency'}});
await oneCall.run();
assert.equal(oneCall.calls.filter(c=>c.url.includes('/v1/responses')).length,2,'generation and language review precede sending');assert.equal(oneCall.settled.alert_kind,'emergency');
console.log('PASS combined editable prompt, precedence, cache invalidation, single-call emergency classification');

for(const text of ['뭐하냐','안녕하세요','thanks','빨리 답장해']){const fixture=setup({jobOverride:{alert_rules:rules,history:[{role:'user',content:text}]},output:{...partial,disposition:'urgent',alert_kind:'emergency'}});await fixture.run();assert.notEqual(fixture.settled.alert_kind,'emergency','ordinary chat must not become an emergency: '+text);assert.notEqual(fixture.settled.disposition,'urgent');}
const contextUrgent=setup({jobOverride:{alert_rules:rules,history:[{role:'user',content:'방에 불이 났어요'},{role:'assistant',content:'안전한 곳으로 이동해주세요.'},{role:'user',content:'뭐하냐'}]},output:{...partial,disposition:'urgent',alert_kind:'emergency'}});await contextUrgent.run();assert.equal(contextUrgent.settled.disposition,'urgent','actual incident context is preserved');
console.log('PASS ordinary conversation cannot trigger emergency escalation; actual incident context is preserved');

const blankJob={...job,room_number:'401',data:[{id:'1',title:'난방',rooms:'전체',answer:'공통 난방'},{id:'2',title:'난방',rooms:'401',answer:'  '}]};
assert(!buildRequest(blankJob).input[1].content[0].text.includes('공통 난방'));
assert.equal(validateAnswer({response_type:'new_question',acknowledgment_of:[],reply:'직원에게 문의해주세요.',disposition:'handoff',reason:'미등록',parts:[{question:'미등록',sources:[],needs_human:true}]},blankJob).reply,'');
assert.equal(validateAnswer({response_type:'new_question',acknowledgment_of:[],reply:'',disposition:'handoff',reason:'공란',parts:[{question:'난방',sources:[],needs_human:true}]},blankJob).reply,'');
assert.throws(()=>validateAnswer({...answer,parts:[{question:'난방',sources:['2'],needs_human:false}]},blankJob),/invalid_source/);

t=setup({contractValid:false});await t.run();assert.equal(t.settled.disposition,'handoff');assert.equal(t.settled.reply,'');assert.match(t.settled.reason,/대화 맥락/);console.log('PASS failed conversation review cannot send an AI reply');
