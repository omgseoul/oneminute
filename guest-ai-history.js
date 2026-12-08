(function(root){
 const labels={online:'예약사이트 메시지',qr:'현장 QR 채팅',test:'답변 테스트',arrival:'도착 시간 분석'};
 function outcome(h){
  if(h.error)return '처리 실패';
  if(['handoff','urgent'].includes(h.disposition)||h.status==='handoff')return h.disposition==='urgent'?'긴급 확인 필요':'자동답변 보류 · 직원 확인 필요';
  return ({sent:'발송 완료',completed:h.channel==='test'?'테스트 완료':h.channel==='arrival'?'분석 완료':'답변 완료',draft:'답변 생성 완료 · 승인 대기',failed:'처리 실패',rejected:'관리자 반려 · 미발송',stale:'새 메시지·직원 대응으로 미발송',cancelled:'직원 대응·조건 변경',pending:'대기',queued:'발송 대기',sending:'발송 중',generating:'답변 생성 중',leased:'답변 생성 중',running:'분석 중',uncertain:'발송 여부 확인 필요'})[h.status]||h.status;
 }
 function needsReview(h){return !!h.error||['handoff','urgent'].includes(h.disposition)||['failed','handoff','uncertain'].includes(h.status);}
 function render(history,esc,onlyReview=false){
  const all=Array.isArray(history)?history:[],rows=all.filter(h=>!onlyReview||needsReview(h));
  if(!rows.length)return '<p class="help">'+(all.length?'최근 내역에 확인이 필요한 건이 없습니다.':'아직 기록된 AI 처리 내역이 없습니다.')+'</p>';
  const field=(label,text)=>text?`<div class="ai-history-field"><b>${esc(label)}</b><p>${esc(text)}</p></div>`:'';
  return rows.map(h=>{
   const sources=Array.isArray(h.sources)?h.sources:[],parts=Array.isArray(h.parts)?h.parts:[];
   const refs=sources.map(s=>[s.number?`${s.number}번`:s.id?`항목 ${s.id}`:'',s.title].filter(Boolean).join(' · '));
   const service=parts.flatMap(p=>Array.isArray(p.sources)?p.sources:[]).some(s=>String(s).startsWith('service:'));
   const refText=refs.length?refs.join('\n'):service?'인사·감사 등 기본 응대 기준':h.channel==='qr'?'이 기록에는 참고 항목이 저장되어 있지 않습니다.':'참고한 매뉴얼 항목이 기록되어 있지 않습니다.';
   const replyLabel=h.channel==='test'?'테스트 답변 · 실제 발송 없음':['sent','completed','handoff'].includes(h.status)&&h.channel!=='arrival'?'AI 답변':'AI 생성 초안 · 발송 완료 아님';
   const stamp=new Date(h.created_at),fullDate=stamp.toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
   const dateParts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(stamp).map(p=>[p.type,p.value]));
   const shortDate=`${dateParts.month}.${dateParts.day} ${dateParts.hour}:${dateParts.minute}`;
   const fullStatus=outcome(h),shortStatus=({'자동답변 보류 · 직원 확인 필요':'답변 보류','긴급 확인 필요':'긴급 확인','답변 생성 완료 · 승인 대기':'승인 대기','관리자 반려 · 미발송':'반려','새 메시지·직원 대응으로 미발송':'미발송','직원 대응·조건 변경':'취소','발송 여부 확인 필요':'발송 확인'})[fullStatus]||fullStatus;
   const guest=[h.room_number,h.guest_name].filter(Boolean).join(' · ')||({test:'답변 테스트',arrival:'도착 시간 분석'})[h.channel]||'객실 미확인';
   const channel=({online:'온라인',qr:'QR',test:'테스트',arrival:'도착 분석'})[h.channel]||'QR';
   const cost=Number(h.credits||0).toLocaleString('ko-KR',{maximumFractionDigits:3});
   return `<details class="ai-history-item"><summary><span class="ai-history-line"><strong class="ai-history-guest">${esc(guest)}</strong><span class="ai-history-result">${esc(shortStatus)}</span></span><span class="ai-history-line ai-history-meta"><span>${esc(shortDate)} · ${esc(channel)}</span><span class="ai-history-cost">${cost} 크레딧${h.estimated?'*':''}</span></span></summary><div class="ai-history-detail">${field('처리 정보',[fullDate,labels[h.channel]||'현장 QR 채팅',guest,fullStatus,cost+' 크레딧'+(h.estimated?' · 추정 정산':'')].join(' · '))}${field(h.channel==='arrival'?'분석 대상':h.channel==='test'?'테스트 질문':'게스트 질문',h.question||'원문 기록이 없습니다.')}${h.channel==='arrival'?'':field(replyLabel,h.reply||'게스트에게 발송한 AI 답변이 없습니다.')}${field('판단 사유',h.reason||'상세 판단 사유가 저장되어 있지 않습니다.')}${field('오류',h.error)}${parts.map(p=>field(p.needs_human?'직원 확인이 필요한 질문':'판단한 질문',p.question)).join('')}${h.channel!=='arrival'?field('참고 매뉴얼',refText):''}</div></details>`;
  }).join('');
 }
 async function download(history,property){const rows=[['처리시각(KST)','채널','객실','게스트','처리 결과','크레딧','추정 정산','게스트 질문','AI 답변·초안','판단 사유','오류','참고 매뉴얼'],...history.map(h=>[new Date(h.created_at).toLocaleString('sv-SE',{timeZone:'Asia/Seoul'}),labels[h.channel]||h.channel,h.room_number||'',h.guest_name||'',outcome(h),Number(h.credits||0),h.estimated?'예':'아니오',h.question||'',h.reply||'',h.reason||'',h.error||'',(h.sources||[]).map(s=>[s.number||s.id,s.title].filter(Boolean).join(' · ')).join('\n')])];return root.OMGAttendanceExport.download(rows,'OMS_AI_사용내역_'+String(property).replace(/[\\/:*?"<>|]/g,'_')+'.xlsx',{sheetName:'AI 사용내역',columnWidths:[23,22,12,24,30,12,12,65,65,50,40,40]});}
 root.GuestAIHistory={render,outcome,needsReview,download};
})(typeof window==='undefined'?globalThis:window);
