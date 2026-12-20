(() => {
  const categoryLabels = {
    ai: 'AI 자동답변 건',
    booking: '예약 발생',
    cancel: '취소 발생',
    attendance: '직원 근태 (출퇴근)'
  };
  const eventLabels = {
    online_ai: '자동응답', qr_ai: '자동응답',
    booking: '예약', cancel: '취소', checkin: '출근', checkout: '퇴근'
  };
  const byId = id => document.getElementById(id);
  const sectionPaths = {
    tasks:'<path d="m3 6 2 2 3-3m3 2h10M3 16l2 2 3-3m3 2h10"/>',
    schedule:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18M7 14h3m4 0h3m-10 4h3"/>',
    cleaning:'<path d="m14 11 6-8a1.5 1.5 0 0 1 2 2l-6 8M9 10l8 6-7 7-8-6 7-7Zm-3 6-2 3m6 0-2 3m5-1-1 1"/>',
    events:'<path d="M5 5v14M11 5h10m-10 7h8m-8 7h6"/><circle cx="5" cy="5" r="2" fill="currentColor" stroke="none"/><circle cx="5" cy="12" r="2" fill="currentColor" stroke="none"/><circle cx="5" cy="19" r="2" fill="currentColor" stroke="none"/>'
  };
  const icon = kind => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+sectionPaths[kind]+'</svg>';

  async function request(session, preference, feed = false, propertyIds = null) {
    const {data, error} = await omgSupabase.rpc('oms_home_display_v4', {
      p_access_token: session.accessToken,
      p_preferences: preference || null,
      p_feed: feed,
      p_property_ids: propertyIds
    });
    if (error || !data?.ok) throw Error(data?.message || '홈화면 정보를 불러오지 못했습니다.');
    return data;
  }

  const sectionIds = {tasks:'todayOverview', schedule:'homeSchedule', menu:'mainMenu', cleaning:'homeCleaning', events:'homeEventsDisplay', staff:'homeStaffDisplay'};
  function layoutOrder(data) {
    const legacy = [...(data.today_visible === false ? [] : ['today']), 'menu', 'cleaning', ...(data.sections || ['staff'])];
    const order = [...new Set((data.layout_sections || legacy).flatMap(key=>key==='today'?['tasks','schedule']:[key]).filter(key => key in sectionIds))];
    if (!order.includes('menu')) order.unshift('menu');
    return order;
  }

  async function settings(form) {
    const session = await omgSession.require({allowCompleted:true});
    if (!session || session.sessionKind !== 'owner') {
      location.replace('app.html');
      return;
    }
    const sectionFields = [...form.querySelectorAll('[data-home-section]')];
    const categoryFields = byId('homeEventCategories');
    const status = byId('homeDisplayStatus');
    for(const help of form.querySelectorAll('[data-section-help]')){
      const description=byId(help.getAttribute('aria-controls'));
      help.onclick=()=>{description.hidden=!description.hidden;help.setAttribute('aria-expanded',String(!description.hidden));};
    }
    const eventToggle = byId('homeEventSettingsToggle');
    let eventExpanded = false;
    eventToggle.onclick = () => {
      eventExpanded = !eventExpanded;
      render();
    };
    let order = [], positions = [], dragging = null;
    const list = byId('homeSectionList');
    const rows = new Map([...list.querySelectorAll('[data-section-row]')].map(row=>[row.dataset.sectionRow,row]));
    function move(key,index) {
      const from=positions.indexOf(key);if(from===index||index<0||index>=positions.length)return;
      positions.splice(from,1);positions.splice(index,0,key);
      order=positions.filter(k=>order.includes(k));render();
    }
    list.addEventListener('keydown',event=>{
      const handle=event.target.closest('[data-drag]');if(!handle||!['ArrowUp','ArrowDown'].includes(event.key))return;
      event.preventDefault();move(handle.dataset.drag,positions.indexOf(handle.dataset.drag)+(event.key==='ArrowUp'?-1:1));handle.focus();
    });
    list.addEventListener('pointerdown',event=>{
      const handle=event.target.closest('[data-drag]');if(!handle||event.button!==0||handle.disabled)return;
      event.preventDefault();handle.focus();dragging={key:handle.dataset.drag,id:event.pointerId,before:[...positions]};
      list.setPointerCapture(event.pointerId);rows.get(dragging.key).classList.add('dragging');
    });
    list.addEventListener('pointermove',event=>{
      if(!dragging||event.pointerId!==dragging.id)return;
      const target=document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-section-row]');
      if(target&&list.contains(target))move(dragging.key,positions.indexOf(target.dataset.sectionRow));
    });
    const finishDrag=event=>{
      if(!dragging||event.pointerId!==dragging.id)return;
      const drag=dragging;dragging=null;
      if(event.type==='pointercancel'){positions=drag.before;order=positions.filter(k=>order.includes(k));render();}
      rows.get(drag.key).classList.remove('dragging');
      if(list.hasPointerCapture(event.pointerId))list.releasePointerCapture(event.pointerId);
      rows.get(drag.key).querySelector('[data-drag]').focus();
    };
    list.addEventListener('pointerup',finishDrag);list.addEventListener('pointercancel',finishDrag);

    for (const [key, label] of Object.entries(categoryLabels)) {
      const field = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = key;
      field.append(input, label);
      categoryFields.append(field);
    }
    function render() {
      for (const input of sectionFields) {
        const index = order.indexOf(input.value);
        input.checked = index >= 0;
        const row=rows.get(input.value);row.querySelector('output').textContent=index<0?'숨김':(index+1)+'번째';row.classList.toggle('is-hidden',index<0);
        if(input.value==='menu')input.disabled=true;
      }
      for(const key of positions)list.append(rows.get(key));
      eventToggle.disabled = !order.includes('events');
      if (eventToggle.disabled) eventExpanded = false;
      categoryFields.hidden = !eventExpanded;
      eventToggle.setAttribute('aria-expanded', String(eventExpanded));
      eventToggle.setAttribute('aria-label', 'Feed 항목 ' + (eventExpanded ? '접기' : '펼치기'));
    }
    for (const input of sectionFields) input.onchange = () => {
      order = order.filter(key => key !== input.value);
      if (input.checked||input.value==='menu') order.push(input.value);
      order=positions.filter(k=>order.includes(k));
      render();
    };
    const data = await request(session);
    order = layoutOrder(data);
    positions=[...order,...sectionFields.map(f=>f.value).filter(k=>!order.includes(k))];
    for (const input of categoryFields.querySelectorAll('input')) input.checked = data.categories.includes(input.value);
    render();
    form.hidden = false;
    form.onsubmit = async event => {
      event.preventDefault();
      if (!order.includes('menu')) {
        status.textContent = '기본메뉴는 반드시 선택해주세요.';
        form.querySelector('[value="menu"]').focus();
        return;
      }
      const button = form.querySelector('button[type=submit]');
      button.disabled = true;
      try {
        await request(session, {layout_sections:order, categories:[...categoryFields.querySelectorAll('input:checked')].map(input => input.value)});
        status.textContent = '저장했습니다.';
      } catch (error) { status.textContent = error.message; }
      finally { button.disabled = false; }
    };
  }

  function eventLink(item, property) {
    const target = encodeURIComponent(item.target), branch = encodeURIComponent(property);
    if (item.kind === 'booking' || item.kind === 'cancel') return 'online.html#booking-data?property='+branch+'&booking='+target+(item.booking_day?'&day='+encodeURIComponent(item.booking_day):'');
    if (item.kind === 'online_ai') return 'guest-messages.html#thread/'+target+'?property='+branch;
    if (item.kind === 'qr_ai') return 'guest-chat.html?room='+target;
    return 'messages.html?tab=reports';
  }

  function stayDate(value) {
    const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
    return date ? date[2] + '/' + date[3] : '';
  }

  function eventRow(item, property, clock) {
    const link = document.createElement('a');
    const field = (className, value) => {
      const span = document.createElement('span');
      span.className = className;
      span.textContent = value;
      return span;
    };
    const name = item.label || '이름 미등록';
    const arrival = stayDate(item.arrival), departure = stayDate(item.departure);
    const dates = arrival && departure ? arrival + '-' + departure : '';
    const kind = eventLabels[item.kind] || '이벤트';
    const time = document.createElement('time');
    time.dateTime = item.at_time;
    const {month, day, hour, minute} = Object.fromEntries(
      clock.formatToParts(new Date(item.at_time)).map(part => [part.type, part.value])
    );
    time.textContent = hour + ':' + minute;
    const date = month + '/' + day;
    const isReply = item.kind === 'online_ai' || item.kind === 'qr_ai';
    link.href = eventLink(item, property);
    if (isReply) {
      const channel = item.kind === 'online_ai' ? '온라인' : '현장';
      const topic = item.reply_topic || '—';
      link.className = 'home-event-reply';
      link.title = [item.property_name, kind, channel, topic, date, time.textContent].filter(Boolean).join(' · ');
      link.append(field('home-event-property', item.property_name || ''), field('home-event-kind', kind),
        field('home-event-reply-channel', channel), field('home-event-name', topic),
        field('home-event-stay', date), time);
      return link;
    }
    link.title = [item.property_name, kind, name, dates, item.channel, time.textContent].filter(Boolean).join(' · ');
    link.append(field('home-event-property', item.property_name || ''), field('home-event-kind', kind), field('home-event-name', name));
    link.append(field('home-event-stay', dates));
    const source = field('home-event-source', '');
    if (item.channel && window.OMSGuestMessageCard) source.append(OMSGuestMessageCard.channelIcon(item.channel));
    link.append(source);
    link.append(time);
    return link;
  }

  function keepPickerInView(picker) {
    const button = picker.root.querySelector('button');
    const panel = picker.root.querySelector('.property-picker-panel');
    panel.classList.add('home-event-dropdown');
    if (typeof panel.showPopover === 'function') panel.setAttribute('popover', 'manual');
    let visible = false;
    function position() {
      if (!visible) return;
      const bounds = button.getBoundingClientRect();
      const viewport = window.visualViewport;
      const left = viewport?.offsetLeft || 0, top = viewport?.offsetTop || 0;
      const width = viewport?.width || innerWidth, height = viewport?.height || innerHeight;
      const menuWidth = Math.min(230, width - 16);
      const below = top + height - bounds.bottom - 12, above = bounds.top - top - 12;
      const upward = below < Math.min(panel.scrollHeight, 230) && above > below;
      const maxHeight = Math.max(0, Math.min(230, upward ? above : below));
      panel.style.width = menuWidth + 'px';
      panel.style.left = Math.max(left + 8, Math.min(bounds.left, left + width - menuWidth - 8)) + 'px';
      panel.style.maxHeight = maxHeight + 'px';
      panel.style.top = (upward ? bounds.top - 4 - Math.min(panel.scrollHeight, maxHeight) : bounds.bottom + 4) + 'px';
    }
    const observer = new MutationObserver(() => {
      const open = !panel.hidden;
      if (visible === open) return;
      visible = open;
      button.setAttribute('aria-expanded', String(open));
      if (panel.hasAttribute('popover')) {
        if (open && !panel.matches(':popover-open')) panel.showPopover();
        if (!open && panel.matches(':popover-open')) panel.hidePopover();
      }
      position();
    });
    observer.observe(panel, {attributes:true, attributeFilter:['hidden']});
    // Follow real row-count changes without expanding the card when opening its picker.
    const summary=button.closest('.today-overview');
    const summaryResize=summary&&window.ResizeObserver?new ResizeObserver(position):null;
    if(summaryResize)summaryResize.observe(summary);
    const escape = event => {
      if (visible && event.key === 'Escape') { event.preventDefault(); picker.close(); button.focus(); }
    };
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    window.visualViewport?.addEventListener('resize', position);
    window.visualViewport?.addEventListener('scroll', position);
    document.addEventListener('keydown', escape);
    return () => {
      observer.disconnect();
      summaryResize?.disconnect();
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
      window.visualViewport?.removeEventListener('resize', position);
      window.visualViewport?.removeEventListener('scroll', position);
      document.removeEventListener('keydown', escape);
    };
  }

  let activeHomeLayout = null;
  async function mount(session) {
    const staff = byId('homeStaffDisplay'), events = byId('homeEventsDisplay'), list = byId('homeEventsList');
    if (!staff || !events || !['owner','staff'].includes(session.sessionKind)) return;
    const isOwner = session.sessionKind === 'owner';
    const pickerHost = byId('homeEventPicker'), parent = byId('homeSections');
    const panels = Object.fromEntries(Object.entries(sectionIds).map(([key,id]) => [key,byId(id)]));
    let currentOrder = [], layoutRevision = 0, layoutReady = false, savingLayout = false, layoutError = '';
    const restorePositions = new Map();
    const notifyLayout = () => dispatchEvent(new Event('omg:home-layout-changed'));
    const currentSession = () => {
      const current = window.omgSession?.get?.();
      return activeHomeLayout === controls && (!window.omgSession?.get ||
        current?.accessToken === session.accessToken && current?.propertyId === session.propertyId);
    };
    function applyLayout(data) {
      const order = layoutOrder(data).filter(key => isOwner || key !== 'events');
      currentOrder = order;
      for (const [key,panel] of Object.entries(panels)) if (panel) panel.hidden = !order.includes(key);
      if (!parent) return;
      const desired = [...order, ...Object.keys(panels).filter(key => !order.includes(key))].map(key => panels[key]).filter(Boolean);
      desired.forEach((panel,index) => { panel.style.order = String(index); });
      const current = [...parent.children].filter(node => Object.values(panels).includes(node));
      if (desired.some((panel,index) => panel !== current[index])) {
        const anchor = byId('workingSection');
        for (const panel of desired) parent.insertBefore(panel, anchor);
      }
      notifyLayout();
    }
    const snapshot = window.OMSHomeSnapshot;
    const controls = {
      state: () => ({ready:layoutReady, saving:savingLayout, canEdit:isOwner, sections:[...currentOrder], error:layoutError}),
      refresh: () => update(),
      async setVisible(key, visible) {
        if (!['tasks','schedule','cleaning','staff'].includes(key) || !currentSession()) return;
        if (!isOwner) throw Error('홈화면 설정은 관리자만 변경할 수 있습니다.');
        if (savingLayout) return;
        savingLayout = true; layoutRevision++; layoutError = ''; notifyLayout();
        try {
          // Read before writing so a quick toggle preserves the latest order and Feed categories.
          const latest = await request(session);
          if (!currentSession()) return;
          if (!Array.isArray(latest.categories)) throw Error('홈화면 설정을 불러오지 못했습니다. 다시 시도해주세요.');
          const order = layoutOrder(latest), next = order.filter(section => section !== key);
          if (visible) {
            const defaults = Object.keys(sectionIds), index = defaults.indexOf(key);
            const position = restorePositions.get(key) || {after:defaults.slice(index+1), before:defaults.slice(0,index).reverse()};
            const after = position.after.find(section => next.includes(section));
            const before = position.before.find(section => next.includes(section));
            const at = order.includes(key) ? order.indexOf(key) : after ? next.indexOf(after) : before ? next.indexOf(before)+1 : next.length;
            next.splice(at, 0, key);
          } else if (order.includes(key)) {
            const at = order.indexOf(key);
            restorePositions.set(key, {after:order.slice(at+1), before:order.slice(0,at).reverse()});
          }
          const data = await request(session, {layout_sections:next, categories:latest.categories});
          if (!currentSession()) return;
          layoutReady = true; layoutError = '';
          applyLayout(data);
          snapshot?.write('homeLayout', {layout_sections:layoutOrder(data)});
        } catch (error) {
          if (currentSession()) layoutError = error.message || '저장하지 못했습니다. 다시 시도해주세요.';
          throw error;
        } finally {
          savingLayout = false; layoutRevision++;
          if (currentSession()) { notifyLayout(); if (queued && !busy) { queued = false; update(); } }
        }
      }
    };
    activeHomeLayout = controls;
    const savedLayout = snapshot?.read('homeLayout');
    if (savedLayout) applyLayout(savedLayout);
    const selectionKey = 'oms:home-event-branches:' + (session.ownerId || '') + ':' + (session.propertyId || '');
    let selected = null;
    try {
      const saved = JSON.parse(localStorage.getItem(selectionKey));
      if (Array.isArray(saved) && saved.every(id => typeof id === 'string')) selected = saved;
    } catch { /* User may block local storage. */ }
    let selectionRevision=0;
    let busy = false, queued = false, signature = '', picker = null, stopPickerPositioning = null, branchSignature = '';
    const paintBadge = () => {
        if(!picker)return;const button = picker.root.querySelector('button');
        button.innerHTML = icon('events');
        button.title = 'Feed 지점 선택';
        button.setAttribute('aria-label', 'Feed 지점 선택');
      };
    function renderPicker(branches, ownProperty) {
      if (!pickerHost || !window.omgPropertySelector?.mountMulti || !branches?.length) return;
      const next = JSON.stringify(branches);
      if (next === branchSignature) return;
      branchSignature = next;
      stopPickerPositioning?.();
      picker?.destroy();

      picker = omgPropertySelector.mountMulti({
        host:pickerHost,
        items:branches.map(b => ({value:b.id, label:b.name})),
        title:'Feed 지점',
        allLabel:'전체 지점',
        selectedValues:selected ?? [ownProperty],
        onChange(ids) {
          selected = ids;selectionRevision++;
          paintBadge();
          try { localStorage.setItem(selectionKey, JSON.stringify(ids)); } catch {}
          update();
        }
      });
      stopPickerPositioning = keepPickerInView(picker);
      paintBadge();
    }
    async function refresh() {
      if (document.hidden || !currentSession()) return;
      if (busy || savingLayout) { queued = true; return; }
      busy = true;
      const revision=selectionRevision, layoutVersion=layoutRevision;
      try {
        const requested=selected===null?null:[...selected];
        const data = await request(session, null, isOwner, isOwner ? requested : null);
        if(revision!==selectionRevision || layoutVersion!==layoutRevision || !currentSession())return;
        layoutReady = true; layoutError = '';
        applyLayout(data);
        snapshot?.write('homeLayout', {layout_sections:layoutOrder(data)});
        if (!isOwner) return;
        renderPicker(data.branches, data.property_id);
        if (events.hidden) picker?.close();
        const scopedEvents=(data.events||[]).filter(item=>selected===null||selected.includes(String(item.property_id||data.property_id)));
        const next = JSON.stringify(scopedEvents);
        if (next === signature) return;
        signature = next;
        const clocks = new Map();
        const rows = scopedEvents.map(item => {
          const zone = item.timezone || session.timezone || 'Asia/Seoul';
          if (!clocks.has(zone)) clocks.set(zone, new Intl.DateTimeFormat('ko-KR', {
            timeZone:zone, month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23'
          }));
          return eventRow(item, item.property_id || data.property_id, clocks.get(zone));
        });
        const position = list.scrollTop;
        list.replaceChildren(...rows);
        if (!rows.length) list.textContent = '최근 활동 기록이 없습니다.';
        list.scrollTop = position;
      } catch (error) {
        if (revision===selectionRevision && layoutVersion===layoutRevision && currentSession()) { layoutError = error.message; notifyLayout(); }
        throw error;
      } finally { busy = false; if (queued && !savingLayout && currentSession()) { queued = false; update(); } }
    }
    const update = () => refresh().catch(() => {});
    addEventListener('pageshow', update);
    document.addEventListener('visibilitychange', update);
    setInterval(update, 45000);
    await refresh();
  }
  window.OMSHomeDisplay = {mount, keepPickerInView, icon,
    layoutState: () => activeHomeLayout?.state(),
    refreshLayout: () => activeHomeLayout?.refresh(),
    setSectionVisible: (key, visible) => activeHomeLayout?.setVisible(key, visible)
  };
  for(const [selector,kind] of [['#homeTodayPicker button','tasks'],['#homeSchedulePicker button','schedule'],['#homeEventPicker button','events']]){
    const button=document.querySelector(selector);if(button)button.innerHTML=icon(kind);
  }
  const form = byId('homeDisplayForm');
  if (form) settings(form).catch(error => { byId('homeDisplayStatus').textContent = error.message; });
})();

