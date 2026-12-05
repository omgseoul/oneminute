(()=>{
 // Per-login, per-tab cache shared by guest-messages.html and online.html.
 // No access token or guest data is placed in cross-tab localStorage.
 const memory=new Map(),pending=new Map(),generations=new Map();let epoch=0,current='',scopeReady=Promise.resolve('');
 async function key(token,kind,id){
  if(current!==token){epoch++;memory.clear();current=token;scopeReady=globalThis.crypto?.subtle?crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)).then(bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')):Promise.resolve('');}
  return 'oms-booking-v1:'+(await scopeReady)+':'+kind+':'+id;
 }
 function get(k,version){let entry=memory.get(k);if(!entry&&k.split(':')[1])try{entry=JSON.parse(sessionStorage.getItem(k));}catch{}
  return entry&&entry.until>Date.now()&&entry.version===version?entry.value:null;
 }
 function put(k,value,ttl,version){const entry={value,until:Date.now()+ttl,version};memory.set(k,entry);if(k.split(':')[1])try{for(let i=sessionStorage.length-1;i>=0;i--){const name=sessionStorage.key(i);if(name?.startsWith('oms-booking-v1:')){const old=JSON.parse(sessionStorage.getItem(name));if(old.until<Date.now()||!name.startsWith('oms-booking-v1:'+k.split(':')[1]+':'))sessionStorage.removeItem(name);}}sessionStorage.setItem(k,JSON.stringify(entry));}catch{}}
 async function read({token,kind,id,version='',ttl=300000,force=false,load}){const k=await key(token,kind,id);if(pending.get(k)?.version===version)return pending.get(k).work;const hit=!force&&get(k,version);if(hit)return hit;
  const generation=(generations.get(k)||0)+1,started=epoch;generations.set(k,generation);const work=Promise.resolve().then(load).then(value=>{if(started===epoch&&generation===(generations.get(k)||0))put(k,value,ttl,version);return value;}).finally(()=>{if(pending.get(k)?.work===work)pending.delete(k);});pending.set(k,{version,work});return work;
 }
 async function save({token,kind,id,version='',ttl=30000,value}){const k=await key(token,kind,id);generations.set(k,(generations.get(k)||0)+1);put(k,value,ttl,version);}
 async function remove({token,kind,id}){const k=await key(token,kind,id);generations.set(k,(generations.get(k)||0)+1);memory.delete(k);try{sessionStorage.removeItem(k);}catch{}}
 window.addEventListener('omg:session-changed',()=>{epoch++;memory.clear();pending.clear();current='';scopeReady=Promise.resolve('');try{for(let i=sessionStorage.length-1;i>=0;i--){const k=sessionStorage.key(i);if(k?.startsWith('oms-booking-v1:'))sessionStorage.removeItem(k);}}catch{}});
 window.OMSBookingCache={read,save,remove};
})();
