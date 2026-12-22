window.StaffChat={
 contractId(text){return /\[OMS-CONTRACT:([0-9a-f-]{36})\]/i.exec(String(text||''))?.[1]||null;},
 rawText(text){return String(text||'').replace(/\n?\[OMS-CONTRACT:[0-9a-f-]{36}\]/gi,'');},
 cleanText(text){const value=this.rawText(text);return window.OMSStickers?OMSStickers.preview(value):value;},
 contractBody(text){const id=this.contractId(text),raw=this.rawText(text),clean=window.OMSStickers?OMSStickers.html(raw,GuestSupport.esc):GuestSupport.esc(raw);return clean+(id?'<a class="staff-contract-link" href="contracts.html?id='+encodeURIComponent(id)+'&from=notification">근로계약서 확인·서명 ›</a>':'');},
 async rpc(name,args,signal){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),55000);
  const abort=()=>controller.abort();if(signal?.aborted)abort();signal?.addEventListener("abort",abort,{once:true});
  try{const request=window.omgSupabase.rpc(name,args);return await (typeof request.abortSignal==='function'?request.abortSignal(controller.signal):request);}
  finally{clearTimeout(timer);signal?.removeEventListener("abort",abort);}
 },
 async call(session,action,data={},transfer={}){
  const check=()=>{if(transfer.signal?.aborted)throw new DOMException("전송 중지","AbortError");};check();
  if(['send','schedule_create'].includes(action)&&/^data:video\/(mp4|webm);base64,/.test(data.photo||'')){
   const mime=data.photo.slice(5,data.photo.indexOf(';')),binary=atob(data.photo.slice(data.photo.indexOf(',')+1));
   if(binary.length>20971520)throw new Error('동영상은 압축 후 20MB 이하만 보낼 수 있습니다.');
   const total=Math.ceil(binary.length/1048576),deadline=Date.now()+180000;
   for(let part=0;part<total;part++){
    check();if(Date.now()>deadline)throw new Error('전송 시간이 초과되었습니다. 재시도를 눌러주세요.');
    const {data:chunk,error}=await this.rpc('staff_chat_upload_chunk',{p_access_token:session.accessToken,p_client_id:data.client_id,p_peer:data.peer,p_mime_type:mime,p_part_index:part,p_total_parts:total,p_chunk:btoa(binary.slice(part*1048576,(part+1)*1048576))},transfer.signal);
    if(error||!chunk?.ok){const failure=new Error(chunk?.message||error?.message||'동영상 전송에 실패했습니다. 다시 시도해주세요.');failure.retryable=!error?.code||!/^P0001|^22|^23|^42501/.test(error.code);throw failure;}
    check();transfer.onProgress?.(Math.round((part+1)*100/total));
   }
   data={...data,uploaded:true};delete data.photo;
  }
  if(['send','schedule_create'].includes(action)&&data.photo?.startsWith('data:image/jpeg;')&&window.OMSChatMediaCache){const preview=await OMSChatMediaCache.preview(data.photo).catch(()=>null);if(preview)data={...data,preview};}
  check();const {data:value,error}=await this.rpc(action.startsWith('schedule_')?'staff_chat_schedule':['messages','send'].includes(action)?'staff_chat_compact':'staff_chat_rpc',{p_access_token:session.accessToken,p_action:action.startsWith('schedule_')?action.slice(9):action,p_data:data},transfer.signal);if(error||!value?.ok){const failure=new Error(value?.message||error?.message||'대화를 불러오지 못했습니다. 다시 시도해주세요.');failure.retryable=!error?.code||!/^P0001|^22|^23|^42501/.test(error.code);throw failure;}return value;},
 async download(session,peer,id,{signal,onProgress}={}){
  if(signal?.aborted)throw new DOMException('불러오기 취소','AbortError');
  const cached=await window.OMSChatMediaCache?.get(session,id);if(cached){onProgress?.(cached.size,cached.size);return cached;}
  const call=(action,data={})=>this.call(session,action,{peer,message_id:id,...data},{signal});
  const info=await call('download_info'),total=info.byte_length,size=info.part_size,mime=info.mime_type;
  if(!Number.isInteger(total)||total<3||total>20971520||size!==1048576||!['image/jpeg','video/mp4','video/webm'].includes(mime))throw new Error('첨부 파일을 확인해주세요.');
  const chunks=[],deadline=Date.now()+180000;let received=0;onProgress?.(0,total);
  for(let part=0;received<total;part++){
   if(signal?.aborted)throw new DOMException('불러오기 취소','AbortError');
   if(Date.now()>deadline)throw new Error('불러오는 시간이 초과되었습니다. 다시 시도해주세요.');
   const data=await call('download_part',{part_index:part});
   if(signal?.aborted)throw new DOMException('불러오기 취소','AbortError');
   const binary=atob(data.chunk),bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));
   if(data.part_index!==part||data.byte_length!==total||data.mime_type!==mime||bytes.length!==Math.min(size,total-received))throw new Error('첨부 파일을 확인해주세요.');
   chunks.push(bytes);received+=bytes.length;onProgress?.(received,total);
  }
  const blob=new Blob(chunks,{type:mime});await window.OMSChatMediaCache?.put(session,id,blob);return blob;
 },
 async profile(session,peer){const {data:value,error}=await window.omgSupabase.rpc('staff_chat_peer_profile',{p_access_token:session.accessToken,p_peer:peer});if(error||!value?.ok)throw new Error(value?.message||error?.message||'근무자 정보를 불러오지 못했습니다.');return value.profile;},
 nativeOpen(peer='',propertyIds=null){if(!peer||typeof window.OMGNative?.openStaffChat!=='function')return false;try{if(window.OMGNative.openStaffChat(peer,JSON.stringify(propertyIds||[]))!==true)return false;window.omsNativeChatOpen=true;window.dispatchEvent(new Event('omg:native-navigation'));return true;}catch{return false;}},
 url:peer=>'staff-chat.html?peer='+encodeURIComponent(peer),
 avatar(name,url,group=false){if(group)return '<span class="staff-avatar staff-group-avatar"><img src="assets/staff-group-avatar.svg" alt="단체 채팅방"></span>';const e=GuestSupport.esc;return `<span class="staff-avatar">${url?`<img src="${e(url)}" alt="">`:e(String(name||'?').charAt(0))}</span>`;}
};
window.StaffConversations=(()=>{
 let session,rooms=[],recipients=[],busy=false,visible=false,timer,query='',propertyIds=null,roomStore,roomsLoaded=false,lastRows='';const profileCache=new Map(),profilePending=new Set();const $=id=>document.getElementById(id),e=s=>GuestSupport.esc(s);
 function render(){if(!roomsLoaded)return;const signature=JSON.stringify([rooms,query,propertyIds]);if(signature===lastRows)return;lastRows=signature;const filtered=rooms.filter(r=>!propertyIds||propertyIds.includes(String(r.property_id)));const rows=filtered.filter(r=>`${r.name} ${r.preview} ${r.property_name}`.toLowerCase().includes(query));$('staffRooms').innerHTML=rows.map(r=>`<a class="hub-room staff-room ${Number(r.unread)?'is-unread':''}" data-peer="${e(r.peer)}" data-room-time="${e(r.updated_at||'')}" href="${StaffChat.url(r.peer)}">${StaffChat.avatar(r.name,r.profile_image,r.is_group)}<span class="hub-room-copy"><strong class="staff-room-title"><span class="staff-room-name">${e(r.name)}</span>${r.is_group?`<small class="staff-room-property">단체 ${Number(r.member_count)||0}명</small>`:""}${r.property_name&&r.property_id&&String(r.property_id)!==String(session.propertyId)?`<small class="staff-room-property">${e(r.property_name)}</small>`:""}</strong><span class="hub-room-preview">${r.priority==='urgent'?'<span class="staff-urgent">긴급</span> ':''}${e(StaffChat.cleanText(r.preview))}</span></span><span class="hub-room-meta"><time>${e(new Date(r.updated_at).toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}))}</time>${Number(r.unread)?`<b class="hub-count">${Number(r.unread)}</b>` :''}</span></a>`).join('')||'<div class="empty">'+(query?'검색 결과가 없습니다.':'아직 대화가 없습니다. 오른쪽 아래에서 대화를 시작하세요.')+'</div>';$('staffCount').dataset.chatUnread=filtered.reduce((n,r)=>n+Number(r.unread||0),0);if(window.NotificationBot)NotificationBot.renderRooms();else $('staffCount').textContent=$('staffCount').dataset.chatUnread==='0'?'':$('staffCount').dataset.chatUnread;}
 async function load(){if(busy||document.hidden||window.omsNativeChatOpen)return;busy=true;clearTimeout(timer);try{rooms=(await StaffChat.call(session,'rooms')).rooms;roomsLoaded=true;roomStore?.write('rooms',rooms);render();$('staffError').textContent='';}catch(err){console.warn('Staff rooms load',err);$('staffError').textContent='데이터를 불러오는 중입니다.';}finally{busy=false;timer=setTimeout(load,window.omsInboxLive?.connected?120000:15000);}}
 let pressTimer,pressStart=null,suppressUntil=0,leavingRoom=null;
 function openRoomMenu(link){
  clearTimeout(pressTimer);const room=rooms.find(r=>r.peer===link.dataset.peer);if(!room)return;
  window.getSelection()?.removeAllRanges();leavingRoom=room;suppressUntil=Date.now()+1200;$('staffRoomMenuTitle').textContent=room.name;
  $('staffRoomMenuError').textContent='';$('staffRoomLeave').disabled=false;$('staffRoomMenu').showModal();
 }
 function bindRoomMenu(pane){
  pane.addEventListener('selectstart',ev=>{if(ev.target.closest('[data-peer]'))ev.preventDefault();});
  pane.addEventListener('contextmenu',ev=>{const link=ev.target.closest('[data-peer]');if(link){ev.preventDefault();openRoomMenu(link);}});
  pane.addEventListener('pointerdown',ev=>{if(ev.button!==0)return;const link=ev.target.closest('[data-peer]');if(!link)return;pressStart={x:ev.clientX,y:ev.clientY};clearTimeout(pressTimer);pressTimer=setTimeout(()=>openRoomMenu(link),550);});
  pane.addEventListener('pointermove',ev=>{if(pressStart&&Math.hypot(ev.clientX-pressStart.x,ev.clientY-pressStart.y)>10){clearTimeout(pressTimer);pressStart=null;}},{passive:true});
  for(const name of ['pointerup','pointercancel','scroll'])pane.addEventListener(name,()=>{clearTimeout(pressTimer);pressStart=null;},{passive:true,capture:true});
  pane.addEventListener('click',ev=>{if(Date.now()<suppressUntil&&ev.target.closest('[data-peer]')){ev.preventDefault();ev.stopImmediatePropagation();}},true);
 }
 function nativeRoomClick(event){
  if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  const link=event.target.closest?.('a[href]');if(!link||link.target||link.hasAttribute('download'))return;
  const url=new URL(link.href,location.href);if(url.origin!==location.origin||!url.pathname.endsWith('/staff-chat.html'))return;
  const peer=url.searchParams.get('peer');if(StaffChat.nativeOpen(peer,propertyIds)){event.preventDefault();if($('staffPicker')?.open)closePicker();}
 }
 function picker(){if(chatSending)return;const d=$('staffPicker');people();chatTargets.setValue([]);syncChatSelection();$('staffBatchStatus').textContent='';d.showModal();history.pushState({...history.state,staffPicker:true},'',location.href);}
 function closePicker(){if(!$('staffPicker').open)return;$('staffPicker').close();if(history.state?.staffPicker)history.back();}
 function recipientWithProfile(r){const profile=profileCache.get(r.recipient_key)?.profile;if(!profile)return r;const remote=String(r.property_id)!==String(session.propertyId);return {...r,display_name:profile.display_name+(remote&&profile.property_name?' · '+profile.property_name:''),profile_image:profile.profile_image||r.profile_image};}
 async function refreshOwnerProfiles(){await Promise.allSettled(recipients.filter(r=>r.recipient_type==='owner'&&!profilePending.has(r.recipient_key)&&Date.now()-(profileCache.get(r.recipient_key)?.at||0)>60000).map(async r=>{profilePending.add(r.recipient_key);try{const profile=await StaffChat.profile(session,r.recipient_key);if(profile?.display_name)profileCache.set(r.recipient_key,{profile,at:Date.now()});}catch(err){console.warn('Administrator name load',err);}finally{profilePending.delete(r.recipient_key);}}));if($('staffPicker')?.open)people();}
 let chatTargets=null,chatSending=false,groupCreation=null;
 function syncChatSelection(){const n=chatTargets?.value().length||0;$('staffStart').textContent=n>1?`단체 대화 시작 (${n+1}명)`:'대화 시작';$('staffStart').disabled=chatSending||!n;}
 function people(){const choices=recipients.map(recipientWithProfile);if(chatTargets)chatTargets.setItems(choices);else chatTargets=OMSTargetPicker.mount({host:$('staffPeople'),items:choices,ownPropertyId:session.propertyId,title:'대화 상대',embedded:true,onChange:syncChatSelection});syncChatSelection();}
 async function startSelected(){if(chatSending)return;const keys=chatTargets.value();if(!keys.length)return;let peer=keys[0];chatSending=true;chatTargets.setDisabled(true);syncChatSelection();
  try{if(keys.length>1){const signature=[...keys].sort().join(',');if(groupCreation?.signature!==signature)groupCreation={signature,client_id:crypto.randomUUID()};$('staffBatchStatus').textContent='단체 대화를 만드는 중…';const result=await StaffChat.call(session,'create_group',{peers:keys,client_id:groupCreation.client_id});peer=result.peer;groupCreation=null;}
   if(StaffChat.nativeOpen(peer,propertyIds)){closePicker();await load();}else location.href=StaffChat.url(peer);
  }catch(error){$('staffBatchStatus').textContent=error.message;}
  finally{chatSending=false;chatTargets.setDisabled(false);syncChatSelection();}
 }

 return {setProperties(ids){propertyIds=ids;if($('staffRooms'))render();},setQuery(value){query=value.trim().toLowerCase();if($('staffRooms'))render();},init(s,nav){session=s;roomStore=window.OMSPageState?.open(s,'staff-rooms');const saved=roomStore?.read('rooms');if(Array.isArray(saved)){rooms=saved;roomsLoaded=true;}const pane=document.createElement('section');pane.id='staffPane';pane.hidden=true;pane.innerHTML='<div id="staffError" role="status"></div><div id="staffRooms"><div class="empty">대화를 불러오는 중입니다.</div></div>';nav.after(pane);bindRoomMenu(pane);pane.addEventListener('click',nativeRoomClick);if(roomsLoaded)render();
 const menu=document.createElement('dialog');menu.id='staffRoomMenu';menu.className='staff-room-menu oms-action-dialog';menu.setAttribute('aria-labelledby','staffRoomMenuTitle');menu.innerHTML='<div class="oms-action-head"><div><span class="oms-action-kicker">채팅방</span><h2 id="staffRoomMenuTitle"></h2></div><button type="button" class="oms-action-close" id="staffRoomMenuClose" aria-label="닫기">×</button></div><p class="oms-action-note">이 채팅방의 메뉴를 선택해주세요.</p><button type="button" id="staffRoomLeave" class="oms-action-button danger"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M10 4H4v16h6M9 12h11m-4-4 4 4-4 4"/></svg><span>나가기</span></button><p id="staffRoomMenuError" class="oms-action-error" role="alert"></p>';document.body.append(menu);menu.addEventListener('selectstart',ev=>ev.preventDefault());menu.addEventListener('contextmenu',ev=>ev.preventDefault());
 $('staffRoomMenuClose').onclick=()=>menu.close();menu.onclick=ev=>{if(ev.target===menu)menu.close();};
 $('staffRoomLeave').onclick=async()=>{if(!leavingRoom)return;const button=$('staffRoomLeave');button.disabled=true;try{await StaffChat.call(session,'leave',{peer:leavingRoom.peer});menu.close();rooms=rooms.filter(r=>r.peer!==leavingRoom.peer);render();try{window.OMGNative?.refreshMessageBadge?.();}catch{}window.dispatchEvent(new Event('omg:messages-changed'));await load();}catch(error){$('staffRoomMenuError').textContent=error.message;}finally{button.disabled=false;}};const d=document.createElement('dialog');d.id='staffPicker';d.innerHTML='<div class="staff-picker-head"><h2>대화할 사람</h2><button id="staffPickerClose" type="button" aria-label="닫기">×</button></div><div id="staffPeople"></div><p class="staff-batch-help">여러 명을 선택하면 함께 대화하는 단체방이 만들어집니다.</p><p id="staffBatchStatus" role="status"></p><button id="staffStart" type="button" disabled>대화 시작</button>';document.body.append(d);d.addEventListener('click',nativeRoomClick);$('staffStart').onclick=startSelected;$('staffPickerClose').onclick=closePicker;d.oncancel=x=>{x.preventDefault();closePicker();};d.onclick=x=>{if(x.target===d)closePicker();};addEventListener('popstate',()=>d.close());addEventListener('pageshow',()=>load());addEventListener('omg:messages-changed',()=>{if(!window.omsNativeChatOpen)load();});addEventListener('pagehide',()=>clearTimeout(timer));document.addEventListener('visibilitychange',()=>{clearTimeout(timer);if(!document.hidden)load();});load();},show(v){visible=v;$('staffPane').hidden=!v;clearTimeout(timer);load();},update(data){recipients=data.recipients||[];refreshOwnerProfiles();},load,picker,
 async openMessage(item){const v=await StaffChat.call(session,'resolve',{message_id:item.message_id});location.href=StaffChat.url(v.peer);}};
})();
