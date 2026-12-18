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
 <header><button data-go="Home" class="word"><span>✦</span> NUVORA</button>
 <nav>${['Home','Orders','Wallet','Support'].map(k=>'<button data-go="'+k+'">'+icon(k)+k+'</button>').join('')}</nav>
 <button data-go="Shop" aria-label="Shop and account menu">${icon('Shop')}</button></header>
 <div class="nv-main"><div class="nv-welcome"><div class="nv-title"></div>
 <button data-go="Search">${icon('Search')}Search games, apps and more</button>
 <div class="nv-money"><button data-go="Wallet">${icon('Wallet')} My wallet ›</button><button data-go="Deposit">＋ Deposit</button></div></div>
 <div class="nv-list"><h2>Shop by category</h2>${groups.map(([k,name,desc],i)=>'<button class="nv-row" data-go="'+k+'"><i style="--pos:'+['42.1','55.8','69.6','83.2'][i]+'%"></i><b>'+name+'<small>'+desc+'</small></b><span>›</span></button>').join('')}</div></div>
 <div class="nv-inner" hidden><button data-go="Home" class="nv-back">‹ Back to home</button><div id="nv-account" hidden></div></div></div>`;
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
 const home=key==='Home',wallet=['Wallet','Deposit'].includes(key);
 serial++;
 window.dispatchEvent(new Event('nv-close'));
 root.dataset.route=key;
 $('.nv-main').hidden=!home;inner.hidden=home;acc.hidden=!wallet;old.hidden=wallet||home;
 acc.replaceChildren();
 const category=cats.find(x=>x.dataset.category===key.toLowerCase());
 if(category)category.click();
 if(key==='Orders')tools.children[1].click();
 if(wallet)account(key==='Deposit');
 root.querySelectorAll('nav button').forEach(b=>b.setAttribute('aria-current',b.dataset.go===(wallet?'Wallet':key)?'page':'false'));
 window.scrollTo({top:0,behavior:'instant'});
 if(key==='Search')$('#catalogueQuery').focus();
}
function visit(k){if(location.hash!=='#'+k)history.pushState(null,'','#'+k);go(k)}
function navigate(){
 const k=location.hash.slice(1);
 go(['Home','Orders','Wallet','Deposit','Support','Search','Shop',...groups.map(g=>g[0])].includes(k)?k:({menu:'Shop',orders:'Orders',footer:'Support'}[k]||'Home'));
}
root.addEventListener('click',e=>{
 const k=e.target.closest('[data-go]')?.dataset.go;
 if(k)visit(k);
 if(e.target.closest('#backToCategories'))visit('Home');

});
window.addEventListener('popstate',navigate);
window.addEventListener('nv-wallet',()=>visit('Wallet'));
window.addEventListener('nv-pay',()=>visit('Deposit'));
window.addEventListener('nv-help',()=>visit('Orders'));
async function call(action,extra={}){
 if(!api)throw Error('Store configuration unavailable.');
 const r=await fetch(api,{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify({action,session,...extra})});
 const j=await r.json();if(!j.ok)throw Error(j.error||'Unavailable. Please use Telegram.');return j
}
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
function account(deposit){
 const id=serial;
 acc.innerHTML=`<h2>${deposit?'Deposit':'My wallet'}</h2>
 <div id="nv-login"><p>Use your Telegram account to access your NUVORA wallet.</p><button type="button" disabled>Continue with Telegram</button></div>
 <div class="nv-switch"><button data-go="${deposit?'Wallet':'Deposit'}">${deposit?'Check balance':'＋ Deposit'}</button>
 <a href="https://t.me/Nuvoraa_bot" target="_blank" rel="noopener noreferrer">Open bot</a></div>
 <p role="status" id="nv-status"></p><div id="nv-info"></div><button id="nv-out" hidden>Log out</button>`;
 const status=$('#nv-status'),info=$('#nv-info'),login=$('#nv-login'),logout=$('#nv-out');
 logout.onclick=()=>{call('final_logout').catch(()=>{});session='';go('Wallet')};
 async function load(){
  login.querySelector('button').disabled=true;
  status.textContent='Checking account…';
  try{
   const j=await call(deposit?'nv_deposit_info':'final_balance');
   if(id!==serial)return;
   login.hidden=true;logout.hidden=false;
   if(!deposit){status.textContent=Number(j.balance).toLocaleString()+' Ks';return}
   if(!j.payment||!Array.isArray(j.history))throw Error('Deposit unavailable. Use Telegram → DEPOSIT.');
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
    }catch(err){msg.textContent=err.message+' Check status before retrying.';btn.disabled=false}
   }
  }catch(err){
   if(id!==serial)return;
   if(/login expired|invalid login|unauthorized/i.test(err.message)){
    session='';login.hidden=false;logout.hidden=true;prepare('Session expired. Please sign in again.');
   }else{
    status.textContent=err.message;const retry=document.createElement('button');retry.textContent='Retry';retry.onclick=()=>go(deposit?'Deposit':'Wallet');info.replaceChildren(retry);
   }
  }
 }
 const button=login.querySelector('button');
 let config,expires=0,attempt=0;
 async function prepare(note=''){
  button.disabled=true;button.textContent='Connecting…';status.textContent=note;
  try{
   const [c]=await Promise.all([call('nv_tg_challenge'),telegramSDK()]);
   if(id!==serial)return;
   if(!/^\d+$/.test(c.client_id)||!c.nonce)throw Error();
   config=c;expires=Date.now()+240000;
   button.textContent='Continue with Telegram';
  }catch{
   config=null;button.textContent='Retry connection';
   status.textContent='Telegram login unavailable. Try again or open the bot.';
  }finally{button.disabled=false}
 }
 button.onclick=()=>{
  if(!config||Date.now()>=expires){prepare('Tap Continue when ready.');return}
  const c=config,n=++attempt;config=null;
  button.disabled=true;status.textContent='Confirm in Telegram. If no window opens, allow pop-ups.';
  const timeout=setTimeout(()=>{if(id===serial&&attempt===n){attempt++;prepare('Please try again. Allow pop-ups in your browser.')}},90000);
  const done=async data=>{
   if(id!==serial||n!==attempt)return;
   attempt++;clearTimeout(timeout);
   if(!data?.id_token){prepare('Sign-in cancelled or unavailable. Please try again.');return}
   status.textContent='Verifying Telegram account…';
   try{
    const answer=await call('nv_tg_login',{nonce:c.nonce,id_token:data.id_token});
    if(!/^[a-f0-9]{64}$/.test(answer.token))throw Error();
    if(id!==serial){call('final_logout',{session:answer.token}).catch(()=>{});return}
    session=answer.token;login.hidden=true;logout.hidden=false;load();
   }catch{if(id===serial)prepare('Could not verify your account. Please try again.')}
  };
  try{window.Telegram.Login.auth({client_id:Number(c.client_id),scope:['profile'],nonce:c.nonce},done)}catch{done(null)}
 };
 if(session){login.hidden=true;logout.hidden=false;load()}else prepare();
}
navigate();
async function refresh(){try{if(!api)return;const j=await (await fetch(api+'?action=nv_theme',{cache:'no-store'})).json();if(j.ok&&j.theme){theme=j.theme;render(root,theme)}}catch{}}
setInterval(()=>{if(!document.hidden)render(root,theme)},60000);
refresh();document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
})();
