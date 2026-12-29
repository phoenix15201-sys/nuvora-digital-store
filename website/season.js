(()=>{
'use strict';
const $=s=>document.querySelector(s),api=window.NUVORA_API;
const base={mode:'original',title:'Nuvora',accent:'#58204a',start:'',end:'',image:''};
function render(root,t,preview=false){
 const day=new Date(Date.now()+23400000).toISOString().slice(0,10);
 if(!t||(!preview&&((t.start&&day<t.start)||(t.end&&day>t.end))))t=base;
 const custom=t.mode==='custom'&&/^assets\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(png|jpe?g|webp|gif)$/i.test(t.image);
 const img=custom?t.image:(t.mode==='christmas'?'assets/nv-season/christmas.webp':'assets/home-background.webp');
 root.dataset.look=custom?'custom':t.mode==='christmas'?'christmas':'original';
 root.style.setProperty('--nv-accent',/^#[a-f0-9]{6}$/i.test(t.accent)?t.accent:base.accent);
 root.style.setProperty("--nv-wall",'url("'+img+'")');

 root.querySelector('.nv-title').textContent=t.title||base.title;
}
const icons={
Home:'M3 10 12 3l9 7v11h-6v-7H9v7H3Z',
Orders:'M3 7l9-5 9 5v10l-9 5-9-5Z M3 7l9 5 9-5M12 12v10M8 4l9 5',
Wallet:'M20 7H5a2 2 0 0 1 0-4h13v4M3 5v14q0 2 2 2h16V7M21 12h-6v5h6',
Support:'M3 14v-2a9 9 0 0 1 18 0v5q0 4-7 4M3 12h4v6H3ZM21 12h-4v6h4',
Search:'M16 16l5 5M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
Shop:'M4 8h16l1 13H3ZM8 10V6a4 4 0 0 1 8 0v4'};
const icon=k=>'<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="'+icons[k]+'"/></svg>';
const groups=[['games','Games','MLBB, PUBG, Valorant'],['premium','Premium','Discord, Spotify, YouTube'],['bundle','Bundles','Special offers'],['fashion','Fashion','Clothing & accessories']];
function menu(root){
 root.className='nv-screen';
 root.innerHTML=`<div class="nv-box">
 <header><div class="word"><span>✦</span> NUVORA</div>
 <nav></nav><button type="button" class="nv-back" hidden>‹ Back</button></header>
 <div class="nv-main"><div class="nv-welcome"><div class="nv-title"></div>
 <p class="nv-tag">Game top-ups, premium apps and more. Choose a category to get started.</p></div>
 <div class="nv-list"><h2>Shop by category</h2>${groups.map(([k,name,desc],i)=>'<button class="nv-row" data-go="'+k+'"><i style="--pos:'+['42.1','55.8','69.6','83.2'][i]+'%"></i><b>'+name+'<small>'+desc+'</small></b><span>›</span></button>').join('')}</div></div>
 <div class="nv-inner" hidden><div id="nv-account" hidden></div></div></div>`;
 render(root,base);
}
if($('#nv-preview')){menu($('#nv-preview'));window.nvPreview=t=>render($('#nv-preview'),t,true);return}
const old=$('#menu'),tools=$('.final-tools'),opts=$('#menuOptions');
if(!old||!tools||!opts||$('#nv-store'))return;
const cats=[...opts.querySelectorAll('[data-category]')];
const root=document.createElement('section');root.id='nv-store';menu(root);
document.body.prepend(root);
const inner=$('.nv-inner'),acc=$('#nv-account');
inner.append(old);
document.body.classList.add('nv-active');
let theme=base,session='',serial=0;
function go(key){
 if(key==='Shop')key='Home';
 const back=root.querySelector('.nv-back');
 back.hidden=!['games','premium','bundle','fashion','Chat','OrderChat','Deposit'].includes(key);
 back.dataset.go=key==='Chat'||key==='OrderChat'?'Support':key==='Deposit'?'Wallet':'Home';
 back.textContent=back.dataset.go==='Home'?'‹ Categories':'‹ '+back.dataset.go;
 const home=key==='Home',wallet=['Wallet','Deposit','Support','Chat'].includes(key);
 serial++;
 window.dispatchEvent(new Event('nv-close'));
 root.dataset.route=key;
 $('.nv-main').hidden=!home;inner.hidden=home;acc.hidden=!wallet;old.hidden=wallet||home;
 acc.replaceChildren();
 const category=cats.find(x=>x.dataset.category===key.toLowerCase());
 if(category&&!wallet)category.click();
 if(key==='Orders'||key==='OrderChat')window.dispatchEvent(new CustomEvent('nv-track',{detail:key==='OrderChat'}));
 if(key==='Admin')tools.querySelector('[data-admin]').click();
 if(key==='Support')publicSupport();else if(wallet)account(key==='Deposit',key==='Chat');
 syncDock(key==='Deposit'?'Wallet':['Chat','OrderChat'].includes(key)?'Support':key);
 window.scrollTo({top:0,behavior:'instant'});
 if(key==='Search')$('#catalogueQuery').focus();
}
function visit(k){if(location.hash!=='#'+k)history.pushState(null,'','#'+k);go(k)}
function navigate(){
 const k=location.hash.slice(1);
 go(['Home','Orders','Wallet','Deposit','Support','Search','Shop','Chat','OrderChat','Admin',...groups.map(g=>g[0])].includes(k)?k:({menu:'Home',orders:'Orders',support:'Support',admin:'Admin',footer:'Support'}[k]||'Home'));
}
root.addEventListener('click',e=>{
 const k=e.target.closest('[data-go]')?.dataset.go;
 if(k)visit(k);
 if(e.target.closest('#backToCategories'))visit('Home');

});
window.addEventListener('popstate',navigate);
window.addEventListener('nv-wallet',()=>visit('Wallet'));
window.addEventListener('nv-pay',()=>visit('Deposit'));
window.addEventListener('nv-orders',()=>visit('Orders'));
window.addEventListener('nv-help',()=>visit('Support'));
async function call(action,extra={}){
 if(!api)throw Error('Store configuration unavailable.');
 const write=action==='nv_deposit_submit'||action==='nv_wallet_buy';
 const abort=new AbortController();
 const timer=setTimeout(()=>abort.abort(),(write||action==='rk_pay'||action==='web_submit')?90000:20000);
 let j;
 try {
  const r=await fetch(api,{signal:abort.signal,method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify({action,session,...extra})});
  if(!r.ok)throw Error();
  j=await r.json();
  if(!j||typeof j.ok!=='boolean')throw Error();
 }catch(e){
  const err=Error(action==='nv_wallet_buy'?'Check Wallet history before retrying.':write?'Deposit not confirmed. Check deposit history before sending again.':
   !navigator.onLine?'You’re offline. Check your connection.':abort.signal.aborted?'Connection timed out.':'Cannot reach the store.');
  err.uncertain=write;
  throw err;
 }finally{clearTimeout(timer)}
 if(!j.ok)throw Error(j.error||'Request unavailable.');
 return j;
}
window.nvRkRequest=(action,payload)=>{
 if(!['final_balance','rk_quote','rk_result','rk_pay','nv_wallet_buy','web_submit'].includes(action))throw Error('Unknown checkout');
 if(!session&&action!=='web_submit')throw Error('Open My wallet and sign in first.');
 return call(action,payload);
};
let sdkPromise;
function telegramSDK(){
 if(window.Telegram?.Login?.auth)return Promise.resolve();
 if(!sdkPromise)sdkPromise=new Promise((ok,fail)=>{
  const s=document.createElement('script');
  const timer=setTimeout(()=>{s.remove();fail(Error('Timeout'))},15000);
  s.src='https://oauth.telegram.org/js/telegram-login.js?6';s.async=true;
  s.onload=()=>{clearTimeout(timer);window.Telegram?.Login?.auth?ok():fail(Error('SDK unavailable'))};
  s.onerror=()=>{clearTimeout(timer);s.remove();fail(Error('SDK unavailable'))};
  document.head.append(s);
 }).catch(e=>{sdkPromise=null;throw e});
 return sdkPromise
}
function publicSupport(){
 const email='phoenix1522001@gmail.com';
 const el=s=>acc.querySelector(s);
 let order='',hasOrder=false;
 try{
  const key=localStorage.getItem('nuvora-last-order-key');
  hasOrder=/^[a-f0-9]{64}$/.test(key||'');
  const saved=JSON.parse(localStorage.getItem('nv-web-keys')||'[]').find(r=>r.key===key);
  if(hasOrder&&/^W[A-F0-9]{16}$/.test(saved?.id))order=saved.id;
 }catch{}
 acc.innerHTML=`<section class="care">
 <div class="care-left"><div class="care-title"><i>${icon('Support')}</i><div><small>NUVORA / SUPPORT</small><h2>How can we help?</h2></div></div>
 <p>For an order question, include your order ID. Never share passwords, login codes or tracking keys.</p>
 <section class="care-card">
 <h3>Chat with us</h3>
 <p>${hasOrder?'Ask about an order saved on this device, or open your account inbox.':session?'Send a message and check replies in your account.':'Sign in with Google or Telegram for store chat. No store login is needed for email.'}</p>
 ${hasOrder?'<button class="care-go" id="care-order">Open order chat →</button>':''}
 <button id="care-chat" class="${hasOrder?'care-secondary':'care-go'}">${session?'Open account chat':'Sign in to chat'} →</button>
 </section>
 </div><div class="care-right"><h3>Other ways to reach us</h3>
 <details class="care-card" id="care-email">
 <summary><span>✉ &nbsp; Email support<small>${email}</small></span></summary>
 <form>
 <label>Topic<select name="topic"><option>Order status</option><option>Payment or deposit</option><option>Product question</option><option>Account help</option><option>Other</option></select></label>
 <label>Order ID (optional)<input name="ref" maxlength="48" placeholder="Your order number" autocomplete="off"></label>
 <label>Message<textarea name="body" rows="4" maxlength="500" required placeholder="Tell us what happened…"></textarea></label>
 <p>Review your draft and press Send in your email app. Attach a receipt there if needed.</p>
 <button type="submit" class="care-go">Compose in Gmail ↗</button>
 <a id="care-mail">Use my email app</a>
 <button type="button" id="care-copy">Copy email address</button><small role="status"></small>
 </form></details>
 <a class="care-card care-tg" href="https://t.me/slimelll" target="_blank" rel="noopener noreferrer"><span>Telegram<small>@slimelll</small></span>↗</a></div>
 </section>`;
 if(hasOrder)el('#care-order').onclick=()=>visit('OrderChat');
 el('#care-chat').onclick=()=>visit('Chat');
 const f=el('form'), fields=f.elements, mail=el('#care-mail');
 fields.ref.value=order;
 function draft(){
  const ref=fields.ref.value.trim(),subject='NUVORA • '+fields.topic.value+(ref?' • '+ref:'');
  const body=(ref?'Order ID: '+ref+'\n\n':'')+fields.body.value.trim();
  const privateText=/[a-f0-9]{64}/i.test(body);
  mail.href='mailto:'+email+(privateText?'':'?subject='+encodeURIComponent(subject)+'&body='+encodeURIComponent(body));
  fields.body.setCustomValidity(privateText?'Remove the private tracking key. Use your order ID only.':fields.body.value.trim()?'':'Please add a message.');
  return 'https://mail.google.com/mail/?view=cm&fs=1&to='+encodeURIComponent(email)+'&su='+encodeURIComponent(subject)+'&body='+encodeURIComponent(body);
 }
 f.oninput=draft;f.onchange=draft;draft();
 mail.onclick=e=>{draft();if(!f.reportValidity())e.preventDefault()};
 f.onsubmit=e=>{
  e.preventDefault();const url=draft();if(!f.reportValidity())return;
  window.open(url,'_blank','noopener,noreferrer');
  el('[role=status]').textContent='If Gmail did not open, use your email app or copy the address.';
 };
 el('#care-copy').onclick=async()=>{
  try{await navigator.clipboard.writeText(email);el('[role=status]').textContent='Email copied.'}
  catch{el('[role=status]').textContent='Press and hold the address above to copy it.'}
 };
}
function account(deposit,support=false){
 const id=serial;
 acc.innerHTML=`<h2>${support?'Customer support':deposit?'Deposit':'My wallet'}</h2>
 <div id="nv-login"><p>${support?'Sign in for private messages with NUVORA.':'Sign in to see your balance and deposits.'}</p><button type="button" disabled>Continue with Telegram</button><div id="nv-google" style="margin:14px auto;max-width:100%"></div></div>
 ${!support&&!deposit?'<div class="nv-switch"><button data-go="Deposit">＋ Deposit</button></div>':''}
 <p role="status" id="nv-status"></p><div id="nv-info"></div><button id="nv-out" hidden>Log out</button>`;
 const status=$('#nv-status'),info=$('#nv-info'),login=$('#nv-login'),logout=$('#nv-out');
 logout.onclick=()=>{call('final_logout').catch(()=>{});session='';visit(support?'Support':'Wallet')};
 async function load(){
  login.querySelector('button').disabled=true;
  status.textContent='Checking account…';
  try{
   if(support){
    const refresh=async()=>{
     const j=await call('nv_help_list');if(id!==serial)return;
     history.replaceChildren();
     for(const m of j.messages){const a=document.createElement('p');a.textContent=(m.sender==='admin'?'NUVORA':'You')+' · '+m.created+' — '+m.text;history.append(a)}
    };
    info.innerHTML='<div id="nv-log"></div><form><label>How can we help?<input required maxlength="1000" placeholder="Never share passwords or OTPs"></label><button>Send</button><button type="button">Refresh</button></form>';
    const history=info.querySelector('#nv-log'),f=info.querySelector('form'),input=f.querySelector('input'),btn=f.querySelector('button');
    await refresh();if(id!==serial)return;
    login.hidden=true;logout.hidden=false;status.textContent="Messages stay in this account. Refresh to see replies.";
    f.onsubmit=async ev=>{ev.preventDefault();if(btn.disabled)return;btn.disabled=true;try{await call('nv_help_send',{text:input.value});input.value='';await refresh()}catch(e){status.textContent=e.message}finally{btn.disabled=false}};
    f.lastChild.onclick=()=>refresh().catch(e=>status.textContent=e.message);
    return;
   }
   const j=await call(deposit?'nv_deposit_info':'final_balance');
   if(id!==serial)return;
   if(!deposit && !(typeof j.balance==='number'||(typeof j.balance==='string'&&j.balance.trim())) )throw Error('Balance unavailable.');
   if(!deposit&&!Number.isFinite(Number(j.balance)))throw Error('Balance unavailable.');
   login.hidden=true;logout.hidden=false;
   if(!deposit){status.textContent=Number(j.balance).toLocaleString()+' Ks';
    info.innerHTML='<h3>Latest wallet orders</h3>';
    const linkBox=document.createElement('section'),linkNote=document.createElement('p');
    linkBox.style.cssText='border:1px solid #a78bfa66;border-radius:16px;padding:14px;margin:14px 0';
    info.prepend(linkBox);
    linkBox.append(linkNote);
    const linkButton=document.createElement('button');linkButton.type='button';
    const current=session;
    const active=()=>serial===id&&current===session;
    const restart=()=>{if(active()){session='';go('Wallet')}};
    if(j.linked){
      linkNote.textContent='Shared wallet · Telegram '+j.telegram_id+' · Google linked. Unlinking leaves all shared funds and orders with Telegram.';
      linkButton.textContent='Unlink accounts';linkBox.append(linkButton);
      linkButton.onclick=async()=>{
        if(!active()||!confirm('Disconnect Google from this wallet? All shared funds stay with Telegram.'))return;
        linkButton.disabled=true;
        try{await call('nv_unlink',{confirm:true});restart()}catch(e){linkNote.textContent=e.message;linkButton.disabled=false}
      };
    }else if(j.provider==='google'){
      linkNote.textContent='Google wallet · Optional linking uses your Telegram balance for both sign-ins. No transfers. Clear your Google balance and open orders first.';
      linkButton.textContent='Link Telegram wallet';linkBox.append(linkButton);
      linkButton.onclick=async()=>{
        if(!active())return;
        linkButton.disabled=true;
        try{
          const [cfg]=await Promise.all([call('nv_tg_challenge'),telegramSDK()]);
          if(!active())return;
          linkButton.disabled=false;linkButton.textContent='Verify Telegram';
          linkButton.onclick=()=>{
            if(!active()||linkButton.disabled)return;
            linkButton.disabled=true;
            linkNote.textContent='Confirm your own account in Telegram. Reopen Wallet if the window closes.';
            window.Telegram.Login.auth({client_id:Number(cfg.client_id),scope:['profile'],nonce:cfg.nonce},async data=>{
              if(!active())return;
              let proof;
              try{
                if(!data?.id_token)throw Error('Cancelled. Reopen Wallet.');
                proof=(await call('nv_tg_login',{nonce:cfg.nonce,id_token:data.id_token})).token;
                if(!active()||!proof)return;
                const a=await call('nv_link_preview',{telegram_session:proof});
                if(!active())return;
                if(!confirm('Link '+a.google+' to Telegram '+a.telegram+'? Both sign-ins will be able to spend this Telegram balance and see its history and support messages. Old Google history stays separate. Only link accounts you own.')){
                  linkNote.textContent='Cancelled. Reopen Wallet to retry.';return
                }
                await call('nv_link_commit',{telegram_session:proof,expected:a.telegram,confirm:true});
                if(active()){alert('Linked. Sign in again with Google or Telegram.');restart()}
              }catch(e){if(active())linkNote.textContent=e.message+' Reopen Wallet or sign in again.'}
              finally{if(proof)call('final_logout',{session:proof}).catch(()=>{})}
            });
          };
        }catch(e){linkNote.textContent=e.message;linkButton.disabled=false}
      };
    }else linkNote.textContent='Telegram wallet · To link Google, log out and sign in with Google first.';
    const history=await call('final_history');if(id!==serial)return;
    for(const o of history.orders.slice().reverse()){const a=document.createElement('p');a.textContent=o.product_name+' · '+o.status+' · '+o.order_id;info.append(a)}
    if(!history.orders.length)info.append('No wallet orders yet.');
    return}
   if(!j.payment||!Array.isArray(j.history))throw Error('Deposit unavailable. Contact support.');
   status.textContent=j.payment;
   info.innerHTML=`<form id="nv-proof"><label>Amount (Ks)<input required type="number" name="amount" min="1" max="999999999" step="1"></label><label>Transaction number · last 4 or 5 digits<input name="suffix" required inputmode="numeric" pattern="[0-9]{4,5}" maxlength="5"></label><label>Receipt · JPG or PNG up to 2 MB<input name="receipt" required type="file" accept="image/png,image/jpeg"></label><small>Sent to the store admin via Telegram. Your balance changes after approval.</small><button>Submit deposit</button><p role="status"></p></form><div id="nv-history"></div><button data-go="Deposit">Refresh status</button>`;
   const f=$('#nv-proof'),msg=f.querySelector('p'),btn=f.querySelector('button');
   for(const item of j.history){const a=document.createElement('p');a.textContent=item.id+' · '+Number(item.amount).toLocaleString()+' Ks · '+item.status;$('#nv-history').append(a)}
   if(j.history.some(x=>x.status==='Pending')){f.hidden=true;status.textContent='Deposit pending admin review.'}
   f.onsubmit=async e=>{
    e.preventDefault();if(btn.disabled)return;btn.disabled=true;
    try{
     const file=f.elements.receipt.files[0];
     if(!file||file.size>2097152||!['image/png','image/jpeg'].includes(file.type))throw Error('Choose a JPG or PNG up to 2 MB.');
     msg.textContent='Submitting…';
     const receipt=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.onerror=()=>reject(Error('Cannot read receipt'));r.readAsDataURL(file)});
     if(id!==serial)return;
     const saved=await call('nv_deposit_submit',{amount:Number(f.elements.amount.value),suffix:f.elements.suffix.value,receipt});
     if(id!==serial)return;
     f.reset();f.hidden=true;status.textContent=saved.id+' · '+saved.status;
    }catch(err){msg.textContent=err.message;if(err.uncertain){const check=document.createElement('button');check.type='button';check.textContent='Check deposit history';check.onclick=()=>go('Deposit');msg.after(check)}else btn.disabled=false}
   }
  }catch(err){
   if(id!==serial)return;
   if(/login expired|invalid login|unauthorized/i.test(err.message)){
    session='';login.hidden=false;logout.hidden=true;prepare('Session expired. Please sign in again.');googleLogin();
   }else{
    status.textContent=err.message;const retry=document.createElement('button');retry.textContent='Retry';retry.onclick=()=>go(support?'Chat':deposit?'Deposit':'Wallet');info.replaceChildren(retry);
   }
  }
 }
 login.after(status);
 const button=login.querySelector('button');
 let config,expires=0,attempt=0;
 async function prepare(note=''){
  config=null;button.disabled=true;button.textContent='Connecting…';
  login.dataset.state='busy';status.textContent=note||'Requesting a secure sign-in…';
  try{
   const [c]=await Promise.all([call('nv_tg_challenge'),telegramSDK()]);
   if(id!==serial||session)return;
   if(!/^\d+$/.test(c.client_id)||!c.nonce)throw Error();
   config=c;expires=Date.now()+240000;
   login.dataset.state='ready';button.textContent='Continue with Telegram';
   status.textContent=note||'Ready to sign in.';
  }catch(err){
   if(id!==serial||session)return;
   login.dataset.state='failed';
   config=null;button.textContent='Retry connection';
   status.textContent=!navigator.onLine?'You’re offline. Reconnect and try again.':/timeout|timed out/i.test(err.message)?'Connection timed out. Try again or open the bot.':'Sign-in unavailable. Try again or open the bot.';
  }finally{button.disabled=false}
 }
 button.onclick=()=>{
  if(!config||Date.now()>=expires){prepare();return}
  const c=config,n=++attempt;config=null;
  button.disabled=true;login.dataset.state='busy';button.textContent='Waiting for Telegram…';status.textContent='Confirm in Telegram. If no window opens, allow pop-ups.';
  const timeout=setTimeout(()=>{if(id===serial&&attempt===n){attempt++;prepare('Please try again. Allow pop-ups in your browser.')}},90000);
  const done=async data=>{
   if(id!==serial||n!==attempt)return;
   attempt++;clearTimeout(timeout);
   if(!data?.id_token){prepare('Sign-in cancelled or unavailable. Please try again.');return}
   button.textContent='Verifying…';status.textContent='Verifying Telegram account…';
   try{
    const answer=await call('nv_tg_login',{nonce:c.nonce,id_token:data.id_token});
    if(!/^[a-f0-9]{64}$/.test(answer.token))throw Error();
    if(id!==serial){call('final_logout',{session:answer.token}).catch(()=>{});return}
    session=answer.token;login.hidden=true;logout.hidden=false;load();
   }catch{if(id===serial)prepare('Could not verify your account. Please try again.')}
  };
  try{window.Telegram.Login.auth({client_id:Number(c.client_id),scope:['profile'],nonce:c.nonce},done)}catch{done(null)}
 };
 async function googleLogin(){
  const host=login.querySelector('#nv-google');if(!host)return;
  try{
   const cfg=await call('nv_google_challenge');
   if(id!==serial||session)return;
   if(!window.google?.accounts?.id)await new Promise((resolve,reject)=>{
    const s=document.createElement('script');s.src='https://accounts.google.com/gsi/client';s.async=true;s.onload=resolve;s.onerror=reject;document.head.append(s);
   });
   if(id!==serial||session)return;
   const gis=window.google.accounts.id;
   gis.initialize({client_id:cfg.client_id,nonce:cfg.nonce,auto_select:false,callback:async data=>{
    if(id!==serial||session)return;
    ++attempt;button.disabled=true;status.textContent='Verifying Google account…';
    try{
     const j=await call('nv_google_login',{id_token:data.credential,nonce:cfg.nonce});
     if(!/^[a-f0-9]{64}$/.test(j.token))throw Error();
     if(id!==serial||session){call('final_logout',{session:j.token}).catch(()=>{});return}
     session=j.token;login.hidden=true;load();
    }catch{if(id===serial){button.disabled=false;status.textContent='Google login expired. Try again.';googleLogin()}}
   }});
   host.replaceChildren();gis.renderButton(host,{type:'standard',text:'continue_with',size:'large',theme:'outline'});
  }catch{host.textContent='Google sign-in unavailable.'}
 }
 if(session){login.hidden=true;logout.hidden=false;load()}else{prepare();googleLogin()}
}
const syncDock=(()=>{
// ARC-inspired dock for the NUVORA prototype. The visible reference snippets
// supply the SVG path idea, core width, spring constants and tail stiffness rule.
const dock=root.querySelector('nav'), tabs=['Home','Search','Orders','Wallet','Support'], colors=['#6ee7ff','#a2baff','#ce9eff','#ff96ca','#ffda89']
dock.classList.add('arc-nav')
const $=id=>dock.querySelector('#'+id), svg=i=>icon(tabs[i]), show=i=>visit(tabs[i])
dock.innerHTML=`<svg class="light" aria-hidden="true">
<defs><linearGradient id="lit" gradientUnits="userSpaceOnUse">
<stop stop-color="var(--tone)" stop-opacity="0"/><stop offset=".5" stop-color="var(--tone)" stop-opacity=".72"/><stop offset="1" stop-color="var(--tone)" stop-opacity="0"/>
</linearGradient></defs>
<path class="rim__lit" id="rim"/>
<path class="aura" id="glow"/><path class="haze" id="soft"/>
<path class="light__core" id="lCore"/><path class="shine" id="edge"/>
<path class="echo" id="mirror"/></svg>
<div role="tablist" aria-label="NUVORA">`+tabs.map((x,i)=>`<button type="button" role="tab" id="tab${i}"  style="--acc:${colors[i]}">${svg(i)}${x}</button>`).join('')+'</div>'
const bar=dock.querySelector('[role=tablist]'), buttons=[...bar.children]
let ax=0,bx=0,av=0,bv=0,to=0,active=0,trip=1,raf=0,last=0,held=null
const reduced=matchMedia('(prefers-reduced-motion:reduce)')
const clamp=x=>Math.max(0,Math.min(4,x))
function accent(v){
 let n=Math.floor(v),j=Math.min(4,n+1)
 return 'rgb('+[1,3,5].map(k=>Math.round(parseInt(colors[n].slice(k,k+2),16)*(1-v+n)+parseInt(colors[j].slice(k,k+2),16)*(v-n))).join(',')+')'
}
let offset,unit,y,r,height
function measure(){
 unit=bar.getBoundingClientRect().width/5;offset=bar.getBoundingClientRect().left-dock.getBoundingClientRect().left+unit/2
 const icon=buttons[0].querySelector('svg').getBoundingClientRect()
 y=icon.top+icon.height/2-dock.getBoundingClientRect().top
 height=dock.offsetHeight;r=Math.min(unit*.296,height>80?24:20);draw()
}
function draw(){
 const l=offset+Math.min(ax,bx)*unit, u=offset+Math.max(ax,bx)*unit, mid=(l+u)/2
 const d=Math.abs(u-l)<.08?`M${mid-r} ${y}a${r} ${r} 0 1 0 ${2*r} 0a${r} ${r} 0 1 0 ${-2*r} 0Z`:
 `M${l} ${y-r} H${u} a${r} ${r} 0 0 1 0 ${2*r}H${l}a${r} ${r} 0 0 1 0 ${-2*r}Z`
 const tone=accent(clamp(ax))
 dock.style.setProperty('--tone',tone);dock.style.setProperty('--pos',mid+'px')
 dock.style.setProperty('--speed',Math.min(1,Math.abs(av)/14))
 for(const id of ['glow','soft','lCore','edge','mirror'])$(id).setAttribute('d',d)
 $('mirror').setAttribute('transform',`translate(0 ${height+13+(y+r)*.52}) scale(1 -.52)`)
 $('lit').setAttribute('x1',l-57);$('lit').setAttribute('x2',u+57)
 $('rim').setAttribute('d',`M0 0.8H${dock.clientWidth} M0 ${height-1}H${dock.clientWidth}`)
 buttons.forEach((b,i)=>{
  const weight=Math.max(0,1-Math.abs(ax-i))
  b.style.color='color-mix(in srgb,var(--acc) '+weight*100+'%,#aaa9ba)'
  b.firstElementChild.style.filter='drop-shadow(0 0 '+weight*6+'px '+(weight>.2?'var(--acc)':'transparent')+')'
 })
}
function advanceSpring(dt){
 const steps=Math.max(1,Math.ceil(dt*160)),h=dt/steps
 for(let i=0;i<steps;i++){
  const left=Math.min(1,Math.abs(ax-to)/trip)
  const home=1-left, KB=62+155*home, CB=2*Math.sqrt(KB)*.91
  av+=(-235*(ax-to)-22*av)*h
  bv+=(-KB*(bx-to)-CB*bv)*h
  ax+=av*h;bx+=bv*h
 }
 if(Math.max(Math.abs(ax-to),Math.abs(bx-to),Math.abs(av)*.05,Math.abs(bv)*.05)<.001){ax=bx=to;av=bv=0}
 draw()
}
function frame(t){
 advanceSpring(Math.min(.055,Math.max(0,(t-last)/1000)));last=t
 raf=(ax!==to||bx!==to)?requestAnimationFrame(frame):0
}
function aim(v){
 to=clamp(v);trip=Math.max(.1,Math.abs(ax-to),Math.abs(bx-to))
 if(reduced.matches){ax=bx=to;av=bv=0;draw();return}
 if(!raf){last=performance.now();raf=requestAnimationFrame(frame)}
}
function selectTab(i){
 active=i;aim(i);buttons.forEach((b,j)=>{b.setAttribute('aria-selected',i===j);b.tabIndex=i===j?0:-1})
}
const at=e=>clamp((e.clientX-bar.getBoundingClientRect().left)/unit-.5)
bar.onpointerdown=e=>{
 if(!e.isPrimary||e.button!==0)return
 held=e.pointerId;bar.setPointerCapture(held);aim(Math.round(at(e)))
}
bar.onpointermove=e=>{if(e.pointerId===held)aim(at(e))}
bar.onpointerup=e=>{
 if(e.pointerId!==held)return
 held=null;const k=Math.round(at(e));if(k===active)aim(k);else show(k)
}
bar.onpointercancel=bar.onlostpointercapture=e=>{if(held===e.pointerId){held=null;aim(active)}}
buttons.forEach((b,i)=>{
 b.onclick=e=>{if(e.detail===0)show(i)}
 b.onkeydown=e=>{
 const k={ArrowLeft:(i+4)%5,ArrowRight:(i+1)%5,Home:0,End:4}[e.key]
 if(k!==undefined){e.preventDefault();buttons[k].focus();show(k)}
 }
})
new ResizeObserver(measure).observe(bar)
measure()

 return key=>selectTab(Math.max(0,tabs.indexOf(key)))
})();
navigate();
async function refresh(){try{if(!api)return;const j=await (await fetch(api+'?action=nv_theme',{cache:'no-store'})).json();if(j.ok&&j.theme){theme=j.theme;render(root,theme)}}catch{}}
setInterval(()=>{if(!document.hidden)render(root,theme)},60000);
refresh();document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
})();
