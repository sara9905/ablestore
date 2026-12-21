#!/usr/bin/env python3
"""Build the static site: wraps each _pages/*.html body in the shared layout.

Each page file starts with an HTML comment holding `key: value` lines:
  title, description, path, [nav], [updated], [noindex], [scripts], [schema] (JSON, may span lines until the closing -->)
Run: python3 build.py   (no dependencies). Output is written next to the repo root,
e.g. path /how-to-get-a-upc-code/ -> how-to-get-a-upc-code/index.html, path / -> index.html.
"""
import json, re, pathlib, datetime, html, hashlib

ROOT = pathlib.Path(__file__).parent
SITE = "https://getablestore.com"
EMAIL = "hello@getablestore.com"
TODAY = datetime.date.today().isoformat()


def _v(path):
    """Short content hash so browsers fetch a fresh copy after each change."""
    return hashlib.md5((ROOT / path.lstrip("/")).read_bytes()).hexdigest()[:8]


NAV = [("/#generator", "Generator"), ("/#check", "Check digit"), ("/#bulk", "Bulk labels"),
       ("/how-to-get-a-upc-code/", "Get a real UPC"), ("/#faq", "FAQ")]

LOGO = ('<svg viewBox="0 0 34 24" aria-hidden="true"><g fill="currentColor"><rect x="0" width="3" height="24"/>'
        '<rect x="5" width="1.5" height="24"/><rect x="8.5" width="3" height="24"/><rect x="14" width="1.5" height="24"/>'
        '<rect x="17" width="4.5" height="24"/><rect x="23.5" width="1.5" height="24"/><rect x="27" width="3" height="24"/>'
        '<rect x="32" width="2" height="24"/></g><rect y="11" width="34" height="2" fill="#e3261f"/></svg>')

ORG = {"@context": "https://schema.org", "@type": "Organization", "name": "Ablestore", "url": SITE + "/",
       "logo": SITE + "/assets/favicon.svg", "email": EMAIL,
       "description": "Free barcode tools for small sellers: UPC-A, EAN-13 and SKU barcodes made in the browser."}


def parse(text):
    m = re.match(r"\s*<!--(.*?)-->", text, re.S)
    meta, body = {}, text
    if m:
        body = text[m.end():]
        key = None
        for line in m.group(1).splitlines():
            km = re.match(r"^(\w+):\s?(.*)$", line)
            if km and km.group(1) in ("title", "description", "path", "schema", "nav", "noindex", "updated", "scripts"):
                key = km.group(1); meta[key] = km.group(2)
            elif key == "schema":
                meta[key] += "\n" + line
    return meta, body


def layout(meta, body):
    path = meta["path"]
    url = SITE + path
    title, desc = meta["title"], meta["description"]
    schemas = [ORG]
    if meta.get("schema", "").strip():
        s = json.loads(meta["schema"])
        schemas += s if isinstance(s, list) else [s]
    if path not in ("/", "/404"):
        schemas.append({"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Home", "item": SITE + "/"},
            {"@type": "ListItem", "position": 2, "name": meta.get("nav") or title.split("|")[0].strip(), "item": url}]})
    ld = "\n".join(f'<script type="application/ld+json">{json.dumps(s, ensure_ascii=False)}</script>' for s in schemas)
    nav = "".join(f'<li><a href="{h}">{l}</a></li>' for h, l in NAV)
    robots = '<meta name="robots" content="noindex">\n' if meta.get("noindex") else ""
    canonical = "" if path == "/404" else f'<link rel="canonical" href="{url}">\n'
    extra = "".join(f'<script src="/assets/{s.strip()}?v={_v("/assets/" + s.strip())}"></script>\n'
                    for s in meta.get("scripts", "").split(",") if s.strip())
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#ffffff">
<title>{html.escape(title)}</title>
<meta name="description" content="{html.escape(desc)}">
{robots}{canonical}<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Ablestore">
<meta property="og:title" content="{html.escape(title)}">
<meta property="og:description" content="{html.escape(desc)}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{SITE}/assets/og-default.png?v={_v('/assets/og-default.png')}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Ablestore free UPC barcode generator">
<meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="/assets/site.css?v={_v('/assets/site.css')}">
{ld}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top">
  <div class="wrap">
    <a class="logo" href="/" aria-label="Ablestore home">{LOGO}Ablestore</a>
    <nav class="main" aria-label="Main"><ul>{nav}</ul></nav>
    <details class="menu"><summary>Menu</summary><nav aria-label="Main (mobile)"><ul>{nav}</ul></nav></details>
  </div>
</header>
<main id="main">
{body.strip()}
</main>
<footer class="band"><div class="wrap">
  <div>
    <a class="logo" href="/" aria-label="Ablestore home">{LOGO}Ablestore</a>
    <p class="small">Free barcode tools for small sellers. Email <a data-email href="mailto:{EMAIL}">{EMAIL}</a>.</p>
    <p class="small">© {datetime.date.today().year} Ablestore. Not affiliated with GS1, Amazon or Shopify.</p>
  </div>
  <nav aria-label="Footer"><ul>
    <li><a href="/how-to-get-a-upc-code/">How to get a UPC code</a></li>
    <li><a href="/accessibility/">Accessibility</a></li>
    <li><a href="/privacy/">Privacy</a></li>
    <li><a href="/terms/">Terms</a></li>
  </ul></nav>
</div></footer>
<script src="/assets/site.js?v={_v('/assets/site.js')}"></script>
{extra}</body>
</html>
"""


def main():
    urls = []
    for f in sorted((ROOT / "_pages").glob("*.html")):
        meta, body = parse(f.read_text(encoding="utf-8"))
        out = ROOT / ("index.html" if meta["path"] == "/" else meta["path"].strip("/") + "/index.html")
        if meta["path"] == "/404":
            out = ROOT / "404.html"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(layout(meta, body), encoding="utf-8")
        if not meta.get("noindex"):
            urls.append((meta["path"], meta.get("updated", "").strip() or TODAY))
        print("built", out.relative_to(ROOT))
    sm = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    sm += [f"  <url><loc>{SITE}{u}</loc><lastmod>{d}</lastmod></url>" for u, d in urls]
    sm.append("</urlset>")
    (ROOT / "sitemap.xml").write_text("\n".join(sm) + "\n")
    (ROOT / "robots.txt").write_text(f"User-agent: *\nAllow: /\nDisallow: /_pages/\nDisallow: /worker/\nDisallow: /monitor/\n\nSitemap: {SITE}/sitemap.xml\n")
    print("built sitemap.xml, robots.txt")


if __name__ == "__main__":
    main()
