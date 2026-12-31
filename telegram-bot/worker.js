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
const replyRows = [
  ["🛍 SHOP"],
  ["💳 MY BALANCE", "💰 DEPOSIT"],
  ["📦 MY ORDERS", "🎧 SUPPORT"],
];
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
    if (/price|package changed|coin setup/i.test(msg))
      throw Error("PRICE_CHANGED");
    if (/supplier unavailable/i.test(msg)) throw Error("RIKKA_OFFLINE");
    if (/expired/i.test(msg)) throw Error("EXPIRED");
    throw Error(action);
  }
  return j;
}
async function bot(e, method, b) {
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
    "Check bank credit, full reference and prior deposits. Smile.One routing applies only to eligible approved orders."].join("\n");
  return bot(e,"sendPhoto",{chat_id:to,photo:o.photo,caption:caption.slice(0,1000),
    reply_markup:{inline_keyboard:rows}});
}
async function directStore(s,e,q) {
  const {uid,op,oid}=q;
  const staff=allowed(e,uid);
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
    if(!staff||!o)return {error:"Order unavailable."};
    if(op==="get")return {o};
    if(uid===o.uid)return {error:"Self approval is blocked."};
    if(op==="reject"&&o.status==="Pending") o.status="Rejected";
    else if(op==="done"&&o.status==="Approved")o.status="Delivered";
    else if(op==="approve"&&o.status==="Pending"){
      if(o.amount!==o.price)return {error:"Amount mismatch. Reconcile with customer before proceeding."};
      o.status="Syncing"; o.approvedBy=uid;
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
    if(o.item){const result=await api(e,"nv_rail_direct",{id:oid,uid:o.uid,item:o.item});o.status=result.queued?"AutoQueued":"Approved";}
    else o.status="Approved";
  }catch{return {error:oid+" • Payment recorded. Supplier queue uncertain. Use Retry Sheet sync; do not deliver or charge again."};}
  await s.put(key,o);
  return {o};
}

function nvZoneInput(text) {
  return text.replace(/^([1-9]\d{0,14}) *\| *([1-9]\d{0,7})$/, "$1 ($2)");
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
    if (q)
      ctx.waitUntil(
        bot(e, "answerCallbackQuery", { callback_query_id: q.id }).catch(
          () => {},
        ),
      );
    const a = await post(e, f.id, {
      id: String(f.id),
      update: u.update_id,
      text: q ? q.data : m.text,
      photo: q ? null : m.photo?.at(-1),
      username: f.username || "",
      cb: !!q,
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
        const hint = {
          WAIT_15: "Wait 15 seconds and reopen /shop.",
          PRICE_CHANGED: "Check current price or coin setup. Reopen /shop.",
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
    else if (st?.step === "quote" && st.smile && st.autoCheck) {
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
    if (!(await post(e,"relay",{gate:true})).ok) return;
    const current = await s.get("state");
    if (current?.token !== st.token || !current.autoCheck || current.exp <= Date.now()) return;
    const retry = Date.now() + (tries < 3 ? 8000 : 15000);
    const last = tries >= 8 || retry >= st.exp - 5000;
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
        await send(e,id,"Could not retrieve the result. No charge. Tap Check account.").catch(()=>{});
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
    const e = this.e,
      s = this.s,
      id = d.id,
      raw = (d.text || "").trim(),
      nav = d.cb ? undefined : replyCommand(raw),
      t = nav || raw,
      [cmd, a, b] = t.split(/\s+/),
      admin = allowed(e, id),
      isOwner = owner(e) === id;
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
    const directButton=key=>e.PAYINFO?[[btn("💳 Direct Buy","direct:"+key)]]:[];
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
        if(r.o.uid===id)return say("Self approval is blocked.");
        const [next,question]=({da:["dc","Bank credit and full reference verified? Approve payment. Eligible Smile.One orders will be queued automatically."],
          dr:["dx","Reject payment? This does not refund a transfer."],dd:["dn","Already delivered to this customer?"]})[act];
        if(r.o.status!==(act==="dd"?"Approved":"Pending"))return say(summary(r.o)+"\nNo change.");
        return say(summary(r.o)+"\n"+question,[[btn("Confirm "+({da:"approval",dr:"rejection",dd:"delivery"})[act],next+":"+oid),btn("Cancel","/cancel")]]);
      }
      const op=({dc:"approve",dx:"reject",ds:"sync",dn:"done"})[act];
      const r=await ledger(e,{uid:id,op,oid});
      if(r.error)return say(r.error);
      const o=r.o;
      const note=o.status==="AutoQueued"?"Payment approved • Smile.One queue. Do not pay again.":o.status==="Approved"?"Payment approved • awaiting manual delivery.":o.status==="Rejected"?"Payment rejected. Contact /support if paid. Do not pay again.":"✅ Delivered";
      const notified=await send(e,o.uid,oid+" • "+o.name+"\n"+note).then(()=>true,()=>false);
      return say(summary(o)+(notified?"":"\nCustomer notification failed. Contact customer.")+"\nCustomer "+o.uid+
        (o.status==="Approved"?"\nDeliver manually once, then mark delivered.":""),
        o.status==="Approved"?[[btn("Mark delivered","dd:"+oid)]]:[]);
    }
    if(valid && d.cb && ((["manual","choice"].includes(st.step)&&t==="direct:"+st.order)||
        (st.step==="quote"&&t==="direct:"+st.token.slice(0,16)))){
      if(!e.PAYINFO)return say("Payment details unavailable.",[home]);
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
    if (cmd === "/menu") {
      await reset();
      return bot(e, "sendMessage", {
        chat_id: id,
        text: "NUVORA • Main menu\nWeb login & more → /start",
        reply_markup: {
          keyboard: replyRows.map(row => row.map(text => ({ text }))),
          resize_keyboard: true,
          is_persistent: true,
        },
      });
    }
    if (nav && valid) await reset();
    if (["/start", "/help", "/cancel"].includes(cmd)) {
      await reset();
      return say(
        "💎 NUVORA  /  Digital Store\n" +
          (e.WELCOME || "ဝယ်ယူလိုသည့်အမျိုးအစားကို ရွေးပါ။"),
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
      const direct=recent.jobs.map(o=>o.oid+" • "+o.name.slice(0,75)+" • "+money(o.price)+" • "+o.status).join("\n");
      const j = await api(e, "get_my_orders", { telegram_id: id }).catch(()=>({orders:null}));
      return say(
        (direct?"Direct Buy • latest 8\n"+direct+"\n\n":"")+"Wallet orders\n" +
          (j.orders===null?"Unavailable":j.orders
            .map(
              (o) =>
                o.order_id +
                " • " +
                o.product_name +
                " • " +
                money(o.amount) +
                " • " +
                o.status,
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
      if (cmd === "/admin")
        return say(
          "/status • /stock • /pricinginit RATE MARKUP • /webadminlogin • /pending • /directpending • /weborders\n/approve DEP-ID or /reject DEP-ID\nOwner • /rkcheck GAME_ID ZONE • /setrate NUMBER • /setmarkup NUMBER • /setprice PRODUCT_ID PRICE • /setcoin PRODUCT_ID COST",
          [[btn("🔐 Admin login", "/webadminlogin")]],
        );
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
      if (isOwner && cmd === "/postprices") {
        if (
          !/^(@[a-zA-Z0-9_]{5,32}|-100[0-9]{6,})$/.test(e.PRICE_CHANNEL || "")
        )
          return say("Set PRICE_CHANNEL first");
        const key = nonce();
        await save({ key, channel: e.PRICE_CHANNEL });
        return say("Publish all active prices to " + e.PRICE_CHANNEL + "?", [
          [btn("Publish", "post:" + key)],
          home,
        ]);
      }
      if (
        isOwner &&
        valid &&
        d.cb &&
        st.channel &&
        st.channel === e.PRICE_CHANNEL &&
        t === "post:" + st.key
      ) {
        await reset();
        const list = (await api(e, "pricing_state")).products.filter(
          (i) => i.active && Number.isSafeInteger(i.price) && i.price > 0,
        );
        let text = "💎 NUVORA • Price List",
          cat = "";
        for (const i of list) {
          const line =
            (cat === i.category ? "" : "\n\n" + i.category) +
            "\n" +
            i.name +
            " • " +
            money(i.price);
          if (text.length + line.length > 3600) {
            await send(e, st.channel, text);
            text = "💎 NUVORA" + (cat === i.category ? "\n" + cat : "");
          }
          text += line;          cat = i.category;
        }
        await send(e, st.channel, text + "\n\n@Nuvoraa_bot");
        return say("Published");
      }
      if (d.cb && /^dep(ok|no):DEP-[A-F0-9]{8,16}$/.test(t)) {
        const dep = t.split(":")[1],
          op = t.startsWith("depok") ? "approve" : "reject";
        return say(
          "Verify bank credit and reference first. Send /" +
            op +
            " " +
            dep +
            " to confirm.",
        );
      }
      if (cmd === "/pending") {
        const j = await api(e, "get_pending_deposits");
        for (const v of j.deposits
          .filter((v) => !String(v.receipt_file_id).startsWith("drive:"))
          .slice(0, 5)) {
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
        return say(j.deposits.length + " pending • showing first 5");
      }
      if(cmd==="/weborders"){
        const j=await api(e,"nv_web_inbox");
        const all=[...j.pending.map(o=>({...o,label:"Receipt"})),...j.manual.map(o=>({...o,label:"Wallet paid"}))];
        const n=/^\d{1,5}$/.test(a)?Number(a):0,part=all.slice(n,n+8);
        const rows=part.map(o=>[btn(o.label+" • "+o.id,"wv:"+o.id)]);
        if(n+8<all.length)rows.push([btn("Next ›","/weborders "+(n+8))]);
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
        ["/approve", "/reject"].includes(cmd) &&
        /^DEP-(?:[A-F0-9]{8}|[A-F0-9]{16})$/i.test(a)
      ) {
        const v = (await api(e, "get_pending_deposits")).deposits.find(
          (x) => x.deposit_id === a,
        );
        if (
          !v ||
          String(v.telegram_id) === id ||
          String(v.receipt_file_id).startsWith("drive:") ||
          (v.note && cmd === "/approve")
        )
          return say(
            "Closed, self approval, duplicate or website deposit. Check ledger.",
          );
        const j = await api(
          e,
          cmd === "/approve" ? "approve_deposit" : "reject_deposit",
          { deposit_id: a, reviewed_by: id },
        );
        await say(a + " • " + j.status);
        return send(e, j.telegram_id, a + " • " + j.status);
      }
      if (
        isOwner &&
        ["/setrate", "/setmarkup", "/setprice", "/setcoin"].includes(cmd)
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
        await api(e, "pricing_change", st.edit);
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
      if(kind==="zone" && !/^\d{1,32}(?:\s+\d{1,32}|\s*\(\d{1,32}\))$/.test(detail))return say("Enter Game ID (Server ID) or GameID|ServerID",[home]);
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
      if (!items.length) return say("No active products. Check Sheet.", [home]);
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
        return page("NUVORA • Categories",rows,"root:"+key+":",k,shop.concat([home]));
      }
      if(key===st.key && op==="ml")return say("🎮 Mobile Legends",ml.map(x=>[btn(x.c,"cat:"+key+":"+x.n)]).concat([[btn("↩ Categories","/shop")]]));
      if(key===st.key && op==="cat" && st.cats[k]){
        const rows=st.items.flatMap((i,n)=>i.category===st.cats[k]?[[btn(i.name+" • "+money(i.price),"buy:"+key+":"+n)]]:[]);
        return page(st.cats[k],rows,"cat:"+key+":"+k+":",pos,mlRank(st.cats[k])>=0?[[btn("↩ Mobile Legends","ml:"+key+":0")]]:[[btn("↩ Categories","/shop")]]);
      }
      if (key === st.key && op === "buy" && st.items[k]) {
        const item = { ...st.items[k], qty: 1 };
        try {
          if(item.manual)throw Error("Manual fulfillment");
          command({ ...item, game_id: "1", server_id: "1" });
        } catch {
          const kind=manualKind(item);
          if(kind==="digital")return review(item);
          await save({step:"details",item});
          return say(item.name+" • "+money(item.price)+"\n"+({
            zone:"Enter Game ID (Server ID) or GameID|ServerID", player:"Enter Player ID",
            fashion:"Confirm stock, size and delivery fee with support first. Enter recipient, phone and delivery address in one line.",
            other:"Enter order details or type Skip. Never send a password or OTP."
          })[kind],[home]);
        }
        await save({ step: "ids", item });
        return say(
          item.name +
            " • " +
            money(item.price) +
            "\nEnter Game ID (Server ID) or GameID|ServerID\nExample 123456789 (1234)",
          [home],
        );
      }
    }
    if (valid && st.step === "ids" && !d.cb && !t.startsWith("/")) {
      const m = nvZoneInput(t).match(
        /^([1-9]\d{0,14})(?:\s+([1-9]\d{0,7})|\s*\(([1-9]\d{0,7})\))$/,
      );
      if (!m) return say("Use Game ID (Server ID) or GameID|ServerID");
      const item = { ...st.item, game_id: m[1], server_id: m[2] || m[3] },
        order = "WAL-"+nonce().slice(0,20).toUpperCase();
      await save({step:"choice",item,order});
      return say([item.name,money(item.price),item.game_id+" ("+item.server_id+")","Choose payment."].join("\n"),
        [...directButton(order),[btn("Buy with Balance","balance:"+order)],home]);
    }
    if(valid && d.cb && st.step==="choice" && t==="balance:"+st.order){
      const item=st.item,token=nonce()+nonce();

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
        quote=await api(e, "cf_checkout", { ...x, step: "rk_quote", item });
      } catch (error) {
        if (error.message === "EXPIRED") await s.delete("walletLogin");
        throw error;
      }
      if(!quote.smile)await relay({ wake: true });
      await save({
        step: "quote",
        smile:!!quote.smile,
        autoCheck:quote.smile ? {id,due:Date.now()+12000,tries:0} : null,
        item,
        token,
        session: login.session,
        exp: Date.now() + 175000,
      });
      return say(
        item.name +
          " • " +
          money(item.price) +
          "\n" +
          item.game_id+" ("+item.server_id+")" +
          (quote.smile ? "\nChecking account automatically. No charge." : "\nNo charge. Check after a few seconds."),
        [[btn("Check account", "check:" + token.slice(0, 16))], home],
      );
    }
    if (valid && st.step === "quote" && d.cb) {
      const key = st.token.slice(0, 16),
        x = { telegram_id: id, token: st.token, session: st.session };
      if (t === "check:" + key) {
        if(!st.smile)await relay({ wake: true });
        const j = await api(e, "cf_checkout", { ...x, step: "rk_result" });
        if (d.autoQuote && (st.exp <= Date.now() || (await s.get("state"))?.token !== st.token)) return;
        if (st.smile && j.lowCoin) {
          await reset();
          return say("Item not available • Wallet မဖြတ်ပါ။",[home]);
        }
        if (j.failed) {
          if (st.smile) await save({...st, autoCheck:null, confirm:false});
          return say("Account verification failed. No charge.", [home]);
        }
        if (d.autoQuote && !j.nick && !j.manualID) {
          if (!d.finalPoll) return;
          return say("Result delayed. No charge.", [[btn("Check","check:"+key)],home]);
        }
        if (!j.nick && !j.manualID)
          return say("Still checking…", [[btn("Check", "check:" + key)], home]);
        const ok = j.mode === "live" && (st.smile ? j.smile===true && !!j.nick : !j.smile && (await info()).ready);
        await save({ ...st, autoCheck:null, confirm: ok });
        return say(
          [
            st.item.name,
            money(st.item.price),
            st.item.game_id + " (" + st.item.server_id + ")",
            j.nick || "MCGG • Verify IDs manually",
            ok ? (st.smile ? "Confirm Wallet to buy • Charged after verified delivery" : "Review before paying") : "Checkout unavailable • No charge",
          ].join("\n"),
          [...(ok ? [[btn("Confirm wallet", "pay:" + key)]] : []), ...(st.smile ? [] : directButton(key)), home],
        );
      }
      if (t === "pay:" + key && st.confirm && (st.smile||(await info()).ready)) {
        await reset();
        const j = await api(e, "cf_checkout", {
          ...x,
          step: "rk_pay",
          confirmWallet: true,
          receiptVersion: 2,
          confirm: true,
        });
        if(!st.smile)await relay({ wake: true });
        return say(
          j.order_id +
            " • " +
            j.status +
            "\n" +
            (j.status === "rk_declined"
              ? "Insufficient balance"
              : j.status==="rk_smile_wait" && st.smile ? "Processing • Wallet charged only after verified delivery. Do not pay again." : "Do not pay again."),
          [home],
        );
      }
    }
    return say("Use /start to refresh. If paid, check /orders first.", [home]);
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
