/* Shared display-only badges. Home retains its existing live summary channel. */
(() => {
  if (window.OMSNavCounts || !document.querySelector('.oms-nav') || location.pathname.endsWith('/app.html')) return;
  let helpers, flight = null, generation = 0, lastStart = -Infinity, scope = '', timer;
  const labels = {guest:'게스트 메시지',staff:'직원 메시지',bot:'봇 알림'};
  const current = () => window.omgSession?.get?.();
  const identity = s => s?.accessToken && JSON.stringify([s.sessionId,s.sessionKind,s.ownerId,s.employeeId,s.propertyId,s.accessToken]);
  function paint(kind, value) {
    const count = Number.isInteger(value) && value > 0 ? value : 0;
    for (const el of document.querySelectorAll('[data-nav-count="'+kind+'"]')) {
      el.textContent = count > 99 ? '99+' : count;
      el.style.display = count ? 'grid' : 'none';
      el.setAttribute('aria-label',labels[kind]+' '+count+'건 안 읽음');
      el.title = el.getAttribute('aria-label');
    }
  }
  function reset() { for (const kind of Object.keys(labels)) paint(kind,0); }
  function script(src, ready) {
    if (ready()) return Promise.resolve();
    return new Promise((resolve,reject) => {
      const el = document.createElement('script'); el.src = src;
      el.onload = () => ready() ? resolve() : reject(Error('Navigation helper unavailable'));
      el.onerror = () => reject(Error('Navigation helper unavailable'));
      document.head.append(el);
    });
  }
  function loadHelpers() {
    if (!helpers) helpers = Promise.all([
      script('home-guest-count.js?v=20261115-menu-badge',()=>window.HomeGuestCount),
      script('home-summary-state.js?v=20261116-egress',()=>window.OMSHomeState)
    ]).catch(error=>{helpers=null;throw error;});
    return helpers;
  }
  async function refresh() {
    if (document.hidden) return;
    const session = current(), key = identity(session);
    if (key !== scope) { scope=key;generation++;flight=null;lastStart=-Infinity;reset(); }
    if (!key || !window.omgSupabase?.rpc) return;
    if (flight && Date.now()-lastStart < 15000 || Date.now()-lastStart < 1500) return;
    const request = ++generation;lastStart=Date.now();
    const valid = () => request===generation && identity(current())===key;
    const job = (async () => {
      await loadHelpers();if (!valid()) return;
      const snapshot = window.OMSHomeState.open(session), query = window.HomeGuestCount.query(session);
      const saved = snapshot.read('messageCountsV2'), guest = snapshot.read('guestMessageCountV2');
      if (saved) { paint('staff',saved.staff);paint('bot',saved.bot); }
      if (guest && JSON.stringify(guest.query)===JSON.stringify(query)) paint('guest',guest.count);
      const {data,error} = await window.omgSupabase.rpc('home_message_summary',{
        p_access_token:session.accessToken,p_data:window.HomeGuestCount.nativeQuery(session),p_revision:null,p_include_alerts:false
      });
      if (!valid() || error || !data?.ok) return;
      // Ignore a reply for filters changed while the request was running.
      if (JSON.stringify(window.HomeGuestCount.query(current()))!==JSON.stringify(query)) { lastStart=-Infinity;setTimeout(refresh,0);return; }
      const values = {guest:Number(data.guest_unread)||0,staff:Number(data.staff_chat_unread)||0,bot:Number(data.bot_unread)||0};
      for (const [kind,count] of Object.entries(values)) paint(kind,count);
      snapshot.write('messageCountsV2',{staff:values.staff,bot:values.bot});
      snapshot.write('guestMessageCountV2',{count:values.guest,query});
    })().catch(()=>{}).finally(()=>{if(flight===job)flight=null;});
    flight=job;return job;
  }
  const start = () => {clearInterval(timer);timer=setInterval(refresh,60000);refresh();};
  addEventListener('focus',refresh);
  addEventListener('pageshow',start);
  document.addEventListener('visibilitychange',refresh);
  addEventListener('omg:messages-changed',()=>{clearTimeout(window.OMSNavCounts.pending);window.OMSNavCounts.pending=setTimeout(()=>{lastStart=-Infinity;refresh();},100);});
  addEventListener('omg:session-changed',()=>{if(identity(current())===scope)return;scope='';generation++;flight=null;lastStart=-Infinity;reset();refresh();});
  addEventListener('pagehide',()=>{clearInterval(timer);generation++;flight=null;});
  window.OMSNavCounts={refresh};start();
})();

