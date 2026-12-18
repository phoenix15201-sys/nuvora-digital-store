'use strict';
window.nvDepositInbox=async function(host,api){
 const el=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n};
 host.style.cssText+=';min-width:0;overflow-wrap:anywhere;color:#f7f2ff;display:grid;gap:12px';
 const msg=el('p','Loading deposits…'),list=el('div'),top=el('div');
 msg.setAttribute('role','status');host.replaceChildren(top,msg,list);
 const button=(parent,text,run)=>{
  const b=el('button',text);b.type='button';b.className='space-back';b.style.cssText='margin:4px 6px 4px 0;padding:10px 13px;border:1px solid #a781db66;background:#382653;color:white;border-radius:10px;cursor:pointer;width:auto';
  b.onclick=async()=>{if(b.disabled)return;b.disabled=true;try{await run()}catch(e){msg.textContent=e.message;msg.scrollIntoView({block:'nearest'})}finally{b.disabled=false}};
  parent.append(b);return b;
 };
 const money=v=>Number(v).toLocaleString()+' Ks';
 let seq=0;
 async function reload(note=''){
  const request=++seq;
  msg.textContent=note||'Loading deposits…';list.replaceChildren();
  const j=await api('nv_admin_deposits');
  if(request!==seq||!host.isConnected)return;
  msg.textContent=[note,j.pending.length+' pending',!j.canSend?'Sign in with /webadminlogin to resend receipts.':!j.matches?'New alerts go to a different Telegram ID. Check NV_ADMIN_ID.':'New alerts are configured for your Telegram ID.'].filter(Boolean).join(' · ');
  for(const d of j.pending){
   const card=el('article'),proof=el('div'),status=el('p');
   card.style.cssText='padding:16px;margin-bottom:12px;border-radius:16px;background:#221933;border:1px solid #74559f88;min-width:0';
   const ref={id:d.id,version:d.version};
   card.append(el('strong',money(d.amount)+' · Pending'),el('p',d.id+' · '+d.created),el('p','Telegram ID '+d.user+' · Last digits '+d.suffix));
   if(d.note)card.append(el('small',d.note));
   button(card,'View receipt',async()=>{
    status.textContent='Loading receipt…';
    try{
     const r=await api('nv_admin_proof',ref);
     const img=el('img');img.alt='Deposit receipt '+d.id;img.style.cssText='display:block;width:100%;max-width:440px;height:auto;object-fit:contain;margin-top:10px';img.src='data:image/jpeg;base64,'+r.image;
     await img.decode();proof.replaceChildren(img);status.textContent='';
    }catch(e){status.textContent=e.message}
   });
   if(j.canSend)button(card,'Resend to my Telegram',async()=>{
    status.textContent='Sending…';
    try{await api('nv_admin_resend',ref);status.textContent='Sent to your private bot chat.'}catch(e){status.textContent=e.message}
   });
   status.setAttribute('role','status');card.append(status,proof);
   const label=el('label'),check=el('input');check.type='checkbox';check.style.cssText='width:18px;height:18px;display:inline-block;margin-right:8px';label.style.cssText='display:block;margin:12px 0;line-height:1.55';
   label.append(check,'I verified the receipt, full bank reference and actual credit, and checked for reuse.');card.append(label);
   const actions=el('div');card.append(actions);
   async function decide(decision){
    if(decision==='approve'&&!check.checked){status.textContent='Verify payment and tick the box first.';return}
    if(!confirm((decision==='approve'?'Credit ':'Reject ')+money(d.amount)+' for Telegram ID '+d.user+'?\n'+d.id))return;
    actions.inert=true;status.textContent='Processing…';
    try{
     const r=await api('nv_admin_decide',{...ref,decision,confirmed:true});
     await reload(d.id+' · '+r.status);
    }catch(e){status.textContent=e.message+' Refresh before retrying.'}
   }
   button(actions,'Approve',()=>decide('approve')).style.background='#17604c';
   button(actions,'Reject',()=>decide('reject')).style.background='#732b49';
   list.append(card);
  }
  if(!j.pending.length)list.append(el('p','No pending deposits.'));
  if(j.recent.length)list.append(el('h3','Recently submitted · reviewed'));
  for(const d of j.recent)list.append(el('p',d.id+' · '+money(d.amount)+' · '+d.status+' · '+d.created));
 }
 button(top,'Refresh deposits',()=>reload());
 try{await reload()}catch(e){msg.textContent=e.message}
};
