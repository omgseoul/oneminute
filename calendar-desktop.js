// Desktop-only controls; Android and ordinary OMS browser navigation are unchanged.
(() => {
  const desktop=window.OMSDesktop;if(!desktop)return;
  document.documentElement.classList.add('oms-desktop-calendar');
  const style=document.createElement('style');style.textContent='.oms-desktop-calendar .calendar-shell{width:min(100%,1200px)!important;max-width:1200px!important}.oms-desktop-calendar .calendar-day{min-height:90px}.oms-desktop-calendar .calendar-item{font-size:12px}.oms-desktop-calendar .calendar-day-number{font-size:14px}.oms-desktop-calendar #calendarCompanion h3{font-size:19px}.oms-desktop-calendar #calendarCompanion .companion-pen{display:grid!important;width:28px;height:28px;flex-basis:28px;border:0;background:transparent}.oms-desktop-calendar #calendarCompanion .companion-pen svg{width:18px;height:18px}.oms-desktop-calendar #calendarCompanion .companion-section-head{margin-top:0;min-height:28px}.oms-desktop-calendar #calendarDateActions{display:none!important}#desktopWidgets{order:5;flex:none;min-height:32px;border:1px solid #ffffff60;background:#ffffff20;color:white;border-radius:7px;padding:7px 9px;font-family:inherit;font-size:12px;font-weight:600;cursor:pointer}';document.head.append(style);
  const button=document.createElement('button');button.id='desktopWidgets';button.textContent='위젯';button.title='PC 위젯과 시작 설정';button.onclick=()=>desktop.command('menu');(document.querySelector('.calendar-top')||document.body).append(button);
  const channel=new BroadcastChannel('oms-calendar-desktop-v1');
  window.addEventListener('blur',()=>channel.postMessage('refresh'));
  window.addEventListener('omg:session-changed',()=>channel.postMessage('refresh'));
  window.addEventListener('storage',e=>{if(e.key==='omg_work_session'&&e.oldValue!==e.newValue)location.reload();});
})();
