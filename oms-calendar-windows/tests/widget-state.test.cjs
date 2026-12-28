const test=require('node:test'),assert=require('node:assert/strict');
const {windowKind,newWidgetId,widgetURL,openWidgets}=require('../widget-state.cjs');
test('every To do command creates a distinct durable identity, separate from its filters',()=>{
  const ids=Array.from({length:20},()=>newWidgetId('todo'));
  assert.equal(new Set(ids).size,20);
  for(const id of ids){assert.equal(windowKind(id),'todo');const url=new URL(widgetURL(id,'https://example.test'));assert.equal(url.searchParams.get('widget'),id);assert.equal(url.searchParams.get('kind'),'todo');assert.equal(url.searchParams.has('scope'),false);}
  assert.equal(newWidgetId('calendar'),'calendar');assert.throws(()=>newWidgetId('todo-personal'));
});
test('old widgets restore their IDs and scope hints without locking personal/business',()=>{
  const id=newWidgetId('todo'),state={main:{open:true},calendar:{open:true},todo:{open:true},'todo-personal':{open:true},[id]:{open:true},unknown:{open:true},[newWidgetId('todo')]:{open:false}};
  assert.deepEqual(openWidgets(state),['calendar','todo','todo-personal',id]);
  for(const [key,scope] of [['todo','business'],['todo-personal','personal']]){const url=new URL(widgetURL(key,'https://example.test'));assert.equal(url.searchParams.get('widget'),key);assert.equal(url.searchParams.get('initial_scope'),scope);assert.equal(url.searchParams.has('scope'),false);}
  for(const id of ['__proto__','constructor','todo-../../file','todo-bad']){assert.equal(windowKind(id),null);assert.throws(()=>widgetURL(id,'https://example.test'));}
});
