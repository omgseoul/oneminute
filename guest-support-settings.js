(async()=>{
 function closeHelp(except){document.querySelectorAll('.qr-help').forEach(b=>{if(b===except)return;b.setAttribute('aria-expanded','false');document.getElementById(b.getAttribute('aria-controls')).hidden=true;});}
 document.addEventListener('click',e=>{const b=e.target.closest('.qr-help');if(b){const open=b.getAttribute('aria-expanded')!=='true';closeHelp(b);b.setAttribute('aria-expanded',String(open));document.getElementById(b.getAttribute('aria-controls')).hidden=!open;}else if(!e.target.closest('.qr-help-content'))closeHelp();});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')closeHelp();});
 const G=GuestSupport,I=GuestIcons,s=await omgSession.require({allowCompleted:true});if(!s)return;if(s.sessionKind!=='owner'){location.replace('app.html');return;}
 const {data:shares,error:shareError}=await omgSupabase.rpc('list_property_shares',{p_access_token:s.accessToken});
 if(shareError||!shares?.ok)throw Error('지점 목록을 불러오지 못했습니다. 다시 열어주세요.');
 const properties=(shares.properties||[]).filter(p=>p.is_own||(p.permissions||[]).includes('property_settings'));
 const params=new URLSearchParams(location.search),targetProperty=params.get('property_id')||params.get('web_checkin_property')||s.propertyId;
 const selected=properties.find(p=>p.property_id===targetProperty);if(!selected)throw Error('이 지점의 QR 설정을 관리할 권한이 없습니다.');
 let dirty=false,saving=false;const propertySelect=document.getElementById('qrPropertySelect');
 for(const p of properties)propertySelect.add(new Option(p.property_name,p.property_id));propertySelect.value=targetProperty;
 propertySelect.onchange=()=>{const next=propertySelect.value;propertySelect.value=targetProperty;if(next===targetProperty)return;if(uploading||saving){G.message('업로드 또는 저장이 끝난 후 지점을 변경해주세요.',true);return;}
  const move=()=>{const url=new URL(location.href);url.searchParams.delete('web_checkin_property');url.searchParams.set('property_id',next);location.assign(url.href);};
  if(!dirty){move();return;}const dialog=document.getElementById('qrSwitchDialog');document.getElementById('qrSwitchStay').onclick=()=>dialog.close();document.getElementById('qrSwitchLeave').onclick=()=>{dialog.close();move();};dialog.showModal();
 };
 let stale=false;
 const current=()=>{const active=omgSession.get?.();return !omgSession.get||active?.accessToken===s.accessToken&&active?.propertyId===s.propertyId;};
 function checkSession(){if(stale||current())return;stale=true;window.WebCheckinSettings?.invalidate();const form=document.getElementById('settings');form.hidden=true;form.inert=true;document.getElementById('webCheckinReservations').replaceChildren();document.querySelector('.web-checkin-dialog')?.close();G.message('로그인 지점이 변경되어 설정을 다시 불러옵니다…');const next=new URL(location.href),active=omgSession.get?.();if(active?.propertyId){next.searchParams.delete('web_checkin_property');next.searchParams.set('property_id',active.propertyId);if(next.href===location.href)location.reload();else location.replace(next.href);}else location.reload();}
 for(const event of ['storage','omg:session-changed','pageshow'])window.addEventListener(event,checkSession);
 const assertCurrent=()=>{checkSession();if(stale)throw Error('로그인 지점이 변경되었습니다.');};
 const auth={access_token:s.accessToken},call=async(a,d={})=>{assertCurrent();const result=await G.call(a,{...d,property_id:targetProperty},auth);assertCurrent();if(result.config?.property_id&&s.propertyId&&result.config.property_id!==targetProperty)throw Error('설정 지점이 일치하지 않습니다. 화면을 다시 열어주세요.');return result;};let state=await call('settings'),items=state.config.items.map(x=>({...x})),uploading=0,selectedItem=null;
 const form=document.getElementById('settings'),list=document.getElementById('items'),picker=document.getElementById('iconPicker'),enabled=document.getElementById('enabled');form.hidden=false;
 document.getElementById('qrPropertyName').textContent=selected.property_name;
 const webState=await window.WebCheckinSettings?.mount(s.accessToken,targetProperty,selected.property_name);assertCurrent();if(webState?.property_name)document.getElementById('qrPropertyName').textContent=webState.property_name;
 form.addEventListener('input',()=>dirty=true);form.addEventListener('change',()=>dirty=true);propertySelect.disabled=false;window.omgSelectPicker.mount(propertySelect,{title:'지점 선택'});

 enabled.checked=state.config.enabled;document.getElementById('chatEnabled').checked=state.config.chat_enabled;document.getElementById('chatIcon').innerHTML=I.svg('chat');
 enabled.onchange=()=>document.getElementById('enabledLabel').textContent=enabled.checked?'활성화':'비활성화';enabled.onchange();
 const closePicker=()=>{if(history.state?.qrIcons)history.back();else picker.close();};document.getElementById('closeIcons').onclick=closePicker;picker.addEventListener('cancel',e=>{e.preventDefault();closePicker();});window.addEventListener('popstate',()=>picker.open&&picker.close());
 function chooseIcon(id){if(selectedItem){dirty=true;selectedItem.icon=id;renderItems();}closePicker();}
 document.getElementById('noIcon').onclick=()=>chooseIcon(null);
 I.items.forEach(i=>{const b=document.createElement('button');b.type='button';b.className='icon-option';b.dataset.icon=i.id;b.innerHTML=I.svg(i.id)+'<small>'+i.id+'</small><span>'+G.esc(i.label)+'</span>';b.onclick=()=>chooseIcon(i.id);document.getElementById('iconOptions').append(b);});
 function renderItems(){list.replaceChildren();document.getElementById('itemCount').textContent=items.length+' / 9';document.getElementById('add').disabled=items.length>=9;
  items.forEach((item,index)=>{
   const el=document.createElement('section');el.className='item-editor';const asset=state.assets.find(a=>a.id===item.asset_id),icon=I.svg(item.icon);
   const media=asset?.mime==='application/pdf'?'PDF':'사진';
   el.innerHTML=`<div class="row between item-editor-heading"><b class="item-number">항목 ${index+1}</b><button type="button" class="delete-item" aria-label="항목 ${index+1} 삭제">삭제</button></div><div class="item-name-row"><button type="button" class="btn select-icon" aria-label="항목 ${index+1} 아이콘 변경" title="아이콘 변경">${icon||'<span class="item-icon-empty">＋</span>'}<span class="item-icon-chevron" aria-hidden="true">⌄</span></button><label class="field"><input maxlength="60" aria-label="항목 ${index+1} 메뉴 이름" placeholder="메뉴 이름 입력" value="${G.esc(item.title)}" required></label></div><div class="item-actions"><button type="button" class="btn asset-preview" ${asset?'':'disabled'}>${media} 보기 <span aria-hidden="true">↗</span></button><button type="button" class="btn attach-file">${asset?media+' 변경':'사진 추가'}</button><input type="file" accept="image/*,application/pdf" hidden aria-label="항목 ${index+1} 사진 또는 PDF 첨부"></div>`;
   el.querySelector('input[maxlength]').oninput=e=>item.title=e.target.value;
   el.querySelector('.delete-item').onclick=()=>{dirty=true;items.splice(index,1);renderItems();};
   el.querySelector('.select-icon').onclick=()=>{selectedItem=item;document.querySelectorAll('.icon-option').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.icon===item.icon)));picker.showModal();history.pushState({...history.state,qrIcons:true},'');};
   if(asset)el.querySelector('.asset-preview').onclick=()=>G.viewer(asset,item.title);
   el.querySelector('.attach-file').onclick=()=>el.querySelector('input[type=file]').click();
   el.querySelector('input[type=file]').onchange=async e=>{const f=e.target.files[0];if(!f)return;assertCurrent();uploading++;document.getElementById('save').disabled=true;G.message('파일을 올리고 있습니다…');try{const prepared=await G.photo(f),v=await G.call('upload',{property_id:targetProperty},auth,prepared);assertCurrent();dirty=true;item.asset_id=v.asset_id;state.assets.push(...v.assets);renderItems();G.message('첨부했습니다. 안내 설정 저장을 눌러주세요.');}catch(err){G.message(err.message,true);}finally{uploading--;document.getElementById('save').disabled=!!uploading;}};
   list.append(el);
  });
 }
 renderItems();document.getElementById('add').onclick=()=>{if(items.length>=9)return;dirty=true;items.push({title:'',asset_id:null,icon:null});renderItems();list.lastChild.querySelector('input').focus();};
 form.onsubmit=async e=>{e.preventDefault();if(uploading||saving)return;saving=true;const btn=document.getElementById('save');btn.disabled=true;try{if(items.some(i=>!i.asset_id))throw new Error('각 안내 항목에 파일을 첨부해주세요.');await call('save_settings',{enabled:enabled.checked,chat_enabled:document.getElementById('chatEnabled').checked,items});await window.WebCheckinSettings?.save();dirty=false;G.message('안내 설정을 저장했습니다.');}catch(err){G.message(err.message,true);}finally{saving=false;btn.disabled=false;}};
 const url=new URL('guest.html',location.href);url.searchParams.set('p',state.config.slug);document.getElementById('url').value=url.href;document.getElementById('preview').href=url.href;
 if(typeof qrcode==='function'){
  const qr=qrcode(0,'M');qr.addData(url.href);qr.make();
  const count=qr.getModuleCount(),scale=12,margin=4,canvas=document.createElement('canvas');canvas.width=canvas.height=(count+margin*2)*scale;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#000';
  for(let y=0;y<count;y++)for(let x=0;x<count;x++)if(qr.isDark(y,x))ctx.fillRect((x+margin)*scale,(y+margin)*scale,scale,scale);
  const png=canvas.toDataURL('image/png'),img=new Image();img.src=png;img.alt='게스트 안내 QR';document.getElementById('qr').replaceChildren(img);
  const bytes=Uint8Array.from(atob(png.split(',')[1]),c=>c.charCodeAt(0)),file=new File([bytes],'guest-support-qr.png',{type:'image/png'});
  let downloadUrl=null,downloadExpires=0;
  const downloadButton=document.getElementById('download');
  const downloadStatus=document.createElement('p');downloadStatus.className='help';downloadStatus.setAttribute('role','status');downloadButton.closest('.row').after(downloadStatus);
  async function downloadThroughBrowser(){assertCurrent();
   downloadStatus.textContent='QR 다운로드를 준비하고 있습니다…';
   if(!downloadUrl||Date.now()>downloadExpires){
    const uploaded=await G.call('upload',{property_id:targetProperty},auth,file),asset=uploaded.assets?.find(a=>a.id===uploaded.asset_id);
    if(!asset?.url)throw new Error('QR 다운로드 주소를 만들지 못했습니다. 다시 눌러주세요.');
    assertCurrent();const link=new URL(asset.url);link.searchParams.set('download',file.name);downloadUrl=link.href;downloadExpires=Date.now()+10*60*1000;
   }
   const link=document.createElement('a');link.href=downloadUrl;link.textContent='QR PNG 다운로드 다시 열기';link.className='btn wide';
   downloadStatus.replaceChildren(document.createTextNode('브라우저에서 QR 이미지를 저장해주세요. '),link);
   location.assign(downloadUrl);
  }
  downloadButton.onclick=async()=>{
   downloadButton.disabled=true;
   try{
    if(!window.OMGNative&&navigator.canShare?.({files:[file]})&&navigator.share){
     try{await navigator.share({files:[file],title:'게스트 접속 QR'});return;}catch(error){if(error.name==='AbortError')return;}
    }
    await downloadThroughBrowser();
   }catch(error){downloadStatus.textContent=error.message||'QR 저장에 실패했습니다. 다시 눌러주세요.';}
   finally{downloadButton.disabled=false;}
  };
 }else G.message('QR 생성기를 불러오지 못했습니다. 새로고침해주세요.',true);
 document.getElementById('copy').onclick=async()=>{try{await navigator.clipboard.writeText(url.href);G.message('주소를 복사했습니다.');}catch{document.getElementById('url').select();G.message('주소를 길게 눌러 복사해주세요.');}};
 G.message('');
})().catch(e=>GuestSupport.message(e.message,true));
