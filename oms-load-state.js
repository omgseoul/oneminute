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
  window.OMSReads = {
    async rpc(name,args) {
      if(!['get_app_session','get_work_app_config','shared_get_work_app_config','list_property_shares','list_missions','list_shared_missions'].includes(name))return window.omgSupabase.rpc(name,args);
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
