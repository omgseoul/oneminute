/* Read requests share only an in-flight response. Authorization is checked again
   on every document load; saved display data is never an authorization source. */
(() => {
  const flights = new Map(), prefix = 'oms-page-v1:', ttl = 180000;
  const copy = value => typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value));
  const identity = s => s?.sessionId && JSON.stringify([s.sessionId,s.sessionKind,s.ownerId,s.employeeId,s.propertyId]);
  let scope = identity(window.omgSession?.get?.());
  function clear() {
    flights.clear();
    try { Object.keys(sessionStorage).filter(k=>k.startsWith(prefix)).forEach(k=>sessionStorage.removeItem(k)); } catch (_) {}
  }
  // Reconcile display-only markup. Keep unchanged rows, images, focus and scroll
  // in place instead of replacing the whole list on every background refresh.
  function paint(host,markup) {
    if(!host)return;
    const template=document.createElement('template');template.innerHTML=markup;
    const nodeKey=node=>node.nodeType===1?(node.id||
      (node.dataset.id?'item:'+node.dataset.kind+':'+node.dataset.id:'')||
      (node.dataset.peer?'peer:'+node.dataset.peer:'')||
      (node.dataset.date?'date:'+node.className.split(' ')[0]+':'+node.dataset.date:'')):null;
    function patch(parent,next) {
      const keyed=new Map([...parent.childNodes].map(n=>[nodeKey(n),n]).filter(([key])=>key));
      let cursor=parent.firstChild;
      for(const desired of [...next.childNodes]){
        const key=nodeKey(desired);
        let node=key?keyed.get(key):cursor&&!nodeKey(cursor)?cursor:null;
        if(!node||node.nodeType!==desired.nodeType||node.nodeName!==desired.nodeName){
          node=desired.cloneNode(true);parent.insertBefore(node,cursor);
        }else{
          if(node!==cursor)parent.insertBefore(node,cursor);
          if(node.nodeType===1){
            for(const attr of [...node.attributes])if(!desired.hasAttribute(attr.name))node.removeAttribute(attr.name);
            for(const attr of desired.attributes)if(node.getAttribute(attr.name)!==attr.value)node.setAttribute(attr.name,attr.value);
            patch(node,desired);
          }else if(node.nodeValue!==desired.nodeValue)node.nodeValue=desired.nodeValue;
        }
        cursor=node.nextSibling;
      }
      while(cursor){const next=cursor.nextSibling;cursor.remove();cursor=next;}
    }
    patch(host,template.content);
  }
  window.OMSReads = {
    async rpc(name,args) {
      const read=['get_app_session','get_work_app_config','shared_get_work_app_config','list_property_shares','list_missions','list_shared_missions','list_shared_calendar_board','list_property_messages'].includes(name)||name==='calendar_event_action'&&args?.p_action==='list';
      if(!read)return window.omgSupabase.rpc(name,args);
      const key=JSON.stringify([name,args]);
      if(!flights.has(key)){
        const request=Promise.resolve().then(()=>window.omgSupabase.rpc(name,args));
        flights.set(key,request);
        request.finally(()=>{if(flights.get(key)===request)flights.delete(key);}).catch(()=>{});
      }
      return copy(await flights.get(key));
    }
  };
  window.OMSPageState = {
    clear,
    paint,
    open(session,permissions='') {
      const id=identity(session), base=prefix+JSON.stringify([id,permissions])+':';
      const valid=()=>!!id&&identity(window.omgSession?.get?.())===id;
      return {
        read(key) {
          if(!valid())return null;
          try {const item=JSON.parse(sessionStorage.getItem(base+key));return item&&Date.now()-item.at<ttl?item.value:null;}catch(_){return null;}
        },
        write(key,value) {
          if(!valid())return;
          try {
            const text=JSON.stringify({at:Date.now(),value});if(text.length>200000)return;
            const keys=Object.keys(sessionStorage).filter(k=>k.startsWith(prefix)&&k!==base+key);
            keys.sort((a,b)=>JSON.parse(sessionStorage.getItem(a)).at-JSON.parse(sessionStorage.getItem(b)).at);
            while(keys.length>=12)sessionStorage.removeItem(keys.shift());
            sessionStorage.setItem(base+key,text);
          }catch(_){}
        }
      };
    },
    // Save position separately from results. A user scroll always wins over restore.
    scroll(store,key) {
      const position=store?.read('scroll:'+key);let moved=false;
      const stop=()=>{moved=true;};addEventListener('wheel',stop,{passive:true,once:true});addEventListener('touchstart',stop,{passive:true,once:true});
      const save=()=>store?.write('scroll:'+key,{x:scrollX,y:scrollY});addEventListener('pagehide',save,{once:true});
      return ()=>{if(!moved&&position)requestAnimationFrame(()=>{if(!moved)scrollTo(position.x,position.y);});};
    }
  };
  addEventListener('omg:session-changed',()=>{const next=identity(window.omgSession?.get?.());if(scope&&next!==scope||!next)clear();scope=next;});
})();
