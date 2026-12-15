(()=>{
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const controllers=new WeakMap();
 function mount(root,{read,write,watch,editable=false,detail={}}){
  if(controllers.has(root))return controllers.get(root);
  let state=null,busy=false,loading=false,timer=null,error='',draft={early:0,late:0},dirty={early:false,late:false},stopWatch=null,connected=false,attempts=0,watchRevision=null,deadline=0,destroyed=false,lastEvent=0;
  const visible=()=>!destroyed&&root.isConnected&&!root.closest('[hidden]')&&(!root.closest('details')||root.closest('details').open)&&!document.hidden;
  const pending=()=>['working','waiting'].includes(state?.lock?.status);
  const date=v=>{if(!v)return '미설정';try{return new Intl.DateTimeFormat('ko-KR',{timeZone:state?.timezone||'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(v));}catch{return '확인 필요';}};
  const icon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 10V7a4 4 0 0 1 8 0v3M6 10h12v11H6zM12 14v3"/></svg>';
  function recoveryMarkup(){
   const items=state?.message_recovery?.items||[];
   return items.map(item=>{
    const open=['open','planned'].includes(item.followup),queued=['waiting','preparing'].includes(item.status),sending=item.status==='sending';
    const status=!open?({external:'직접 전달 완료 · 자동 재발송 중지',ignored:'이번 안내 생략 · 자동 재발송 중지',sent:'비밀번호 안내 발송 완료'}[item.followup]||'처리 완료'):item.followup==='planned'?'직접 보낼 예정 · 자동 재발송 중지':sending?'발송 요청 중 · 결과 확인 중':queued?'재시도 준비 중 · 미해결 시 30분마다 재시도':item.status==='uncertain'?'발송 여부 확인 필요 · 자동 재발송 보류':item.auto_retry?'미해결 · 30분마다 자동 재시도':'자동 재시도 중지 · 발송 조건 확인 필요';
    if(!open)return `<div class="booking-recovery-complete" role="status">✓ ${esc(status)}</div>`;
    return `<section class="booking-recovery" aria-label="비밀번호 안내 실패 처리"><strong class="booking-recovery-title">ⓘ 비밀번호 안내 발송 실패</strong><small>${esc(status)}</small>${items.length>1?`<small>${esc(item.title)}</small>`:''}<div class="booking-recovery-actions">${[['external','직접 전달 완료'],['planned','직접 보낼 예정'],['retry','다시 시도'],['ignored','이번 안내 생략']].map(([action,label])=>`<button type="button" data-recovery="${action}" data-delivery="${esc(item.delivery_id)}" ${busy||sending||action==='retry'&&!item.can_retry?'disabled':''}>${label}</button>`).join('')}</div></section>`;
   }).join('');
  }
  function paint(){
   const l=state?.lock||{},ai=state?.ai||{},status=({done:'적용 완료',working:'적용 중',waiting:'적용 대기',failed:'적용 실패',revoked:'사용 종료'})[l.status]||'발급 전',sent=detail.pin_delivery?.state==='sent';
   root.innerHTML=`${editable?`<div class="booking-pin-band">${icon}<span>PIN</span><strong>${esc(detail.password||'확인 필요')}</strong>${sent?'<span class="booking-sent-chip">✓ 발송 완료</span>':''}</div>`:''}<div class="booking-lock-info"><div class="booking-lock-title"><strong>도어락 시간</strong><span class="booking-state">${state?(l.available||l.start?esc(status):'연동 안 됨'):(error?'조회 실패':'확인 중')}</span><button type="button" data-control-refresh aria-label="도어락 정보 새로고침" ${busy||loading?'disabled':''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5M6 7a7 7 0 0 1 12-1l2 6M18 17a7 7 0 0 1-12 1l-2-6"/></svg></button></div><div class="booking-lock-times"><span>유효 시작 <b>${state?esc(date(l.start)):'—'}</b></span><span>유효 종료 <b>${state?esc(date(l.end)):'—'}</b></span></div>${pending()||l.status==='failed'?`<p class="booking-lock-pending">${l.status==='failed'?'적용 실패 · 요청 시간':'반영 대기 · 요청 시간'} ${esc(date(l.requested_start))} → ${esc(date(l.requested_end))}</p>`:''}${l.error?`<p class="booking-control-error">${esc(l.error)}</p>`:''}</div>`
    +recoveryMarkup()
    +(editable?`<div class="booking-control-row booking-ai-row"><strong><span class="booking-spark">✧</span> AI 자동답변</strong><button type="button" data-help aria-label="AI와 도어락 시간 조절 도움말" aria-expanded="false" class="booking-help-button">?</button><div class="booking-ai-segments" role="group" aria-label="AI 자동답변">${[true,false].map(on=>`<button type="button" data-ai="${on}" aria-pressed="${!!state&&ai.enabled===on}" class="${state&&ai.enabled===on?'is-selected':''}" ${!state||busy?'disabled':''}>${on?'ON':'OFF'}</button>`).join('')}</div></div><p class="booking-help" hidden>AI를 켜면 그 이후 새 메시지만 자동답변합니다. 얼리는 기본 시작을 앞당기고, 레이트는 종료를 늦춥니다. 0시간 적용 시 기본 시간으로 돌아갑니다.</p>${!state||!ai.channel_enabled?`<p class="booking-controls-hint">${!state?(error?'설정 확인 불가':'설정 확인 중'):'지점 AI 자동답변이 꺼져 있습니다.'}</p>`:''}`
     +['early','late'].map(kind=>`<div class="booking-control-row booking-hours-row" data-hours="${kind}"><strong>${kind==='early'?'Early check-in':'Late check-out'}</strong><div class="booking-hour-stepper"><button type="button" data-step="1" aria-label="${kind==='early'?'얼리 체크인':'레이트 체크아웃'} 1시간 추가" ${!l.can_edit||busy||draft[kind]>=720?'disabled':''}>+</button><output aria-live="polite">${draft[kind]}<small>시간</small></output><button type="button" data-step="-1" aria-label="${kind==='early'?'얼리 체크인':'레이트 체크아웃'} 1시간 감소" ${!l.can_edit||busy||draft[kind]<=0?'disabled':''}>−</button></div><button type="button" data-apply="${kind}" ${!l.can_edit||busy||(draft[kind]===l[kind+'_hours']&&l.status!=='failed')?'disabled':''}>적용</button></div>`).join('')
     +(l.reason?`<p class="booking-controls-hint">${esc(l.reason)}</p>`:''):'')
    +`<p class="booking-control-error" role="status">${esc(error)}</p>`;
   root.querySelector('[data-control-refresh]').onclick=()=>{attempts=0;deadline=Date.now()+90000;refresh(true);};
   root.querySelector('[data-help]')?.addEventListener('click',e=>{const note=root.querySelector('.booking-help');note.hidden=!note.hidden;e.currentTarget.setAttribute('aria-expanded',String(!note.hidden));});
   root.querySelectorAll('[data-ai]').forEach(button=>button.onclick=()=>{const enabled=button.dataset.ai==='true';if(enabled!==state.ai.enabled)apply('ai',{enabled});});
   root.querySelectorAll('[data-step]').forEach(button=>button.onclick=()=>{const kind=button.closest('[data-hours]').dataset.hours;draft[kind]=Math.max(0,Math.min(720,draft[kind]+Number(button.dataset.step)));dirty[kind]=true;paint();});
   root.querySelectorAll('[data-recovery]').forEach(button=>button.onclick=()=>{const item=state.message_recovery.items.find(x=>x.delivery_id===button.dataset.delivery);if(item)apply('message_recovery',{action:button.dataset.recovery,delivery_id:item.delivery_id,retry_count:item.retry_count});});
   root.querySelectorAll('[data-apply]').forEach(button=>button.onclick=()=>apply(button.dataset.apply,{hours:draft[button.dataset.apply],revision:state.lock.revision}));
  }
  function stop(){clearTimeout(timer);stopWatch?.();stopWatch=null;connected=false;}
  function accept(value){if(!value?.ok||!value.lock||!value.ai)throw Error('예약별 설정을 불러오지 못했습니다.');state=value;for(const kind of ['early','late'])if(!dirty[kind])draft[kind]=Number(state.lock[kind+'_hours']||0);if(pending()&&watchRevision!==state.lock.revision){stop();watchRevision=state.lock.revision;attempts=0;lastEvent=0;deadline=Date.now()+90000;}}
  function schedule(){clearTimeout(timer);if(!pending()||!visible()||Date.now()>=deadline){stop();return;}
   if(!stopWatch&&watch&&state.lock.watch_topic){stopWatch=watch(state.lock.watch_topic,()=>{if(visible()&&!lastEvent&&Date.now()<deadline){lastEvent=Date.now();refresh(true);}},ready=>{connected=ready;scheduleTimer();})||null;}
   scheduleTimer();
  }
  function scheduleTimer(){clearTimeout(timer);if(!visible()||!pending())return;if(attempts>=4){stop();return;}const delay=connected?75000:[5000,10000,20000,30000][attempts];timer=setTimeout(()=>{if(!visible()||Date.now()>=deadline){stop();return;}attempts++;if(connected)attempts=4;refresh(true);},delay);}
  async function refresh(force=false){if(loading||busy||!visible())return;loading=true;try{accept(await read(force));error='';}catch(e){error=e.message||'설정을 확인하지 못했습니다.';}finally{loading=false;paint();schedule();}}
  async function apply(action,data){if(busy||!state)return;busy=true;error='';paint();try{accept(await write(action,data));if(action==='early'||action==='late'){dirty[action]=false;draft[action]=state.lock[action+'_hours'];}}catch(e){error=e.message||'적용하지 못했습니다.';}finally{busy=false;paint();schedule();}}
  const onVisibility=()=>{if(!visible())stop();else refresh();};document.addEventListener('visibilitychange',onVisibility);root.closest('details')?.addEventListener('toggle',onVisibility);
  const api={refresh,show:()=>refresh(),hide:stop,setDetail:value=>{detail=value;paint();},destroy:()=>{destroyed=true;stop();document.removeEventListener('visibilitychange',onVisibility);root.closest('details')?.removeEventListener('toggle',onVisibility);controllers.delete(root);}};controllers.set(root,api);paint();refresh();return api;
 }
 window.OMSBookingControls={mount};
})();
