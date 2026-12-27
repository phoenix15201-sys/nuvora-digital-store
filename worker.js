const RELEASE_APPROVED = false;
import { ask } from "./supplier.js";
import { command, nick, verify } from "./rules.js";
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
  if (
    !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(
      e.GAS_URL,
    ) ||
    !e.SHOP_SECRET
  )
    throw Error("GAS config");
  const r = await fetch(e.GAS_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...args, action, secret: e.SHOP_SECRET }),
    signal: AbortSignal.timeout(25000),
  });
  const j = await r.json().catch(() => {
    throw Error("GAS_RESPONSE");
  });
  if (!r.ok || !j?.ok) {
    const msg = String(j?.error || "");
    if (/unauthorized/i.test(msg)) throw Error("SHOP_SECRET");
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
export default {
  async scheduled(_, e) {
    if (e.LIVE === "YES" && RELEASE_APPROVED)
      await post(e, "relay", { wake: true });
  },
  async fetch(r, e, ctx) {
    const path = new URL(r.url).pathname;
    if (path === "/" && r.method === "GET")
      return resp("NUVORA • Cloud preview 0.2");
    if (r.method !== "POST") return resp("Missing", 404);
    if (path === "/wake" && equal(r.headers.get("x-nuvora-key"), e.WAKE_SECRET))
      return post(e, "relay", { wake: true });
    if (path === "/install") return resp("INSTALL_LOCKED", 403);
    if (path === "/diagnose") {
      if (!equal(r.headers.get("x-nuvora-key"), e.WAKE_SECRET)) return resp("WAKE_KEY_ERROR",403);
      if (!e.GAS_URL) return resp("GAS_URL_MISSING",400);
      if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(e.GAS_URL)) return resp("GAS_URL_FORMAT",400);
      if (!e.SHOP_SECRET) return resp("SHOP_SECRET_MISSING",400);
      if (!/^[a-f0-9]{64}$/.test(e.SHOP_SECRET)) return resp("SHOP_SECRET_FORMAT",400);
      try {
        const q = await fetch(e.GAS_URL, {
          method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({action:"cf_status",secret:e.SHOP_SECRET}),
          signal:AbortSignal.timeout(25000)
        });
        if (!q.ok) return resp("GOOGLE_HTTP_"+q.status,502);
        if (q.url.startsWith("https://accounts.google.com/")) return resp("GOOGLE_LOGIN",502);
        const raw = await q.text();
        let j;
        try { j = JSON.parse(raw); }
        catch { return resp(raw.trim().startsWith("<")?"GOOGLE_HTML":"GOOGLE_NON_JSON",502); }
        if (j?.error === "Unauthorized") return resp("CHECK_SHOP_SECRET_AND_OWNER_ID",502);
        if (!j?.ok || j.mode!=="preview" || !j.web) return resp("CHECK_PROJECT_VERSION",502);
        return resp("GAS_OK");
      } catch(ex) {
        return resp(["TimeoutError","AbortError"].includes(ex.name)?"GOOGLE_TIMEOUT":"GOOGLE_FETCH_ERROR",502);
      }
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
    if ((e.LIVE !== "YES" || !RELEASE_APPROVED) && String(f.id) !== owner(e))
      return resp();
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
                  .map(({ id, name, category, price }) => ({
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
      return resp("Cleared");
    }
    if (d.wake || d.probe) {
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
  async ready() {
    return (
      this.e.LIVE === "YES" &&
      RELEASE_APPROVED &&
      Number(await this.s.get("verified")) > Date.now() - 86400000 &&
      !(await this.s.get("block"))
    );
  }
  async alarm() {
    const s = this.s,
      e = this.e;
    if (await s.get("relay")) {
      this.active = true;
      try {
        await this.relay();
      } catch {
        await s.delete("verified");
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
        await this.handle(d);
      } catch (err) {
        const hint = {
          WAIT_15: "Wait 15 seconds and reopen /shop.",
          PRICE_CHANGED: "Price or coin setup changed. Use /refresh.",
          EXPIRED: "Account check expired. Reopen /shop.",
          RIKKA_OFFLINE: "Check Rikka secrets and Apps Script wake settings.",
          GAS_RESPONSE: "Check /exec deployment access.",
          SHOP_SECRET: "Check SHOP_SECRET.",
          CATALOG: "Check Sheet Product and /exec settings.",
          cf_checkout:
            "Check product, game IDs, backend preview settings or /status.",
        }[err.message];
        if (hint && !RELEASE_APPROVED) {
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
    const stale = [...(await s.list({ prefix: "seen:", limit: 60 }))]
      .filter(([, ts]) => ts < Date.now() - 172800000)
      .map(([k]) => k);
    if (stale.length) await s.delete(stale);
    const st = await s.get("state");
    if (st && st.exp < Date.now()) await s.delete("state");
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
      await alert(
        e,
        "✅ Rikka role validated • " +
          name +
          " • No purchase. Valid for 24 hours.",
      );
    }
    if (
      (e.LIVE !== "YES" || !RELEASE_APPROVED) &&
      (await api(e, "cf_status")).mode !== "preview"
    )
      return;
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
      if (!name) throw Error("role");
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
      if (j.uid)
        await send(
          e,
          j.uid,
          "Order " + j.id + " • Under review. Do not pay again.",
        ).catch(() => {});
      return;
    }
    await s.delete("block");
    await s.setAlarm(Date.now() + 300);
    if (j.uid)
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
      t = (d.text || "").trim(),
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
    if (["/start", "/help", "/cancel"].includes(cmd)) {
      await reset();
      return say(
        "💎 NUVORA  /  Digital Store\n" +
          (e.WELCOME || "ဝယ်ယူလိုသည့်အမျိုးအစားကို ရွေးပါ။"),
        [
          [btn("🛍 Shop", "/shop"), btn("💳 Balance", "/balance")],
          [btn("📥 Deposit", "/deposit"), btn("📦 Orders", "/orders")],
          [btn("🔑 Web login", "/weblogin"), btn("Support", "/support")],
          ...shop,
          ...(admin ? [[btn("Admin", "/admin")]] : []),
        ],
      );
    }
    if (cmd === "/support")
      return say(e.SUPPORT || "Contact store admin.", shop);
    if (cmd === "/myid") return say(id);
    if (cmd === "/balance")
      return say(
        "💳 Wallet • " +
          money((await api(e, "get_balance", { telegram_id: id })).balance),
        [home],
      );
    if (cmd === "/orders" || cmd === "/myorders") {
      const j = await api(e, "get_my_orders", { telegram_id: id });
      return say(
        "Wallet orders\n" +
          (j.orders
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
    if (
      (e.LIVE !== "YES" || !RELEASE_APPROVED) &&
      ["/weblogin", "/webadminlogin"].includes(cmd)
    )
      return say("Website login disabled for test bot.");
    if (cmd === "/weblogin" || (cmd === "/webadminlogin" && admin)) {
      if ((await s.get("login")) > Date.now() - 30000)
        return say("Wait 30 seconds.");
      await s.put("login", Date.now());
      const j = await api(e, "final_issue", {
        telegram_id: id,
        role: cmd === "/weblogin" ? "customer" : "admin",
      });
      if (!/^[a-f0-9]{64}$/.test(j.token)) throw Error("login");
      return say("Private login • Do not share\n" + j.token, shop);
    }
    if (admin && (e.LIVE !== "YES" || !RELEASE_APPROVED) && cmd === "/admin")
      return say(
        "/status • /refresh • /rkcheck GAME_ID ZONE • Test mode. No payments.",
      );
    if (
      admin &&
      (e.LIVE !== "YES" || !RELEASE_APPROVED) &&
      [
        "/resolve",
        "/approve",
        "/reject",
        "/setrate",
        "/setmarkup",
        "/setcoin",
        "/setprice",
        "/pending",
        "/weborders",
      ].includes(cmd)
    )
      return say("Disabled in preview.");
    if (admin) {
      if (cmd === "/admin")
        return say(
          "/status • /webadminlogin • /pending • /weborders\n/approve DEP-ID or /reject DEP-ID\nOwner • /rkcheck GAME_ID ZONE • /setrate NUMBER • /setmarkup NUMBER • /setprice PRODUCT_ID PRICE • /setcoin PRODUCT_ID COST",
        );
      if (cmd === "/status") {
        const j = await api(e, "cf_status"),
          i = await info();
        return say(
          "Backend " +
            j.mode +
            " • Web " +
            j.web +
            " • Role check " +
            (i.roleOK ? "passed" : "not verified") +
            " • Payment " +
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
        await api(e, b === "CLOSED" ? "rk_closed" : "rk_finish", {
          id: a,
          sn: b,
        });
        return say(await (await relay({ unblock: a })).text());
      }
      if (cmd === "/pending") {
        const j = await api(e, "get_pending_deposits");
        for (const v of j.deposits.slice(0, 5)) {
          const caption = [
            v.deposit_id,
            v.telegram_id,
            money(v.amount),
            v.transaction_last4_5,
            v.note,
          ].join(" • ");
          if (v.receipt_file_id.startsWith("drive:"))
            await say(caption + " • Website admin");
          else
            await bot(e, "sendPhoto", {
              chat_id: id,
              photo: v.receipt_file_id,
              caption,
            });
        }
        return say(j.deposits.length + " pending • showing first 5");
      }
      if (cmd === "/weborders") {
        const j = await api(e, "web_list");
        return say(
          "Review in website admin\n" +
            j.orders.map((x) => x.id + " • " + money(x.total)).join("\n"),
          shop,
        );
      }
      if (
        ["/approve", "/reject"].includes(cmd) &&
        /^DEP-[A-F0-9]{8}$/i.test(a)
      ) {
        const v = (await api(e, "get_pending_deposits")).deposits.find(
          (x) => x.deposit_id === a,
        );
        if (
          !v ||
          String(v.telegram_id) === id ||
          v.receipt_file_id.startsWith("drive:") ||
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
      if (e.LIVE !== "YES" || !RELEASE_APPROVED || !e.PAYINFO)
        return say("Deposit unavailable in preview.");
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
      RELEASE_APPROVED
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
    if (cmd === "/shop" || cmd === "/prices" || (cmd === "/refresh" && admin)) {
      const r = await post(e, "public-catalog", {
        catalog: true,
        refresh: cmd === "/refresh",
      });
      if (!r.ok) throw Error("CATALOG");
      const items = await r.json();
      if (!items.length) return say("No active products. Check Sheet.", [home]);
      const cats = [...new Set(items.map((i) => i.category))],
        key = nonce().slice(0, 10);
      await save({ key, items, cats });
      return say(
        "NUVORA • Categories",
        cats
          .slice(0, 85)
          .map((c, k) => [btn(c, "cat:" + key + ":" + k)])
          .concat(shop, [home]),
      );
    }
    if (d.cb && valid && st.items) {
      const [op, key, k] = t.split(":");
      if (key === st.key && op === "cat" && st.cats[k])
        return say(
          st.cats[k],
          st.items
            .map((i, n) =>
              i.category === st.cats[k]
                ? [btn(i.name + " • " + money(i.price), "buy:" + key + ":" + n)]
                : null,
            )
            .filter(Boolean)
            .slice(0, 90)
            .concat([[btn("↩ Categories", "/shop")]]),
        );
      if (key === st.key && op === "buy" && st.items[k]) {
        const item = { ...st.items[k], qty: 1 };
        try {
          command({ ...item, game_id: "1", server_id: "1" });
        } catch {
          return say(
            item.name + " • " + money(item.price) + "\nContinue on website.",
            shop.concat([home]),
          );
        }
        await save({ step: "ids", item });
        return say(
          item.name +
            " • " +
            money(item.price) +
            "\nEnter Game ID (Server ID)\nExample 123456789 (1234)",
          [home],
        );
      }
    }
    if (valid && st.step === "ids" && !d.cb && !t.startsWith("/")) {
      const m = t.match(
        /^([1-9]\d{0,14})(?:\s+([1-9]\d{0,7})|\s*\(([1-9]\d{0,7})\))$/,
      );
      if (!m) return say("Use Game ID (Server ID)");
      const item = { ...st.item, game_id: m[1], server_id: m[2] || m[3] },
        token = nonce() + nonce();
      await reset();
      const x = { telegram_id: id, token };
      await api(e, "cf_checkout", { ...x, step: "rk_quote", item });
      await save({ step: "quote", item, token, exp: Date.now() + 175000 });
      return say(
        item.name +
          " • " +
          money(item.price) +
          "\n" +
          t +
          "\nNo charge. Check after a few seconds.",
        [[btn("Check account", "check:" + token.slice(0, 16))], home],
      );
    }
    if (valid && st.step === "quote" && d.cb) {
      const key = st.token.slice(0, 16),
        x = { telegram_id: id, token: st.token };
      if (t === "check:" + key) {
        const j = await api(e, "cf_checkout", { ...x, step: "rk_result" });
        if (j.failed)
          return say("Account verification failed. No charge.", [home]);
        if (!j.nick && !j.manualID)
          return say("Still checking…", [[btn("Check", "check:" + key)], home]);
        const ok = j.mode === "live" && (await info()).ready;
        await save({ ...st, confirm: ok });
        return say(
          [
            st.item.name,
            money(st.item.price),
            st.item.game_id + " (" + st.item.server_id + ")",
            j.nick || "MCGG • Verify IDs manually",
            ok ? "Review before paying" : "Preview • No charge",
          ].join("\n"),
          [...(ok ? [[btn("Confirm wallet", "pay:" + key)]] : []), home],
        );
      }
      if (t === "pay:" + key && st.confirm && (await info()).ready) {
        await reset();
        const j = await api(e, "cf_checkout", {
          ...x,
          step: "rk_pay",
          confirm: true,
        });
        return say(
          j.order_id +
            " • " +
            j.status +
            "\n" +
            (j.status === "rk_declined"
              ? "Insufficient balance"
              : "Do not pay again."),
          [home],
        );
      }
    }
    return say("Use /start to refresh. If paid, check /orders first.", [home]);
  }
}
