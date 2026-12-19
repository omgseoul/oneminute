/* Shared navigation for signed-in OMS screens. Existing page controls keep their
   nodes and handlers when the title moves into the compact header. */
(() => {
  const page = location.pathname.split('/').pop();
  if (page === 'guest-chat.html' && new URLSearchParams(location.search).has('p')) return;
  const pages = {
    'app.html': {existing: true},
    'owner-settings.html': {header: '.property-header', name: '숙소정보', existing: true},
    'staff-management.html': {header: '.property-header', name: '계정관리', existing: true},
    'calendar.html': {header: '.calendar-top', name: '캘린더', active: 'calendar'},
    'attendance.html': {header: '.attendance-top', title: '#pageTitle'},
    'mission.html': {header: 'main > .top', title: '#title'},
    'messages.html': {header: 'main > .top', name: '직원 메신저', active: 'staff'},
    'guest-messages.html': {header: 'main > header', title: '#pageTitle', active: 'chat'},
    'online.html': {header: 'main > header', title: '#pageTitle'},
    'guest-ai-settings.html': {header: 'main > .top', title: 'main > h1'},
    'guest-auto-messages.html': {header: 'main > header', title: '.heading h1'},
    'guest-support-settings.html': {header: 'main > .top', title: 'main > h1'},
    'iot-lock-settings.html': {header: 'main > header', title: 'main > h1'},
    'home-display-settings.html': {header: 'main > .top', title: 'main > h1'},
    'employee-profile.html': {title: '.head h1'},
    'contracts.html': {title: '#heading'},
    'task-manager.html': {header: 'main > .top', title: 'main > header h1'},
    'report.html': {header: 'main > .top', title: '#reportTitle'},
    'subscription.html': {title: 'main > h1'},
    'rates.html': {header: 'main > header', title: '.rate-title h1'},
    'revenue.html': {header: 'main > header', title: '.heading h1'},
    'platform-admin.html': {header: '.ops-top', title: '.ops-heading h1'},
    'staff-chat.html': {chat: true, name: '직원 메신저', active: 'staff'},
    'guest-chat.html': {chat: true, name: 'Guest message', active: 'chat'},
    'pms-calendar.html': {pms: true, name: '예약 캘린더', active: 'calendar'}
  };
  const config = pages[page];
  if (!config) return;
  const root = document.documentElement;
  root.classList.add('oms-shell-page');
  root.dataset.omsPage = page.replace('.html', '');
  const content = config.chat ? document.querySelector('.chat-page') : document.querySelector('main');
  if (!content) return;

  let header = config.header && document.querySelector(config.header);
  if (!config.existing) {
    if (!header) {
      header = document.createElement('header');
      if (config.pms) document.getElementById('app').before(header);
      else content.prepend(header);
    }
    const back = header.querySelector('a.home, a.back, a[href="app.html"], #calendarBack')
      || (!config.chat && !config.pms && content.querySelector(':scope > a'));
    if (back) {
      back.classList.add('oms-context-back');
      header.after(back);
    }
    const brand = document.createElement('a');
    brand.className = 'oms-brand'; brand.href = 'app.html'; brand.textContent = 'OMS';
    brand.setAttribute('aria-label', 'OMS 홈');
    header.prepend(brand);
  }
  if (header) {
    header.classList.add('oms-header');
    let title = config.title && document.querySelector(config.title);
    if (!title) { title = document.createElement('h1'); title.textContent = config.name; }
    else if (title.parentElement !== content) title.parentElement.classList.add('oms-heading-source');
    title.classList.add('oms-menu-title');
    header.querySelector('.oms-brand, .property-brand').after(title);
  }
  // Calendar companion tools retain their own row below the shared header.
  if (page === 'calendar.html') {
    const tools = document.createElement('div'); tools.className = 'oms-subtools';
    for (const selector of ['#companionControls','#calendarUpdate','#companionSettings']) {
      const control = content.querySelector(selector); if (control) tools.append(control);
    }
    header.after(tools);
  }
  if (!config.existing && !config.pms && !config.chat) {
    const style = getComputedStyle(content);
    content.style.setProperty('--oms-content-bottom', style.paddingBottom);
    content.classList.add('oms-content');
    const sizeContent = () => {
      root.style.setProperty('--oms-page-width', content.getBoundingClientRect().width + 'px');
    };
    sizeContent();
    if (window.ResizeObserver) new ResizeObserver(sizeContent).observe(content);
    else addEventListener('resize', sizeContent);
  }
  if (config.chat) root.classList.add('oms-chat-shell');
  if (config.pms) root.classList.add('oms-pms-shell');
  // Fixed actions must stay anchored to the viewport during page transitions.
  for (const actions of content.querySelectorAll('.oms-floating-actions')) document.body.append(actions);

  const reserveBottom = nav => {
    const reserve = () => {
      const height = nav.getBoundingClientRect().height;
      if (height > 0) root.style.setProperty('--oms-bottom-height', height + 'px');
    };
    reserve();
    if (window.ResizeObserver) new ResizeObserver(reserve).observe(nav, {box: 'border-box'});
    else addEventListener('resize', reserve);
  };
  if (config.existing) reserveBottom(document.querySelector('.home-bottom,.property-bottom'));

  if (!config.existing) {
    const paths = {
      home: '<path d="m3 10 9-7 9 7v10H3Z M9 20v-7h6v7"/>',
      calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M7 14h3M14 14h3M7 18h3"/>',
      chat: '<path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z M8 11h.01M12 11h.01M16 11h.01"/>',
      staff: '<path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z M8 9h8M8 13h5"/>',
      more: '<path d="M4 6h16M4 12h16M4 18h16"/>'
    };
    const nav = document.createElement('nav');
    nav.className = 'oms-bottom'; nav.setAttribute('aria-label', '빠른 이동');
    const items = [['home','홈','app.html'],['calendar','캘린더','calendar.html'],['chat','게스트 대화','guest-messages.html#inbox'],['staff','직원 메신저','messages.html'],['more','더보기']];
    for (const [key, label, href] of items) {
      const item = document.createElement(href ? 'a' : 'button');
      if (href) item.href = href;
      else { item.type = 'button'; item.id = 'omsMoreButton'; item.setAttribute('aria-haspopup','dialog'); item.setAttribute('aria-controls','omsMore'); }
      if (key === (config.active || 'more')) item.setAttribute('aria-current','page');
      item.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + paths[key] + '</svg><span>' + label + '</span>';
      nav.append(item);
    }
    document.body.append(nav);
    const dialog = document.createElement('dialog');
    dialog.id = 'omsMore'; dialog.setAttribute('aria-labelledby','omsMoreTitle');
    dialog.innerHTML = '<header><strong id="omsMoreTitle">더보기</strong><button type="button" aria-label="닫기">×</button></header><div class="oms-more-links"></div>';
    document.body.append(dialog);
    nav.querySelector('#omsMoreButton').onclick = () => {
      const owner = window.omgSession?.get()?.sessionKind === 'owner';
      const links = [['할 일','mission.html'],['근태관리','attendance.html'],['온라인 관리','online.html'], ...(owner ? [['숙소정보','owner-settings.html'],['계정관리','staff-management.html'],['예약 캘린더','pms-calendar.html'],['요금 관리','rates.html'],['매출 관리','revenue.html']] : [['내 정보','employee-profile.html']])];
      const list = dialog.querySelector('.oms-more-links'); list.replaceChildren();
      for (const [label, href] of links) { const a = document.createElement('a'); a.href = href; a.textContent = label; if (href === page) a.setAttribute('aria-current','page'); list.append(a); }
      dialog.showModal();
    };
    dialog.querySelector('button').onclick = () => dialog.close();
    reserveBottom(nav);
  }
  if (config.pms && window.ResizeObserver) {
    new ResizeObserver(() => root.style.setProperty('--oms-header-height', header.getBoundingClientRect().height + 'px')).observe(header);
  }
})();
