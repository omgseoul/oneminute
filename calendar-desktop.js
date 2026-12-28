// Desktop-only controls; Android and ordinary OMS browser navigation are unchanged.
(() => {
  const desktop=window.OMSDesktop;if(!desktop)return;
  document.documentElement.classList.add('oms-desktop-calendar');
  const style=document.createElement('style');style.textContent='.oms-desktop-calendar .oms-header{padding-right:74px!important}.oms-desktop-calendar .calendar-shell{max-width:1200px!important}.oms-desktop-calendar .calendar-day{min-height:90px}.oms-desktop-calendar .calendar-item{font-size:12px}.oms-desktop-calendar .calendar-day-number{font-size:14px}.oms-desktop-calendar #calendarCompanion h3{font-size:19px}#desktopWidgets{position:fixed;z-index:31;right:10px;top:11px;border:1px solid #ffffff60;background:#ffffff20;color:white;border-radius:7px;padding:7px 9px;font:600 12px inherit;cursor:pointer}';document.head.append(style);
  const button=document.createElement('button');button.id='desktopWidgets';button.textContent='위젯';button.title='PC 위젯과 시작 설정';button.onclick=()=>desktop.command('menu');document.body.append(button);
  const channel=new BroadcastChannel('oms-calendar-desktop-v1');
  window.addEventListener('blur',()=>channel.postMessage('refresh'));
  window.addEventListener('omg:session-changed',()=>channel.postMessage('refresh'));
  window.addEventListener('storage',e=>{if(e.key==='omg_work_session'&&e.oldValue!==e.newValue)location.reload();});
})();
