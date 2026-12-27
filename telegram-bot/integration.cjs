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
const store = "https://script.google.com/macros/s/store/exec";
Object.assign(env, {
  LIVE: "YES",
  PAYINFO: "Offline demo",
  SHOP_URL: "https://example.org",
  STORE_SECRET: "s".repeat(64),
  STORE_URL: store,
  WAKE_SECRET: "w".repeat(64),
  RIKKA_BOT_ID: "1",
  RIKKA_USER_ID: "2",
  RIKKA_API_ID: "3",
  RIKKA_API_HASH: "demo",
  RIKKA_SESSION: "demo",
});
let reads = 0,
  balances = 0,
  payments = 0,
  held = 0,
  stage = 0,
  finished = 0;
const item = {
  active: true,
  id: "sku",
  name: "86 Diamonds",
  category: "♟ MCGG Diamond",
  price: 4500,
  coin_cost: 39,
  qty: 1,
  game_id: "123",
  server_id: "456",
};
const result = (obj) => Response.json({ ok: true, ...obj });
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
            ...(n === "worker.js"
              ? {
                  contents:
                    fs
                      .readFileSync("out/" + n, "utf8")
                      .replace(
                        "async function ask(",
                        "async function unusedAsk(",
                      ) +
                    "\nasync function ask(e,cmd){if(!cmd)return true;if(cmd!=='.mcgg 123 (456) 86')throw Error('cmd');return '==== Transaction Report ====\\nUID: 123 (456)\\nName: Test\\nOrder: 86 Diamonds\\nSN: TEST111\\nTime: noon\\nAmount: 39'}".replace(
                      "Amount: 39",
                      process.env.BAD_RECEIPT ? "Amount: 35" : "Amount: 39",
                    ),
                }
              : {}),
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
            return result({
              owner: "123",
              version: "live1",
              open: 0,
              products: [[item.id, item.price, item.category, item.name]],
            });
          }
          if (r.url === store) {
            assert.equal(b.secret, env.STORE_SECRET);
            switch (b.action) {
              case "nv_health":
                return result({ missing: [], folder: true });
              case "pricing_state":
                reads++;
                return result({ products: [item] });
              case "get_balance":
                return result({ balance: ++balances });
              case "final_issue":
                return result({ token: "f".repeat(64) });
              case "rk_quote":
                assert.equal(b.session, "f".repeat(64));
                return result({});
              case "rk_result":
                return result({ mode: "live", manualID: true });
              case "rk_pay":
                payments++;
                stage = 1;
                return result({
                  order_id: "W1234567890123456",
                  status: "rk_ready",
                });
              case "rk_next":
                if (stage === 1) {
                  stage = 2;
                  return result({
                    sale: {
                      id: "W1234567890123456",
                      item,
                      cost: 39,
                      uid: "123",
                    },
                  });
                }
                return result({});
              case "rk_hold":
                held++;
                return result({});
              case "rk_finish":
                assert.equal(b.sn, "TEST111");
                finished++;
                return result({});
              default:
                throw Error(b.action);
            }
          }
          if (m === "sendMessage") sent.push(b);
          if (m === "setWebhook") assert.equal(b.url, domain + "/telegram");
          return Response.json({
            ok: true,
            result: { username: "Nuvoraa_bot" },
          });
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
    assert.equal((await req("/install-live", {}, key)).status, 403);
    const installed = await req("/install-live", {}, env.WAKE_SECRET);
    assert.equal(await installed.text(), "LIVE_INSTALLED");
    assert.equal((await req("/telegram", {}, "bad")).status, 403);
    const shop = await step("/start");
    await req("/telegram", message(n, "/start"));
    await delay(300);
    assert.equal(sent.length, 1);
    const cat = await step(shop, true),
      item = await step(cat, true);
    await step(item, true);
    const pay = await step(await step("123 (456)"), true);
    assert.match(pay, /^pay:/);
    await step(pay, true);
    await step(pay, true);
    for (let i = 0; i < 80 && !held && !finished; i++) await delay(50);
    if (process.env.BAD_RECEIPT) {
      assert.equal(held, 1);
      assert.equal(finished, 0);
      assert.equal(payments, 1);
      console.log("PASS malformed supplier report held without retry");
      return;
    }
    assert.equal(held, 0);
    assert.equal(payments, 1);
    assert.equal(finished, 1);
    assert.equal((await req("/pause-live", {}, env.WAKE_SECRET)).status, 200);
    assert.equal((await req("/telegram", message(++n, "/start"))).status, 503);
    console.log(
      "PASS install, authentication, replay, duplicate callback, MCGG delivery, pause",
    );
  } finally {
    await mf.dispose();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
