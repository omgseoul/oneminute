(function(){
 const POPUP_DURATION=5*60*1000;
 let popupTimer=null,popupDeadline=0;
 function stopTimer(){clearTimeout(popupTimer);popupTimer=null;popupDeadline=0;}
 function saveSeen(){try{sessionStorage.setItem('oms-popup-seen:'+token,JSON.stringify([...seen].slice(-1000)));}catch{}}
 function expire(){if(!popupDeadline)return;const remaining=popupDeadline-Date.now();if(remaining>0){clearTimeout(popupTimer);popupTimer=setTimeout(expire,remaining);return;}for(const item of [active,...queue])if(item)seen.add(item.message_id);saveSeen();active=null;queue=[];stopTimer();if(popup())popup().hidden=true;}
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)expire();});
 let token='',queue=[],active=null,seen=new Set(),observed=null,confirming=false,pendingReads=new Set(),reading=new Set();
 const popup=()=>document.getElementById('messageArrival');
 function bind(accessToken){if(token===accessToken)return;stopTimer();token=accessToken;queue=[];active=null;observed=null;confirming=false;reading=new Set();if(popup())popup().hidden=true;try{seen=new Set(JSON.parse(sessionStorage.getItem('oms-popup-seen:'+token)||'[]'));}catch{seen=new Set();}try{pendingReads=new Set(JSON.parse(sessionStorage.getItem('oms-popup-pending:'+token)||'[]'));}catch{pendingReads=new Set();}}
 function lockNotice(raw){
  const lines=String(raw||'').replace(/\\n/g,'\n').split('\n');
  const titles={'[IOT 도어락 비밀번호 등록 완료]':'도어락 비밀번호 등록 완료','[IOT 도어락 사용 종료]':'도어락 비밀번호 사용 종료','[IOT 도어락 처리 실패]':'도어락 처리 실패'};
  const title=titles[lines[0]?.trim()];if(!title)return null;
  const booked=lines.find(x=>x.trim().startsWith('예약일: '))?.trim()||'예약일: 미확인';
  const rows=lines.slice(1).map(x=>x.trim()).filter(x=>x&&!/^(예약일: |예약 #|사이트 예약번호:|Beds24 예약번호:|예약사이트 번호|OMS가 생성한 비밀번호를)/.test(x)).map(x=>x.replace(/^게스트: /,'').replace(/^숙박: /,'숙박기간: ').replace(/\b\d{4}-(\d{2})-(\d{2})\b/g,'$1.$2'));
  const stay=rows.findIndex(x=>x.startsWith('숙박기간: '));rows.splice(stay<0?rows.length:stay+1,0,booked);
  return {title,body:rows.join('\n')};
 }
 function render(){
  const root=popup();if(!root)return;
  if(!active)active=queue.shift();if(!active){stopTimer();root.hidden=true;return;}
  if(!root.querySelector('.message-arrival-confirm')){
   root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label','새 알림');
   const card=root.querySelector('.message-arrival-card'),count=document.createElement('small'),button=document.createElement('button');
   count.className='message-arrival-count';count.setAttribute('aria-live','polite');card.append(count);
   button.type='button';button.className='message-arrival-confirm';button.textContent='확인';button.onclick=confirm;card.append(button);
  }
  const reminder=active.report?null:window.OMSReminderPopup?.parse(active.message,active.sender_label);
  root.classList.toggle('is-reminder',!!reminder);root.classList.toggle('is-overdue',!!reminder?.overdue);
  let banner=root.querySelector('.reminder-banner'),hint=root.querySelector('.reminder-hint'),date=root.querySelector('.reminder-date'),open=root.querySelector('.reminder-open');
  if(!banner){
   const card=root.querySelector('.message-arrival-card');
   banner=document.createElement('div');banner.className='reminder-banner';banner.innerHTML='<b></b><span></span>';card.prepend(banner);
   date=document.createElement('div');date.className='reminder-date';hint=document.createElement('div');hint.className='reminder-hint';document.getElementById('messageArrivalBody').after(date,hint);
   open=document.createElement('button');open.type='button';open.className='reminder-open';root.querySelector('.message-arrival-confirm').before(open);
  }
  banner.hidden=hint.hidden=date.hidden=open.hidden=!reminder;
  const conversation=!active.report&&active.sender_type!=='system'&&(!active.message_type||['general','guest_chat'].includes(active.message_type));
  document.getElementById('messageArrivalDog').src=reminder?(reminder.overdue?'oms-dog-overdue-plain.webp':'oms-dog-normal-plain.webp'):conversation?'shiba-worker-logo.png':'oms-dog-normal-plain.webp';
  if(reminder){banner.firstElementChild.textContent=reminder.heading;banner.lastElementChild.textContent=reminder.timing;hint.textContent=reminder.guidance;date.textContent=reminder.dateLine;date.hidden=!reminder.dateLine;open.textContent=reminder.button;open.onclick=()=>{const href=reminder.href;confirm();location.href=href;};}
  root.querySelector('strong').textContent=reminder?'OMS':active.report?'새 보고 도착':/^(To do 알림|일정 알림)$/.test(active.sender_label)?active.sender_label:'새 메세지 도착';
  document.getElementById('messageArrivalSender').textContent=reminder?'':active.report?active.sender_label:/^(To do 알림|일정 알림)$/.test(active.sender_label)?'업무 알림':(active.sender_label||'새 메세지');
  document.getElementById('messageArrivalBody').textContent=reminder?reminder.title:String(active.message||'메세지 메뉴에서 확인해주세요.').replace(/\\n/g,'\n').replace(/^(?:To do 알림|일정 알림)\s*\n/,'');
  root.querySelector('.auto-followup-actions')?.remove();
  const followup=document.createElement('div');if(window.OMSAutoMessageRetry?.mountFollowup(followup,active,{accessToken:token})){document.getElementById('messageArrivalBody').after(followup.firstElementChild);}
  const notice=lockNotice(active.message);root.classList.toggle('is-lock-notice',!!notice);
  if(notice){root.querySelector('strong').textContent=notice.title;document.getElementById('messageArrivalBody').textContent=notice.body;document.getElementById('messageArrivalSender').textContent='';}
  let stamp=root.querySelector('.message-arrival-time');if(!stamp){stamp=document.createElement('time');stamp.className='message-arrival-time';root.querySelector('strong').after(stamp);}
  const at=new Date(active.created_at);stamp.textContent=Number.isNaN(at.getTime())?'알림 시간 정보 없음':at.toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'numeric',minute:'2-digit'});if(!Number.isNaN(at.getTime()))stamp.dateTime=at.toISOString();else stamp.removeAttribute('datetime');
  updateCount();
  root.querySelector('.guest-popup-card')?.remove();const guest=window.OMSGuestMessageCard?.read(active),original=document.getElementById('messageArrivalBody');root.classList.toggle('is-briefing',guest?.kind==='briefing');original.hidden=!!guest;document.getElementById('messageArrivalSender').hidden=!!guest;
  if(guest){root.querySelector('strong').textContent=window.OMSGuestMessageCard.title(guest);original.after(window.OMSGuestMessageCard.render(active));}
  if(guest?.kind==='same_day'){document.getElementById('messageArrivalDog').src='oms-dog-celebration.webp';original.textContent='';document.getElementById('messageArrivalSender').textContent='';}
  root.querySelector('.auto-message-report')?.remove();
  const report=!guest&&!active.report?window.OMSAutoMessageReport?.parse(active.message,active.auto_message):null;
  root.classList.toggle('is-auto-report',!!report);root.classList.toggle('is-auto-report-complete',!!report?.complete);
  if(report){
   original.hidden=true;original.after(window.OMSAutoMessageReport.render(report));
   root.querySelector('strong').textContent=report.title;
   const sender=document.getElementById('messageArrivalSender'),name=String(active.sender_label||'OMS 알림').replace(/ · (브리핑|도어락|자동메시지)$/,'');
   sender.hidden=false;sender.textContent=name.endsWith(' · '+report.property)||name===report.property?name:name+' · '+report.property;
   const dog=document.getElementById('messageArrivalDog');dog.src=report.complete?'guesthouse-manager-app/app/src/main/res/drawable-nodpi/oms_dog_office.webp':'guesthouse-manager-app/app/src/main/res/drawable-nodpi/oms_dog_tired.webp';dog.alt=report.complete?'안경 쓴 회사원 시바견':'피곤한 표정의 시바견';
   banner.hidden=false;banner.firstElementChild.textContent=report.complete?'처리 알림':'확인 필요';banner.lastElementChild.textContent='';
   open.hidden=false;open.textContent='메시지 보기';open.onclick=()=>{const href='messages.html?message_id='+encodeURIComponent(active.message_id);confirm();location.href=href;};
  }
  if(!popupDeadline){popupDeadline=Date.now()+POPUP_DURATION;popupTimer=setTimeout(expire,POPUP_DURATION);}
  root.hidden=false;if(guest?.kind==='same_day')requestAnimationFrame(()=>window.OMSGuestMessageCard?.fit?.(root));root.querySelector('button').focus({preventScroll:true});
 }
 function updateCount(){const count=popup()?.querySelector('.message-arrival-count');if(count){count.textContent=queue.length+1>=2?`${queue.length+1}건 대기`:'';count.hidden=queue.length+1<2;}}
 function saveReads(){try{sessionStorage.setItem('oms-popup-pending:'+token,JSON.stringify([...pendingReads]));}catch{}}
 function flushReads(){
  const accessToken=token,pending=pendingReads,inFlight=reading;
  for(const id of pending){
   if(inFlight.has(id))continue;inFlight.add(id);
   Promise.resolve().then(()=>window.omgSupabase.rpc('mark_property_message_read',{p_access_token:accessToken,p_message_id:id})).then(({error,data})=>{
    if(!error&&data?.ok){pending.delete(id);if(token===accessToken){saveReads();window.dispatchEvent(new Event('omg:messages-changed'));}}
   }).catch(()=>{}).finally(()=>inFlight.delete(id));
  }
 }
 function confirm(){
  if(confirming||!active)return;confirming=true;
  const item=active;seen.add(item.message_id);saveSeen();
  if(!item.report){pendingReads.add(item.message_id);saveReads();flushReads();}
  active=null;render();setTimeout(()=>confirming=false,200);
 }
 function add(items,accessToken){
  bind(accessToken);items=items.filter(i=>i.online_popup_allowed!==false);const ordinary=items.filter(i=>!i.report);
  if(typeof window.OMGNative?.showMessageAlerts==='function'&&ordinary.length){window.OMGNative.showMessageAlerts(JSON.stringify(ordinary));items=items.filter(i=>i.report);}
  for(const item of items)if(item.message_id&&!seen.has(item.message_id)&&active?.message_id!==item.message_id&&!queue.some(q=>q.message_id===item.message_id))queue.push(item);
  if(!active&&queue.length)render();else if(active)updateCount();
 }
 function update(items,accessToken,announce){
  bind(accessToken);flushReads();const fresh=active&&items.find(i=>i.message_id===active.message_id);if(fresh&&((fresh.guest_context?.translation&&fresh.guest_context.translation!==active.guest_context?.translation)||fresh.auto_message?.followup!==active?.auto_message?.followup)){active={...active,guest_context:fresh.guest_context,auto_message:fresh.auto_message};render();}
  const incoming=items.filter(i=>!i.is_sender&&!i.read_at&&!['announcement','attendance_warning','work_confirmation'].includes(i.message_type)&&
   (i.source==='reminder'||/^(To do 알림|일정 알림)$/.test(i.sender_label||'')||(announce&&observed&&!observed.has(i.message_id))))
   .sort((a,b)=>String(a.created_at||'').localeCompare(String(b.created_at||''))||String(a.message_id).localeCompare(String(b.message_id)));
  observed=new Set(items.filter(i=>i.guest_context?.ai_status!=='pending').map(i=>i.message_id));add(incoming,accessToken);
 }
 window.HomeMessageQueue={update,add};
})();
