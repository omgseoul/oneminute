(function(root){
 'use strict';
 // Retries read-only conversation synchronization, never message delivery.
 function create({activeKey,visible=()=>!document.hidden,retry,show,clear,now=()=>Date.now(),later=setTimeout,cancel=clearTimeout}){
  let key='',timer=null,attempts=0,notice='',generation=0;
  function stop(){if(timer!==null)cancel(timer);timer=null;generation++;}
  function start(next){stop();key=next;attempts=0;}
  function publish(text){notice=text;show(text);}
  function accept(next,value){
   if(next!==activeKey()||next!==key)return;
   stop();
   if(['synced','recent'].includes(value.sync_status)||value.cached===false&&!value.warning){clear(notice);notice='';attempts=0;return;}
   if(value.sync_status!=='waiting'){if(value.warning)publish(value.warning);return;}
   const base=value.warning||'Beds24 조회를 기다리고 있습니다.',at=Date.parse(value.retry_at);
   if(attempts>=4||!Number.isFinite(at)||at-now()>3600000){publish(base+' 새로고침으로 다시 확인할 수 있습니다.');return;}
   const delay=Math.max([3000,5000,10000,20000][attempts],at-now()+500),g=generation;
   const when=new Date(now()+delay).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',second:'2-digit'});
   publish(base+' '+when+' 자동 재조회 예정.');
   const run=async()=>{
    timer=null;if(g!==generation||key!==activeKey())return;
    // Hidden tabs do not consume provider credits. Resume when visible.
    if(!visible()){timer=later(run,15000);return;}
    attempts++;publish(base+' 다시 조회하고 있습니다.');
    try{await retry();}catch{if(g===generation&&key===activeKey())publish('대화를 불러오지 못했습니다. 연결을 확인한 뒤 새로고침해주세요.');}
   };
   timer=later(run,delay);
  }
  return {start,accept,stop};
 }
 root.OMSOnlineSyncRetry={create};
 if(typeof module!=='undefined')module.exports={create};
})(typeof window!=='undefined'?window:globalThis);
