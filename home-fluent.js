window.OMSHomeFluent=(()=>{
 const byId=id=>document.getElementById(id);
 const paths={home:'<path d="m3 10 9-7 9 7v10H3Z M9 20v-7h6v7"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M7 14h3M14 14h3M7 18h3"/>',chat:'<path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z M8 11h.01M12 11h.01M16 11h.01"/>',staff:'<path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z M8 9h8M8 13h5"/>',menu:'<path d="M4 6h16M4 12h16M4 18h16"/>'};
 document.querySelectorAll('[data-home-icon]').forEach(el=>el.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+paths[el.dataset.homeIcon]+'</svg>');
 const bottom=document.querySelector('.home-bottom');
 const reserveBottom=()=>{const height=bottom.getBoundingClientRect().height;if(height>0)document.documentElement.style.setProperty('--home-bottom-height',height+'px');};
 if(window.ResizeObserver)new ResizeObserver(reserveBottom).observe(bottom);else addEventListener('resize',reserveBottom);
 reserveBottom();
 const account=byId('homeAccountActions');account.append(document.querySelector('.app-version'),document.querySelector('.logout'));
 byId('homeMoreButton').onclick=()=>{
  const list=byId('homeMoreLinks');list.replaceChildren();
  for(const id of ['settings','accountManagement','missionMenu','onlineManagement','messageMenu','attendanceManagement','staffWorkStatus','myInfoQuick']){
   const source=byId(id);if(!source||source.hidden||!source.getClientRects().length)continue;
   const a=document.createElement('a');a.href=source.getAttribute('href');a.textContent=source.querySelector('b')?.textContent||source.textContent;list.append(a);
  }
  byId('homeMore').showModal();
 };
 byId('homeMoreClose').onclick=()=>byId('homeMore').close();
 const set=(id,text)=>{const el=byId(id);if(el.textContent!==text)el.textContent=text};
 const sync=()=>{
  set('homeTaskTotal',byId('todayMissionCount').textContent);
  set('homeScheduleTotal',byId('homeScheduleItems').dataset.scheduleCount??'—');
  const counts=[...document.querySelectorAll('#homeCleaning .is-today')];
  set('homeCleaningTotal',byId('homeCleaning').dataset.todayTotal??(counts.length&&counts.every(el=>/^\d+$/.test(el.textContent))?String(counts.reduce((s,el)=>s+Number(el.textContent),0)):'—'));
  const grid=byId('workingGrid');
  set('homeWorkingTotal',grid.dataset.reportedCount??(grid.querySelector('.working-empty')?'—':String(grid.querySelectorAll('.working-person .online-dot.reported').length)));
  document.querySelectorAll('.home-metrics [href^="#"]').forEach(a=>{const target=byId(a.hash.slice(1));a.hidden=target.hidden});
 };
 const obs=new MutationObserver(sync);
 for(const id of ['todayMissionCount','todayOverviewItems','homeScheduleItems','homeCleaning','workingGrid'])obs.observe(byId(id),{subtree:true,childList:true,characterData:true});
 obs.observe(byId('homeScheduleItems'),{attributes:true,attributeFilter:['data-schedule-count'],subtree:true,childList:true,characterData:true});
 obs.observe(byId('workingGrid'),{attributes:true,attributeFilter:['data-reported-count'],subtree:true,childList:true,characterData:true});
 for(const id of ['homeCleaning','homeStaffDisplay'])obs.observe(byId(id),{attributes:true,attributeFilter:['hidden','data-today-total']});
 sync();
 function configure(config,session){
  byId('homePropertyName').textContent=config.property?.property_name||config.property?.name||'';
  byId('homePropertyName').title=byId('homePropertyName').textContent;
 }
 return {configure};
})();

