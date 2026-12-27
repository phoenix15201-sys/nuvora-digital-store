import assert from "node:assert/strict";
import { command, verify, nick } from "./rules.js";
const item = {
  qty: 1,
  game_id: "123",
  server_id: "456",
  name: "172 Diamonds",
  category: "💎 Normal Diamond",
};
const cmd = command(item);
assert.equal(cmd, ".ml 123 (456) 172");
assert.equal(
  command({ ...item, category: "♟ MCGG Diamond" }),
  ".mcgg 123 (456) 172",
);
assert.equal(
  command({ ...item, category: "💎 Double Diamond", name: "50+50" }),
  ".ml 123 (456) 55",
);
assert.throws(() => command({ ...item, game_id: "1\n.ml 111" }));
assert.throws(() => command({ ...item, qty: 2 }));
const j = { game: 123, zone: 456 },
  profile =
    "| UID: 123 (456) |\n| Nick: demo |\n| Country: India |\n|50+50:x|WEB:v|\n|150+150:v|MEB:x|\n|250+250:v|TW:x|\n|500+500:x|WDP:x|";
assert.equal(nick(j, profile), "demo");
assert.equal(nick({ ...j, game: 42 }, profile), "");
const msg =
  "==== Transaction Report ====\nUID: 123 (456)\nName: demo\nOrder: 172 Diamonds\nSN: ABCDEFG\nTime: 9 AM\nAmount: 99.4";
assert.equal(verify(cmd, msg, 99.4), "ABCDEFG");
for (const bad of [
  msg + "\nFailed",
  msg + "\nAmount: 99.4",
  msg.replace("123", "124"),
  msg.replace("172", "173"),
])
  assert.throws(() => verify(cmd, bad, 99.4));
assert.throws(() => verify(cmd, msg, 98));
console.log(
  "PASS routes, role matching, malformed IDs, receipt checks and cost mismatch",
);
// Supply a mock transport so Node never contacts Telegram or Apps Script.
const fs = await import("node:fs");
const src = fs
  .readFileSync("worker.js", "utf8")
  .replace(
    /import .* from "\.\/supplier.js";/,
    'const ask=async()=>{throw Error("unexpected supplier call")}',
  )
  .replace(
    /import .* from "\.\/rules.js";/,
    "const {command}=globalThis.testRules",
  );
globalThis.testRules = { command };
const { Box } = await import(
  "data:text/javascript;base64," + Buffer.from(src).toString("base64")
);
const store = new Map(),
  e = {
    OWNER_ID: "123",
    BOT_TOKEN: "test",
    SHOP_SECRET: "test",
    GAS_URL: "https://script.google.com/macros/s/test/exec",
    LIVE: "YES",
  };
const user = new Box(
  {
    storage: {
      get: (k) => store.get(k),
      put: (k, v) => store.set(k, v),
      delete: (k) => store.delete(k),
    },
  },
  e,
);
const catalog = new Box({ storage: {} }, e);
e.BOX = {
  idFromName: (x) => x,
  get: () => ({ fetch: (url, opt) => catalog.fetch(new Request(url, opt)) }),
};
const sent = [];
globalThis.fetch = async (u, o) => {
  const b = JSON.parse(o.body);
  if (u.startsWith("https://api.telegram.org/")) {
    sent.push(b);
    return Response.json({ ok: true, result: {} });
  }
  if (b.action === "pricing_state")
    return Response.json({
      ok: true,
      products: [{ ...item, price: 500, id: "sku", active: true }],
    });
  if (b.action === "cf_checkout" && b.step === "rk_quote")
    return Response.json({ ok: true });
  if (b.action === "cf_checkout" && b.step === "rk_result")
    return Response.json({ ok: true, nick: "demo", mode: "preview" });
  throw Error("unexpected payment request");
};
const enter = (text, cb = false) => user.handle({ id: "123", text, cb });
const first = () =>
  sent.at(-1).reply_markup.inline_keyboard[0][0].callback_data;
await enter("/start");
await enter(first(), true);
await enter(first(), true);
await enter(first(), true);
await enter("123 (456)");
await enter(first(), true);
assert.match(sent.at(-1).text, /Preview/);
assert.equal(await user.ready(), false);
await enter("/deposit");
assert.match(sent.at(-1).text, /unavailable/);
console.log("PASS Telegram preview, category, item, player, no payment");

let hits = 0;
globalThis.fetch = async () => {
  hits++;
  await new Promise((r) => setTimeout(r, 15));
  return Response.json({
    ok: true,
    products: [
      { ...item, id: "sku", price: 500, active: true, coin_cost: 44 },
      { id: "off", price: 123, active: false },
    ],
  });
};
const read = async (refresh = false) => {
  const r = await e.BOX.get().fetch("https://internal", {
    method: "POST",
    body: JSON.stringify({ catalog: true, refresh }),
  });
  assert.equal(r.status, 200);
  return r.json();
};
catalog.cached = null;
const batches = await Promise.all(Array.from({ length: 30 }, () => read()));
assert.equal(hits, 1);
assert.equal(batches[0].length, 1);
assert.deepEqual(Object.keys(batches[0][0]).sort(), [
  "category",
  "id",
  "name",
  "price",
]);
await read();
assert.equal(hits, 1);
await read(true);
assert.equal(hits, 2);
catalog.cached.until = 0;
await read();
assert.equal(hits, 3);
console.log(
  "PASS 30 concurrent catalog reads → 1 upstream call, private fields excluded, refresh, expiry",
);
