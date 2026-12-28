import {dateKey,addDays,monthShift,calendarDays,itemsForDay,orderTasks} from './calendar-widget-model.mjs';
const $=id=>document.getElementById(id),desktop=window.OMSDesktop;
const query=new URLSearchParams(location.search),kind=query.get('kind')==='todo'?'todo':'calendar';
const rawWidgetId=query.get('widget')||'',widgetId=kind==='todo'&&/^(todo|todo-personal|todo-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.test(rawWidgetId)?rawWidgetId:'';
const initialScope=widgetId&&query.get('initial_scope')==='personal'?'personal':'business';
const fixedScope=!widgetId&&kind==='todo'&&['business','personal'].includes(query.get('scope'))?query.get('scope'):'';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const channel=new BroadcastChannel('oms-calendar-desktop-v1');
let session=null,identity='',sequence=0,busy=false,queued=false,focus=dateKey(),events=[],tasks=[],properties=[],hasData=false;
let lastDay='',lastUpdated=0;
const zone=()=>session?.timezone||'Asia/Seoul';
const sessionKey=s=>s?JSON.stringify([s.accessToken,s.sessionKind,s.ownerId,s.employeeId,s.propertyId]):'';
const legacyPrefKey=()=>`oms.windows.widget.v1:${kind}:${session?.sessionKind}:${session?.ownerId||session?.employeeId}`;
const prefKey=()=>legacyPrefKey()+(widgetId?`:instance:${widgetId}`:fixedScope?`:${fixedScope}`:'');
function savedPreferences(){const current=localStorage.getItem(prefKey());if(current)return current;if(widgetId==='todo-personal')return localStorage.getItem(legacyPrefKey()+':personal');if(widgetId==='todo')return localStorage.getItem(legacyPrefKey()+':business')||localStorage.getItem(legacyPrefKey());return fixedScope==='business'?localStorage.getItem(legacyPrefKey()):null;}
function save(){if(session)localStorage.setItem(prefKey(),JSON.stringify(Object.fromEntries(['scope','property','roles','view','eventsVisible','tasksVisible'].map(id=>[id,$(id).type==='checkbox'?$(id).checked:$(id).value]))));}
function restore(){for(const id of ['scope','property','roles','view'])$(id).selectedIndex=0;$('eventsVisible').checked=$('tasksVisible').checked=true;$('scope').value=initialScope;try{const v=JSON.parse(savedPreferences()||'{}');for(const [id,value] of Object.entries(v)){const el=$(id);if(!el||fixedScope&&id==='scope')continue;if(el.type==='checkbox'&&typeof value==='boolean')el.checked=value;else if([...el.options||[]].some(o=>o.value===value))el.value=value;}}catch{}if(fixedScope)$('scope').value=fixedScope;save();}
function notice(message,error=false){$('status').textContent=message;$('status').classList.toggle('error',error);}
function openPage(page,args={}){if(desktop)return desktop.openPage(page,args);const p=new URL(page==='todo'?'mission.html':'calendar.html',location.href);p.searchParams.set('app',page==='todo'?'calendar-todo':'calendar');for(const [k,v]of Object.entries(args))p.searchParams.set(k,v);window.open(p.href,'oms-calendar');}
function signedOut(){sequence++;session=null;identity='';hasData=false;events=[];tasks=[];$('days').replaceChildren();$('taskList').replaceChildren();$('content').hidden=true;$('emptyState').hidden=false;$('emptyText').textContent='앱에서 로그인하면 일정과 To do가 표시됩니다.';$('login').hidden=false;$('retry').hidden=true;notice('로그인 필요');}
async function rpc(name,args,token=session?.accessToken){const {data,error}=await window.omgSupabase.rpc(name,{p_access_token:token,...args});if(error||!data?.ok)throw Error(data?.message||error?.message||'연결을 확인하고 다시 시도해주세요.');return data;}
async function refresh(){
  if(busy){queued=true;return;}busy=true;const ticket=++sequence;
  const local=window.omgSession.get();if(!local?.accessToken){busy=false;signedOut();return;}
  const before=sessionKey(local),changed=before!==identity;
  if(changed){events=[];tasks=[];hasData=false;$('days').replaceChildren();$('taskList').replaceChildren();$('content').hidden=true;$('emptyState').hidden=false;$('emptyText').textContent='캘린더를 불러오고 있습니다.';}
  for(const id of ['refresh','scope','property','roles','view','previous','next','periodTitle'])$(id).disabled=true;
  try{
    const {data:verified,error}=await window.omgSupabase.rpc('get_app_session',{p_access_token:local.accessToken});
    if(ticket!==sequence||sessionKey(window.omgSession.get())!==before)return;
    if(!error&&verified?.code==='invalid_session'){window.omgSession.clear();signedOut();return;}
    if(error||!verified?.ok||!['owner','staff'].includes(verified.session_kind))throw Error('로그인 상태를 확인하지 못했습니다. 다시 시도해주세요.');
    session=window.omgSession.fromResponse(verified,local.accessToken);identity=before;
    const owner=session.sessionKind==='owner',today=dateKey(Date.now(),zone());
    if(fixedScope==='personal'&&!owner){events=[];tasks=[];hasData=false;$('taskList').replaceChildren();$('content').hidden=true;$('emptyState').hidden=false;$('emptyText').textContent='개인 To do는 관리자 계정에서 사용할 수 있습니다.';$('login').hidden=true;$('retry').hidden=true;notice('개인 To do 접근 권한 없음');return;}
    if(changed||lastDay&&today!==lastDay){focus=today;lastDay=today;}
    if(owner){const directory=await rpc('list_property_shares',{});properties=(directory.properties||[]).filter(p=>p.is_own||(p.permissions||[]).includes('missions'));}
    else properties=[{property_id:session.propertyId,property_name:session.propertyName}];
    if(ticket!==sequence||sessionKey(window.omgSession.get())!==before)return;
    const selected=$('property').value;
    $('property').replaceChildren(new Option('전체 지점',''),...properties.map(p=>new Option(p.property_name,p.property_id)));
    if(properties.some(p=>p.property_id===selected))$('property').value=selected;
    if(changed)restore();
    $('scope').hidden=!owner||!!fixedScope;$('roles').hidden=!owner||fixedScope==='personal';$('property').hidden=fixedScope==='personal';if(!owner)$('scope').value='business';
    const ids=$('property').value?[$('property').value]:properties.map(p=>p.property_id);
    const days=calendarDays(focus,$('view').value);
    // A two-day margin covers all property timezones and events spanning midnight.
    const from=addDays(days[0],-2)+'T00:00:00Z',to=addDays(days.at(-1),3)+'T00:00:00Z';
    const [board,missions,personal]=await Promise.all([
      kind==='todo'?{events:[]}:owner?rpc('list_shared_calendar_board',{p_property_ids:[...new Set([session.propertyId,...ids])],p_from:from,p_to:to}):rpc('calendar_event_action',{p_action:'list',p_event:{range_start:from,range_end:to}}),
      OMSMissionTasks.load(session,{isOwner:owner,propertyIds:owner?ids:undefined}),
      owner?OMSMissionTasks.privateAction(session,'list'):Promise.resolve({items:[]})
    ]);
    if(ticket!==sequence||sessionKey(window.omgSession.get())!==before)return;
    const selectedItems=(personal.items||[]).filter(i=>$('scope').value==='personal'||!i.property_id||ids.includes(i.property_id));
    events=[...(board.events||[]).filter(e=>!e.property_id||ids.includes(e.property_id)),...selectedItems.filter(i=>i.kind==='event')];
    tasks=OMSMissionTasks.pending([...(missions.missions||[]),...selectedItems.filter(i=>i.kind==='task')],owner?'':session.employeeId).filter(t=>!t.completed_at);
    if(!owner)events=OMSWorkerTasks.events(events,session.employeeId);
    if(owner){
      const scope=$('scope').value,roles=$('roles').value==='both'?['admin','staff']:[$('roles').value];
      tasks=OMSMissionTasks.filter(tasks,{taskScope:scope,roles});
      events=events.filter(e=>(e.task_scope==='personal'?'personal':'business')===scope&&(scope==='personal'||roles.includes('admin')&&(e.private_owner_id||e.owner_target)||roles.includes('staff')&&!e.private_owner_id&&(e.target_employee_ids||[]).length>0));
    }
    events=[...new Map(events.map(e=>[e.id,e])).values()];tasks=[...new Map(tasks.map(t=>[t.id,t])).values()];
    hasData=true;lastUpdated=Date.now();render();$('emptyState').hidden=true;$('content').hidden=false;
    notice(`${new Intl.DateTimeFormat('ko-KR',{timeZone:zone(),hour:'2-digit',minute:'2-digit'}).format(lastUpdated)} 갱신 · 1분마다 동기화`);
  }catch(error){if(ticket===sequence){notice((hasData?'이전 내역 표시 · ':'')+error.message,true);if(!hasData){$('emptyState').hidden=false;$('emptyText').textContent=error.message;$('retry').hidden=false;$('login').hidden=false;}}}
  finally{busy=false;for(const id of ['refresh','scope','property','roles','view','previous','next','periodTitle'])$(id).disabled=false;if(session)$('property').disabled=$('roles').disabled=$('scope').value==='personal';if(queued){queued=false;setTimeout(refresh,0);}}
}
function render(){
  const today=dateKey(Date.now(),zone());
  $('property').disabled=$('roles').disabled=$('scope').value==='personal';
  if(kind==='todo'){
    const rows=orderTasks(tasks,zone());
    $('taskList').innerHTML=rows.map(t=>{const section=OMSMissionTasks.section(t,{timezone:zone()}),late=section==='overdue';return `<article class="task-row" data-id="${esc(t.id)}"><button class="task-check" aria-label="${esc(t.title)} 완료" title="${t.photo_required?'사진을 첨부해 완료':'완료 처리'}"></button><button class="task-link"><span>${t.priority!=='normal'?'★ ':''}${esc(t.title)}</span><small>${esc(t.property_name||'')}${t.photo_required?' · 사진 필요':''}</small></button><span class="task-state${late?' late':''}">${({overdue:'지연',today:'오늘',this_week:'일주일',anytime:'예정'})[section]||''}</span></article>`;}).join('')||'<p class="empty">미완료 할 일이 없습니다.</p>';return;
  }
  const days=calendarDays(focus,$('view').value),month=$('view').value==='month';
  $('periodTitle').textContent=month?`${+focus.slice(0,4)}년 ${+focus.slice(5,7)}월`:`${+days[0].slice(5,7)}/${+days[0].slice(8)} – ${+days.at(-1).slice(5,7)}/${+days.at(-1).slice(8)}`;
  $('days').innerHTML=days.map(day=>{
    const all=itemsForDay($('eventsVisible').checked?events:[],$('tasksVisible').checked?tasks:[],day,zone(),today);
    return `<div class="day${month&&day.slice(0,7)!==focus.slice(0,7)?' outside':''}${day===today?' today':''}" data-date="${day}"><button class="date" aria-label="${day} 일정 열기">${+day.slice(8)}</button>${all.slice(0,2).map(i=>`<button class="event ${i.kind}" data-id="${esc(i.id)}" data-kind="${i.kind}" title="${esc(i.title)}">${esc(i.title)}</button>`).join('')}${all.length>2?`<span class="more">+${all.length-2}건</span>`:''}</div>`;
  }).join('');
}
function invalidate(){sequence++;hasData=false;events=[];tasks=[];$('days').replaceChildren();$('taskList').replaceChildren();if(!window.omgSession.get())signedOut();else{identity='';setTimeout(refresh,0);}}
async function complete(id,button){
  const item=tasks.find(t=>t.id===id);if(!item||!session)return;
  if(sessionKey(window.omgSession.get())!==identity){invalidate();return;}
  if(item.photo_required){openPage('todo',{task:id});return;}
  const token=session.accessToken;button.disabled=true;notice('완료 처리 중…');
  try{
    if(item.private_owner_id)await OMSMissionTasks.privateAction(session,'complete',{id,note:'PC 위젯에서 완료했습니다.',photo:''});
    else {const {data,error}=await window.omgSupabase.rpc('complete_mission',{p_access_token:token,p_mission_id:id,p_note:'PC 위젯에서 완료했습니다.',p_photo_data_url:''});if(error||!data?.ok&&data?.code!=='already_completed')throw Error(data?.message||error?.message||'완료하지 못했습니다.');}
    if(window.omgSession.get()?.accessToken!==token)return;
    tasks=tasks.filter(t=>t.id!==id);render();channel.postMessage('refresh');desktop?.refreshWidgets();await refresh();
  }catch(e){notice('완료되지 않았습니다. '+e.message,true);}finally{button.disabled=false;}
}
const widgetTitle=kind==='todo'?(fixedScope==='personal'?'개인 To do':fixedScope==='business'?'사업 To do':'To do'):'캘린더';
$('widgetTitle').textContent=widgetTitle;document.title=`OMS ${widgetTitle} 위젯`;if(fixedScope)$('scope').value=fixedScope;
$('calendarPanel').hidden=kind==='todo';$('todoPanel').hidden=kind!=='todo';$('addTask').hidden=kind!=='todo';
$('login').onclick=()=>openPage('calendar');$('retry').onclick=$('refresh').onclick=refresh;
$('openApp').onclick=()=>openPage(kind==='todo'?'todo':'calendar');$('addTask').onclick=()=>openPage('todo',{create:'1',task_scope:$('scope').value,...($('property').value?{task_property:$('property').value}:{})});
async function nativeState(){if(!desktop)return;try{const v=await desktop.info();$('pin').setAttribute('aria-pressed',String(v.pinned));$('desktopMode').hidden=!v.desktopSupported;$('desktopMode').disabled=!v.desktopAvailable;$('desktopMode').setAttribute('aria-pressed',String(!!v.desktop));}catch{}}
$('pin').onclick=async()=>{if(desktop){await desktop.command('toggle-pin');await nativeState();}};
$('desktopMode').onclick=async()=>{try{await desktop.command('toggle-desktop');await nativeState();}catch(e){notice(e.message,true);}};
$('closeWidget').onclick=()=>desktop?.command('close');if(!desktop){$('pin').hidden=$('closeWidget').hidden=true;}else nativeState();
$('previous').onclick=()=>{focus=$('view').value==='month'?monthShift(focus,-1):addDays(focus,-14);refresh();};$('next').onclick=()=>{focus=$('view').value==='month'?monthShift(focus,1):addDays(focus,14);refresh();};$('periodTitle').onclick=()=>{focus=dateKey(Date.now(),zone());refresh();};
for(const id of ['scope','property','roles','view'])$(id).onchange=()=>{save();refresh();};
for(const id of ['eventsVisible','tasksVisible'])$(id).onchange=()=>{save();render();};
$('days').onclick=e=>{const day=e.target.closest('[data-date]');if(!day)return;const item=e.target.closest('[data-kind]');if(item?.dataset.kind==='task')openPage('todo',{task:item.dataset.id});else openPage('calendar',{date:day.dataset.date});};
$('taskList').onclick=e=>{const row=e.target.closest('[data-id]');if(!row)return;if(e.target.closest('.task-check'))complete(row.dataset.id,e.target.closest('button'));else if(e.target.closest('.task-link'))openPage('todo',{task:row.dataset.id});};
window.addEventListener('storage',e=>{if(e.key===window.omgSession.key&&sessionKey(window.omgSession.get())!==identity)invalidate();});
window.addEventListener('omg:session-changed',()=>{if(sessionKey(window.omgSession.get())!==identity)invalidate();});
window.addEventListener('online',refresh);window.addEventListener('focus',refresh);channel.onmessage=()=>refresh();
desktop?.onRefresh(()=>{nativeState();refresh();});setInterval(()=>{if(!document.hidden)refresh();},60000);refresh();
