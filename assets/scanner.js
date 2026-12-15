/* Ablestore free scanner. Runs axe-core in the visitor's browser. MPL-2.0 axe-core is loaded unmodified from cdnjs. */
(function(){
"use strict";
const CFG = window.ABLESTORE || {};
const AXE_SRC = CFG.axeSrc || "https://cdnjs.cloudflare.com/ajax/libs/axe-core/4.10.3/axe.min.js";
const AXE_TAGS = ["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa","best-practice"];
const SITE = "https://getablestore.com";

/* [plain-English problem, how to fix on Shopify, who is affected] */
const FIXES = {
  "image-alt": ["Images are missing alt text, so screen-reader users hear nothing or a file name.", "In Shopify admin, add alt text to each product image (Products → image → Add alt text). In theme code, output it with {{ image.alt | escape }} in the img tag. Decorative images get alt=\"\".", "Blind and low-vision shoppers using screen readers"],
  "link-name": ["Some links have no readable name, e.g. icon-only links like a cart or social icon.", "Add visually hidden text inside the link (<span class=\"visually-hidden\">Cart</span>) or an aria-label on the <a>.", "Screen-reader and voice-control users"],
  "button-name": ["Buttons with no accessible name, often quantity +/- buttons, close (×) buttons or slider arrows.", "Give each icon button an aria-label, e.g. aria-label=\"Increase quantity for {{ product.title | escape }}\".", "Screen-reader and voice-control users"],
  "label": ["Form fields without a label: newsletter signup, search, quantity or contact forms.", "Connect a <label for=\"id\"> to each input, or use a visually hidden label. A placeholder alone is not a label.", "Screen-reader users, people with cognitive disabilities"],
  "color-contrast": ["Text doesn't stand out enough from its background for low-vision shoppers.", "Raise contrast to at least 4.5:1 (3:1 for large text). In Shopify, adjust colour schemes in Theme settings → Colors; sale badges and grey ‘compare at’ prices are common offenders.", "Low-vision and colour-blind shoppers, anyone on a phone in sunlight"],
  "html-has-lang": ["The page doesn't declare its language, so screen readers may read it with the wrong voice.", "In layout/theme.liquid make sure the html tag has lang=\"{{ request.locale.iso_code }}\".", "Screen-reader users"],
  "document-title": ["The page has no title.", "Make sure theme.liquid outputs <title>{{ page_title }}</title>.", "Screen-reader users, everyone with many tabs open"],
  "heading-order": ["Heading levels skip (e.g. h1 → h4), which breaks the page outline for screen-reader users.", "Use headings in order. In section settings, pick heading levels by structure, not by size; change the size with CSS.", "Screen-reader users who navigate by heading"],
  "page-has-heading-one": ["The page has no main heading (h1).", "Product templates should render the product title as the h1; the home page should have one h1.", "Screen-reader users"],
  "region": ["Content sits outside page landmarks, making it harder to navigate by region.", "Wrap content in <header>, <nav>, <main> and <footer>. Most Shopify 2.0 themes have these; check custom sections and app embeds.", "Screen-reader users"],
  "landmark-one-main": ["The page has no <main> landmark.", "Wrap the {{ content_for_layout }} output in <main id=\"MainContent\"> in theme.liquid.", "Screen-reader users"],
  "aria-allowed-attr": ["ARIA attributes are used on elements that don't support them.", "Remove or correct the attribute; often from third-party apps (reviews, popups). Report it to the app vendor too.", "Screen-reader users"],
  "aria-hidden-focus": ["Elements hidden from screen readers can still receive keyboard focus, often in closed menus or drawers.", "When a drawer or menu is closed, also set tabindex=\"-1\" or use the inert attribute on its contents.", "Keyboard and screen-reader users"],
  "duplicate-id": ["The same id is used more than once, which can break labels and ARIA.", "Make ids unique, e.g. append {{ section.id }} or {{ forloop.index }}.", "Screen-reader users"],
  "duplicate-id-aria": ["An id that labels a control is used more than once, so the wrong label may be read.", "Make the id unique with {{ section.id }}; check variant pickers and repeated product cards.", "Screen-reader users"],
  "list": ["Lists contain things other than list items.", "Only <li> elements directly inside <ul>/<ol>.", "Screen-reader users"],
  "listitem": ["List items are used outside a list.", "Wrap <li> elements in a <ul> or <ol>.", "Screen-reader users"],
  "frame-title": ["Embedded frames (videos, maps, app widgets) have no title.", "Add title=\"Product video\" (or similar) to each iframe.", "Screen-reader users"],
  "select-name": ["Dropdowns (often variant pickers or sort-by) have no label.", "Add a <label> connected to the <select>, e.g. ‘Size’ or ‘Sort by’.", "Screen-reader users"],
  "input-image-alt": ["Image buttons have no alt text.", "Add alt text describing the action, e.g. alt=\"Search\".", "Screen-reader users"],
  "meta-viewport": ["Zooming is disabled on mobile.", "Remove maximum-scale=1 and user-scalable=no from the viewport meta tag in theme.liquid.", "Low-vision shoppers on phones"],
  "empty-heading": ["Headings with no text inside.", "Remove empty heading tags or fill them; often caused by blank section headings.", "Screen-reader users"],
  "target-size": ["Some buttons or links are too small or too close together to tap reliably (WCAG 2.2).", "Make tap targets at least 24×24px, ideally 44×44px on mobile. Quantity +/- buttons and swatches are the usual culprits; increase padding in CSS.", "People with tremors or limited dexterity, everyone on mobile"],
  "nested-interactive": ["Interactive elements are nested inside each other (e.g. a button inside a link), which confuses assistive tech.", "Restructure so each control is separate.", "Screen-reader and keyboard users"],
  "link-in-text-block": ["Links inside paragraphs are distinguished only by colour.", "Underline links in body text, or give them 3:1 contrast with surrounding text plus a non-colour cue on focus.", "Colour-blind shoppers"],
  "aria-required-children": ["A widget's ARIA role is missing the child roles it needs (common in custom tabs and menus).", "Use native elements where possible, or add the required roles (e.g. role=\"tab\" inside role=\"tablist\").", "Screen-reader users"],
  "scrollable-region-focusable": ["A scrolling area can't be reached with the keyboard (often product carousels).", "Add tabindex=\"0\" and an accessible name to the scroll container, or provide previous/next buttons.", "Keyboard-only users"]
};
const SEV = ["critical","serious","moderate","minor"];
const WEIGHT = {critical:10,serious:5,moderate:2,minor:1};

const $ = id => document.getElementById(id);
function esc(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function wcagRefs(tags){return tags.filter(t=>/^wcag\d{3,}$/.test(t)).map(t=>{const d=t.slice(4);return d[0]+"."+d[1]+"."+d.slice(2)}).join(", ")}
function track(name, data){
  try{ if(CFG.apiBase) navigator.sendBeacon(CFG.apiBase+"/api/event", JSON.stringify({e:name, d:data||{}, p:location.pathname})); }catch(_){}
}
function load(level){
  if(!level) return "low";
  return level >= 60 ? "high" : level >= 20 ? "moderate" : "low";
}

/* ===== Results ===== */
let last = null;
function render(results, source){
  const box = $("results");
  const v = results.violations.slice().sort((a,b)=>SEV.indexOf(a.impact)-SEV.indexOf(b.impact) || b.nodes.length-a.nodes.length);
  const counts = {critical:0,serious:0,moderate:0,minor:0};
  v.forEach(x=>counts[x.impact||"minor"]+=x.nodes.length);
  const weighted = SEV.reduce((a,s)=>a+counts[s]*WEIGHT[s],0);
  const lvl = load(weighted);
  const total = v.reduce((a,x)=>a+x.nodes.length,0);
  last = {v, passes: results.passes.length, source, counts, total, lvl, date: new Date().toISOString().slice(0,10)};

  let h = `<h3 id="res-h">Results${source?` for ${esc(source)}`:""}</h3>
  <div class="scorecard"><div><strong>Automated issue load: ${lvl}</strong><br><span class="hint">${v.length} issue types across ${total} elements. This is a triage signal from automated checks, not a compliance rating.</span></div></div>
  <div class="score">`;
  SEV.forEach(s=>h+=`<div class="pill ${s}"><b>${counts[s]}</b>${s}</div>`);
  h += `<div class="pill passes"><b>${results.passes.length}</b>checks passed</div></div>`;
  if(!v.length){
    h += `<p>No automated violations found on this page. Automated tools catch only part of real-world issues, so a keyboard and screen-reader check is still worth doing.</p>`;
  } else {
    h += `<h4>Fix these first</h4><ol>`;
    v.slice(0,3).forEach(x=>{const f=FIXES[x.id];h+=`<li>${esc(f?f[0]:x.help)}</li>`});
    h += `</ol><h4>All issues</h4>`;
  }
  v.forEach(x=>{
    const f = FIXES[x.id];
    const refs = wcagRefs(x.tags);
    h += `<details class="issue"><summary><span class="sev ${x.impact}">${x.impact}</span>${esc(f?f[0]:x.help)} <span class="wcag">· ${x.nodes.length} element${x.nodes.length>1?"s":""}${refs?` · WCAG ${refs}`:""}</span></summary>`;
    if(f) h += `<p class="who"><strong>Who this affects:</strong> ${esc(f[2])}</p>`;
    h += `<div class="fix"><strong>How to fix:</strong> ${esc(f?f[1]:x.description)}</div>`;
    h += `<p class="wcag">Rule: <a href="${esc(x.helpUrl)}" target="_blank" rel="noopener">${esc(x.id)}<span class="visually-hidden"> (opens in a new tab)</span></a></p>`;
    x.nodes.slice(0,5).forEach(n=>h+=`<pre>${esc(n.html.slice(0,300))}</pre>`);
    if(x.nodes.length>5) h += `<p class="hint">…and ${x.nodes.length-5} more.</p>`;
    h += `</details>`;
  });
  h += `<div class="row no-print">
      <button class="btn ghost small" type="button" id="dl-md">Download report (.md)</button>
      <button class="btn ghost small" type="button" id="dl-csv">Download issues (.csv)</button>
      <button class="btn ghost small" type="button" id="dl-pdf">Print / save as PDF</button>
      <button class="btn ghost small" type="button" id="copy">Copy report</button>
    </div>
    <div class="upsell no-print">
      <strong>Want these fixed in your theme code?</strong>
      <p style="margin:6px 0 12px">A Starter Fix covers your menu, a product page and the cart for $249. A Fix Sprint covers your home, collection, product, cart and one content page for $490. Both include code fixes in a duplicate theme, a manual keyboard and screen-reader pass, and a before/after report. Your store's first fix is $50 off.</p>
      <a class="btn" href="#contact" id="upsell-btn">Get a fixed quote for these issues</a>
      <span class="hint" style="margin-left:8px">We reply within one business day. Nothing is charged until you approve the scope.</span>
    </div>
    <p class="note no-print" style="margin-top:14px">To check every product image in the store at once, use the free <a href="/tools/shopify-alt-text-checker/">alt text checker</a>.</p>
    <p class="note" style="margin-top:14px">Automated scans find only part of real-world issues. Keyboard traps, confusing focus order, unclear error messages and screen-reader problems in cart drawers need a person to test.</p>`;
  box.innerHTML = h;
  $("dl-md").onclick = ()=>{download("ablestore-scan-"+last.date+".md", toMarkdown(), "text/markdown");track("report_download",{f:"md"})};
  $("dl-csv").onclick = ()=>{download("ablestore-scan-"+last.date+".csv", toCSV(), "text/csv");track("report_download",{f:"csv"})};
  $("dl-pdf").onclick = ()=>{document.querySelectorAll("#results details").forEach(d=>d.open=true);track("report_download",{f:"pdf"});window.print()};
  $("copy").onclick = async ()=>{try{await navigator.clipboard.writeText(toMarkdown());$("copy").textContent="Copied ✓"}catch(e){$("copy").textContent="Copy failed: use Download"}};
  $("upsell-btn").onclick = ()=>{prefillContact();track("upsell_click",{lvl})};
  const h3 = $("res-h"); h3.tabIndex = -1; h3.focus();
  track("scan_done",{types:v.length,total,lvl,mode:source});
}
function prefillContact(){
  const u = $("f-url"), m = $("f-msg"), s = $("f-scan");
  if(last && last.source && /^https?:/.test(last.source) && u && !u.value) u.value = last.source;
  if(s && last) s.value = `${last.v.length} issue types, ${last.total} elements (critical ${last.counts.critical}, serious ${last.counts.serious}, moderate ${last.counts.moderate}, minor ${last.counts.minor}); top: ${last.v.slice(0,5).map(x=>x.id).join(", ")}`;
  if(m && !m.value && last) m.value = "I ran the free scan and would like a quote to fix what it found.";
  const p = $("f-plan"); if(p) p.value = "Fix Sprint";
}
function download(name, text, type){
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text],{type:type+";charset=utf-8"}));
  a.download = name; a.textContent = "Download " + name; a.hidden = true; document.body.appendChild(a); a.click();
  setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500);
}
function toMarkdown(){
  const L = last; let m = `# Accessibility scan${L.source?` – ${L.source}`:""}\nDate: ${L.date}\nEngine: axe-core 4.10 (WCAG 2.0/2.1/2.2 A & AA + best practices), run by the Ablestore free scanner (${SITE})\n\n`;
  m += `Automated issue load: ${L.lvl}. Violations: ${L.v.length} rules, ${L.total} elements (critical ${L.counts.critical}, serious ${L.counts.serious}, moderate ${L.counts.moderate}, minor ${L.counts.minor}). Passed checks: ${L.passes}\n\n`;
  m += `Note: automated checks cover only part of WCAG. This report is not a certificate of compliance.\n\n`;
  L.v.forEach(x=>{const f=FIXES[x.id];m+=`## [${x.impact}] ${x.help} (${x.id})\nWCAG: ${wcagRefs(x.tags)||"best practice"}\n${f?f[0]+"\nWho it affects: "+f[2]+"\nFix: "+f[1]:x.description}\nElements: ${x.nodes.length}\n${x.nodes.slice(0,3).map(n=>"    "+n.html.slice(0,200).replace(/\n/g," ")).join("\n")}\nReference: ${x.helpUrl}\n\n`});
  return m;
}
function toCSV(){
  const q = s => `"${String(s).replace(/"/g,'""')}"`;
  let c = "severity,rule,wcag,elements,problem,fix,reference\n";
  last.v.forEach(x=>{const f=FIXES[x.id];c+=[x.impact,x.id,wcagRefs(x.tags),x.nodes.length,f?f[0]:x.help,f?f[1]:x.description,x.helpUrl].map(q).join(",")+"\n"});
  return c;
}

/* ===== HTML scanning in a sandboxed-by-sanitising iframe ===== */
function sanitize(html, baseUrl){
  let out = html.replace(/<script\b[\s\S]*?<\/script>/gi,"")
             .replace(/<script\b[^>]*\/?>/gi,"")
             .replace(/<noscript\b[\s\S]*?<\/noscript>/gi,"")
             .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi,"")
             .replace(/(href|src|action|formaction)\s*=\s*(["'])\s*javascript:[^"']*\2/gi,'$1="#"')
             .replace(/<meta[^>]+http-equiv[^>]*>/gi,"")
             .replace(/<base\b[^>]*>/gi,"");
  if(baseUrl){
    const tag = `<base href="${esc(baseUrl)}">`;
    out = /<head[^>]*>/i.test(out) ? out.replace(/<head([^>]*)>/i, `<head$1>${tag}`) : tag + out;
  }
  return out;
}
function scanHTML(html, label, baseUrl, statusEl){
  const status = statusEl || $("status");
  if(!html.trim()){status.textContent="Paste some HTML first.";return Promise.resolve()}
  status.textContent = "Scanning…";
  $("results").innerHTML="";
  const old = $("scanframe"); if(old) old.remove();
  const fr = document.createElement("iframe");
  fr.id="scanframe"; fr.title="Page being scanned"; fr.setAttribute("aria-hidden","true"); fr.tabIndex=-1;
  fr.style.cssText="position:absolute;left:-10000px;top:0;width:1280px;height:900px;border:0";
  document.body.appendChild(fr);
  return new Promise((resolve)=>{
    let done = false;
    fr.onload = ()=>{
      if(done) return; done = true;
      const d = fr.contentDocument;
      const s = d.createElement("script");
      s.src = AXE_SRC;
      s.onload = ()=>{
        // give stylesheets from the store's CDN a moment to apply before contrast checks
        setTimeout(()=>{
          fr.contentWindow.axe.run(d, {runOnly:{type:"tag",values:AXE_TAGS}, resultTypes:["violations"]})
            .then(r=>{status.textContent=`Done: ${r.violations.length} issue types found.`;render(r,label);resolve(r)})
            .catch(e=>{status.textContent="Scan failed: "+e.message;resolve()});
        }, baseUrl ? 1500 : 0);
      };
      s.onerror = ()=>{status.textContent="Couldn't load the scan engine. Check your connection and try again.";resolve()};
      (d.head||d.documentElement).appendChild(s);
    };
    fr.srcdoc = sanitize(html, baseUrl);
  });
}

/* ===== URL scan (needs the Ablestore API worker) ===== */
async function scanURL(){
  const st = $("url-status"), inp = $("store-url"), btn = $("url-run");
  let raw = inp.value.trim();
  if(!raw){st.textContent="Enter your store address first.";inp.focus();return}
  if(!/^https?:\/\//i.test(raw)) raw = "https://"+raw;
  let u; try{u = new URL(raw)}catch(e){st.textContent="That doesn't look like a web address. Try something like yourstore.com";inp.focus();return}
  btn.disabled = true; st.textContent = "Fetching your page…";
  track("scan_url_start",{});
  try{
    const r = await fetch(CFG.apiBase+"/api/fetch?url="+encodeURIComponent(u.href));
    if(!r.ok){
      const j = await r.json().catch(()=>({}));
      st.textContent = (j.error || "We couldn't fetch that page.") + " You can also use the bookmark or paste-HTML method.";
      btn.disabled = false; return;
    }
    const finalUrl = r.headers.get("x-final-url") || u.href;
    await scanHTML(await r.text(), finalUrl, finalUrl, st);
  }catch(e){
    st.textContent = "We couldn't reach the scan service. Try the bookmarklet or paste the page HTML instead.";
  }
  btn.disabled = false;
}

/* ===== Bookmarklet (runs on the merchant's live store) ===== */
function bookmarkletSource(){
  const fixes = {}; Object.keys(FIXES).forEach(k=>fixes[k]=FIXES[k][1]);
  const code = `(function(){
var F=${JSON.stringify(fixes)};
function go(){axe.run(document,{runOnly:{type:'tag',values:${JSON.stringify(AXE_TAGS)}}}).then(function(r){
var o=['critical','serious','moderate','minor'];var v=r.violations.sort(function(a,b){return o.indexOf(a.impact)-o.indexOf(b.impact)});
var p=document.getElementById('ablestore-panel');if(p)p.remove();p=document.createElement('div');p.id='ablestore-panel';p.setAttribute('role','dialog');p.setAttribute('aria-label','Ablestore accessibility scan');
p.style.cssText='position:fixed;top:12px;right:12px;width:380px;max-width:94vw;max-height:85vh;overflow:auto;z-index:2147483647;background:#fff;color:#14213D;border:3px solid #14213D;border-radius:12px;padding:16px;font:14px/1.5 system-ui,sans-serif;box-shadow:0 10px 40px rgba(0,0,0,.3);text-align:left';
var e=function(s){return String(s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})};
var n=v.reduce(function(a,x){return a+x.nodes.length},0);
var h='<button id="ablestore-x" aria-label="Close scan panel" style="float:right;border:0;background:#14213D;color:#fff;border-radius:6px;padding:4px 10px;cursor:pointer">Close</button><strong style="font-size:17px">Ablestore scan</strong><p style="margin:6px 0 10px">'+v.length+' issue types · '+n+' elements · '+r.passes.length+' checks passed</p>';
v.forEach(function(x){h+='<details style="border-top:1px solid #ddd;padding:8px 0"><summary style="cursor:pointer"><b style="color:'+({critical:'#B42318',serious:'#B54708',moderate:'#6941C6',minor:'#475467'}[x.impact])+'">'+x.impact.toUpperCase()+'</b> '+e(x.help)+' ('+x.nodes.length+')</summary><p style="background:#E3F1EF;padding:6px 8px;border-radius:6px">'+e(F[x.id]||x.description)+'</p></details>'});
h+='<p style="margin-top:10px">Automated checks find only part of real issues. <a style="color:#0B5A54;font-weight:700" href="${SITE}/?ref=bookmarklet&issues='+n+'&store='+encodeURIComponent(location.hostname)+'#contact">Get these fixed in your theme (Starter Fix $249, Fix Sprint $490)</a></p>';
p.innerHTML=h;document.body.appendChild(p);document.getElementById('ablestore-x').onclick=function(){p.remove()};p.tabIndex=-1;p.focus();
v.forEach(function(x){x.nodes.slice(0,20).forEach(function(nd){try{var el=document.querySelector(nd.target[0]);if(el)el.style.outline='3px solid #B42318'}catch(_){}})});
})}
if(window.axe){go()}else{var s=document.createElement('script');s.src='${AXE_SRC}';s.onload=go;s.onerror=function(){alert('Ablestore: this site blocked the scanner. Use the paste-HTML scan instead.')};document.head.appendChild(s)}
})();`;
  return "javascript:" + encodeURIComponent(code.replace(/\n/g,""));
}

/* ===== Sample page with typical Shopify theme problems ===== */
const SAMPLE = `<!doctype html><html><head><title></title><meta name="viewport" content="width=device-width, maximum-scale=1, user-scalable=no">
<style>body{font-family:sans-serif}.badge{background:#ff6b6b;color:#fff;padding:2px 6px}.compare{color:#bbb}</style></head><body>
<div class="header"><a href="/"><img src="logo.png"></a><a href="/cart"><svg width="20" height="20"><circle cx="10" cy="10" r="8"/></svg></a>
<input type="search" placeholder="Search"></div>
<div class="product"><h3>Linen Summer Dress</h3><img src="dress-1.jpg"><img src="dress-2.jpg">
<span class="badge">SALE</span> <span class="compare">$89.00</span> $59.00
<select name="Size"><option>S</option><option>M</option></select>
<button>−</button><input type="number" value="1"><button>+</button>
<button class="add">Add to cart</button>
<h5>Reviews</h5><div id="reviews"></div><div id="reviews"></div></div>
<div class="newsletter"><input type="email" placeholder="Email"><button><svg width="10" height="10"></svg></button></div>
</body></html>`;

/* ===== Wiring ===== */
function init(){
  if(!$("results")) return;
  const bm = $("bm");
  bm.href = bookmarkletSource();
  bm.addEventListener("click", e=>{ e.preventDefault(); $("bm-help").textContent="Drag the button to your bookmarks bar instead of clicking it here, then click the bookmark while you're on your store. Or copy the code below into a new bookmark's URL field."; });
  $("bm-code").value = bm.href;
  $("bm-copy").onclick = async ()=>{try{await navigator.clipboard.writeText(bm.href);$("bm-copy").textContent="Copied ✓"}catch(e){$("bm-code").select()}};
  $("run").onclick = ()=>{track("scan_paste",{});scanHTML($("html").value,"your pasted page")};
  $("sample").onclick = ()=>{$("html").value=SAMPLE;track("scan_sample",{});scanHTML(SAMPLE,"sample product page")};

  const urlTab = $("tab-url");
  if(CFG.apiBase){
    $("url-form").addEventListener("submit", e=>{e.preventDefault();scanURL()});
  } else if(urlTab){
    // No API configured: hide the URL tab and open the bookmarklet tab instead.
    urlTab.remove(); $("panel-url").remove();
    const live = $("tab-live"); live.setAttribute("aria-selected","true"); live.tabIndex=0; $("panel-live").hidden=false;
  }
  const tabs=[...document.querySelectorAll('#scan [role="tab"]')];
  function selectTab(t){tabs.forEach(x=>{const on=x===t;x.setAttribute("aria-selected",on);x.tabIndex=on?0:-1;$(x.getAttribute("aria-controls")).hidden=!on});t.focus()}
  tabs.forEach((t,i)=>{t.addEventListener("click",()=>selectTab(t));t.addEventListener("keydown",e=>{if(e.key==="ArrowRight")selectTab(tabs[(i+1)%tabs.length]);if(e.key==="ArrowLeft")selectTab(tabs[(i-1+tabs.length)%tabs.length]);if(e.key==="Home")selectTab(tabs[0]);if(e.key==="End")selectTab(tabs[tabs.length-1])})});
}
window.AblestoreScanner = {scanHTML, FIXES, bookmarkletSource, sanitize};
if(document.readyState==="loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
