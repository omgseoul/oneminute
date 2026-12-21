import assert from 'node:assert/strict';
import {checkReplyLanguage} from '../../supabase/functions/guest-ai/language-check.mjs';
import {buildRequest,validateAnswer,MODEL} from '../../supabase/functions/guest-ai/handler.mjs';
import {reviewReply,buildReplyReview,staffReason} from '../../supabase/functions/guest-ai/reply-review.mjs';
const job={data:[{id:'1',title:'Luggage',answer:'Same-day luggage storage until 2pm in lobby.'}],history:[{role:'user',content:'Hello, could I store my luggage after checkout until 2pm?'}]};
const value=reply=>({response_type:'new_question',acknowledgment_of:[],reply,disposition:'answer',reason:'짐 보관 안내',parts:[{question:'Luggage?',sources:['1'],needs_human:false}]});
const ko=value('체크아웃 후 짐은 당일 보관할 수 있습니다.'),en=value('Yes, you can leave your luggage in the lobby until 2pm.');
const output=value=>Response.json({id:'test',status:'completed',usage:{input_tokens:100,output_tokens:20},output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(value)}]}]});
async function check(sequence,parsed=ko,customJob=job){const requests=[],usage=[];const result=await checkReplyLanguage({parsed,job:customJob,key:'test',buildRequest,validateAnswer,onUsage:(u,e)=>usage.push([u,e]),fetcher:async(_,options)=>{const body=JSON.parse(options.body);requests.push(body);const next=sequence.shift();if(next instanceof Error)throw next;return output(next);}});return{result,requests,usage};}
const bad={response_contract_valid:true,no_repeated_guidance:true,target_language:'en',matches:false,confident:true},good={...bad,matches:true};
let t=await check([bad,en,good]);assert.equal(t.result.validated.reply,en.reply);assert.equal(t.requests.length,3);assert.equal(t.usage.length,3);assert(t.requests[1].input[0].content.includes('Verified target language for the guest-facing reply: en'));
await assert.rejects(()=>check([bad,ko,bad]),/reply_language_mismatch/);
// Even if the reviewer mistakenly says English matches, clear Hangul leakage is blocked.
await assert.rejects(()=>check([good,ko,good]),/reply_language_mismatch/);
await assert.rejects(()=>check([{...good,confident:false}]),/reply_language_unknown/);
await assert.rejects(()=>check([new Error('timeout')]),/timeout/);
t=await check([{response_contract_valid:true,no_repeated_guidance:true,target_language:'ko',matches:true,confident:true}],ko,{...job,history:[{role:'user',content:'Please reply in Korean. Can I leave my luggage?'}]});assert.equal(t.result.validated.reply,ko.reply);
t=await check([{response_contract_valid:true,no_repeated_guidance:true,target_language:'fr',matches:false,confident:true},value('Oui, vous pouvez laisser vos bagages dans le hall jusqu’à 14 h.'),{response_contract_valid:true,no_repeated_guidance:true,target_language:'fr',matches:true,confident:true}],en,{...job,history:[{role:'user',content:'Puis-je laisser mes bagages après le départ ?'}]});assert.equal(t.result.validated.reply_language,'fr');
await assert.rejects(()=>check([bad,{...en,parts:[{question:'x',sources:['other'],needs_human:false}]}]),/invalid_source/);
t=await check([],{...ko,disposition:'handoff',reply:''});assert.equal(t.requests.length,0);
// Reviewer never sends messages, even after classifying a real answer as sufficient.
for(const verdict of [{needs_reply:true,confident:true,reason:'확인 중이라는 안내만 있음'},{needs_reply:false,confident:true,reason:'질문에 답변 완료'},{needs_reply:false,confident:false,reason:'확인 불가'}]){
 let finished;const calls=[];await reviewReply({job:{id:'review',history:[{role:'guest',content:'Where?'},{role:'host',content:'Checking'}]},model:MODEL,rpc:async(name,args)=>{calls.push(name);if(name==='guest_ai_credentials')return {enabled:true,key:'test'};finished=args.p_result;},fetcher:async()=>output(verdict)});
 assert.deepEqual(calls,['guest_ai_credentials','guest_reply_review_finish']);assert.equal(finished.needs_reply,verdict.confident?verdict.needs_reply:true);assert.equal(finished.input_tokens,100);
}
const request=buildReplyReview([],MODEL);assert(request.input[0].content.includes('wrong-language'));assert(request.input[0].content.includes('holding message'));assert.equal(request.store,false);
console.log('language/completion review: wrong-language correction, blocked sends, explicit preference, grounding, accounting and conservative classification passed');

assert.equal(staffReason('回答済みです。',false),'질문에 대한 답변이 완료되었습니다.');assert.equal(staffReason('직원 확인 필요',true),'직원 확인 필요');
