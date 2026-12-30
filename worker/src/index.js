/**
 * Ablestore API worker (Cloudflare Workers Free plan).
 *  POST /api/lead   contact form -> D1 + email to the verified inbox (free: sends to verified destination only)
 *  GET  /api/fetch  fetch a public Shopify page for the in-browser scanner (Shopify stores only, cached 10 min)
 *  POST /api/event  anonymous funnel counters (no cookies, no IPs stored)
 *  GET  /api/products, /api/media  public product and image alt data for the free alt text checker
 *  GET  /api/health   ({ok:true, v:2} once this version is deployed)
 *  /api/v2/*  home-services marketplace, see below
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
    "access-control-allow-headers": "content-type,authorization",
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

/* ---------- Home-services marketplace (v2) ----------
 * POST /api/v2/customer  {name,email,phone,cat,city,timing,desc,lang} -> {ok, token}  (also emails the owner like /api/lead)
 * POST /api/v2/pro       {name,biz,email,phone,trades[],cities[],langs[],lang} -> {ok, token}
 * GET  /api/v2/pro/jobs?t=TOKEN      open jobs in the pro's trades and cities (no customer contact until hired)
 * POST /api/v2/pro/quote {t,job,price,avail,note}
 * GET  /api/v2/job?t=TOKEN           the customer's request and its quotes
 * POST /api/v2/job/hire  {t,quote}   choose a quote; both sides then see each other's contact details
 * Tokens are random 32-char secrets kept in the person's private link. Tables: schema-v2.sql.
 */
const TRADES = new Set(["plumb","elec","ac","handy","paint","lock","clean","move"]);
const CITY_KEYS = new Set(["naz","hfa","jlm","tlv","umf","akk","tyb","bs","rht","lod","rml","shf","ntn","rsh","ash"]);
const LANG_KEYS = new Set(["ar","he","en","ru"]);
const TIMINGS = new Set(["urgent","week","flex"]);
const TRADE_EN = {plumb:"Plumber",elec:"Electrician",ac:"AC technician",handy:"Handyman",paint:"Painter",lock:"Locksmith",clean:"Cleaning",move:"Movers"};
const newToken = () => [...crypto.getRandomValues(new Uint8Array(16))].map(x=>x.toString(16).padStart(2,"0")).join("");
const okEmail = e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);
const pickList = (v, set) => [...new Set((Array.isArray(v) ? v : String(v||"").split(",")).map(x=>String(x).trim()).filter(x=>set.has(x)))].join(",");
async function body(req){ try { return await req.json(); } catch { return null; } }
async function ipHashOf(req, env){ return sha((req.headers.get("cf-connecting-ip")||"") + (env.HASH_SALT||"")); }
async function tooMany(env, table, ipHash, n){
  const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ip_hash=? AND created_at > datetime('now','-1 hour')`).bind(ipHash).first();
  return r && r.n >= n;
}
async function notifyOwner(env, subject, lines, replyName, replyEmail){
  const from = env.FORM_FROM || "forms@getablestore.com";
  const raw = [
    `From: Ablestore forms <${from}>`, `To: <${env.LEAD_TO}>`,
    replyEmail ? `Reply-To: ${String(replyName||"").replace(/[<>"\r\n]/g,"")} <${replyEmail}>` : "",
    `Subject: ${subject.replace(/[\r\n]/g," ")}`, `Message-ID: <${crypto.randomUUID()}@getablestore.com>`,
    `Date: ${new Date().toUTCString()}`, "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 8bit"
  ].filter(Boolean).concat(["", lines.join("\r\n")]).join("\r\n");
  try { await env.LEAD_MAIL.send(new EmailMessage(from, env.LEAD_TO, raw)); } catch (e) { console.log("email send failed", e && e.message); }
}

async function v2Customer(req, env, h){
  const g = await paidUser(req, env, h); if (g.err) return g.err;
  const d = await body(req); if (!d) return json({ok:false, error:"Invalid request."}, 400, h);
  if (d.website) return json({ok:true, token:""}, 200, h);
  const J = {name: clean(d.name || g.u.name,120), email: g.u.email, phone: clean(d.phone || g.u.phone,40),
    cat: clean(d.cat,20), city: clean(d.city,20), timing: clean(d.timing,20), descr: cleanMsg(d.desc,2000), lang: clean(d.lang,5)};
  if (!J.name || !okEmail(J.email)) return json({ok:false, error:"name_email"}, 400, h);
  if (!TRADES.has(J.cat) || !CITY_KEYS.has(J.city) || !J.descr) return json({ok:false, error:"fields"}, 400, h);
  if (!TIMINGS.has(J.timing)) J.timing = "flex";
  const ipHash = await ipHashOf(req, env);
  if (await tooMany(env, "jobs", ipHash, 5)) return json({ok:false, error:"rate"}, 429, h);
  const token = newToken();
  await env.DB.prepare("INSERT INTO jobs (token,name,email,phone,cat,city,timing,descr,lang,ip_hash,user_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
    .bind(token, J.name, J.email, J.phone, J.cat, J.city, J.timing, J.descr, J.lang, ipHash, g.u.id).run();
  await notifyOwner(env, `New Ablestore request: ${TRADE_EN[J.cat]} in ${J.city}`,
    [`Name: ${J.name}`, `Email: ${J.email}`, `Phone: ${J.phone}`, `Trade: ${TRADE_EN[J.cat]}`, `City: ${J.city}`, `When: ${J.timing}`, `Language: ${J.lang}`, "", J.descr], J.name, J.email);
  await bump(env, "v2_job");
  return json({ok:true, token}, 200, h);
}

async function v2Pro(req, env, h){
  const g = await paidUser(req, env, h); if (g.err) return g.err;
  const d = await body(req); if (!d) return json({ok:false, error:"Invalid request."}, 400, h);
  if (d.website) return json({ok:true, token:""}, 200, h);
  const P = {name: clean(d.name || g.u.name,120), biz: clean(d.biz,120), email: g.u.email, phone: clean(d.phone || g.u.phone,40),
    trades: pickList(d.trades, TRADES), cities: pickList(d.cities, CITY_KEYS), langs: pickList(d.langs, LANG_KEYS), lang: clean(d.lang,5)};
  if (!P.name || !okEmail(P.email)) return json({ok:false, error:"name_email"}, 400, h);
  if (!P.trades || !P.cities) return json({ok:false, error:"fields"}, 400, h);
  const ipHash = await ipHashOf(req, env);
  const mine = await env.DB.prepare("SELECT id, token FROM pros WHERE user_id=? AND status='active' ORDER BY id DESC LIMIT 1").bind(g.u.id).first();
  if (mine) {
    await env.DB.prepare("UPDATE pros SET name=?, biz=?, phone=?, trades=?, cities=?, langs=?, lang=? WHERE id=?").bind(P.name, P.biz, P.phone, P.trades, P.cities, P.langs, P.lang, mine.id).run();
    return json({ok:true, token: mine.token, updated: true}, 200, h);
  }
  if (await tooMany(env, "pros", ipHash, 5)) return json({ok:false, error:"rate"}, 429, h);
  const token = newToken();
  await env.DB.prepare("INSERT INTO pros (token,name,biz,email,phone,trades,cities,langs,lang,ip_hash,user_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
    .bind(token, P.name, P.biz, P.email, P.phone, P.trades, P.cities, P.langs, P.lang, ipHash, g.u.id).run();
  await notifyOwner(env, `New Ablestore pro: ${P.biz || P.name}`,
    [`Name: ${P.name}`, `Business: ${P.biz}`, `Email: ${P.email}`, `Phone: ${P.phone}`, `Trades: ${P.trades}`, `Cities: ${P.cities}`, `Languages: ${P.langs}`], P.name, P.email);
  await bump(env, "v2_pro");
  return json({ok:true, token}, 200, h);
}

async function proByToken(env, t){
  if (!/^[a-f0-9]{32}$/.test(t||"")) return null;
  return env.DB.prepare("SELECT * FROM pros WHERE token=? AND status='active'").bind(t).first();
}
async function jobByToken(env, t){
  if (!/^[a-f0-9]{32}$/.test(t||"")) return null;
  return env.DB.prepare("SELECT * FROM jobs WHERE token=?").bind(t).first();
}
const inList = (csv) => csv.split(",").filter(Boolean);

async function v2ProJobs(req, env, h){
  const g = await paidUser(req, env, h); if (g.err) return g.err;
  const pro = await proByToken(env, new URL(req.url).searchParams.get("t"));
  if (!pro || pro.user_id !== g.u.id) return json({ok:false, error:"link"}, 404, h);
  const trades = inList(pro.trades), cities = inList(pro.cities);
  const q = `SELECT j.id, j.created_at, j.name, j.cat, j.city, j.timing, j.descr, j.lang, j.status, j.hired_quote,
      q.id AS my_quote, q.price AS my_price, (j.hired_quote IS NOT NULL AND j.hired_quote = q.id) AS won,
      CASE WHEN j.hired_quote IS NOT NULL AND j.hired_quote = q.id THEN j.phone END AS c_phone,
      CASE WHEN j.hired_quote IS NOT NULL AND j.hired_quote = q.id THEN j.email END AS c_email
    FROM jobs j LEFT JOIN quotes q ON q.job_id = j.id AND q.pro_id = ?
    WHERE j.cat IN (${trades.map(()=>"?").join(",")}) AND j.city IN (${cities.map(()=>"?").join(",")})
      AND j.created_at > datetime('now','-30 day') AND (j.status = 'open' OR q.id IS NOT NULL)
    ORDER BY j.id DESC LIMIT 100`;
  const r = await env.DB.prepare(q).bind(pro.id, ...trades, ...cities).all();
  return json({ok:true, pro:{name: pro.name, biz: pro.biz, trades, cities}, jobs: (r.results||[]).map(j => ({...j, name: String(j.name||"").split(/\s+/)[0]}))}, 200, h);
}

async function v2Quote(req, env, h){
  const d = await body(req); if (!d) return json({ok:false, error:"Invalid request."}, 400, h);
  const g = await paidUser(req, env, h); if (g.err) return g.err;
  const pro = await proByToken(env, d.t);
  if (!pro || pro.user_id !== g.u.id) return json({ok:false, error:"link"}, 404, h);
  const jobId = parseInt(d.job, 10), price = Math.round(Number(d.price));
  if (!jobId || !(price > 0 && price < 1000000)) return json({ok:false, error:"fields"}, 400, h);
  const job = await env.DB.prepare("SELECT id, cat, city, status FROM jobs WHERE id=?").bind(jobId).first();
  if (!job || job.status !== "open" || !inList(pro.trades).includes(job.cat) || !inList(pro.cities).includes(job.city)) return json({ok:false, error:"closed"}, 409, h);
  try {
    await env.DB.prepare("INSERT INTO quotes (job_id,pro_id,price,avail,note) VALUES (?,?,?,?,?)").bind(jobId, pro.id, price, clean(d.avail,80), cleanMsg(d.note,300)).run();
  } catch { return json({ok:false, error:"dup"}, 409, h); }
  await bump(env, "v2_quote");
  return json({ok:true}, 200, h);
}

async function v2Job(req, env, h){
  const g = await paidUser(req, env, h); if (g.err) return g.err;
  const job = await jobByToken(env, new URL(req.url).searchParams.get("t"));
  if (!job || job.user_id !== g.u.id) return json({ok:false, error:"link"}, 404, h);
  const r = await env.DB.prepare(`SELECT q.id, q.created_at, q.price, q.avail, q.note, p.name, p.biz, p.langs,
      CASE WHEN ? = q.id THEN p.phone END AS phone, CASE WHEN ? = q.id THEN p.email END AS email
    FROM quotes q JOIN pros p ON p.id = q.pro_id WHERE q.job_id = ? ORDER BY q.price ASC`).bind(job.hired_quote, job.hired_quote, job.id).all();
  const {token, ip_hash, user_id, ...pub} = job;
  return json({ok:true, job: pub, quotes: r.results || []}, 200, h);
}

async function v2Hire(req, env, h){
  const d = await body(req); if (!d) return json({ok:false, error:"Invalid request."}, 400, h);
  const g = await paidUser(req, env, h); if (g.err) return g.err;
  const job = await jobByToken(env, d.t);
  if (!job || job.user_id !== g.u.id) return json({ok:false, error:"link"}, 404, h);
  if (job.status !== "open") return json({ok:false, error:"closed"}, 409, h);
  const qid = parseInt(d.quote, 10);
  const q = await env.DB.prepare("SELECT id FROM quotes WHERE id=? AND job_id=?").bind(qid, job.id).first();
  if (!q) return json({ok:false, error:"fields"}, 400, h);
  await env.DB.prepare("UPDATE jobs SET status='hired', hired_quote=? WHERE id=? AND status='open'").bind(qid, job.id).run();
  await bump(env, "v2_hire");
  return json({ok:true}, 200, h);
}

/* ---------- v3: accounts + paid monthly subscription (Allpay API v16) ----------
 * POST /api/v2/auth/register {email,password,name,phone,lang} -> {session}
 * POST /api/v2/auth/login    {email,password}                  -> {session}
 * POST /api/v2/auth/logout
 * POST /api/v2/auth/delete   {password} or {confirm:"DELETE"} for Google accounts -> deletes the account and its data
 * GET  /api/v2/me             -> account, paid status (re-checks Allpay when not paid)
 * POST /api/v2/billing/start  -> {url} Allpay subscription page for this account
 * POST /api/v2/billing/cancel -> stops renewal; access stays until the paid month ends
 * POST /api/v2/billing/webhook  (Allpay -> us, HMAC-signed with ALLPAY_KEY)
 * Sessions are sent as "Authorization: Bearer <token>". Only a SHA-256 of the token is stored.
 * Config: secret ALLPAY_KEY, var ALLPAY_LOGIN; optional ALLPAY_VAT (0 exempt, 1 = 18% included; default 1),
 *         ALLPAY_PRICE (default 9.99), FREE_EMAILS (comma list of accounts that never need to pay).
 */
const TE = new TextEncoder();
const toHex = b => [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");
const fromHex = s => new Uint8Array((s.match(/../g)||[]).map(x=>parseInt(x,16)));
async function sha256hex(s){ return toHex(await crypto.subtle.digest("SHA-256", TE.encode(s))); }
async function passHash(pass, saltHex){
  const key = await crypto.subtle.importKey("raw", TE.encode(pass), "PBKDF2", false, ["deriveBits"]);
  return toHex(await crypto.subtle.deriveBits({name:"PBKDF2", hash:"SHA-256", salt: fromHex(saltHex), iterations: 100000}, key, 256));
}
function sameStr(a, b){ a = String(a); b = String(b); if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
const DAY = 86400000;
const iso = ms => new Date(ms).toISOString();

// Allpay signature: name=value lines (nested names with dots), sorted by name, joined by \n, HMAC-SHA256 hex.
function allpayLines(data, prefix, out){
  for (const [k, v] of Object.entries(data)) {
    if (v === "" || v === null || v === undefined) continue;
    if (typeof v === "object") allpayLines(v, prefix + k + ".", out);
    else out.push([prefix + k, v === true ? "1" : v === false ? "0" : String(v)]);
  }
  return out;
}
async function allpaySign(data, key){
  const {sign, ...rest} = data;
  const text = allpayLines(rest, "", []).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0).map(([n,v]) => n + "=" + v).join("\n");
  const k = await crypto.subtle.importKey("raw", TE.encode(key), {name:"HMAC", hash:"SHA-256"}, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", k, TE.encode(text)));
}
const billingOn = env => !!(env.ALLPAY_LOGIN && env.ALLPAY_KEY);
async function allpay(env, show, params){
  const data = {...params, login: env.ALLPAY_LOGIN};
  data.sign = await allpaySign({...data, show}, env.ALLPAY_KEY);
  const r = await fetch(`${env.ALLPAY_URL || "https://allpay.to/app/"}?show=${show}&mode=api16`, {method:"POST", headers:{"content-type":"application/json"}, body: JSON.stringify(data)});
  let j = null; try { j = await r.json(); } catch {}
  return j || {error_code: -1, error_msg: "Bad response " + r.status};
}

async function sessionUser(req, env){
  const m = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.get("authorization") || "");
  if (!m) return null;
  const th = await sha256hex(m[1]);
  return env.DB.prepare("SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash=? AND s.expires_at > ?").bind(th, iso(Date.now())).first();
}
const isFree = (env, u) => (env.FREE_EMAILS || "").split(",").map(s=>s.trim().toLowerCase()).filter(Boolean).includes(u.email);
const isPaid = (env, u) => !!u && (isFree(env, u) || (!!u.paid_until && u.paid_until > iso(Date.now())));
async function newSession(env, userId){
  const raw = [...crypto.getRandomValues(new Uint8Array(32))].map(x=>x.toString(16).padStart(2,"0")).join("");
  await env.DB.prepare("INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)").bind(await sha256hex(raw), userId, iso(Date.now() + 60*DAY)).run();
  return raw;
}
const pubUser = (env, u) => ({email: u.email, name: u.name, phone: u.phone, lang: u.lang, paid: isPaid(env, u), paid_until: isFree(env, u) ? null : u.paid_until,
  renews: u.sub_status === 1, cancelled: u.sub_status === 4 || u.sub_status === 2, free: isFree(env, u), due: dueSoon(env, u), admin: isAdmin(env, u),
  // Signed up with Google/Apple and hasn't given a phone yet: the site shows the details page before anything else.
  needs_profile: String(u.pass_hash || "").startsWith("oauth:") && !u.phone,
  has_pass: !String(u.pass_hash || "").startsWith("oauth:")});
// A one-month payer whose access ends within REMIND_DAYS: they may pay the next month now (it's added on top).
const REMIND_DAYS = 2;
const dueSoon = (env, u) => !!u && !isFree(env, u) && u.plan === "once" && u.sub_status !== 1 && !!u.paid_until
  && u.paid_until > iso(Date.now()) && u.paid_until <= iso(Date.now() + (REMIND_DAYS + 1) * DAY);

async function authFails(env, ipHash){
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM auth_fail WHERE ip_hash=? AND created_at > datetime('now','-15 minutes')").bind(ipHash).first();
  return r ? r.n : 0;
}

async function v3Register(req, env, h){
  const d = await body(req); if (!d) return json({ok:false, error:"Invalid request."}, 400, h);
  if (d.website) return json({ok:false, error:"fields"}, 400, h);
  const email = clean(d.email,200).toLowerCase(), pass = String(d.password || ""), name = clean(d.name,120), phone = clean(d.phone,40), lang = clean(d.lang,5);
  if (!name || !okEmail(email)) return json({ok:false, error:"name_email"}, 400, h);
  if (pass.length < 8 || pass.length > 200) return json({ok:false, error:"pass_short"}, 400, h);
  const ipHash = await ipHashOf(req, env);
  if (await tooMany(env, "users", ipHash, 5)) return json({ok:false, error:"rate"}, 429, h);
  if (await env.DB.prepare("SELECT id FROM users WHERE email=?").bind(email).first()) return json({ok:false, error:"exists"}, 409, h);
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
  const r = await env.DB.prepare("INSERT INTO users (email,name,phone,lang,pass_salt,pass_hash,ip_hash) VALUES (?,?,?,?,?,?,?)")
    .bind(email, name, phone, lang, salt, await passHash(pass, salt), ipHash).run();
  const id = r.meta && r.meta.last_row_id;
  await bump(env, "v3_register");
  const u = await env.DB.prepare("SELECT * FROM users WHERE id=?").bind(id).first();
  return json({ok:true, session: await newSession(env, id), user: pubUser(env, u)}, 200, h);
}

// Complete or edit the account details (name, phone). Email stays as signed in.
async function v3Profile(req, env, h){
  const u = await sessionUser(req, env);
  if (!u) return json({ok:false, error:"auth"}, 401, h);
  const d = await body(req); if (!d) return json({ok:false, error:"Invalid request."}, 400, h);
  const name = clean(d.name, 120), phone = clean(d.phone, 40), lang = clean(d.lang, 5);
  if (!name || !/^\+?[0-9][0-9 ()\-]{6,22}$/.test(phone)) return json({ok:false, error:"profile"}, 400, h);
  await env.DB.prepare("UPDATE users SET name=?, phone=?, lang=COALESCE(NULLIF(?,''), lang) WHERE id=?").bind(name, phone, lang, u.id).run();
  const fresh = await env.DB.prepare("SELECT * FROM users WHERE id=?").bind(u.id).first();
  return json({ok:true, user: pubUser(env, fresh)}, 200, h);
}

// Owner view: counts and recent sign-ups. Only for ADMIN_EMAILS (default: LEAD_TO, the owner's address), and only
// when that account signed in with Google/Apple (email proven by the provider) - a password account can't claim it.
const adminEmails = env => String(env.ADMIN_EMAILS || env.LEAD_TO || "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
const isAdmin = (env, u) => !!u && adminEmails(env).includes(String(u.email).toLowerCase()) && String(u.pass_hash || "").startsWith("oauth:");
async function v3Admin(req, env, h){
  const u = await sessionUser(req, env);
  if (!u) return json({ok:false, error:"auth"}, 401, h);
  if (!isAdmin(env, u)) return json({ok:false, error:"forbidden"}, 403, h);
  const now = iso(Date.now()), one = async (q, ...b) => (await env.DB.prepare(q).bind(...b).first()) || {};
  const counts = {
    users: (await one("SELECT COUNT(*) n FROM users")).n,
    users_today: (await one("SELECT COUNT(*) n FROM users WHERE created_at >= datetime('now','-1 day')")).n,
    users_week: (await one("SELECT COUNT(*) n FROM users WHERE created_at >= datetime('now','-7 days')")).n,
    google: (await one("SELECT COUNT(*) n FROM users WHERE pass_hash LIKE 'oauth:%'")).n,
    paid: (await one("SELECT COUNT(*) n FROM users WHERE paid_until > ?", now)).n,
    renewing: (await one("SELECT COUNT(*) n FROM users WHERE sub_status = 1 AND paid_until > ?", now)).n,
    once: (await one("SELECT COUNT(*) n FROM users WHERE plan = 'once' AND paid_until > ? AND (sub_status IS NULL OR sub_status <> 1)", now)).n,
    pros: (await one("SELECT COUNT(*) n FROM pros WHERE status = 'active'")).n,
    jobs: (await one("SELECT COUNT(*) n FROM jobs")).n,
    quotes: (await one("SELECT COUNT(*) n FROM quotes")).n,
    payments: (await one("SELECT COUNT(*) n, COALESCE(SUM(amount),0) total FROM payments WHERE status = 1 AND amount > 0 AND test_mode = 0")),
    listings_self: (await one("SELECT COUNT(*) n FROM listings WHERE source = 'self' AND status <> 'removed'")).n,
    listings_pending: (await one("SELECT COUNT(*) n FROM listings WHERE source = 'self' AND status = 'pending'")).n,
    listings_osm: (await one("SELECT COUNT(*) n FROM listings WHERE source = 'osm' AND status = 'live'")).n
  };
  // Every craftsman listing (self-registered in any state, and OpenStreetMap ones), without the private manage/review links.
  const listings = (await env.DB.prepare("SELECT created_at, approved_at, source, status, biz, contact_name, trades, cities, area, phone, whatsapp, email, website FROM listings WHERE status <> 'removed' ORDER BY (source = 'osm'), id DESC LIMIT 500").all()).results || [];
  const users = (await env.DB.prepare("SELECT created_at, name, email, phone, lang, pass_hash, paid_until, sub_status, plan FROM users ORDER BY id DESC LIMIT 200").all()).results || [];
  const pros = (await env.DB.prepare("SELECT created_at, name, biz, phone, trades, cities FROM pros WHERE status = 'active' ORDER BY id DESC LIMIT 200").all()).results || [];
  return json({ok:true, counts, users: users.map(x => ({created_at: x.created_at, name: x.name, email: x.email, phone: x.phone, lang: x.lang,
    via: String(x.pass_hash || "").startsWith("oauth:") ? String(x.pass_hash).slice(6) : "email",
    paid: !!x.paid_until && x.paid_until > now, paid_until: x.paid_until, renews: x.sub_status === 1, plan: x.plan, free: isFree(env, x)})), pros, listings}, 200, h);
}

async function v3Login(req, env, h){
  const d = await body(req); if (!d) return json({ok:false, error:"Invalid request."}, 400, h);
  const email = clean(d.email,200).toLowerCase(), pass = String(d.password || "");
  const ipHash = await ipHashOf(req, env);
  if (await authFails(env, ipHash) >= 10) return json({ok:false, error:"rate"}, 429, h);
  const u = okEmail(email) ? await env.DB.prepare("SELECT * FROM users WHERE email=?").bind(email).first() : null;
  const ok = u && sameStr(await passHash(pass, u.pass_salt), u.pass_hash);
  if (!ok) { await env.DB.prepare("INSERT INTO auth_fail (ip_hash) VALUES (?)").bind(ipHash).run(); return json({ok:false, error:"login"}, 401, h); }
  await env.DB.prepare("DELETE FROM sessions WHERE user_id=? AND expires_at < ?").bind(u.id, iso(Date.now())).run();
  return json({ok:true, session: await newSession(env, u.id), user: pubUser(env, await refreshPaid(env, u))}, 200, h);
}

async function v3Logout(req, env, h){
  const m = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.get("authorization") || "");
  if (m) await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await sha256hex(m[1])).run();
  return json({ok:true}, 200, h);
}

// POST /api/v2/auth/delete {password} -> deletes the account and everything tied to it (app store rule: deletion inside the app).
// Password accounts must give their password; Google accounts confirm with {confirm:"DELETE"}. An active card subscription is
// cancelled at Allpay first, so nobody is charged after deletion. Payment records stay (accounting), without name or email.
async function v3Delete(req, env, h){
  const u = await sessionUser(req, env);
  if (!u) return json({ok:false, error:"auth"}, 401, h);
  const d = await body(req) || {};
  const ipHash = await ipHashOf(req, env);
  if (await authFails(env, ipHash) >= 10) return json({ok:false, error:"rate"}, 429, h);
  if (String(u.pass_hash || "").startsWith("oauth:")) {
    if (d.confirm !== "DELETE") return json({ok:false, error:"confirm"}, 400, h);
  } else if (!sameStr(await passHash(String(d.password || ""), u.pass_salt), u.pass_hash)) {
    await env.DB.prepare("INSERT INTO auth_fail (ip_hash) VALUES (?)").bind(ipHash).run();
    return json({ok:false, error:"login"}, 401, h);
  }
  if (u.sub_order && u.sub_status === 1 && billingOn(env)) {
    const r = await allpay(env, "cancelsubscription", {order_id: u.sub_order});
    if (r.error_code) { console.log("allpay cancel on delete", r.error_code, r.error_msg); return json({ok:false, error:"billing_error"}, 502, h); }
  }
  const pros = await env.DB.prepare("SELECT id FROM pros WHERE user_id=?").bind(u.id).all();
  const jobs = await env.DB.prepare("SELECT id FROM jobs WHERE user_id=?").bind(u.id).all();
  const st = [];
  for (const p of pros.results || []) { st.push(env.DB.prepare("DELETE FROM quotes WHERE pro_id=?").bind(p.id)); }
  for (const j of jobs.results || []) { st.push(env.DB.prepare("DELETE FROM quotes WHERE job_id=?").bind(j.id)); }
  st.push(env.DB.prepare("DELETE FROM pros WHERE user_id=?").bind(u.id));
  st.push(env.DB.prepare("DELETE FROM jobs WHERE user_id=?").bind(u.id));
  st.push(env.DB.prepare("DELETE FROM sessions WHERE user_id=?").bind(u.id));
  st.push(env.DB.prepare("DELETE FROM users WHERE id=?").bind(u.id));
  await env.DB.batch(st);
  await bump(env, "v3_deleted");
  await notifyOwner(env, "Ablestore account deleted", [`Account id: ${u.id}`, `Had subscription order: ${u.sub_order || "-"}`, `Paid until: ${u.paid_until || "-"}`]);
  return json({ok:true}, 200, h);
}

// When the account isn't paid but has an Allpay subscription, ask Allpay directly (covers a webhook that hasn't arrived yet).
async function refreshPaid(env, u, force){
  if (!u || isPaid(env, u) || !u.sub_order || !billingOn(env)) return u;
  if (!force && u.sub_checked && Date.parse(u.sub_checked) > Date.now() - 20000) return u;
  const s = await allpay(env, "subscriptionstatus", {order_id: u.sub_order});
  let paidUntil = u.paid_until, status = u.sub_status;
  if (!s.error_code) {
    status = Number(s.status);
    const last = Math.max(0, ...(Array.isArray(s.payments) ? s.payments : []).filter(p => Number(p.amount) > 0).map(p => Number(p.ts) * 1000));
    if (last > 0) { const until = iso(last + (status === 4 || status === 2 ? 31 : 35) * DAY); if (!paidUntil || until > paidUntil) paidUntil = until; }
  }
  await env.DB.prepare("UPDATE users SET paid_until=?, sub_status=?, sub_checked=? WHERE id=?").bind(paidUntil, status, iso(Date.now()), u.id).run();
  return {...u, paid_until: paidUntil, sub_status: status};
}

async function v3Me(req, env, h){
  const u = await sessionUser(req, env);
  if (!u) return json({ok:false, error:"auth"}, 401, h);
  const fresh = await refreshPaid(env, u, new URL(req.url).searchParams.get("check") === "1");
  return json({ok:true, user: pubUser(env, fresh), billing: billingOn(env)}, 200, h);
}

async function v3BillingStart(req, env, h){
  const u = await sessionUser(req, env);
  if (!u) return json({ok:false, error:"auth"}, 401, h);
  if (isPaid(env, u) && !dueSoon(env, u)) return json({ok:true, paid:true}, 200, h);
  if (!billingOn(env)) return json({ok:false, error:"billing_off"}, 503, h);
  const d = (await body(req)) || {};
  const lang = {ar:"AR", he:"HE", en:"EN"}[clean(d.lang,5)] || "AUTO";
  // "sub": monthly auto-renewing card subscription. "once": one month paid ahead, no renewal; Allpay shows its
  // Bit / Apple Pay / Google Pay buttons only on one-time payments (those methods can't be charged again later).
  const once = d.mode === "once";
  const order_id = `abl-${u.id}-${once ? "once-" : ""}${Date.now().toString(36)}`;
  const price = Math.round(Number(env.ALLPAY_PRICE || 9.99) * 100) / 100;
  const vat = /^[013]$/.test(String(env.ALLPAY_VAT ?? "")) ? Number(env.ALLPAY_VAT) : 1;
  const r = await allpay(env, "getpayment", {
    order_id, currency_display: "ILS", lang,
    ...(once ? {items: [{name: "Ablestore - 1 month", qty: 1, price, vat}]}
             : {button_title: "subscribe", items: [{name: "Ablestore monthly subscription", qty: 1, price, vat}], subscription: {start_type: 1, end_type: 1}}),
    client_name: u.name || "", client_email: u.email, client_phone: u.phone || "",
    add_field_1: String(u.id),
    webhook_url: new URL(req.url).origin + "/api/v2/billing/webhook",
    success_url: "https://getablestore.com/account/?paid=1",
    backlink_url: "https://getablestore.com/subscribe/"
  });
  if (r.error_code || !/^https:\/\/([a-z0-9-]+\.)*allpay\.to\//.test(r.payment_url || "")) {
    console.log("allpay getpayment error", r.error_code, r.error_msg);
    return json({ok:false, error: Number(r.error_code) === 22 ? "billing_module" : "billing_error"}, 502, h);
  }
  if (!once) await env.DB.prepare("UPDATE users SET sub_order=?, sub_status=NULL, sub_checked=NULL WHERE id=?").bind(order_id, u.id).run();
  await bump(env, once ? "v3_checkout_once" : "v3_checkout");
  return json({ok:true, url: r.payment_url}, 200, h);
}

async function v3BillingCancel(req, env, h){
  const u = await sessionUser(req, env);
  if (!u) return json({ok:false, error:"auth"}, 401, h);
  if (!u.sub_order || !billingOn(env)) return json({ok:false, error:"no_sub"}, 400, h);
  const r = await allpay(env, "cancelsubscription", {order_id: u.sub_order});
  if (r.error_code) { console.log("allpay cancel error", r.error_code, r.error_msg); return json({ok:false, error:"billing_error"}, 502, h); }
  await env.DB.prepare("UPDATE users SET sub_status=? WHERE id=?").bind(Number(r.status) || 4, u.id).run();
  await notifyOwner(env, `Ablestore subscription cancelled: ${u.email}`, [`Account: ${u.email}`, `Order: ${u.sub_order}`, `Access until: ${u.paid_until || "-"}`]);
  return json({ok:true}, 200, h);
}

async function v3Webhook(req, env, h){
  if (!billingOn(env)) return new Response("billing off", {status: 503});
  const text = await req.text();
  let d = null;
  try { d = JSON.parse(text); } catch { d = Object.fromEntries(new URLSearchParams(text)); }
  if (!d || typeof d.sign !== "string") return new Response("bad", {status: 400});
  if (!sameStr(await allpaySign(d, env.ALLPAY_KEY), d.sign.toLowerCase())) { console.log("webhook bad signature", d.order_id); return new Response("bad sign", {status: 400}); }
  const status = Number(d.status), amount = Number(d.amount) || 0, orderId = clean(d.order_id, 64);
  let u = await env.DB.prepare("SELECT * FROM users WHERE sub_order=?").bind(orderId).first();
  const m = /^abl-(\d+)-/.exec(orderId);
  if (!u && m) u = await env.DB.prepare("SELECT * FROM users WHERE id=?").bind(parseInt(m[1], 10)).first();
  await env.DB.prepare("INSERT INTO payments (order_id,user_id,status,amount,test_mode) VALUES (?,?,?,?,?)").bind(orderId, u ? u.id : null, status, amount, Number(d.test_mode) || 0).run();
  if (u && status === 1 && amount > 0 && /^abl-\d+-once-/.test(orderId)) {
    // One month paid ahead (Bit / Apple Pay / Google Pay / card): add 31 days to whatever access is left.
    const dup = await env.DB.prepare("SELECT COUNT(*) AS n FROM payments WHERE order_id=? AND status=1").bind(orderId).first();
    if (dup && dup.n > 1) return new Response("OK", {status: 200});
    const base = Math.max(Date.now(), u.paid_until ? Date.parse(u.paid_until) : 0);
    await env.DB.prepare("UPDATE users SET paid_until=?, plan='once' WHERE id=?").bind(iso(base + 31 * DAY), u.id).run();
    await bump(env, "v3_paid_once");
    await notifyOwner(env, `Ablestore payment (1 month): ${u.email} paid ${amount} ILS${d.method ? " by " + clean(String(d.method), 20) : ""}`, [`Account: ${u.email}`, `Order: ${orderId}`, `Amount: ${amount}`, `Test: ${Number(d.test_mode) ? "yes" : "no"}`]);
  } else if (u && status === 1 && amount > 0) {
    const until = iso(Date.now() + 35 * DAY);
    await env.DB.prepare("UPDATE users SET paid_until=CASE WHEN paid_until IS NULL OR paid_until < ? THEN ? ELSE paid_until END, sub_order=?, sub_status=1, sub_checked=?, plan='sub' WHERE id=?")
      .bind(until, until, orderId, iso(Date.now()), u.id).run();
    await bump(env, "v3_paid");
    await notifyOwner(env, `Ablestore payment: ${u.email} paid ${amount} ILS`, [`Account: ${u.email}`, `Order: ${orderId}`, `Amount: ${amount}`, `Test: ${Number(d.test_mode) ? "yes" : "no"}`]);
  }
  return new Response("OK", {status: 200});
}

// Gate for the marketplace: a signed-in account with a paid (or free-listed) subscription.
async function paidUser(req, env, h){
  const u = await refreshPaid(env, await sessionUser(req, env));
  if (!u) return {err: json({ok:false, error:"auth"}, 401, h)};
  if (!isPaid(env, u)) return {err: json({ok:false, error:"pay"}, 402, h)};
  return {u};
}

async function v3Mine(req, env, h){
  const g = await paidUser(req, env, h); if (g.err) return g.err;
  const jobs = await env.DB.prepare("SELECT token, created_at, cat, city, status FROM jobs WHERE user_id=? ORDER BY id DESC LIMIT 50").bind(g.u.id).all();
  const pros = await env.DB.prepare("SELECT token, created_at, biz, trades, cities FROM pros WHERE user_id=? AND status='active' ORDER BY id DESC LIMIT 5").bind(g.u.id).all();
  return json({ok:true, jobs: jobs.results || [], pros: pros.results || []}, 200, h);
}

/* ---------- Sign in with Google / Apple ----------
 * The browser gets an ID token from Google (GIS) or Apple (Sign in with Apple JS); we verify its RS256 signature
 * against the provider's public keys, check issuer, audience (our client ID) and expiry, then sign in by email.
 * Config vars (not secret): GOOGLE_CLIENT_ID, APPLE_SERVICE_ID. Without them the buttons stay hidden.
 */
const OAUTH = {
  google: {jwks: "https://www.googleapis.com/oauth2/v3/certs", iss: ["https://accounts.google.com", "accounts.google.com"], aud: env => env.GOOGLE_CLIENT_ID},
  apple:  {jwks: "https://appleid.apple.com/auth/keys", iss: ["https://appleid.apple.com"], aud: env => env.APPLE_SERVICE_ID}
};
const b64url = s => Uint8Array.from(atob(String(s).replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(String(s).length/4)*4,"=")), c => c.charCodeAt(0));
async function providerKeys(which, fresh){
  const cache = caches.default, k = new Request("https://cache.getablestore.internal/jwks/" + which);
  if (!fresh) { const hit = await cache.match(k); if (hit) return hit.json(); }
  const r = await fetch(OAUTH[which].jwks);
  if (!r.ok) throw new Error("jwks " + r.status);
  const j = await r.json();
  try { await cache.put(k, new Response(JSON.stringify(j), {headers:{"content-type":"application/json","cache-control":"public, max-age=3600"}})); } catch {}
  return j;
}
async function verifyIdToken(env, which, token){
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("format");
  const head = JSON.parse(new TextDecoder().decode(b64url(parts[0]))), claims = JSON.parse(new TextDecoder().decode(b64url(parts[1])));
  if (head.alg !== "RS256" || !head.kid) throw new Error("alg");
  let jwk = (await providerKeys(which)).keys.find(x => x.kid === head.kid);
  if (!jwk) jwk = (await providerKeys(which, true)).keys.find(x => x.kid === head.kid);
  if (!jwk) throw new Error("kid");
  const key = await crypto.subtle.importKey("jwk", {kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true}, {name: "RSASSA-PKCS1-v1_5", hash: "SHA-256"}, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(parts[2]), TE.encode(parts[0] + "." + parts[1]));
  if (!ok) throw new Error("sig");
  const aud = OAUTH[which].aud(env), now = Date.now() / 1000;
  if (!OAUTH[which].iss.includes(claims.iss)) throw new Error("iss");
  if (!(Array.isArray(claims.aud) ? claims.aud.includes(aud) : claims.aud === aud)) throw new Error("aud");
  if (!(Number(claims.exp) > now - 60) || (claims.iat && Number(claims.iat) > now + 300)) throw new Error("exp");
  return claims;
}
function v3AuthConfig(req, env, h){
  return json({ok:true, google: env.GOOGLE_CLIENT_ID || "", apple: env.APPLE_SERVICE_ID || ""}, 200, h);
}
async function v3Oauth(req, env, h){
  const d = await body(req); if (!d) return json({ok:false, error:"Invalid request."}, 400, h);
  const which = d.provider === "apple" ? "apple" : d.provider === "google" ? "google" : "";
  if (!which || !OAUTH[which].aud(env)) return json({ok:false, error:"oauth_off"}, 503, h);
  let c;
  try { c = await verifyIdToken(env, which, d.credential); } catch (e) { console.log("oauth verify failed", which, e && e.message); return json({ok:false, error:"oauth_bad"}, 401, h); }
  const email = clean(c.email, 200).toLowerCase(), verified = c.email_verified === true || c.email_verified === "true";
  if (!okEmail(email) || !verified) return json({ok:false, error:"oauth_email"}, 400, h);
  let u = await env.DB.prepare("SELECT * FROM users WHERE email=?").bind(email).first();
  if (!u) {
    const ipHash = await ipHashOf(req, env);
    if (await tooMany(env, "users", ipHash, 5)) return json({ok:false, error:"rate"}, 429, h);
    const name = clean(c.name || [c.given_name, c.family_name].filter(Boolean).join(" ") || d.name || email.split("@")[0], 120);
    // No password for these accounts: the stored value can never equal a PBKDF2 result, so password sign-in fails until one is set.
    const r = await env.DB.prepare("INSERT INTO users (email,name,phone,lang,pass_salt,pass_hash,ip_hash) VALUES (?,?,?,?,?,?,?)")
      .bind(email, name, "", clean(d.lang,5), toHex(crypto.getRandomValues(new Uint8Array(16))), "oauth:" + which, ipHash).run();
    u = await env.DB.prepare("SELECT * FROM users WHERE id=?").bind(r.meta && r.meta.last_row_id).first();
    await bump(env, "v3_register_" + which);
  }
  return json({ok:true, session: await newSession(env, u.id), user: pubUser(env, await refreshPaid(env, u))}, 200, h);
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

/* ---------- v4: free business listings + members' directory ----------
 * Craftsmen add their own business for free, choose what is shown, and keep a private link to edit, pause or delete it.
 * Nothing is collected from other sites. Each new or edited listing waits until the owner approves it from the email.
 * POST /api/v2/listing            {biz,contact_name,trades,cities,area,langs,about,phone,whatsapp,email,website,show_*,consent:true} -> {token}
 * GET  /api/v2/listing?t=         the business's own listing
 * POST /api/v2/listing/update     {t, ...same fields}  (goes back to review)
 * POST /api/v2/listing/pause      {t, paused:true|false}
 * POST /api/v2/listing/delete     {t}
 * POST /api/v2/listing/report     {phone, id, email, msg}  "listed without my permission": hides the listing (by id from the directory) and any with that phone until reviewed
 * GET|POST /api/v2/listing/review?k=   owner's approve / hide / delete page (link only in the owner's email)
 * GET  /api/v2/directory?cat=&city=   paid members only
 */
const LISTING_API = "https://ablestore-api.dana-sara9905.workers.dev/api/v2/listing/review?k=";
const digitsOf = p => { let d = String(p || "").replace(/\D/g, ""); if (d.startsWith("972")) d = "0" + d.slice(3); return d; };
const okSite = u => /^https?:\/\/[^\s/$.?#][^\s<>"]*$/i.test(u);
function listingFields(d){
  const L = {biz: clean(d.biz,100), contact_name: clean(d.contact_name,80), trades: pickList(d.trades, TRADES), cities: pickList(d.cities, CITY_KEYS),
    area: clean(d.area,80), langs: pickList(d.langs, LANG_KEYS), about: cleanMsg(d.about,400), phone: clean(d.phone,30),
    whatsapp: d.whatsapp ? 1 : 0, email: clean(d.email,120).toLowerCase(), website: clean(d.website,200),
    show_phone: d.show_phone === false ? 0 : 1, show_email: d.show_email ? 1 : 0, show_website: d.show_website ? 1 : 0, lang: clean(d.lang,5)};
  if (L.website && !/^https?:\/\//i.test(L.website)) L.website = "https://" + L.website;
  L.phone_digits = digitsOf(L.phone);
  if (!L.biz || !L.trades || !L.cities) return {err: "fields"};
  if (!/^0\d{8,9}$/.test(L.phone_digits)) return {err: "phone"};
  if (L.email && !okEmail(L.email)) return {err: "email"};
  if (L.website && !okSite(L.website)) return {err: "website"};
  if (!L.email) L.show_email = 0;
  if (!L.website) L.show_website = 0;
  return {L};
}
const listingLines = L => [`Business: ${L.biz}`, `Contact: ${L.contact_name}`, `Trades: ${L.trades}`, `Cities: ${L.cities}`, `Area: ${L.area}`,
  `Phone: ${L.phone} (WhatsApp: ${L.whatsapp ? "yes" : "no"}, shown: ${L.show_phone ? "yes" : "no"})`, `Email: ${L.email} (shown: ${L.show_email ? "yes" : "no"})`,
  `Website: ${L.website} (shown: ${L.show_website ? "yes" : "no"})`, `Languages: ${L.langs}`, "", L.about];
async function listingByToken(env, t){
  if (!/^[a-f0-9]{32}$/.test(t || "")) return null;
  return env.DB.prepare("SELECT * FROM listings WHERE token=?").bind(t).first();
}
const ownListing = r => { const {review_token, ip_hash, phone_digits, ...pub} = r; return pub; };

async function v4ListingCreate(req, env, h){
  const d = await body(req); if (!d) return json({ok:false, error:"Invalid request."}, 400, h);
  if (d.website_url) return json({ok:true, token:""}, 200, h);   // honeypot
  if (d.consent !== true) return json({ok:false, error:"consent"}, 400, h);
  const f = listingFields(d); if (f.err) return json({ok:false, error:f.err}, 400, h);
  const L = f.L, ipHash = await ipHashOf(req, env);
  if (await tooMany(env, "listings", ipHash, 3)) return json({ok:false, error:"rate"}, 429, h);
  const dup = await env.DB.prepare("SELECT id FROM listings WHERE phone_digits=? AND source='self' AND status<>'held' LIMIT 1").bind(L.phone_digits).first();
  if (dup) return json({ok:false, error:"dup"}, 409, h);
  await env.DB.prepare(OSM_FORGET + "source='osm' AND phone_digits=?").bind(L.phone_digits).run();
  const token = newToken(), review = newToken();
  const r = await env.DB.prepare(`INSERT INTO listings (token,review_token,biz,contact_name,trades,cities,area,langs,about,phone,phone_digits,whatsapp,email,website,show_phone,show_email,show_website,lang,consent_at,ip_hash)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'),?)`)
    .bind(token, review, L.biz, L.contact_name, L.trades, L.cities, L.area, L.langs, L.about, L.phone, L.phone_digits, L.whatsapp, L.email, L.website, L.show_phone, L.show_email, L.show_website, L.lang, ipHash).run();
  await notifyOwner(env, `New Ablestore listing to approve: ${L.biz}`, [...listingLines(L), "", "Approve, hide or delete it here:", LISTING_API + review], L.contact_name || L.biz, L.email);
  await bump(env, "v4_listing");
  return json({ok:true, token}, 200, h);
}
async function v4ListingGet(req, env, h){
  const r = await listingByToken(env, new URL(req.url).searchParams.get("t"));
  if (!r) return json({ok:false, error:"link"}, 404, h);
  return json({ok:true, listing: ownListing(r)}, 200, h);
}
async function v4ListingUpdate(req, env, h){
  const d = await body(req); if (!d) return json({ok:false, error:"Invalid request."}, 400, h);
  const r = await listingByToken(env, d.t); if (!r) return json({ok:false, error:"link"}, 404, h);
  const f = listingFields(d); if (f.err) return json({ok:false, error:f.err}, 400, h);
  const L = f.L;
  const dup = await env.DB.prepare("SELECT id FROM listings WHERE phone_digits=? AND id<>? AND source='self' AND status<>'held' LIMIT 1").bind(L.phone_digits, r.id).first();
  if (dup) return json({ok:false, error:"dup"}, 409, h);
  const status = r.status === "paused" || r.status === "held" ? r.status : "pending";
  await env.DB.prepare(`UPDATE listings SET biz=?,contact_name=?,trades=?,cities=?,area=?,langs=?,about=?,phone=?,phone_digits=?,whatsapp=?,email=?,website=?,
      show_phone=?,show_email=?,show_website=?,lang=?,status=?,approved_at=NULL,updated_at=datetime('now') WHERE id=?`)
    .bind(L.biz, L.contact_name, L.trades, L.cities, L.area, L.langs, L.about, L.phone, L.phone_digits, L.whatsapp, L.email, L.website, L.show_phone, L.show_email, L.show_website, L.lang, status, r.id).run();
  await notifyOwner(env, `Ablestore listing changed, approve again: ${L.biz}`, [...listingLines(L), "", "Approve, hide or delete it here:", LISTING_API + r.review_token], L.contact_name || L.biz, L.email);
  return json({ok:true, status}, 200, h);
}
async function v4ListingPause(req, env, h){
  const d = await body(req); if (!d) return json({ok:false, error:"Invalid request."}, 400, h);
  const r = await listingByToken(env, d.t); if (!r) return json({ok:false, error:"link"}, 404, h);
  if (r.status === "held") return json({ok:false, error:"held"}, 409, h);
  const status = d.paused ? "paused" : (r.approved_at ? "live" : "pending");
  await env.DB.prepare("UPDATE listings SET status=?, updated_at=datetime('now') WHERE id=?").bind(status, r.id).run();
  return json({ok:true, status}, 200, h);
}
async function v4ListingDelete(req, env, h){
  const d = await body(req); if (!d) return json({ok:false, error:"Invalid request."}, 400, h);
  const r = await listingByToken(env, d.t); if (!r) return json({ok:false, error:"link"}, 404, h);
  await env.DB.prepare("DELETE FROM listings WHERE id=?").bind(r.id).run();
  await bump(env, "v4_listing_deleted");
  return json({ok:true}, 200, h);
}
async function v4ListingReport(req, env, h){
  const d = await body(req); if (!d) return json({ok:false, error:"Invalid request."}, 400, h);
  if (d.website_url) return json({ok:true}, 200, h);
  const pd = digitsOf(d.phone), email = clean(d.email,120).toLowerCase(), msg = cleanMsg(d.msg,600), lid = parseInt(d.id, 10) || 0;
  // From a directory card's "this is my business, remove it" link the listing id comes along, so a phone isn't needed.
  if (!lid && !/^0\d{8,9}$/.test(pd)) return json({ok:false, error:"phone"}, 400, h);
  if (lid && pd && !/^0\d{8,9}$/.test(pd)) return json({ok:false, error:"phone"}, 400, h);
  if (email && !okEmail(email)) return json({ok:false, error:"email"}, 400, h);
  const ipHash = await ipHashOf(req, env);
  if (await tooMany(env, "listing_reports", ipHash, 3)) return json({ok:false, error:"rate"}, 429, h);
  const rows = (await env.DB.prepare("SELECT id, biz, review_token, source FROM listings WHERE status<>'removed' AND ((? <> '' AND phone_digits=?) OR id=?)").bind(pd, pd, lid).all()).results || [];
  if (rows.length) await env.DB.prepare(`UPDATE listings SET status='held', updated_at=datetime('now') WHERE id IN (${rows.map(() => "?").join(",")})`).bind(...rows.map(r => r.id)).run();
  await env.DB.prepare("INSERT INTO listing_reports (phone_digits,email,msg,matched,ip_hash) VALUES (?,?,?,?,?)").bind(pd, email, msg, rows.length, ipHash).run();
  await notifyOwner(env, `Ablestore removal request for ${pd || "listing #" + lid}${rows.length ? "" : " (no listing found)"}`,
    [`Phone: ${pd}`, `Listing: ${lid || ""}`, `Email: ${email}`, "", msg, "", rows.length ? "These listings are hidden until you decide:" : "No listing has this phone number.",
     ...rows.map(r => `${r.biz}: ${LISTING_API + r.review_token}`)], "", email);
  return json({ok:true}, 200, h);
}
const htmlEsc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function v4ListingReview(req, env){
  const url = new URL(req.url), k = url.searchParams.get("k") || "";
  const page = (inner, status) => new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Ablestore listing review</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:640px;margin:2rem auto;padding:0 1rem;color:#10232a}dt{font-weight:600;margin-top:.6rem}button{font:inherit;padding:.6rem 1.1rem;border-radius:10px;border:0;margin:.3rem .3rem 0 0;cursor:pointer}.ok{background:#0e4d64;color:#fff}.no{background:#eee}.del{background:#b91c1c;color:#fff}</style></head><body>${inner}</body></html>`,
    {status: status || 200, headers: {"content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "referrer-policy": "no-referrer"}});
  if (!/^[a-f0-9]{32}$/.test(k)) return page("<p>Link not valid.</p>", 404);
  const r = await env.DB.prepare("SELECT * FROM listings WHERE review_token=?").bind(k).first();
  if (!r) return page("<p>This listing no longer exists.</p>", 404);
  let done = "";
  if (req.method === "POST") {
    const a = (await req.formData()).get("a");
    if (a === "approve") { await env.DB.prepare("UPDATE listings SET status='live', approved_at=datetime('now') WHERE id=?").bind(r.id).run(); done = "Approved. Members can see it now."; }
    else if (a === "hide") { await env.DB.prepare("UPDATE listings SET status='held' WHERE id=?").bind(r.id).run(); done = "Hidden. Members can't see it."; }
    else if (a === "delete") {
      if (r.source === "osm") await env.DB.prepare(OSM_FORGET + "id=?").bind(r.id).run();
      else await env.DB.prepare("DELETE FROM listings WHERE id=?").bind(r.id).run();
      return page("<p><strong>Deleted.</strong></p>");
    }
    r.status = a === "approve" ? "live" : a === "hide" ? "held" : r.status;
  }
  const row = (k2, v) => `<dt>${k2}</dt><dd>${htmlEsc(v) || "–"}</dd>`;
  return page(`<h1>${htmlEsc(r.biz)}</h1>${done ? `<p><strong>${done}</strong></p>` : ""}<p>Status: <strong>${htmlEsc(r.status)}</strong></p><dl>
    ${row("Contact", r.contact_name)}${row("Trades", r.trades)}${row("Cities", r.cities)}${row("Area", r.area)}
    ${row("Phone", `${r.phone} · WhatsApp ${r.whatsapp ? "yes" : "no"} · shown ${r.show_phone ? "yes" : "no"}`)}
    ${row("Email", `${r.email} · shown ${r.show_email ? "yes" : "no"}`)}${row("Website", `${r.website} · shown ${r.show_website ? "yes" : "no"}`)}
    ${row("Languages", r.langs)}${row("About", r.about)}${r.source === "osm" ? row("Source", "OpenStreetMap " + r.osm_id + " (added automatically, refreshed daily)") : row("Added", r.created_at + " UTC, consent ticked " + r.consent_at)}</dl>
    <form method="post"><button class="ok" name="a" value="approve">Approve</button><button class="no" name="a" value="hide">Hide</button><button class="del" name="a" value="delete">Delete</button></form>`);
}
async function v4Directory(req, env, h){
  const g = await paidUser(req, env, h); if (g.err) return g.err;
  const sp = new URL(req.url).searchParams, cat = sp.get("cat") || "", city = sp.get("city") || "";
  const where = ["status='live'"], args = [];
  if (TRADES.has(cat)) { where.push("(','||trades||',') LIKE ?"); args.push(`%,${cat},%`); }
  if (CITY_KEYS.has(city)) { where.push("(','||cities||',') LIKE ?"); args.push(`%,${city},%`); }
  const r = await env.DB.prepare(`SELECT id, biz, contact_name, trades, cities, area, langs, about, whatsapp, approved_at, source, osm_id,
      CASE WHEN show_phone=1 THEN phone END AS phone, CASE WHEN show_email=1 THEN email END AS email, CASE WHEN show_website=1 THEN website END AS website
    FROM listings WHERE ${where.join(" AND ")} ORDER BY (source='self') DESC, approved_at DESC LIMIT 600`).bind(...args).all();
  await bump(env, "v4_directory_view");
  return json({ok:true, listings: (r.results || []).map(x => ({...x, whatsapp: x.phone ? x.whatsapp : 0}))}, 200, h);
}

/* ---------- v4.1: businesses published on OpenStreetMap ----------
 * Once a day (from the hourly cron, when the last run is over 20 hours old) we ask the public Overpass API for
 * craft businesses in Israel that publish a name and a phone number, and keep them in `listings` with source='osm'.
 * Shown to paying members with "© OpenStreetMap contributors" (ODbL). Entries gone from OSM are dropped on the next run.
 * A removal request (by phone) or the owner's Delete keeps the entry hidden for good ('held' / 'removed'), and a business
 * that registers itself replaces its OSM entry. */
const OSM_TRADE = {plumber:"plumb", electrician:"elec", hvac:"ac", air_conditioning:"ac", carpenter:"handy", handyman:"handy",
  tiler:"handy", plasterer:"handy", glazier:"handy", roofer:"handy", painter:"paint", locksmith:"lock", key_cutter:"lock",
  cleaning:"clean", removals:"move"};
const CITY_LL = {naz:[32.7019,35.2971], hfa:[32.7940,34.9896], jlm:[31.7683,35.2137], tlv:[32.0853,34.7818], umf:[32.5196,35.1535],
  akk:[32.9278,35.0817], tyb:[32.2667,35.0103], bs:[31.2518,34.7913], rht:[31.3925,34.7544], lod:[31.9516,34.8953], rml:[31.9293,34.8656],
  shf:[32.8056,35.1694], ntn:[32.3215,34.8532], rsh:[31.9730,34.7925], ash:[31.8014,34.6435]};
const OSM_QUERY = `[out:json][timeout:120];area["ISO3166-1"="IL"][admin_level=2]->.a;(nwr["craft"~"^(${Object.keys(OSM_TRADE).join("|")})$"](area.a);nwr["shop"="locksmith"](area.a);nwr["office"="moving_company"](area.a););out tags center qt;`;
function nearestCity(lat, lon){
  let best = "", bd = 15;  // km
  for (const [k, [a, b]] of Object.entries(CITY_LL)) {
    const d = Math.hypot((lat - a) * 111, (lon - b) * 111 * Math.cos(a * Math.PI / 180));
    if (d < bd) { bd = d; best = k; }
  }
  return best;
}
function osmRow(e){
  const t = e.tags || {};
  const trade = t.shop === "locksmith" ? "lock" : t.office === "moving_company" ? "move" : OSM_TRADE[t.craft];
  const name = clean(t.name || t["name:he"] || t["name:ar"] || t["name:en"], 100);
  let phone = clean(String(t.phone || t["contact:phone"] || t["contact:mobile"] || t.mobile || "").split(";")[0], 30);
  let pd = digitsOf(phone);
  if (!/^0\d{8,9}$/.test(pd)) { phone = ""; pd = null; }   // businesses without a (valid) phone are listed too, with address, website and map link
  if (!trade || !name) return null;
  const street = [t["addr:street"], t["addr:housenumber"]].filter(Boolean).join(" "), town = t["addr:city"] || t["addr:place"] || "";
  const lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
  const email = clean(t.email || t["contact:email"], 120).toLowerCase(), site = clean(t.website || t["contact:website"], 200);
  return {osm_id: `${e.type}/${e.id}`, biz: name, trades: trade, cities: lat != null ? nearestCity(lat, lon) : "",
    area: clean([street, town].filter(Boolean).join(", "), 120), phone, phone_digits: pd, whatsapp: /whatsapp/i.test(JSON.stringify(t)) ? 1 : 0,
    email: okEmail(email) ? email : "", website: okSite(site) ? site : (okSite("https://" + site) && /\./.test(site) ? "https://" + site : "")};
}
async function kvGet(env, k){ const r = await env.DB.prepare("SELECT v FROM kv WHERE k=?").bind(k).first(); return r ? r.v : null; }
async function kvSet(env, k, v){ await env.DB.prepare("INSERT INTO kv (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(k, String(v)).run(); }
async function refreshOsm(env, force){
  const last = await kvGet(env, "osm_last_run");
  if (!force && last && Date.now() - Date.parse(last) < 20 * 3600000) return {skipped: true};
  const start = iso(Date.now());
  // Public Overpass servers with no stated limits (wiki.openstreetmap.org/wiki/Overpass_API, Dec 2026). The main overpass-api.de
  // asks websites and commercial apps not to use it, so it isn't on the list. One query a day; the next server is tried if one fails.
  const servers = env.OVERPASS_URL ? [env.OVERPASS_URL] : ["https://overpass.private.coffee/api/interpreter", "https://maps.vk.com/osm/tools/overpass/api/interpreter"];
  let data = null; const errs = [];
  for (const url of servers) {
    try {
      const r = await fetch(url, {method: "POST", headers: {"content-type": "application/x-www-form-urlencoded", "user-agent": "Ablestore-directory/1.0 (+https://getablestore.com)"},
        body: "data=" + encodeURIComponent(OSM_QUERY)});
      if (r.ok) { const j = await r.json(); if (Array.isArray(j.elements) && !j.remark) { data = j; break; } errs.push(new URL(url).host + " bad"); }
      else errs.push(new URL(url).host + " " + r.status);
    } catch (e) { errs.push(new URL(url).host + " " + (e && e.message || "failed").slice(0, 60)); }
  }
  // A failed run doesn't count, so the next hourly cron tries again.
  if (!data) { await kvSet(env, "osm_last_result", `error at ${start}: ${errs.join("; ")}`); return {error: errs}; }
  await kvSet(env, "osm_last_run", start);
  const rows = [], seen = new Set();
  for (const e of data.elements || []) { const x = osmRow(e); if (x && !seen.has(x.osm_id)) { seen.add(x.osm_id); rows.push(x); } }
  const selfPhones = new Set(((await env.DB.prepare("SELECT phone_digits FROM listings WHERE source='self'").all()).results || []).map(x => x.phone_digits));
  const stmts = rows.filter(x => !x.phone_digits || !selfPhones.has(x.phone_digits)).map(x => env.DB.prepare(
    `INSERT INTO listings (token,review_token,status,approved_at,biz,trades,cities,area,phone,phone_digits,whatsapp,email,website,show_phone,show_email,show_website,consent_at,source,osm_id,seen_at)
     VALUES (?,?,'live',datetime('now'),?,?,?,?,?,?,?,?,?,?,?,?,'osm','osm',?,?)
     ON CONFLICT(osm_id) DO UPDATE SET biz=excluded.biz,trades=excluded.trades,cities=excluded.cities,area=excluded.area,phone=excluded.phone,
       phone_digits=excluded.phone_digits,whatsapp=excluded.whatsapp,email=excluded.email,website=excluded.website,show_phone=excluded.show_phone,show_email=excluded.show_email,
       show_website=excluded.show_website,seen_at=excluded.seen_at,updated_at=datetime('now') WHERE listings.status NOT IN ('held','removed')`)
    .bind(newToken(), newToken(), x.biz, x.trades, x.cities, x.area, x.phone, x.phone_digits, x.whatsapp, x.email, x.website, x.phone ? 1 : 0, x.email ? 1 : 0, x.website ? 1 : 0, x.osm_id, start));
  for (let i = 0; i < stmts.length; i += 40) await env.DB.batch(stmts.slice(i, i + 40));
  // Gone from OpenStreetMap since the last run (held/removed rows stay as "don't list again" markers)
  const gone = await env.DB.prepare("DELETE FROM listings WHERE source='osm' AND status='live' AND (seen_at IS NULL OR seen_at < ?)").bind(start).run();
  const res = {server: errs.length, elements: (data.elements || []).length, kept: stmts.length, removed: gone.meta ? gone.meta.changes : 0, at: start};
  await kvSet(env, "osm_last_result", JSON.stringify(res));
  await bump(env, "v4_osm_refresh");
  return res;
}
// A business that is removed for good keeps only its OSM id, so the daily refresh doesn't list it again.
const OSM_FORGET = "UPDATE listings SET status='removed', biz='', contact_name=NULL, area=NULL, about=NULL, phone=NULL, phone_digits=NULL, email=NULL, website=NULL, updated_at=datetime('now') WHERE ";

/* ---------- Reminder before a one-month payment runs out (cron) ----------
 * Runs from the Worker's cron trigger. Each one-month payer whose access ends within REMIND_DAYS gets one email
 * (per paid period) with a link to pay the next month. reminded_for = the paid_until it was sent for.
 * Sending to subscribers needs Cloudflare Email Sending (Workers Paid + getablestore.com onboarded); if a send is
 * refused, the owner is told once per period so she can remind them by hand. */
const REMIND = {
  ar: {s: "اشتراكك في Ablestore ينتهي في {d}", b: ["مرحبًا {n}،", "", "دفعت لشهر واحد في Ablestore، وينتهي اشتراكك في {d}.", "لتستمر دون انقطاع، ادفع الشهر القادم (9.99 ₪) بـ Bit أو Apple Pay أو Google Pay أو بالبطاقة:", "{u}", "", "يُضاف الشهر الجديد بعد نهاية شهرك الحالي، فلا تخسر أي يوم.", "", "فريق Ablestore"]},
  he: {s: "המנוי שלך ב-Ablestore מסתיים ב-{d}", b: ["שלום {n},", "", "שילמת על חודש אחד ב-Ablestore, והמנוי שלך מסתיים ב-{d}.", "כדי להמשיך בלי הפסקה, אפשר לשלם על החודש הבא (9.99 ₪) ב-Bit, Apple Pay, Google Pay או בכרטיס:", "{u}", "", "החודש החדש מתווסף אחרי סוף החודש הנוכחי, כך שלא מפסידים אף יום.", "", "צוות Ablestore"]},
  en: {s: "Your Ablestore subscription ends on {d}", b: ["Hi {n},", "", "You paid for one month of Ablestore, and your subscription ends on {d}.", "To keep going without a break, pay for next month (9.99 ₪) with Bit, Apple Pay, Google Pay or a card:", "{u}", "", "The new month is added after your current one ends, so you don't lose any days.", "", "The Ablestore team"]}
};
const b64utf8 = str => { let b = ""; for (const x of TE.encode(str)) b += String.fromCharCode(x); return btoa(b); };
function reminderMail(env, u){
  const lang = REMIND[u.lang] ? u.lang : "he";
  const loc = {ar: "ar", he: "he-IL", en: "en-GB"}[lang];
  const d = new Date(u.paid_until).toLocaleDateString(loc, {day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jerusalem"});
  const url = `https://getablestore.com/subscribe/?lang=${lang}`;
  const R = REMIND[lang], name = String(u.name || "").replace(/[\r\n<>]/g, "").slice(0, 60) || (lang === "en" ? "there" : "");
  const subject = R.s.replace("{d}", d);
  const text = R.b.join("\r\n").replace("{n}", name).replace(/\{d\}/g, d).replace("{u}", url);
  const from = env.FORM_FROM || "forms@getablestore.com";
  const raw = [
    `From: Ablestore <${from}>`, `To: <${u.email}>`, `Reply-To: hello@getablestore.com`,
    `Subject: =?UTF-8?B?${b64utf8(subject)}?=`, `Message-ID: <${crypto.randomUUID()}@getablestore.com>`,
    `Date: ${new Date().toUTCString()}`, "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64", "", b64utf8(text).replace(/.{76}/g, "$&\r\n")
  ].join("\r\n");
  return {from, to: u.email, raw, subject, text};
}
async function remindExpiring(env){
  const now = iso(Date.now()), until = iso(Date.now() + REMIND_DAYS * DAY);
  const rows = await env.DB.prepare("SELECT * FROM users WHERE plan='once' AND (sub_status IS NULL OR sub_status<>1) AND paid_until>? AND paid_until<=? AND (reminded_for IS NULL OR reminded_for NOT IN (paid_until, 'fail:'||paid_until)) LIMIT 50")
    .bind(now, until).all();
  let sent = 0, failed = 0;
  for (const u of rows.results || []) {
    if (isFree(env, u)) continue;
    const m = reminderMail(env, u);
    let mark = u.paid_until;
    try { await env.LEAD_MAIL.send(new EmailMessage(m.from, m.to, m.raw)); sent++; await bump(env, "v3_remind_sent"); }
    catch (e) {
      failed++; mark = "fail:" + u.paid_until; console.log("reminder send failed", u.id, e && (e.code || e.message));
      await bump(env, "v3_remind_failed");
      await notifyOwner(env, `Ablestore: couldn't send a renewal reminder to ${u.email}`, [
        `Account: ${u.email}`, `Access ends: ${u.paid_until}`, `Error: ${String(e && (e.code || e.message) || "unknown").slice(0, 200)}`, "",
        "Sending to subscribers needs Cloudflare Email Sending (Workers Paid plan, getablestore.com added as a sending domain).",
        "Until then you can remind them yourself. Their pay link: https://getablestore.com/subscribe/"]);
    }
    await env.DB.prepare("UPDATE users SET reminded_for=? WHERE id=?").bind(mark, u.id).run();
  }
  return {due: (rows.results || []).length, sent, failed};
}

export default {
  async scheduled(event, env, ctx){
    ctx.waitUntil(remindExpiring(env).then(r => console.log("reminders", JSON.stringify(r))));
    ctx.waitUntil(refreshOsm(env).then(r => console.log("osm", JSON.stringify(r))).catch(e => console.log("osm failed", e && e.message)));
  },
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
      if (p === "/api/v2/customer" && req.method === "POST") return await v2Customer(req, env, h);
      if (p === "/api/v2/pro" && req.method === "POST") return await v2Pro(req, env, h);
      if (p === "/api/v2/pro/jobs" && req.method === "GET") return await v2ProJobs(req, env, h);
      if (p === "/api/v2/pro/quote" && req.method === "POST") return await v2Quote(req, env, h);
      if (p === "/api/v2/job" && req.method === "GET") return await v2Job(req, env, h);
      if (p === "/api/v2/job/hire" && req.method === "POST") return await v2Hire(req, env, h);
      if (p === "/api/v2/auth/register" && req.method === "POST") return await v3Register(req, env, h);
      if (p === "/api/v2/auth/login" && req.method === "POST") return await v3Login(req, env, h);
      if (p === "/api/v2/auth/logout" && req.method === "POST") return await v3Logout(req, env, h);
      if (p === "/api/v2/auth/delete" && req.method === "POST") return await v3Delete(req, env, h);
      if (p === "/api/v2/auth/config" && req.method === "GET") return v3AuthConfig(req, env, h);
      if (p === "/api/v2/auth/oauth" && req.method === "POST") return await v3Oauth(req, env, h);
      if (p === "/api/v2/me" && req.method === "GET") return await v3Me(req, env, h);
      if (p === "/api/v2/me" && req.method === "POST") return await v3Profile(req, env, h);
      if (p === "/api/v2/admin" && req.method === "GET") return await v3Admin(req, env, h);
      if (p === "/api/v2/mine" && req.method === "GET") return await v3Mine(req, env, h);
      if (p === "/api/v2/billing/start" && req.method === "POST") return await v3BillingStart(req, env, h);
      if (p === "/api/v2/billing/cancel" && req.method === "POST") return await v3BillingCancel(req, env, h);
      if (p === "/api/v2/billing/webhook" && req.method === "POST") return await v3Webhook(req, env, h);
      if (p === "/api/v2/listing" && req.method === "POST") return await v4ListingCreate(req, env, h);
      if (p === "/api/v2/listing" && req.method === "GET") return await v4ListingGet(req, env, h);
      if (p === "/api/v2/listing/update" && req.method === "POST") return await v4ListingUpdate(req, env, h);
      if (p === "/api/v2/listing/pause" && req.method === "POST") return await v4ListingPause(req, env, h);
      if (p === "/api/v2/listing/delete" && req.method === "POST") return await v4ListingDelete(req, env, h);
      if (p === "/api/v2/listing/report" && req.method === "POST") return await v4ListingReport(req, env, h);
      if (p === "/api/v2/listing/review" && (req.method === "GET" || req.method === "POST")) return await v4ListingReview(req, env);
      if (p === "/api/v2/directory" && req.method === "GET") return await v4Directory(req, env, h);
      if (p === "/api/health") return json({ok:true, v:4.1, billing: billingOn(env), osm: await kvGet(env, "osm_last_result").catch(() => null)}, 200, h);
    } catch (e) {
      console.log("error", e && e.stack);
      return json({ok:false, error:"Server error. Please email hello@getablestore.com."}, 500, h);
    }
    return json({error:"Not found"}, 404, h);
  }
};
