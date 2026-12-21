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
    'mission.html': {header: 'main > .top', title: '#title', active: 'tasks'},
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
  const appMode = new URLSearchParams(location.search).get('app');
  const calendarApp = !!window.OMSCalendarAndroid
    || (page === 'calendar.html' && appMode === 'calendar')
    || (page === 'mission.html' && ['calendar-todo','todo'].includes(appMode));
  const root = document.documentElement;
  root.classList.toggle('oms-calendar-app', calendarApp);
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
    brand.className = 'oms-brand'; brand.href = calendarApp ? 'calendar.html?app=calendar' : 'app.html'; brand.textContent = 'OMS';
    brand.setAttribute('aria-label', calendarApp ? '캘린더 홈' : 'OMS 홈');
    header.prepend(brand);
  }
  if (header) {
    header.classList.add('oms-header');
    // Reuse the home's exact wordmark, including the gray third of the O.
    const brand = header.querySelector('.oms-brand, .property-brand');
    const wordmark = document.createElement('img');
    wordmark.className = 'oms-wordmark';
    wordmark.src = 'oms-header-wordmark.svg?v=20261220-navy-gray-logo';
    wordmark.alt = 'OMS'; wordmark.width = 250; wordmark.height = 84;
    brand.replaceChildren(wordmark);
    let title = config.title && document.querySelector(config.title);
    if (!title) { title = document.createElement('h1'); title.textContent = config.name; }
    else if (title.parentElement !== content) title.parentElement.classList.add('oms-heading-source');
    title.classList.add('oms-menu-title');
    brand.after(title);
  }
  // The standalone Calendar app keeps its filters and settings inside the header.
  if (page === 'calendar.html' && !calendarApp) {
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
    nav.classList.add('oms-boot-nav');
    const reserve = () => {
      const height = nav.getBoundingClientRect().height;
      if (height > 0) root.style.setProperty('--oms-bottom-height', height + 'px');
    };
    reserve();
    if (window.ResizeObserver) new ResizeObserver(reserve).observe(nav, {box: 'border-box'});
    else addEventListener('resize', reserve);
  };
  if (config.existing) reserveBottom(document.querySelector('.home-bottom,.property-bottom'));

  if (!config.existing && !calendarApp) {
    const paths = {
      home: '<path d="m3 10 9-7 9 7v10H3Z M9 20v-7h6v7"/>',
      calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M7 14h3M14 14h3M7 18h3"/>',
      chat: '<path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z M8 11h.01M12 11h.01M16 11h.01"/>',
      staff: '<path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z M8 9h8M8 13h5"/>',
      tasks: '<path d="m3 6 2 2 3-3m3 2h10M3 16l2 2 3-3m3 2h10"/>'
    };
    const nav = document.createElement('nav');
    nav.className = 'oms-bottom oms-nav'; nav.setAttribute('aria-label', '빠른 이동');
    const items = [['home','홈','app.html'],['tasks','할 일','mission.html'],['calendar','캘린더','calendar.html'],['chat','게스트 대화','guest-messages.html#inbox'],['staff','직원 메신저','messages.html']];
    for (const [key, label, href] of items) {
      const item = document.createElement('a'); item.href = href; item.dataset.navKey = key;
      if (key === config.active) item.setAttribute('aria-current','page');
      let badges = '';
      if (key === 'chat') badges = '<span class="oms-nav-badges" aria-live="polite"><span data-nav-count="guest" class="oms-nav-badge" style="display:none">0</span></span>';
      if (key === 'staff') badges = '<span class="oms-nav-badges" aria-live="polite" aria-atomic="true"><span data-nav-count="staff" class="oms-nav-badge" style="display:none">0</span><span data-nav-count="bot" class="oms-nav-badge" style="display:none">0</span></span>';
      item.innerHTML = '<span class="oms-nav-top"><svg viewBox="0 0 24 24" aria-hidden="true">' + paths[key] + '</svg>' + badges + '</span><span class="oms-nav-label">' + label + '</span>';
      nav.append(item);
    }
    document.body.append(nav);
    reserveBottom(nav);
  }
  // Keep transient page notices out of document flow. The source nodes stay in
  // place so existing controllers and hidden-view boundaries remain intact.
  const statusSelector = '[data-oms-status], #staffError, #reportError';
  if (document.querySelector(statusSelector) || page === 'messages.html') {
    const statusHost = document.createElement('div');
    statusHost.className = 'oms-status-notices';
    statusHost.setAttribute('aria-label', '상태 안내');
    statusHost.hidden = true;
    document.body.append(statusHost);
    const sources = new Map();
    const visibleStatus = source => {
      if (!source.isConnected || source.hidden || source.style.visibility === 'hidden') return false;
      if (getComputedStyle(source).display === 'none') return false;
      for (let node = source.parentElement; node; node = node.parentElement) {
        if (node.hidden || node.getAttribute('aria-hidden') === 'true'
          || node.matches('dialog:not([open]), details:not([open])')) return false;
        const style = getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
      }
      return true;
    };
    const updateStatus = () => {
      for (const source of document.querySelectorAll(statusSelector)) {
        if (sources.has(source)) continue;
        const notice = document.createElement('div');
        notice.className = 'oms-status-notice';
        const urgent = source.getAttribute('role') === 'alert';
        notice.setAttribute('role', urgent ? 'alert' : 'status');
        notice.setAttribute('aria-live', urgent ? 'assertive' : 'polite');
        notice.setAttribute('aria-atomic', 'true');
        notice.hidden = true;
        statusHost.append(notice);
        sources.set(source, notice);
      }
      let count = 0;
      const displayed = new Set();
      for (const [source, notice] of sources) {
        if (!source.isConnected) { notice.remove(); sources.delete(source); continue; }
        const text = source.textContent.trim();
        const show = !!text && visibleStatus(source) && !displayed.has(text);
        if (show) { displayed.add(text); count++; }
        if (notice.textContent !== text) notice.textContent = text;
        if (notice.hidden === show) notice.hidden = !show;
        notice.classList.toggle('is-error', source.classList.contains('error'));
      }
      if (statusHost.hidden === !!count) statusHost.hidden = !count;
    };
    const statusObserver = new MutationObserver(records => {
      if (records.every(record => statusHost.contains(record.target))) return;
      const relevant = records.some(record => {
        if (record.target === root) return true;
        if (record.type === 'childList' && [...record.addedNodes].some(node =>
          node.nodeType === 1 && (node.matches(statusSelector) || node.querySelector(statusSelector)))) return true;
        return [...sources.keys()].some(source => source.contains(record.target)
          || (record.target.nodeType === 1 && record.target.contains(source))
          || (record.type === 'childList' && [...record.removedNodes].some(node => node.contains(source))));
      });
      if (relevant) updateStatus();
    });
    statusObserver.observe(document.body, {subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: ['hidden', 'class', 'style', 'open', 'aria-hidden']});
    statusObserver.observe(root, {attributes: true, attributeFilter: ['class']});
    updateStatus();
    addEventListener('pageshow', updateStatus);
  }
  // Home already owns live message polling; other pages use the same scoped counts.
  if (page !== 'app.html' && !calendarApp) {
    let countsMounted = false;
    const mountCounts = () => {
      if (countsMounted || !window.omgSession?.get?.()?.sessionId) return;
      countsMounted = true;
      const counters = document.createElement('script');
      counters.src = 'oms-nav-counts.js?v=20261221-performance';
      document.head.append(counters);
    };
    mountCounts();
    addEventListener('omg:session-changed', mountCounts);
  }
  const visibleHeader=header||document.querySelector('#appShell>.top');
  if(visibleHeader){visibleHeader.classList.add('oms-boot-header');const size=()=>root.style.setProperty('--oms-boot-header-bottom',visibleHeader.getBoundingClientRect().bottom+'px');size();if(window.ResizeObserver)new ResizeObserver(size).observe(visibleHeader);}
  if (config.pms && window.ResizeObserver) {
    new ResizeObserver(() => root.style.setProperty('--oms-header-height', header.getBoundingClientRect().height + 'px')).observe(header);
  }
})();

