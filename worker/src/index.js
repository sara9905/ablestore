/**
 * Ablestore API worker (Cloudflare Workers Free plan).
 *  POST /api/lead   contact form -> D1 + email to the verified inbox (free: sends to verified destination only)
 *  GET  /api/fetch  fetch a public Shopify page for the in-browser scanner (Shopify stores only, cached 10 min)
 *  POST /api/event  anonymous funnel counters (no cookies, no IPs stored)
 *  GET  /api/products, /api/media  public product and image alt data for the free alt text checker
 *  GET  /api/health
 * Secrets/vars: see wrangler.toml. No paid features used.
 */
import { EmailMessage } from "cloudflare:email";

const MAX_HTML = 3 * 1024 * 1024;
const EVENTS = new Set(["scan_done","scan_url_start","scan_paste","scan_sample","report_download","upsell_click","statement_generated","form_view","alt_audit_done","alt_csv"]);

function cors(env, req){
  const origin = req.headers.get("origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "https://getablestore.com").split(",").map(s=>s.trim());
  return {
    "access-control-allow-origin": allowed.includes(origin) ? origin : allowed[0],
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-expose-headers": "x-final-url",
    "vary": "origin"
  };
}
const json = (obj, status, h) => new Response(JSON.stringify(obj), {status: status||200, headers: {"content-type":"application/json", ...h}});

async function sha(s){
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].slice(0,12).map(x=>x.toString(16).padStart(2,"0")).join("");
}
const clean = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0, n);
const cleanMsg = (v, n) => String(v ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,"").trim().slice(0, n);

async function lead(req, env, h){
  let d;
  try { d = await req.json(); } catch { return json({ok:false, error:"Invalid request."}, 400, h); }
  if (d.website) return json({ok:true}, 200, h); // honeypot: pretend success
  const L = {
    name: clean(d.name, 120), email: clean(d.email, 200).toLowerCase(), url: clean(d.url, 300),
    plan: clean(d.plan, 60), msg: cleanMsg(d.msg, 4000), scan: clean(d.scan, 600), source: clean(d.source, 200)
  };
  if (!L.name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(L.email)) return json({ok:false, error:"Please add your name and a valid email."}, 400, h);
  const ipHash = await sha((req.headers.get("cf-connecting-ip")||"") + (env.HASH_SALT||""));
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM leads WHERE ip_hash=? AND created_at > datetime('now','-1 hour')").bind(ipHash).first();
  if (recent && recent.n >= 5) return json({ok:false, error:"Too many requests. Please email us instead."}, 429, h);
  const country = (req.cf && req.cf.country) || "";
  await env.DB.prepare("INSERT INTO leads (name,email,url,plan,msg,scan,source,country,ip_hash,status) VALUES (?,?,?,?,?,?,?,?,?,'new')")
    .bind(L.name, L.email, L.url, L.plan, L.msg, L.scan, L.source, country, ipHash).run();

  const subject = `New ${L.plan || "enquiry"}: ${L.url || L.email}`;
  const body = [
    `Name: ${L.name}`, `Email: ${L.email}`, `Store: ${L.url}`, `Interested in: ${L.plan}`, `Country: ${country}`,
    `Source: ${L.source}`, L.scan ? `Scan: ${L.scan}` : "", "", L.msg, "",
    "Reply to this email to answer the lead directly."
  ].filter(x=>x!==null).join("\r\n");
  const from = env.FORM_FROM || "forms@getablestore.com";
  const raw = [
    `From: Ablestore forms <${from}>`, `To: <${env.LEAD_TO}>`, `Reply-To: ${L.name.replace(/[<>"]/g,"")} <${L.email}>`,
    `Subject: ${subject.replace(/[\r\n]/g," ")}`, `Message-ID: <${crypto.randomUUID()}@getablestore.com>`,
    `Date: ${new Date().toUTCString()}`, "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 8bit", "", body
  ].join("\r\n");
  try {
    await env.LEAD_MAIL.send(new EmailMessage(from, env.LEAD_TO, raw));
  } catch (e) {
    // Lead is already stored in D1; don't fail the visitor. Visible in `wrangler tail`.
    console.log("email send failed", e && e.message);
  }
  await bump(env, "lead_submitted");
  return json({ok:true}, 200, h);
}

function badHost(host){
  return !host.includes(".") || /^(localhost|.*\.local|.*\.internal)$/i.test(host) ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":") || /^(getablestore\.com)$/i.test(host);
}

async function fetchPage(req, env, h){
  const target = new URL(req.url).searchParams.get("url") || "";
  let u;
  try { u = new URL(target); } catch { return json({error:"That doesn't look like a web address."}, 400, h); }
  if (!/^https?:$/.test(u.protocol) || badHost(u.hostname)) return json({error:"Please enter a public store address."}, 400, h);
  u.hash = "";
  const cache = caches.default;
  const key = new Request("https://cache.getablestore.internal/fetch?u=" + encodeURIComponent(u.href));
  const hit = await cache.match(key);
  if (hit) { const r = new Response(hit.body, hit); Object.entries(h).forEach(([k,v])=>r.headers.set(k,v)); return r; }

  let res;
  try {
    res = await fetch(u.href, {redirect:"follow", headers:{"user-agent":"AblestoreScanner/1.0 (+https://getablestore.com; free accessibility scan requested by a visitor)","accept":"text/html"}, cf:{cacheTtl:0}});
  } catch { return json({error:"We couldn't reach that address. Check it and try again."}, 502, h); }
  const finalUrl = res.url || u.href;
  const isShopify = res.headers.has("x-shopid") || /shopify/i.test(res.headers.get("powered-by")||"") || res.headers.has("x-shopify-stage");
  if (!isShopify) return json({error:"This scanner works with Shopify stores. For other sites, use the bookmark or paste-HTML method."}, 422, h);
  if (/\/password(\?|$)/.test(new URL(finalUrl).pathname)) return json({error:"This store is password-protected. Use the bookmark method while logged in."}, 422, h);
  if (!res.ok) return json({error:`The store returned an error (${res.status}).`}, 502, h);
  if (!(res.headers.get("content-type")||"").includes("text/html")) return json({error:"That address isn't a web page."}, 422, h);
  const len = +res.headers.get("content-length") || 0;
  if (len > MAX_HTML) return json({error:"That page is too large to scan here. Use the bookmark method."}, 413, h);

  const out = new Response(res.body, {status:200, headers:{"content-type":"text/html; charset=utf-8","x-final-url":finalUrl,"cache-control":"public, max-age=600", ...h}});
  await bump(env, "page_fetched");
  try { await cache.put(key, out.clone()); } catch {}
  return out;
}

/* ---------- Alt text checker ----------
 * GET /api/products?store=<domain>&page=N  -> product handles from the store's public /products.json (250 per page)
 * GET /api/media?store=<domain>&handles=a,b -> image alt text for up to 15 products from /products/<handle>.js
 * Only public storefront data; nothing is stored. Free plan: <=50 subrequests per call, so batches stay at 15 (3 tries each = 45 max). Waits and retries when the store says to slow down (429).
 */
const UA = {"user-agent":"AblestoreAltChecker/1.0 (+https://getablestore.com; free alt text check requested by a visitor)"};

function storeHost(raw){
  let s = String(raw || "").trim();
  if (!/^https?:\/\//i.test(s)) s = "https://" + s;
  let u; try { u = new URL(s); } catch { return null; }
  const host = u.hostname.toLowerCase();
  return badHost(host) ? null : host;
}

async function cachedJSON(key, h, make){
  const cache = caches.default;
  const k = new Request("https://cache.getablestore.internal/" + key);
  const hit = await cache.match(k);
  if (hit) { const r = new Response(hit.body, hit); Object.entries(h).forEach(([a,b])=>r.headers.set(a,b)); return r; }
  const {status, body, nocache} = await make();
  const res = new Response(JSON.stringify(body), {status, headers:{"content-type":"application/json","cache-control":"public, max-age=600", ...h}});
  if (status === 200 && !nocache) { try { await cache.put(k, res.clone()); } catch {} }
  return res;
}

async function products(req, env, h){
  const q = new URL(req.url).searchParams;
  const host = storeHost(q.get("store"));
  const page = Math.min(Math.max(parseInt(q.get("page") || "1", 10) || 1, 1), 20);
  if (!host) return json({error:"Please enter your store address, like yourstore.com"}, 400, h);
  return cachedJSON("products?h=" + encodeURIComponent(host) + "&p=" + page, h, async () => {
    let r;
    try { r = await fetch(`https://${host}/products.json?limit=250&page=${page}`, {redirect:"follow", headers:{...UA, accept:"application/json"}}); }
    catch { return {status:502, body:{error:"We couldn't reach that store. Check the address and try again."}}; }
    const finalHost = new URL(r.url || `https://${host}`).hostname;
    if (/\/password/.test(new URL(r.url || "https://x/").pathname)) return {status:422, body:{error:"This store is password-protected, so its products aren't public yet."}};
    const isShop = r.headers.has("x-shopid") || r.headers.has("x-shopify-stage") || /shopify/i.test(r.headers.get("powered-by")||"");
    if (r.status === 404) return {status:422, body:{error: isShop ? "This store doesn't share its public product list, so the checker can't read it. Use the free scan on individual product pages instead." : "That doesn't look like a Shopify store. This checker works with Shopify stores only."}};
    if (!r.ok) return {status:502, body:{error:`The store returned an error (${r.status}).`}};
    let j; try { j = await r.json(); } catch { return {status:422, body:{error:"That doesn't look like a Shopify store. This checker works with Shopify stores only."}}; }
    if (!j || !Array.isArray(j.products)) return {status:422, body:{error:"That doesn't look like a Shopify store. This checker works with Shopify stores only."}};
    if (page === 1) await bump(env, "alt_audit_start");
    return {status:200, body:{store: finalHost, page, more: j.products.length === 250,
      products: j.products.map(p => ({handle: String(p.handle || ""), title: String(p.title || "").slice(0,200), images: Array.isArray(p.images) ? p.images.length : 0}))}};
  });
}

async function media(req, env, h){
  const q = new URL(req.url).searchParams;
  const host = storeHost(q.get("store"));
  if (!host) return json({error:"Please enter your store address."}, 400, h);
  const handles = String(q.get("handles") || "").split(",").map(s => s.trim()).filter(s => /^[\p{L}\p{N}_-]{1,255}$/u.test(s)).slice(0, 15);
  if (!handles.length) return json({error:"No products to check."}, 400, h);
  return cachedJSON("media?h=" + encodeURIComponent(host) + "&p=" + encodeURIComponent(handles.join(",")), h, async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const one = async handle => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const r = await fetch(`https://${host}/products/${encodeURIComponent(handle)}.js`, {redirect:"follow", headers:{...UA, accept:"application/json"}});
          if (r.status === 404) return {handle, error: 404};
          if (!r.ok) { await r.body?.cancel(); await sleep(r.status === 429 ? 1500 * (attempt + 1) : 300); continue; }
          const p = await r.json();
          const imgs = (Array.isArray(p.media) ? p.media.filter(m => m && m.media_type === "image") : []);
          return {handle, title: String(p.title || "").slice(0,200), url: `https://${host}/products/${handle}`,
            images: imgs.map(m => ({pos: m.position || 0, alt: m.alt == null ? "" : String(m.alt).slice(0,500), src: String(m.src || (m.preview_image && m.preview_image.src) || "")}))};
        } catch { await sleep(300); }
      }
      return {handle, error: "fetch"};
    };
    // Read 4 products at a time: well under the free plan's 6 open connections, and gentle on the store.
    const out = []; let next = 0;
    await Promise.all(Array.from({length: 4}, async () => { while (next < handles.length) out.push(await one(handles[next++])); }));
    return {status:200, body:{products: out}, nocache: out.some(p => p.error === "fetch")};
  });
}

async function bump(env, name){
  try {
    await env.DB.prepare("INSERT INTO events (day,name,n) VALUES (date('now'),?,1) ON CONFLICT(day,name) DO UPDATE SET n=n+1").bind(name).run();
  } catch {}
}

async function event(req, env, h){
  try {
    const d = JSON.parse(await req.text());
    if (EVENTS.has(d.e)) {
      let name = d.e;
      if (d.e === "scan_done" && d.d && d.d.lvl) name = "scan_done_" + String(d.d.lvl).slice(0,10);
      await bump(env, name);
    }
  } catch {}
  return new Response(null, {status:204, headers:h});
}

export default {
  async fetch(req, env){
    const h = cors(env, req);
    if (req.method === "OPTIONS") return new Response(null, {status:204, headers:h});
    const p = new URL(req.url).pathname;
    try {
      if (p === "/api/lead" && req.method === "POST") return await lead(req, env, h);
      if (p === "/api/fetch" && req.method === "GET") return await fetchPage(req, env, h);
      if (p === "/api/event" && req.method === "POST") return await event(req, env, h);
      if (p === "/api/products" && req.method === "GET") return await products(req, env, h);
      if (p === "/api/media" && req.method === "GET") return await media(req, env, h);
      if (p === "/api/health") return json({ok:true}, 200, h);
    } catch (e) {
      console.log("error", e && e.stack);
      return json({ok:false, error:"Server error. Please email hello@getablestore.com."}, 500, h);
    }
    return json({error:"Not found"}, 404, h);
  }
};
