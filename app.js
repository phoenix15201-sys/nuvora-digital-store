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
      items: ['Gaming Bundles', 'Digital Subscriptions', 'Special Offers']
    },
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

  const api = 'https://script.google.com/macros/s/AKfycbyENgrjMuV1tMIsVpLCgcvxqdzjUlYQJb4l80cK1t7kNtINpJ-Th4F_tinh1RX182Qfxg/exec?action=products';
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
      if(item === "Mobile Legends"){const cover=document.createElement("img");cover.className="mlbb-menu-cover";cover.src="assets/products/animated/gaming/mlbb-cover.gif";cover.alt="";button.prepend(cover);}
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

  function selectCategory(button) {
    generation++; panel.hidden=true; document.body.classList.remove('shopping-open');
    const key = button.dataset.category;
    const section = sections[key];
    if (!section) return;
    categoryButtons.forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
    addMessage('user', button.dataset.choice, '');
    addMessage('bot', section.title, section.prompt);
    showOptions(section.items, section.title);
  }

  function selectSubcategory(item) {
    addMessage('user', item, '');
    if(item==='Mobile Legends') { showOptions(['Normal Diamond','Double Diamond','Myanmar Server','Gaming Bundles'], 'Mobile Legends'); return; }
    renderProducts(item);
  }
  async function loadCatalogue(){
    const local=await fetch('products.json?v=4b',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json()});
    try {
      const response=await fetch(api,{cache:'no-store',signal:AbortSignal.timeout(7000)}).then(r=>r.json());
      if(!response.ok||!Array.isArray(response.products)||!response.products.length)throw Error();
      const byId=new Map(local.map(p=>[p.product_id,p]));
      const byName=new Map(local.map(p=>[p.category+'|'+p.product_name,p]));
      const rows=response.products.map(p=>{const old=byId.get(p.product_id)||byName.get(p.category+'|'+p.product_name);return {...old,...p,product_id:old?.product_id||p.product_id,image:old?.image||null};});
      return {rows,live:true};
    } catch {return {rows:local,live:false};}
  }
  loadCatalogue().catch(()=>{});
  async function renderProducts(item) {
    const token=++generation; panel.hidden=false; panel.classList.remove('fashion-space'); document.body.classList.add('shopping-open'); panel.textContent='Loading catalogue…';
    let rows, live;
    try { ({rows,live}=await loadCatalogue()); }
    catch { if(token===generation)panel.textContent='Catalogue unavailable'; return; }
    if(token!==generation)return;
    const match=p=>{const c=p.category,n=p.product_name; switch(item){case 'Normal Diamond':return c.includes('Normal Diamond');case 'Double Diamond':return c.includes('Double Diamond');case 'Global Server':return /Normal Diamond|Double Diamond|Special Bundle/.test(c);case 'Myanmar Server':return c.includes('Myanmar Server');case 'PUBG Mobile':return c.includes('PUBG');case 'Magic Chess: Go Go':return c.includes('MCGG');case 'Gaming Bundles':return c.includes('Special Bundle');case 'Digital Subscriptions':return c.includes('Discord');case 'Featured Collections':return p.product_id.startsWith('fashion-');case 'Long Sleeve':return p.product_id.startsWith('fashion-')&&n.includes('LS');case 'Wide Pants':return p.product_id.startsWith('fashion-')&&n.includes('Wide Pants');case 'T-Shirt':return p.product_id.startsWith('fashion-')&&/T-Shirt|Triple Star/.test(n);default:return false;}};
    rows=rows.filter(match); panel.replaceChildren(); const back=document.createElement('button'); back.className='space-back'; back.textContent='← Main Space'; back.onclick=()=>{generation++;panel.hidden=true;document.body.classList.remove('shopping-open');}; panel.append(back); const cartButton=document.createElement('button');cartButton.className='space-back';cartButton.textContent='Cart ('+cart.length+')';panel.append(cartButton);
    const heading=document.createElement('h3');heading.textContent=item;panel.append(heading);
    const status=document.createElement('p');status.textContent=live?'Live catalogue · Sheet prices loaded':'Saved catalogue preview — live prices not verified';panel.append(status);
    if(!rows.length){panel.append('No confirmed products or service details yet.');cartButton.disabled=true;return;}
    const fashionViews=await fetch('fashion-views.json?v=5.4.1-clean',{cache:'no-store'}).then(r=>r.json()).catch(()=>({})); if(token!==generation)return; const rail=document.createElement('div'),grid=document.createElement('div'),detail=document.createElement('p');rail.className='product-rail';grid.className='product-grid';panel.append(rail,grid,detail);
    const price=p=>p.price==null?'Ask for price':Number(p.price).toLocaleString('en-US')+' Ks';
    const account=document.createElement('form'); account.className='account-fields'; account.onsubmit=e=>e.preventDefault(); const needsId=['Normal Diamond','Double Diamond','Global Server','Myanmar Server','PUBG Mobile','Magic Chess: Go Go','Gaming Bundles'].includes(item); const inputs=[]; if(needsId){ const fields=item==='PUBG Mobile'?['Player ID']:['Game ID','Server / Zone ID']; for(const name of fields){const label=document.createElement('label');label.textContent=name;const input=document.createElement('input');input.placeholder=name;input.inputMode='numeric';input.pattern='[0-9]+';input.required=true;label.append(input);account.append(label);inputs.push(input);} panel.insertBefore(account,rail); } const summary=document.createElement('button');summary.className='space-back';summary.textContent='Buy Now';summary.classList.add('review-order');panel.append(summary);let selected=0;const review=document.createElement('section');review.className='order-review';review.hidden=true;panel.append(review);summary.onclick=()=>{if(needsId&&!account.reportValidity())return;const p=rows[selected];if(p.price==null){detail.textContent='Ask admin for price before ordering';return;}review.replaceChildren();const title=document.createElement('h3');title.textContent='Order review';review.append(title);for(const value of [p.product_name,price(p),...inputs.map(x=>x.placeholder+': '+x.value),...(p.product_id.startsWith('fashion-')?['Fixed size']:[]),live?'Sheet prices loaded':'Saved price — not verified']){const line=document.createElement('p');line.textContent=value;review.append(line);}const edit=document.createElement('button');edit.className='space-back';edit.textContent='Edit selection';edit.onclick=()=>{review.hidden=true;summary.focus();};const pay=document.createElement('button');pay.className='space-back';pay.disabled=true;pay.textContent='Submit order · Stage 4';const note=document.createElement('p');note.textContent='Preview only. No order or payment is sent.';review.append(edit,pay,note);review.hidden=false;review.scrollIntoView({block:'nearest',behavior:reducedMotion?'auto':'smooth'});};account.addEventListener('input',()=>{review.hidden=true;});const add=document.createElement('button');add.className='space-back';add.textContent='Add to Cart';panel.insertBefore(add,review);add.onclick=()=>{if(needsId&&!account.reportValidity())return;const p=rows[selected];if(p.price==null){detail.textContent='Ask admin for price before ordering';return;}cart.push({p,ids:inputs.map(x=>x.placeholder+': '+x.value)});cartButton.textContent='Cart ('+cart.length+')';detail.textContent=p.product_name+' added to cart';};async function showCart(){const latest=await loadCatalogue().catch(()=>({rows:[],live:false}));if(token!==generation)return;review.replaceChildren();const h=document.createElement('h3');h.textContent='Cart preview';review.append(h);cart.forEach((entry,i)=>{const line=document.createElement('p');line.textContent=entry.p.product_name+' · '+price(entry.p)+' · '+entry.ids.join(' / ');const remove=document.createElement('button');remove.className='space-back';remove.textContent='Remove';remove.onclick=()=>{cart.splice(i,1);cartButton.textContent='Cart ('+cart.length+')';showCart();};line.append(remove);review.append(line);});const warning=document.createElement('p');warning.textContent=!latest.live?'Live prices unavailable — cart not verified':cart.some(e=>!latest.rows.some(p=>p.product_id===e.p.product_id&&p.price===e.p.price))?'Price or availability changed — remove and reselect affected items':'Cart prices verified';review.append(warning);const total=document.createElement('p');total.textContent='Total: '+cart.reduce((a,e)=>a+Number(e.p.price),0).toLocaleString()+' Ks';review.append(total);const note=document.createElement('p');note.textContent='Preview only — payment and order submission in Stage 4';review.append(note);review.hidden=false;review.scrollIntoView({block:'nearest'});}cartButton.onclick=showCart;
    if(rows[0].product_id.startsWith('fashion-'))panel.classList.add('fashion-space');else panel.classList.remove('fashion-space');
    const controls=document.createElement('div');controls.className='showcase-controls';const prev=document.createElement('button'),next=document.createElement('button'),flip=document.createElement('button'),counter=document.createElement('span');prev.textContent='‹';next.textContent='›';prev.setAttribute('aria-label','Previous item');next.setAttribute('aria-label','Next item');flip.textContent='Switch view';controls.append(prev,counter,next,flip);rail.after(controls);let view=0;const cards=[];function choose(i,scroll){if(selected!==i){review.hidden=true;view=0;}selected=i;counter.textContent=(i+1)+' / '+rows.length;prev.disabled=i===0;next.disabled=i===rows.length-1;flip.hidden=(fashionViews[rows[i].product_id]||[]).length<2;cards.forEach(([a,b],j)=>{a.style.setProperty('--distance',Math.min(3,Math.abs(j-i)));const img=a.querySelector('img');if(img&&fashionViews[rows[j].product_id]){const src=fashionViews[rows[j].product_id][j===i?view:0];if(img.getAttribute('src')!==src)img.src=src;}a.dataset.side=j<i?'left':j>i?'right':'center';a.setAttribute('aria-pressed',String(i===j));b.setAttribute('aria-pressed',String(i===j));});const p=rows[i];detail.textContent=p.product_name+' · '+price(p)+(p.product_id.startsWith('fashion-')?' · Fixed size':'')+' · Availability not confirmed';if(scroll)rail.scrollTo({left:cards[i][0].offsetLeft-(rail.clientWidth-cards[i][0].offsetWidth)/2,behavior:reducedMotion?'auto':'smooth'});}
    function card(p,i){const b=document.createElement('button');b.type='button';b.className='product-card';b.dataset.art=p.image?.split('/').slice(-2,-1)[0]||'';if(p.image){const img=document.createElement('img');img.src=p.image;img.alt=p.product_name;img.onerror=()=>{img.onerror=null;img.replaceWith(Object.assign(document.createElement('span'),{className:'product-placeholder',textContent:'◇'}));};img.loading="lazy";img.decoding="async";const art=document.createElement('span');art.className='item-art';art.append(img);b.append(art);}else{const placeholder=document.createElement('span');placeholder.className='product-placeholder';placeholder.textContent='◇';b.append(placeholder);}const n=document.createElement('strong');n.textContent=p.product_name;const v=document.createElement('span');v.textContent=price(p);b.append(n,v);b.onclick=()=>{choose(i,true);review.hidden=true;};return b;}
    rows.forEach((p,i)=>{const a=card(p,i),b=card(p,i);cards.push([a,b]);rail.append(a);grid.append(b);});prev.onclick=()=>choose(Math.max(0,selected-1),true);next.onclick=()=>choose(Math.min(rows.length-1,selected+1),true);flip.onclick=()=>{view=1-view;choose(selected,false);};rail.addEventListener('scroll',()=>{let best=0,d=Infinity;cards.forEach(([a],i)=>{const ar=a.getBoundingClientRect(),rr=rail.getBoundingClientRect();const x=Math.abs((ar.left+ar.width/2)-(rr.left+rr.width/2));if(x<d){d=x;best=i;}});choose(best,false);},{passive:true});choose(0,false);
  }

  categoryButtons.forEach((button) => button.addEventListener('click', () => selectCategory(button)));
  backButton.addEventListener('click', () => {
    if (currentCategory) {
      addMessage('bot', 'Choose another category', 'You are back at the main categories.');
      showCategories();
    }
  });

  const composer=document.querySelector('.chat-input');composer.replaceChildren();const input=document.createElement('input');input.placeholder='Type a message…';input.setAttribute('aria-label','Chat message');const send=document.createElement('button');send.className='send-icon';send.textContent='➤';send.type='button';composer.append(input,send);const admin=document.createElement('button');admin.type='button';admin.className='back-to-categories';admin.textContent='Telegram Admin Chat';composer.after(admin);admin.onclick=()=>addMessage('bot','Admin chat','Live admin bridge is not connected in this preview.');
  async function sendChat(){const q=input.value.trim();if(!q)return;input.value='';addMessage('user','',q);const lower=q.toLowerCase();const category=categoryButtons.find(b=>b.dataset.choice.toLowerCase()===lower);if(category){selectCategory(category);return;}if(currentItems.some(x=>x.toLowerCase()===lower)){selectSubcategory(currentItems.find(x=>x.toLowerCase()===lower));return;}try{const {rows,live}=await loadCatalogue();const matches=rows.filter(p=>p.product_name.toLowerCase().includes(lower)||p.category.toLowerCase().includes(lower)).slice(0,6);addMessage('bot','Catalogue assistant',matches.length?matches.map(p=>p.product_name+' — '+(p.price==null?'Ask for price':p.price.toLocaleString()+' Ks')).join(' | ')+(live?' (live prices)':' (saved preview prices)'): 'Choose Top-up Games, Special Bundle, Fashion Store or Support. You can also type a product name.');}catch{addMessage('bot','Catalogue assistant','Catalogue unavailable. Please try again.');}}send.onclick=sendChat;input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();sendChat();}});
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
