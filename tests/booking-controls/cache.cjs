const vm=require('vm'),fs=require('fs'),assert=require('node:assert/strict'),{webcrypto}=require('node:crypto');
const data=new Map(),storage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k),key:i=>[...data.keys()][i],get length(){return data.size;}};
function page(){const events={};const ctx={crypto:webcrypto,TextEncoder,sessionStorage:storage,Date,console};ctx.window={addEventListener:(k,f)=>events[k]=f};vm.runInNewContext(fs.readFileSync('booking-cache.js','utf8'),ctx);return {cache:ctx.window.OMSBookingCache,events};}
(async()=>{const a=page();let calls=0;const opts={token:'login-A',kind:'detail',id:'branch:101',version:'v1',load:async()=>{calls++;return {phone:'010',password:'0123'};}};
 await Promise.all([a.cache.read(opts),a.cache.read(opts)]);assert.equal(calls,1,'simultaneous lookups coalesce');await a.cache.read(opts);assert.equal(calls,1);
 const b=page();assert.equal((await b.cache.read(opts)).phone,'010');assert.equal(calls,1,'cross-page session cache');await b.cache.read({...opts,token:'login-B'});assert.equal(calls,2,'login isolation');
 await b.cache.read({...opts,token:'login-B',version:'v2'});assert.equal(calls,3,'booking revision invalidates');await b.cache.read({...opts,token:'login-B',version:'v2',force:true});assert.equal(calls,4,'explicit refresh');
 let release;const pending=a.cache.read({...opts,force:true,load:()=>new Promise(r=>release=r)});while(!release)await new Promise(r=>setImmediate(r));await a.cache.save({...opts,value:{phone:'new'}});release({phone:'old'});await pending;assert.equal((await a.cache.read(opts)).phone,'new','slow old read cannot overwrite applied result');
 a.events['omg:session-changed']();assert.equal(data.size,0,'logout clears stored guest details');console.log('Booking shared cache: deduplication, cross-screen reuse, tenant/login/revision isolation, forced refresh and write race passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
