/* Two inline actions for each home metric; changing visibility uses saved home settings. */
(() => {
  const cards = [...document.querySelectorAll('.home-metrics [data-home-section]')];
  if (!cards.length) return;
  const destinations = {
    tasks: {label:'할 일', href:'mission.html'},
    schedule: {label:'일정', href:'calendar.html'},
    cleaning: {label:'오늘 청소', href:'online.html#cleaning'},
    staff: {label:'근무 중', href:'attendance.html'}
  };
  const panel = document.createElement('div');
  panel.id = 'homeMetricMenu';
  panel.className = 'home-metric-menu property-picker-panel';
  panel.hidden = true;
  panel.setAttribute('role', 'menu');
  if (typeof panel.showPopover === 'function') panel.setAttribute('popover', 'manual');
  panel.innerHTML = '<button type="button" role="menuitem" data-metric-toggle></button><a role="menuitem" data-metric-link></a><p class="home-metric-error" role="status" hidden></p>';
  document.body.append(panel);
  const toggle = panel.querySelector('[data-metric-toggle]');
  const link = panel.querySelector('[data-metric-link]');
  const status = panel.querySelector('[role=status]');
  let active = null;

  function close(focus = false) {
    const previous = active;
    active = null;
    if (panel.hasAttribute('popover') && panel.matches(':popover-open')) panel.hidePopover();
    panel.hidden = true;
    previous?.setAttribute('aria-expanded', 'false');
    if (focus) previous?.focus({preventScroll:true});
  }
  function position() {
    if (!active || panel.hidden) return;
    const viewport = window.visualViewport;
    const left = viewport?.offsetLeft || 0, top = viewport?.offsetTop || 0;
    const width = viewport?.width || innerWidth, height = viewport?.height || innerHeight;
    const bounds = active.getBoundingClientRect(), margin = 8, gap = 5;
    if (bounds.bottom <= top || bounds.top >= top + height) { close(); return; }
    panel.style.maxWidth = Math.max(0, width - margin * 2) + 'px';
    const menuWidth = panel.getBoundingClientRect().width;
    const below = top + height - bounds.bottom - margin - gap;
    const above = bounds.top - top - margin - gap;
    const upward = below < panel.scrollHeight && above > below;
    panel.style.maxHeight = Math.max(0, Math.min(height - margin * 2, upward ? above : below)) + 'px';
    panel.style.left = Math.max(left + margin, Math.min(bounds.left, left + width - menuWidth - margin)) + 'px';
    const menuHeight = panel.getBoundingClientRect().height;
    const desiredTop = upward ? bounds.top - gap - menuHeight : bounds.bottom + gap;
    panel.style.top = Math.max(top + margin, Math.min(desiredTop, top + height - margin - menuHeight)) + 'px';
  }
  function render() {
    if (!active) return;
    const state = window.OMSHomeDisplay?.layoutState();
    const visible = state?.sections.includes(active.dataset.homeSection);
    toggle.textContent = state?.saving ? '저장 중…' : '홈화면 상태바 ' + (visible ? '제거' : '표시');
    toggle.disabled = !state?.ready || !state.canEdit || state.saving;
    toggle.title = state && !state.canEdit ? '홈화면 설정은 관리자만 변경할 수 있습니다.' : '';
    panel.setAttribute('aria-busy', String(Boolean(state?.saving)));
    status.textContent = state?.error || '';
    status.hidden = !status.textContent;
    position();
  }
  function open(card) {
    if (active === card && !panel.hidden) { close(true); return; }
    close();
    document.querySelectorAll('.property-picker-panel:not([hidden])').forEach(other => { if (other !== panel) other.hidden = true; });
    active = card;
    const destination = destinations[card.dataset.homeSection];
    panel.setAttribute('aria-label', destination.label + ' 메뉴');
    link.href = destination.href;
    link.textContent = destination.label + ' 페이지 이동';
    card.setAttribute('aria-expanded', 'true');
    panel.hidden = false;
    if (panel.hasAttribute('popover')) panel.showPopover();
    render();
    (toggle.disabled ? link : toggle).focus({preventScroll:true});
    const state = window.OMSHomeDisplay?.layoutState();
    if (state && !state.ready && !state.saving) window.OMSHomeDisplay.refreshLayout();
  }
  for (const card of cards) {
    card.addEventListener('click', () => open(card));
    card.addEventListener('keydown', event => {
      if (event.key !== 'ArrowDown') return;
      event.preventDefault();
      if (active !== card) open(card);
      else (toggle.disabled ? link : toggle).focus();
    });
  }
  toggle.addEventListener('click', async () => {
    const card = active, state = window.OMSHomeDisplay?.layoutState();
    if (!card || !state?.ready || !state.canEdit || state.saving) return;
    try {
      await window.OMSHomeDisplay.setSectionVisible(card.dataset.homeSection, !state.sections.includes(card.dataset.homeSection));
      if (active === card) close(true);
    } catch (error) {
      if (active === card) { render(); status.textContent = error.message || '저장하지 못했습니다. 다시 시도해주세요.'; status.hidden = false; position(); }
    }
  });
  // Native links (including the Android navigation recovery handler) own page changes.
  link.addEventListener('click', () => close());
  panel.addEventListener('keydown', event => {
    const items = [toggle, link].filter(item => !item.disabled);
    const index = items.indexOf(document.activeElement);
    if (['ArrowDown','ArrowUp','Home','End'].includes(event.key)) {
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    }
    if (event.key === 'Tab') close();
  });
  document.addEventListener('keydown', event => { if (active && event.key === 'Escape') { event.preventDefault(); close(true); } });
  document.addEventListener('pointerdown', event => { if (active && !panel.contains(event.target) && !active.contains(event.target)) close(); });
  new MutationObserver(() => { if (panel.hidden && active) close(); }).observe(panel, {attributes:true, attributeFilter:['hidden']});
  if (window.ResizeObserver) new ResizeObserver(position).observe(panel);
  addEventListener('resize', position);
  addEventListener('scroll', position, {capture:true, passive:true});
  window.visualViewport?.addEventListener('resize', position);
  window.visualViewport?.addEventListener('scroll', position);
  addEventListener('omg:home-layout-changed', render);
  addEventListener('omg:session-changed', () => close());
  addEventListener('pagehide', () => close());
})();
