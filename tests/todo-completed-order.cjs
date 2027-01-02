const fs=require('node:fs'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
const html=fs.readFileSync('mission.html','utf8'),dom=new JSDOM(html,{url:'https://oms.test/mission.html',runScripts:'outside-only'}),w=dom.window;
w.setInterval=()=>0;
for(const file of ['worker-tasks.js','property-selector.js','select-picker.js'])w.eval(fs.readFileSync(file,'utf8'));
const script=[...w.document.scripts].findLast(s=>!s.src).textContent.split('(async()=>{window.omgWorkConfig')[0];
w.eval(script+`;window.run=code=>eval(code);session={employeeId:'a',employeeName:'직원 A',propertyId:'home',timezone:'Asia/Seoul'};config={employees:[]};isOwner=true;`);
const run=code=>w.run(code),titles=()=>[...w.document.querySelectorAll('#section-completed h3')].map(n=>n.textContent);
const rows=[
 {id:'unknown',title:'완료시각 없음',created_at:'2030-01-01',owner_completed_at:'invalid'},
 {id:'old',title:'오래된 완료',created_at:'2026-12-03T23:00:00+09:00',owner_completed_at:'2026-12-03T10:00:00+09:00'},
 {id:'new',title:'방금 완료',created_at:'2020-01-01',owner_completed_at:'2026-12-03T22:00:00+09:00',private_owner_id:'owner'},
 {id:'staff',title:'직원 완료',created_at:'2026-01-01',completion_mode:'all',target_count:2,completed_count:2,completion_employee_ids:['a','b'],completions:[{employee_id:'a',completed_at:'2026-12-03T11:00:00+09:00'},{employee_id:'b',completed_at:'2026-12-03T21:00:00+09:00'}]},
 {id:'pending',title:'미완료',timing:'today',target_count:1,completed_count:0}
].map(x=>({active:true,task_scope:'business',priority:'normal',...x}));
run(`missions=${JSON.stringify(rows)};render();`);
assert.deepEqual(titles(),['방금 완료','직원 완료'],'collapsed list shows newest two, irrespective of creation/order');
assert.equal(w.document.querySelector('#sumDone').textContent,'4');
assert.match(w.document.querySelector('#section-completed .mission-due').textContent,/^완료 /);
assert.equal(w.document.querySelector('#section-today h3').textContent,'미완료');
run('expanded.completed=true;render();');assert.deepEqual(titles(),['방금 완료','직원 완료','오래된 완료','완료시각 없음']);
run(`missions.find(x=>x.id==='old').owner_completed_at='2026-12-03T23:00:00+09:00';render();`);assert.equal(titles()[0],'오래된 완료','refetched completion jumps to top');
run(`workerFilterControl={value:()=>"a"};`);
assert.equal(run(`completionTimestamp(${JSON.stringify(rows[3])})`),Date.parse('2026-12-03T11:00:00+09:00'),'selected worker uses own completion');
assert.equal(run(`completionTimestamp(${JSON.stringify({...rows[3],completion_mode:'any'})})`),Date.parse('2026-12-03T21:00:00+09:00'),'shared any-mode includes actual completers');
run(`workerFilterControl=null;isOwner=false;`);
assert.equal(run(`completionTimestamp({completed_at:'2026-12-03T12:00:00Z'})`),Date.parse('2026-12-03T12:00:00Z'),'staff endpoint timestamp fallback');
run(`isOwner=true;todoScope='personal';missions=${JSON.stringify(rows.filter(x=>x.owner_completed_at).map(x=>({...x,task_scope:'personal',private_owner_id:'owner'})))};render();`);
assert.deepEqual(titles(),['방금 완료','오래된 완료','완료시각 없음'],'personal list sorted too');
assert.equal(run(`completionTimestamp({owner_completed_at:'2026-12-03T10:00:00Z',completions:[{completed_at:'2026-12-03T23:00:00Z'}]})`),Date.parse('2026-12-03T10:00:00Z'),'owner completion takes precedence');
assert.equal(run(`completionTimestamp({completed_at:'not-a-date'})`),0);
assert(run(`compareCompleted({id:'b'},{id:'a'})`)>0,'missing timestamps have deterministic tie break');
dom.window.close();
const history=new JSDOM(html,{url:'https://oms.test/mission.html?app=todo&task_view=completed&task_scope=personal',runScripts:'outside-only'}),h=history.window;
h.setInterval=()=>0;h.OMSWidgetNavigation={completedOnly:true};
for(const file of ['worker-tasks.js','property-selector.js','select-picker.js'])h.eval(fs.readFileSync(file,'utf8'));
h.eval(script+`;window.run=code=>eval(code);session={ownerId:'owner',propertyId:'home'};config={employees:[]};isOwner=true;todoScope='personal';`);
h.run(`missions=${JSON.stringify(rows.map(x=>({...x,task_scope:'personal',private_owner_id:'owner'})).concat([{id:'business',title:'사업 완료',task_scope:'business',owner_completed_at:'2026-12-04'}]))};render();`);
assert.equal(h.document.querySelectorAll('#sections .section').length,1,'dedicated screen shows only completions');
assert.equal(h.document.querySelectorAll('#section-completed .mission').length,4,'all recent and older completions visible');
assert(!h.document.querySelector('#sections .toggle'),'history is not collapsed');
assert(!h.document.querySelector('#section-today'),'no active sections');
h.history.replaceState(null,'','?app=todo&task_view=completed&task_property=all');
h.run(`window.restored=[];restoreTaskProperty({properties:[{property_id:'a'},{property_id:'b'}],setSelectedIds:(ids,notify)=>{window.restored=ids;window.notified=notify;}});`);
assert.deepEqual(Array.from(h.restored),['a','b'],'all branches overrides a previous single-branch selection');assert.equal(h.notified,false);
h.history.replaceState(null,'','?app=todo&task_view=completed&task_property=b');
h.run(`restoreTaskProperty({properties:[{property_id:'a'},{property_id:'b'}],setSelectedIds:ids=>window.restored=ids});`);assert.deepEqual(Array.from(h.restored),['b']);
h.run('missions=[];render();');assert.match(h.document.querySelector('#sections .empty').textContent,/완료된 할 일이 없습니다/);
h.close();console.log('PASS completed latest-first, compact/expanded rendering, completion reload, personal/business, employee filtering, timestamps and missing-date fallback');
