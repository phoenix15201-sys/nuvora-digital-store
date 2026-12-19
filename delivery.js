// Shared by the two authenticated web order panels.
window.nvDeliver = function(host,id,details,send,refresh){
  const el=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n};
  const box=el('div'),mode=el('select'),input=el('input'),submit=el('button'),msg=el('p');
  box.style.cssText='display:grid;gap:12px;padding:14px;background:#29183efe;border:1px solid #c3a0ff66;border-radius:16px;color:white';
  box.append(el('b','Deliver to order #'+id));
  if(!details.delivery_v2){box.append(el('p','Update and redeploy Code.gs before sending.'));host.append(box);return}
  const premium=details.premium_delivery ?? (details.items||[]).some(i=>i.premium===true);
  if(!premium){
    submit.textContent='Mark Delivered';
    submit.style.cssText='padding:12px;background:#7746bb;color:white;border-radius:12px';
    submit.type='button';
    submit.onclick=async()=>{
      if(submit.disabled||!confirm('Order #'+id+' · Already fulfilled?'))return;
      submit.disabled=true;
      try{await send({delivery_type:'direct'});}
      catch(e){msg.textContent=e.message;submit.disabled=false;return}
      box.replaceChildren(el('p','Ready · Order fulfilled'));
      try{await refresh()}catch{box.append(el('p','Refresh the list.'))}
    };
    box.append(submit,msg);host.append(box);return;
  }
  mode.setAttribute('aria-label','Delivery method');
  for(const [v,t] of [['link','Gift link'],['code','Redeem code'],['direct','Already fulfilled · no link or code']]){
    if(v==='direct'&&(details.items||[]).some(i=>/with link/i.test(i.name)))continue;
    mode.add(new Option(t,v));
  }
  for(const x of [input,mode])x.style.cssText='width:100%;min-width:0;box-sizing:border-box;background:#1b112b;color:#fff;padding:12px;border:1px solid #9878bb;border-radius:10px;font-size:16px';
  submit.type='button';submit.style.cssText='padding:12px;background:#7746bb;color:white;border-radius:12px;cursor:pointer';
  input.autocomplete='off';input.autocapitalize='off';input.spellcheck=false;
  msg.setAttribute('role','status');
  mode.onchange=()=>{
    input.value='';input.hidden=mode.value==='direct';input.style.display=input.hidden?'none':'block';
    input.placeholder=mode.value==='code'?'Enter redeem code':'https://…';
    input.setAttribute('aria-label',input.placeholder);input.maxLength=mode.value==='code'?512:1008;
    submit.textContent=input.hidden?'Confirm fulfilled':'Send & mark Ready';msg.textContent='';
  };
  mode.onchange();
  submit.onclick=async()=>{
    if(submit.disabled)return;
    const type=mode.value,v=input.value.trim();
    if(type==='link'){
      try{const u=new URL(v);if(!/^https:\/\/[^\s\\]+$/i.test(v)||u.username||u.password)throw Error()}
      catch{msg.textContent='Enter a valid HTTPS link.';return}
    }
    if(type==='code'&&(!v||/^https?:/i.test(v)||/[\x00-\x1f\x7f]/.test(v))){msg.textContent='Enter a redeem code without a URL.';return}
    if(!confirm('Order #'+id+'\n'+mode.selectedOptions[0].text+'\n'+v+'\n\nConfirm this delivery? It will be final.'))return;
    submit.disabled=input.disabled=mode.disabled=true;
    try{
      await send({delivery_type:type,gift_link:type==='link'?v:'',redeem_code:type==='code'?v:''});
    }catch(e){msg.textContent=e.message+' · Refresh orders before retrying.';submit.disabled=input.disabled=mode.disabled=false;return}
    input.value='';box.replaceChildren(el('p','Ready · Delivery saved for this order.'));
    try{await refresh()}catch{box.append(el('p','Reload the order list. Do not send twice.'))}
  };
  box.append(mode,input,submit,msg);host.append(box);
};
