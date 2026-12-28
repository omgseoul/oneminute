const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..');
const P='11111111-1111-4111-8111-111111111111',O='22222222-2222-4222-8222-222222222222',T='33333333-3333-4333-8333-333333333333';
const ids=['44444444-4444-4444-8444-444444444444','55555555-5555-4555-8555-555555555555','66666666-6666-4666-8666-666666666666'];
const privateId='77777777-7777-4777-8777-777777777777';
const fakeSession={accessToken:T,sessionKind:'owner',ownerId:O,propertyId:P,timezone:'Asia/Seoul'};
const bridge=`window.omgSession={key:'omg_work_session',get:()=>JSON.parse(localStorage.getItem('omg_work_session')||'null'),clear(){localStorage.removeItem(this.key);dispatchEvent(new Event('omg:session-changed'))},fromResponse(d,t){return {...d,accessToken:t,sessionKind:d.session_kind,ownerId:d.owner_id,employeeId:d.employee_id,propertyId:d.property_id,propertyName:'테스트 지점'}}};window.omgSupabase={rpc:async(name,args)=>{try{const r=await fetch('/__rpc__/'+name,{method:'POST',body:JSON.stringify(args)});return {data:await r.json()}}catch(e){return {error:{message:'테스트 연결 실패'}}}}};`;
async function fixture(){
  const state={completed:[],privateCompleted:[],calls:[],failComplete:false,offline:false,delay:0};
  const server=http.createServer(async(req,res)=>{
    const url=new URL(req.url,'http://localhost');
    if(url.pathname.startsWith('/__rpc__/')){
      let body='';for await(const part of req)body+=part;const args=JSON.parse(body),name=url.pathname.split('/').at(-1);state.calls.push({name,args});
      if(state.offline){res.destroy();return;}
      if(state.delay)await new Promise(r=>setTimeout(r,state.delay));
      let data={ok:true};
      if(name==='get_app_session')data={ok:true,session_kind:args.p_access_token===T?'owner':'staff',owner_id:O,employee_id:ids[2],property_id:P,timezone:'Asia/Seoul',status:'working'};
      if(name==='list_property_shares')data.properties=[{property_id:P,property_name:'테스트 지점',is_own:true},{property_id:'no-access',property_name:'비공개 지점',permissions:[]}];
      if(name==='list_shared_calendar_board'||name==='calendar_event_action')data.events=[{id:'event',title:'<img src=x onerror=alert(1)> 일정',start_at:new Date().toISOString(),end_at:new Date(Date.now()+3600000).toISOString(),property_id:P,owner_target:true,target_employee_ids:[ids[2]]}];
      if(['list_shared_missions','list_missions'].includes(name))data.missions=ids.slice(0,2).filter(id=>!state.completed.includes(id)).map((id,i)=>({id,title:id===ids[1]?'사진 필요한 업무':'위젯 완료 테스트',property_id:P,property_name:'테스트 지점',task_scope:'business',priority:'normal',active:true,timing:'today',photo_required:id===ids[1],target_employee_ids:[ids[2]],target_count:1,completed_count:0}));
      if(name==='calendar_private_items_action'){data.items=state.privateCompleted.includes(privateId)?[]:[{id:privateId,title:'개인 일정 준비',kind:'task',task_scope:'personal',private_owner_id:O,active:true,priority:'normal',timing:'today',property_id:P}];if(args.p_action==='complete'){if(state.failComplete)data={ok:false,message:'테스트 완료 실패'};else state.privateCompleted.push(args.p_item.id);}}
      if(name==='complete_mission'){if(state.failComplete)data={ok:false,message:'테스트 완료 실패'};else state.completed.push(args.p_mission_id);}
      res.setHeader('Content-Type','application/json');res.end(JSON.stringify(data));return;
    }
    if(['/calendar.html','/mission.html','/login.html'].includes(url.pathname)){
      res.setHeader('Content-Type','text/html');res.end(`<!doctype html><html><head><meta charset="utf-8"></head><body><h1>기존 OMS 캘린더</h1><button id="login">로그인</button><button id="logout">로그아웃</button><script>${bridge}document.getElementById('login').onclick=()=>{localStorage.setItem('omg_work_session',JSON.stringify(${JSON.stringify(fakeSession)}));dispatchEvent(new Event('omg:session-changed'))};document.getElementById('logout').onclick=()=>omgSession.clear();</script><script src="/calendar-desktop.js"></script></body></html>`);return;
    }
    if(url.pathname==='/supabase-client.js'){res.setHeader('Content-Type','application/javascript');res.end(bridge);return;}
    if(['/supabase-config.js','/rpc-transport.js'].includes(url.pathname)){res.setHeader('Content-Type','application/javascript');res.end('');return;}
    const file=path.resolve(root,'.'+url.pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
    let content=fs.readFileSync(file);if(url.pathname==='/calendar-widget.html')content=Buffer.from(content.toString().replace('<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>','').replace('https://rfcozgyvupvachhhblzn.supabase.co','http://127.0.0.1:*'));
    res.setHeader('Content-Type',/\.m?js$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':file.endsWith('.svg')?'image/svg+xml':'text/html');res.end(content);
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));return {server,state,origin:'http://127.0.0.1:'+server.address().port,ids,privateId,fakeSession};
}
module.exports={fixture};
