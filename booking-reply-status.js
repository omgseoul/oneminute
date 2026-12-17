/* Stored reply decisions: read status never starts an AI request in the browser. */
window.OMSReplyStatus=(()=>{
 const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function markup(){return '<div class="booking-reply-field"><label>회신상태 : <select aria-label="회신상태" disabled><option value="true">회신필요</option><option value="false">회신불필요</option></select></label><small role="status">확인 중…</small></div>';}
 function bind(host,b,{token,onChange}={}){
  const field=host.querySelector('.booking-reply-field');if(!field)return;
  if(field._replyLoad){field._replyLoad();return;}
  const select=field.querySelector('select'),note=field.querySelector('small');let state,busy=false,lastRead=0;
  const call=async(action,data={})=>{const {data:value,error}=await omgSupabase.rpc('guest_reply_status',{p_access_token:token,p_property_id:b.property_id,p_channel:b.kind==='qr'?'qr':'online',p_thread_id:String(b.booking_id||b.id),p_action:action,p_data:data});if(error||!value?.ok)throw Error(error?.message||'회신상태를 확인하지 못했습니다.');return value;};
  const render=value=>{state=value;select.value=String(value.needs_reply);field.dataset.needed=String(value.needs_reply);note.textContent=['pending','reviewing'].includes(value.review_state)?'AI 검토 중':value.review_state==='error'?'직원 확인 필요':value.review_state==='manual'?'직원 지정':'';field.title=value.reason||'';select.disabled=false;};
  field._replyLoad=async(force=false)=>{if(busy||(!force&&Date.now()-lastRead<10000))return;busy=true;lastRead=Date.now();try{const value=await call('read');if(field.isConnected)render(value);}catch(e){note.textContent=e.message;lastRead=0;}finally{busy=false;}};
  select.onchange=async()=>{if(busy||!state)return;busy=true;select.disabled=true;try{const value=await call('set',{needs_reply:select.value==='true',revision:state.revision});render(value);onChange?.(value);}catch(e){select.value=String(state.needs_reply);note.textContent=e.message;lastRead=0;}finally{busy=false;select.disabled=false;}};
  field._replyLoad();
 }
 return {markup,bind};
})();
