// Reserve artwork slots before remote images arrive. Keep the existing image retry handler.
(()=>{
 let seq=0;
 const selector='input,select,textarea,img';
 function enhance(el){
  if(el.tagName==='IMG'){
   if(el.loading!=='lazy'||el.hasAttribute('width')||el.hasAttribute('height'))return;
   el.width=el.closest('.catalogue-result')?56:el.classList.contains('mlbb-menu-cover')?100:el.closest('.product-grid')?96:220;el.height=el.width;el.classList.add('nv-art-slot');
   const ready=()=>{el.classList.remove('nv-pending','nv-missing')};
   const missing=()=>{el.classList.remove('nv-pending');el.classList.add('nv-missing');if(!el.alt)el.alt='Image unavailable'};
   el.addEventListener('load',ready);el.addEventListener('error',missing);
   if(el.complete){if(!el.naturalWidth)missing()}else el.classList.add('nv-pending');
   return;
  }
  const hint=el.name||el.id||el.getAttribute('aria-label')||el.placeholder||el.closest('label')?.firstChild?.textContent||el.type||'field';
  const key=hint.toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,45);
  if(!el.id){let id;do{id='nv-'+key+'-'+(++seq)}while(document.getElementById(id));el.id=id}
  if(!el.name && !['radio','checkbox'].includes(el.type))el.name=el.id;
  if(!el.labels?.length&&!el.hasAttribute('aria-label')&&!el.hasAttribute('aria-labelledby'))el.setAttribute('aria-label',hint);
 }
 const seen=new WeakSet();
 function apply(el){if(!seen.has(el)){seen.add(el);enhance(el)}}
 function scan(el){if(el.nodeType!==1)return;if(el.matches(selector))apply(el);el.querySelectorAll(selector).forEach(apply)}
 scan(document.body);
 new MutationObserver(list=>list.forEach(m=>m.addedNodes.forEach(scan))).observe(document.body,{childList:true,subtree:true});
})();
(() => {
  const intro = document.getElementById('intro');
  const home = document.getElementById('home');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Stage 1 intro is intentionally preserved: only the vortex rings rotate.
  const revealHome = () => {
    window.setTimeout(() => {
      home.classList.add('ready');
      home.setAttribute('aria-hidden', 'false');
      if (reducedMotion) { intro.classList.add('hide'); return; }
      intro.classList.add('exit-shrink');
      window.setTimeout(() => intro.classList.add('hide'), 650);
    }, reducedMotion ? 0 : 1600);
  };
  revealHome();

  const thread = document.getElementById('chatThread');
  const menuOptions = document.getElementById('menuOptions');
  const menuHint = document.getElementById('menuHint');
  const quickMenuTitle = document.getElementById('quickMenuTitle');
  const backButton = document.getElementById('backToCategories');
  const categoryButtons = [...menuOptions.querySelectorAll('[data-category]')];

  // Stage 2 navigation labels only. Product cards, prices and checkout are reserved for later stages.
  const sections = {
    games: {
      title: 'Top-up Games',
      prompt: 'Choose a game to explore.',
      items: ['Mobile Legends', 'PUBG Mobile', 'Magic Chess: Go Go', 'Valorant', 'Roblox']
    },
    bundle: {
      title: 'Special Bundle',
      prompt: 'Choose a bundle category.',
      items: ['Special Offers']
    },
    premium: {title: 'Premium Item', prompt: 'Choose a premium product.', items: ['Discord','Spotify Premium','YouTube Premium','ChatGPT','Gemini','Cursor','Claude']},
    fashion: {
      title: 'Fashion Store',
      prompt: 'Choose a fashion category.',
      items: ["Men’s Accessories", "Women’s Accessories", 'Featured Collections', 'Long Sleeve', 'Wide Pants', 'T-Shirt']
    },
    support: {
      title: 'Support',
      prompt: 'What do you need help with?',
      items: ['Order Help', 'Payment Help', 'Contact Support']
    }
  };

  const api = window.NUVORA_API ? window.NUVORA_API+'?action=products' : 'https://script.google.com/macros/s/AKfycbyENgrjMuV1tMIsVpLCgcvxqdzjUlYQJb4l80cK1t7kNtINpJ-Th4F_tinh1RX182Qfxg/exec?action=products';
  const panel = document.createElement('section'); panel.className='stage3-products'; panel.hidden=true;
  document.body.append(panel); panel.setAttribute('aria-label','Shopping space');
  let generation=0; const cart=[];
  let currentCategory = null;
  let currentItems = [];

  function addMessage(kind, title, body) {
    const message = document.createElement('div');
    message.className = `chat-message ${kind}-message`;

    if (kind === 'bot') {
      const avatar = document.createElement('div');
      avatar.className = 'avatar';
      const image = document.createElement('img');
      image.src = 'assets/nuvora-logo.png';
      image.alt = 'NUVORA';
      avatar.appendChild(image);
      message.appendChild(avatar);
    }

    const bubble = document.createElement('div');
    bubble.className = `bubble ${kind === 'bot' ? 'bot-bubble' : 'user-bubble'}`;
    if (title) {
      const heading = document.createElement('strong');
      heading.textContent = title;
      bubble.appendChild(heading);
    }
    if (body) {
      const paragraph = document.createElement('p');
      paragraph.textContent = body;
      bubble.appendChild(paragraph);
    }
    const time = document.createElement('time');
    time.textContent = kind === 'user' ? 'NOW ✓✓' : 'NOW';
    bubble.appendChild(time);
    message.appendChild(bubble);
    thread.appendChild(message);
    // Scroll only the chat history area; never move the whole webpage.
    thread.scrollTo({ top: thread.scrollHeight, behavior: reducedMotion ? 'auto' : 'smooth' });
    return message;
  }

  function showOptions(items, category) {
    currentItems = items;
    currentCategory = category;
    menuOptions.replaceChildren();
    items.forEach((item, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `menu-option ${index % 2 === 0 ? 'option-left' : 'option-right'} subcategory-option`;
      button.textContent = item;
      const covers={'Mobile Legends':'mlbb-cover.gif','PUBG Mobile':'pubg-cover.gif','Magic Chess: Go Go':'mcgg-cover.gif','Valorant':'valorant-cover.gif','Roblox':'roblox-cover.gif','Special Bundle':'gaming-bundles.jpg'};
      const premiumCover=({"Discord": "discord", "Spotify Premium": "spotify", "YouTube Premium": "youtube", "ChatGPT": "chatgpt", "Gemini": "gemini", "Cursor": "cursor", "Claude": "claude"})[item];
      if(premiumCover){const cover=document.createElement('img');cover.className='mlbb-menu-cover';cover.src = item === 'Discord'
          ? 'assets/products/discord/Discord_Spin.gif'
          : 'assets/products/animated/premium/' + premiumCover + '-cover.gif';cover.alt=item;cover.loading='lazy';cover.onerror=()=>cover.remove();button.prepend(cover);}
      if(covers[item]){const cover=document.createElement('img');cover.className='mlbb-menu-cover';cover.src='assets/products/animated/gaming/'+covers[item];cover.alt='';cover.onerror=()=>cover.remove();button.prepend(cover);}
      button.addEventListener('click', () => selectSubcategory(item));
      menuOptions.appendChild(button);
    });
    quickMenuTitle.textContent = category;
    menuHint.textContent = 'Select an option to continue.';
    backButton.hidden = false;
  }

  function showCategories() {
    generation++; panel.hidden=true; document.body.classList.remove('shopping-open');
    currentCategory = null;
    currentItems = [];
    quickMenuTitle.textContent = 'Quick Menu';
    menuHint.textContent = 'Choose a category to get started.';
    menuOptions.replaceChildren(...categoryButtons);
    categoryButtons.forEach((button) => button.setAttribute('aria-pressed', 'false'));
    backButton.hidden = true;
  }

  async function selectCategory(button) {
    generation++; panel.hidden=true; document.body.classList.remove('shopping-open');
    const key = button.dataset.category; if(key==='support'){window.dispatchEvent(new Event('nv-help'));return;}
    const section = sections[key];
    if (!section) return;
    categoryButtons.forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
    addMessage('user', button.dataset.choice, '');
    addMessage('bot', section.title, section.prompt);
    showOptions(section.items, section.title);
    const nav=generation;
    try {const {rows}=await browseCatalogue(); if(nav!==generation || currentCategory!==section.title)return; const extra=rows.filter(p=>!/(normal diamond|double diamond|myanmar server|philippines diamond|special bundle|gaming bundles)/i.test(p.category)&&(p.menu_group===section.title || (key==='premium' && isPremium(p)) || (key==='games' && !p.menu_group && !isPremium(p) && !p.product_id.startsWith('fashion-')))).map(productSection).filter(Boolean); showOptions([...new Set([...section.items,...extra])],section.title);}catch{}
  }

  function selectSubcategory(item) {
    generation++;
    addMessage('user', item, '');
    if(item==='Mobile Legends') {
      const nav=generation, items=['Normal Diamond','Double Diamond','Myanmar Server','Special Bundle'];
      showOptions(items,'Mobile Legends');
      browseCatalogue().then(({rows})=>{if(nav===generation&&rows.some(p=>p.category.includes('Philippines Diamond')))showOptions([...items,'Philippines Diamond'],'Mobile Legends')}).catch(()=>{});
      return;
    }
    if(item==='Payment Help'){window.dispatchEvent(new Event('nv-help'));return;}
    if(item==='Contact Support'){window.dispatchEvent(new Event('nv-help'));return;}
    if(item==='Order Help'){generation++;panel.hidden=false;document.body.classList.add('shopping-open');panel.replaceChildren();const back=node('button','← Main Space');back.className='space-back';back.onclick=showCategories;panel.append(back);tracking(panel);return;}
    renderProducts(item);
  }
  let localPromise, catalogueCache=null, cataloguePending=null, catalogueAt=0;
  function localCatalogue(){if(!localPromise)localPromise=fetch('products.json?v=image-upload2',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error('Local catalogue unavailable');return r.json()}).catch(e=>{localPromise=null;throw e;});return localPromise;}
  let fashionPromise;
  function loadFashionViews(){if(!fashionPromise)fashionPromise=fetch('fashion-views.json?v=image-upload2',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json()}).catch(()=>{fashionPromise=null;return {};});return fashionPromise;}
  async function requestCatalogue(){
    const local=await localCatalogue().catch(()=>[]);
    try {
      const response=await fetch(api+'&_='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(20000)}).then(r=>r.json());
      if(!response.ok||!Array.isArray(response.products)||!response.products.length)throw Error();
      const byId=new Map(local.map(p=>[p.product_id,p]));
      const byName=new Map(local.map(p=>[p.category+'|'+p.product_name,p]));
      const rows=response.products.map(p=>{const old=byId.get(p.product_id)||byName.get(p.category+'|'+p.product_name);return {...old,...p,remote_id:p.product_id,product_id:old?.product_id||(searchText(p.category).includes('fashion')?'fashion-'+p.product_id:p.product_id),image:p.image_path||old?.image||null};});
      return {rows:rows.map(labelAI).map(premiumArtwork),live:true};
    } catch {return {rows:local.map(labelAI).map(premiumArtwork),live:false};}
  }
  function loadCatalogue(fresh=false){
    if(cataloguePending)return cataloguePending;
    if(!fresh&&catalogueCache&&Date.now()-catalogueAt<60000)return Promise.resolve(catalogueCache);
    cataloguePending=requestCatalogue().then(data=>{catalogueCache=data;catalogueAt=Date.now();return data;}).finally(()=>{cataloguePending=null;});
    return cataloguePending;
  }
  async function invalidateCatalogue(){
    if(cataloguePending)await cataloguePending.catch(()=>{});
    catalogueCache=null;catalogueAt=0;
    await loadCatalogue(true);
  }
  async function browseCatalogue(){
    if(!catalogueCache || !catalogueCache.live || Date.now()-catalogueAt>=60000)return loadCatalogue(true);
    if(catalogueCache){if(Date.now()-catalogueAt>=60000||!catalogueCache.live)loadCatalogue(true).catch(()=>{});return catalogueCache;}
    loadCatalogue().catch(()=>{});return {rows:(await localCatalogue()).map(labelAI).map(premiumArtwork),live:false};
  }
  loadCatalogue().catch(()=>{});loadFashionViews();
  const webApi=api.split('?')[0];
  async function webRequest(body){const r=await fetch(webApi,{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify(body),redirect:'follow',...(typeof AbortSignal!=='undefined'&&typeof AbortSignal.timeout==='function'?{signal:AbortSignal.timeout(90000)}:{})});const j=await r.json();if(!j.ok)throw Error(j.error||'Request failed');return j;}
  const node=(tag,txt)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;return n;};
  function recentWebOrders(){
    const primary=localStorage.getItem('nuvora-last-order-key');
    let rows=[];
    try{rows=JSON.parse(localStorage.getItem('nv-web-keys')||'[]')}catch{}
    if(!Array.isArray(rows))rows=[];
    rows=rows.filter(r=>r&&/^[a-f0-9]{64}$/.test(r.key));
    if(primary&&!rows.some(r=>r.key===primary))rows.unshift({key:primary,id:'Previous order'});
    return rows;
  }
  function rememberWebOrder(key,id){
    const rows=recentWebOrders().filter(r=>r.key!==key);
    localStorage.setItem('nv-web-keys',JSON.stringify([{key,id},...rows].slice(0,25)));
    localStorage.setItem('nuvora-last-order-key',key);
  }
  async function checkout(entries,review,onSuccess){review.replaceChildren(node('h3','NUVORA Checkout'));review.hidden=false;const latestPromise=loadCatalogue(true).catch(()=>({live:false,rows:[]}));const config=await fetch(webApi+'?action=web_config',{cache:'no-store',signal:AbortSignal.timeout(10000)}).then(r=>r.json()).catch(()=>null);if(!config?.enabled){review.append(node('p','Web checkout is not open. Do not transfer money.'));return;}const latest=await latestPromise;if(!latest.live||!entries.length){review.append(node('p','Live catalogue unavailable. Do not transfer money.'));return;}const selected=entries.map(e=>({p:latest.rows.find(p=>p.product_id===e.p.product_id),ids:e.ids,old:e.p}));if(selected.some(e=>!e.p||e.p.price!==e.old.price||!Number.isSafeInteger(e.p.price)||e.p.price<=0)){review.append(node('p','Price or availability changed. Reopen catalogue and select again.'));return;}if(selected.length>10){review.append(node('p','Maximum 10 line items per order.'));return;}
  const form=node('form');form.className='web-checkout';review.append(form);const fields=[];let total=0;const totalLine=node('h3');function refresh(){total=fields.reduce((a,f)=>a+f.p.price*Number(f.qty.value),0);totalLine.textContent='Total: '+total.toLocaleString()+' Ks';}function field(label,attrs={},parent=form){const l=node('label',label),n=node('input');Object.assign(n,attrs);l.append(n);parent.append(l);return n;}for(const e of selected){const box=node('fieldset');box.append(node('legend',e.p.product_name+' · '+e.p.price.toLocaleString()+' Ks'));const qty=field('Quantity',{type:'number',min:'1',max:'10',value:'1',required:true},box);qty.oninput=refresh;
 // NV_UNITS_38
 const group=node('div'),minus=node('button','−'),plus=node('button','+');
 group.style.cssText='display:grid;grid-template-columns:48px minmax(54px,1fr) 48px;gap:8px;align-items:center;margin:8px 0';
 qty.parentNode.after(group);group.append(minus,qty,plus);
 qty.setAttribute('aria-label','Quantity');qty.style.cssText='text-align:center;width:100%;box-sizing:border-box;min-width:0';
 const note=node('small');group.after(note);
 function syncQty(){
  const n=Number(qty.value);
  minus.disabled=n<=1;plus.disabled=n>=10;
  note.textContent=n>1?'× '+n+' · '+(n*e.p.price).toLocaleString()+' Ks · Receipt payment only':'';
 }
 for(const [button,delta] of [[minus,-1],[plus,1]]){
   button.type='button';button.setAttribute('aria-label',delta<0?'Decrease quantity':'Increase quantity');
   button.style.cssText='min-height:46px;width:48px;padding:0;border-radius:12px;background:#48388f;color:white;font-size:23px';
   button.onclick=()=>{
    if(qty.disabled||walletBusy||sent||submit.disabled)return;
    qty.value=String(Math.max(1,Math.min(10,(parseInt(qty.value,10)||1)+delta)));
    qty.dispatchEvent(new Event('input',{bubbles:true}));
   };
 }
 qty.addEventListener('input',syncQty);syncQty();
 const fashion=e.p.product_id.startsWith('fashion-');if(fashion)box.append(node('p','Fixed size — confirm fit with admin'));const game=e.ids[0]?.split(': ').slice(1).join(': ')||'',server=e.ids[1]?.split(': ').slice(1).join(': ')||'';const section=productSection(e.p);const needsGame=!fashion&&!isPremium(e.p);const gameField=needsGame?field(section==='PUBG Mobile'?'Player ID':'Game ID',{value:game,required:true,inputMode:'numeric',pattern:'[0-9]+',maxLength:32},box):null;const serverField=needsGame&&section!=='PUBG Mobile'?field('Server / Zone ID',{value:server,required:true,inputMode:'numeric',pattern:'[0-9]+',maxLength:32},box):null;fields.push({p:e.p,qty,gameField,serverField,fashion});form.append(box);}form.append(totalLine);refresh();let contact,name,address;if(fields.some(f=>f.fashion)){contact=field('Telegram username or phone',{required:true,maxLength:100});name=field('Fashion recipient name',{required:true,maxLength:100});address=field('Fashion delivery address',{required:true,maxLength:500});form.append(node('p','Delivery fee and stock must be confirmed with admin; listed total excludes delivery.'));}
  if(fields.some(f=>isPremium(f.p))){
    form.append(node('p','Your link or redeem code will appear in Orders → Ready on this browser. Keep this browser’s site data until delivery.'));
  }
  // Single-item MLBB checkout. The wallet session stays in the Wallet closure.
  const f0=fields[0],cat=f0.p.category,sku=f0.p.product_name;
  const isMagic=/^(?:♟️?|🎮|💎)?[ ]*(?:MCGG|Magic Chess:?[ ]*Go[ ]*Go)(?:[ ]+Diamonds?)?$/i.test(cat.trim());
  const rkSupported=fields.length===1&&!f0.p.manual_wallet&&f0.gameField&&f0.serverField&&(
    (isMagic&&/^(?:MCGG +)?([1-9][0-9]*|[1-9][0-9]{0,2}(,[0-9]{3})+)( *Diamonds?)?$/i.test(sku.trim()))||
    (cat==='🌟 Special Bundle'&&sku==='Weekly Pass')||
    (cat==='💎 Double Diamond'&&['50+50','150+150','250+250','500+500'].includes(sku))||
    (['💎 Normal Diamond','💎 Philippines Diamond','🇵🇭 Philippines Diamond'].includes(cat)&&/^([1-9][0-9]*|[1-9][0-9]{0,2}(,[0-9]{3})+)( *Diamonds?)?$/i.test(sku.trim())));
  if(fields.length===1){
    const strip=node('div'),balance=node('button','Check wallet balance'),out=node('p');
    balance.type='button';out.setAttribute('role','status');
    strip.append(balance,out);form.append(strip);
    balance.onclick=async()=>{
      balance.disabled=true;out.textContent='Checking…';
      try{
        const r=await window.nvRkRequest('final_balance',{});
        if(!Number.isFinite(Number(r.balance)))throw Error('Balance unavailable');
        out.textContent='Balance · '+Number(r.balance).toLocaleString()+' Ks'+(r.linked?' · Shared wallet':'');
      }catch(err){out.textContent=err.message}
      finally{if(!sent&&!walletBusy)balance.disabled=false}
    };
  }
  let walletBusy=false;
  if(!rkSupported && fields.length===1){
   const buy=node('button','Pay with Wallet'),note=node('p','One item per wallet order · Admin delivery via Wallet and Support.');
   buy.type='button';form.append(buy,note);
   buy.onclick=async()=>{
    if(sent||walletBusy||submit.disabled)return;
    if(Number(f0.qty.value)!==1){note.textContent='Select quantity 1 or use receipt checkout.';return}
    for(const el of [f0.gameField,f0.serverField,contact,name,address])if(el&&!el.reportValidity())return;
    const data={id:f0.p.remote_id||f0.p.product_id,price:f0.p.price,game:f0.gameField?.value,server:f0.serverField?.value,recipient:name?.value,contact:contact?.value,address:address?.value,confirm:true,token};
    if(!window.confirm([f0.p.product_name,data.game,data.server,data.address,'Pay '+total.toLocaleString()+' Ks from wallet?'].filter(Boolean).join('\n')))return;
    walletBusy=buy.disabled=submit.disabled=true;note.textContent='Processing…';
    try{
     const j=await window.nvRkRequest('nv_wallet_buy',data);
     if(j.insufficient){note.textContent='Insufficient balance. Deposit '+Number(j.shortage).toLocaleString()+' Ks more.';return}
     sent=true;review.replaceChildren(node('h3','Wallet payment received'),node('p',j.order_id+' · See Wallet for status and Support for delivery.'));
    }catch(err){
     note.textContent=err.message;
     if(err.uncertain){sent=true;review.replaceChildren(node('p','Payment not confirmed. Check Wallet and contact Support before retrying.'))}
    }finally{if(!sent)walletBusy=buy.disabled=submit.disabled=false}
   };
  }
  if(rkSupported){
   const panel=node('section'),check=node('button',isMagic?'Review MCGG · Pay with Wallet':'Check player · Pay with Wallet'),info=node('p'),pay=node('button','Confirm Wallet'),cancel=node('button','Use receipt instead');
   [check,pay,cancel].forEach(b=>b.type='button');
   panel.style.cssText='border:1px solid #ab89ff75;border-radius:18px;padding:16px;margin:18px 0;background:#25174a;color:white';
   info.setAttribute('role','status');
   panel.append(node('h3','✦ NUVORA Wallet'),info,check,pay,cancel);form.append(panel);
   let quoted='',signature='',started=false;
   const snap=()=>JSON.stringify([f0.gameField.value.trim(),f0.serverField.value.trim(),f0.qty.value]);
   function reset(){
    if(started)return;
    quoted='';pay.hidden=cancel.hidden=true;check.hidden=false;check.disabled=false;
    info.textContent='Sign in through My wallet first. One package per wallet order.';
   }
   reset();
   [f0.gameField,f0.serverField,f0.qty].forEach(n=>n.addEventListener('input',reset));
   cancel.onclick=reset;
   check.onclick=async()=>{
    if(walletBusy||sent||submit.disabled||started)return;
    if(f0.qty.value!=='1'||!f0.gameField.reportValidity()||!f0.serverField.reportValidity()){info.textContent='Use quantity 1 and valid game and server IDs.';return}
    const item={id:f0.p.remote_id||f0.p.product_id,price:Number(f0.p.price),qty:1,game_id:f0.gameField.value.trim(),server_id:f0.serverField.value.trim()};
    walletBusy=true;check.disabled=submit.disabled=true;signature=snap();info.textContent=isMagic?'Checking MCGG package… No charge yet.':'Checking player with NUVORA… No charge yet.';
    try{
     await window.nvRkRequest('rk_quote',{token,item});
     for(let k=0;k<18;k++){
      await new Promise(resolve=>setTimeout(resolve,3500));
      if(!panel.isConnected||signature!==snap())return;
      const answer=await window.nvRkRequest('rk_result',{token});
      if(answer.failed)throw Error('Unable to verify player. No charge.');
      if(!answer.nick&&!(answer.manualID&&isMagic))continue;
      if(signature!==snap())return;
      quoted=signature;
      info.textContent=(answer.manualID?'MCGG • Check IDs carefully. Player name not verified':answer.nick)+' · '+item.game_id+' ('+item.server_id+') · '+sku+' · '+item.price.toLocaleString()+' Ks';
      if(answer.mode==='live'){
       pay.textContent='Confirm Wallet · '+item.price.toLocaleString()+' Ks';check.hidden=true;pay.hidden=cancel.hidden=false;
      }else info.textContent+=' · Preview only. No charge.';
      return;
     }
     throw Error('Check timed out. No charge.');
    }catch(e){info.textContent=e.message||'Open My wallet and sign in.'}
    finally{walletBusy=false;check.disabled=submit.disabled=false}
   };
   pay.onclick=async()=>{
    if(!quoted||quoted!==snap()||walletBusy||started||sent||submit.disabled)return;
    try{rememberWebOrder(token,'Checking wallet')}catch{info.textContent='Enable browser storage first.';return}
    walletBusy=started=true;
    form.querySelectorAll('button,input').forEach(el=>el.disabled=true);
    info.textContent='Checking payment. Please wait…';
    try{
     const j=await window.nvRkRequest('rk_pay',{token,confirm:true});
     rememberWebOrder(token,j.order_id);sent=true;
     if(j.status==='rk_declined'){info.textContent='Insufficient balance. No charge. Reopen checkout after deposit.';return}
     info.textContent=j.order_id+' · Check Orders for delivery.';onSuccess?.();window.dispatchEvent(new Event('nv-orders'));
    }catch{info.textContent='Payment not confirmed. Check Orders and balance before retrying. Contact support.'}
   };
  }
  form.append(node('h3','Receipt payment'),node('p','KBZPay · WavePay · UAB Pay · AYA Pay · CB Pay'),node('p','Payment number: 09799588922'));const copy=node('button','Copy payment number');copy.type='button';copy.onclick=()=>navigator.clipboard.writeText('09799588922').then(()=>copy.textContent='Copied').catch(()=>copy.textContent='09799588922');form.append(copy,node('p','Verify recipient in wallet before transfer. Admin manually verifies the receipt.'));const receipt=field('Payment screenshot (JPG / PNG, max 2 MB)',{type:'file',accept:'image/jpeg,image/png',required:true});const suffix=field('Transaction ID last 4 or 5 digits',{required:true,inputMode:'numeric',pattern:'[0-9]{4,5}',minLength:4,maxLength:5});const amount=field('Transferred amount (Ks)',{type:'number',min:'1',step:'1',required:true});const submit=node('button','Submit order'),message=node('p');submit.type='submit';form.append(submit,message);let token=Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');let sent=false;form.onsubmit=async ev=>{ev.preventDefault();if(sent)return;
    if(walletBusy||submit.disabled||sent)return;if(Number(amount.value)!==total){message.textContent='Amount must match total.';return;}const f=receipt.files[0];if(!f||f.size>2097152||!['image/jpeg','image/png'].includes(f.type)){message.textContent='Choose JPG or PNG under 2 MB.';return;}submit.disabled=true;const controls=[...form.querySelectorAll('input')];controls.forEach(x=>x.disabled=true);try{try{rememberWebOrder(token,'Check submission')}catch{throw Error('Allow browser storage to receive this order.')}message.textContent='Submitting your order securely…';const encoded=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=reject;r.readAsDataURL(f);});const j=await window.nvRkRequest('web_submit',{token,items:fields.map(f=>({id:f.p.remote_id||f.p.product_id,price:f.p.price,qty:Number(f.qty.value),game_id:f.gameField?.value||'',server_id:f.serverField?.value||''})),contact:contact?.value||'',name:name?.value,address:address?.value,suffix:suffix.value,amount:Number(amount.value),mime:f.type,receipt:encoded});sent=true;rememberWebOrder(token,j.order_id);message.textContent='Order '+j.order_id+' · '+j.status+' · Awaiting verification.';onSuccess?.();if(document.querySelector('#nv-store'))window.dispatchEvent(new Event('nv-orders'));else tracking(review);}catch(err){message.textContent='Submission not confirmed: '+err.message+'. Check active order before trying again.';submit.disabled=false;controls.forEach(x=>x.disabled=false);}};review.scrollIntoView({block:'nearest'});
  }

  // Stage 4C search: catalogue-only, no changes to payment or order API.
  function searchText(value){return String(value??'').normalize('NFKC').toLowerCase().replace(/,/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();}
  function isDiscord(p){return /discord/i.test([p.category,p.product_name,p.menu_section].join(' '));}
  function premiumArtwork(p){const slug=({"Spotify Premium": "spotify", "YouTube Premium": "youtube", "ChatGPT": "chatgpt", "Gemini": "gemini", "Cursor": "cursor", "Claude": "claude"})[productSection(p)];return slug?{...p,image:'assets/products/animated/premium/'+slug+'-item.gif'}:p;}
  function labelAI(p){return /^(ChatGPT|Gemini|Cursor|Claude)\b/i.test(p.product_name)&&!/ready.made account/i.test(p.product_name)?{...p,product_name:p.product_name+' — Ready-made Account'}:p;}
  function isPremium(p){return isDiscord(p)|| /discord|premium item|digital subscriptions|spotify|youtube|chatgpt|gemini|cursor|claude/i.test(p.category)||p.menu_group==='Premium Item';}
  function productSection(p){if(isDiscord(p))return 'Discord';const c=searchText(p.category);if(p.product_id.startsWith('fashion-')||c.includes('fashion'))return 'Featured Collections';if(/^(?:♟️?|🎮|💎)?[ ]*(?:MCGG|Magic Chess:?[ ]*Go[ ]*Go)(?:[ ]+Diamonds?)?$/i.test(String(p.category).trim())||c.includes('mcgg'))return 'Magic Chess: Go Go';if(c.includes('pubg'))return 'PUBG Mobile';if(isPremium(p))return p.menu_section||p.category.replace(/^Premium Item\s*[:/| -]+/i,'');if(p.menu_section)return p.menu_section;if(c.includes('myanmar server'))return 'Myanmar Server';if(c.includes('normal diamond'))return 'Normal Diamond';if(c.includes('double diamond'))return 'Double Diamond';if(c.includes('special bundle')||c.includes('gaming bundles'))return 'Special Bundle';return p.category;}
  function matchesProduct(p,q){const section=productSection(p);const aliases={'Normal Diamond':'mlbb mobile legends global diamonds','Double Diamond':'mlbb mobile legends global diamonds','Myanmar Server':'mlbb mobile legends myanmar diamonds','Special Bundle':'mlbb mobile legends special bundle','Magic Chess: Go Go':'mcgg magic chess go go','PUBG Mobile':'pubg uc','Featured Collections':'fashion shirt clothing'};const hay=searchText([p.product_name,p.category,aliases[section]||''].join(' '));return searchText(q).split(' ').filter(Boolean).every(word=>hay.includes(word));}
  const mainSearch=document.getElementById('catalogueSearch');
  const mainQuery=document.getElementById('catalogueQuery');
  const searchStatus=document.getElementById('catalogueStatus');
  const searchResults=document.getElementById('catalogueResults');
  let searchData=null,searchPending=null,searchLoadedAt=0;
  async function updateSearch(force=false){
    if(!mainQuery.value.trim()){searchStatus.textContent='';searchResults.replaceChildren();return;}
    if(force||!searchData||Date.now()-searchLoadedAt>60000){
      searchStatus.textContent='Loading catalogue…';
      try{if(!searchPending)searchPending=(force?loadCatalogue(true):browseCatalogue()).finally(()=>{searchPending=null;});searchData=await searchPending;searchLoadedAt=Date.now();}catch{searchStatus.textContent='Catalogue unavailable. Try again.';return;}
    }
    const q=mainQuery.value.trim();searchResults.replaceChildren();if(!q){searchStatus.textContent='';return;}
    const found=searchData.rows.filter(p=>matchesProduct(p,q));searchStatus.textContent=found.length+' items · '+(searchData.live?'Live catalogue':'Saved preview — prices not verified');
    if(!found.length)searchResults.append(node('p','No matching items. Try another name or amount.'));
    for(const p of found){const b=node('button');b.type='button';b.className='catalogue-result';if(p.image){const img=node('img');setProductImage(img,p.image);img.alt='';img.loading='lazy';img.onerror=()=>img.remove();b.append(img);}const text=node('span');text.append(node('strong',p.product_name),node('small',p.category),node('small',p.price==null?'Ask for price':Number(p.price).toLocaleString('en-US')+' Ks'));b.append(text);b.disabled=!productSection(p)||!Number.isSafeInteger(p.price)||p.price<=0;b.onclick=()=>quickPurchase(p);searchResults.append(b);}
  }
  mainQuery.addEventListener('input',()=>updateSearch());
  mainSearch.addEventListener('submit',e=>{e.preventDefault();updateSearch(true);});
  async function quickPurchase(p){
    ++generation;panel.hidden=false;panel.classList.remove('fashion-space');document.body.classList.add('shopping-open');panel.replaceChildren();
    const back=node('button','← Back to search');back.className='space-back';back.onclick=()=>{showCategories();mainQuery.focus();updateSearch();};panel.append(back,node('h3',p.product_name));
    if(p.image){const img=node('img');setProductImage(img,p.image);img.alt=p.product_name;img.className='quick-purchase-art';panel.append(img);}
    panel.append(node('p',p.category+' · '+Number(p.price).toLocaleString()+' Ks'));
    const review=node('section');review.className='order-review';panel.append(review);checkout([{p,ids:[]}],review);
  }

  async function renderDiscordCatalog(){
    const token=++generation; panel.hidden=false; panel.classList.remove('fashion-space'); document.body.classList.add('shopping-open'); panel.replaceChildren();
    const back=node('button','← Main Space'); back.className='space-back'; back.onclick=()=>{generation++;panel.hidden=true;document.body.classList.remove('shopping-open');};
    const nitro=node('button','Discord Nitro'); nitro.className='space-back'; nitro.onclick=()=>renderProducts('Discord',null,true);
    const status=node('p','Loading Discord Shop…'); panel.append(back,nitro,node('h3','Discord Shop'),status);
    const requestId=()=>{const c=globalThis.crypto;if(!c||!c.getRandomValues)throw Error('Open the shop in a secure HTTPS browser.');return 'DR-'+Array.from(c.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');};
    const tiers={'4.99':'13,500','5.99':'16,000','6.99':'19,500','7.99':'22,000','8.99':'25,500','9.99':'30,000','11.99':'34,000',quote:'Request Price'};
    const details=node('details');details.append(node('summary','Price Guide'));for(const [k,v] of Object.entries(tiers))if(k!=='quote')details.append(node('p','$'+k+' — '+v+' MMK'));panel.append(details);
    try{
      const r=await fetch(api.replace('action=products','action=discord_catalog'),{cache:'no-store'});const d=await r.json();if(!d.ok||!Array.isArray(d.items))throw Error(d.error||'Unavailable');if(token!==generation)return;
      status.textContent='Source updated: '+d.updatedAt+' · Data from itemshop.gg';
      const search=node('input');search.placeholder='Search Discord items…';search.setAttribute('aria-label','Search Discord items');search.style.cssText='flex:1;min-width:0';
      const select=node('select');select.setAttribute('aria-label','Item type');for(const t of ['All',...new Set(d.items.map(i=>i.type))]){const o=node('option',t);o.value=t;select.append(o);}panel.append(select);
      const viewport=node('div');viewport.style.cssText='height: min(52vh, 520px);overflow:auto;overscroll-behavior:contain;';
      const grid=node('div');grid.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:10px';const more=node('button','Load more');more.className='space-back';viewport.append(grid,more);panel.append(viewport);
      const dock=node('section');dock.style.cssText='position:sticky;bottom:0;z-index:2;background:#211a30;color:#fff;padding:12px;border-radius:16px;box-shadow:0 -4px 20px #0004';
      const chips=node('div');chips.style.cssText='display:flex;gap:8px;overflow-x:auto;max-width:100%;padding:4px';const bar=node('div');bar.className='chat-input';bar.style.cssText='display:flex;gap:8px;position:static;width:100%;transform:none';const buy=node('button','Buy (0)');buy.type='button';bar.append(search,buy);const review=node('div');review.hidden=true;review.style.cssText='max-height:30vh;overflow:auto';const note=node('p','');note.setAttribute('aria-live','polite');dock.append(chips,bar,review,note);panel.append(dock);
      const selected=new Map(), cards=new Map();let filtered=[],offset=0,busy=false,timer,savedContact='';
      const indexed=d.items.map(i=>({i,key:[i.name,i.collection,i.type].join(' ').toLowerCase()}));
      function refresh(){chips.replaceChildren();for(const [id,x] of selected){const chip=node('div');chip.style.cssText='display:flex;align-items:center;gap:6px;flex:none;background:#403154;border-radius:10px;padding:6px;max-width:220px';if(x.i.image){const img=node('img');img.src=x.i.image;img.alt='';img.style.cssText='width:32px;height:32px;object-fit:contain';chip.append(img);}chip.append(node('span',x.i.name));const remove=node('button','×');remove.setAttribute('aria-label','Remove '+x.i.name);remove.disabled=busy;remove.onclick=()=>toggle(x.i);chip.append(remove);chips.append(chip);}buy.textContent='Buy ('+selected.size+')';buy.disabled=busy||!selected.size;for(const [id,b] of cards){b.setAttribute('aria-pressed',String(selected.has(id)));b.style.borderColor=selected.has(id)?'#b895ff':'#7775';b.disabled=busy;} }
      function toggle(i){if(busy)return;const id=String(i.id);if(selected.has(id))selected.delete(id);else{if(selected.size>=10){note.textContent='Select up to 10 items per batch.';return;}try{selected.set(id,{i,tier:'quote',request:requestId()});}catch(e){note.textContent=e.message;return;}}review.hidden=true;review.replaceChildren();note.textContent='';refresh();}
      function append(){if(token!==generation)return;const frag=document.createDocumentFragment();for(const i of filtered.slice(offset,offset+24)){const b=node('button');b.type='button';b.style.cssText='text-align:left;padding:10px;border:2px solid #7775;border-radius:12px;overflow-wrap:anywhere;min-width:0;background:transparent;color:inherit';if(i.image){const img=node('img');img.src=i.image;img.alt='';img.loading='lazy';img.decoding='async';img.style.cssText='width:100%;height:100px;object-fit:contain';b.append(img);}b.append(node('strong',i.name),node('p',i.type));b.onclick=()=>toggle(i);cards.set(String(i.id),b);frag.append(b);}grid.append(frag);offset=Math.min(offset+24,filtered.length);more.hidden=offset>=filtered.length;refresh();}
      function reset(){grid.replaceChildren();cards.clear();offset=0;const q=search.value.trim().toLowerCase();filtered=indexed.filter(x=>(select.value==='All'||x.i.type===select.value)&&x.key.includes(q)).map(x=>x.i);viewport.scrollTop=0;append();if(!filtered.length)grid.append(node('p','No items found'));}
      more.onclick=append;viewport.addEventListener('scroll',()=>{if(!more.hidden&&viewport.scrollHeight-viewport.scrollTop-viewport.clientHeight<160)append();},{passive:true});search.oninput=()=>{clearTimeout(timer);timer=setTimeout(reset,180);};select.onchange=reset;
      buy.onclick=()=>{review.replaceChildren();review.hidden=false;review.append(node('h4','Confirm selected items'));for(const x of selected.values()){const line=node('div');line.append(node('p',x.i.name));const tier=node('select');tier.setAttribute('aria-label','Price for '+x.i.name);for(const [k,v] of Object.entries(tiers)){const o=node('option',k==='quote'?v:'$'+k+' — '+v+' MMK');o.value=k;tier.append(o);}tier.value=x.tier;tier.disabled=!!x.attempted;tier.onchange=()=>{x.tier=tier.value;};line.append(tier);review.append(line);}const contact=node('input');contact.placeholder='@TelegramUsername';contact.value=savedContact;contact.disabled=[...selected.values()].some(x=>x.attempted);contact.setAttribute('aria-label','Telegram username');const submit=node('button','Send order requests');review.append(contact,submit,node('p','Admin confirms each price before payment. No payment is taken here.'));submit.onclick=async()=>{if(busy)return;if(!/^@[A-Za-z0-9_]{3,32}$/.test(contact.value.trim())){note.textContent='Enter a valid Telegram username.';return;}savedContact=contact.value.trim();busy=true;submit.disabled=true;refresh();for(const el of review.querySelectorAll('input,select'))el.disabled=true;const batch=[...selected.entries()];let ok=0;const errors=[];for(const [id,x] of batch){try{x.attempted=true;await webRequest({action:'discord_buy',item_id:id,tier:x.tier,contact:savedContact,request_id:x.request});selected.delete(id);ok++;}catch(e){errors.push(x.i.name+': '+(e.message==='Unknown action'?'Buy API not deployed. Please contact admin.':e.message));}if(token!==generation)break;}busy=false;review.hidden=true;review.replaceChildren();refresh();note.textContent=ok+' request(s) received. '+(errors.length?'Not confirmed: '+errors.join('; ')+'. Select Buy to retry remaining items with the same request IDs.':'Admin will contact you on Telegram.');};};reset();
    }catch(e){if(token===generation)status.textContent='Discord catalogue unavailable. Please try again later.';}
  }

  async function renderProducts(item, targetId=null, legacyDiscord=false) {
    if(item==='Discord'&&!targetId&&!legacyDiscord)return renderDiscordCatalog();
    const token=++generation; panel.hidden=false; panel.classList.remove('fashion-space'); document.body.classList.add('shopping-open'); panel.textContent='Loading catalogue…';const cancel=node('button','← Back');cancel.className='space-back';cancel.onclick=()=>{generation++;panel.hidden=true;document.body.classList.remove('shopping-open')};panel.prepend(cancel);
    let rows, live;
    try { ({rows,live}=await browseCatalogue()); }
    catch { if(token===generation){panel.replaceChildren(node('p','Catalogue unavailable'));const back=node('button','← Main Space');back.className='space-back';back.onclick=showCategories;panel.append(back);} return; }
    if(token!==generation)return;
    const match=p=>{const c=p.category,n=p.product_name; switch(item){case 'Normal Diamond':return c.includes('Normal Diamond');case 'Double Diamond':return c.includes('Double Diamond');case 'Global Server':return /Normal Diamond|Double Diamond|Special Bundle/.test(c);case 'Myanmar Server':return c.includes('Myanmar Server');case 'PUBG Mobile':return c.includes('PUBG');case 'Magic Chess: Go Go':return /^(?:♟️?|🎮|💎)?[ ]*(?:MCGG|Magic Chess:?[ ]*Go[ ]*Go)(?:[ ]+Diamonds?)?$/i.test(c.trim())||c.includes('MCGG');case 'Philippines Diamond':return c.includes('Philippines Diamond');case 'Special Bundle':return /special bundle|gaming bundles/i.test(c);case 'Featured Collections':return p.product_id.startsWith('fashion-');case 'Long Sleeve':return p.product_id.startsWith('fashion-')&&n.includes('LS');case 'Wide Pants':return p.product_id.startsWith('fashion-')&&n.includes('Wide Pants');case 'T-Shirt':return p.product_id.startsWith('fashion-')&&/T-Shirt|Triple Star/.test(n);default:return productSection(p)===item;}};
    rows=rows.filter(match); panel.replaceChildren(); const back=document.createElement('button'); back.className='space-back'; back.textContent='← Main Space'; back.onclick=()=>{generation++;panel.hidden=true;document.body.classList.remove('shopping-open');}; panel.append(back); const cartButton=document.createElement('button');cartButton.className='space-back';cartButton.textContent='Cart ('+cart.length+')';panel.append(cartButton);
    const heading=document.createElement('h3');heading.textContent=item;panel.append(heading);if(['ChatGPT','Gemini','Cursor','Claude'].includes(item))panel.append(node('p','Ready-made Account'));
    const status=document.createElement('p');status.textContent=live?'Live catalogue · Sheet prices loaded':'Saved catalogue preview — live prices not verified';panel.append(status);
    const refreshButton=node('button','Refresh live prices');refreshButton.className='space-back';panel.append(refreshButton);
    refreshButton.onclick=async()=>{refreshButton.disabled=true;status.textContent='Checking live prices…';try{await loadCatalogue(true);if(token===generation)renderProducts(item,targetId);}catch{if(token===generation){status.textContent='Live prices unavailable — try again';refreshButton.disabled=false;}}};
    // Only refresh the visible catalogue automatically before the customer interacts.
    if(cataloguePending){let touched=false;const mark=()=>{touched=true;};for(const event of ['pointerdown','keydown','input'])panel.addEventListener(event,mark,{once:true});const oldRows=JSON.stringify(rows.map(p=>[p.product_id,p.price,p.image]));cataloguePending.then(data=>{if(token!==generation)return;const newRows=JSON.stringify(data.rows.filter(match).map(p=>[p.product_id,p.price,p.image]));if(data.live&&(oldRows!==newRows||!live)){if(!touched)renderProducts(item,targetId);else status.textContent='Live prices ready — tap Refresh live prices before continuing';}}).catch(()=>{}).finally(()=>{for(const event of ['pointerdown','keydown','input'])panel.removeEventListener(event,mark);});}
    if(!rows.length||(targetId&&!rows.some(p=>p.product_id===targetId))){panel.append('Requested product is unavailable. Search again.');cartButton.disabled=true;return;}
    const fashionViews=rows.some(p=>p.product_id.startsWith('fashion-'))?{...await loadFashionViews()}:{}; for(const p of rows){if(p.image_path && (p.image_path.includes('/uploads/') || (fashionViews[p.product_id] && p.image_path!==fashionViews[p.product_id][0])))delete fashionViews[p.product_id];} if(token!==generation)return; const rail=document.createElement('div'),grid=document.createElement('div'),detail=document.createElement('p');rail.className='product-rail';grid.className='product-grid';panel.append(rail,grid,detail);
    const price=p=>p.price==null?'Ask for price':Number(p.price).toLocaleString('en-US')+' Ks';
    const account=document.createElement('form'); account.className='account-fields'; account.onsubmit=e=>e.preventDefault(); const needsId=['Normal Diamond','Double Diamond','Global Server','Myanmar Server','PUBG Mobile','Magic Chess: Go Go','Special Bundle'].includes(item); const inputs=[]; if(needsId){ const fields=item==='PUBG Mobile'?['Player ID']:['Game ID','Server / Zone ID']; for(const name of fields){const label=document.createElement('label');label.textContent=name;const input=document.createElement('input');input.placeholder=name;input.inputMode='numeric';input.pattern='[0-9]+';input.required=true;label.append(input);account.append(label);inputs.push(input);} panel.insertBefore(account,rail); } const summary=document.createElement('button');summary.className='space-back';summary.textContent='Buy Now';summary.classList.add('review-order');panel.append(summary);let selected=0;const review=document.createElement('section');review.className='order-review';review.hidden=true;panel.append(review);summary.onclick=()=>{if(needsId&&!account.reportValidity())return;checkout([{p:rows[selected],ids:inputs.map(x=>x.placeholder+': '+x.value)}],review);};account.addEventListener('input',()=>{review.hidden=true;});const add=document.createElement('button');add.className='space-back';add.textContent='Add to Cart';panel.insertBefore(add,review);add.onclick=()=>{if(needsId&&!account.reportValidity())return;const p=rows[selected];if(p.price==null){detail.textContent='Ask admin for price before ordering';return;}cart.push({p,ids:inputs.map(x=>x.placeholder+': '+x.value)});cartButton.textContent='Cart ('+cart.length+')';detail.textContent=p.product_name+' added to cart';};async function showCart(){const latest=await loadCatalogue(true).catch(()=>({rows:[],live:false}));if(token!==generation)return;review.replaceChildren();const h=document.createElement('h3');h.textContent='Cart preview';review.append(h);cart.forEach((entry,i)=>{const line=document.createElement('p');line.textContent=entry.p.product_name+' · '+price(entry.p)+' · '+entry.ids.join(' / ');const remove=document.createElement('button');remove.className='space-back';remove.textContent='Remove';remove.onclick=()=>{cart.splice(i,1);cartButton.textContent='Cart ('+cart.length+')';showCart();};line.append(remove);review.append(line);});const warning=document.createElement('p');warning.textContent=!latest.live?'Live prices unavailable — cart not verified':cart.some(e=>!latest.rows.some(p=>p.product_id===e.p.product_id&&p.price===e.p.price))?'Price or availability changed — remove and reselect affected items':'Cart prices verified';review.append(warning);const total=document.createElement('p');total.textContent='Total: '+cart.reduce((a,e)=>a+Number(e.p.price),0).toLocaleString()+' Ks';review.append(total);const pay=node('button','Checkout cart');pay.className='space-back';pay.disabled=!latest.live||!cart.length||cart.some(e=>!latest.rows.some(p=>p.product_id===e.p.product_id&&p.price===e.p.price));pay.onclick=()=>checkout([...cart],review,()=>{cart.length=0;cartButton.textContent='Cart (0)';});review.append(pay);review.hidden=false;review.scrollIntoView({block:'nearest'});}cartButton.onclick=showCart;
    if(rows[0].product_id.startsWith('fashion-'))panel.classList.add('fashion-space');else panel.classList.remove('fashion-space');
    const controls=document.createElement('div');controls.className='showcase-controls';const prev=document.createElement('button'),next=document.createElement('button'),flip=document.createElement('button'),counter=document.createElement('span');prev.textContent='‹';next.textContent='›';prev.setAttribute('aria-label','Previous item');next.setAttribute('aria-label','Next item');flip.textContent='Switch view';controls.append(prev,counter,next,flip);rail.after(controls);let view=0;const cards=[];function choose(i,scroll){if(selected!==i){review.hidden=true;view=0;}selected=i;counter.textContent=(i+1)+' / '+rows.length;prev.disabled=i===0;next.disabled=i===rows.length-1;flip.hidden=(fashionViews[rows[i].product_id]||[]).length<2;cards.forEach(([a,b],j)=>{a.style.setProperty('--distance',Math.min(3,Math.abs(j-i)));const img=a.querySelector('img');if(img&&fashionViews[rows[j].product_id]){const src=fashionViews[rows[j].product_id][j===i?view:0];if(img.dataset.productSource!==src)setProductImage(img,src);}a.dataset.side=j<i?'left':j>i?'right':'center';a.setAttribute('aria-pressed',String(i===j));b.setAttribute('aria-pressed',String(i===j));});const p=rows[i];detail.textContent=p.product_name+' · '+price(p)+(p.product_id.startsWith('fashion-')?' · Fixed size':'')+' · Availability not confirmed';if(scroll)rail.scrollTo({left:cards[i][0].offsetLeft-(rail.clientWidth-cards[i][0].offsetWidth)/2,behavior:reducedMotion?'auto':'smooth'});}
    function card(p,i){const b=document.createElement('button');b.type='button';b.className='product-card';b.dataset.art=p.image?.split('/').slice(-2,-1)[0]||'';if(p.image){const img=document.createElement('img');setProductImage(img,p.image);img.alt=p.product_name;img.loading="lazy";img.decoding="async";const art=document.createElement('span');art.className='item-art';art.append(img);b.append(art);}else{const placeholder=document.createElement('span');placeholder.className='product-placeholder';placeholder.textContent='◇';b.append(placeholder);}const n=document.createElement('strong');n.textContent=p.product_name;const v=document.createElement('span');v.textContent=price(p);b.append(n,v);b.onclick=()=>{choose(i,true);review.hidden=true;};return b;}
    rows.forEach((p,i)=>{const a=card(p,i),b=card(p,i);cards.push([a,b]);rail.append(a);grid.append(b);});prev.onclick=()=>choose(Math.max(0,selected-1),true);next.onclick=()=>choose(Math.min(rows.length-1,selected+1),true);flip.onclick=()=>{view=1-view;choose(selected,false);};rail.addEventListener('scroll',()=>{let best=0,d=Infinity;cards.forEach(([a],i)=>{const ar=a.getBoundingClientRect(),rr=rail.getBoundingClientRect();const x=Math.abs((ar.left+ar.width/2)-(rr.left+rr.width/2));if(x<d){d=x;best=i;}});choose(best,false);},{passive:true});const initial=targetId?rows.findIndex(p=>p.product_id===targetId):0;choose(initial,false);if(initial>0)rail.scrollTo({left:cards[initial][0].offsetLeft-(rail.clientWidth-cards[initial][0].offsetWidth)/2,behavior:'instant'});
  }

  categoryButtons.forEach((button) => button.addEventListener('click', () => selectCategory(button)));
  backButton.addEventListener('click', () => {
    if (currentCategory) {
      addMessage('bot', 'Choose another category', 'You are back at the main categories.');
      showCategories();
    }
  });

  window.addEventListener('nv-close',()=>{showCategories();if(chatRefreshTimer)clearInterval(chatRefreshTimer);if(trackingRefreshTimer)clearInterval(trackingRefreshTimer);out.hidden=true;out.replaceChildren();});
  const composer=document.querySelector('.chat-input');composer.replaceChildren();const input=document.createElement('input');input.placeholder='Type a message…';input.setAttribute('aria-label','Chat message');const send=document.createElement('button');send.className='send-icon';send.textContent='➤';send.type='button';composer.append(input,send);
  async function sendChat(){const q=input.value.trim();if(!q)return;input.value='';addMessage('user','',q);const lower=q.toLowerCase();const category=categoryButtons.find(b=>b.dataset.choice.toLowerCase()===lower);if(category){selectCategory(category);return;}if(currentItems.some(x=>x.toLowerCase()===lower)){selectSubcategory(currentItems.find(x=>x.toLowerCase()===lower));return;}try{const {rows,live}=await loadCatalogue();const matches=rows.filter(p=>p.product_name.toLowerCase().includes(lower)||p.category.toLowerCase().includes(lower)).slice(0,6);addMessage('bot','Catalogue assistant',matches.length?matches.map(p=>p.product_name+' — '+(p.price==null?'Ask for price':p.price.toLocaleString()+' Ks')).join(' | ')+(live?' (live prices)':' (saved preview prices)'): 'Choose Top-up Games, Premium Item, Special Bundle, Fashion Store or Support. You can also type a product name.');}catch{addMessage('bot','Catalogue assistant','Catalogue unavailable. Please try again.');}}send.onclick=sendChat;input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();sendChat();}});
  // Integrated account, support and admin tools. Secrets are never embedded in this file.
  const tools=node('section');tools.className='final-tools';const out=node('section');out.className='web-checkout';out.hidden=true;
  document.getElementById('menu').append(tools,out);
  let adminSession='',chatRefreshTimer=null,trackingRefreshTimer=null;
  const toolButton=(parent,text,fn)=>{const b=node('button',text);b.type='button';b.className='space-back';b.onclick=fn;parent.append(b);return b;};
  function toolField(parent,label,placeholder='',type='text'){const l=node('label',label),f=node('input');f.placeholder=placeholder;f.type=type;f.autocomplete='off';l.append(f);parent.append(l);return f;}
  function toolPanel(title){if(chatRefreshTimer){clearInterval(chatRefreshTimer);chatRefreshTimer=null;}if(trackingRefreshTimer){clearInterval(trackingRefreshTimer);trackingRefreshTimer=null;}out.hidden=false;out.replaceChildren(node('h3',title));return out;}
  function runTool(parent,label,fn){const status=node('p');const b=toolButton(parent,label,async()=>{b.disabled=true;status.textContent='Saving / loading…';try{await fn(status);if(status.textContent==='Saving / loading…')status.textContent='Done';}catch(e){status.textContent=e.message;}finally{b.disabled=false;}});parent.append(status);return status;}
  function messages(parent,admin=false,presetOrderId=''){
    if(chatRefreshTimer){clearInterval(chatRefreshTimer);chatRefreshTimer=null;}
    const keyLabel=node('label',admin?'Order ID':'Order tracking key');const key=node('input');key.autocomplete='off';key.value=presetOrderId;
    if(!admin){try{key.value=localStorage.getItem('nuvora-last-order-key')||'';}catch{}}
    keyLabel.append(key);parent.append(keyLabel);
    if(!admin){keyLabel.hidden=true;}
    const text=toolField(parent,'Message','Do not send passwords or OTPs');text.maxLength=1000;
    const list=node('div');list.className='chat-thread-list';parent.append(list);
    const body=()=>admin?{session:adminSession,id:key.value.trim().toUpperCase()}:{token:key.value.trim()};
    const prefix=admin?'final_admin_chat_':'final_chat_';let refreshing=false;
    const refresh=async()=>{if(refreshing||!key.value.trim())return;refreshing=true;try{const j=await webRequest({action:prefix+'list',...body()});list.replaceChildren();j.messages.forEach(m=>{const bubble=node('article');bubble.className='chat-log-bubble '+(m.sender==='admin'?'chat-log-admin':'chat-log-customer');const who=node('strong',m.sender==='admin'?'NUVORA Support':'Customer');const msg=node('p',m.text);const time=node('small',m.created);bubble.append(who,msg,time);list.append(bubble);});if(!j.messages.length)list.append(node('p','No messages yet.'));}finally{refreshing=false;}};
    runTool(parent,'Send message',async status=>{if(!text.value.trim())throw Error('Write a message first.');if(!key.value.trim())throw Error('Open your order on the original device.');await webRequest({action:prefix+'send',...body(),text:text.value});text.value='';status.textContent='Message sent';await refresh();});
    runTool(parent,'Refresh conversation',async status=>{await refresh();status.textContent='Updated just now';});
    refresh().catch(e=>{list.replaceChildren(node('p',e.message));});
    chatRefreshTimer=window.setInterval(()=>{if(!document.hidden&&parent.isConnected&&(admin||parent.open))refresh().catch(()=>{});},12000);
  }
  // Web orders start after upload. Only server responses can change the active step.
  function tracking(parent){
    const box=node('section');box.className='arc-track';parent.append(box);
    const title=node('h3','Checking order…'),hint=node('p'),row=node('div'),side=node('div'),detail=node('div'),note=node('p');
    row.className='arc-order';side.className='arc-side';detail.className='arc-detail';detail.hidden=true;
    row.append(side,detail);box.append(title,hint,row,note);
    try{
      const rows=recentWebOrders();
      if(rows.length>1){
        const pick=node('select');pick.setAttribute('aria-label','Recent orders on this browser');
        pick.style.cssText='background:#211434;color:white;padding:10px;max-width:100%;border-radius:12px';
        rows.forEach((r,i)=>pick.add(new Option(r.id,String(i),false,r.key===localStorage.getItem('nuvora-last-order-key'))));
        pick.onchange=()=>{localStorage.setItem('nuvora-last-order-key',rows[Number(pick.value)].key);window.dispatchEvent(new Event('nv-orders'))};
        box.prepend(pick);
      }
    }catch{}
    let chosen=-1,latest=null,busy=false,last='',key='';
    const labels=['Payment','Confirm','Preparing','Ready'];
    function button(p,t,fn){const b=node('button',t);b.type='button';b.onclick=fn;p.append(b);return b}
    function render(){
      const j=latest,fail=j.status==='rejected',step=fail?1:({pending:1,approved:2,delivered:3})[j.status];
      title.textContent='Order #'+j.order_id;
      hint.textContent=fail?'Payment rejected · Contact support':step===3?'Order ready · Tap Ready to view delivery':'Tap a step for details';
      if(j.relay)hint.textContent=({rk_charging:'Payment under review · Do not pay again',rk_ready:'Payment received · Queued',rk_sending:'Top-up in progress',rk_review:'Order under review · Do not pay again',rk_closed:'Review closed · Contact support',rk_declined:'Insufficient balance · No charge',delivered:'Top-up delivered ✓'})[j.relay]||hint.textContent;
      side.replaceChildren();detail.replaceChildren();detail.hidden=chosen<0;
      labels.forEach((name,k)=>{
        const done=k<step||step===3;
        const b=button(side,'',()=>{chosen=chosen===k?-1:k;render();side.children[k].focus({preventScroll:true})});
        b.className=done?'finished':k===step?fail?'denied':'running':'';
        b.setAttribute('aria-expanded',String(k===chosen));
        if(k===step)b.setAttribute('aria-current','step');
        b.append(node('span',done?'✓':fail&&k===step?'×':String(k+1)),node('b',name));
      });
      if(['rk_charging','rk_closed','rk_declined','rk_review'].includes(j.relay)){detail.hidden=true;return;}
      if(chosen<0)return;
      const i=chosen, done=i<step||step===3;
      button(detail,'×',()=>{chosen=-1;render();side.children[i].focus()}).setAttribute('aria-label','Close details');
      detail.append(node('small','STEP 0'+(i+1)),node('h4',done?['Receipt received','Payment verified','Prepared','Order ready'][i]:fail?'Payment rejected':i>step?'Waiting':step===1?'Verifying payment':'Preparing your order'),node('p',Number(j.total).toLocaleString('en-US')+' Ks'));
      if(i===3&&step===3){
        const copy=(text,name)=>{
          const c=button(detail,'Copy '+name,async()=>{
            try{await navigator.clipboard.writeText(text);c.textContent='Copied'}
            catch{c.textContent='Press and hold to copy'}
          })
        };
        if(j.redeem_code){
          const code=node('code',j.redeem_code);code.style.cssText='display:block;background:#170d2d;color:#e9cdff;padding:14px 8px;margin:10px auto;overflow-wrap:anywhere;user-select:all;white-space:pre-wrap';
          detail.append(node('p','Redeem code'),code);copy(j.redeem_code,'code');
        }else if(j.gift_link){
          try{
            const url=new URL(j.gift_link);if(url.protocol!=='https:'||url.username||url.password)throw Error();
            const a=node('a','Open gift link ↗');a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';detail.append(node('p',url.hostname),a);
            copy(j.gift_link,'link');
          }catch{detail.append(node('p','Please contact support for delivery.'))}
        }
      }
    }
    async function check(){
      if(busy||!box.isConnected)return;
      busy=true;
      try{
        const token=key||localStorage.getItem('nuvora-last-order-key');
        if(key!==token){key=token;last='';chosen=-1;latest=null;side.replaceChildren();detail.hidden=true;detail.replaceChildren();hint.textContent='';title.textContent='Checking order…'}
        if(!key){title.textContent='No active order on this device.';clearInterval(timer);return}
        const j=await webRequest({action:'web_status',token});
        if(!box.isConnected)return;
        if(!['pending','approved','delivered','rejected'].includes(j.status))throw Error('Unknown order status');
        note.textContent='';
        const signature=JSON.stringify([j.order_id,j.status,j.relay,j.total,j.gift_link,j.redeem_code]);
        if(signature!==last){if(j.status==='delivered')chosen=3;else if(latest&&latest.status!==j.status)chosen=-1;latest=j;render();last=signature}
        if(['delivered','rejected'].includes(j.status))clearInterval(timer);
      }catch(e){note.textContent='Unable to refresh. Check your connection and retry.'}
      finally{busy=false}
    }
    button(box,'Refresh status',check);
    if(trackingRefreshTimer)clearInterval(trackingRefreshTimer);
    const timer=trackingRefreshTimer=setInterval(()=>{if(!box.isConnected)clearInterval(timer);else if(!document.hidden)check()},8000);
    check();
  }
  async function renderAdminOrders(parent){
    const list=node('div');list.className='admin-order-list';parent.append(list);
    const refresh=async()=>{const j=await webRequest({action:'final_admin_orders',session:adminSession});list.replaceChildren();if(!j.orders.length){list.append(node('p','No website orders yet.'));return;}
      j.orders.forEach(order=>{const card=node('article');card.className='admin-order-card';const head=node('h4',order.id+' · '+String(order.status).toUpperCase());const summary=node('p',(order.items||'Website order')+' · '+Number(order.total||0).toLocaleString()+' Ks');const detailButton=toolButton(card,'View receipt & details',async()=>{detailButton.disabled=true;try{const d=await webRequest({action:'final_admin_order_detail',session:adminSession,id:order.id});let old=card.querySelector('.admin-order-detail');if(old)old.remove();const box=node('div');box.className='admin-order-detail';(d.items||[]).forEach(i=>box.append(node('p',i.name+' × '+i.qty+' · '+Number(i.price||0).toLocaleString()+' Ks')));if(d.delivery)box.append(node('p','Delivery: '+(d.delivery.name||'')+' · '+(d.delivery.address||'')));if(d.discord_contact)box.append(node('p','Contact: '+d.discord_contact));if(d.receipt){const img=node('img');img.className='admin-receipt';img.src='data:'+(d.mime||'image/jpeg')+';base64,'+d.receipt;img.alt='Customer payment receipt';box.append(img);}if(order.status==='pending'){
          const verified=node('input');verified.type='checkbox';const confirmLabel=node('label','I checked the original receipt AND confirmed the actual wallet credit.');confirmLabel.prepend(verified);box.append(confirmLabel);
          box.append(node('p','Transaction suffix: '+d.suffix));
          toolButton(box,'Approve payment',async()=>{if(!verified.checked)return alert('Verify receipt, suffix, actual credit and duplicate use first.');if(!confirm('Confirm verified payment?'))return;await webRequest({action:'final_admin_review',session:adminSession,id:order.id,status:'approved',verified:true});await refresh();});
          toolButton(box,'Reject order',async()=>{if(!window.confirm('Reject this order?'))return;try{await webRequest({action:'final_admin_review',session:adminSession,id:order.id,status:'rejected'});await refresh();}catch(e){alert(e.message);}});
        }else if(order.status==='approved'){window.nvDeliver(box,order.id,d,payload=>webRequest({action:'final_admin_review',session:adminSession,id:order.id,status:'delivered',...payload}),refresh);}
        toolButton(box,'Open customer chat',()=>{const panel=node('section');panel.className='admin-chat-panel';box.append(panel);messages(panel,true,order.id);});card.append(box);}catch(e){alert(e.message);}finally{detailButton.disabled=false;}});card.append(head,summary,detailButton);list.append(card);});
    };
    runTool(parent,'Refresh orders',async status=>{await refresh();status.textContent='Orders updated';});await refresh();
  }
  function setProductImage(img,path){
    img.dataset.productSource=path;
    let retries=0;
    img.onerror=()=>{
      if(img.dataset.productSource!==path)return;
      if(path.includes('/uploads/') && retries<12){
        retries++;
        setTimeout(()=>{if(img.isConnected && img.dataset.productSource===path)img.src=path+'?retry='+Date.now();},10000);
      }else{img.onerror=null;img.alt='Image unavailable — refresh catalogue';}
    };
    img.src=path;
  }
  function fashionUploadField(parent,preview){const f=toolField(parent,'Choose product image (optional)','','file');f.accept='image/jpeg,image/png,image/webp,image/gif';let url;const original=preview.dataset.productSource;const clear=toolButton(parent,'Remove selected image',()=>{f.value='';f.onchange();});f.onchange=()=>{if(url)URL.revokeObjectURL(url);preview.onerror=null;delete preview.dataset.productSource;if(f.files[0]){url=URL.createObjectURL(f.files[0]);preview.src=url;preview.hidden=false;}else if(original){setProductImage(preview,original);preview.hidden=false;}else{preview.removeAttribute('src');preview.hidden=true;}};return f;}
  async function fashionUploadData(input){const f=input.files[0];if(!f)return {};if(f.size>2*1024*1024||!['image/jpeg','image/png','image/webp','image/gif'].includes(f.type))throw Error('Choose JPG, PNG, WEBP or GIF up to 2 MB');const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=reject;r.readAsDataURL(f);});return {image_upload:data,image_mime:f.type};}
  async function renderFashionManager(parent){
    const note=node('p','Fashion changes save to the shared Product sheet. Telegram Bot syncs the updated Fashion catalogue within about 60 seconds. Choose a photo from your device and save. New images appear after GitHub Pages publishes the commit.');parent.append(note);
    const list=node('div');list.className='fashion-admin-list';parent.append(list);
    const refresh=async()=>{const j=await webRequest({action:'final_fashion_list',session:adminSession});list.replaceChildren();j.products.forEach(item=>{const card=node('article');card.className='fashion-admin-card';const img=node('img');img.hidden=!item.image_path;if(item.image_path)setProductImage(img,item.image_path);img.alt=item.name;img.loading='lazy';card.append(img);const name=toolField(card,'Product name');name.value=item.name;const price=toolField(card,'Price (Ks)');price.type='number';price.min='1';price.step='1';price.value=item.price??'';const activeLabel=node('label','Availability');const active=node('select');[['Yes','yes'],['No','no']].forEach(([label,value])=>{const o=node('option',label);o.value=value;active.append(o);});active.value=item.active?'yes':'no';activeLabel.append(active);card.append(activeLabel);const image=fashionUploadField(card,img);runTool(card,'Save changes',async status=>{const result=await webRequest({action:'final_fashion_update',session:adminSession,id:item.id,name:name.value,price:Number(price.value),active:active.value,...await fashionUploadData(image)});await invalidateCatalogue();alert('Saved: '+result.name+'. New images may take a few minutes to publish.');await refresh();});toolButton(card,'Deactivate item',async()=>{if(!window.confirm('Hide this item from Website and Telegram catalogue? Existing order history will be preserved.'))return;await webRequest({action:'final_fashion_delete',session:adminSession,id:item.id});await refresh();});list.append(card);});if(!j.products.length)list.append(node('p','No fashion products found.'));};
    const add=node('form');add.className='fashion-admin-card';add.append(node('h4','Add fashion item'));const addName=toolField(add,'Product name','New fashion item'),addPrice=toolField(add,'Price (Ks)','35000');addPrice.type='number';addPrice.min='1';addPrice.step='1';const preview=node('img');preview.hidden=true;add.append(preview);const addImage=fashionUploadField(add,preview);const addButton=node('button','Add product');addButton.type='submit';add.append(addButton);add.onsubmit=async e=>{e.preventDefault();addButton.disabled=true;try{await webRequest({action:'final_fashion_add',session:adminSession,name:addName.value,price:Number(addPrice.value),...await fashionUploadData(addImage)});await invalidateCatalogue();add.reset();preview.hidden=true;alert('Product saved. Image publishing may take a few minutes.');await refresh();}catch(err){alert(err.message);}finally{addButton.disabled=false;}};parent.append(add);
    await refresh();
  }
  window.addEventListener('nv-track',e=>{
    let valid=false;
    try{valid=/^[a-f0-9]{64}$/.test(localStorage.getItem('nuvora-last-order-key')||'')}catch{}
    const p=toolPanel('Order tracking');
    if(!valid){
      p.append(node('h2','No saved web orders'),node('p','Use the browser you ordered from. Wallet purchases appear in Wallet.'));
      return;
    }
    tracking(p);
    const chat=node('details');chat.className='arc-chat';chat.append(node('summary','Chat about this order'));p.append(chat);
    let started=false;
    chat.ontoggle=()=>{if(chat.open&&!started&&chat.isConnected){started=true;messages(chat)}};
    if(e.detail){chat.open=true;chat.scrollIntoView({block:'nearest'})}
  });
  const adminTrigger=toolButton(tools,'Admin',()=>{const p=toolPanel('Admin dashboard');p.append(node('p','Sign in with a private Telegram admin code or a configured strong admin password.'));const code=toolField(p,'Telegram admin code','','password'),pass=toolField(p,'Admin password','','password');const dashboard=node('section');dashboard.hidden=true;runTool(p,'Sign in',async status=>{if(pass.value){const j=await webRequest({action:'final_password',password:pass.value});adminSession=j.token;}else adminSession=code.value.trim();code.value='';pass.value='';await webRequest({action:'nv_admin_deposits',session:adminSession});content.replaceChildren();status.textContent='Signed in';dashboard.hidden=false;});p.append(dashboard);
    const nav=node('div');nav.className='admin-dashboard-nav';dashboard.append(nav);const content=node('section');content.className='admin-dashboard-content';dashboard.append(content);
    toolButton(nav,'Wallet & support',async()=>{
      content.replaceChildren(node('h3','Wallet orders & support'));
      const area=node('div'),chat=node('section');content.append(area,chat);
      const open=async uid=>{
        chat.replaceChildren(node('h4','Account '+uid));
        const log=node('div');chat.append(log);
        const refresh=async()=>{const j=await webRequest({action:'nv_staff_list',session:adminSession,uid});log.replaceChildren(...j.messages.map(m=>node('p',m.sender+' · '+m.text)))};
        const f=toolField(chat,'Reply','Message or delivery instructions');
        runTool(chat,'Send reply',async()=>{await webRequest({action:'nv_staff_send',session:adminSession,uid,text:f.value});f.value='';await refresh()});
        runTool(chat,'Refresh',refresh);await refresh();
      };
      try{
       const res=await webRequest({action:'nv_staff_cases',session:adminSession});
       for(const o of res.orders){
        const row=node('section');area.append(row);row.append(node('p',[o.id,o.uid,o.item,o.amount+' Ks',o.details].join(' · ')));
        toolButton(row,'Contact customer',()=>open(o.uid));
        runTool(row,'Mark delivered',async()=>{if(!confirm('Already delivered '+o.id+'?'))throw Error('Cancelled');await webRequest({action:'nv_staff_done',session:adminSession,uid:o.uid,id:o.id});row.remove()});
       }
       area.append(node('h4','Support inbox'));
       for(const t of res.threads)toolButton(area,t.uid+' · '+(t.sender==='customer'?'Needs reply':'Replied'),()=>open(t.uid));
      }catch(e){area.textContent=e.message}
    });
    toolButton(nav,'Deposits',()=>{
      if(chatRefreshTimer)clearInterval(chatRefreshTimer);
      if(trackingRefreshTimer)clearInterval(trackingRefreshTimer);
      const host=node('section');content.replaceChildren(host);
      window.nvDepositInbox(host,(action,extra)=>webRequest({action,session:adminSession,...extra}));
    });
    toolButton(nav,'Website orders',async()=>{if(chatRefreshTimer){clearInterval(chatRefreshTimer);chatRefreshTimer=null;}content.replaceChildren(node('h3','Website orders'));await renderAdminOrders(content);});
    toolButton(nav,'Fashion manager',async()=>{if(chatRefreshTimer){clearInterval(chatRefreshTimer);chatRefreshTimer=null;}content.replaceChildren(node('h3','Fashion product management'));await renderFashionManager(content);});
    toolButton(nav,'Customer chats',()=>{content.replaceChildren(node('h3','Customer support'));messages(content,true);});
    toolButton(dashboard,'Log out',async()=>{if(chatRefreshTimer){clearInterval(chatRefreshTimer);chatRefreshTimer=null;}await webRequest({action:'final_logout',session:adminSession});adminSession='';dashboard.hidden=true;statusNote.textContent='Logged out';});
    const statusNote=node('p');dashboard.append(statusNote);
  });

  adminTrigger.dataset.admin='true';
  const mobileMenuButton = document.getElementById('mobileMenuButton');
  const nav = document.querySelector('.desktop-nav');
  mobileMenuButton.addEventListener('click', () => {
    const isOpen = nav.classList.toggle('open');
    mobileMenuButton.setAttribute('aria-expanded', String(isOpen));
    mobileMenuButton.setAttribute('aria-label', isOpen ? 'Close navigation' : 'Open navigation');
  });
  nav.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => {
    nav.classList.remove('open');
    mobileMenuButton.setAttribute('aria-expanded', 'false');
  }));

  document.getElementById('themeToggle').addEventListener('click', () => {
    document.body.classList.toggle('light-mode');
  });
})();
