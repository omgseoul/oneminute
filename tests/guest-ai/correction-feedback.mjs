import assert from 'node:assert/strict';
import {buildRequest,validateAnswer} from '../../supabase/functions/guest-ai/handler.mjs';
import {buildResponseReview,checkReplyLanguage} from '../../supabase/functions/guest-ai/language-check.mjs';
import {runManualTest} from '../../supabase/functions/guest-ai/manual-test.mjs';
import {draftFailureReason} from '../../supabase/functions/beds24/handler.mjs';
const job={data:[{id:'storage',title:'Storage',answer:'Same-day storage in hallway cabinets. Keep valuables with you.'}],history:[{role:'assistant',content:'You can leave luggage before check-in or after checkout in the hallway cabinets. Keep valuables with you.'},{role:'user',content:'Do you have a hair dryer?'},{role:'assistant',content:'Each room has a hair dryer.'},{role:'user',content:'Can I leave luggage after checkout? My flight is at 7 pm.'}]};
const candidate={response_type:'followup',acknowledgment_of:[],disposition:'answer',alert_kind:'none',reason:'당일 보관',reply:'Yes, leave it in the hallway cabinets. Keep valuables with you.',parts:[{question:'Storage after checkout?',sources:['storage'],needs_human:false}]};
const clean={...candidate,reply:'Yes, you can leave your luggage after checkout for the same day.'};
const reviewPayload=JSON.parse(buildResponseReview({...job,data:[...job.data,{id:'unrelated',answer:'unrelated private entry'}]},clean,validateAnswer(clean,job),'fixture').input[1].content);
assert.deepEqual(reviewPayload.grounding_data,[{id:'storage',title:'Storage',answer:job.data[0].answer}]);
assert(!JSON.stringify(reviewPayload).includes('unrelated private entry'),'review receives cited manual facts only');
const good={target_language:'en',matches:true,confident:true,response_contract_valid:true,no_repeated_guidance:true},repeated={...good,no_repeated_guidance:false,repeated_guidance:['in the hallway cabinets','Keep valuables with you.','not-in-candidate']};
const output=x=>Response.json({status:'completed',usage:{input_tokens:20,output_tokens:10},output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(x)}]}]});
const requests=[],reviews=[];let n=0;
const result=await checkReplyLanguage({parsed:candidate,job,key:'fixture',buildRequest,validateAnswer,onUsage:()=>{},onReview:x=>reviews.push(x),fetcher:async(_,options)=>{
 const request=JSON.parse(options.body);requests.push(request);
 if(n++===0)return output(repeated);
 if(request.text.format.name==='guest_reply'){
  const feedback=JSON.parse(request.input[1].content[1].text).correction_feedback;
  assert.equal(feedback.previous_reply,candidate.reply);
  assert.equal(feedback.response_contract_valid,true);
  assert.equal(feedback.no_repeated_guidance,false);assert.deepEqual(feedback.repeated_guidance,['in the hallway cabinets','Keep valuables with you.']);
  assert(request.input[0].content.includes('do not merely paraphrase'));
  return output(clean);
 }
 return output(good);
}});
assert.equal(result.validated.reply,clean.reply);assert.equal(requests.length,3);
assert.deepEqual(reviews.map(x=>x.no_repeated_guidance),[false,true]);
assert(!JSON.stringify(reviews).includes('valuables'),'verdict logs contain no guest-facing text');
assert.equal(job.correction_feedback,undefined,'retry metadata must not mutate the original job');
const failed=[];let calls=0;
await assert.rejects(()=>checkReplyLanguage({parsed:candidate,job,key:'fixture',buildRequest,validateAnswer,onUsage:()=>{},onReview:x=>failed.push(x),fetcher:async(_,options)=>{calls++;return output(JSON.parse(options.body).text.format.name==='guest_reply'?candidate:repeated);}}),{message:'reply_context_mismatch_repeated_guidance'});
assert.equal(calls,3,'one correction only');assert.equal(failed.length,2);
assert.match(draftFailureReason(Error('reply_context_mismatch_repeated_guidance'),'language_validation'),/재작성 답변에도 반복/);
// A correction cannot bypass existing source validation.
let index=0;
await assert.rejects(()=>checkReplyLanguage({parsed:candidate,job,key:'fixture',buildRequest,validateAnswer,onUsage:()=>{},fetcher:async()=>output(index++?{...clean,parts:[{question:'x',sources:['unregistered'],needs_human:false}]}:repeated)}),/invalid_source/);
// Existing manual-test workflow retains diagnostics without sending or creating tasks here.
let finished;const actions=[];
await runManualTest({id:'test',job,buildRequest,validateAnswer,rpc:async(name,args)=>{actions.push([name,args?.p_action]);if(name==='guest_ai_credentials')return {enabled:true,key:'fixture'};if(args.p_action==='attempt')return {start:true};finished=args.p_data.result;},fetcher:async(_,options)=>output(JSON.parse(options.body).text.format.name==='guest_reply'?candidate:repeated)});
assert.equal(finished.failure_code,'reply_context_mismatch_repeated_guidance');assert.equal(finished.review_diagnostics.length,2);assert.match(finished.error,/이전 안내가 반복/);
assert.deepEqual(actions,[['guest_ai_credentials',undefined],['guest_ai_manual_test','attempt'],['guest_ai_manual_test','finish']]);
// Contract repair receives bounded evidence from the current guest turn, not invented requests.
let contractCalls=0;const contractReviews=[];
const contractReview={...good,response_contract_valid:false,contract_issues:['unanswered_request','untrusted-code'],unanswered_requests:['Can I leave luggage after checkout?','invented request']};
await checkReplyLanguage({parsed:candidate,job,key:'fixture',buildRequest,validateAnswer,onUsage:()=>{},onReview:x=>contractReviews.push(x),fetcher:async(_,options)=>{
 const request=JSON.parse(options.body);
 if(contractCalls++===0)return output(contractReview);
 if(request.text.format.name==='guest_reply'){
  const feedback=JSON.parse(request.input[1].content[1].text).correction_feedback;
  assert.deepEqual(feedback.contract_issues,['unanswered_request']);
  assert.deepEqual(feedback.unanswered_requests,['Can I leave luggage after checkout?']);
  return output(clean);
 }
 return output(good);
}});
assert.deepEqual(contractReviews[0].contract_issues,['unanswered_request']);
assert(!JSON.stringify(contractReviews).includes('Can I leave'),'stored diagnostics retain codes, not request text');
console.log('PASS correction feedback: failed candidate and verdict reach retry, repetition still blocks, source validation remains enforced, bounded private diagnostics persist');
