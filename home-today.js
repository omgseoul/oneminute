/* Task and calendar summaries keep independent, account-scoped branch choices. */
window.OMSHomeToday=(()=>{
 let active=null;
 const baseKey=session=>'oms:home-today-branches:'+(session.sessionKind||'')+':'+(session.ownerId||session.employeeId||session.userId||'')+':'+(session.propertyId||'');
 const key=(session,kind)=>baseKey(session)+':'+kind;
 function saved(session,kind){for(const storageKey of [key(session,kind),baseKey(session)]){try{const value=JSON.parse(localStorage.getItem(storageKey));if(Array.isArray(value)&&value.every(id=>typeof id==='string'))return [...new Set(value)];}catch{}}return [String(session.propertyId)];}
 function ids(session,kind='tasks'){return active?.key===baseKey(session)?active.states[kind].ids:saved(session,kind);}
 function filter(items,session,kind='tasks'){const selected=new Set(ids(session,kind));return items.filter(item=>selected.has(String(item.property_id||session.propertyId)));}
 function mount(session,onChange,ownName='현재 지점'){
  active?.destroy();
  if(!window.omgPropertySelector?.mountMulti)return;
  const group={key:baseKey(session),states:{},flight:null,loadedAt:0,destroy(){for(const state of Object.values(this.states)){state.stop?.();state.picker?.destroy();}}};active=group;
  for(const [kind,hostId,outputId,label] of [['tasks','homeTodayPicker','todayOverviewItems','할 일'],['schedule','homeSchedulePicker','homeScheduleItems','일정']]){
   const host=document.getElementById(hostId);
   const state={key:key(session,kind),kind,ids:saved(session,kind),revision:0,picker:null,stop:null};group.states[kind]=state;
   const paint=()=>{const button=state.picker.root.querySelector('button');button.innerHTML=window.OMSHomeDisplay?.icon(kind)||label;button.setAttribute('aria-label',label+' 지점 선택');button.title=label+' 지점 선택';};
   state.draw=properties=>{
    const signature=JSON.stringify(properties);if(signature===state.signature)return;
    state.signature=signature;
    const allowed=new Set(properties.map(p=>p.id)),next=state.ids.filter(id=>allowed.has(id));
    if(JSON.stringify(next)!==JSON.stringify(state.ids)){state.ids=next;state.revision++;}
    if(!host)return;
    state.stop?.();state.picker?.destroy();
    state.picker=omgPropertySelector.mountMulti({host,items:properties.map(p=>({value:p.id,label:p.name})),title:label+' 지점',allLabel:'전체 지점',selectedValues:state.ids,
     onChange(selected){state.ids=selected;state.revision++;paint();try{localStorage.setItem(state.key,JSON.stringify(selected));}catch{}
      const output=document.getElementById(outputId);delete output.closest('.today-overview').dataset.itemCount;output.replaceChildren();if(kind==='schedule')output.dataset.scheduleCount=selected.length?'—':'0';const note=document.createElement('span');note.className='today-overview-empty';note.textContent=selected.length?'오늘 '+label+' 불러오는 중':'선택한 지점이 없습니다.';output.append(note);
      onChange();
     }});
    state.stop=window.OMSHomeDisplay?.keepPickerInView(state.picker);paint();
   };
  }
  group.prepare=async()=>{
   if(session.sessionKind!=='owner'){for(const state of Object.values(group.states))state.draw([{id:String(session.propertyId),name:ownName}]);return;}
   if(group.loadedAt&&Date.now()-group.loadedAt<60000)return;
   if(!group.flight)group.flight=(async()=>{
    const {data,error}=await omgSupabase.rpc('list_property_shares',{p_access_token:session.accessToken});
    if(error||!data?.ok)throw Error(data?.message||error?.message||'할 일·일정 지점을 불러오지 못했습니다.');
    if(active!==group)return;
    // Both server RPCs authorize shared task/calendar access with missions permission.
    const properties=(data.properties||[]).filter(p=>p.is_own||(p.permissions||[]).includes('missions')).map(p=>({id:String(p.property_id),name:p.property_name||ownName}));
    if(!properties.some(p=>p.id===String(session.propertyId)))properties.unshift({id:String(session.propertyId),name:ownName});
    for(const state of Object.values(group.states))state.draw(properties);group.loadedAt=Date.now();
   })().finally(()=>{group.flight=null;});
   await group.flight;
  };
 }
 async function selection(session,kind='tasks'){
  const group=active;if(!group||group.key!==baseKey(session))return null;
  await group.prepare();const state=group.states[kind];
  return {ids:[...state.ids],revision:state.revision,state,group};
 }
 function current(selection){return !selection||(active===selection.group&&selection.state.revision===selection.revision);}
 return {mount,selection,current,filter,ids};
})();
