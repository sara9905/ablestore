#!/usr/bin/env python3
"""Build the static site: wraps each _pages/*.html body in the shared layout.

Each page file starts with an HTML comment holding `key: value` lines:
  title, description, path, [nav], [schema] (JSON, may span lines until the closing -->)
Run: python3 build.py   (no dependencies). Output is written next to the repo root,
e.g. path /agencies/ -> agencies/index.html, path / -> index.html.
"""
import json, re, pathlib, datetime, html, hashlib

def _v(path):
    """Short content hash so browsers fetch a fresh copy after each change."""
    return hashlib.md5(pathlib.Path(path.lstrip('/')).read_bytes()).hexdigest()[:8]

ROOT = pathlib.Path(__file__).parent
SITE = "https://getablestore.com"
# Allpay payment link (type "Customer indicates amount"), e.g. https://allpay.to/your-link. Required.
PAY_LINK = "https://allpay.to/~ablestore/ablestore"
# Show the "Pay by card" section (turn on once Allpay has verified the account).
CARD_PAYMENTS = False
# Business contact details shown on the site (Allpay requires phone, email and at least a city).
PHONE = "+972 52-235-5079"          # e.g. +972 50-000-0000
CITY = "Jerusalem"           # e.g. Haifa
ADDRESS = "Mohammad Alfatih 6, Jerusalem, Israel"        # address on the business registration, e.g. 1 Example St, Haifa, Israel
PHONE_LABEL = "Phone or WhatsApp"  # or "Phone" if the number has no WhatsApp
TEL = "+" + re.sub(r"\D", "", PHONE)
TODAY = datetime.date.today().isoformat()

NAV = [("/#scan", "Free scan"), ("/#pricing", "Pricing"), ("/agencies/", "Agencies"),
       ("/eu-accessibility-act/", "EU law"), ("/tools/", "Free tools"), ("/guides/", "Guides")]

LOGO = ('<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#14213D"/>'
        '<path d="M6 24 L16 8 L26 24" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>'
        '<path d="M11 24 H26" stroke="#2DD4BF" stroke-width="3.2" stroke-linecap="round"/></svg>')

ORG = {"@context": "https://schema.org", "@type": "Organization", "name": "Ablestore", "url": SITE + "/",
       "logo": SITE + "/assets/favicon.svg", "email": "hello@getablestore.com",
       "description": "Accessibility fixes in Shopify theme code, with manual keyboard and screen-reader testing. No overlay widgets."}


def parse(text):
    m = re.match(r"\s*<!--(.*?)-->", text, re.S)
    meta, body = {}, text
    if m:
        body = text[m.end():]
        key = None
        for line in m.group(1).splitlines():
            km = re.match(r"^(\w+):\s?(.*)$", line)
            if km and km.group(1) in ("title", "description", "path", "schema", "nav", "noindex", "updated", "og"):
                key = km.group(1); meta[key] = km.group(2)
            elif key == "schema":
                meta[key] += "\n" + line
    return meta, body


def layout(meta, body):
    path = meta["path"]
    url = SITE + path
    title = meta["title"]
    desc = meta["description"]
    schemas = [ORG]
    if meta.get("schema", "").strip():
        s = json.loads(meta["schema"])
        schemas += s if isinstance(s, list) else [s]
    if path != "/":
        crumbs = [{"@type": "ListItem", "position": 1, "name": "Home", "item": SITE + "/"},
                  {"@type": "ListItem", "position": 2, "name": meta.get("nav") or title.split(":")[0].split("|")[0].strip(), "item": url}]
        schemas.append({"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": crumbs})
    ld = "\n".join(f'<script type="application/ld+json">{json.dumps(s, ensure_ascii=False)}</script>' for s in schemas)
    def navlinks():
        out = []
        for href, label in NAV:
            cur = ' aria-current="page"' if href == path else ""
            out.append(f'<li><a href="{href}"{cur}>{label}</a></li>')
        return "".join(out)
    robots = '<meta name="robots" content="noindex">' if meta.get("noindex") else ""
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#FAF7F2">
<title>{html.escape(title)}</title>
<meta name="description" content="{html.escape(desc)}">
{robots}
<link rel="canonical" href="{url}">
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Ablestore">
<meta property="og:title" content="{html.escape(title)}">
<meta property="og:description" content="{html.escape(desc)}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="https://getablestore.com/assets/og/{meta.get('og') or 'og-default'}.png?v={_v('/assets/og/' + (meta.get('og') or 'og-default') + '.png')}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="{html.escape(title)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="/assets/site.css?v={_v('/assets/site.css')}">
{ld}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top">
  <div class="wrap">
    <a class="logo" href="/" aria-label="Ablestore home">{LOGO}Ablestore</a>
    <nav class="main" aria-label="Main"><ul>{navlinks()}</ul></nav>
    <details class="menu"><summary>Menu</summary><nav aria-label="Main (mobile)"><ul>{navlinks()}<li><a href="/#contact">Contact</a></li></ul></nav></details>
    <a class="btn headcta" href="/#scan">Scan my store</a>
  </div>
</header>
<main id="main"{' class="page"' if path != "/" else ""}>
{body.strip()}
</main>
<footer><div class="wrap">
  <div class="cols">
    <div><a class="logo" href="/" aria-label="Ablestore home">{LOGO}Ablestore</a>
      <p>Accessibility fixes in Shopify theme code, tested by a person. Email <a data-email href="mailto:hello@getablestore.com">hello@getablestore.com</a>. {PHONE_LABEL} <a href="tel:{TEL}">{html.escape(PHONE)}</a>. {html.escape(CITY)}, Israel.</p></div>
    <div><h2>Services</h2><ul><li><a href="/#scan">Free scan</a></li><li><a href="/#pricing">Fix Sprint</a></li><li><a href="/#pricing">Monitor</a></li><li><a href="/demand-letter/">Got a demand letter?</a></li><li><a href="/agencies/">For agencies</a></li></ul></div>
    <div><h2>Resources</h2><ul><li><a href="/guides/">All guides</a></li><li><a href="/guides/shopify-accessibility-checklist/">Shopify checklist</a></li><li><a href="/guides/shopify-dawn-theme-accessibility/">Dawn theme accessibility</a></li><li><a href="/guides/test-shopify-store-screen-reader/">Screen reader test</a></li><li><a href="/guides/shopify-cart-drawer-accessibility/">Cart drawer fixes</a></li><li><a href="/guides/shopify-variant-swatches-accessibility/">Swatch fixes</a></li><li><a href="/guides/shopify-sale-price-badge-contrast/">Price contrast checker</a></li><li><a href="/guides/shopify-newsletter-popup-accessibility/">Popup fixes</a></li><li><a href="/guides/accessibility-overlays-shopify/">Do widgets stop lawsuits?</a></li><li><a href="/eu-accessibility-act/">EAA for Shopify</a></li><li><a href="/tools/">All free tools</a></li><li><a href="/tools/shopify-alt-text-checker/">Alt text checker</a></li><li><a href="/tools/accessibility-statement-generator/">Statement generator</a></li><li><a href="/sample-report/">Sample report</a></li></ul></div>
    <div><h2>Company</h2><ul><li><a href="/accessibility/">Our accessibility</a></li><li><a href="/privacy/">Privacy</a></li><li><a href="/terms/">Terms</a></li><li><a href="/#contact">Contact</a></li></ul></div>
  </div>
  <p>© {datetime.date.today().year} Ablestore. Scanner powered by <a href="https://github.com/dequelabs/axe-core">axe-core</a> (MPL-2.0). Ablestore is not a law firm and does not provide legal advice. Not affiliated with Shopify.</p>
</div></footer>
<script src="/assets/site.js?v={_v('/assets/site.js')}"></script>
{'<script src="/assets/scanner.js?v='+_v('/assets/scanner.js')+'"></script>' if 'id="results"' in body else ''}
</body>
</html>
"""


def main():
    urls = []
    for f in sorted((ROOT / "_pages").glob("*.html")):
        meta, body = parse(f.read_text(encoding="utf-8"))
        keep, drop = ("card", "wire") if CARD_PAYMENTS else ("wire", "card")
        body = re.sub(r"<!--%s:start-->.*?<!--%s:end-->\n?" % (drop, drop), "", body, flags=re.S)
        body = body.replace("<!--%s:start-->\n" % keep, "").replace("<!--%s:end-->\n" % keep, "")
        body = body.replace("<!--%s:start-->" % keep, "").replace("<!--%s:end-->" % keep, "")
        if not (PHONE and CITY and ADDRESS):
            raise SystemExit("Set PHONE, CITY and ADDRESS in build.py first.")
        body = (body.replace("{{PHONE_LABEL}}", PHONE_LABEL).replace("{{PHONE_LABEL_LC}}", PHONE_LABEL[:1].lower() + PHONE_LABEL[1:]).replace("{{PHONE_TEL}}", TEL).replace("{{PHONE}}", html.escape(PHONE))
                    .replace("{{CITY}}", html.escape(CITY)).replace("{{ADDRESS}}", html.escape(ADDRESS)))
        if "{{PAY_LINK}}" in body:
            if not PAY_LINK.startswith("https://allpay.to/"):
                raise SystemExit("Set PAY_LINK in build.py to your Allpay payment link first.")
            body = body.replace("{{PAY_LINK}}", html.escape(PAY_LINK, quote=True))
        out = ROOT / ("index.html" if meta["path"] == "/" else meta["path"].strip("/") + "/index.html")
        if meta["path"] == "/404":
            out = ROOT / "404.html"
        body = re.sub(r'<p class="breadcrumb">(.*?)</p>', r'<nav class="breadcrumb" aria-label="Breadcrumb">\1</nav>', body, count=1, flags=re.S)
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
