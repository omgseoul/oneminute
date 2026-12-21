import assert from 'node:assert/strict';
import {buildRequest,validateAnswer,FORMAT} from '../../supabase/functions/guest-ai/handler.mjs';
import {checkReplyLanguage,buildResponseReview} from '../../supabase/functions/guest-ai/language-check.mjs';
import {cases} from './conversation-cases.mjs';
const job={data:[{id:'11',title:'짐 보관',answer:'Leave luggage under the table behind the curtain until 5pm.'}],history:cases[0].history};
const ack={response_type:'acknowledgment',acknowledgment_of:[1,3],reply:'Sounds good, thank you!',disposition:'answer',alert_kind:'none',reason:'기존 안내 확인',parts:[{question:'이미 안내한 짐 보관 계획을 확인함',sources:['service:courtesy'],needs_human:false}]};
const factual={...ack,response_type:'followup',acknowledgment_of:[],reply:'Under the table behind the curtain.',parts:[{question:'Where again?',sources:['11'],needs_human:false}]};
const request=buildRequest(job);
assert(request.text.format.schema.required.includes('response_type'));
assert(request.text.format.schema.required.includes('acknowledgment_of'));
const sourceIds=request.text.format.schema.properties.parts.items.properties.sources.items.enum;
assert(sourceIds.includes('11')&&sourceIds.includes('service:courtesy'));
assert(!sourceIds.includes('3'),'conversation indexes cannot be emitted as manual source IDs');
assert.equal(FORMAT.schema.properties.parts.items.properties.sources.items.enum,undefined,'per-property source schema never mutates shared format');
assert.equal(validateAnswer(ack,job).response_type,'acknowledgment');
for(const value of [{...ack,response_type:undefined},{...ack,acknowledgment_of:[0]},{...ack,acknowledgment_of:[100]},{...ack,acknowledgment_of:[1,1]},{...factual,acknowledgment_of:[1]}])assert.throws(()=>validateAnswer(value,job),/invalid_(response_type|acknowledgment_reference)/);
for(const value of [{...ack,reply:'Yes, until 5pm.'},{...ack,reply:'Sounds good! Thank you. Goodbye!'},{...ack,parts:factual.parts},{...ack,disposition:'handoff'},{...ack,reply:'a'.repeat(161)}])assert.throws(()=>validateAnswer(value,job),/invalid_acknowledgment_reply/);
assert.equal(validateAnswer({...ack,reply:'네, 알겠습니다!'},job).reply,'네, 알겠습니다!');
const good={target_language:'en',matches:true,confident:true,response_contract_valid:true,no_repeated_guidance:true};
const response=value=>Response.json({status:'completed',usage:{input_tokens:100,output_tokens:25},output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(value)}]}]});
async function run(initial,sequence,customJob=job){const requests=[],usage=[];const result=await checkReplyLanguage({parsed:initial,job:customJob,key:'fixture',buildRequest,validateAnswer,onUsage:(u,e)=>usage.push([u,e]),fetcher:async(_,options)=>{requests.push(JSON.parse(options.body));assert(sequence.length,'bounded model calls');return response(sequence.shift());}});return {result,requests,usage};}
// A model that incorrectly converts a confirmation into a fresh question must be corrected.
let t=await run({...factual,reply:'You can store your luggage under the table behind the curtain.'},[{...good,response_contract_valid:false,no_repeated_guidance:false},ack,good]);
assert.equal(t.result.validated.reply,ack.reply);assert.equal(t.requests.length,3);assert(t.requests[1].input[0].content.includes('REGENERATE:'));assert.equal(t.result.validated.conversation_checked,true);
// A short policy restatement can pass length checks; semantic review must still reject it.
t=await run({...ack,reply:'Please keep valuables with you.'},[{...good,no_repeated_guidance:false},ack,good]);assert.equal(t.result.validated.reply,ack.reply);
t=await run({...ack,reply:'Sounds good! Keep your valuables with you.'},[{...good,no_repeated_guidance:false},ack,good]);assert.equal(t.result.validated.reply,ack.reply);
// Hard contract violations are regenerated before any send; no blanket string truncation.
t=await run({...ack,reply:'Yes, until 5pm. Keep valuables with you.'},[ack,good]);assert.equal(t.result.validated.reply,ack.reply);assert.equal(t.requests.length,2);
await assert.rejects(()=>run(factual,[{...good,no_repeated_guidance:false},factual,{...good,no_repeated_guidance:false}]),/reply_context_mismatch/);
await assert.rejects(()=>run(ack,[{target_language:'en',matches:true,confident:true}]),/reply_context_unknown/);
t=await run(ack,[good]);assert.equal(t.requests.length,1,'valid reply reuses the existing single language check');
const handoff={...factual,disposition:'handoff',reply:'',parts:[{question:'Luggage confirmation',sources:[],needs_human:true}]};
t=await run(handoff,[{...good,response_contract_valid:false},ack,good]);assert.equal(t.result.validated.reply,ack.reply,'unnecessary staff handoff for an agreed plan is corrected');
t=await run(handoff,[good],{...job,history:cases.find(c=>c.id==='new-time-question').history});assert.equal(t.result.validated.disposition,'handoff','changed conditions still reach staff');
const review=buildResponseReview(job,ack,validateAnswer(ack,job),request.model);
assert.deepEqual(JSON.parse(review.input[1].content).conversation.map(({index,...message})=>message),job.history,'review receives intervening messages and earlier answers');
const whereJob={...job,history:cases.find(c=>c.id==='location-again').history};
t=await run(factual,[good],whereJob);assert.equal(t.result.validated.reply,factual.reply,'explicit repetition remains allowed');
console.log('PASS conversation contract: evidence indexes, short acknowledgment, repeated-policy rejection, correction retry, fail-closed review, explicit questions and unchanged normal call count');

const inputs=JSON.parse(buildRequest({...job,history:cases.find(c=>c.id==='unanswered-question-then-thanks').history}).input[1].content[1].text);assert.equal(inputs.current_guest_turn.length,2);assert.equal(inputs.has_prior_host_answer,false);assert.deepEqual(inputs.prior_host_indexes,[]);assert.equal(validateAnswer({...ack,reply:'承知しました。ありがとうございます！'},job).disposition,'answer');assert.throws(()=>validateAnswer({...ack,reply:'承知しました。ありがとうございます！さようなら。'},job),/invalid_acknowledgment_reply/);
