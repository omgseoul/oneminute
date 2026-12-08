(()=>{
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function dialog(title,body){const d=document.createElement('dialog');d.className='pin-dialog booking-value-dialog';d.innerHTML=`<form method="dialog"><button class="pin-close" aria-label="닫기">×</button></form><h3>${esc(title)}</h3>${body}`;document.body.append(d);d.addEventListener('close',()=>d.remove());d.showModal();return d;}
 function field(label,value,wide=false){return `<p class="booking-detail-field${wide?' booking-detail-wide':''}"><span>${esc(label)} :</span> <strong><button type="button" class="booking-inline-value" data-full-label="${esc(label)}" data-full-value="${esc(value)}" title="${esc(value)}">${esc(value)}</button></strong></p>`;}
 const selectedPresets=state=>(state?.selected||[]).map(code=>(state.icon_presets||[]).find(x=>x.code===code)).filter(Boolean);
 const emptyIcon='<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 7v10M7 12h10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
 const glyph=x=>`<i class="fas fa-${esc(x.icon)}" aria-hidden="true"></i>`;
 function grid(state,editable=true){const selected=selectedPresets(state);return selected.map(x=>`<button type="button" class="booking-icon-tile" data-remove-code="${esc(x.code)}" aria-label="${esc(x.label||x.code)} 아이콘 삭제" title="${esc(x.label||x.code)}" ${editable?'':'disabled'}>${glyph(x)}</button>`).join('')+(selected.length<4?`<button type="button" class="booking-icon-add" aria-label="예약 아이콘 추가" aria-expanded="false" title="예약 아이콘 추가" ${editable?'':'disabled'}>${emptyIcon}</button>`:'');}
 function iconPicker(b,d={}){return `<section class="booking-icon-section"><div class="booking-icon-grid" role="group" aria-label="예약 아이콘">${grid(d)}</div><div class="booking-icon-options" hidden role="menu" aria-label="예약 아이콘 선택"></div><span class="booking-icon-status" role="status"></span></section>`;}
 function render(b,d,timezone='Asia/Seoul'){
  const rows=d.room_history||[{room:b.room_name||'미배정',source:'baseline'}],fmt=v=>new Intl.DateTimeFormat('ko-KR',{timeZone:timezone,month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(v));
  return `<div class="booking-annotations booking-detail-wide"><section class="booking-room-history"><h4>객실배정내역 :</h4><div class="booking-room-history-rows" tabindex="0" aria-label="객실배정내역">${rows.map(x=>`<div><button type="button" class="booking-inline-value" data-full-label="객실" data-full-value="${esc(x.room)}">${esc(x.room)}${/호$|미배정/.test(x.room)?'':'호'}</button><button type="button" class="booking-history-time" data-full-label="객실 배정 확인 시각" data-full-value="${esc(x.observed_at?new Intl.DateTimeFormat('ko-KR',{timeZone:timezone,dateStyle:'medium',timeStyle:'medium'}).format(new Date(x.observed_at))+' · OMS가 배정을 확인한 시각입니다.':'기록을 시작하기 전 배정으로, 실제 배정 시각은 확인할 수 없습니다.')}" title="${x.observed_at?'OMS 확인 시각':'이전 배정 시각 미확인'}">${x.observed_at?esc(fmt(x.observed_at)):'시각 미확인'}</button></div>`).join('')}</div>${d.history_warning?`<small>${esc(d.history_warning)}</small>`:''}</section></div>`;
 }
 const observed=new Set();
 const resize=typeof ResizeObserver==='function'?new ResizeObserver(entries=>{for(const {target} of entries)fit(target);}):null;
 function fit(el){el.style.fontSize='';if(el.clientWidth&&el.scrollWidth>el.clientWidth)el.style.fontSize='11px';}
 function bind(host,b,{call,editable=true,detail={},onChange}){
  for(const el of observed)if(!el.isConnected){resize?.unobserve(el);observed.delete(el);}
  host.querySelectorAll('[data-full-value]').forEach(el=>{el.onclick=()=>dialog(el.dataset.fullLabel,`<p class="booking-value-full">${esc(el.dataset.fullValue)}</p>`);if(el.classList.contains('booking-inline-value')){fit(el);resize?.observe(el);observed.add(el);}});
  const section=host.querySelector('.booking-icon-section');if(!section)return;
  const tiles=section.querySelector('.booking-icon-grid'),options=section.querySelector('.booking-icon-options'),status=section.querySelector('.booking-icon-status');
  let state=detail,busy=false,open=false;
  const request=(action,data={})=>call(action,{booking_id:b.id,...data},b.property_id);
  const canEdit=()=>editable&&state?.can_edit!==false;
  function setOpen(value){open=value;options.hidden=!value;tiles.querySelector('.booking-icon-add')?.setAttribute('aria-expanded',String(value));}
  function display(){
   tiles.innerHTML=grid(state,canEdit());
   tiles.classList.toggle('has-icons',selectedPresets(state).length>0);
   tiles.querySelector('.booking-icon-add')?.addEventListener('click',async()=>{if(busy)return;setOpen(!open);if(open)await load();});
   tiles.querySelectorAll('[data-remove-code]').forEach(button=>button.onclick=()=>remove(button.dataset.removeCode));
   const choices=(state?.icon_presets||[]).filter(x=>!(state.selected||[]).includes(x.code));
   options.innerHTML=choices.length?choices.map(x=>`<button type="button" class="booking-icon-choice" role="menuitem" data-code="${esc(x.code)}" ${canEdit()?'':'disabled'}>${glyph(x)}<span>${esc(x.label||x.code)}</span></button>`).join(''):'<p>추가할 아이콘이 없습니다.</p>';
   options.insertAdjacentHTML('beforeend',`${state?.using_default_presets?'<p>Beds24 표시 설정은 목록 설정에서 복사하세요.</p>':''}${canEdit()?'<button type="button" class="booking-icon-config">목록 설정</button>':''}`);
   options.querySelectorAll('[data-code]').forEach(button=>button.onclick=()=>apply(button.dataset.code,true));
   options.querySelector('.booking-icon-config')?.addEventListener('click',configure);
   if(selectedPresets(state).length>=4)open=false;setOpen(open);
  }
  async function remember(value){state=value;await onChange?.(value);}
  async function load(){if(busy)return;busy=true;options.innerHTML='<p>현재 아이콘 확인 중…</p>';try{await remember(await request('booking_icon_options'));display();}catch(e){options.innerHTML=`<p>${esc(e.message)}</p><button type="button">다시 확인</button>`;options.querySelector('button').onclick=load;}finally{busy=false;}}
  async function apply(code,enabled,d=null){if(busy)return;busy=true;section.setAttribute('aria-busy','true');section.querySelectorAll('button').forEach(x=>x.disabled=true);if(d)d.querySelectorAll('button').forEach(x=>x.disabled=true);status.textContent='저장 중…';
   try{await remember(await request('booking_icon_set',{code,enabled}));d?.close();open=false;status.textContent='';display();}
   catch(e){status.textContent='저장 실패';if(d)d.querySelector('.error').textContent=e.message;else{options.innerHTML=`<p role="alert">${esc(e.message)}</p><button type="button" class="booking-icon-retry">다시 확인</button>`;setOpen(true);options.querySelector('button').onclick=load;} }
   finally{busy=false;section.removeAttribute('aria-busy');section.querySelectorAll('button').forEach(x=>x.disabled=!canEdit());if(d?.isConnected)d.querySelectorAll('button').forEach(x=>x.disabled=false);}
  }
  function remove(code){if(busy||!canEdit())return;const preset=selectedPresets(state).find(x=>x.code===code);if(!preset)return;const d=dialog('아이콘을 삭제하시겠습니까?',`<div class="booking-icon-delete-preview">${glyph(preset)}</div><p class="booking-icon-delete-label">${esc(preset.label||preset.code)}</p><p>이 예약에서 선택한 아이콘을 제거합니다.</p><p class="error" role="alert"></p><div class="booking-icon-dialog-actions"><button type="button" data-cancel>취소</button><button type="button" class="primary" data-delete>삭제</button></div>`);d.querySelector('[data-cancel]').onclick=()=>d.close();d.querySelector('[data-delete]').onclick=()=>apply(code,false,d);}
  function configure(){const d=dialog('Beds24 아이콘 목록',`<p>Beds24 → Settings → Account → Preferences → Booking Info Code Presets에 아래 목록과 동일하게 입력해주세요. 기존 항목은 유지하고 같은 코드의 아이콘만 맞춰주세요.</p><p><strong>Booking Show Icons → Yes</strong>로 설정해야 Beds24 달력에도 표시됩니다.</p><button type="button" class="booking-presets-copy">Beds24 설정 복사</button><form class="booking-presets-form"><textarea aria-label="아이콘 코드 목록" rows="5" placeholder="CODE I-icon">${esc((state.icon_presets||[]).map(x=>x.code+' I-'+x.icon+(x.label!==x.code?' |'+x.label:'')).join('\n'))}</textarea><p>목록만 등록하며, 예약의 아이콘은 선택할 때 적용됩니다.</p><p class="error" role="status"></p><button type="submit" class="primary">목록 저장</button></form>`);d.querySelector('.booking-presets-copy').onclick=async()=>{const form=d.querySelector('.booking-presets-form'),text=form.querySelector('textarea').value.split(/\r?\n/).map(x=>x.split('|')[0].trim()).filter(Boolean).join('\n');try{await navigator.clipboard.writeText(text);form.querySelector('.error').textContent='복사했습니다. Beds24의 Booking Info Code Presets에 입력해주세요.';}catch{const input=form.querySelector('textarea');input.focus();input.select();form.querySelector('.error').textContent='목록을 길게 눌러 복사해주세요.';}};d.querySelector('.booking-presets-form').onsubmit=async e=>{e.preventDefault();const submit=e.target.querySelector('[type=submit]');submit.disabled=true;try{await request('booking_icon_presets',{presets:e.target.querySelector('textarea').value});d.close();await load();}catch(err){e.target.querySelector('.error').textContent=err.message;}finally{submit.disabled=false;}};}
  display();
  // Old snapshots may lack selection data. Read once, never wait for the menu click.
  if(!Array.isArray(state?.selected))load();
  section.addEventListener('booking-icons-close',()=>setOpen(false));
  section.addEventListener('keydown',e=>{if(e.key==='Escape'){setOpen(false);tiles.querySelector('.booking-icon-add')?.focus();}});
 }
 document.addEventListener('pointerdown',e=>{document.querySelectorAll('.booking-icon-section').forEach(section=>{if(!section.contains(e.target))section.dispatchEvent(new Event('booking-icons-close'));});});
 window.OMSBookingAnnotations={field,render,iconPicker,bind};
})();
