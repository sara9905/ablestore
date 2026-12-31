/* Cart kept in the browser; the worker recalculates prices and starts the Allpay payment. */
(function () {
  "use strict";
  const $ = s => document.querySelector(s);
  const catalog = {};
  document.querySelectorAll("article[data-slug]").forEach(a => {
    catalog[a.dataset.slug] = { title: a.dataset.title, price: Number(a.dataset.price), sizes: [...a.querySelector("select").options].map(o => o.value) };
  });
  let cart = [];
  try { cart = JSON.parse(localStorage.getItem("cart")) || []; } catch (e) { cart = []; }
  cart = cart.filter(i => Object.hasOwn(catalog, i.slug) && catalog[i.slug].sizes.includes(i.size) && i.qty > 0);
  let online = false, rate = null;
  const unitIls = () => Math.round(28 * rate * 100) / 100;
  const ils = n => `\u20AA${n.toFixed(2)}`;
  const count = () => cart.reduce((s, i) => s + i.qty, 0);
  const totalIls = () => Math.round(count() * unitIls() * 100) / 100;
  const total = () => cart.reduce((s, i) => s + i.qty * catalog[i.slug].price, 0);

  function draw() {
    localStorage.setItem("cart", JSON.stringify(cart));
    $("#count").textContent = count();
    $("#total").textContent = total();
    $("#ils").textContent = rate && cart.length ? `You are charged in Israeli shekels: ${ils(totalIls())} (1 USD = ${rate} ILS)` : "";
    document.querySelectorAll(".ils").forEach(el => { el.textContent = rate ? ` (${ils(unitIls())})` : ""; });
    if (online) $("#checkout").textContent = cart.length && rate ? `Pay ${ils(totalIls())}` : "Pay securely";
    $("#lines").replaceChildren(...cart.map((i, n) => {
      const li = document.createElement("li"), text = document.createElement("span"), box = document.createElement("span");
      text.textContent = `${i.qty} x ${catalog[i.slug].title} (${i.size})`;
      for (const [label, step] of [["-", -1], ["+", 1]]) {
        const b = document.createElement("button");
        b.type = "button"; b.textContent = label;
        b.setAttribute("aria-label", `${step > 0 ? "Add" : "Remove"} one ${catalog[i.slug].title}`);
        b.onclick = () => { cart[n].qty = Math.min(10, cart[n].qty + step); if (!cart[n].qty) cart.splice(n, 1); draw(); };
        box.append(b, " ");
      }
      li.append(text, box);
      return li;
    }));
    if (!cart.length) $("#lines").textContent = "Your cart is empty.";
    $("#checkout").disabled = !cart.length;
  }

  document.querySelectorAll("article[data-slug]").forEach(a => {
    a.querySelector(".add").onclick = () => {
      const select = a.querySelector("select");
      if (!select.value) { select.setCustomValidity("Choose a size"); select.reportValidity(); select.setCustomValidity(""); return; }
      const item = cart.find(i => i.slug === a.dataset.slug && i.size === select.value);
      if (item) item.qty = Math.min(10, item.qty + 1); else cart.push({ slug: a.dataset.slug, size: select.value, qty: 1 });
      draw(); $("#cart").showModal();
    };
  });
  $("#open").onclick = () => $("#cart").showModal();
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
      location.href = out.url;
    } catch (err) {
      $("#note").textContent = err.message && err.message !== "Failed to fetch" ? err.message : "Could not reach the payment service. Please try again.";
      $("#checkout").disabled = false;
    }
  };

  let category = "";
  const cards = [...document.querySelectorAll("article[data-slug]")], chips = [...document.querySelectorAll("[data-filter]")];
  function filter() {
    const q = $("#search").value.trim().toLowerCase();
    let shown = 0;
    cards.forEach(a => {
      a.hidden = !((!category || a.dataset.category === category) && (!q || `${a.textContent.split("$")[0]} ${a.dataset.category}`.toLowerCase().includes(q)));
      if (!a.hidden) shown++;
    });
    $("#found").textContent = shown ? `${shown} shirts` : "Nothing matches. Try another word.";
  }
  chips.forEach(c => { c.onclick = () => { category = c.dataset.filter; chips.forEach(x => x.setAttribute("aria-pressed", x === c)); filter(); }; });
  $("#search").oninput = filter;
  filter();

  const slides = $("#slides"), dots = [...document.querySelectorAll("[data-slide]")];
  const current = () => Math.round(slides.scrollLeft / slides.clientWidth);
  const mark = () => dots.forEach((d, n) => d.setAttribute("aria-current", n === current()));
  dots.forEach((d, n) => { d.onclick = () => slides.scrollTo({ left: n * slides.clientWidth }); });
  slides.addEventListener("scroll", mark, { passive: true });
  mark();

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
