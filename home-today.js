/* Standalone Today filtering also participates in the shared home branch picker. */
window.OMSHomeToday=(()=>{
 let active=null;
 const key=session=>'oms:home-today-branches:'+(session.sessionKind||'')+':'+(session.ownerId||session.employeeId||session.userId||'')+':'+(session.propertyId||'');
 function saved(session){try{const value=JSON.parse(localStorage.getItem(key(session)));if(Array.isArray(value)&&value.every(id=>typeof id==='string'))return [...new Set(value)];}catch{}return [String(session.propertyId)];}
 function ids(session){return active?.key===key(session)?active.ids:(window.OMSHomeBranches?.ids(session)??saved(session));}
 function filter(items,session){const selected=new Set(ids(session));return items.filter(item=>selected.has(String(item.property_id||session.propertyId)));}
 function mount(session,onChange,ownName='현재 지점'){
  active?.destroy();
  const host=document.getElementById('homeTodayPicker');if(!host||!window.omgPropertySelector?.mountMulti)return;
  const state={key:key(session),ids:saved(session),revision:0,properties:[],picker:null,stop:null,flight:null,loadedAt:0,destroy(){this.off?.();this.stop?.();this.picker?.destroy();}};active=state;
  const paint=()=>{const button=state.picker.root.querySelector('button');button.innerHTML=window.OMSHomeDisplay?.icon('today')||'Today';button.setAttribute('aria-label','Today 지점 선택');button.title='Today 지점 선택';};
  function draw(properties){
   const signature=JSON.stringify(properties);if(signature===state.signature)return;
   state.signature=signature;state.properties=properties;
   const allowed=new Set(properties.map(p=>p.id)),next=(window.OMSHomeBranches?.ids(session)??state.ids).filter(id=>allowed.has(id));
   if(JSON.stringify(next)!==JSON.stringify(state.ids)){state.ids=next;state.revision++;}
   state.stop?.();state.picker?.destroy();
   state.picker=omgPropertySelector.mountMulti({host,items:properties.map(p=>({value:p.id,label:p.name})),title:'Today 지점',allLabel:'전체 지점',selectedValues:state.ids,
    onChange(selected){if(window.OMSHomeBranches?.set(session,selected))return;state.ids=selected;state.revision++;paint();try{localStorage.setItem(state.key,JSON.stringify(selected));}catch{}
     const output=document.getElementById('todayOverviewItems');output.replaceChildren();output.dataset.scheduleCount=selected.length?'—':'0';const note=document.createElement('span');note.className='today-overview-empty';note.textContent=selected.length?'오늘 일정 불러오는 중':'선택한 지점이 없습니다.';output.append(note);
     onChange();
    }});
   state.stop=window.OMSHomeDisplay?.keepPickerInView(state.picker);paint();
  }
  state.prepare=async()=>{
   if(session.sessionKind!=='owner'){draw([{id:String(session.propertyId),name:ownName}]);return;}
   if(state.loadedAt&&Date.now()-state.loadedAt<60000)return;
   if(!state.flight)state.flight=(async()=>{
    const {data,error}=await omgSupabase.rpc('list_property_shares',{p_access_token:session.accessToken});
    if(error||!data?.ok)throw Error(data?.message||error?.message||'Today 지점을 불러오지 못했습니다.');
    if(active!==state)return;
    const properties=(data.properties||[]).filter(p=>p.is_own||(p.permissions||[]).includes('missions')).map(p=>({id:String(p.property_id),name:p.property_name||ownName}));
    if(!properties.some(p=>p.id===String(session.propertyId)))properties.unshift({id:String(session.propertyId),name:ownName});
    draw(properties);state.loadedAt=Date.now();
   })().finally(()=>{state.flight=null;});
   await state.flight;
  };
  state.off=window.OMSHomeBranches?.subscribe(session,'today',selected=>{
   const allowed=state.properties.length?new Set(state.properties.map(p=>p.id)):null;
   state.ids=selected.filter(id=>!allowed||allowed.has(id));state.revision++;
   if(state.picker){state.picker.setValues(state.ids,false);paint();}
   const output=document.getElementById('todayOverviewItems');output.replaceChildren();output.dataset.scheduleCount=state.ids.length?'—':'0';
   const note=document.createElement('span');note.className='today-overview-empty';note.textContent=state.ids.length?'오늘 일정 불러오는 중':'선택한 지점이 없습니다.';output.append(note);
   onChange();
  });
  // Loading and failures remain retryable through the normal home refresh.
 }
 async function selection(session){
  const state=active;if(!state||state.key!==key(session))return null;
  await state.prepare();
  return {ids:[...state.ids],revision:state.revision,state};
 }
 function current(selection){return !selection||(active===selection.state&&active.revision===selection.revision);}
 return {mount,selection,current,filter,ids};
})();
