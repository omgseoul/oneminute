const fs=require('node:fs'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
const dom=new JSDOM('',{runScripts:'outside-only'}),w=dom.window;w.eval(fs.readFileSync('worker-tasks.js','utf8'));
const sample=[{id:'legacy',private_owner_id:'a',property_id:'home'},{id:'personal',private_owner_id:'a',task_scope:'personal',property_id:'other'},{id:'staff',property_id:'other'},{id:'archived',private_owner_id:'a',task_scope:'personal',active:false}];
assert.deepEqual([...w.OMSMissionTasks.filter(sample,{taskScope:'personal',roles:[]})].map(x=>x.id),['personal']);
assert.deepEqual([...w.OMSMissionTasks.filter(sample,{roles:['admin']})].map(x=>x.id),['legacy']);
assert.deepEqual([...w.OMSMissionTasks.filter(sample,{roles:['staff']})].map(x=>x.id),['staff']);
assert.equal(w.OMSMissionTasks.filter(sample,{roles:[]}).length,0);
const calls=[];w.omgSupabase={rpc:async(name,args)=>{calls.push([name,args]);return{data:name==='list_shared_missions'?{ok:true,missions:sample.filter(x=>!x.private_owner_id),employees:[]}:{ok:true,items:sample.filter(x=>x.private_owner_id).map(x=>({...x,kind:'task'}))}};}};
(async()=>{const result=await w.OMSMissionTasks.load({sessionKind:'owner',propertyId:'home',accessToken:'fixture'},{propertyIds:['other'],includePrivate:true});assert.deepEqual([...calls[0][1].p_property_ids],['home','other']);assert.deepEqual([...result.missions].map(x=>x.id),['staff','personal']);dom.window.close();console.log('PASS personal independence, role combinations, archived exclusion, authorized branch request');})().catch(e=>{console.error(e);process.exitCode=1});
