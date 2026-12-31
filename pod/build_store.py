"""Build the store into the repository root (GitHub Pages). Usage: python3 pod/build_store.py"""
import html, json, pathlib, shutil, sys

ROOT = pathlib.Path(__file__).parent
sys.path.insert(0, str(ROOT))
from catalog import designs
OUT = ROOT.parent
CFG = json.loads((ROOT / "store.json").read_text())
NAME, EMAIL = CFG["name"], CFG["contact_email"]
for d in ("img", "policies", "thanks", "about", "terms", "p"):
    (OUT / d).mkdir(exist_ok=True)

def slogan(d):
    p = d["parts"]
    if d["style"] == "checklist":
        return f"{p[0].capitalize()}: {', '.join(p[1:])}."
    if d["style"] == "dictionary":
        return f"{p[0]} ({p[1]}): {p[2]}"
    if d["style"] == "status":
        return f"Hello, my status is {p[0]}."
    if d["style"] == "echo":
        return f"{p[0].capitalize()}, {p[1]}."
    text = " ".join(p)
    return text.capitalize() if text.isupper() else text

# the six first, then one from each category in turn so the grid stays varied
groups = {}
for d in designs():
    groups.setdefault(d["category"], []).append({"slug": d["slug"], "title": d["title"] + " Tee", "description": slogan(d),
        "price": 28, "category": d["category"], "shirt": d["shirt"]})
mixed = [g[n] for n in range(max(map(len, groups.values()))) for g in groups.values() if n < len(g)]
products = CFG["products"] + mixed

cards, catalog = [], {}
for p in products:
    slug = p["slug"]
    for suffix in ("", "-a", "-b", "-c"):
        shutil.copy(ROOT / "mockups" / f"{slug}{suffix}.jpg", OUT / "img" / f"{slug}{suffix}.jpg")
    t, d = html.escape(p["title"]), html.escape(p["description"])
    sizes = ["S", "M", "L", "XL", "2XL", "3XL"]
    if slug == "airplane" or p.get("shirt") == "maroon":  # no size S in this color
        sizes = sizes[1:]
    catalog[slug] = [p["title"], sizes]
    opts = "".join(f"<option>{s}</option>" for s in sizes)
    cards.append(f'''<article data-slug="{slug}" data-title="{t}" data-price="{p["price"]}" data-category="{p["category"]}">
<a href="/p/{slug}/"><img src="/img/{slug}.jpg" alt="{t}: {d}" width="700" height="700" loading="lazy"></a>
<h3><a href="/p/{slug}/">{t}</a></h3><p>{d}</p><p class="price">${p["price"]} &middot; unisex tee</p>
<div class="row"><select aria-label="Size for {t}"><option value="">Size</option>{opts}</select><button type="button" class="add">Add to cart</button></div></article>''')
assert len(catalog) == len(products), "duplicate slug"
(OUT / "catalog.json").write_text(json.dumps(catalog, separators=(",", ":")))
chips = "".join(f'<button type="button" data-filter="{c}" aria-pressed="false">{c}</button>' for c in groups)

page = (ROOT / "store.html").read_text()
for k, v in {"{name}": NAME, "{email}": html.escape(EMAIL), "{cards}": "\n".join(cards), "{chips}": chips, "{count}": str(len(cards)),
             "{config}": json.dumps({"api": CFG["api"], "email": EMAIL})}.items():
    page = page.replace(k, v)
(OUT / "index.html").write_text(page)
data = {p["slug"]: {"title": p["title"], "price": p["price"], "sizes": catalog[p["slug"]][1]} for p in products}
(OUT / "catalog.js").write_text("window.CATALOG=" + json.dumps(data, separators=(",", ":")) + "\n")

# pages that share the top bar, cart and footer with the home page
bar = page.split("<!--bar-->")[1].split("<!--/bar-->")[0]
shell = page.split("<!--shell-->")[1].split("<!--/shell-->")[0]

def full(path, title, description, main, slug="", extra=""):
    url = f"https://getablestore.com/{path}"
    (OUT / path).mkdir(parents=True, exist_ok=True)
    (OUT / path / "index.html").write_text(
        f'<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        f'<title>{title} | {NAME}</title><meta name="description" content="{description}"><link rel="canonical" href="{url}">'
        f'<link rel="icon" href="/favicon.svg" type="image/svg+xml">{extra}<link rel="stylesheet" href="/store.css"></head>'
        f'<body data-slug="{slug}">\n{bar}\n<main class="wrap">{main}</main>\n{shell}\n</body></html>\n')

for p in products:
    slug, sizes = p["slug"], catalog[p["slug"]][1]
    t, d = html.escape(p["title"]), html.escape(p["description"])
    opts = "".join(f"<option>{s}</option>" for s in sizes)
    photos = [f"/img/{slug}{s}.jpg" for s in ("", "-a", "-b", "-c")]
    thumbs = "".join(f'<button type="button" data-photo="{src}" aria-pressed="{str(n == 0).lower()}" aria-label="Photo {n + 1}">'
                     f'<img src="{src}" alt="" width="80" height="80" loading="lazy"></button>' for n, src in enumerate(photos))
    related = [q for q in products if q["category"] == p["category"] and q["slug"] != slug][:4]
    more = "".join(f'<a href="/p/{q["slug"]}/"><img src="/img/{q["slug"]}.jpg" alt="" width="700" height="700" loading="lazy">{html.escape(q["title"])}</a>' for q in related)
    ld = json.dumps({"@context": "https://schema.org", "@type": "Product", "name": p["title"], "description": p["description"],
        "image": [f"https://getablestore.com{src}" for src in photos], "brand": {"@type": "Brand", "name": NAME},
        "offers": {"@type": "Offer", "price": p["price"], "priceCurrency": "USD", "availability": "https://schema.org/InStock",
                   "url": f"https://getablestore.com/p/{slug}/"}}).replace("<", "\\u003c")
    extra = (f'<meta property="og:title" content="{t}"><meta property="og:type" content="product"><meta property="og:image" content="https://getablestore.com{photos[0]}">'
             f'<script type="application/ld+json">{ld}</script>')
    full(f"p/{slug}/", t, f"{d} Unisex tee, printed to order, free US shipping.", f'''<p class="crumb"><a href="/#shirts">&larr; All shirts</a></p>
<article class="product" data-slug="{slug}">
<div><img id="photo" src="{photos[0]}" alt="{t}: {d}" width="700" height="700"><div class="thumbs">{thumbs}</div>
<p class="small">Photos are computer mockups. The printed shirt can differ slightly in color and print placement.</p></div>
<div><h1>{t}</h1><p>{d}</p><p class="price">${p["price"]} &middot; free US shipping</p>
<div class="row"><select aria-label="Size"><option value="">Size</option>{opts}</select><button type="button" class="add">Add to cart</button></div>
<p><a href="/size/">Size guide</a> &middot; <button type="button" id="share" class="link">Share</button></p>
<ul><li>Bella+Canvas 3001 unisex jersey tee, cotton</li><li>Printed after you order</li><li>Arrives in about 5 to 10 business days</li>
<li>Damaged or wrong shirts are replaced or refunded. No size returns. <a href="/policies/">Policy</a></li>
<li>Charged in Israeli shekels at the day's rate</li></ul></div></article>
<h2 class="title">You may also like</h2><div class="related">{more}</div>''', slug, extra)

full("about/", "About us", "Who we are and how your shirt is made.", f'''<div class="text"><h1>About {NAME}</h1>
<p>{NAME} is a small online shop for slogan tees about work, rest, coffee, pets and everything that makes you want to log off.</p>
<h2 class="title">How your shirt is made</h2><p>Nothing sits in a warehouse. After you pay, your shirt is printed by Printify's print partners, on a Bella+Canvas 3001 tee, and shipped to your US address.</p>
<h2 class="title">Talk to us</h2><p>Email <a href="mailto:{EMAIL}">{EMAIL}</a> about sizing, an order or a problem with your shirt.</p></div>''')

full("terms/", "Terms", "Terms of sale and use.", f'''<div class="text"><h1>Terms of sale and use</h1>
<h2 class="title">Orders</h2><p>By ordering you confirm that your details are correct and that you may use the payment method. An order is accepted once payment is received. We may refuse or cancel an order, for example after a pricing mistake, and then refund it in full.</p>
<h2 class="title">Prices and payment</h2><p>Prices are shown in US dollars and charged in Israeli shekels at the rate shown at checkout. Payment is processed by Allpay.</p>
<h2 class="title">Shipping and returns</h2><p>See <a href="/policies/">shipping, returns and privacy</a>, which is part of these terms.</p>
<h2 class="title">Designs and content</h2><p>The text and images on this site may not be copied or resold without permission. If you believe a design infringes your rights, email us and we will review it.</p>
<h2 class="title">Liability</h2><p>Our liability for an order is limited to the amount you paid for it, except where the law does not allow that limit. Nothing here removes rights you have under consumer law.</p>
<h2 class="title">Contact</h2><p><a href="mailto:{EMAIL}">{EMAIL}</a></p></div>''')
(OUT / "fonts").mkdir(exist_ok=True)
shutil.copy(ROOT / "brand" / "anton.woff2", OUT / "fonts" / "anton.woff2")
for n in ("offline", "softlife", "outofoffice"):
    shutil.copy(ROOT / "brand" / f"hero-{n}.webp", OUT / "img" / f"hero-{n}.webp")
for f in ("favicon.svg", "og.jpg"):
    shutil.copy(ROOT / "brand" / f, OUT / f)
(OUT / "store.js").write_text((ROOT / "store.js").read_text())
(OUT / "store.css").write_text((ROOT / "store.css").read_text())

def simple(title, body):
    return (f'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            f'<meta name="robots" content="noindex"><title>{title} | {NAME}</title><link rel="stylesheet" href="/store.css"></head><body><header>{body}</header></body></html>\n')

(OUT / "thanks" / "index.html").write_text(simple("Thank you",
    f'<h1>Thank you!</h1><p>We email you a tracking link when your shirt ships. Questions: <a href="mailto:{EMAIL}">{EMAIL}</a></p>'
    f'<p><a href="/">Back to {NAME}</a></p><script>localStorage.removeItem("cart")</script>'))
(OUT / "404.html").write_text(simple("Page not found", f'<p>This page is gone. <a href="/">Go to {NAME}</a></p>'))
(OUT / "policies" / "index.html").write_text((ROOT / "policies.html").read_text().replace("{name}", NAME).replace("{email}", html.escape(EMAIL)))
(OUT / "size").mkdir(exist_ok=True)
(OUT / "size" / "index.html").write_text((ROOT / "size.html").read_text().replace("{name}", NAME).replace("{email}", html.escape(EMAIL)))
(OUT / "robots.txt").write_text("User-agent: *\nDisallow: /pod/\nSitemap: https://getablestore.com/sitemap.xml\n")
(OUT / "sitemap.xml").write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
    "".join(f"<url><loc>https://getablestore.com/{path}</loc></url>" for path in ["", "size/", "policies/", "about/", "terms/"] + [f"p/{p['slug']}/" for p in products]) + "</urlset>\n")
# Retire the old site's service worker in returning visitors' browsers.
(OUT / "sw.js").write_text("self.addEventListener('install',()=>self.skipWaiting());\n"
    "self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.map(n=>caches.delete(n)))).then(()=>self.registration.unregister())));\n")
print("built", OUT / "index.html")

# Version the stylesheet and script links so browsers never pair a new page with an old file.
import hashlib
versions = {f: hashlib.sha256((OUT / f).read_bytes()).hexdigest()[:8] for f in ("store.css", "store.js", "catalog.js")}
pages = ["index.html", "size/index.html", "thanks/index.html", "404.html", "policies/index.html", "about/index.html", "terms/index.html"]
for page in pages + [f"p/{p['slug']}/index.html" for p in products]:
    text = (OUT / page).read_text()
    for name, v in versions.items():
        text = text.replace(f'"/{name}"', f'"/{name}?v={v}"')
    (OUT / page).write_text(text)
