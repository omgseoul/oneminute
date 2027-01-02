import './rate-pilot.mjs';
import './rate-watch.mjs';
import test from 'node:test';import assert from 'node:assert/strict';
import {advisorSettings,buildAdvisorProposal,createRateAdvisor,advisorSummary,validateStrategy} from '../../supabase/functions/beds24/rate-advisor.mjs';
import {createRates} from '../../supabase/functions/beds24/rates.mjs';
import {today,iso,dayMs} from '../../rate-model.mjs';
const from=iso(Date.parse(today())+dayMs),strategy={summary:'내부 예약률 기반',bands:[0,1,2,3].map(band=>({band,target:70,discount:20,premium:30,weekend:0}))};
const room={id:1,name:'test'},row={room_id:1,date:from,booked:1,available:9,multiplier:100,prices:{price1:100000},updated_at:new Date().toISOString()};
const state=()=>({config:{mode:'recommend',roomIds:[1],seasons:[]},rooms:[room],days:[{...row}],history:[]});
const settings=()=>({from,to:from,roomIds:[1],goal:'balanced',min:70,max:250,maxStep:20,threshold:5,cooldownHours:24,floors:{},excluded:[]});
test('settings validate scope, periods and hard bounds',()=>{assert.equal(advisorSettings(settings(),[room]).goal,'balanced');for(const patch of [{roomIds:[2]},{min:0},{maxStep:999},{goal:'invented'},{floors:{1:-1}},{excluded:[{from:'bad',to:'bad'}]}])assert.throws(()=>advisorSettings({...settings(),...patch},[room]));});
test('proposal protects special dates, manual changes, limits, missing data and absolute floor',()=>{
 let s=state(),p=settings();const build=()=>buildAdvisorProposal(s,p,strategy)[0];assert.equal(build().status,'change');assert.equal(build().target,83);
 p.floors={1:90000};assert.equal(build().target,90);assert.equal(build().after_price,90000);
 s.config.seasons=[{from,to:from,multiplier:200,policy:'floor'}];s.days[0].multiplier=200;p.floors={};assert.equal(build().target,200);assert.equal(build().status,'protected');
 s.config.seasons[0].policy='fixed';assert.equal(build().status,'protected');
 s=state();s.days[0].multiplier=150;assert.match(build().reason,/수동/);
 s=state();p.maxStep=5;assert.equal(build().target,95);p.maxStep=20;
 s.days[0].available=null;assert.equal(build().status,'hold');s=state();s.days[0].closed=true;assert.equal(build().status,'protected');
 s=state();s.config.seasons=[{from,to:from}];assert.match(build().reason,/자동조정 제외 기간/);assert.equal(build().target,100);
 s.config.seasons[0].policy='flex';assert.equal(build().status,'protected');
 s=state();
 s.history=[{status:'applied',updated_at:new Date().toISOString(),detail:{selected_keys:['1:'+from]}}];assert.match(build().reason,/재조정/);
 s=state();p.floors={1:300000};assert.match(build().reason,/충돌/);
});
test('discount is anchored to base, never repeatedly compounded; unknown is not zero',()=>{const s=state(),p=settings(),first=buildAdvisorProposal(s,p,strategy)[0];s.days[0].multiplier=first.target;s.days[0].managed_multiplier=first.target;const second=buildAdvisorProposal(s,p,strategy)[0];assert.equal(second.target,first.target);assert.equal(second.status,'hold');s.days[0].available=null;assert.equal(advisorSummary(s,p).find(b=>b.days).occupancy,null);assert.throws(()=>validateStrategy({...strategy,bands:[strategy.bands[0]]}));});
test('real AI request sends only aggregate data, validates response and never writes prices',async()=>{let body;const s=state();s.days[0].guest_name='DO NOT SEND';const run=createRateAdvisor({rpc:async()=>({enabled:true,key:'secret'}),fetcher:async(url,r)=>{body=JSON.parse(r.body);assert.equal(url,'https://api.openai.com/v1/responses');return new Response(JSON.stringify({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(strategy)}]}],usage:{input_tokens:10,output_tokens:10}}));}});assert.equal((await run(s,settings())).summary,strategy.summary);assert(!JSON.stringify(body).includes('DO NOT SEND'));assert.equal(body.store,false);await assert.rejects(()=>createRateAdvisor({rpc:async()=>({enabled:false})})(s,settings()),/AI 연결/);});
test('propose is tenant-authenticated, saves settings and drafts only; AI failure releases request',async()=>{
 for(const fail of [false,true]){let s=state(),posts=0,ended=0,prepared;
 const rpc=async(name,a)=>{if(name==='rate_ai_control'){if(a.p_action==='end')ended++;if(a.p_action==='prepare'){prepared=a.p_data;return {id:'draft',detail:a.p_data.detail};}return {lease:'lease'};}if(a.p_action==='auth')return {key:'owner'};if(a.p_action==='get')return s;if(a.p_action==='save'){s.config=a.p_data.config;return {revision:1};}if(a.p_action==='prepare'){prepared=a.p_data;return {id:'draft',detail:a.p_data.detail};}return {};};
 const engine=createRates({rpc,api:async()=>{posts++;throw Error('Unexpected Beds24');},credentials:async()=>{throw Error('Unexpected credentials');},advisor:async()=>{if(fail)throw Error('AI fail');return strategy;}});
 if(fail)await assert.rejects(()=>engine.run('rates_propose',{property_id:'p',settings:settings(),revision:0},'owner'),/AI fail/);else{const v=await engine.run('rates_propose',{property_id:'p',settings:settings(),revision:0},'owner');assert.equal(v.count,1);assert.equal(prepared.kind,'ai');assert.equal(prepared.payload[0].calendar[0].multiplier,.83);}
 assert.equal(ended,1);assert.equal(posts,0);
 }
 let requests=0;const engine=createRates({rpc:async()=>{throw Error('auth');},advisor:async()=>{requests++;}});await assert.rejects(()=>engine.run('rates_propose',{settings:settings()},null),/auth/);assert.equal(requests,0);
});
test('AI apply requires server-selected keys and guards against changed base prices',async()=>{
 let writes=0,finished;const job={kind:'ai',id:'j',detail:{from,to:from,guards:[{roomId:1,calendar:[{from,to:from,price1:100000}]}]},previous:[{roomId:1,calendar:[{from,to:from,multiplier:1}]}],payload:[{roomId:1,calendar:[{from,to:from,multiplier:.9}]}]};
 const engine=createRates({rpc:async(name,a)=>{if(a.p_action==='auth')return {};if(a.p_action==='job')return job;if(name==='rate_ai_control'){assert.deepEqual(a.p_data.keys,['1:'+from]);return job;}if(a.p_action==='finish')finished=a.p_data;return {};},credentials:async()=>({beds_property_id:1,secret:{token:'t'}}),api:async(path,h,body)=>{if(body){writes++;return [{success:true}];}return {data:[{roomId:1,calendar:[{from,to:from,multiplier:1,price1:50000}]}]};}});
 await assert.rejects(()=>engine.run('rates_apply',{property_id:'p',id:'j'},'t'),/선택/);await engine.run('rates_apply',{property_id:'p',id:'j',keys:['1:'+from]},'t');assert.equal(writes,0);assert.equal(finished.status,'conflict');
});
