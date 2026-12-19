window.OMSHomeFluent=(()=>{
 const byId=id=>document.getElementById(id);
 const bottom=document.querySelector('.home-bottom');
 const reserveBottom=()=>{const height=bottom.getBoundingClientRect().height;if(height>0)document.documentElement.style.setProperty('--home-bottom-height',height+'px');};
 if(window.ResizeObserver)new ResizeObserver(reserveBottom).observe(bottom);else addEventListener('resize',reserveBottom);
 reserveBottom();
 const account=byId('homeAccountActions');account.append(document.querySelector('.app-version'),document.querySelector('.logout'));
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

