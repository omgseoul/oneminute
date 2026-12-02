/* Alert delivery uses the original recipient records; reading a card never acknowledges it. */
window.NotificationBot=(()=>{
 const $=id=>document.getElementById(id),e=v=>GuestSupport.esc(String(v??''));
 let readTimer,readBusy=false,readThroughKey='';
 let session,callbacks,data={messages:[]},properties=null,profiles=[],query='',roomProperty=null,announcementMode=false,profileLoaded=false,refreshing=false,alertBusy=false,alertsLoaded=false,alertMessages=[],unreadByProperty={},cursor=null,hasOlder=false;
 const isAlert=i=>!!StaffChat.contractId(i.message)||['announcement','attendance_warning','attendance_approval','property_share_approval','holiday_approval','holiday_notice'].includes(i.message_type)||i.sender_type==='system';
 const needsAck=i=>['announcement','attendance_warning'].includes(i.message_type)&&(i.require_signature!==false||i.require_understanding!==false);
 const icon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="7" width="16" height="13" rx="5"/><path d="M12 3v4M8 12v2m8-2v2m-7 3h6M2 12v4m20-4v4"/><circle cx="12" cy="2.5" r="1"/></svg>';
 function avatar(p){return `<span class="staff-avatar bot-avatar">${(p?.profile_image||window.OMSBotAvatar?.src)?`<img src="${e(p?.profile_image||window.OMSBotAvatar.src)}" alt="">`:icon}</span>`;}
 function items(){return(alertsLoaded?alertMessages:data.messages||[]).filter(i=>!onlineBooking(i)&&i.message_type!=='guest_chat'&&isAlert(i)&&(!properties||properties.includes(String(i.property_id||session.propertyId))));}
 function guestRoom(i){return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(i.guest_chat_room_id||'')?i.guest_chat_room_id:null;}
 function title(i){if(i.sender_type==='system'&&/^\[자동메시지 (미발송|발송실패|발송 지연|발송 확인|발송 완료)\]/.test(String(i.message||'')))return String(i.message).match(/^\[([^\]]+)\]/)[1];if(i.sender_type==='system'&&String(i.message||'').startsWith('[메시지 브리핑]'))return '메시지 브리핑';if(bookingNotice(i))return '당일 예약 알림';if(guestRoom(i))return 'AI 메시지 지원요청';if(i.is_platform_system_notice)return '* 시스템 알림 *';if(StaffChat.contractId(i.message))return '근로계약서';if(i.message_type==='announcement')return '공지';if(i.message_type==='attendance_warning')return '근태관리';if(i.message_type==='holiday_approval'||i.message_type==='holiday_notice')return '휴일 신청';if(i.message_type==='attendance_approval')return '출퇴근 수정';if(i.message_type==='property_share_approval')return '지점 공유';return i.sender_label==='근태관리'?'알림':i.sender_label||'알림';}
 function bookingNotice(i){return i?.sender_type==='system'?String(i.message||'').match(/^\[OMS-BOOKING:([0-9]+)\]/)?.[1]:null;}
 function onlineBooking(i){return i?.sender_type==='system'?String(i.message||'').match(/^\[OMS-ONLINE:([0-9]+)\]/)?.[1]:null;}
 function body(i){const message=String(i.message||'').replace(/^\[OMS-(?:ONLINE|BOOKING):[0-9]+\]\s*/,'').replace(/^\[OMS-GUEST-CHAT:[0-9a-f-]{36}\]\s*/i,'').replace(/\\n/g,'\n').replace(/\n시간대: [^\n]+/g,'');const text=StaffChat.cleanText(i.is_platform_system_notice?message.startsWith('[시스템]')?message.slice(5).trimStart():message:message);return /^(To do 알림|일정 알림)$/.test(i.sender_label||'')?text.replace(/^(?:To do 알림|일정 알림)(?:\s*\n|\\n)/, ''):text;}
 function reminder(i){return i.sender_type==='system'&&(!i.message_type||i.message_type==='general')?window.OMSReminderPopup?.parse(i.message,i.sender_label,new Date(),{at:i.reminder_at,timezone:i.reminder_timezone}):null;}
 function state(i){if(i.is_sender&&needsAck(i)){const a=i.announcement_acknowledgements||[];return `확인 ${a.filter(x=>x.acknowledged_at).length}/${a.length}`;}if(i.approval_status)return ({approved:'승인 완료',rejected:'반려',pending:'승인 대기'})[i.approval_status]||'처리 내역';if(i.acknowledged_at)return '확인 완료';if(needsAck(i))return '확인 필요';if(StaffChat.contractId(i.message))return '계약서 보기';return i.read_at?'읽음':'새 알림';}
 function homeProfile(){return profiles.find(p=>String(p.property_id)===String(session.propertyId))||{property_id:session.propertyId,display_name:'OMS 알림',property_name:''};}
 function branchName(i){const id=String(i.property_id||session.propertyId);return id===String(session.propertyId)?'':profiles.find(p=>String(p.property_id)===id)?.property_name||i.property_name||'지점';}
 function renderRooms(){if(!session||!$('staffRooms'))return;const host=$('staffRooms');host.querySelectorAll('.bot-room').forEach(el=>el.remove());const entries=items(),p=homeProfile(),last=entries.slice().sort((a,b)=>b.created_at.localeCompare(a.created_at))[0],unread=alertsLoaded?Object.entries(unreadByProperty).filter(([id])=>!properties||properties.includes(id)).reduce((n,[,v])=>n+Number(v),0):entries.filter(i=>!i.is_sender&&!i.read_at).length;const count=$('staffCount');count.textContent=Number(count.dataset.chatUnread||0)+unread||'';
 if(!query||`${p.display_name} ${p.property_name} ${entries.map(i=>branchName(i)+' '+(i.is_platform_system_notice?'* 시스템 알림 * '+body(i):body(i))).join(' ')}`.toLowerCase().includes(query)){
 host.querySelector('.empty')?.remove();host.insertAdjacentHTML('beforeend',`<a href="#bot" class="hub-room staff-room bot-room ${unread?'is-unread':''}" data-room-time="${e(last?.created_at||'')}" data-bot-property="${e(p.property_id)}">${avatar(p)}<span class="hub-room-copy"><strong>${e(p.display_name)} <small class="bot-label">BOT</small></strong><span class="hub-room-preview">${e(last?(last.is_platform_system_notice?'* 시스템 알림 *':(branchName(last)?'['+branchName(last)+'] ':'')+body(last)):'공지와 업무 알림을 전해드립니다.')}</span></span><span class="hub-room-meta"><time>${last?e(new Date(last.created_at).toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})):''}</time><span>${e(p.property_name)}</span>${unread?`<b class="hub-count">${unread}</b>`:''}</span></a>`);host.querySelector('.bot-room').onclick=ev=>{ev.preventDefault();open(p.property_id);};}
 [...host.querySelectorAll('.staff-room')].sort((a,b)=>(Date.parse(b.dataset.roomTime)||0)-(Date.parse(a.dataset.roomTime)||0)).forEach(el=>host.append(el));
 }
 // Parse only known server-generated envelopes; unknown formats retain their full text.
 function bookingCard(i,lines){
  if(lines.length!==3||!/^당일 예약 (접수|알림)$/.test(lines[0]))return null;
  const split=lines[1].lastIndexOf(' · '),stay=lines[2].match(/^((?:\d{4}-)?\d{2}[.-]\d{2}) → ((?:\d{4}-)?\d{2}[.-]\d{2}) · (.+)$/);
  if(split<1||!stay)return null;
  const room=lines[1].slice(split+3),property=profiles.find(p=>String(p.property_id)===String(i.property_id||session.propertyId))?.property_name||i.property_name||'';
  return {guest:lines[1].slice(0,split),room:/^\d+$/.test(room)?room+'호':room,property,dates:stay.slice(1,3).map(v=>v.replace(/^\d{4}-/,'').replace('-','.')).join(' → '),channel:/booking[. _-]*com|^booking$/i.test(stay[3])?'Booking.com':stay[3]};
 }
 function cardContent(i){
  const text=body(i),lines=text.split('\n');
  const lock=lockSummary(i,lines);if(lock)return lock;
  const briefing=briefingSummary(i,lines);if(briefing)return briefing;
  const failure=failureSummary(i,lines);if(failure)return failure;
  if(bookingNotice(i))return {heading:'당일 예약 알림',meta:lines[1]||'',text:lines.slice(2).join('\n'),booking:bookingCard(i,lines)};
  if(onlineBooking(i))return {heading:'온라인 게스트 메세지',meta:lines[0],text:lines.slice(1).join('\n')};
  if(guestRoom(i)){
   const urgent=/^긴급 AI 지원요청$/.test(lines[0]?.trim());
   const known=/^(긴급 AI 지원요청|AI 메시지 지원요청)$/.test(lines[0]?.trim())&&lines[2]?.trim()==='게스트 문의가 왔습니다. 직원 확인이 필요합니다.';
   return {heading:urgent?'긴급 · AI 지원요청':'AI 문의 · 직원 확인',urgent,meta:known?lines[1]:'',text:known?(lines.slice(4).join('\n').trim()||lines[3]):/^(긴급 AI 지원요청|AI 메시지 지원요청)$/.test(lines[0]?.trim())?lines.slice(1).join('\n'):text};
  }
  const formats={
   holiday_approval:{header:/^(미결재|결재완료|반려) - 휴일신청$/,labels:['날짜','신청자','대상','휴일 신청 사유']},
   holiday_notice:{header:/^(미결재|결재완료|반려) - 휴일신청$/,labels:['날짜','신청자','대상','휴일 신청 사유']},
   attendance_approval:{header:/^출퇴근 시간 수정 요청$/,labels:['근무일','기존','요청']},
   property_share_approval:{header:/^Property 공유 요청$/,labels:['요청 지점','요청 항목']}
  };
  const f=formats[i.message_type];
  if(f&&f.header.test(lines[0]?.trim())){
   const fields=[];let valid=true;
   // Consume the fixed envelope in order. The last value can contain arbitrary guest/staff text.
   let offset=1;
   for(let n=0;n<f.labels.length;n++){
    const label=f.labels[n],prefix=label+':';
    if(!lines[offset]?.startsWith(prefix)){valid=false;break;}
    fields.push({label:label==='휴일 신청 사유'?'사유':label,value:(n===f.labels.length-1?lines.slice(offset).join('\n'):lines[offset]).slice(prefix.length).trim()});offset++;
   }
   if(valid){
    const requester=fields.find(x=>x.label==='신청자'),target=fields.find(x=>x.label==='대상');
    if(requester&&target&&requester.value===target.value){requester.label='신청자·대상';fields.splice(fields.indexOf(target),1);}
    return {heading:title(i),fields,meta:!i.approval_status&&/^holiday_/.test(i.message_type)?lines[0].replace(/ - 휴일신청$/,''):''};
   }
  }
  return {heading:title(i),text,urgent:i.priority==='urgent'};
 }
 function lockSummary(i,lines){
  if(i.sender_type!=='system')return null;
  const headings={'[IOT 도어락 비밀번호 등록 완료]':'도어락 등록 완료','[IOT 도어락 사용 종료]':'도어락 사용 종료'};
  const heading=headings[lines[0]];
  const room=lines[1]?.match(/ · 객실 (.+)$/)?.[1];
  const field=label=>lines.find(line=>line.startsWith(label+': '))?.slice(label.length+2).trim();
  const guest=field('게스트'),stay=field('숙박');
  if(!heading||!room||!guest||!stay)return null;
  return {heading,lock:{room,guest,channel:i.iot_booking?.channel||field('예약사이트')||'—',
   dates:stay.replace(/\b\d{4}-(\d{2})-(\d{2})\b/g,'$1/$2').replace(/\s*~\s*/,'–'),pin:i.iot_booking?.pin||'—'}};
 }
 function briefingSummary(i,lines){
  if(i.sender_type!=='system'||!lines[0]?.startsWith('[메시지 브리핑]'))return null;
  const index=lines.findIndex(line=>/^■ 체크인 명단 · \d{4}-\d{2}-\d{2}$/.test(line));
  if(index<0)return null;
  const next=lines.findIndex((line,n)=>n>index&&line.startsWith('■ '));
  const end=next<0?lines.length:next;
  const rows=[];
  for(const line of lines.slice(index+1,end).filter(line=>line.trim())){
   const match=line.match(/^(.+?) · (.+) · (?:\d{4}-\d{2}-\d{2}|미정)~(?:\d{4}-\d{2}-\d{2}|미정) · (.+) · 비번 .+$/);
   if(!match)return null;
   rows.push(match.slice(1));
  }
  if(!rows.length)return null;
  return {heading:title(i),briefing:{before:[lines[0].slice('[메시지 브리핑]'.length).trim(),...lines.slice(1,index)].join('\n').trim(),after:lines.slice(end).join('\n').trim(),title:lines[index].slice(2),rows}};
 }
 function compactCell(value){return `<span title="${e(value)}">${e(value)}</span>`;}
 // Summarize only system failure envelopes. Keep the original item for details/search/retry.
 function failureSummary(i,lines){
  if(i.sender_type!=='system')return null;
  const lock=lines[0]==='[IOT 도어락 처리 실패]',auto=lines[0]?.match(/^\[(자동메시지 (?:미발송|발송실패|발송 지연|발송 확인))\]$/);
  if(!lock&&!auto)return null;
  const field=label=>lines.find(l=>l.startsWith(label+': '))?.slice(label.length+2).trim();
  const date=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||'')?v:'미정';
  const identity=lines[1]?.match(/^(.+) · 객실 (.+)$/),guest=field('게스트'),stay=field('숙박')||(auto?date(i.auto_message?.arrival)+' ~ '+date(i.auto_message?.departure):null);
  // Incomplete/unknown legacy envelopes must remain readable rather than lose information.
  if(!identity||!guest||(lock&&!stay))return null;
  const reason=lock?lines[lines.findIndex(l=>l.startsWith('숙박: '))+1]:field('사유');
  if(!reason)return null;
  const dates=stay?.replace(/\b\d{4}-(\d{2})-(\d{2})\b/g,'$1.$2').replace(' ~ ','~');
  const summary=[identity[1],identity[2],guest,dates].filter(Boolean).join(' · ');
  const missing=auto&&(reason.match(/^필수 정보가 없거나 확인되지 않았습니다: (.+?)\. 발송하지 않았습니다\.$/)?.[1]||reason.match(/^(.+?) 확인 불가: /)?.[1]);
  const fields=missing?.split(', ').every(k=>['이름','체크인','체크아웃','객실','비밀번호'].includes(k))?missing:null;
  const brief=fields?fields+' 확인 불가':reason.startsWith('기존 Lock info가 있어')?'기존 비밀번호가 있어 새 비밀번호 설정 실패':reason==='자동메시지 사용을 시작하기 전에 발송 시점이 지났습니다.'?'설정 시작 전에 발송 시점이 지나 미발송':reason.split(/(?<=[.!?])\s+/)[0];
  return {heading:lock?'도어락 설정 실패':auto[1],failure:true,missingFields:!!fields,summary,property:identity[1],room:identity[2],guest,dates,reason:brief,fullReason:reason};
 }
 function contentHTML(c){return `${c.fields?`<dl class="bot-notice-fields">${c.fields.map(f=>`<div><dt>${e(f.label)}</dt><dd>${e(f.value)}</dd></div>`).join('')}</dl>`:`<div class="bot-notice-quote"><p>${e(c.text)}</p></div>`}`;}
 function renderConversation(){if(!$('botConversation')||$('botConversation').hidden)return;const profile=homeProfile(),q=$('botSearch').value.trim().toLowerCase();$('botTitle').textContent=announcementMode?'공지':profile?.display_name||'OMS 알림';$('botProperty').textContent=announcementMode?'발송 내역':profile?.property_name||'';$('botNewAnnouncement').hidden=!announcementMode;$('botHeaderAvatar').innerHTML=avatar(profile);$('botHeaderAvatar').setAttribute('aria-label',(profile.display_name||'OMS 알림')+' 프로필 보기');
 const list=items().filter(i=>announcementMode?i.message_type==='announcement'&&i.is_sender:true).filter(i=>!q||`${branchName(i)} ${title(i)} ${body(i)}`.toLowerCase().includes(q)).slice().sort((a,b)=>a.created_at.localeCompare(b.created_at));
 const scroller=$('botTimeline'),near=scroller.scrollHeight-scroller.scrollTop-scroller.clientHeight<90,oldTop=scroller.scrollTop;
 let day='';
 function row(i,card,extra=''){
  const date=new Date(i.created_at);
  return `<article class="bot-chat-row ${extra}" data-bot-row="${e(i.message_id)}"><button class="bot-chat-avatar bot-profile-trigger" type="button" data-bot-profile aria-label="${e(profile.display_name||'OMS 알림')} 프로필 보기">${avatar(profile)}</button><div class="bot-chat-content"><div class="bot-chat-name">${e(profile.display_name)}${branchName(i)?` <span>· ${e(branchName(i))}</span>`:''}</div>${card}<div class="bot-chat-meta"><time>${e(date.toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'}))}</time><span class="bot-state ${i.acknowledged_at||i.approval_status==='approved'?'done':''}">${e(state(i))}</span></div>${i.acknowledged_at?`<small class="bot-ack-time">${e(i.acknowledged_name||'')} · ${e(new Date(i.acknowledged_at).toLocaleString('ko-KR'))} 확인</small>`:''}</div></article>`;
 }
 function footer(i,action,meta='',aria=''){
  return `<div class="bot-notice-footer">${meta?`<div class="bot-notice-context">${e(meta)}</div>`:''}<button class="bot-chat-action" type="button" data-bot-message="${e(i.message_id)}"${aria?` aria-label="${e(aria)}"`:''}>${e(action)} ›</button></div>`;
 }
 function ordinary(i){
  const c=cardContent(i),action=bookingNotice(i)?(session.sessionKind==='owner'?'예약 상세':'내용 확인'):onlineBooking(i)?(session.sessionKind==='owner'?'대화 열기':'내용 확인'):guestRoom(i)?'대화 열기':StaffChat.contractId(i.message)?'계약서 확인':needsAck(i)&&!i.is_sender&&!i.acknowledged_at?'내용 확인':i.approval_status==='pending'?'결재 보기':'상세 보기';
  if(c.lock){
   const {room,guest,channel,dates,pin}=c.lock;
   return row(i,`<div class="bot-chat-bubble bot-notice bot-lock-notice"><div class="bot-notice-heading"><span class="bot-notice-badge">${e(c.heading)}</span></div><div class="bot-lock-line bot-roster-line">${[room,guest,channel].map(compactCell).join('')}</div><div class="bot-lock-line bot-lock-footer">${compactCell(dates)}${compactCell('비번 '+pin)}<button class="bot-chat-action" type="button" data-bot-message="${e(i.message_id)}">상세보기 ›</button></div></div>`);
  }
  if(c.briefing){
   const b=c.briefing;
   return row(i,`<div class="bot-chat-bubble bot-notice"><div class="bot-notice-heading"><span class="bot-notice-badge">${e(c.heading)}</span></div><div class="bot-notice-body">${b.before?contentHTML({text:b.before}):''}<section class="bot-roster"><strong>${e(b.title)}</strong><div role="table" aria-label="체크인 명단"><div class="bot-roster-line bot-roster-head" role="row">${['객실','이름','사이트'].map(label=>`<span role="columnheader">${label}</span>`).join('')}</div>${b.rows.map(values=>`<div class="bot-roster-line" role="row">${values.map((value,index)=>`<span role="cell" title="${e(value)}" aria-label="${e(value)}">${index===2?(window.OMSGuestMessageCard?.channelIcon(value)?.outerHTML||e(value)):e(value)}</span>`).join('')}</div>`).join('')}</div></section>${b.after?contentHTML({text:b.after}):''}</div>${footer(i,action)}</div>`);
  }
  if(c.failure)return row(i,`<div class="bot-chat-bubble bot-notice bot-failure-notice"><div class="bot-chat-category bot-notice-heading"><span class="bot-notice-badge">${e(c.heading)}</span></div><div class="bot-failure-summary"><p class="bot-failure-identity" title="${e(c.summary)}"><span class="bot-failure-property">${e(c.property)}</span><span class="bot-failure-room"> · ${e(c.room)}</span><span class="bot-failure-guest"> · ${e(c.guest)}</span>${c.dates?`<span class="bot-failure-dates" title="체크인~체크아웃"> · ${e(c.dates)}</span>`:''}</p><div class="bot-failure-reason${c.missingFields?' has-missing-fields':''}"><p title="${e(c.fullReason||c.reason)}">${e(c.reason)}</p><button class="bot-chat-action bot-failure-details" type="button" data-bot-message="${e(i.message_id)}">상세보기 ›</button></div></div></div>`);
  if(c.booking){const b=c.booking;return row(i,`<div class="bot-chat-bubble bot-notice bot-booking-notice"><div class="bot-booking-header"><div class="bot-notice-heading"><span class="bot-notice-badge">${e(c.heading)}</span></div><div class="bot-booking-summary"><strong class="bot-booking-room">${e(b.room)}</strong>${b.property?`<strong class="bot-booking-property" title="${e(b.property)}">· ${e(b.property)}</strong>`:''}<span class="bot-booking-channel" title="${e(b.channel)}">${window.OMSGuestMessageCard?.channelIcon(b.channel)?.outerHTML||''}${e(b.channel)}</span></div></div><div class="bot-notice-body bot-booking-body"><p class="bot-booking-guest">${e(b.guest)}</p><div class="bot-notice-footer"><span class="bot-booking-dates"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 11h18"/></svg>${e(b.dates)}</span><button class="bot-chat-action" type="button" data-bot-message="${e(i.message_id)}">${e(action)} ›</button></div></div></div>`);}
  if(onlineBooking(i)&&window.OMSGuestMessageCard?.read(i)?.kind==='online')return row(i,`<div class="bot-chat-bubble bot-notice bot-online-notice"><div class="bot-chat-category bot-notice-heading"><span class="bot-notice-badge">${e(c.heading)}</span></div><div data-bot-online-card="${e(i.message_id)}"></div>${footer(i,action)}</div>`);
  const heading=c.urgent?`<span class="bot-notice-badge">긴급</span><span>${e(c.heading.replace(/^긴급 · /,''))}</span>`:`<span class="bot-notice-badge">${e(c.heading)}</span>`;
  return row(i,`<div class="bot-chat-bubble bot-notice ${c.urgent?'is-urgent':''}"><div class="bot-chat-category bot-notice-heading">${heading}</div><div class="bot-notice-body">${onlineBooking(i)&&c.meta?'<strong class="bot-online-fallback-name">'+e(c.meta)+'</strong>':''}${contentHTML(c)}</div>${footer(i,action,onlineBooking(i)?'':c.meta,guestRoom(i)?'게스트 대화 열기':'')}</div>`);
 }
 function reminderCard(i){
  const r=reminder(i),label=r.overdue?'지연 · To do':r.calendar?'일정 알림'+(r.timing?' '+r.timing:''):'To do'+(r.timing?' '+r.timing:'');
  return row(i,`<div class="bot-chat-bubble bot-notice bot-reminder-panel ${r.overdue?'is-overdue':''}"><div class="bot-chat-category bot-notice-heading bot-reminder-heading"><span class="bot-notice-badge">${e(label)}</span>${r.overdue&&r.days!==null?`<span class="bot-overdue-days">+${Math.abs(r.days)}일</span>`:''}</div><div class="bot-notice-body bot-reminder-line"><div class="bot-notice-quote"><p>${e(r.title)}</p></div></div>${footer(i,'상세보기',r.dateLine,r.title+' 상세보기')}</div>`,'bot-reminder-card');
 }
 $('botTimeline').innerHTML=(hasOlder?'<button type="button" id="botOlder" class="bot-older">이전 대화 더 보기</button>':'')+(list.map(i=>{const date=new Date(i.created_at),key=date.toLocaleDateString('ko-KR'),divider=key!==day?`<div class="bot-date"><span>${e(date.toLocaleDateString('ko-KR',{year:'numeric',month:'long',day:'numeric',weekday:'long'}))}</span></div>`:'';day=key;return divider+(reminder(i)?reminderCard(i):ordinary(i));}).join('')||'<div class="bot-empty">'+(q?'검색 결과가 없습니다.':announcementMode?'발송한 공지가 없습니다.':'아직 받은 알림이 없습니다.')+'</div>');$('botOlder')?.addEventListener('click',()=>loadAlerts(true));
 $('botTimeline').querySelectorAll('[data-bot-online-card]').forEach(host=>{const item=list.find(i=>i.message_id===host.dataset.botOnlineCard),card=window.OMSGuestMessageCard.render(item);if(card){card.querySelector('.guest-popup-time')?.remove();host.append(card);}});
 $('botTimeline').querySelectorAll('[data-bot-message]').forEach(b=>b.onclick=()=>{const item=list.find(i=>i.message_id===b.dataset.botMessage);if(bookingNotice(item)){if(session.sessionKind!=='owner'){callbacks.openDetail(item);return;}location.href='online.html#booking-data?property='+encodeURIComponent(item.property_id||session.propertyId)+'&booking='+encodeURIComponent(bookingNotice(item));return;}if(onlineBooking(item)){if(session.sessionKind!=='owner'){callbacks.openDetail(item);return;}location.href='guest-messages.html#thread/'+encodeURIComponent(onlineBooking(item))+'?property='+encodeURIComponent(item.property_id||session.propertyId);return;}if(guestRoom(item)){location.href='guest-chat.html?room='+encodeURIComponent(guestRoom(item));return;}callbacks.openDetail(item);});
 for(const item of list){const row=$('botTimeline').querySelector('[data-bot-row="'+item.message_id+'"] .bot-notice');if(item.auto_message?.followup||!row?.classList.contains('bot-failure-notice'))window.OMSAutoMessageRetry?.mount(row,item,session,()=>loadAlerts());}
 scroller.scrollTop=near?scroller.scrollHeight:oldTop;scheduleRead();
 }
 function scheduleRead(){clearTimeout(readTimer);readTimer=setTimeout(markVisibleRead,300);}
 async function markVisibleRead(){
  if(readBusy||document.hidden||!document.hasFocus()||$('botConversation')?.hidden||!$('detail').hidden||announcementMode)return;
  const anchor=items().slice().sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.message_id.localeCompare(a.message_id))[0];
  if(!anchor)return;const key=anchor.message_id+':'+JSON.stringify(properties);if(key===readThroughKey)return;
  const selected=properties?.slice()||null;readBusy=true;
  try{const {data:v,error}=await omgSupabase.rpc('mark_notification_bot_seen',{p_access_token:session.accessToken,p_through_message_id:anchor.message_id,p_property_ids:selected});
   if(error||!v?.ok)throw Error('읽음 처리 실패');readThroughKey=key;
   for(const i of items())if(!i.is_sender&&(i.created_at<anchor.created_at||i.created_at===anchor.created_at&&i.message_id<=anchor.message_id))i.read_at=new Date().toISOString();
   try{window.OMGNative?.refreshMessageBadge?.();}catch{}await callbacks.refresh();
  }catch(error){console.warn(error);readTimer=setTimeout(markVisibleRead,2000);}finally{readBusy=false;}
 }
 function open(id,announcements=false){readThroughKey='';roomProperty=String(id||session.propertyId);announcementMode=announcements;$('botSearch').value='';$('botSearchPanel').hidden=true;$('botSearchToggle').setAttribute('aria-expanded','false');$('botConversation').hidden=false;document.body.classList.add('bot-open');history.pushState({...history.state,omgBot:true},'',location.href);renderConversation();$('botTimeline').scrollTop=$('botTimeline').scrollHeight;scheduleRead();}
 function close(){if(history.state?.omgBot)history.back();else hide();}
 function hide(){$('botConversation').hidden=true;document.body.classList.remove('bot-open');}
 async function refresh(){if(refreshing)return;refreshing=true;const hint=$('pullRefresh');hint.hidden=false;hint.textContent='새로고침 중…';try{await callbacks.refresh();await loadProfiles();hint.textContent='업데이트했습니다.';}catch{hint.textContent='연결을 확인하고 다시 내려주세요.';}finally{refreshing=false;setTimeout(()=>hint.hidden=true,1200);}}
 async function loadProfiles(){try{const {data:v,error}=await omgSupabase.rpc('notification_bot_settings',{p_access_token:session.accessToken,p_action:'list'});if(error||!v?.ok)throw Error('봇 설정을 불러오지 못했습니다.');profiles=await Promise.all((v.bots||[]).map(async profile=>({...profile,profile_image:await window.OMSBotAvatar.upgrade(profile.profile_image)})));profileLoaded=true;renderRooms();renderConversation();}catch(err){console.warn(err);}}
 async function loadAlerts(older=false){if(alertBusy||!session)return;alertBusy=true;try{const {data:v,error}=await omgSupabase.rpc('list_notification_bot_messages',{p_access_token:session.accessToken,...(older&&cursor?{p_before_at:cursor.created_at,p_before_id:cursor.message_id}:{})});if(error||!v?.ok)throw Error('알림을 불러오지 못했습니다.');const incoming=v.messages||[],map=new Map(alertMessages.map(i=>[i.message_id,i]));incoming.forEach(i=>map.set(i.message_id,i));alertMessages=[...map.values()].sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.message_id.localeCompare(a.message_id));unreadByProperty=v.unread_by_property||{};if(older||!alertsLoaded){cursor=incoming.at(-1);hasOlder=incoming.length===100;}alertsLoaded=true;renderRooms();renderConversation();}catch(err){console.warn(err);}finally{alertBusy=false;}}
 function init(s,c){session=s;callbacks=c;const section=document.createElement('section');section.id='botConversation';section.hidden=true;section.setAttribute('role','dialog');section.setAttribute('aria-modal','true');section.setAttribute('aria-labelledby','botTitle');section.innerHTML='<header class="bot-conversation-head"><div class="bot-chat-top"><button id="botBack" type="button">‹ 목록</button><button id="botNewAnnouncement" type="button" hidden>공지 작성</button><button id="botSearchToggle" type="button" aria-label="대화 검색" aria-expanded="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/></svg></button></div><div id="botSearchPanel" hidden><input id="botSearch" type="search" placeholder="대화 내용 검색" aria-label="대화 내용 검색"><button id="botSearchClose" type="button" aria-label="검색 닫기">×</button></div><div class="bot-chat-identity"><button id="botHeaderAvatar" class="bot-profile-trigger" type="button" data-bot-profile aria-label="봇 프로필 보기"></button><div><h2 id="botTitle">OMS 알림</h2><small id="botProperty"></small></div></div></header><div id="botTimeline" aria-live="polite" aria-relevant="additions"></div><footer class="bot-chat-footer">알림 전용 대화입니다.</footer>' ;document.body.append(section);section.addEventListener('click',event=>{const button=event.target.closest('[data-bot-profile]');if(button)window.MessageProfiles.openBot(homeProfile(),button);});$('botTimeline').addEventListener('scroll',scheduleRead,{passive:true});window.addEventListener('focus',scheduleRead);document.addEventListener('visibilitychange',scheduleRead);$('botBack').onclick=close;$('botSearchToggle').onclick=()=>{const panel=$('botSearchPanel');panel.hidden=!panel.hidden;$('botSearchToggle').setAttribute('aria-expanded',String(!panel.hidden));if(!panel.hidden)$('botSearch').focus();};$('botSearchClose').onclick=()=>{$('botSearchPanel').hidden=true;$('botSearchToggle').setAttribute('aria-expanded','false');$('botSearch').value='';renderConversation();};$('botSearch').oninput=renderConversation;$('botNewAnnouncement').onclick=()=>callbacks.compose();window.addEventListener('popstate',()=>{if(!history.state?.omgBot)hide();});document.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&!section.hidden&&!document.querySelector('#messageProfile[open]')&&$('detail').hidden&&$('composeOverlay').hidden)close();});
 const hint=document.createElement('div');hint.id='pullRefresh';hint.hidden=true;hint.setAttribute('role','status');document.querySelector('.top').after(hint);let start=null,distance=0;
 document.addEventListener('touchstart',ev=>{start=!refreshing&&window.scrollY<=0&&!document.body.classList.contains('modal-open')&&!document.body.classList.contains('bot-open')&&!document.querySelector('dialog[open]')&&!ev.target.closest('input,textarea,button,.property-picker-panel')&&ev.touches.length===1?{x:ev.touches[0].clientX,y:ev.touches[0].clientY}:null;distance=0;},{passive:true});
 document.addEventListener('touchmove',ev=>{if(!start)return;const t=ev.touches[0];if(Math.abs(t.clientX-start.x)>35){start=null;hint.hidden=true;return;}distance=t.clientY-start.y;if(distance>12&&window.scrollY<=0){ev.preventDefault();hint.hidden=false;hint.textContent=distance>80?'놓으면 새로고침':'아래로 당겨 새로고침';}},{passive:false});
 document.addEventListener('touchend',()=>{if(start&&distance>80)refresh();else if(!refreshing)hint.hidden=true;start=null;distance=0;},{passive:true});document.addEventListener('touchcancel',()=>{start=null;if(!refreshing)hint.hidden=true;});loadProfiles();loadAlerts();
 window.addEventListener('omg:open-bot',()=>{if(section.hidden)open(session.propertyId);});
 window.addEventListener('hashchange',()=>{if(location.hash==='#bot'&&section.hidden)open(session.propertyId);});
 if(location.hash==='#bot'||new URLSearchParams(location.search).get('tab')==='alerts')setTimeout(()=>open(session.propertyId),0);
 }
 return {init,isAlert,search(v){query=v.trim().toLowerCase();renderRooms();},update(v,ids){data=v;properties=ids;renderRooms();renderConversation();loadAlerts();},renderRooms,async sentNotices(older=false){await loadAlerts(older);if(!alertsLoaded)throw Error('공지를 불러오지 못했습니다.');return {items:items().filter(i=>i.message_type==='announcement'&&i.is_sender).sort((a,b)=>b.created_at.localeCompare(a.created_at)),hasOlder};}};
})();
