(()=>{
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const controllers=new WeakMap();
 function mount(root,{read,write,editable=false}){
  if(controllers.has(root))return controllers.get(root);
  let state=null,busy=false,loading=false,timer=null,pollUntil=0,error='',draft={early:0,late:0},dirty={early:false,late:false};
  const visible=()=>root.isConnected&&(!root.closest('details')||root.closest('details').open)&&!document.hidden;
  const date=v=>{if(!v)return '미설정';try{return new Intl.DateTimeFormat('ko-KR',{timeZone:state?.timezone||'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(v));}catch{return '확인 필요';}};
  function paint(){
   const l=state?.lock||{},ai=state?.ai||{},pending=['working','waiting'].includes(l.status),status=({done:'적용 완료',working:'적용 중',waiting:'적용 대기',failed:'적용 실패',revoked:'사용 종료'})[l.status]||'발급 전';
   root.innerHTML=`<div class="booking-lock-info"><div class="booking-lock-title"><strong>도어락 시간</strong><span>${state?(l.available||l.start?esc(status):'연동 안 됨'):(error?'조회 실패':'확인 중')}</span><button type="button" data-control-refresh aria-label="도어락 정보 새로고침" ${busy||loading?'disabled':''}>↻</button></div><div class="booking-lock-times"><span>시작 <b>${state?esc(date(l.start)):'—'}</b></span><span>종료 <b>${state?esc(date(l.end)):'—'}</b></span></div>${pending||l.status==='failed'?`<p class="booking-lock-pending">${l.status==='failed'?'요청 시간 · 적용 실패':'요청 시간 · 도어락 확인 전'}<br>${esc(date(l.requested_start))} → ${esc(date(l.requested_end))}</p>`:''}${l.error?`<p class="booking-control-error">${esc(l.error)}</p>`:''}</div>`
    +(editable?`<div class="booking-control-row booking-ai-row"><strong>AI 대화 기능</strong><button type="button" data-ai-toggle class="booking-ai-toggle ${ai.enabled?'is-on':''}" aria-pressed="${!!ai.enabled}" ${!state||busy?'disabled':''}>${state?(ai.enabled?'ON':'OFF'):(error?'확인 불가':'확인 중')}</button></div><p class="booking-controls-hint">${!state?(error?'설정을 불러오지 못했습니다. 새로고침 후 확인해주세요.':'설정 확인 중'):ai.enabled?(ai.channel_enabled?'ON 이후 새 메시지만 자동답변합니다.':'지점 AI 자동답변이 꺼져 있습니다.'):'이 대화의 AI 자동답변을 멈췄습니다.'}</p>`
     +['early','late'].map(kind=>`<div class="booking-control-row booking-hours-row" data-hours="${kind}"><strong>${kind==='early'?'Early check-in':'Late check-out'}</strong><div class="booking-hour-stepper"><button type="button" data-step="1" aria-label="${kind==='early'?'얼리 체크인':'레이트 체크아웃'} 1시간 추가" ${!l.can_edit||busy||draft[kind]>=720?'disabled':''}>+</button><output aria-live="polite">${draft[kind]}<small>시간</small></output><button type="button" data-step="-1" aria-label="${kind==='early'?'얼리 체크인':'레이트 체크아웃'} 1시간 감소" ${!l.can_edit||busy||draft[kind]<=0?'disabled':''}>−</button></div><button type="button" data-apply="${kind}" ${!l.can_edit||busy?'disabled':''}>적용</button></div>`).join('')
     +`<p class="booking-controls-hint">${esc(l.reason||'기본 시간에서 얼리는 앞당기고, 레이트는 늦춥니다. 0시간 적용 시 기본 시간으로 돌아갑니다.')}</p>`:'')
    +`<p class="booking-control-error" role="status">${esc(error)}</p>`;
   root.querySelector('[data-control-refresh]').onclick=()=>refresh(true);
   root.querySelector('[data-ai-toggle]')?.addEventListener('click',()=>apply('ai',{enabled:!state.ai.enabled}));
   root.querySelectorAll('[data-step]').forEach(button=>button.onclick=()=>{const kind=button.closest('[data-hours]').dataset.hours;draft[kind]=Math.max(0,Math.min(720,draft[kind]+Number(button.dataset.step)));dirty[kind]=true;paint();});
   root.querySelectorAll('[data-apply]').forEach(button=>button.onclick=()=>apply(button.dataset.apply,{hours:draft[button.dataset.apply],revision:state.lock.revision}));
  }
  function accept(value){if(!value?.ok||!value.lock||!value.ai)throw Error('예약별 설정을 불러오지 못했습니다.');state=value;for(const kind of ['early','late'])if(!dirty[kind])draft[kind]=Number(state.lock[kind+'_hours']||0);}
  function schedule(){clearTimeout(timer);if(visible()&&Date.now()<pollUntil&&['waiting','working'].includes(state?.lock?.status))timer=setTimeout(()=>{if(visible())refresh();},3000);}
  async function refresh(manual=false){if(loading||busy||!root.isConnected)return;loading=true;if(manual){error='';pollUntil=Date.now()+120000;}try{accept(await read());error='';}catch(e){error=e.message||'설정을 확인하지 못했습니다.';}finally{loading=false;paint();schedule();}}
  async function apply(action,data){if(busy||!state)return;busy=true;error='';paint();try{accept(await write(action,data));if(action==='early'||action==='late'){dirty[action]=false;draft[action]=state.lock[action+'_hours'];pollUntil=Date.now()+120000;}}catch(e){error=e.message||'적용하지 못했습니다.';}finally{busy=false;paint();schedule();}}
  const api={refresh:()=>refresh(true),destroy:()=>clearTimeout(timer)};controllers.set(root,api);paint();refresh(true);return api;
 }
 window.OMSBookingControls={mount};
})();
