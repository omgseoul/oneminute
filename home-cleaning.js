window.OMSHomeCleaning=(()=>{
 const broom='<svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="m20 15 7-10a2 2 0 0 0-3-2l-7 11M12 13l10 7-9 10L3 23l9-10Z M9 20l-3 4m7-1-3 4m7-1-3 3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let pickerHost;
 function attachPicker(){pickerHost ||= document.getElementById('workingPropertyPicker');const label=document.querySelector('#workingGrid .working-property');if(label&&pickerHost?.children.length){label.replaceChildren(pickerHost);pickerHost.hidden=false;const name=pickerHost.querySelector('.property-picker-name');if(name)name.textContent=label.title;pickerHost.querySelector('.property-picker-extra')?.remove();}}
 function parkPicker(){pickerHost ||= document.getElementById('workingPropertyPicker');if(pickerHost){pickerHost.hidden=true;document.getElementById('workingSection').append(pickerHost);}}
 function render(host,properties,isOwner,emptyMessage='표시할 청소 지점이 없습니다.'){
  const counts=properties.map(p=>p.days?.[0]?.count);
  host.dataset.todayTotal=counts.length&&counts.every(Number.isInteger)?String(counts.reduce((a,b)=>a+b,0)):'—';
  const single=!isOwner&&properties.length===1,visible=properties.slice(0,5);
  const link=(p,index)=>{const d=p.days?.[index];if(!d)return '<span>—</span>';const label=['오늘','내일','모레'][index],url='online.html#cleaning?property='+encodeURIComponent(p.id)+'&day='+encodeURIComponent(d.day);return `<a href="${url}" class="home-cleaning-count ${index===0?'is-today':''}" aria-label="${esc(p.name+' '+label+' 청소 '+(d.count??'미연결')+'개 보기')}">${d.count??'—'}</a>`;};
  host.className='home-cleaning'+(single?' is-single':'');
  // Keep the picker attached while counts change so a multi-selection stays open.
  const control=host.querySelector('.home-cleaning-picker');
  if(control){for(const node of [...host.childNodes])if(node!==control)node.remove();}
  else host.innerHTML=`<span class="home-cleaning-icon">${window.OMSHomeDisplay?.icon('cleaning')||broom}</span>`;
  if(!properties.length){host.insertAdjacentHTML('beforeend','<span class="home-cleaning-note">'+esc(emptyMessage)+'</span>');return;}
  host.insertAdjacentHTML('beforeend',(single?`<div class="home-cleaning-inline">${['오늘','내일','모레'].map((name,i)=>`<span>${name} ${link(properties[0],i)}</span>`).join('<i aria-hidden="true">/</i>')}</div>`:`<div class="home-cleaning-scroll"><div class="home-cleaning-grid" style="--branches:${visible.length}"><span class="home-cleaning-title">지점별 청소</span>${visible.map(p=>`<small title="${esc(p.name)}">${esc(Array.from(p.name).slice(0,3).join('').toLowerCase())}</small>`).join('')}${['오늘','내일'].map((name,i)=>`<strong>${name}</strong>${visible.map(p=>link(p,i)).join('')}`).join('')}</div></div>`)+(properties.length>5?'<a class="home-cleaning-more" href="online.html#cleaning" aria-label="청소관리 더 보기">more ›</a>':''));
 }
 function mount(session,isOwner){const host=document.getElementById('homeCleaning'),cache=window.OMSHomeSnapshot;if(!host)return;
  const accountId=isOwner?session.ownerId:(session.employeeId||session.userId);
  const selectionKey='oms:home-cleaning-branches:'+(session.sessionKind||'')+':'+(accountId||session.sessionId||'')+':'+(session.propertyId||'');
  let selected=null;
  try{const value=JSON.parse(localStorage.getItem(selectionKey));if(Array.isArray(value)&&value.every(id=>typeof id==='string'))selected=value;}catch{}
  let revision=0,stopped=false,flight=null,lastStart=0,properties=[],loaded=false,picker=null,branchSignature='',stopPositioning=null;
  const branchHost=document.createElement('span');branchHost.className='home-event-picker home-cleaning-picker';
  function draw(){const visible=selected===null?properties:properties.filter(p=>selected.includes(String(p.id)));render(host,visible,isOwner,properties.length?'선택한 청소 지점이 없습니다.':'표시할 청소 지점이 없습니다.');if(loaded&&selected!==null&&!visible.length)host.dataset.todayTotal='0';}
  const paintIcon=()=>{if(!picker)return;const button=picker.root.querySelector('button');button.classList.add('home-cleaning-icon');button.innerHTML=window.OMSHomeDisplay?.icon('cleaning')||broom;button.setAttribute('aria-label','청소정보 지점 선택');button.title='청소정보 지점 선택';};
  function renderPicker(){
   if(!window.omgPropertySelector?.mountMulti)return;
   const items=properties.map(p=>({value:String(p.id),label:p.name})),signature=JSON.stringify(items);
   if(signature===branchSignature)return;branchSignature=signature;
   picker?.close();stopPositioning?.();picker?.destroy();
   const homeSelection=window.OMSHomeBranches?.ids(session);
   if(homeSelection!==null&&homeSelection!==undefined)selected=homeSelection;else if(selected!==null)selected=selected.filter(id=>items.some(item=>item.value===id));

   picker=omgPropertySelector.mountMulti({host:branchHost,items,title:'청소정보 지점',allLabel:'전체 지점',selectedValues:selected,
    onChange(ids){if(window.OMSHomeBranches?.set(session,ids))return;selected=ids;paintIcon();try{localStorage.setItem(selectionKey,JSON.stringify(ids));}catch{}draw();}
   });
   if(!host.contains(branchHost))host.prepend(branchHost);
   stopPositioning=window.OMSHomeDisplay?.keepPickerInView(picker);paintIcon();
  }
  function accept(data){properties=data.properties||[];loaded=true;renderPicker();draw();}
  window.OMSHomeBranches?.subscribe(session,'cleaning',ids=>{selected=ids;if(picker){picker.setValues(ids,false);paintIcon();}if(loaded)draw();});
  const saved=cache?.read('cleaningSummary',true);if(saved?.properties)accept(saved);
  async function refresh(){if(stopped||document.hidden||flight||Date.now()-lastStart<1500)return;lastStart=Date.now();const n=++revision;flight=true;try{const {data,error}=await omgSupabase.rpc('home_cleaning_summary',{p_access_token:session.accessToken});if(error||!data?.ok)throw Error(error?.message||data?.message||'청소 일정을 불러오지 못했습니다.');if(n!==revision||stopped)return;accept(data);host.title='최근 조회 '+new Date().toLocaleString('ko-KR');window.OMSHomeRecovery?.ok('청소');cache?.write('cleaningSummary',data,cache.day());}catch(e){window.OMSHomeRecovery?.fail('청소',e);host.title=e.message;if(!loaded){renderPicker();render(host,[],isOwner,'청소 정보를 불러오지 못했습니다.');}}finally{flight=false;}}
  refresh();let timer=setInterval(refresh,120000);addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);addEventListener('pagehide',()=>{stopped=true;revision++;clearInterval(timer);timer=null;});addEventListener('pageshow',()=>{stopped=false;if(!timer)timer=setInterval(refresh,120000);refresh();});
 }
 return{mount,render,attachPicker,parkPicker};
})();
