(function(root){
 function parse(raw,context){
  const lines=String(raw||'').replace(/\\n/g,'\n').trim().split('\n'),title=lines.shift();
  if(!/^\[자동메시지 [^\]]+\]$/.test(title))return null;
  const values={},notes=[];let property='',room='',booking='',reference='';
  const keys=['예약사이트','게스트','예약일','체크인','체크아웃','메시지','재전송','설정된 발송 시점','발송','사유'];
  for(const line of lines){const s=line.trim();if(!s)continue;const identity=s.match(/^(.+) · 객실 (.+)$/),ids=s.match(/^예약 #([0-9]+)(?: · 채널 예약번호 (.+))?$/),key=keys.find(k=>s.startsWith(k+': '));
   if(identity)[,property,room]=identity;else if(ids)[,booking,reference='']=ids;else if(key)values[key]=s.slice(key.length+2);else notes.push(s);
  }
  if(!property||!booking)return null;
  const complete=title.includes('발송 완료'),reason=values['사유']||notes.shift()||'알림에 사유가 기록되지 않았습니다.';
  let result=notes.join('\n')||(complete?'발송 완료 · 추가 발송 불필요':'게스트 대화에서 발송 상태를 확인해주세요.');
  if(complete&&['게스트에게 발송 완료되었습니다. 추가로 보내지 않아도 됩니다.','추가로 발송할 필요가 없습니다.'].includes(result))result='발송 완료 · 추가 발송 불필요';
  const stay=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'')?value.replaceAll('-','.'):'';
  const fields=[['지점',property],['객실',room],['게스트',values['게스트']||'이름 미등록'],['예약사이트',values['예약사이트']||'미확인'],['PMS예약번호',booking],['채널 예약번호',reference||'미확인'],['예약일',values['예약일']||'미확인'],['체크인',values['체크인']||stay(context?.arrival)||'미확인'],['체크아웃',values['체크아웃']||stay(context?.departure)||'미확인'],['메시지',values['메시지']||'미확인']];
  if(values['재전송'])fields.push(['재전송',values['재전송']]);
  return {title:title.slice(1,-1),property,fields,complete,reason,result,scheduled:values['설정된 발송 시점']||'미확인',sent:values['발송']||'미확인'};
 }
 function render(data){
  const el=(tag,cls,value)=>{const e=document.createElement(tag);e.className=cls;if(value!=null)e.textContent=value;return e;};
  const root=el('section','auto-message-report'),table=el('dl','auto-report-table');table.setAttribute('aria-label','예약정보');
  for(const [key,value] of data.fields){const row=el('div','auto-report-row');row.append(el('dt','',key),el('dd','',value));table.append(row);}root.append(table);
  const timeline=el('ol','auto-report-timeline');timeline.setAttribute('aria-label','발송 시간 흐름');
  for(const [label,value,done] of [['예정',data.scheduled,false],[data.complete?'발송 완료':'실제 발송',data.complete?data.sent:'완료 미확인',data.complete]]){const step=el('li',done?'is-done':'');step.append(el('span','auto-report-badge',label),el('span','auto-report-time',value));timeline.append(step);}root.append(timeline);
  for(const [label,value,cls] of [['사유',data.reason,''],['결과',data.result,data.complete?'is-complete':'']]){const row=el('div','auto-report-note '+cls);row.append(el('b','',label),el('span','',value));root.append(row);}return root;
 }
 root.OMSAutoMessageReport={parse,render};if(typeof module!=='undefined')module.exports={parse};
})(typeof window==='undefined'?globalThis:window);
