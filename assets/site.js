/* Ablestore site behaviour: config, contact form, small helpers. */
window.ABLESTORE = Object.assign({
  contactEmail: "hello@getablestore.com",
  /* Set to the deployed worker URL, e.g. "https://api.getablestore.com". Empty = forms fall back to email, URL scan tab hidden. */
  apiBase: "https://ablestore-api.dana-sara9905.workers.dev",
  /* Optional Cloudflare Web Analytics token (free, cookie-less). Empty = no analytics script. */
  cfBeacon: ""
}, window.ABLESTORE || {});

(function(){
"use strict";
const CFG = window.ABLESTORE;
const $ = id => document.getElementById(id);

document.querySelectorAll("[data-email]").forEach(el=>{
  el.textContent = CFG.contactEmail;
  if(el.tagName === "A") el.href = "mailto:" + CFG.contactEmail;
});

if(CFG.cfBeacon){
  const s = document.createElement("script");
  s.defer = true; s.src = "https://static.cloudflareinsights.com/beacon.min.js";
  s.setAttribute("data-cf-beacon", JSON.stringify({token: CFG.cfBeacon}));
  document.head.appendChild(s);
}

/* Prefill from bookmarklet / links: ?ref=bookmarklet&store=x&issues=n&plan=Monitor */
const q = new URLSearchParams(location.search);
if($("f-url") && q.get("store")) $("f-url").value = "https://" + q.get("store").replace(/^https?:\/\//,"");
if($("f-scan") && q.get("issues")) $("f-scan").value = "Bookmarklet scan: " + q.get("issues") + " elements flagged";
if($("f-plan") && q.get("plan")) $("f-plan").value = q.get("plan");
if($("f-scan") && q.get("alt")) $("f-scan").value = ("Alt text check: " + q.get("alt")).slice(0,600);
if($("f-msg") && q.get("alt") && !$("f-msg").value) $("f-msg").value = "I ran the free alt text checker and would like a quote to fix what it found.";
if($("f-source")) $("f-source").value = (q.get("ref") || document.referrer || "direct").slice(0,120);

const menu = document.querySelector("details.menu");
if(menu){
  menu.querySelectorAll("a").forEach(a=>a.addEventListener("click",()=>menu.removeAttribute("open")));
  document.addEventListener("keydown",e=>{ if(e.key==="Escape" && menu.open){ menu.removeAttribute("open"); menu.querySelector("summary").focus(); }});
}

document.querySelectorAll("[data-plan]").forEach(a=>a.addEventListener("click",()=>{ if($("f-plan")) $("f-plan").value = a.dataset.plan; }));

const form = $("intake");
if(form){
  form.addEventListener("submit", async e=>{
    e.preventDefault();
    const st = $("form-status"), btn = form.querySelector("button[type=submit]");
    const f = new FormData(form);
    const data = Object.fromEntries(f.entries());
    if(data.website) return; // honeypot
    if(data.url && !/^https?:\/\//i.test(data.url.trim())) data.url = "https://" + data.url.trim();
    const mailto = ()=>{
      const body = `Name: ${data.name}\nEmail: ${data.email}\nStore: ${data.url}\nInterested in: ${data.plan}\n${data.scan?"Scan: "+data.scan+"\n":""}\n${data.msg||""}`;
      location.href = `mailto:${CFG.contactEmail}?subject=${encodeURIComponent("Ablestore: "+data.plan+" request")}&body=${encodeURIComponent(body)}`;
      st.textContent = "Your email app should open with the request filled in. If it doesn't, email us at " + CFG.contactEmail + ".";
    };
    if(!CFG.apiBase){ mailto(); return; }
    btn.disabled = true; st.textContent = "Sending…";
    try{
      const r = await fetch(CFG.apiBase + "/api/lead", {method:"POST", headers:{"content-type":"application/json"}, body: JSON.stringify(data)});
      const j = await r.json().catch(()=>({}));
      if(r.ok && j.ok){
        form.reset();
        st.textContent = "Thanks, your request is in. We'll reply from " + CFG.contactEmail + " within one business day.";
      } else {
        st.textContent = (j.error || "Something went wrong.") + " Opening your email app instead…";
        setTimeout(mailto, 1200);
      }
    }catch(err){
      st.textContent = "We couldn't send that. Opening your email app instead…";
      setTimeout(mailto, 1200);
    }
    btn.disabled = false;
  });
}
})();
