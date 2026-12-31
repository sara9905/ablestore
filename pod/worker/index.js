// Ablestore checkout on Cloudflare Workers: cart -> Allpay payment page -> paid order emailed to the owner.
// Bindings: DB (D1), LEAD_MAIL (send_email). Vars: ALLOWED_ORIGINS, FORM_FROM, LEAD_TO, ALLPAY_VAT.
// Secrets: ALLPAY_LOGIN, ALLPAY_KEY. API: https://allpay.to/docs/api-reference.htm (mode=api16).
import { EmailMessage } from "cloudflare:email";

const SITE = "https://getablestore.com";
const PRICE = 28;
// slug -> [title, sizes], published by build_store.py, so new designs need no worker update.
let shelf = null;
async function products() {
  if (shelf && Date.now() - shelf.at < 600e3) return shelf.list;
  try {
    const res = await fetch(`${SITE}/catalog.json`);
    const list = await res.json();
    if (res.ok && Object.keys(list).length) shelf = { list, at: Date.now() };
  } catch (e) { console.log("catalog failed", e?.message); }
  return shelf?.list ?? null;
}
const STATES = new Set("AL AK AZ AR CA CO CT DC DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" "));

// Shekels per dollar (European Central Bank reference rate), cached for an hour.
let cached = null;
async function usdIls() {
  if (cached && Date.now() - cached.at < 3600e3) return cached.rate;
  try {
    const res = await fetch("https://api.frankfurter.dev/v1/latest?base=USD&symbols=ILS");
    const rate = (await res.json())?.rates?.ILS;
    if (rate > 1 && rate < 10) cached = { rate, at: Date.now() };
  } catch (e) { console.log("rate failed", e?.message); }
  return cached?.rate ?? null;
}
const unitIls = rate => Math.round(PRICE * rate * 100) / 100;

const clean = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, n);

// name=value lines of every non-empty field, sorted by name (Allpay signature rules).
function flatten(value, path, out) {
  if (value === null || value === undefined || value === "") return out;
  if (typeof value === "object") {
    for (const [k, v] of Object.entries(value)) flatten(v, path ? `${path}.${k}` : k, out);
  } else {
    out.push([path, typeof value === "boolean" ? (value ? "1" : "0") : String(value)]);
  }
  return out;
}
export async function sign(params, key) {
  const text = flatten(params, "", []).filter(([n]) => n !== "sign")
    .sort(([a], [b]) => (a < b ? -1 : 1)).map(([n, v]) => `${n}=${v}`).join("\n");
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(text));
  return [...new Uint8Array(mac)].map(b => b.toString(16).padStart(2, "0")).join("");
}

const table = env => env.DB.prepare(
  "CREATE TABLE IF NOT EXISTS shop_orders (id TEXT PRIMARY KEY, created INTEGER, items TEXT, total REAL, " +
  "customer TEXT, paid INTEGER DEFAULT 0, notified INTEGER DEFAULT 0)").run();

export function readOrder(data, list) {
  const items = [];
  if (!Array.isArray(data?.items) || !data.items.length || data.items.length > 20) return { error: "Your cart is empty." };
  for (const it of data.items) {
    const p = Object.hasOwn(list, it?.slug) ? list[it.slug] : null;
    const qty = Number(it?.qty);
    if (!p || !p[1].includes(it.size) || !Number.isInteger(qty) || qty < 1 || qty > 10) return { error: "Please check your cart." };
    items.push({ name: `${p[0]} (${it.size})`, qty });
  }
  const c = data.customer || {};
  const customer = {
    name: clean(c.name, 100), email: clean(c.email, 120), phone: clean(c.phone, 30), address1: clean(c.address1, 120),
    address2: clean(c.address2, 120), city: clean(c.city, 60), state: clean(c.state, 2).toUpperCase(), zip: clean(c.zip, 10),
  };
  if (!customer.name || !customer.address1 || !customer.city) return { error: "Please fill in your name and address." };
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(customer.email)) return { error: "Please check your email address." };
  if (!STATES.has(customer.state) || !/^\d{5}(-\d{4})?$/.test(customer.zip)) return { error: "We ship to US addresses only. Check the state and ZIP code." };
  return { items, customer, total: items.reduce((s, i) => s + i.qty * PRICE, 0) };
}

async function checkout(req, env) {
  let data;
  try { data = await req.json(); } catch { return [{ error: "Invalid request." }, 400]; }
  const list = await products();
  if (!list) return [{ error: "The shop is briefly unavailable. Please try again." }, 502];
  const o = readOrder(data, list);
  if (o.error) return [{ error: o.error }, 400];
  const rate = await usdIls();
  if (!rate) return [{ error: "Could not get today's exchange rate. Please try again." }, 502];
  const price = unitIls(rate);
  if (Number(data.unit_ils) !== price) return [{ error: "The exchange rate changed. Check the new total and pay again.", rate }, 409];
  const total = Math.round(o.items.reduce((s, i) => s + i.qty * price, 0) * 100) / 100;
  await table(env);
  const recent = await env.DB.prepare("SELECT COUNT(*) n FROM shop_orders WHERE created > ?").bind(Date.now() - 3600e3).first();
  if (recent.n >= 100) return [{ error: "Too many orders right now. Please try again later." }, 429];
  const id = "y" + crypto.randomUUID().replaceAll("-", "").slice(0, 24);
  await env.DB.prepare("INSERT INTO shop_orders (id, created, items, total, customer) VALUES (?,?,?,?,?)")
    .bind(id, Date.now(), JSON.stringify(o.items), total, JSON.stringify(o.customer)).run();
  const body = {
    login: env.ALLPAY_LOGIN, order_id: id,
    items: o.items.map(i => ({ name: i.name, qty: i.qty, price, vat: Number(env.ALLPAY_VAT) })),
    currency_display: "ILS", currency_payment: "ILS", lang: "EN",
    client_name: o.customer.name, client_email: o.customer.email, client_tehudat: "000000000",
    success_url: `${SITE}/thanks/`, backlink_url: `${SITE}/`,
    webhook_url: `${new URL(req.url).origin}/api/allpay-webhook`,
  };
  body.sign = await sign({ ...body, show: "getpayment" }, env.ALLPAY_KEY);
  const res = await fetch("https://allpay.to/app/?show=getpayment&mode=api16", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({}));
  if (!out.payment_url) {
    console.log("allpay error", out.error_code, out.error_msg);
    return [{ error: "Payment could not be started. Please try again or email us." }, 502];
  }
  return [{ url: out.payment_url }, 200];
}

async function webhook(req, env) {
  let p;
  try { p = await req.json(); } catch { return new Response("bad request", { status: 400 }); }
  if (!env.ALLPAY_KEY || typeof p?.sign !== "string" || p.sign !== await sign(p, env.ALLPAY_KEY)) return new Response("bad signature", { status: 403 });
  if (Number(p.status) !== 1) return new Response("ok");
  await table(env);
  const row = await env.DB.prepare("SELECT * FROM shop_orders WHERE id = ?").bind(String(p.order_id)).first();
  if (!row) return new Response("ok");
  await env.DB.prepare("UPDATE shop_orders SET paid = 1 WHERE id = ?").bind(row.id).run();
  if (row.notified) return new Response("ok");
  const c = JSON.parse(row.customer);
  const text = [
    `Order ${row.id} is PAID: ${p.amount} ${p.currency_payment || p.currency || ""}`, "",
    ...JSON.parse(row.items).map(i => `${i.qty} x ${i.name}`), "",
    c.name, c.address1, c.address2, `${c.city}, ${c.state} ${c.zip}`, "USA", c.email, c.phone, "",
    "Next: create this order in Printify, then send the customer the tracking link.",
  ].join("\r\n");
  const from = env.FORM_FROM || "forms@getablestore.com";
  const raw = [`From: Ablestore <${from}>`, `To: <${env.LEAD_TO}>`, `Reply-To: <${c.email}>`, `Subject: Paid order ${row.id}`,
    `Message-ID: <${row.id}@getablestore.com>`, `Date: ${new Date().toUTCString()}`, "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8", "", text].join("\r\n");
  try { await env.LEAD_MAIL.send(new EmailMessage(from, env.LEAD_TO, raw)); }
  catch (e) { console.log("email failed", e?.message); return new Response("retry", { status: 500 }); }  // Allpay retries
  await env.DB.prepare("UPDATE shop_orders SET notified = 1 WHERE id = ?").bind(row.id).run();
  return new Response("ok");
}

export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname;
    if (path === "/api/allpay-webhook" && req.method === "POST") return webhook(req, env);
    const origin = req.headers.get("Origin") || "";
    const headers = { "Content-Type": "application/json", "Vary": "Origin" };
    if (String(env.ALLOWED_ORIGINS || SITE).split(",").includes(origin)) {
      headers["Access-Control-Allow-Origin"] = origin;
      headers["Access-Control-Allow-Headers"] = "Content-Type";
    }
    const reply = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers });
    const ready = Boolean(env.ALLPAY_LOGIN && env.ALLPAY_KEY && ["0", "1", "3"].includes(env.ALLPAY_VAT) && env.DB);
    if (req.method === "OPTIONS") return new Response(null, { headers });
    if (path === "/api/health") return reply({ ok: true, payments: ready, rate: await usdIls() });
    if (path === "/api/checkout" && req.method === "POST") {
      if (!ready) return reply({ error: "Online payment is not set up yet." }, 503);
      return reply(...await checkout(req, env));
    }
    return reply({ error: "Not found" }, 404);
  },
  async scheduled() {},  // the old hourly trigger may still exist
};
