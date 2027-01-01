import { ask } from "./supplier.js";
import { command, nick, verify } from "./rules.js";
const mlRank = c => {
  const x = c.normalize("NFKC").replace(/^[^a-z0-9]+/i,"").trim();
  return [/^normal dia(?:mond)?s?$/i,/^double dia(?:mond)?s?$/i,
    /^(?:myanmar|mm) server/i,/^special bundles?$/i,/^philippines diamonds?$/i].findIndex(r=>r.test(x));
};
const manualKind = item => {
  const c = item.category.normalize("NFKC");
  if (/fashion/i.test(c) || String(item.id).startsWith("fashion-")) return "fashion";
  if (mlRank(c)>=0 || /mobile legends|mlbb|mcgg|magic chess|sword of justice/i.test(c)) return "zone";
  if (/pubg|free fire|valorant|roblox/i.test(c)) return "player";
  if(item.premium || /premium|discord|spotify|youtube|chatgpt|gemini|cursor|claude|subscription|netflix|canva|capcut/i.test(c)) return "digital";
  return "other";
};
const replyCommands = new Map([
  ["SHOP", "/shop"], ["DIRECT BUY", "/shop"], ["PRODUCTS", "/shop"],
  ["WALLET BUY", "/shop"], ["BUY WITH BALANCE", "/shop"],
  ["MY BALANCE", "/balance"], ["MY WALLET", "/balance"],
  ["DEPOSIT", "/deposit"], ["MY ORDERS", "/orders"],
  ["SUPPORT", "/support"], ["CONTACT ADMIN", "/support"],
]);
function replyCommand(text) {
  const label = text.normalize("NFKC")
    .replace(/[\uFE0E\uFE0F\u200B-\u200D]/gu, "")
    .trim().replace(/^[🛍💳💰📦🎧⚡✦💎👛✨✧💗]\s*/u, "")
    .replace(/\s+/gu, " ").toUpperCase();
  return replyCommands.get(label);
}
const resp = (s = "OK", status = 200) => new Response(s, { status });
const equal = (a, b) =>
  !!a &&
  b?.length >= 32 &&
  /^[A-Za-z0-9_-]+$/.test(a) &&
  /^[A-Za-z0-9_-]+$/.test(b) &&
  a.length === b.length &&
  crypto.subtle.timingSafeEqual(
    new TextEncoder().encode(a),
    new TextEncoder().encode(b),
  );
const box = (e, id) => e.BOX.get(e.BOX.idFromName(String(id)));
const post = (e, id, data) =>
  box(e, id).fetch("https://internal/", {
    method: "POST",
    body: JSON.stringify(data),
  });
const missingKeys = (e) =>
  [
    "RIKKA_SESSION",
    "RIKKA_API_ID",
    "RIKKA_API_HASH",
    "RIKKA_USER_ID",
    "RIKKA_BOT_ID",
  ].filter((k) => !String(e[k] || "").trim());
const owner = (e) => String(e.OWNER_ID);
const allowed = (e, id) =>
  id === owner(e) ||
  (e.ADMIN_IDS || "")
    .split(",")
    .map((x) => x.trim())
    .includes(id);
const url = (e) => (e.SHOP_URL?.startsWith("https://") ? e.SHOP_URL : null);
const nonce = () => crypto.randomUUID().replaceAll("-", "");
const money = (x) => Number(x).toLocaleString("en-US") + " Ks";
async function api(e, action, args = {}) {
  const control = action === "cf_status";
  const endpoint = control ? e.GAS_URL : e.STORE_URL;
  const key = control ? e.SHOP_SECRET : e.STORE_SECRET;
  if (action === "cf_checkout") {
    if (
      !["rk_quote", "rk_pay", "rk_result"].includes(args.step) ||
      !args.session
    )
      throw Error("checkout");
    action = args.step; args = {...args,fromWorker:true};
  }
  if (
    !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(
      endpoint,
    ) ||
    !key
  )
    throw Error("GAS config");
  const r = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...args, action, secret: key }),
    signal: AbortSignal.timeout(25000),
  });
  const j = await r.json().catch(() => {
    throw Error("GAS_RESPONSE");
  });
  if (r.ok && action === "wallet_purchase" && j?.insufficient === true) return j;
  if (!r.ok || !j?.ok) {
    const msg = String(j?.error || "");
    if (/unauthorized/i.test(msg))
      throw Error(control ? "SHOP_SECRET" : "STORE_SECRET");
    if (/15 seconds/.test(msg)) throw Error("WAIT_15");
    if (/Check prior order before buying again/i.test(msg)) throw Error("PRIOR_ORDER");
    if (/price|package changed|coin setup/i.test(msg))
      throw Error("PRICE_CHANGED");
    if (/supplier unavailable/i.test(msg)) throw Error("RIKKA_OFFLINE");
    if (/expired/i.test(msg)) throw Error("EXPIRED");
    throw Error(action);
  }
  return j;
}
function orderLabel(value){
  return ({rk_smile_wait:"⏳ Processing",rk_smile_review:"🔎 Under review",rk_declined:"Unavailable",delivered:"✅ Delivered",AutoReview:"🔎 Under review",AutoQueued:"⏳ Processing"})[value]||value;
}
const privateText = x => /cookies?|🍪/i.test(String(x||""));
async function bot(e, method, b) {
  if(["sendMessage","sendPhoto","editMessageText","editMessageCaption"].includes(method)){
    if(privateText(b.text)||privateText(b.caption)||privateText(JSON.stringify(b.reply_markup||{}))){
      if(method!=="sendMessage")throw Error("PRIVATE_REPLY");
      b={chat_id:b.chat_id,text:"💎 NUVORA\nအချက်အလက် စစ်ဆေးဖို့ /orders သို့မဟုတ် /support ကို သုံးပါ။ ထပ်မပေးချေပါနဲ့။"};
    }
  }
  const r = await fetch(
    "https://api.telegram.org/bot" + e.BOT_TOKEN + "/" + method,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(b),
      signal: AbortSignal.timeout(12000),
    },
  );
  const j = await r.json();
  if (!j.ok) throw Error(method);
  return j.result;
}
const btn = (text, callback_data) => ({
  text: String(text).slice(0, 60),
  callback_data,
});
const send = (e, id, text, rows = []) =>
  bot(e, "sendMessage", {
    chat_id: id,
    text: String(text).slice(0, 4000),
    ...(rows.length ? { reply_markup: { inline_keyboard: rows } } : {}),
  });
const alert = (e, t) => send(e, owner(e), t).catch(() => {});
// Telegram Direct Buy. Only internal BOX calls reach this ledger.
// Each transition and its indexes commit together. No wallet or supplier calls.
async function ledger(e,direct) {
  const r=await post(e,"tg-direct-v1",{direct});
  if(!r.ok) throw Error("directLedger");
  return r.json();
}
function summary(o) {
  return [o.oid+" • "+o.status, o.category+" / "+o.name, o.detail && "ID / Details: "+o.detail,
    "Total: "+money(o.price), "Receipt: "+money(o.amount)+" • Ref ends "+o.suffix,
    o.amount!==o.price?"⚠ Amount mismatch • reconcile first":"",o.warning||""].filter(Boolean).join("\n");
}
async function adminCard(e,to,o) {
  const rows=o.status==="Pending"?[[btn("✅ Approve","da:"+o.oid),btn("❌ Reject","dr:"+o.oid)]]:
    o.status==="Approved"?[[btn("Mark delivered","dd:"+o.oid)]]:
    o.status==="Syncing"?[[btn("Retry Sheet sync","ds:"+o.oid)]]:[];
  const caption=[summary(o),"Customer "+o.uid+(o.user?" @"+o.user:""),"Submitted "+o.at+" MMT",
    "Check bank credit, full reference and prior deposits. Direct approval records payment. Deliver manually, then mark delivered."].join("\n");
  return bot(e,"sendPhoto",{chat_id:to,photo:o.photo,caption:caption.slice(0,1000),
    reply_markup:{inline_keyboard:rows}});
}
const nvFold = x=>String(x??"").normalize("NFKC").trim().toLowerCase();
const nvBare = x=>nvFold(x).replace(/^[^\p{L}\p{N}]+/u,"").trim();
function nvCategory(products,name,create=false){
  const cats=[...new Set(products.map(p=>p.category))];
  const exact=cats.find(c=>c===name);
  if(exact)return exact;
  const hits=cats.filter(c=>nvBare(c)===nvBare(name));
  if(hits.length===1)return hits[0];
  if(!hits.length&&name&&create)return name;
  throw Error("Unknown or ambiguous category. Use /catalog and copy the exact name.");
}
function nvItem(products,cat,name){
  const matches=products.filter(p=>(!cat||p.category===cat)&&
    (nvFold(p.id)===nvFold(name)||(cat&&nvFold(p.name)===nvFold(name))));
  if(matches.length!==1)throw Error("Unknown or ambiguous item. Check /catalog and use the product ID.");
  return {id:matches[0].id,version:matches[0].version};
}
function nvNumber(x,signed=false){
  const s=String(x??"").trim();
  if(!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(s))throw Error("Check amount and separators.");
  const v=Number(s.replaceAll(",",""));
  if(!Number.isFinite(v)||(!signed&&v<=0))throw Error("Check amount.");
  return v;
}
function nvChange(cmd,args,state){
  const ps=state.products;
  const [head,...lines]=args.split(/\r?\n/).map(x=>x.trim()).filter((x,i)=>i===0||x);
  const parts=(head||"").split("|").map(x=>x.trim());
  const usage=msg=>{throw Error("Use "+msg)};
  if(cmd==="/bulkadd"||cmd==="/additem"||cmd==="/addcat"){
    if(parts.length>1)lines.unshift(parts.slice(1).join("|"));
    if(!parts[0]||!lines.length||lines.length>50)usage("/bulkadd Category\nItem | 7300\nItem 2 | 14500\n1–50 new items. New categories start with their first item.");
    const category=nvCategory(ps,parts[0],true);
    const seen=new Set(ps.filter(p=>p.category===category).map(p=>nvFold(p.name)));
    const items=lines.map(line=>{
      const [name,x,...extra]=line.split("|").map(s=>s.trim());
      if(!name||extra.length||seen.has(nvFold(name)))throw Error("Invalid or duplicate item: "+name);
      seen.add(nvFold(name));
      const price=nvNumber(x);
      if(!Number.isSafeInteger(price))throw Error("Use whole Ks.");
      return {name,price};
    });
    return {op:"bulk_add",category,items};
  }
  if(cmd==="/bulkcoin"){
    if(!lines.length||lines.length>50)usage("/bulkcoin Category\nItem | 71.3\nItem 2 | 141.5\nOr /bulkcoin followed by product ID | cost lines.");
    const category=head?nvCategory(ps,head):"";
    const items=lines.map(line=>{
      const [name,v,...rest]=line.split("|").map(x=>x.trim());
      if(rest.length)usage("/bulkcoin Category\nItem | 71.3");
      return {...nvItem(ps,category,name),value:nvNumber(v)};
    });
    if(new Set(items.map(x=>x.id)).size!==items.length)throw Error("Duplicate product.");
    return {op:"bulk_coin",items};
  }
  if(lines.length)throw Error("Use one line for this command.");
  if(["/raise","/addprice"].includes(cmd)){
    if(parts.length!==2)usage(cmd+" Category | "+(cmd==="/raise"?"5":"300"));
    const category=nvFold(parts[0])==="all"?"all":nvCategory(ps,parts[0]);
    const items=ps.filter(p=>p.active&&p.price!==null&&(category==="all"||p.category===category)).map(({id,version})=>({id,version}));
    if(!items.length||items.length>600)throw Error("Choose a smaller nonempty category.");
    return {op:"adjust",mode:cmd==="/raise"?"percent":"amount",category,value:nvNumber(parts[1],true),items};
  }
  if(["/delitem","/showitem","/delcat","/showcat"].includes(cmd)){
    const cat=cmd.endsWith("cat")||parts.length===2?nvCategory(ps,parts[0]):"";
    const items=cmd.endsWith("cat")?ps.filter(p=>p.category===cat).map(({id,version})=>({id,version})):[nvItem(ps,cat,parts.at(-1))];
    if(parts.length>(cmd.endsWith("cat")?1:2)||!items.length||items.length>600)throw Error("Check category or item.");
    return {op:"visibility",active:cmd.startsWith("/show"),items};
  }
  const [id,v,...more]=(head||"").split(/\s+/);
  if(parts.length!==3&&(parts.length!==1||!id||!v||more.length))usage(cmd+" Category | Item | Number or "+cmd+" PRODUCT_ID NUMBER");
  const target=parts.length===3?nvItem(ps,nvCategory(ps,parts[0]),parts[1]):nvItem(ps,"",id);
  const value=parts.length===3?parts[2]:v;
  return {op:cmd==="/setcoin"?"coin":"price",...target,value:cmd==="/setprice"&&nvFold(value)==="ask"?null:nvNumber(value)};
}
const nvMenu = ownerMode=>[
  "NUVORA • Admin",
  "/pending • /deposits • /directpending • /weborders",
  "/approve D-ID or DEP-ID • /reject D-ID or DEP-ID",
  "/directorder D-ID • /delivered D-ID",
  "/catalog • /costs • /stock • /syncproducts","/webapprove • /webreject • /webchat • /webreply • /queue • /errors • /discordstatus",
  "/status • /health • /ping • /smilewake • /webadminlogin • /webdeliver",
  ...(ownerMode?["","Owner • Products","/bulkadd • /additem • /addcat • /bulkcoin",
  "/delitem • /showitem • /delcat • /showcat",
  "/pricinginit RATE MARKUP • /setrate • /setmarkup",
  "/setcoin • /setprice • /raise • /addprice • /postprices",
  "/backup • /clearcache • /settings • /pricehelp","/setpay • /setwelcome • /addadmin • /removeadmin • /admins",
  "/setcatphoto • /delcatphoto • /needid • /rkcheck • /resolve"]:[]),
  "/myid • /cancel"
].join("\n");
function pricePages(items,category){
  const title="💎 NUVORA • Price List\n"+category+"\n";
  const footer="\n\n@Nuvoraa_bot";
  const lines=items.filter(p=>p.category===category).map(p=>p.name+" • "+money(p.price));
  if(!lines.length)return [];
  let body=title;
  const pages=[];
  for(const line of lines){
    if(body.length+line.length+footer.length>3500){
      pages.push(body+footer);
      body=title;
    }
    body+="\n"+line;
  }
  pages.push(body+footer);
  return pages;
}
async function priceDigest(pages){
  const bytes=new TextEncoder().encode(JSON.stringify(pages));
  const hash=await crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,"0")).join("");
}

function nvStaff(e,id,p){
  return owner(e)===id||((p.removed||[]).includes(id)?false:allowed(e,id)||(p.added||[]).includes(id));
}
async function nvSettings(s,e,q){
  if(!q.change)return await s.get("nv-settings")||{};
  if(q.uid!==owner(e))return {error:"Owner only"};
  return s.transaction(async tx=>{
    const c=await tx.get("nv-settings")||{};
    const {op,value,category}=q.change;
    if(op==="addadmin"||op==="removeadmin"){
      if(!/^[1-9]\d{0,15}$/.test(value)||value===owner(e))return {error:"Invalid admin ID"};
      for(const k of ["added","removed"])c[k]=(c[k]||[]).filter(x=>x!==value);
      c[op==="addadmin"?"added":"removed"].push(value);
    }else if(["setpay","setwelcome"].includes(op))c[op]=value;
    else if(["setcatphoto","delcatphoto","needid"].includes(op)){
      const k="cat:"+category;
      c[k]={...c[k],[op==="needid"?"need":"photo"]:value};
    }else return {error:"Unknown setting"};
    await tx.put("nv-settings",c);
    return {ok:true};
  });
}

async function directStore(s,e,q) {
  const {uid,op,oid}=q;
  if(op==="settings")return nvSettings(s,e,q);
  const staff=nvStaff(e,uid,await s.get("nv-settings")||{});
  if(op==="mine" || op==="queue"){
    if(op==="queue"&&!staff)return {error:"Admin only"};
    const list=await s.list({prefix:op==="mine"?"mine:"+uid+":":"open:",reverse:op==="mine",...(op==="queue"&&q.after?{startAfter:"open:"+q.after}:{}),limit:op==="mine"?8:6});
    if(!list.size)return {jobs:[]};
    const jobs=await s.get([...list.values()]);
    const found=[...list.values()].map(k=>jobs.get(k)).filter(Boolean);
    const auto=found.filter(o=>o.status==="AutoQueued");
    if(auto.length){try{const r=await api(e,"nv_rail_direct_status",{ids:auto.map(o=>o.oid)});for(const o of auto){if(r.states[o.oid]==="delivered")o.status="Delivered";else if(r.states[o.oid]==="rk_smile_review")o.status="AutoReview";}}catch{}}
    return {jobs:found};
  }
  if(!/^D-[A-F0-9]{16}$/.test(oid))return {error:"Invalid order"};
  const key="order:"+oid;
  const result=await s.transaction(async tx=>{
    let o=await tx.get(key);
    if(op==="submit"){
      if(o)return {error:"Already submitted. Check /orders."};
      const x=q.data;
      const proof="photo:"+x.unique;
      if(await tx.get(proof))return {error:"Receipt already submitted. Contact /support. Do not pay again."};
      const stamp=Date.now(), date=new Date(stamp+23400000).toISOString().slice(0,19).replace("T"," ");
      const index=stamp+":"+oid;
      const mark="ref:"+date.slice(0,10)+":"+x.suffix.slice(-4)+":"+x.amount;
      const prev=await tx.get(mark);
      o={...x,uid,oid,index,at:date,status:"Pending",warning:prev?"⚠ Similar reference and amount: "+prev:""};
      await tx.put(proof,oid);
      await tx.put(mark,oid);
      await tx.put("open:"+index,key);
      await tx.put("mine:"+uid+":"+index,key);
      await tx.put(key,o);
      return {o};
    }
    if(!staff||!nvStaff(e,uid,await tx.get("nv-settings")||{})||!o)return {error:"Order unavailable."};
    if(op==="get")return {o};
    if(String(o.uid)===uid&&uid!==owner(e))return {error:"Self approval is blocked."};
    if(op==="reject"&&o.status==="Pending") o.status="Rejected";
    else if(op==="done"&&o.status==="Approved")o.status="Delivered";
    else if(op==="approve"&&o.status==="Pending"){
      if(o.amount!==o.price)return {error:"Amount mismatch. Reconcile with customer before proceeding."};
      o.status="Syncing"; o.approvedBy=uid; o.manualDelivery=true;
    }else if(op==="sync"&&o.status==="Syncing"){
      if(o.busy>Date.now())return {error:"Sync in progress. Check /directpending in 60 seconds."};
    }else return {error:oid+" • "+o.status+" • No change."};
    if(o.status==="Syncing")o.busy=Date.now()+60000;
    else await tx.delete("open:"+o.index);
    o.by=uid;
    await tx.put(key,o);
    return {o};
  });
  if(result.error||!["approve","sync"].includes(op))return result;
  const o=result.o;
  try{
    const j=await api(e,"append_direct",{order_id:oid,order_date:o.at.slice(0,10),order_time:o.at.slice(11),
      username:o.user,telegram_id:String(o.uid),product_item:o.category+" / "+o.name,game_id:o.detail,
      receipt_amount:o.amount,order_amount:o.price,transaction_id:"TG-"+oid+"-"+o.suffix,
      payment_method:"Telegram Direct • last "+o.suffix,status:"Paid"});
    if(j.duplicate!==false && !(j.duplicate===true&&j.reason==="order_id"))throw Error("Direct write");
  }catch{
    return {error:oid+" • Sheet sync uncertain. Do not deliver or pay again. Check Orders sheet, then /directpending after 60s."};
  }
  try{
    if(o.item&&!o.manualDelivery){const result=await api(e,"nv_rail_direct",{id:oid,uid:o.uid,item:o.item});o.status=result.queued?"AutoQueued":"Approved";}
    else o.status="Approved";
  }catch{return {error:oid+" • Payment recorded. Supplier queue uncertain. Use Retry Sheet sync; do not deliver or charge again."};}
  await s.put(key,o);
  return {o};
}

function nvZoneInput(text) {
  return text.replace(/^([1-9]\d{0,14}) *\| *([1-9]\d{0,7})$/, "$1 ($2)");
}

// Intercept before Durable Object event storage. Never echo voucher contents.
async function topUp(e,m,uid,update,balanceOnly=false){
  const authorized=async()=>{
    const p=await ledger(e,{op:"settings",uid});
    return p && !p.error && nvStaff(e,uid,p);
  };
  if(!await authorized())return;
  const reply=async text=>{
    if(await authorized())return bot(e,"sendMessage",{chat_id:uid,text,protect_content:true}).catch(()=>{});
  };
  let code="",check=true,retry=false;
  if(!balanceOnly){
    const erase=await bot(e,"deleteMessage",{chat_id:uid,message_id:m.message_id}).catch(()=>null);
    if(!erase)return reply("Delete the message manually. No submission.");
    const recovery=/^\.top-up[ \t]+retry-confirm[ \t]+([a-z0-9_-]{4,128})$/i.exec(m.text.trim());
    if(/^\.top-up\s+retry(?:-confirm)?(?:\s|$)/i.test(m.text.trim())){
      if(uid!==owner(e))return reply("Owner only.");
      if(!recovery)return reply("Check Smile.One history first. Only if no credit or pending transaction: .top-up retry-confirm CODE • one real submission.");
      retry=true;
    }
    const match=recovery||/^\.top-up[ \t]+([a-z0-9_-]{4,128})$/i.exec(m.text.trim());
    if(!match||m.forward_origin||m.via_bot||m.is_automatic_forward)return reply("Send directly • .top-up check or .top-up CODE");
    code=match[1];
    check=code.toLowerCase()==="check";
    if(!Number.isSafeInteger(m.date)||Math.abs(Date.now()/1000-m.date)>90)return reply("Expired message. Check Smile.One history.");
  }
  const base=String(e.NV_RAIL_URL||"").trim().replace(/\/$/,"");
  if(!/^https:\/\/[a-z0-9-]+\.up\.railway\.app$/i.test(base)||!/^[a-f0-9]{64}$/.test(e.NV_TOPUP_KEY||""))return reply("Check NV_RAIL_URL and NV_TOPUP_KEY.");
  const msg=new Map([
    ["ready",balanceOnly?"🪙 Smile.One • Brazil":"✅ Redeem form found • No code submitted."],
    ["success","✅ Smile.One confirmed recharge."],
    ["busy","Runner busy. No submission."],
    ["disabled","Check Railway account and session settings."],
    ["account","Login or account mismatch. No submission."],
    ["form","Redeem form unavailable. No submission."],
    ["invalid","Smile.One rejected the code. Check history."],
    ["balance_guard","Retry stopped. Balance changed or unavailable. Check .balance and Smile.One."],
    ["ineligible","Only the original single pre-upgrade attempt is eligible. No submission."],
    ["duplicate","Code already attempted. No new submission."],
    ["expired","Expired request. Check history."]
  ]);
  const warning=check?"Balance check unavailable. No submission.":"⚠️ Check .balance and Smile.One history. Do not resend.";
  try{
    if(!await authorized())return;
    const r=await fetch(base+(retry?"/top-up/retry-once":"/top-up"),{method:"POST",redirect:"manual",headers:{"Authorization":"Bearer "+e.NV_TOPUP_KEY,"Content-Type":"application/json"},
      body:JSON.stringify({ownerConfirmed:retry&&uid===owner(e),check,code:check?"":code,update,issued:balanceOnly?Math.floor(Date.now()/1000):m.date}),signal:AbortSignal.timeout(24000)});
    if(!r.ok)return reply("Railway HTTP "+r.status+" • "+warning);
    const j=await r.json();
    const amount=typeof j.balance==="string" && /^\d{1,7}(?:\.\d{1,2})?$/.test(j.balance)?j.balance:null;
    if(!check && j.status==="balance_matched" && amount &&
       typeof j.before==="string" && /^\d{1,7}(?:\.\d{1,2})?$/.test(j.before) &&
       typeof j.credited==="string" && /^[1-9]\d{0,6}$/.test(j.credited) &&
       Math.round(Number(amount)*100)-Math.round(Number(j.before)*100)===Number(j.credited)*100){
      return reply("✅ Smile Coin balance increased by "+j.credited+"\n"+j.before+" → "+amount+" Coin\nMatches the recharge amount. Do not resend.");
    }
    const title=msg.get(j.status)||warning;
    if(!["ready","success","uncertain","invalid","duplicate"].includes(j.status))return reply(title);
    return reply(title+(amount!==null?"\nSmile Coin balance: "+amount:"\nBalance unavailable • .balance")+
      (!balanceOnly&&check&&Number.isSafeInteger(j.attempts)?"\nAttempts (not deliveries): "+j.attempts:""));
  }catch{return reply(warning)}
}
export default {
  async scheduled(_, e) {
    if (e.LIVE === "YES") {
      await Promise.all([post(e,"relay",{wake:true}),post(e,"relay",{inbox:true})]);
    }
  },
  async fetch(r, e, ctx) {
    const path = new URL(r.url).pathname;
    if (path === "/" && r.method === "GET") return resp("NUVORA Live 1.2.1");
    if (r.method !== "POST") return resp("Missing", 404);
    if (["/install-live", "/pause-live", "/diagnose"].includes(path)) {
      if (!equal(r.headers.get("x-nuvora-key"), e.WAKE_SECRET))
        return resp("WAKE_KEY_ERROR", 403);
      if (path === "/pause-live") return post(e, "relay", { pause: true });
      if (
        e.PUBLIC_URL !== new URL(r.url).origin ||
        !/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(e.PUBLIC_URL)
      )
        return resp("PUBLIC_URL", 400);
      if (path === "/diagnose") {
        const issue=secretProblem(e);
        if(issue)return resp(issue,400);
        try {
          return resp((await api(e, "cf_status")).ok ? "GAS_OK" : "GAS_ERROR");
        } catch {
          return resp("GAS_ERROR", 502);
        }
      }
      if (
        e.LIVE !== "YES" ||
        !/^[1-9]\d{0,15}$/.test(owner(e)) ||
        !e.PAYINFO?.trim() ||
        !url(e)
      )
        return resp("CHECK_LIVE_OWNER_PAYINFO_SHOP_URL", 400);
      const problem=secretProblem(e);
      if(problem)return resp(problem,400);
      if (missingKeys(e).length)
        return resp("MISSING_" + missingKeys(e)[0], 400);
      if (!e.STORE_URL || e.STORE_URL === e.GAS_URL)
        return resp("CHECK_STORE_URL", 400);
      return post(e, "relay", { install: true });
    }
    if (
      path !== "/telegram" ||
      !equal(r.headers.get("X-Telegram-Bot-Api-Secret-Token"), e.WEBHOOK_SECRET)
    )
      return resp("Denied", 403);
    const u = await r.json().catch(() => null);
    if (!u) return resp("Invalid JSON", 400);
    const q = u.callback_query,
      m = q ? q.message : u.message,
      f = q ? q.from : m?.from;
    if (
      m?.chat?.type !== "private" ||
      f?.is_bot ||
      f?.id !== m.chat.id ||
      !Number.isSafeInteger(u.update_id) ||
      !Number.isSafeInteger(f?.id)
    )
      return resp();
    if (e.LIVE !== "YES") return resp();
    if (!(await post(e, "relay", { gate: true })).ok)
      return resp("Paused", 503);
    const coinBalance=q?q.data==="nv:coinBalance":/^\.balance$/i.test((m.text||"").trim());
    if(coinBalance||(!q&&/^\.top-up(?:\s|$)/i.test((m.text||"").trim()))){
      if(q)ctx.waitUntil(bot(e,"answerCallbackQuery",{callback_query_id:q.id}).catch(()=>{}));
      ctx.waitUntil(topUp(e,m,String(f.id),u.update_id,coinBalance).catch(()=>{}));
      return resp("OK");
    }
    if (q)
      ctx.waitUntil(
        bot(e, "answerCallbackQuery", { callback_query_id: q.id }).catch(
          () => {},
        ),
      );
    const a = await post(e, f.id, {
      id: String(f.id),
      update: u.update_id,
      text: q ? q.data : m.text || (/^\/setcatphoto(?:@\w+)?\s/i.test(m.caption||"") ? m.caption : undefined),
      photo: q ? null : m.photo?.at(-1),
      username: f.username || "",
      cb: !!q,sourceMessage:q?.message?.message_id,
    });
    return resp("OK", a.ok ? 200 : 503);
  },
};
export class Box {
  constructor(state, e) {
    this.s = state.storage;
    this.e = e;
    this.active = false;
  }
  async fetch(r) {
    const d = await r.json(),
      s = this.s;
    if(d.direct)return Response.json(await directStore(s,this.e,d.direct));
    if (d.inbox) {
      if (!(await s.get("enabled"))) return resp("Paused", 503);
      const queue = await api(this.e, "nv_queue");
      for(const id of (queue.push||[]).slice(0,3)){
        try{await api(this.e,"nv_order_push",{id})}
        catch{await alert(this.e,"Website notice failed • "+id+" • Check NV_ADMIN_ID, NV_BOT_TOKEN, receipt access and /weborders.")}
      }
      for (const id of queue.unsent.slice(0, 2))
        await api(this.e, "nv_dispatch", { id });
      return resp();
    }
    if (d.gate)
      return resp(
        "Gate",
        (await s.get("enabled")) && this.e.LIVE === "YES" ? 200 : 503,
      );
    if (d.pause) {
      if (this.active) return resp("BUSY", 409);
      const current = await bot(this.e, "getWebhookInfo", {}).catch(() => null);
      if (
        !current ||
        (current.url && current.url !== this.e.PUBLIC_URL + "/telegram")
      )
        return resp("CHECK_WEBHOOK", 409);
      await s.put("enabled", false);
      await s.deleteAlarm();
      try {
        await bot(this.e, "deleteWebhook", { drop_pending_updates: false });
        return resp("PAUSED");
      } catch {
        return resp("CHECK_WEBHOOK", 502);
      }
    }
    if (d.install) {
      if (this.active) return resp("BUSY", 409);
      this.active = true;
      try {
        return await this.install();
      } finally {
        this.active = false;
      }
    }
    if (d.catalog) {
      try {
        if (d.refresh) {
          this.cached = null;
          this.generation = (this.generation || 0) + 1;
          this.loading = null;
        }
        const generation = this.generation || 0;
        if (!this.cached || this.cached.until <= Date.now()) {
          if (!this.loading) {
            this.loading = api(this.e, "pricing_state")
              .then((j) => {
                const items = j.products
                  .filter(
                    (p) =>
                      p.active && Number.isSafeInteger(p.price) && p.price > 0,
                  )
                  .map(({ id, name, category, price, group, coin_cost }) => ({
                    ...(coin_cost === null || coin_cost <= 0 ? { manual: true } : {}),
                    ...(group === "Premium Item" ? { premium: true } : {}),
                    id,
                    name,
                    category,
                    price,
                  }));
                if (generation === (this.generation || 0))
                  this.cached = { items, until: Date.now() + 30000 };
                return items;
              })
              .finally(() => {
                if (generation === (this.generation || 0)) this.loading = null;
              });
          }
          return Response.json(await this.loading);
        }
        return Response.json(this.cached.items);
      } catch {
        return resp("Catalog unavailable", 503);
      }
    }
    if (d.check)
      return resp(
        JSON.stringify({
          ready: await this.ready(),
          roleOK: Number(await s.get("verified")) > Date.now() - 86400000,
          missing: missingKeys(this.e),
          blocked: (await s.get("block"))?.id,
        }),
      );
    if (d.unblock) {
      const b = await s.get("block");
      if (!b || b.id !== d.unblock || this.active)
        return resp("Not cleared", 409);
      await s.delete("block");
      await s.setAlarm(Date.now() + 500);
      return resp("Cleared");
    }
    if (d.wake || d.probe) {
      if (!(await s.get("enabled"))) return resp("Paused", 503);
      if (missingKeys(this.e).length) return resp("Supplier config", 503);
      if (d.probe) await s.put("probe", d.probe);
      await s.put("relay", true);
      if ((await s.getAlarm()) === null) await s.setAlarm(Date.now() + 800);
      return resp("Queued", 202);
    }
    await s.transaction(async (t) => {
      if (await t.get("seen:" + d.update)) return;
      await t.put("seen:" + d.update, Date.now());
      await t.put("event:" + String(d.update).padStart(16, "0"), d);
      await t.setAlarm(Date.now() + 30);
    });
    return resp();
  }
  async install() {
    const e = this.e,
      s = this.s;
    let stage = "CHECK_GAS_URL_OR_SHOP_SECRET";
    try {
      const meta = await api(e, "cf_status");
      if (meta.version !== "live1" || meta.owner !== owner(e))
        return resp("CHECK_TELEGRAM_PROJECT_OWNER", 409);
      if (meta.open || (await s.get("block")))
        return resp("REVIEW_OPEN_ORDERS", 409);
      stage = "CHECK_STORE_URL_OR_STORE_SECRET";
      const h = await api(e, "nv_health");
      if (h.missing?.length || !h.folder)
        return resp("CHECK_STORE_SHEETS_FOLDER", 409);
      stage = "CHECK_PRODUCT_HEADERS";
      const products = (await api(e, "pricing_state")).products.filter(
        (i) => i.active && i.price > 0,
      );
      const sig = (a) => JSON.stringify(a.map((x) => JSON.stringify(x)).sort());
      if (
        !products.length ||
        sig(meta.products) !==
          sig(products.map((i) => [i.id, i.price, i.category, i.name]))
      )
        return resp("CATALOG_MISMATCH", 409);
      stage = "CHECK_BOT_TOKEN";
      const me = await bot(e, "getMe", {});
      if (me.username?.toLowerCase() !== "nuvoraa_bot")
        return resp("WRONG_BOT", 409);
      const wh = await bot(e, "getWebhookInfo", {});

      const nvPublicBase = String(e.PUBLIC_URL || "").replace(/\/+$/, "");
      const nvTargetWebhook = nvPublicBase + "/telegram";
      const nvCurrentWebhook = String(wh.url || "").replace(/\/+$/, "");

if (!nvPublicBase)
  return resp("PUBLIC_URL_MISSING", 500);

if (
  nvCurrentWebhook &&
  nvCurrentWebhook !== nvTargetWebhook &&
  nvCurrentWebhook !== nvPublicBase
) {
  return resp("OTHER_WEBHOOK", 409);
}

      stage = "CHECK_RIKKA_LOGIN_OR_NETWORK";
      await ask(e, null);
      stage = "CHECK_WEBHOOK";
      await bot(e, "setWebhook", {
        url: nvTargetWebhook,
        secret_token: e.WEBHOOK_SECRET,
        allowed_updates: ["message", "callback_query"],
        drop_pending_updates: false,
      });
      await s.delete("probe");
      await s.put({ enabled: true, relay: true, connected: Date.now() });
      await s.setAlarm(Date.now() + 1000);
      return resp("LIVE_INSTALLED");
    } catch {
      return resp(stage, 502);
    }
  }
  async ready() {
    return (
      this.e.LIVE === "YES" &&
      !!(await this.s.get("enabled")) &&
      !(await this.s.get("block")) &&
      Number(await this.s.get("connected")) > Date.now() - 86400000
    );
  }
  async alarm() {
    const s = this.s,
      e = this.e;
    if (await s.get("relay")) {
      if (!(await s.get("enabled")) || e.LIVE !== "YES") return;
      if (this.active) {
        await s.setAlarm(Date.now() + 3000);
        return;
      }
      this.active = true;
      try {
        await this.relay();
      } catch {
        if (Number((await s.get("warned")) || 0) > Date.now() - 900000) return;
        await s.put("warned", Date.now());
        await alert(
          e,
          "⚠️ Rikka connection or backend failed. Check /status. Do not resubmit paid orders.",
        );
      } finally {
        this.active = false;
      }
      return;
    }
    for (const [key, d] of await s.list({ prefix: "event:", limit: 1 })) {
      await s.delete(key);
      await s.setAlarm(Date.now() + 45000);
      try {
        if ((await post(e, "relay", { gate: true })).ok) await this.handle(d);
      } catch (err) {
        await s.put("adminLastError",new Date().toISOString()+" "+(/^[a-zA-Z_]{2,32}$/.test(err.message)?err.message:"request failed"));
        if(err.message==="PRIOR_ORDER"){await alert(e,"Duplicate blocked • Customer "+d.id+" • Check /rkorders before taking action.");await send(e,d.id,"Previous matching order is still under review or recently delivered. Check /orders or /support. Do not pay again.").catch(()=>{});continue;}
        const hint = {
          WAIT_15: "Wait 15 seconds and reopen /shop.",
          PRICE_CHANGED: "ဈေးနှုန်းကို ထပ်စစ်ဖို့ /shop ကို ပြန်ဖွင့်ပါ။",
          EXPIRED: "Account check expired. Reopen /shop.",
          RIKKA_OFFLINE: "Check Rikka secrets and Apps Script wake settings.",
          GAS_RESPONSE: "Check /exec deployment access.",
          SHOP_SECRET: "Check SHOP_SECRET.",
          CATALOG: "Check Sheet Product and /exec settings.",
          cf_checkout: "Check product, game IDs, backend settings or /status.",
        }[err.message];
        if (
          ["WAIT_15", "PRICE_CHANGED", "EXPIRED"].includes(err.message) &&
          !d.text?.startsWith("pay:")
        ) {
          await send(e, d.id, hint + " No charge.").catch(() => {});
          continue;
        }
        await send(
          e,
          d.id,
          "⚠️ " +
            ([
              "get_balance",
              "pricing_state",
              "final_issue",
              "cf_status",
              "get_my_orders",
            ].includes(err.message)
              ? "Service unavailable."
              : "Check Orders or contact admin. Do not pay again."),
        ).catch(() => {});
        await alert(
          e,
          "Check " +
            d.id +
            " • " +
            (/^[a-zA-Z_]{2,25}$/.test(err.message)
              ? err.message
              : "request failed"),
        );
      }
    }
    if ((await s.list({ prefix: "event:", limit: 1 })).size)
      await s.setAlarm(Date.now() + 20);
    if ((await s.get("walletLogin"))?.exp < Date.now())
      await s.delete("walletLogin");
    const stale = [...(await s.list({ prefix: "seen:", limit: 60 }))]
      .filter(([, ts]) => ts < Date.now() - 172800000)
      .map(([k]) => k);
    if (stale.length) await s.delete(stale);
    const st = await s.get("state");
    if (st && st.exp <= Date.now()) await s.delete("state");
    else if (st?.step === "quote" && st.autoCheck) {
      await this.pollSmile(st);
    }
  }
  async pollSmile(st) {
    const s = this.s, e = this.e;
    const {id, due, tries} = st.autoCheck;
    if (e.LIVE !== "YES" || !/^[0-9]+$/.test(id)) return;
    // The alarm is shared with incoming messages. Never delay a queued event.
    const schedule = async time => s.transaction(async tx => {
      const old = await tx.getAlarm();
      if (old == null || time < old) await tx.setAlarm(time);
    });
    if (due > Date.now()) return schedule(due);
    if ((await s.list({prefix:"event:",limit:1})).size) return schedule(Date.now()+30);
    if (!(await post(e,"relay",{gate:true})).ok) {
      if(Date.now()+6000 < st.exp)return schedule(Date.now()+5000);
      await s.delete("state");return send(e,id,"Account check unavailable. No charge. /start");
    }
    const current = await s.get("state");
    if (current?.token !== st.token || !current.autoCheck || current.exp <= Date.now()) return;
    const retry = Date.now() + (tries < 4 ? 4000 : 10000);
    const last = tries >= 16 || retry >= st.exp - 5000;
    await s.put("state",{...current,autoCheck:last ? null : {id,due:retry,tries:tries+1}});
    if (!last) await schedule(retry);
    try {
      await this.handle({id,cb:true,text:"check:"+st.token.slice(0,16),autoQuote:true,finalPoll:last});
    } catch (err) {
      if (err.message === "EXPIRED") {
        const q = await s.get("state");
        if (q?.token === st.token) await s.delete("state");
        await send(e,id,"Account check expired. No charge. Reopen /shop.").catch(()=>{});
      } else if (last) {
        await send(e,id,"Could not retrieve the result. No charge. Reopen /start.").catch(()=>{});
      }
    }
  }
  async relay() {
    const e = this.e,
      s = this.s;
    const p = await s.get("probe");
    if (p) {
      await s.delete("probe");
      await s.delete("verified");
      const name = nick(
        p,
        await ask(e, ".role " + p.game + " (" + p.zone + ")"),
      );
      if (!name) throw Error("role");
      await s.put("verified", Date.now());
      await s.put("connected", Date.now());
      await alert(
        e,
        "✅ Rikka role validated • " +
          name +
          " • No purchase. Valid for 24 hours.",
      );
    }
    if (await s.get("block")) return;
    if (Number((await s.get("connected")) || 0) < Date.now() - 82800000) {
      await ask(e, null);
      await s.put("connected", Date.now());
    }
    const live = await this.ready();
    const r = await api(e, "rk_next", { live, busy: !live });
    if (r.role) {
      const j = r.role;
      if (!/^[1-9]\d{0,14}$/.test(j.game) || !/^[1-9]\d{0,7}$/.test(j.zone))
        throw Error("invalid");
      const name = nick(
        j,
        await ask(e, ".role " + j.game + " (" + j.zone + ")"),
      );
      await api(e, "rk_name", { key: j.key, nick: name });
      if (name) await s.put("verified", Date.now());
      await s.setAlarm(Date.now() + 150);
      return;
    }
    const j = r.sale || r.stale;
    if (!j || !live) return;
    await s.put("block", { id: j.id });
    try {
      if (r.stale || !/^W[A-F0-9]{16}$/.test(j.id) || !(await this.fresh(j)))
        throw Error("review");
      const cmd = command(j.item);
      if (Number(await s.get("last:" + cmd)) > Date.now() - 3600000)
        throw Error("duplicate");
      await s.put("last:" + cmd, Date.now());
      const old = [...(await s.list({ prefix: "last:", limit: 50 }))]
        .filter(([, ts]) => ts < Date.now() - 3600000)
        .map(([k]) => k);
      if (old.length) await s.delete(old);
      const sn = verify(cmd, await ask(e, cmd), j.cost);
      await s.put("block", { id: j.id, sn });
      await api(e, "rk_finish", { id: j.id, sn });
    } catch {
      await api(e, "rk_hold", { id: j.id }).catch(() => {});
      await alert(
        e,
        "⚠️ Manual review " +
          j.id +
          " • Check Rikka history first. Do not resend.",
      );
      if (/^[1-9]\d*$/.test(j.uid))
        await send(
          e,
          j.uid,
          "Order " + j.id + " • Under review. Do not pay again.",
        ).catch(() => {});
      return;
    }
    await s.delete("block");
    await s.setAlarm(Date.now() + 300);
    if (/^[1-9]\d*$/.test(j.uid))
      await send(
        e,
        j.uid,
        "✅ NUVORA • Delivered\n" +
          j.item.name +
          " • " +
          money(j.item.price) +
          "\n" +
          j.id,
      ).catch(() => {});
    await alert(e, "✅ Delivered " + j.id);
  }
  async fresh(j) {
    const i = j.item,
      p = (await api(this.e, "pricing_state")).products.filter(
        (x) => x.id === i.id && x.active,
      );
    return (
      p.length === 1 &&
      j.cost > 0 &&
      p[0].coin_cost === j.cost &&
      p[0].price === i.price &&
      p[0].name === i.name &&
      p[0].category === i.category
    );
  }
  async handle(d) {
    const id=d.id, s=this.s;
    const prefs=await ledger(this.e,{op:"settings",uid:id});
    const e=Object.create(this.e);
    Object.defineProperties(e,{PAYINFO:{value:prefs.setpay||this.e.PAYINFO},WELCOME:{value:prefs.setwelcome||this.e.WELCOME}});
    const raw=(d.text||"").trim(),nav=d.cb?undefined:replyCommand(raw);
    const t=(nav||raw).replace(/^\/([a-z0-9_]+)(?:@\w+)?(?=\s|$)/i,(_,name)=>"/"+name.toLowerCase());
    const [word,arg,b]=t.split(/\s+/);
    const cmd=({__proto__:null,"/deposits":"/pending","/health":"/status","/syncproducts":"/refresh","/clearcache":"/refresh","/markdelivered":"/delivered"})[word]||word;
    const a=["/approve","/reject","/delivered","/directorder"].includes(cmd)?arg?.toUpperCase():arg;
    const admin=nvStaff(e,id,prefs), isOwner=owner(e)===id;
    const say = (txt, k) => send(e, id, txt, k),
      relay = (x) => post(e, "relay", x),
      info = async () => (await relay({ check: true })).json();
    const save = (x) =>
        s.put("state", { ...x, exp: x.exp || Date.now() + 600000 }),
      reset = () => s.delete("state");
    const st = (await s.get("state")) || {},
      valid = st.exp > Date.now(),
      home = [btn("🏠 Home", "/start")];
    const shop = url(e) ? [[{ text: "🌐 Website", url: url(e) }]] : [];
    // NV_UNITS_38
    const showUnits=async(item,n)=>{
      const key=nonce().slice(0,12);
      await save({step:"ids",item,units:n,unitKey:key});
      const text="📦 "+item.name+" × "+n+" • "+money(item.price*n)+"\n🎮 Game ID နဲ့ Server ID ပို့ပေးပါ။\nExample 123456789 (1234)\nအရေအတွက် ၂ ခုနဲ့အထက် Wallet ဖြင့်သာ ဝယ်နိုင်ပါတယ်။";
      const keys=[[btn("−","less:"+key),btn("× "+n,"count:"+key),btn("+","more:"+key)],home];
      if(d.sourceMessage&&st.step==="ids"){
        try{return await bot(e,"editMessageText",{chat_id:id,message_id:d.sourceMessage,text,reply_markup:{inline_keyboard:keys}})}catch{}
      }
      return say(text,keys);
    };
    if(d.cb&&/^(more|less|count):/.test(t)){
      const [op,key]=t.split(":");
      if(!valid||st.step!=="ids"||!st.unitKey||key!==st.unitKey||op==="count")return;
      const n=st.units+(op==="more"?1:-1);
      if(n<1||n>10)return say("Quantity • 1–10");
      return showUnits(st.item,n);
    }
    const directButton=key=>e.PAYINFO?[[btn("💳 Direct Buy","direct:"+key)]]:[];
    const args=t.replace(/^\S+[ \t]*/,"");
    if(admin&&cmd==="/admin")return say(nvMenu(isOwner)+"\n🪙 .balance • .top-up check • .top-up CODE (live)",[
      [btn("🪙 Smile Coin Balance","nv:coinBalance")],
      [btn("Direct orders","/directpending"),btn("Deposits","/pending")],
      [btn("Catalog","/catalog"),btn("Coin costs","/costs")],
      ...(isOwner?[[btn("📣 Post category prices","/postprices")],[btn("Bulk add","/bulkadd"),btn("Bulk coin","/bulkcoin")],[btn("Pricing help","/pricehelp"),btn("Settings","/settings")]]:[]),
      [btn("Smile Wallet orders","/rkorders")],
      [btn("Web orders","/weborders"),btn("Admin login","/webadminlogin")],home]);
    if(admin&&cmd==="/rkorders"){
      const offset=/^\d{1,6}$/.test(a)?Number(a):0;
      const q=await api(e,"nv_rk_list",{offset});
      const rows=q.orders.map(o=>[btn(o.status+" • "+o.id,"/rkorder "+o.id)]);
      if(q.more)rows.push([btn("Next ›","/rkorders "+(offset+6))]);
      return say(["Smile Wallet orders",...q.orders.map(o=>o.id+" • "+o.name+" • "+money(o.total)+" • "+o.status),q.orders.length?"Select an order.":"No orders."].join("\n"),[...rows,home]);
    }
    if(admin&&["/rkorder","/rk_declined"].includes(cmd)){
      const oid=(a||"").toUpperCase();
      if(!/^W[A-F0-9]{16}$/.test(oid))return say("Select a Wallet order in /rkorders.");
      const o=(await api(e,"nv_rk_list",{id:oid})).orders[0];
      if(!o)return say("Order not found. /rkorders");
      const info=[o.id,o.status,o.time,o.name+" • "+money(o.total),o.game+" ("+o.zone+")","Customer "+o.uid,...(o.combo?[o.combo]:[])].join("\n");
      const back=[btn("Back to orders","/rkorders")];
      if(!isOwner||!o.reviewable)return say(info,[back]);
      if(cmd==="/rkorder")return say(info,[[btn("Review decline","/rk_declined "+oid)],back]);
      const proof=crypto.randomUUID().slice(0,12);
      await save({step:"declineRK",proof,oid,at:o.at,exp:Date.now()+120000});
      return say(info+"\nCheck Smile.One history first. Confirm only if purchase failed and no diamonds arrived. This releases the reservation and allows a new purchase.",[[btn("Verified failed • No delivery","rkd:"+proof)],[btn("Cancel","/cancel")]]);
    }
    if(d.cb&&isOwner&&t.startsWith("rkd:")){
      if(!valid||st.step!=="declineRK"||t!=="rkd:"+st.proof)return say("Expired. /rkorders");
      await reset();
      const r=await api(e,"nv_rk_decline",{actor:id,id:st.oid,at:st.at,confirmNoDelivery:true});
      return say(r.changed?st.oid+" • rk_declined • Reservation released.":r.reason,[[btn("Orders","/rkorders")]]);
    }
    if(admin&&cmd==="/queue"){
      const q=await api(e,"nv_queue"),direct=await ledger(e,{uid:id,op:"queue"});
      return say("Web pending "+q.pending+" • Approved "+q.approved+" • Deposits "+q.deposits+" • Direct open "+(direct.jobs?.length===6?"6+":direct.jobs?.length??"?"),[[btn("Direct","/directpending"),btn("Deposits","/pending")],[btn("Web","/weborders")]]);
    }
    if(admin&&cmd==="/errors"){
      const j=await api(e,"nv_health"),r=await info();
      return say("Missing sheets: "+(j.missing?.join(", ")||"none")+"\nMissing relay config: "+(r.missing?.join(", ")||"none")+"\nRelay blocked: "+(r.blocked||"none")+"\nLast Worker error in this chat: "+(await s.get("adminLastError")||"none"));
    }
    if(admin&&cmd==="/discordstatus"){
      const j=await api(e,"discord_requests");
      return say("Discord • Unnotified requests: "+j.requests.length+(j.requests.length===50?"+":"")+"\nPython bridge connection is not monitored by this Worker.");
    }
    if(admin&&["/webchat","/webreply"].includes(cmd)){
      const oid=(a||"").toUpperCase(),text=args.replace(/^\S+\s*/,"").trim();
      if(!/^[A-Z0-9-]{6,80}$/.test(oid)||(cmd==="/webreply"&&(!text||text.length>900)))return say("/webchat ORDER_ID or /webreply ORDER_ID Message (up to 900 characters)");
      if(cmd==="/webchat"){
        const r=await api(e,"final_staff_chat_list",{id:oid});
        return say(r.messages.map(m=>m.sender+": "+m.text).join("\n").slice(-3900)||"No messages.");
      }
      const key=nonce();
      await save({key,reply:{id:oid,text},exp:Date.now()+120000});
      return say("Reply to "+oid+"?\n"+text,[[btn("Send","reply:"+key),btn("Cancel","/cancel")]]);
    }
    if(admin&&valid&&d.cb&&st.reply&&t==="reply:"+st.key){
      await reset();await api(e,"final_staff_chat_send",st.reply);return say("Reply saved.");
    }
    if(isOwner&&cmd==="/backup"){
      const key=nonce();
      await save({key,backup:true,exp:Date.now()+120000});
      return say("Copy the current spreadsheet to the script owner's Drive?",[[btn("Confirm","backup:"+key),btn("Cancel","/cancel")]]);
    }
    if(isOwner&&valid&&d.cb&&st.backup&&t==="backup:"+st.key){
      await reset();
      try{const j=await api(e,"nv_backup");return say("Saved "+j.name);}
      catch{return say("Check Drive and backup permissions. Backup cooldown is 10 minutes.");}
    }
    if(admin&&cmd==="/ping")return say("NUVORA • Admin v3.6.4 • Online");
    if(admin&&cmd==="/pricehelp")return say("/bulkadd Category\nItem | 7300\nItem 2 | 14500\n\n/bulkcoin Category\nItem | 71.3\nItem 2 | 141.5\n\n/setprice Category | Item | 7300\n/setcoin PRODUCT_ID 71.3\n/raise Category | 5\n/addprice Category | -300\n/delitem PRODUCT_ID • hide only\n/showitem PRODUCT_ID\n/delcat Category • hide category\n/showcat Category • reactivate all items");
    if(isOwner&&cmd==="/settings")return say("/setpay payment details\n/setwelcome welcome message\n/addadmin TelegramID\n/removeadmin TelegramID\n/admins\n/setcatphoto Category (photo caption)\n/delcatphoto Category\n/needid Category | yes or no (manual products only)");
    if(isOwner&&cmd==="/admins")return say("Owner "+owner(e)+"\nAdmins "+[...new Set([...(e.ADMIN_IDS||"").split(",").map(x=>x.trim()),...(prefs.added||[])])].filter(x=>x&&x!==id&&nvStaff(e,x,prefs)).join(", "));
    if(isOwner&&["/setpay","/setwelcome","/addadmin","/removeadmin","/setcatphoto","/delcatphoto","/needid"].includes(cmd)){
      let value=args.trim(),category="";
      if(!value||value.length>1100)return say("Check /settings for usage. Maximum 1100 characters.");
      if(cmd.endsWith("admin")&&(!/^[1-9]\d{0,15}$/.test(value)||value===id))return say("Use a different numeric Telegram ID.");
      if(cmd.includes("catphoto")||cmd==="/needid"){
        const [cat,flag]=value.split("|").map(x=>x.trim());
        const products=(await api(e,"pricing_state")).products;
        try{category=nvCategory(products,cat)}catch(err){return say(err.message)}
        if(cmd==="/needid"){
          if(!/^(yes|no)$/i.test(flag||"")||products.some(x=>x.category===category&&(x.coin_cost>0||["zone","fashion","player"].includes(manualKind(x)))))return say("Use yes/no for a manual category. Required game and shipping details cannot be disabled.");
          value=nvFold(flag);
        }else{
          value=cmd==="/delcatphoto"?"":d.photo?.file_id;
          if(value===undefined)return say("Send photo with caption /setcatphoto Category");
        }
      }
      const key=nonce();
      await save({key,adminSetting:{op:cmd.slice(1),value,category},exp:Date.now()+120000});
      return say("Confirm change?\n"+t+(cmd==="/addadmin"?"\nThis grants admin access to orders, deposits and web admin login.":""),[[btn("Confirm","cfg:"+key),btn("Cancel","/cancel")]]);
    }
    if(isOwner&&valid&&d.cb&&st.adminSetting&&t==="cfg:"+st.key){
      await reset();
      const result=await ledger(e,{op:"settings",uid:id,change:st.adminSetting});
      return say(result.ok?"Settings saved.":result.error||"Check settings.");
    }
    if(admin&&["/catalog","/costs"].includes(cmd)){
      const {pricing,products}=await api(e,"pricing_state");
      const filter=args.trim();
      let cat="";
      if(filter)try{cat=nvCategory(products,filter)}catch(err){return say(err.message)}
      const lines=products.filter(p=>!cat||p.category===cat).map(p=>
        [p.active?"":"Hidden",p.category,p.name,p.id,p.price?money(p.price):"Ask",cmd==="/costs"?"Coin "+(p.coin_cost??"—")+" • "+p.price_mode:""].filter(Boolean).join(" | "));
      let out="Rate "+(pricing.rate??"—")+" • Markup "+(pricing.markup??"—")+"% • "+lines.length+" items";
      for(const line of lines){if(out.length+line.length>3600){await say(out);out="";}out+=(out?"\n":"")+line;}
      return say(out||"No products");
    }
    if(isOwner&&["/bulkadd","/additem","/addcat","/bulkcoin","/raise","/addprice","/delitem","/showitem","/delcat","/showcat","/setprice","/setcoin"].includes(cmd)){
      if(!args.trim())return this.handle({...d,cb:true,text:"/pricehelp"});
      const current=await api(e,"pricing_state");
      let edit;
      try{edit=nvChange(cmd,args,current)}catch(err){return say(err.message)}
      if(["coin","bulk_coin"].includes(edit.op)&&!current.pricing.initialized)return say("Run /pricinginit RATE MARKUP first.");
      const note=({bulk_coin:"Coin costs will recalculate prices using rate and markup.",coin:"Rate pricing replaces manual pricing.",adjust:"Changes active products to manual pricing.",visibility:edit.active?"Reactivate selected rows.":"Hide only. Rows will be retained.",bulk_add:"Create active manual-price items. No existing rows will be replaced.",price:edit.value===null?"Ask price removes this item from the priced Telegram list.":"Set manual price."})[edit.op];
      const key=nonce();
      if(t.length>3300||JSON.stringify(edit).length>105000)return say("Split the edit into smaller batches.");
      await save({key,edit,exp:Date.now()+120000});
      return say("Review "+(edit.items?.length||1)+" item(s) • "+note+"\n"+t,[[btn("Confirm","edit:"+key),btn("Cancel","/cancel")]]);
    }
    if(admin&&["/approve","/reject","/delivered"].includes(cmd)){
      if(!a||b)return say("Use "+cmd+" D-ID or "+cmd+" DEP-ID. Check /directpending or /pending.");
      if(/^D-[A-F0-9]{16}$/.test(a)){
        const act=({"/approve":"da","/reject":"dr","/delivered":"dd"})[cmd];
        return this.handle({...d,cb:true,text:act+":"+a});
      }
      if(cmd==="/delivered"||!/^DEP-(?:[A-F0-9]{8}|[A-F0-9]{16})$/.test(a))return say("D-… Direct Buy • DEP-… deposit. Wallet orders cannot be approved here.");
    }
    if(admin && cmd==="/smilewake"){const r=await api(e,"nv_rail_wake");return say(r.wake?"Smile runner accepted wake.":"Check Railway mode, URL, key and logs.");}
    if(admin && (cmd==="/directpending"||cmd==="/directorder")){
      const r=cmd==="/directpending"?await ledger(e,{op:"queue",uid:id,after:/^\d{13}:D-[A-F0-9]{16}$/.test(a)?a:null}):await ledger(e,{op:"get",uid:id,oid:a});
      if(r.error)return say(r.error);
      const jobs=r.jobs||[r.o];
      for(const o of jobs.slice(0,5))await adminCard(e,id,o).catch(()=>say(summary(o)+"\nPhoto unavailable • verify manually"));
      return say(jobs.length?"Open direct orders • /directorder D-…":"No open direct orders.",jobs.length>5?[[btn("Next ›","/directpending "+jobs[4].index)]]:[]);
    }
    if(admin && d.cb && /^d[ardscxn]:D-[A-F0-9]{16}$/.test(t)){
      const [act,oid]=t.split(":");
      if(["da","dr","dd"].includes(act)){
        const r=await ledger(e,{op:"get",uid:id,oid});
        if(r.error)return say(r.error);
        if(String(r.o.uid)===id&&!isOwner)return say("Self approval is blocked.");
        const [next,question]=({da:["dc","Bank credit and full reference verified? Approve payment. Manual delivery required after approval. No automatic purchase."],
          dr:["dx","Reject payment? This does not refund a transfer."],dd:["dn","Already delivered to this customer?"]})[act];
        if(r.o.status!==(act==="dd"?"Approved":"Pending"))return say(summary(r.o)+"\nNo change.");
        await save({directConfirm:next+":"+oid,exp:Date.now()+120000});
        return say(summary(r.o)+"\n"+question,[[btn("Confirm "+({da:"approval",dr:"rejection",dd:"delivery"})[act],next+":"+oid),btn("Cancel","/cancel")]]);
      }
      if(act!=="ds"){
        if(!valid||st.directConfirm!==t)return say("Confirmation expired. Reopen /directorder "+oid);
        await reset();
      }
      const op=({dc:"approve",dx:"reject",ds:"sync",dn:"done"})[act];
      const r=await ledger(e,{uid:id,op,oid});
      if(r.error)return say(r.error);
      const o=r.o;
      const note=o.status==="AutoQueued"?"Payment approved • Smile.One queue. Do not pay again.":o.status==="Approved"?"Payment approved • awaiting manual delivery.":o.status==="Rejected"?"Payment rejected. Contact /support if paid. Do not pay again.":"✅ Delivered";
      const notified=String(o.uid)===id||await send(e,o.uid,oid+" • "+o.name+"\n"+note).then(()=>true,()=>false);
      return say(summary(o)+(String(o.uid)===id?"\n"+note:"")+(notified?"":"\nCustomer notification failed. Contact customer.")+"\nCustomer "+o.uid+
        (o.status==="Approved"?"\nDeliver manually once, then mark delivered.":""),
        o.status==="Approved"?[[btn("Mark delivered","dd:"+oid)]]:[]);
    }
    if(valid && d.cb && ((["manual","choice"].includes(st.step)&&t==="direct:"+st.order)||
        (st.step==="quote"&&t==="direct:"+st.token.slice(0,16)))){
      if(!e.PAYINFO||st.units>1)return say("Payment details unavailable.",[home]);
      const i=st.item;
      const fresh=(await api(e,"pricing_state")).products.filter(x=>x.active&&x.id===i.id);
      if(fresh.length!==1||fresh[0].price!==i.price||fresh[0].name!==i.name||fresh[0].category!==i.category)
        return say("Price or package changed. Reopen /shop before payment.",[home]);
      const detail=st.detail|| (i.game_id?i.game_id+" ("+i.server_id+")":"");
      const oid="D-"+nonce().slice(0,16).toUpperCase();
      await save({step:"directPhoto",oid,item:i,detail,exp:Date.now()+3600000});
      return say(["🧾 Direct Buy • "+oid,i.category,i.name,detail,money(i.price),e.PAYINFO,
        "ငွေလွှဲပြီး Receipt ကို Photo အဖြစ် ဒီ chat မှာ ပို့ပါ။",
        "Send within 60 min. No wallet debit. Admin checks receipt before fulfillment. If interrupted, contact /support. Never pay twice."].filter(Boolean).join("\n"),[[btn("Cancel","/cancel")]]);
    }
    if(valid&&!d.cb&&!nav&&!t.startsWith("/")&&st.step==="directPhoto"){
      if(!d.photo?.file_id||!d.photo.file_unique_id)return say("Send the receipt as a Telegram photo, not a file.");
      await save({...st,step:"directRef",photo:d.photo.file_id,unique:d.photo.file_unique_id});
      return say("Transaction ID နောက်ဆုံး ၄/၅ လုံး | ငွေလွှဲပမာဏ (Ks)\nExample: 1234 | "+st.item.price);
    }
    if(valid&&!d.cb&&!nav&&!t.startsWith("/")&&st.step==="directRef"){
      const m=t.match(/^(\d{4,5})\s*\|\s*([1-9]\d{0,9}|[1-9]\d{0,2}(?:,\d{3}){1,3})$/);
      if(!m)return say("Use 4 or 5 digits | amount. Example: 1234 | "+st.item.price);
      const r=await ledger(e,{op:"submit",uid:id,oid:st.oid,data:{name:st.item.name,category:st.item.category,
        price:st.item.price,item:st.item,detail:st.detail,user:d.username,photo:st.photo,unique:st.unique,
        suffix:m[1],amount:Number(m[2].replaceAll(",",""))}});
      await reset();
      if(r.error)return say(r.error,[home]);
      const o=r.o;
      await adminCard(e,owner(e),o).catch(()=>alert(e,"Direct Buy "+o.oid+" • /directpending"));
      return say(o.oid+" • Pending admin review\n"+o.name+" • "+money(o.price)+"\n/orders • Do not pay again.",[home]);
    }
    if (nav && valid) await reset();
    if (["/start","/menu","/cancel"].includes(cmd)) {
      await reset();
      return bot(e,"sendMessage",{
        chat_id:id,
        text:"💎 NUVORA  ┊  Digital Store\n\n"+(!privateText(e.WELCOME)&&e.WELCOME||"အောက်က ခလုတ်တွေထဲက ရွေးပါ။"),
        reply_markup:{
          keyboard:[["🛍️ SHOP"],["💳 MY BALANCE","💰 DEPOSIT"],["📦 MY ORDERS","🎧 SUPPORT"]]
            .map(row=>row.map(text=>({text}))),
          resize_keyboard:true,is_persistent:true,one_time_keyboard:false
        }
      });
    }
    if (cmd==="/help") {
      await reset();
      return say(
        "💎 NUVORA  /  Digital Store\n" +
          (!privateText(e.WELCOME)&&e.WELCOME || "ဝယ်ယူလိုသည့်အမျိုးအစားကို ရွေးပါ။"),
        [
          [btn("🛍 Shop", "/shop"), btn("💳 Balance", "/balance")],
          [btn("📥 Deposit", "/deposit"), btn("📦 Orders", "/orders")],
          [btn("🎧 Support", "/support")],
          ...shop,
          ...(admin ? [[btn("Admin", "/admin")]] : []),
        ],
      );
    }
    if (cmd === "/support")
      return say("🎧 NUVORA Support\nTelegram • @slimelll\nEmail • phoenix1522001@gmail.com\nPlease include your Order ID. Never send an OTP or password.",[[{text:"Message @slimelll",url:"https://t.me/slimelll"}],[{text:"Copy email",copy_text:{text:"phoenix1522001@gmail.com"}}],home]);
    if (cmd === "/myid") return say(id);
    if (cmd === "/balance")
      return say(
        "💳 Wallet • " +
          money((await api(e, "get_balance", { telegram_id: id })).balance),
        [home],
      );
    if (cmd === "/orders" || cmd === "/myorders") {
      const recent=await ledger(e,{op:"mine",uid:id});
      const direct=recent.jobs.map(o=>o.oid+" • "+o.name.slice(0,75)+" • "+money(o.price)+" • "+orderLabel(o.status)).join("\n");
      const j = await api(e, "get_my_orders", { telegram_id: id }).catch(()=>({orders:null}));
      return say(
        (direct?"📦 Direct Buy\n"+direct+"\n\n":"")+(j.smile?.length?"💎 Game Top-ups\n"+j.smile.map(o=>o.order_id+" • "+o.product_name+" • "+money(o.amount)+" • "+orderLabel(o.status)).join("\n")+"\n\n":"")+"💳 Wallet orders\n" +
          (j.orders===null?"Unavailable":j.orders
            .map(
              (o) =>
                o.order_id +
                " • " +
                o.product_name +
                " • " +
                money(o.amount) +
                " • " +
                orderLabel(o.status),
            )
            .join("\n") || "No orders"),
        [home],
      );
    }
    if (cmd === "/weblogin" || (cmd === "/webadminlogin" && admin)) {
      if ((await s.get("login")) > Date.now() - 30000)
        return say("Wait 30 seconds.");
      await s.put("login", Date.now());
      const j = await api(e, "final_issue", {
        telegram_id: id,
        role: cmd === "/weblogin" ? "customer" : "admin",
      });
      if (!/^[a-f0-9]{64}$/.test(j.token)) throw Error("login");
      if (cmd === "/webadminlogin" && admin) {
        return bot(e, "sendMessage", {
          chat_id: id,
          text: "🔐 NUVORA • Admin login\nCopy the code and paste it into Website → Admin → Telegram admin code.\nValid for up to 30 minutes. Do not share.",
          protect_content: true,
          reply_markup: {
            inline_keyboard: [
              [{ text: "📋 Copy Admin Code", copy_text: { text: j.token } }],
              ...shop,
            ],
          },
        });
      }
      if (cmd === "/weblogin")
        await s.put("walletLogin", {
          session: j.token,
          exp: Date.now() + 1650000,
        });
      return bot(e, "sendMessage", {
        chat_id: id,
        text: "Private login • Do not share\n" + j.token,
        protect_content: true,
        reply_markup: { inline_keyboard: shop },
      });
    }
    if (admin) {
      if (cmd === "/stock") {
        const list = (await api(e, "pricing_state")).products.filter(
          (p) => p.active,
        );
        for (let i = 0; i < list.length; i += 12)
          await say(
            list
              .slice(i, i + 12)
              .map(
                (p) =>
                  p.id +
                  " • " +
                  p.name +
                  " • " +
                  money(p.price) +
                  " • coin " +
                  (p.coin_cost || "—"),
              )
              .join("\n"),
          );
        return;
      }
      if (
        isOwner &&
        cmd === "/pricinginit" &&
        Number(a) > 0 &&
        Number(b) >= 0
      ) {
        const key = nonce();
        await save({
          key,
          init: { rate: Number(a), markup: Number(b), costs: [] },
        });
        return say("Initialize rate and markup • " + a + " / " + b, [
          [btn("Confirm", "init:" + key)],
          home,
        ]);
      }
      if (isOwner && valid && d.cb && st.init && t === "init:" + st.key) {
        await reset();
        const j = await api(e, "pricing_init", st.init);
        return say(
          j.already_initialized ? "Already initialized" : "Pricing initialized",
        );
      }
      if (cmd === "/status") {
        const j = await api(e, "nv_health"),
          i = await info();
        return say(
          "Backend " +
            j.version +
            " • Web folder " +
            j.folder +
            " • Role check " +
            (i.roleOK ? "passed" : "not verified") +
            " • Supplier relay " +
            (i.ready ? "ready" : "off") +
            " • Missing " +
            (i.missing.join(", ") || "none") +
            " • Review " +
            (i.blocked || "none"),
        );
      }
      if (
        isOwner &&
        cmd === "/rkcheck" &&
        /^[1-9]\d{0,14}$/.test(a) &&
        /^[1-9]\d{0,7}$/.test(b)
      )
        return say(
          (await relay({ probe: { game: a, zone: b } })).ok
            ? "Checking .role only…"
            : "Check Worker secrets.",
        );
      if (
        isOwner &&
        cmd === "/resolve" &&
        /^W[A-F0-9]{16}$/.test(a) &&
        (b === "CLOSED" || /^[A-Za-z0-9-]{6,80}$/.test(b || ""))
      ) {
        if ((await info()).blocked !== a) return say("Order mismatch.");
        if (!valid || st.resolve !== t) {
          await save({ resolve: t, exp: Date.now() + 90000 });
          return say(
            "Check Rikka history. CLOSED does not refund. Repeat identical command within 90s to confirm.",
          );
        }
        await reset();
        await api(e, b === "CLOSED" ? "rk_closed" : "rk_finish", {
          id: a,
          sn: b,
        });
        return say(await (await relay({ unblock: a })).text());
      }
      if (isOwner && (cmd==="/postprices" || (d.cb && /^pp:/.test(t)))) {
        const channel=e.PRICE_CHANNEL;
        if(!/^(@[a-zA-Z0-9_]{5,32}|-100[0-9]{6,})$/.test(channel||""))
          return say("Set PRICE_CHANNEL first.");
        const list=async()=>(await api(e,"pricing_state")).products.filter(
          p=>p.active && Number.isSafeInteger(p.price) && p.price>0 && p.category?.trim()
        );
        const showPicker=async(categories,page=0)=>{
          const key=nonce(),size=12,start=page*size;
          const rows=categories.slice(start,start+size).map((cat,n)=>[btn(cat,"pp:pick:"+key+":"+(start+n))]);
          if(!rows.length)return say("No active prices. Check /catalog.");
          const arrows=[];
          if(start>0)arrows.push(btn("‹ Prev","pp:list:"+key+":"+(page-1)));
          if(start+size<categories.length)arrows.push(btn("Next ›","pp:list:"+key+":"+(page+1)));
          if(arrows.length)rows.push(arrows);
          rows.push([btn("Cancel","pp:cancel:"+key)]);
          await save({step:"pricePicker",categories,channel,key,exp:Date.now()+300000});
          return say("📣 "+channel+"\nတင်ချင်တဲ့ Category တစ်ခုကို ရွေးပါ။",rows);
        };
        const preview=async(items,category,page=0)=>{
          const pages=pricePages(items,category);
          if(!pages[page])return say("Prices unavailable. Reopen /postprices.");
          const key=nonce(),digest=await priceDigest(pages),rows=[],arrows=[];
          if(page>0)arrows.push(btn("‹ Prev","pp:view:"+key+":"+(page-1)));
          if(page+1<pages.length)arrows.push(btn("Next ›","pp:view:"+key+":"+(page+1)));
          if(arrows.length)rows.push(arrows);
          rows.push([btn("📣 Publish • "+pages.length+" post"+(pages.length===1?"":"s"),"pp:send:"+key)]);
          rows.push([btn("Change category","pp:back:"+key),btn("Cancel","pp:cancel:"+key)]);
          await save({step:"pricePreview",key,digest,channel,category,exp:Date.now()+300000});
          return say("Preview • "+channel+" • "+(page+1)+"/"+pages.length+"\n\n"+pages[page],rows);
        };
        if(cmd==="/postprices"){
          await reset();
          const items=await list();
          if(args.trim()){
            let selected;
            try{selected=nvCategory(items,args.trim())}catch(err){return say(err.message+" Try /postprices.");}
            return preview(items,selected);
          }
          return showPicker([...new Set(items.map(p=>p.category))]);
        }
        const [,action,key,index]=t.split(":");
        if(!valid||!["pricePicker","pricePreview"].includes(st.step)||st.key!==key||st.channel!==channel)
          return say("Expired or already used. Check the channel first.");
        if(action==="cancel"){await reset();return say("Cancelled. Nothing published.");}
        if(action==="back")return showPicker([...new Set((await list()).map(p=>p.category))]);
        if(st.step==="pricePicker" && /^\d+$/.test(index)){
          if(action==="list")return showPicker(st.categories,Number(index));
          if(action==="pick" && st.categories[index])return preview(await list(),st.categories[index]);
        }
        if(st.step!=="pricePreview"||!["send","view"].includes(action))return;
        const items=await list(),pages=pricePages(items,st.category);
        if(!pages.length||await priceDigest(pages)!==st.digest){
          await reset();
          return say("Prices changed. Nothing published. Reopen /postprices.");
        }
        if(action==="view")return preview(items,st.category,Number(index));
        const locked=await s.transaction(async tx=>{
          const current=await tx.get("state");
          if(current?.step!=="pricePreview"||current.key!==key||current.exp<=Date.now()||
             current.channel!==channel||current.digest!==st.digest)return false;
          await tx.delete("state");return true;
        });
        if(!locked)return say("Expired or already used. Check the channel first.");
        let sent=0;
        try{
          for(const page of pages){await send(e,channel,page);sent++;}
        }catch{
          return say("Confirmed "+sent+"/"+pages.length+" posts. Check "+channel+" before retrying.");
        }
        return say("✅ Published • "+st.category+" • "+sent+" post(s) • "+channel);
      }
      const depAction=d.cb&&/^dep(ok|no):DEP-(?:[A-F0-9]{8}|[A-F0-9]{16})$/.test(t);
      const finalDep=d.cb&&t.startsWith("depconfirm:");
      if(depAction||finalDep||cmd==="/approve"||cmd==="/reject"){
        if(finalDep&&(!valid||!st.dep||t!=="depconfirm:"+st.key))return say("Confirmation expired. Check /pending.");
        const dep=finalDep?st.dep.dep:depAction?t.split(":")[1]:a;
        const yes=finalDep?st.dep.yes:depAction?t.startsWith("depok:"):cmd==="/approve";
        const v=(await api(e,"get_pending_deposits")).deposits.find(x=>x.deposit_id===dep);
        if(!v)return say("Deposit not pending. Check /pending.");
        if(String(v.telegram_id)===id&&!isOwner)return say("Only the owner can review their own deposit.");
        if(String(v.receipt_file_id).startsWith("drive:"))return say("Use Website Admin.");
        if(v.note&&yes)return say("Flagged deposit. Check reference and ledger first.");
        const snapshot=JSON.stringify([v.deposit_id,v.telegram_id,v.amount,v.transaction_last4_5,v.receipt_file_id,v.note]);
        if(!finalDep){
          const key=nonce();
          await save({key,dep:{dep,yes,snapshot},exp:Date.now()+120000});
          return say([dep,"Customer "+v.telegram_id,money(v.amount),"Reference ends "+v.transaction_last4_5,yes?"Verify bank credit and full reference before approving.":"Reject this deposit?"].join("\n"),[[btn(yes?"Confirm approval":"Confirm rejection","depconfirm:"+key),btn("Cancel","/cancel")]]);
        }
        await reset();
        if(snapshot!==st.dep.snapshot)return say("Deposit changed. Check /pending.");
        const j=await api(e,yes?"approve_deposit":"reject_deposit",{deposit_id:dep,reviewed_by:id});
        const message=dep+" • "+j.status;
        await say(message);
        if(!j.already_processed&&String(j.telegram_id)!==id)await send(e,j.telegram_id,message).catch(()=>say("Customer notification failed. Check ledger."));
        return;
      }
      if (cmd === "/pending") {
        const j = await api(e, "get_pending_deposits");
        const all=j.deposits.filter(v=>!String(v.receipt_file_id).startsWith("drive:"));
        const offset=/^\d{1,5}$/.test(a)?Number(a):0;
        for (const v of all.slice(offset,offset+5)) {
          const caption = [
            v.deposit_id,
            v.telegram_id,
            money(v.amount),
            v.transaction_last4_5,
            v.note,
          ].join(" • ");
          if (String(v.receipt_file_id).startsWith("drive:"))
            await say(caption + " • Website admin");
          else
            await bot(e, "sendPhoto", {
              chat_id: id,
              photo: v.receipt_file_id,
              caption,
              protect_content: true,
              reply_markup: {
                inline_keyboard: [
                  [
                    btn("Approve", "depok:" + v.deposit_id),
                    btn("Reject", "depno:" + v.deposit_id),
                  ],
                ],
              },
            });
        }
        return say(all.length+" Telegram deposits pending",offset+5<all.length?[[btn("Next ›","/pending "+(offset+5))]]:[]);
      }
      if(cmd==="/webapprove"||cmd==="/webreject"){
        const oid=(a||"").toUpperCase();
        if(!/^W[A-F0-9]{16}$/.test(oid))return say("/webapprove ORDER_ID or /webreject ORDER_ID");
        const start=await this.handle({...d,cb:true,text:(cmd==="/webapprove"?"wa:":"wr:")+oid});
        if(cmd==="/webapprove"&&b&&t.split(/\s+/).length>=4&&(await s.get("state"))?.oid===oid)
          return this.handle({...d,cb:false,text:t.split(/\s+/).slice(3).join(" ")+" | "+b});
        return start;
      }
      if(cmd==="/webdeliver"){
        const oid=(a||"").toUpperCase();
        if(oid&&!/^W[A-F0-9]{16}$/.test(oid))return say("/webdeliver ORDER_ID");
        const j=await api(e,"web_delivery_info",{id:oid});
        if(!j.orders.length)return say("No matching approved orders. Use /webdeliver ORDER_ID.");
        for(const row of j.orders)await say([row.id,money(row.total),row.summary].join("\n"),[
          ...(row.premium?[[btn("Gift link","gift:link:"+row.id),btn("Redeem code","gift:code:"+row.id)]]:[]),
          ...(row.direct?[[btn("Already delivered","gift:direct:"+row.id)]]:[]),home]);
        return;
      }
      if(d.cb&&/^gift:(link|code|direct):W[A-F0-9]{16}$/.test(t)){
        const [,kind,oid]=t.split(":"),key=nonce();
        await save({step:kind==="direct"?"deliveryReady":"deliveryText",oid,kind,key,exp:Date.now()+180000});
        if(kind!=="direct")return say(oid+" • Send "+(kind==="link"?"HTTPS gift link":"redeem code")+" only.",[[btn("Cancel","/cancel")]]);
        return say(oid+" • Already delivered?",[[btn("Confirm","giftok:"+key),btn("Cancel","/cancel")]]);
      }
      if(valid&&st.step==="deliveryText"&&!d.cb&&!nav&&!t.startsWith("/")){
        if(!t||t.length>(st.kind==="link"?1008:512)||/[\r\n]/.test(t)||(st.kind==="link")!==/^https:\/\//i.test(t))return say("Check delivery format or /cancel");
        await save({...st,step:"deliveryReady",value:t});
        return say(st.oid+" • Confirm "+st.kind+" ending "+t.slice(-4)+"?",[[btn("Confirm","giftok:"+st.key),btn("Cancel","/cancel")]]);
      }
      if(valid&&d.cb&&st.step==="deliveryReady"&&t==="giftok:"+st.key){
        await reset();
        try{
          const j=await api(e,"web_review",{id:st.oid,admin:id,status:"delivered",delivery_type:st.kind,
            ...(st.kind==="direct"?{}:{[st.kind==="link"?"gift_link":"redeem_code"]:st.value})});
          return say(st.oid+" • "+j.status);
        }catch{return say("Delivery unconfirmed. Check the website before retrying.");}
      }
      if(cmd==="/weborders"){
        const j=await api(e,"nv_web_inbox");
        const all=[...j.pending.map(o=>({...o,label:"Receipt"})),...j.manual.map(o=>({...o,label:"Wallet paid"}))];
        const n=/^\d{1,5}$/.test(a)?Number(a):0,part=all.slice(n,n+8);
        const rows=part.map(o=>[btn(o.label+" • "+o.id,"wv:"+o.id)]);
        if(n+8<all.length)rows.push([btn("Next ›","/weborders "+(n+8))]);
        rows.unshift([btn("Smile Wallet • "+(j.smile??"")+" open","/rkorders")]);
        return say(["Web orders • "+j.pending.length+" pending receipts • "+j.manual.length+" paid for manual delivery",
          ...part.map(o=>o.id+" • "+money(o.total)), "Tap to resend to the Telegram owner inbox."].join("\n"),rows);
      }
      if(d.cb&&/^wv:(W[A-F0-9]{16}|WEB-[A-F0-9]{32})$/.test(t)){
        const j=await api(e,"nv_order_push",{id:t.slice(3),force:true});
        return say(j.sent?"Sent to the configured Telegram admin.":"Closed or sending. If delivery failed, retry after 90 seconds.");
      }
      if(d.cb&&/^w[ar]:W[A-F0-9]{16}$/.test(t)){
        const oid=t.slice(3),o=(await api(e,"web_list")).orders.find(x=>x.id===oid);
        if(!o)return say("Already reviewed or unavailable. Check /weborders.");
        const lines=[oid,money(o.total),"Ref ends "+o.suffix,...o.items.map(i=>i.name+" × "+i.qty+" "+(i.game_id||"")+" "+(i.server_id||""))];
        if(t.startsWith("wr:"))return say([...lines,"Reject this order? No refund is sent."].join("\n"),[[btn("Confirm rejection","wx:"+oid),btn("Cancel","/cancel")]]);
        await save({step:"webRef",oid,total:o.total,suffix:o.suffix,exp:Date.now()+300000});
        return say([...lines,"Check bank credit. Send payment method | FULL reference. Example: KBZPay | ABC123456",
          "Allowed: KBZPay, WavePay, UAB Pay, AYA Pay, CB Pay."].join("\n"),[[btn("Cancel","/cancel")]]);
      }
      if(valid&&st.step==="webRef"&&!d.cb&&!t.startsWith("/")&&!nav){
        const m=t.match(/^(KBZPay|WavePay|UAB Pay|AYA Pay|CB Pay)\s*\|\s*([A-Za-z0-9-]{6,80})$/i);
        if(!m||!m[2].endsWith(st.suffix))return say("Check method | full bank reference. It must end in "+st.suffix+".");
        const method=["KBZPay","WavePay","UAB Pay","AYA Pay","CB Pay"].find(v=>v.toLowerCase()===m[1].toLowerCase());
        const proof=nonce().slice(0,16);
        await save({...st,method,reference:m[2].toUpperCase(),proof,step:"webConfirm"});
        return say([st.oid,money(st.total),method+" • "+m[2],"Confirm bank credit? Eligible orders may start auto top-up."].join("\n"),
          [[btn("Confirm payment","wc:"+proof),btn("Cancel","/cancel")]]);
      }
      if(d.cb&&(/^wx:W[A-F0-9]{16}$/.test(t)||/^wc:[a-f0-9]{16}$/.test(t))){
        const approve=t.startsWith("wc:");
        if(approve&&(!valid||st.step!=="webConfirm"||t!=="wc:"+st.proof))return say("Confirmation expired. Check /weborders.");
        const oid=approve?st.oid:t.slice(3);
        await reset();
        let j;
        try{
          j=await api(e,"web_review",{id:oid,status:approve?"approved":"rejected",admin:id,
             ...(approve?{method:st.method,reference:st.reference}:{})});
        }catch{return say(oid+" • Decision not confirmed. Check /weborders and the website admin before retrying. Verify the full reference.");}
        if(j.auto)await relay({wake:true}).catch(()=>{});
        return say(oid+" • "+j.status+(j.auto?" • Automatic queue. Do not deliver manually.":approve?" • Complete delivery in website admin.":""));
      }
      if (
        isOwner &&
        ["/setrate", "/setmarkup"].includes(cmd)
      ) {
        const op = cmd.slice(4),
          item = ["price", "coin"].includes(op),
          value = Number(item ? b : a);
        if (!Number.isFinite(value) || value < 0 || (!value && op !== "markup"))
          return say("Check value");
        const key = nonce();
        await save({ key, edit: { op, id: item ? a : undefined, value } });
        return say("Confirm pricing change • " + t, [
          [btn("Confirm", "edit:" + key)],
          home,
        ]);
      }
      if (isOwner && d.cb && valid && st.edit && t === "edit:" + st.key) {
        await reset();
        try {await api(e, "pricing_change", st.edit);}
        catch{return say("Could not confirm this change. Check /catalog or /costs before retrying. Check Code.gs deployment and product versions.");}
        await post(e, "public-catalog", { catalog: true, refresh: true });
        return say("Updated");
      }
    }
    if (cmd === "/deposit") {
      if (e.LIVE !== "YES" || !e.PAYINFO) return say("Deposit unavailable.");
      await save({ step: "amount" });
      return say("Deposit • Enter amount in Ks", [home]);
    }
    if (valid && st.step === "amount" && /^[1-9]\d{0,8}$/.test(t)) {
      await save({ step: "suffix", amount: Number(t) });
      return say(
        e.PAYINFO +
          "\n" +
          money(t) +
          " • Enter transaction last 4 or 5 digits.",
      );
    }
    if (valid && st.step === "suffix" && /^\d{4,5}$/.test(t)) {
      await save({ ...st, step: "photo", suffix: t });
      return say("Send receipt as photo.");
    }
    if (
      valid &&
      st.step === "photo" &&
      d.photo &&
      e.LIVE === "YES" &&
      !!e.PAYINFO
    ) {
      await reset();
      const j = await api(e, "create_deposit", {
        telegram_id: id,
        username: d.username,
        amount: st.amount,
        receipt_file_id: d.photo.file_id,
        transaction_last4_5: st.suffix,
      });
      await say(j.deposit_id + " • Pending admin review");
      await alert(e, j.deposit_id + " • " + money(st.amount) + " • /pending");
      return;
    }
    if (admin && d.cb && /^deliver:WAL-[A-F0-9]{20}$/.test(t)) {
      const order = t.slice(8);
      const j = await api(e,"wallet_mark_delivered",{wallet_order_id:order});
      await say(order+" • "+j.status);
      if (!j.already_processed && /^[1-9]\d*$/.test(j.telegram_id))
        await send(e,j.telegram_id,"✅ Delivered • "+order).catch(()=>{});
      return;
    }
    async function review(item, detail="") {
      const order = "WAL-"+nonce().slice(0,20).toUpperCase();
      await save({step:"manual",order,item,detail});
      return say([item.name,money(item.price),detail,"Admin delivery • Check details before paying."].filter(Boolean).join("\n"),
        [...directButton(order),[btn("Confirm wallet • "+money(item.price),"manual:"+order)],[btn("Deposit","/deposit"),btn("Cancel","/cancel")]]);
    }
    if(valid && st.step==="details" && !d.cb && !t.startsWith("/")) {
      const kind=manualKind(st.item);
      if(!t || t.length>180 || /^[=+@-]/.test(t) || /[\x00-\x1f]/.test(t))return say("Send one line, up to 180 characters. No passwords or OTPs.",[home]);
      const detail=kind==="zone" ? nvZoneInput(t) : t;
      if(kind==="zone" && !/^\d{1,32}(?:\s+\d{1,32}|\s*\(\d{1,32}\))$/.test(detail))return say("🎮 Game ID နဲ့ Server ID ပို့ပေးပါ။",[home]);
      if(/pubg/i.test(st.item.category) && !/^\d{1,32}$/.test(t))return say("Enter numeric Player ID",[home]);
      return review(st.item,detail);
    }
    if(valid && st.step==="manual" && d.cb && t==="manual:"+st.order) {
      await reset();
      const i=st.item;
      const j=await api(e,"wallet_purchase",{telegram_id:id,username:d.username||"",wallet_order_id:st.order,
        category:i.category,product_name:i.name,game_id:st.detail,amount:i.price});
      if(j.insufficient)return say("Insufficient balance • Need "+money(j.shortage)+" more. No charge.",[[btn("Deposit","/deposit")],home]);
      if(j.order_id!==st.order)throw Error("wallet_purchase");
      const summary=[st.order,i.category,i.name,money(i.price),st.detail].filter(Boolean).join("\n");
      if(!j.duplicate) await send(e,owner(e),summary+"\nCustomer "+id+(d.username?" @"+d.username:"")+"\nPaid • Deliver before marking complete.",
        [[btn("Mark delivered","deliver:"+st.order)],[{text:"Contact customer",url:"tg://user?id="+id}]]).catch(()=>send(e,owner(e),summary+"\nCustomer "+id,[[btn("Mark delivered","deliver:"+st.order)]]).catch(()=>{}));
      return say(summary+"\nPaid • Check /orders for status.\nRemaining: "+money(j.balance_after),[[btn("Orders","/orders")],home]);
    }
    if (cmd === "/shop" || cmd === "/prices" || (cmd === "/refresh" && admin)) {
      const r = await post(e, "public-catalog", {
        catalog: true,
        refresh: cmd === "/refresh",
      });
      if (!r.ok) throw Error("CATALOG");
      const items = await r.json();
      if (!items.length) return say("လောလောဆယ် ပစ္စည်း မရှိသေးပါ။ /support", [home]);
      const cats = [...new Set(items.map(i=>i.category))];
      const key = nonce().slice(0,10);
      await save({key,items,cats});
      return this.handle({...d,cb:true,text:"root:"+key+":0"});
    }
    if (d.cb && valid && st.items) {
      const [op,key,k,pos="0"]=t.split(":");
      const ml=st.cats.map((c,n)=>({c,n,r:mlRank(c)})).filter(x=>x.r>=0).sort((a,b)=>a.r-b.r);
      const page=(title,rows,base,offset,back)=>{
        const n=Number(offset)||0,part=rows.slice(n,n+30),arrows=[];
        if(n>0)arrows.push(btn("‹ Prev",base+(n-30)));
        if(n+30<rows.length)arrows.push(btn("Next ›",base+(n+30)));
        return say(title,part.concat(arrows.length?[arrows]:[],back));
      };
      if(key===st.key && op==="root"){
        const rows=st.cats.flatMap((c,n)=>mlRank(c)>=0?[]:[[btn(c,"cat:"+key+":"+n)]]);
        if(ml.length)rows.unshift([btn("🎮 Mobile Legends","ml:"+key+":0")]);
        return page("🛍 NUVORA  ·  Shop\n\nဝယ်ချင်တဲ့ အမျိုးအစားကို ရွေးပါ။",rows,"root:"+key+":",k,[]);
      }
      if(key===st.key && op==="ml")return say("🎮 Mobile Legends",ml.map(x=>[btn(x.c,"cat:"+key+":"+x.n)]).concat([[btn("↩ Categories","/shop")]]));
      if(key===st.key && op==="cat" && st.cats[k]){
        const photo=prefs["cat:"+st.cats[k]]?.photo;
        if(photo&&Number(pos)===0)await bot(e,"sendPhoto",{chat_id:id,photo}).catch(()=>{});
        const rows=st.items.flatMap((i,n)=>i.category===st.cats[k]?[[btn(i.name+" • "+money(i.price),"buy:"+key+":"+n)]]:[]);
        return page(st.cats[k]+"\n\nPackage နဲ့ ဈေးနှုန်းကို ကြည့်ပြီး ရွေးပါ။",rows,"cat:"+key+":"+k+":",pos,mlRank(st.cats[k])>=0?[[btn("↩ Mobile Legends","ml:"+key+":0")]]:[[btn("↩ Categories","/shop")]]);
      }
      if (key === st.key && op === "buy" && st.items[k]) {
        const item = { ...st.items[k], qty: 1 };
        try {
          if(item.manual)throw Error("Manual fulfillment");
          command({ ...item, game_id: "1", server_id: "1" });
        } catch {
          const kind=manualKind(item);
          const need=prefs["cat:"+item.category]?.need;
          if((kind==="digital"&&need!=="yes")||(kind==="other"&&need==="no"))return review(item);
          await save({step:"details",item});
          return say(item.name+" • "+money(item.price)+"\n"+({
            zone:"🎮 Game ID နဲ့ Server ID ပို့ပေးပါ။", player:"Enter Player ID",
            fashion:"Confirm stock, size and delivery fee with support first. Enter recipient, phone and delivery address in one line.",
            other:"Enter order details or type Skip. Never send a password or OTP."
          })[kind],[home]);
        }
        if((item.category==="🌟 Special Bundle"&&item.name==="Weekly Pass")||item.category==="💎 Normal Diamond")return showUnits(item,1);
        await save({ step: "ids", item });
        return say(
          item.name +
            " • " +
            money(item.price) +
            "\n🎮 Game ID နဲ့ Server ID ပို့ပေးပါ။\nExample 123456789 (1234)",
          [home],
        );
      }
    }
    if(valid&&st.step==="quote"&&st.autoCheck&&!d.cb&&!t.startsWith("/"))return say("Account check in progress. No charge.");
    if (valid && st.step === "ids" && !d.cb && !t.startsWith("/")) {
      const m = nvZoneInput(t).match(
        /^([1-9]\d{0,14})(?:\s+([1-9]\d{0,7})|\s*\(([1-9]\d{0,7})\))$/,
      );
      if (!m) return say("Use Game ID (Server ID) or GameID|ServerID");
      const item = { ...st.item, game_id: m[1], server_id: m[2] || m[3] };
      const token=nonce()+nonce();
      let login = await s.get("walletLogin");
      if (!login || login.exp < Date.now() + 200000) {
        const res = await api(e, "final_issue", {
          telegram_id: id,
          role: "customer",
        });
        login = { session: res.token, exp: Date.now() + 1650000 };
        await s.put("walletLogin", login);
      }
      const x = { telegram_id: id, token, session: login.session };
      let quote;
      try {
        quote=await api(e, "cf_checkout", { ...x, step: "rk_quote", units:st.units||1, item });
        if(st.units>1&&(!quote.smile||quote.units!==st.units||quote.total!==item.price*st.units)){
          await reset();return say("Quantity unavailable. No charge. /start",[home]);
        }
      } catch (error) {
        if (error.message === "EXPIRED") await s.delete("walletLogin");
        throw error;
      }
      if(!quote.smile)await relay({ wake: true });
      await save({
        step: "quote",
        smile:!!quote.smile,units:st.units||1,
        autoCheck:{id,due:Date.now()+4500,tries:0},
        item,
        token,
        session: login.session,
        exp: Date.now() + 175000,
      });
      const due=Date.now()+4500;
      await s.transaction(async tx=>{
        const old=await tx.getAlarm();
        if(old==null||old>due)await tx.setAlarm(due);
      });
      return say("🔎 NUVORA  ·  Account Check\n\nဂိမ်းအကောင့် စစ်နေပါတယ်။\nWallet ငွေမဖြတ်သေးပါ။");
    }
    if (valid && st.step === "quote" && d.cb) {
      const key = st.token.slice(0, 16),
        x = { telegram_id: id, token: st.token, session: st.session };
      if (t === "check:" + key && !st.confirm) {
        if(!st.smile)await relay({ wake: true });
        const j = await api(e, "cf_checkout", { ...x, step: "rk_result" });
        if (d.autoQuote && (st.exp <= Date.now() || (await s.get("state"))?.token !== st.token)) return;
        if (st.smile && j.lowCoin) {
          await reset();
          return say("📦 Item not available\nဒီ Package လောလောဆယ် မရနိုင်ပါ။ ငွေမဖြတ်ပါ။",[home]);
        }
        if (j.failed) {
          await save({...st, autoCheck:null, confirm:false});
          return say("⚠️ အကောင့် သို့မဟုတ် Package ကို အတည်မပြုနိုင်ပါ။\nID နဲ့ Server ကို စစ်ပါ။ ငွေမဖြတ်ပါ။", [home]);
        }
        if (d.autoQuote && !j.nick && !j.manualID) {
          if (!d.finalPoll) return;
          await reset();return say("Result delayed. No charge. Reopen /start.",[home]);
        }
        if (!j.nick && !j.manualID)
          return;
        if(st.units>1&&(j.units!==st.units||j.total!==st.units*st.item.price||!j.smile)){
          await reset();return say("Quantity mismatch. No charge. /start",[home]);
        }
        const ok = j.mode === "live" && (st.smile ? j.smile===true && !!j.nick : !j.smile && (await info()).ready);
        await save({ ...st, autoCheck:null, confirm: ok });
        return say(
          [
            "💎 NUVORA  ·  Order Summary","",
            "🎮 "+(j.nick || "MCGG • Verify IDs manually"),
            "🆔 "+st.item.game_id + " (" + st.item.server_id + ")","",
            "📦 "+st.item.name+(st.units>1?" × "+st.units:""),
            "💳 "+money(st.item.price*(st.units||1)),"",
            ok ? (st.smile ? "အမည်နဲ့ ID မှန်ရင် Confirm Wallet နှိပ်ပါ။\nအားလုံးပို့ပြီးကြောင်း အတည်ပြုပြီးမှ ငွေဖြတ်ပါမယ်။" : "Review before paying") : "ဝယ်ယူမှု ခေတ္တပိတ်ထားပါတယ်။ ငွေမဖြတ်ပါ။",
          ].join("\n"),
          [...(ok ? [[btn("Confirm Wallet", "pay:" + key)]] : []), ...(st.units>1?[]:directButton(key)), home],
        );
      }
      if (t === "pay:" + key && st.confirm && !d.autoQuote && (st.smile||(await info()).ready)) {
        const accepted=await s.transaction(async tx=>{
          const q=await tx.get("state");
          if(!q?.confirm||q.token!==st.token||q.exp<=Date.now())return false;
          await tx.delete("state");return true;
        });
        if(!accepted)return say("Confirmation expired. Check /orders before retrying.");
        const j = await api(e, "cf_checkout", {
          ...x,
          step: "rk_pay",units:st.units||1,total:st.item.price*(st.units||1),
          confirmWallet: true,
          receiptVersion: 2,
          confirm: true,
        });
        if(!st.smile)await relay({ wake: true });
        return say(
          ["💎 NUVORA  ·  "+(j.status==="rk_declined"?"Wallet":j.status==="delivered"?"✅ Delivered":j.status==="rk_smile_review"?"🔎 Under review":"⏳ Processing"),
           "🧾 "+j.order_id,"",
           j.status==="rk_declined"?"လက်ကျန်ငွေ မလောက်ပါ။ /deposit":
           j.status==="rk_smile_wait"&&st.smile?"ပို့ဆောင်နေပါတယ်။ အားလုံးအတည်ပြုပြီးမှ ငွေဖြတ်ပါမယ်။\nထပ်မဝယ်ပါနဲ့။ /orders":"အခြေအနေကြည့်ရန် /orders • ထပ်မဝယ်ပါနဲ့။"].join("\n"),
          [home],
        );
      }
    }
    return say("Use /start for categories or /menu for account options. If paid, check /orders first.", [home]);
  }
}

function secretProblem(e) {
  const keys=["STORE_SECRET","SHOP_SECRET","WAKE_SECRET","WEBHOOK_SECRET"];
  for(const key of keys){
    if(typeof e[key]!=="string"||!e[key].trim())return "MISSING_"+key;
    if(e[key]!==e[key].trim())return "WHITESPACE_"+key;
  }
  if(/changeme/i.test(e.STORE_SECRET))return "STORE_SECRET_HAS_CHANGEME";
  if(!/^[A-Za-z0-9_-]{32,128}$/.test(e.WEBHOOK_SECRET))return "WEBHOOK_SECRET_FORMAT";
  for(const [i,key] of keys.entries()){
    for(const other of keys.slice(i+1)){
      if(e[key]===e[other])return "DUPLICATE_"+key+"_AND_"+other;
    }
  }
  return "";
}
