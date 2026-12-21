/* Ablestore site behaviour: config, analytics beacon, mobile menu. */
window.ABLESTORE = Object.assign({
  contactEmail: "hello@getablestore.com",
  /* Optional Cloudflare Web Analytics token (free, cookie-less). Empty = no analytics script. */
  cfBeacon: ""
}, window.ABLESTORE || {});

(function(){
"use strict";
const CFG = window.ABLESTORE;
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
const menu = document.querySelector("details.menu");
if(menu){
  menu.querySelectorAll("a").forEach(a=>a.addEventListener("click",()=>menu.removeAttribute("open")));
  document.addEventListener("keydown",e=>{ if(e.key==="Escape" && menu.open){ menu.removeAttribute("open"); menu.querySelector("summary").focus(); }});
}
})();
