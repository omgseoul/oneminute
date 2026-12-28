'use strict';
const {randomUUID}=require('node:crypto');
const TODO_ID=/^todo-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
function windowKind(id){return id==='main'||id==='calendar'?id:id==='todo'||id==='todo-personal'||TODO_ID.test(id)?'todo':null;}
function newWidgetId(kind){if(kind==='calendar')return 'calendar';if(kind==='todo')return 'todo-'+randomUUID();throw Error('Unknown widget');}
function widgetURL(id,origin){
  const kind=windowKind(id);if(!kind||kind==='main')throw Error('Unknown widget');
  const url=new URL('/calendar-widget.html',origin);url.searchParams.set('kind',kind);
  if(kind==='todo'){
    url.searchParams.set('widget',id);
    // Retain old window geometry and seed its existing scope without locking the filter.
    if(id==='todo'||id==='todo-personal')url.searchParams.set('initial_scope',id==='todo-personal'?'personal':'business');
  }
  return url.href;
}
function openWidgets(state){return Object.keys(state).filter(id=>id!=='main'&&windowKind(id)&&state[id]?.open===true);}
module.exports={windowKind,newWidgetId,widgetURL,openWidgets};
