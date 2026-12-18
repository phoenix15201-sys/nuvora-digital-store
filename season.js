(()=>{
'use strict';
const $=s=>document.querySelector(s),api=window.NUVORA_API;
const base={mode:'original',title:'Nuvora',accent:'#58204a',start:'',end:'',image:''};
function render(root,t,preview=false){
 const day=new Date(Date.now()+23400000).toISOString().slice(0,10);
 if(!t||(!preview&&((t.start&&day<t.start)||(t.end&&day>t.end))))t=base;
 const custom=t.mode==='custom'&&/^assets\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(png|jpe?g|webp|gif)$/i.test(t.image);
 const img=custom?t.image:'assets/nv-season/'+(t.mode==='christmas'?'christmas.webp':'original.jpg');
 root.dataset.look=custom?'custom':t.mode==='christmas'?'christmas':'original';
 root.style.setProperty('--nv-accent',/^#[a-f0-9]{6}$/i.test(t.accent)?t.accent:base.accent);
 root.style.setProperty("--nv-wall",'url("'+img+'")');
 const hero=root.querySelector('.nv-picture');hero.style.backgroundImage='url("'+img+'")';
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
function menu(root){
 root.className='nv-screen';
 root.innerHTML='<div class="nv-box"><header><i></i>NUVORA<button data-go="Shop" aria-label="Open full store">'+icon('Shop')+'</button></header><button data-go="Search">'+icon('Search')+'Search games, apps and more</button><div class="nv-banner"><div class="nv-picture"></div><div class="nv-title"></div></div><button data-go="Wallet">'+icon('Wallet')+'<b>My wallet</b><span>Check balance ›</span></button><h2>Shop by category</h2>'+[['games','Games','MLBB, PUBG, Valorant'],['premium','Premium','Discord, Spotify, YouTube'],['bundle','Bundles','Weekly passes & offers'],['fashion','Fashion','Clothing & accessories']].map(([key,title,hint],i)=>'<button class="nv-row" data-go="'+key+'"><i style="--pos:'+['42.1','55.8','69.6','83.2'][i]+'%"></i><b>'+title+'<small>'+hint+'</small></b><span>›</span></button>').join('')+'<nav>'+['Home','Orders','Wallet','Support'].map(k=>'<button data-go="'+k+'">'+icon(k)+k+'</button>').join('')+'</nav></div>';
 render(root,base);
}
if($('#nv-preview')){menu($('#nv-preview'));window.nvPreview=t=>render($('#nv-preview'),t,true);return}
const home=$('#home'),menuBox=$('#menuOptions'),tools=$('.final-tools'),back=$('#backToCategories');
if(!home||!menuBox||!tools||!back||$('#nv-store'))return;
const categories=[...menuBox.querySelectorAll('[data-category]')];
const root=document.createElement('section');root.id='nv-store';menu(root);document.body.prepend(root);
const ret=document.createElement('button');ret.id='nv-ret';ret.textContent='‹  NUVORA Home';document.body.prepend(ret);
let theme=base;
function show(){document.body.classList.add('nv-front');render(root,theme);window.scrollTo(0,0)}
function leave(){document.body.classList.remove('nv-front')}
ret.onclick=show;
root.onclick=e=>{
 const key=e.target.closest('[data-go]')?.dataset.go;if(!key)return;
 if(key==='Home')return show();
 leave();
 if(key==='Shop'){window.scrollTo(0,0);return}
 const cat=categories.find(b=>b.dataset.category===(key==='Support'?'support':key));
 let target;
 if(cat){if(!back.hidden)back.click();cat.click();target=$('#quickMenuTitle')}
 if(key==='Search'){target=$('#catalogueQuery');target?.focus()}
 if(key==='Wallet'||key==='Orders'){const b=[...tools.querySelectorAll('button')].find(b=>b.textContent.trim()===(key==='Wallet'?'My Balance':'Track order / Chat'));b?.click();target=tools.nextElementSibling||tools}
 requestAnimationFrame(()=>target?.scrollIntoView({block:'center'}));
};
document.addEventListener('click',e=>{if(e.target.closest('a[href="#home"]')||e.target.closest('#backToCategories')){if(e.isTrusted)show()}});
if(!location.hash||location.hash==='#home')show();
async function refresh(){try{if(!api)return;const r=await fetch(api+'?action=nv_theme',{cache:'no-store'});const j=await r.json();if(j.ok&&j.theme){theme=j.theme;render(root,theme)}}catch{/* original artwork remains available offline */}}
setInterval(()=>{if(!document.hidden)render(root,theme)},60000);
refresh();document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
})();
