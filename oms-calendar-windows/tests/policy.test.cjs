const test=require('node:test'),assert=require('node:assert/strict');
const {trusted,external,pageURL,fitBounds}=require('../policy.cjs');
test('native origin rejects lookalikes, credentials, insecure and privileged schemes',()=>{
  assert.ok(trusted('https://omgworks24.com/calendar.html'));
  for(const u of ['https://omgworks24.com.evil.test','https://omgworks24.com@evil.test','https://x@omgworks24.com/','http://omgworks24.com','file:///tmp/a','javascript:alert(1)'])assert.equal(trusted(u),false);
  assert.equal(external('file:///C:/Windows/System32/cmd.exe'),false);assert.equal(external('javascript:alert(1)'),false);assert.equal(external('https://example.com'),true);
});
test('deep links accept only known routes and validated fields',()=>{
  assert.equal(new URL(pageURL('todo',{create:'1',task_scope:'personal'})).searchParams.get('app'),'calendar-todo');
  assert.equal(new URL(pageURL('calendar',{date:'2028-02-29'})).searchParams.get('date'),'2028-02-29');
  for(const [p,a]of [['other',{}],['calendar',{date:'2027-02-29'}],['todo',{task:'../../foo'}],['todo',{url:'https://evil.test'}],['calendar',{date:123}]])assert.throws(()=>pageURL(p,a));
});
test('window bounds survive monitor removal, negative origins, small screens and malformed state',()=>{
  const d={width:440,height:520,minWidth:320,minHeight:400},a=[{x:-1920,y:0,width:1920,height:1040},{x:0,y:0,width:1920,height:1040}];
  assert.equal(fitBounds({x:-1500,y:40,width:500,height:600},a,d).x,-1500);
  const b=fitBounds({x:5000,y:-2000,width:10000,height:10000},a.slice(1),d);assert.deepEqual(b,{x:0,y:0,width:1920,height:1040});
  const c=fitBounds({x:'x',y:null,width:-1,height:NaN},[{x:0,y:0,width:300,height:300}],d);assert.deepEqual(c,{width:300,height:300,x:0,y:0});
});
