"""Build the static store into the repository root. Usage: python3 build_store.py"""
import html, json, pathlib, shutil
from urllib.parse import quote

ROOT = pathlib.Path(__file__).parent
OUT = ROOT.parent  # GitHub Pages serves the repository root
CFG = json.loads((ROOT / "store.json").read_text())
(OUT / "img").mkdir(parents=True, exist_ok=True)

cards = []
for p in CFG["products"]:
    shutil.copy(ROOT / "mockups" / f"{p['slug']}.jpg", OUT / "img" / f"{p['slug']}.jpg")
    t, d = html.escape(p["title"]), html.escape(p["description"])
    if p["payment_link"]:
        buy = f'<a class="buy" href="{html.escape(p["payment_link"])}">Buy &middot; ${p["price"]}</a>'
    elif CFG["contact_email"]:
        sizes = "M, L, XL, 2XL, 3XL" if p["slug"] == "sahtein" else "S, M, L, XL, 2XL, 3XL"
        body = f"Design: {p['title']}\nSize ({sizes}): \nQuantity: 1\nFull name: \nUS shipping address: \n"
        link = f"mailto:{CFG['contact_email']}?subject={quote('Order: ' + p['title'])}&body={quote(body)}"
        buy = f'<a class="buy" href="{html.escape(link)}">Order by email</a>'
    else:
        buy = '<span class="buy off">Not on sale yet</span>'
    cards.append(f'''<article><img src="img/{p['slug']}.jpg" alt="{t}: {d}" width="1000" height="1000" loading="lazy">
<h2>{t}</h2><p>{d}</p><p class="price">${p["price"]} &middot; unisex tee, sizes {"M" if p["slug"] == "sahtein" else "S"} to 3XL</p>{buy}</article>''')

email = CFG["contact_email"]
contact = f'<a href="mailto:{html.escape(email)}">{html.escape(email)}</a>' if email else ""
(OUT / "index.html").write_text(f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{CFG["name"]}: Arabic words you already say</title>
<link rel="canonical" href="https://getablestore.com/">
<meta name="description" content="T-shirts with the Arabic words you say every day, explained honestly in English.">
<style>
:root{{color-scheme:light}}*{{box-sizing:border-box}}
body{{margin:0;background:#f4ede0;color:#1e1e1e;font:17px/1.5 system-ui,sans-serif}}
header,main,footer{{max-width:1100px;margin:auto;padding:24px 20px}}
h1{{font-size:clamp(34px,6vw,62px);line-height:1.05;margin:40px 0 12px}}
.brand{{font-weight:800;font-size:24px}}
main{{display:grid;gap:28px;grid-template-columns:repeat(auto-fill,minmax(270px,1fr))}}
img{{width:100%;height:auto;border-radius:10px;display:block}}
h2{{margin:12px 0 0;font-size:21px}}article p{{margin:4px 0}}.price{{font-weight:700}}
.buy{{display:block;text-align:center;margin-top:10px;padding:12px;border-radius:8px;background:#1e1e1e;color:#fff;text-decoration:none;font-weight:700}}
.off{{background:#d8d0c0;color:#3d3a33}}footer{{color:#55514a}}
</style></head><body>
<header><div class="brand">{CFG["name"]}</div><h1>Arabic words you already say.</h1>
<p>Printed when you order it. For anyone who grew up hearing these at home, and the friends who picked them up.</p>
<p><strong>US shipping only, free.</strong> Email us your order and we reply with a payment link. Nothing is printed until you pay.</p></header>
<main>
{chr(10).join(cards)}
</main>
<footer><p>Made to order. {contact} &middot; <a href="/policies/">Shipping, returns and privacy</a></p></footer>
</body></html>
''')
(OUT / "policies").mkdir(exist_ok=True)
(OUT / "policies" / "index.html").write_text((ROOT / "policies.html").read_text().replace("{name}", CFG["name"]).replace("{email}", html.escape(email)))
(OUT / "404.html").write_text(f'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Page not found</title><p>This page is gone. <a href="/">Go to {CFG["name"]}</a></p></html>\n')
(OUT / "robots.txt").write_text("User-agent: *\nDisallow: /pod/\nSitemap: https://getablestore.com/sitemap.xml\n")
(OUT / "sitemap.xml").write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://getablestore.com/</loc></url><url><loc>https://getablestore.com/policies/</loc></url></urlset>\n')
# Retire the old site's service worker in returning visitors' browsers.
(OUT / "sw.js").write_text("self.addEventListener('install',()=>self.skipWaiting());\nself.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.map(n=>caches.delete(n)))).then(()=>self.registration.unregister())));\n")
print("built", OUT / "index.html")
