/* One account-scoped home selection. Each widget intersects it with its own server permissions. */
window.OMSHomeBranches=(()=>{
 const listeners=new Map();let state=null;
 const scope=s=>[s.sessionKind,s.ownerId||s.employeeId||s.userId||'',s.propertyId].join(':');
 const ids=session=>state?.enabled&&state.scope===scope(session)?[...state.selected]:null;
 const notify=()=>{for(const {session,apply} of listeners.values()){const value=ids(session);if(value!==null)apply(value);}};
 function subscribe(session,key,apply){listeners.set(key,{session,apply});const value=ids(session);if(value!==null)apply(value);return()=>{if(listeners.get(key)?.apply===apply)listeners.delete(key);};}
 function label(s){
  if(!s.picker)return;const button=s.picker.root.querySelector('button'),chosen=s.properties.filter(p=>s.selected.includes(String(p.property_id)));
  const title=chosen.map(p=>p.property_name).join(', '),text=chosen.length===1?chosen[0].property_name:chosen.length===s.properties.length&&chosen.length>1?'전체 지점':chosen.length?chosen.length+'개 지점':'선택 없음';
  button.replaceChildren();const name=document.createElement('span');name.className='property-picker-name';name.textContent=text;button.append(name);
  button.title=title||'선택한 지점이 없습니다.';button.setAttribute('aria-label','홈 지점 선택: '+(title||'선택 없음'));
 }
 function select(session,values){
  const s=state;if(!s?.enabled||s.scope!==scope(session))return false;
  const allowed=new Set(s.properties.map(p=>String(p.property_id))),next=[...new Set(values.map(String))].filter(id=>allowed.has(id));
  if(JSON.stringify(next)===JSON.stringify(s.selected)){label(s);return true;}
  s.selected=next;s.picker?.setValues(next,false);label(s);
  try{localStorage.setItem(s.key,JSON.stringify(next));}catch{}
  notify();return true;
 }
 function mount(config,session){
  state?.stop?.();state?.picker?.destroy();state?.cleanup?.();
  const host=document.getElementById('homePropertyName');if(!host||!window.omgPropertySelector?.mountMulti)return;
  const own={property_id:String(session.propertyId),property_name:config.property?.property_name||config.property?.name||'현재 지점',is_own:true};
  const s={scope:scope(session),key:'oms:home-branches:'+scope(session),session,enabled:session.sessionKind==='owner'&&!!config.can_manage,selected:[own.property_id],properties:[own],picker:null,stop:null,loadedAt:0,flight:null,restored:false};state=s;
  const draw=()=>{
   s.stop?.();s.picker?.destroy();host.classList.add('home-event-picker');
   s.picker=omgPropertySelector.mountMulti({host,items:s.properties.map(p=>({value:String(p.property_id),label:p.property_name})),title:'홈 지점 선택',allLabel:'전체 지점',selectionUnit:'개 지점',selectedValues:s.selected,
    onChange:values=>{if(!select(session,values)){s.picker.setValues([own.property_id],false);label(s);}}});
   s.stop=window.OMSHomeDisplay?.keepPickerInView(s.picker);label(s);
  };
  draw();notify();
  const refresh=async(force=false)=>{
   if(state!==s||!s.enabled||s.flight||(!force&&Date.now()-s.loadedAt<60000))return;
   let timeout;s.flight=true;
   try{
    const result=await Promise.race([omgSupabase.rpc('list_property_shares',{p_access_token:session.accessToken}),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('지점 목록 응답 시간 초과')),15000);})]);
    if(state!==s)return;if(result.error||!result.data?.ok)throw Error('지점 목록을 불러오지 못했습니다.');
    const properties=(result.data.properties||[]).filter(p=>p.is_own||(p.permissions||[]).length).map(p=>({...p,property_id:String(p.property_id)}));
    if(!properties.some(p=>p.property_id===own.property_id))properties.unshift(own);
    let requested=s.selected;
    if(!s.restored){try{const saved=JSON.parse(localStorage.getItem(s.key));if(Array.isArray(saved)&&saved.every(id=>typeof id==='string'))requested=saved;}catch{}s.restored=true;}
    const allowed=new Set(properties.map(p=>p.property_id)),next=requested.filter(id=>allowed.has(id)),changed=JSON.stringify(next)!==JSON.stringify(s.selected),catalogChanged=JSON.stringify(properties)!==JSON.stringify(s.properties);
    s.properties=properties;s.selected=next;s.loadedAt=Date.now();
    if(catalogChanged||s.picker.root.querySelector('[data-branch-retry]'))draw();else{s.picker.setValues(next,false);label(s);}
    if(changed)notify();
   }catch(error){
    if(state!==s)return;const panel=s.picker.root.querySelector('.property-picker-panel');
    if(!panel.querySelector('[data-branch-retry]')){const retry=document.createElement('button');retry.type='button';retry.dataset.branchRetry='';retry.className='home-branch-retry';retry.textContent='지점 목록 다시 불러오기';retry.onclick=()=>refresh(true);panel.append(retry);}
   }finally{clearTimeout(timeout);s.flight=false;}
  };
  const onFocus=()=>refresh();addEventListener('focus',onFocus);s.cleanup=()=>removeEventListener('focus',onFocus);refresh(true);
 }
 return {mount,ids,subscribe,set:select};
})();
