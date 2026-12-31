/* Cart kept in the browser; the worker recalculates prices and starts the Allpay payment. */
(function () {
  "use strict";
  const $ = s => document.querySelector(s);
  const catalog = window.CATALOG;
  // anonymous daily counts: no cookies, no personal data
  const track = e => {
    try { navigator.sendBeacon(`${window.STORE.api}/api/event`, JSON.stringify({ e, p: document.body.dataset.slug || "" })); } catch (err) { /* counting is optional */ }
  };
  let cart = [];
  try { cart = JSON.parse(localStorage.getItem("cart")) || []; } catch (e) { cart = []; }
  cart = cart.filter(i => Object.hasOwn(catalog, i.slug) && catalog[i.slug].sizes.includes(i.size) && i.qty > 0);
  let online = false, rate = null;
  const unitIls = () => Math.round(28 * rate * 100) / 100;
  const ils = n => `\u20AA${n.toFixed(2)}`;
  const count = () => cart.reduce((s, i) => s + i.qty, 0);
  const totalIls = () => Math.round(count() * unitIls() * 100) / 100;
  const total = () => cart.reduce((s, i) => s + i.qty * catalog[i.slug].price, 0);

  // step 1 is the cart, step 2 asks for the customer's details
  function step(details) {
    $("#cart").classList.toggle("checkout", details);
    $("#pay").hidden = $("#back").hidden = !details;
    $("#next").hidden = details;
    $("#cart-title").textContent = details ? "Checkout" : "Your cart";
    $("#cart").scrollTop = 0;
  }

  function draw() {
    localStorage.setItem("cart", JSON.stringify(cart));
    $("#count").textContent = count();
    $("#total").textContent = total();
    $("#ils").textContent = rate && cart.length ? `You are charged in Israeli shekels: ${ils(totalIls())} (1 USD = ${rate} ILS)` : "";
    if (online) $("#checkout").textContent = cart.length && rate ? `Pay ${ils(totalIls())}` : "Pay securely";
    $("#lines").replaceChildren(...cart.map((i, n) => {
      const li = document.createElement("li"), img = document.createElement("img"), text = document.createElement("div"), box = document.createElement("div");
      const name = document.createElement("strong"), info = document.createElement("span"), product = catalog[i.slug];
      img.src = `/img/${i.slug}.jpg`; img.alt = product.title; img.width = img.height = 76;
      name.textContent = product.title;
      info.textContent = `Size ${i.size} \u00B7 Qty ${i.qty} \u00B7 $${i.qty * product.price}`;
      text.append(name, info);
      box.className = "qty";
      for (const [label, delta] of [["-", -1], ["+", 1]]) {
        const b = document.createElement("button");
        b.type = "button"; b.textContent = label;
        b.setAttribute("aria-label", `${delta > 0 ? "Add" : "Remove"} one ${product.title}`);
        b.onclick = () => { cart[n].qty = Math.min(10, cart[n].qty + delta); if (!cart[n].qty) cart.splice(n, 1); draw(); };
        box.append(b);
      }
      li.append(img, text, box);
      return li;
    }));
    if (!cart.length) $("#lines").textContent = "Your cart is empty.";
    $("#checkout").disabled = !cart.length;
    $("#next").disabled = !cart.length;
    if (!cart.length) step(false);
  }

  document.querySelectorAll("article[data-slug]").forEach(a => {
    a.querySelector(".add").onclick = () => {
      const select = a.querySelector("select");
      if (!select.value) { select.setCustomValidity("Choose a size"); select.reportValidity(); select.setCustomValidity(""); return; }
      const item = cart.find(i => i.slug === a.dataset.slug && i.size === select.value);
      if (item) item.qty = Math.min(10, item.qty + 1); else cart.push({ slug: a.dataset.slug, size: select.value, qty: 1 });
      track("add"); draw(); step(false); $("#cart").showModal();
    };
  });
  $("#open").onclick = () => { step(false); $("#cart").showModal(); };
  $("#next").onclick = () => { track("checkout"); step(true); $("#pay input").focus({ preventScroll: true }); };
  $("#back").onclick = () => step(false);
  $("#close").onclick = () => $("#cart").close();

  $("#pay").onsubmit = async e => {
    e.preventDefault();
    const customer = Object.fromEntries(new FormData(e.target));
    if (!online) {
      const body = [...cart.map(i => `${i.qty} x ${catalog[i.slug].title} (${i.size})`), `Total: $${total()}${rate ? ` = ${ils(totalIls())}` : ""} (free US shipping)`, "",
        customer.name, customer.address1, customer.address2, `${customer.city}, ${customer.state.toUpperCase()} ${customer.zip}`, "USA", customer.email, customer.phone].join("\n");
      location.href = `mailto:${window.STORE.email}?subject=${encodeURIComponent("Order")}&body=${encodeURIComponent(body)}`;
      $("#note").textContent = `Your email app should open. If it does not, send your order to ${window.STORE.email}.`;
      return;
    }
    $("#checkout").disabled = true; $("#note").textContent = "Opening secure payment...";
    try {
      const res = await fetch(`${window.STORE.api}/api/checkout`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: cart, customer, unit_ils: unitIls() }) });
      const out = await res.json();
      if (out.rate) { rate = out.rate; draw(); }
      if (!out.url) throw new Error(out.error);
      track("pay");
      location.href = out.url;
    } catch (err) {
      $("#note").textContent = err.message && err.message !== "Failed to fetch" ? err.message : "Could not reach the payment service. Please try again.";
      $("#checkout").disabled = false;
    }
  };

  if ($("#search")) {
    let category = "", limit = 24;
    const cards = [...document.querySelectorAll("article[data-slug]")], chips = [...document.querySelectorAll("[data-filter]")];
    const filter = () => {
      const q = $("#search").value.trim().toLowerCase();
      let found = 0;
      cards.forEach(a => {
        const match = (!category || a.dataset.category === category) && (!q || `${a.textContent.split("$")[0]} ${a.dataset.category}`.toLowerCase().includes(q));
        if (match) found++;
        a.hidden = !match || found > limit;
      });
      $("#more").hidden = found <= limit;
      $("#found").textContent = found ? `${found} shirts` : "Nothing matches. Try another word.";
    };
    chips.forEach(c => { c.onclick = () => { category = c.dataset.filter; limit = 24; chips.forEach(x => x.setAttribute("aria-pressed", x === c)); filter(); }; });
    $("#search").oninput = () => { limit = 24; filter(); };
    $("#more").onclick = () => { limit += 24; filter(); };
    filter();

    const slides = $("#slides"), dots = [...document.querySelectorAll("[data-slide]")];
    const current = () => Math.round(slides.scrollLeft / slides.clientWidth);
    const mark = () => dots.forEach((d, n) => d.setAttribute("aria-current", n === current()));
    dots.forEach((d, n) => { d.onclick = () => slides.scrollTo({ left: n * slides.clientWidth }); });
    slides.addEventListener("scroll", mark, { passive: true });
    mark();
  }

  const thumbs = [...document.querySelectorAll("[data-photo]")];
  thumbs.forEach(t => { t.onclick = () => { $("#photo").src = t.dataset.photo; thumbs.forEach(x => x.setAttribute("aria-pressed", x === t)); }; });
  if ($("#share")) $("#share").onclick = async () => {
    try {
      if (navigator.share) await navigator.share({ title: document.title, url: location.href });
      else { await navigator.clipboard.writeText(location.href); $("#share").textContent = "Link copied"; }
    } catch (err) { /* sharing was cancelled */ }
  };

  $("#news").onsubmit = async e => {
    e.preventDefault();
    try {
      const res = await fetch(`${window.STORE.api}/api/subscribe`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: $("#news-email").value }) });
      if (!res.ok) throw new Error();
      e.target.reset(); $("#news-note").textContent = "Thanks, you are on the list.";
    } catch (err) { $("#news-note").textContent = "That did not work. Please try again later."; }
  };

  track("view");
  draw();
  fetch("https://api.frankfurter.dev/v1/latest?base=USD&symbols=ILS").then(r => r.json()).then(d => {
    if (!online && d.rates && d.rates.ILS) { rate = d.rates.ILS; draw(); }
  }).catch(() => {});
  fetch(`${window.STORE.api}/api/health`).then(r => r.json()).then(h => {
    if (h.payments !== true || !h.rate) return;
    online = true; rate = h.rate; draw();
    $("#note").textContent = "You pay on Allpay's secure page: card, Apple Pay or Google Pay where available.";
  }).catch(() => {});
})();
