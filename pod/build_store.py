"""Build the store into the repository root (GitHub Pages). Usage: python3 pod/build_store.py"""
import html, json, pathlib, shutil, sys

ROOT = pathlib.Path(__file__).parent
sys.path.insert(0, str(ROOT))
from catalog import designs
OUT = ROOT.parent
CFG = json.loads((ROOT / "store.json").read_text())
NAME, EMAIL = CFG["name"], CFG["contact_email"]
for d in ("img", "policies", "thanks"):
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
    shutil.copy(ROOT / "mockups" / f"{slug}.jpg", OUT / "img" / f"{slug}.jpg")
    t, d = html.escape(p["title"]), html.escape(p["description"])
    sizes = ["S", "M", "L", "XL", "2XL", "3XL"]
    if slug == "airplane" or p.get("shirt") == "maroon":  # no size S in this color
        sizes = sizes[1:]
    catalog[slug] = [p["title"], sizes]
    opts = "".join(f"<option>{s}</option>" for s in sizes)
    cards.append(f'''<article data-slug="{slug}" data-title="{t}" data-price="{p["price"]}" data-category="{p["category"]}">
<img src="img/{slug}.jpg" alt="{t}: {d}" width="700" height="700" loading="lazy">
<h3>{t}</h3><p>{d}</p><p class="price">${p["price"]}<span class="ils"></span> &middot; unisex tee</p>
<div class="row"><select aria-label="Size for {t}"><option value="">Size</option>{opts}</select><button type="button" class="add">Add to cart</button></div></article>''')
assert len(catalog) == len(products), "duplicate slug"
(OUT / "catalog.json").write_text(json.dumps(catalog, separators=(",", ":")))
chips = "".join(f'<button type="button" data-filter="{c}" aria-pressed="false">{c}</button>' for c in groups)

page = (ROOT / "store.html").read_text()
for k, v in {"{name}": NAME, "{email}": html.escape(EMAIL), "{cards}": "\n".join(cards), "{chips}": chips, "{count}": str(len(cards)),
             "{config}": json.dumps({"api": CFG["api"], "email": EMAIL})}.items():
    page = page.replace(k, v)
(OUT / "index.html").write_text(page)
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
    '<url><loc>https://getablestore.com/</loc></url><url><loc>https://getablestore.com/size/</loc></url><url><loc>https://getablestore.com/policies/</loc></url></urlset>\n')
# Retire the old site's service worker in returning visitors' browsers.
(OUT / "sw.js").write_text("self.addEventListener('install',()=>self.skipWaiting());\n"
    "self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.map(n=>caches.delete(n)))).then(()=>self.registration.unregister())));\n")
print("built", OUT / "index.html")

# Version the stylesheet and script links so browsers never pair a new page with an old file.
import hashlib
versions = {f: hashlib.sha256((OUT / f).read_bytes()).hexdigest()[:8] for f in ("store.css", "store.js")}
for page in ("index.html", "size/index.html", "thanks/index.html", "404.html", "policies/index.html"):
    text = (OUT / page).read_text()
    for name, v in versions.items():
        text = text.replace(f'"/{name}"', f'"/{name}?v={v}"')
    (OUT / page).write_text(text)
