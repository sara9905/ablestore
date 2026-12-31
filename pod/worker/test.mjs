// Run: node pod/worker/test.mjs
import assert from "node:assert";
import { createHmac } from "node:crypto";
import fs from "node:fs";
const src = fs.readFileSync(new URL("./index.js", import.meta.url), "utf8")
  .replace('import { EmailMessage } from "cloudflare:email";', "class EmailMessage { constructor(f,t,raw){ this.raw = raw; } }");
const w = await import("data:text/javascript," + encodeURIComponent(src));
const rows = new Map(), mail = [];
const DB = { prepare: q => { let a = []; const s = {
  bind: (...x) => (a = x, s),
  run: async () => {
    if (q.startsWith("INSERT")) rows.set(a[0], { id: a[0], items: a[2], total: a[3], customer: a[4], paid: 0, notified: 0 });
    if (q.includes("SET paid")) rows.get(a[0]).paid = 1;
    if (q.includes("SET notified")) rows.get(a[0]).notified = 1;
  },
  first: async () => q.includes("COUNT") ? { n: 0 } : rows.get(a[0]) || null }; return s; } };
const env = { DB, ALLPAY_LOGIN: "pp1", ALLPAY_KEY: "secret", ALLPAY_VAT: "0", LEAD_TO: "o@example.com",
  LEAD_MAIL: { send: async m => mail.push(m.raw) }, ALLOWED_ORIGINS: "https://getablestore.com" };
const hmac = text => createHmac("sha256", "secret").update(text).digest("hex");

assert.equal(await w.sign({ b: 0, a: "x", e: "", f: null, t: true, items: [{ price: 28, name: "n" }], sign: "z" }, "secret"),
  hmac("a=x\nb=0\nitems.0.name=n\nitems.0.price=28\nt=1"));

const customer = { name: "A B", email: "a@example.com", address1: "1 Main St", city: "Austin", state: "tx", zip: "78701" };
const post = (path, body) => w.default.fetch(new Request("https://w.example" + path,
  { method: "POST", headers: { Origin: "https://getablestore.com" }, body: JSON.stringify(body) }), env);

let sent;
globalThis.fetch = async (url, o) => { if (url.endsWith("catalog.json")) return new Response(fs.readFileSync(new URL("../../catalog.json", import.meta.url))); if (url.includes("frankfurter")) return Response.json({ rates: { ILS: 3.378 } }); sent = JSON.parse(o.body); return Response.json({ payment_url: "https://allpay.to/pay/1" }); };
for (const bad of [{ items: [{ slug: "airplane", size: "S", qty: 1 }], customer },
  { items: [{ slug: "offline", size: "M", qty: -1 }], customer },
  { items: [{ slug: "__proto__", size: "M", qty: 1 }], customer },
  { items: [{ slug: "offline", size: "M", qty: 1 }], customer: { ...customer, state: "ZZ" } }])
  assert.equal((await post("/api/checkout", bad)).status, 400);

assert.equal((await post("/api/checkout", { items: [{ slug: "offline", size: "M", qty: 1 }], customer, unit_ils: 1 })).status, 409);
const res = await post("/api/checkout", { unit_ils: 94.58, items: [{ slug: "offline", size: "M", qty: 2, price: 1 }], customer });
assert.deepEqual(await res.json(), { url: "https://allpay.to/pay/1" });
assert.equal(sent.items[0].price, 94.58);
assert.equal(sent.currency_payment, "ILS");
const { sign, ...body } = sent;
assert.equal(sign, await w.sign({ ...body, show: "getpayment" }, "secret"));

const hook = { order_id: sent.order_id, status: 1, amount: 189.16, currency_payment: "ILS" };
assert.equal((await post("/api/allpay-webhook", { ...hook, sign: "bad" })).status, 403);
assert.equal(rows.get(sent.order_id).paid, 0);
const good = { ...hook, sign: await w.sign(hook, "secret") };
for (let i = 0; i < 2; i++) assert.equal((await post("/api/allpay-webhook", good)).status, 200);
assert.equal(mail.length, 1);
assert.match(mail[0], /2 x Offline Tee \(M\)/);
assert.equal((await post("/api/event", { e: "view", p: "offline" })).status, 200);
assert.equal((await post("/api/event", { e: "nope" })).status, 400);
assert.equal((await post("/api/subscribe", { email: "bad" })).status, 400);
assert.equal((await post("/api/subscribe", { email: "a@example.com" })).status, 200);
const foreign = await w.default.fetch(new Request("https://w.example/api/subscribe",
  { method: "POST", headers: { Origin: "https://elsewhere.example" }, body: "{}" }), env);
assert.equal(foreign.status, 403);

// with a mail key the customer gets one confirmation
env.RESEND_KEY = "k";
let receipts = [];
globalThis.fetch = async (url, o) => (receipts.push([url, JSON.parse(o.body)]), Response.json({}));
rows.get(sent.order_id).notified = 0;
assert.equal((await post("/api/allpay-webhook", good)).status, 200);
assert.equal(receipts.length, 1);
assert.deepEqual(receipts[0][1].to, ["a@example.com"]);
console.log("worker tests passed");
