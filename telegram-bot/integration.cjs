const { Miniflare, Response } = require("miniflare"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const sent = [],
  calls = [],
  key = "a".repeat(48),
  code = "b".repeat(48),
  domain = "https://nuvora-cloud.test.workers.dev";
const gas = "https://script.google.com/macros/s/test/exec";
const env = {
  OWNER_ID: "123",
  BOT_TOKEN: "test",
  WEBHOOK_SECRET: code,
  WAKE_SECRET: key,
  SHOP_SECRET: key,
  GAS_URL: gas,
  PUBLIC_URL: domain,
  PREVIEW_BOT_USERNAME: "demo_bot",
};
const vm = require("node:vm"),
  cache = new Map();
let reads = 0,
  balances = 0;
const c = {
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  SpreadsheetApp: { flush() {} },
  CacheService: {
    getScriptCache: () => ({
      get: (k) => cache.get(k),
      put: (k, v) => cache.set(k, v),
      remove: (k) => cache.delete(k),
    }),
  },
};
vm.createContext(c);
vm.runInContext(fs.readFileSync("../backend/Code.gs", "utf8"), c);
Object.assign(c, {
  output: (v) => v,
  secret_: () => key,
  finalProps_: () => ({
    getProperty: (k) =>
      k === "RIKKA_WEB_MODE"
        ? "preview"
        : k === "NUVORA_WORKER_URL"
          ? domain
          : "yes",
  }),
  webToken_: (b) => b.token,
  pricingConfig_: () => ({}),
  pricingSheet_: () => 0,
  pricingRecord_: (p) => p,
  pricingRows_: () => [
    {
      active: true,
      id: "sku",
      price: 4500,
      coin_cost: 39,
      category: "♟ MCGG Diamond",
      name: "86 Diamonds",
    },
  ],
  getBalanceFast_: () => ({ ok: true, balance: ++balances }),
});
const route = (b) => c.doPost({ postData: { contents: JSON.stringify(b) } });
assert.equal(route({ action: "cf_status", secret: "wrong" }).ok, false);
let mf = new Miniflare(
  require("miniflare").convertV4MiniflareOptions({
    cf: false,
    workers: [
      {
        name: "preview",
        modulesRoot: "out",
        modules: fs
          .readdirSync("out")
          .filter((n) => /\.(wasm|js)$/.test(n))
          .map((n) => ({
            type: n.endsWith(".js") ? "ESModule" : "CompiledWasm",
            path: "out/" + n,
          }))
          .sort((a, b) => b.type.localeCompare(a.type)),
        compatibilityDate: "2026-04-01",
        compatibilityFlags: ["nodejs_compat"],
        durableObjects: { BOX: { className: "Box", useSQLite: true } },
        bindings: env,
        outboundService: async (r) => {
          const b = await r.json(),
            m = r.url.split("/").pop();
          calls.push(m);
          if (r.url === gas) {
            assert.equal(b.secret, key);
            if (b.action === "pricing_state") {
              reads++;
              await delay(200);
            }
            if (
              ![
                "cf_status",
                "pricing_state",
                "cf_checkout",
                "get_balance",
              ].includes(b.action) ||
              b.step === "rk_pay"
            )
              throw Error("unplanned");
            const result = route(b);
            if (!result.ok) console.log(result.error);
            return Response.json(result);
          }
          if (m === "sendMessage") sent.push(b);
          if (m === "setWebhook") assert.equal(b.url, domain + "/telegram");
          return Response.json({ ok: true, result: { username: "demo_bot" } });
        },
      },
    ],
  }),
);
async function req(p, b, k = code) {
  return mf.dispatchFetch(domain + p, {
    method: "POST",
    headers: { "X-Nuvora-Key": k, "X-Telegram-Bot-Api-Secret-Token": k },
    body: JSON.stringify(b),
  });
}
let n = 0;
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const message = (id, text) => ({
  update_id: id,
  message: { from: { id: 123 }, chat: { type: "private", id: 123 }, text },
});
async function step(text, cb = false) {
  const u = message(++n, text);
  if (cb) {
    u.callback_query = {
      id: "demo",
      data: text,
      message: u.message,
      from: u.message.from,
    };
    delete u.message;
  }
  const count = sent.length;
  const res = await req("/telegram", u);
  assert.equal(res.status, 200);
  for (let i = 0; i < 55 && sent.length === count; i++) await delay(60);
  assert.equal(sent.length, count + 1);
  console.log(sent.at(-1).text.slice(0, 85));
  return sent.at(-1).reply_markup?.inline_keyboard[0][0].callback_data;
}
(async () => {
  try {
    assert.equal((await req("/install", {}, key)).status, 200);
    assert.equal((await req("/telegram", {}, "bad")).status, 403);
    const shop = await step("/start");
    await req("/telegram", message(n, "/start"));
    await delay(300);
    assert.equal(sent.length, 1);
    const cat = await step(shop, true),
      item = await step(cat, true);
    await step(item, true);
    await step(await step("123 (456)"), true);
    assert.match(sent.at(-1).text, /Preview/);
    await step("/shop");
    assert.equal(reads, 1);
    await step("/refresh");
    assert.equal(reads, 2);
    await step("/balance");
    await step("/balance");
    assert.equal(balances, 2);
    await step("/status");
    await step("/rkcheck 123 456");
    console.log(
      "PASS runtime mock install/webhook, SQLite alarms, replay, menu, MCGG preview, missing Rikka",
    );
  } finally {
    await mf.dispose();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
