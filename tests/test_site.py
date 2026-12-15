#!/usr/bin/env python3
"""End-to-end checks for getablestore.com.
Usage: python3 tests/test_site.py path/to/axe.min.js
Serves the repo locally, routes the cdnjs axe-core URL to the local file, then:
  1. axe self-audit of every built page (must be 0 WCAG A/AA violations)
  2. sample scan renders results, downloads and the upsell
  3. bookmarklet runs on a page and opens its panel
  4. statement generator produces text
  5. contact form falls back to mailto when no API is configured
  6. scanner tabs: URL tab shown when apiBase is set
"""
import sys, threading, http.server, functools, pathlib, json
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
AXE = pathlib.Path(sys.argv[1]).read_text()
PAGES = ["/", "/agencies/", "/demand-letter/", "/eu-accessibility-act/", "/guides/shopify-accessibility-checklist/", "/guides/", "/guides/accessibility-overlays-shopify/", "/guides/shopify-cart-drawer-accessibility/", "/guides/test-shopify-store-screen-reader/", "/guides/shopify-variant-swatches-accessibility/", "/guides/shopify-sale-price-badge-contrast/", "/guides/shopify-newsletter-popup-accessibility/", "/guides/shopify-dawn-theme-accessibility/", "/tools/shopify-alt-text-checker/", "/tools/",
         "/tools/accessibility-statement-generator/", "/sample-report/", "/accessibility/", "/privacy/", "/terms/", "/404.html"]

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{srv.server_address[1]}"
fails = []
def check(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond: fails.append(msg)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome") if pathlib.Path("/usr/bin/google-chrome").exists() else p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1280, "height": 900}, accept_downloads=True)
    ctx.route("https://cdnjs.cloudflare.com/**/axe.min.js", lambda r: r.fulfill(body=AXE, content_type="application/javascript"))
    ctx.route("https://static.cloudflareinsights.com/**", lambda r: r.abort())

    # 1. self-audit, desktop and mobile widths
    for width in (1280, 375):
        for path in PAGES:
            pg = ctx.new_page(); pg.set_viewport_size({"width": width, "height": 900})
            errors = []
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(BASE + path)
            pg.add_script_tag(content=AXE)
            r = pg.evaluate("""() => axe.run(document, {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice']}})""")
            v = [(x["id"], len(x["nodes"]), x["nodes"][0]["target"]) for x in r["violations"]]
            check(not v, f"axe {width}px {path}: {v if v else 0} violations")
            check(not errors, f"no JS errors {width}px {path} {errors}")
            pg.close()

    # 2. sample scan
    pg = ctx.new_page(); pg.goto(BASE + "/")
    check(pg.locator("#tab-url").count() == 1 and pg.locator("#tab-url").get_attribute("aria-selected") == "true",
          "URL tab shown and selected when apiBase is set")
    pg.click("#tab-paste"); pg.click("#sample")
    pg.wait_for_selector("#results details.issue", timeout=20000)
    n = pg.locator("#results details.issue").count()
    stats = pg.evaluate("""() => [...document.querySelectorAll('#results .pill b')].map(b=>+b.textContent)""")
    print("   sample scan:", n, "issue types; pills", stats)
    check(n >= 8, f"sample scan finds issues ({n} types)")
    with pg.expect_download() as d: pg.click("#dl-csv")
    csv = pathlib.Path(d.value.path()).read_text()
    check(csv.startswith("severity,rule") and csv.count("\n") == n + 1, "CSV download has one row per issue")
    with pg.expect_download() as d: pg.click("#dl-md")
    check("Automated issue load" in pathlib.Path(d.value.path()).read_text(), "Markdown report download")
    pg.click("#upsell-btn")
    check(pg.input_value("#f-plan") == "Fix Sprint" and "issue types" in pg.input_value("#f-scan"), "upsell prefills contact form with scan summary")
    pg.add_script_tag(content=AXE)
    r = pg.evaluate("""() => axe.run(document, {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}, exclude:[['#scanframe']]})""")
    check(not r["violations"], f"homepage with results still 0 violations {[x['id'] for x in r['violations']]}")
    json.dump({"issue_types": n, "pills": stats}, open("/tmp/sample_stats.json", "w"))

    # 5. form fallback
    pg.fill("#f-name", "Test"); pg.fill("#f-email", "t@example.com"); pg.fill("#f-url", "https://example.com")
    pg.evaluate("() => { window.__nav = null; const d = Object.getOwnPropertyDescriptor(Location.prototype,'href'); }")
    pg.route("mailto:*", lambda r: r.abort())
    pg.route("https://ablestore-api.dana-sara9905.workers.dev/**", lambda r: r.abort())  # simulate the API being down
    pg.click("#intake button[type=submit]")
    pg.wait_for_function("document.getElementById('form-status').textContent.includes('email app')", timeout=5000)
    check("email app" in pg.text_content("#form-status"), "form falls back to mailto when the API is down")
    pg.close()

    # 3. bookmarklet on a demo store page
    pg = ctx.new_page(); pg.goto(BASE + "/")
    code = pg.get_attribute("#bm", "href")
    demo = ctx.new_page()
    demo.set_content("<html lang=en><head><title>Demo</title></head><body><main><h1>Shop</h1><img src='x.png'><button></button></main></body></html>")
    from urllib.parse import unquote
    demo.evaluate(unquote(code[len("javascript:"):]))
    demo.wait_for_selector("#ablestore-panel", timeout=20000)
    txt = demo.text_content("#ablestore-panel")
    check("issue types" in txt and "Fix Sprint" in txt, "bookmarklet panel opens with results and CTA")
    demo.close(); pg.close()

    # 4. statement generator
    pg = ctx.new_page(); pg.goto(BASE + "/tools/accessibility-statement-generator/")
    pg.fill("#sg-name", "Demo Co"); pg.fill("#sg-url", "https://demo.example"); pg.fill("#sg-email", "a11y@demo.example")
    pg.fill("#sg-known", "Videos lack captions")
    pg.click("#sg button[type=submit]")
    t = pg.text_content("#sg-text")
    check("Demo Co" in t and "partially conforms" in t and "European Accessibility Act" in t and "Videos lack captions" in t, "statement generator output")
    check(pg.evaluate("document.activeElement.id") == "sg-out-h", "statement generator moves focus to the result")
    pg.fill("#sg-url", "demo.example"); pg.click("#sg button[type=submit]")
    check("https://demo.example" in pg.text_content("#sg-text"), "statement generator accepts an address without https://")
    pg.close()

    # 4b. quote form accepts a bare store address and sends it with https://
    sent = {}
    def lead(route):
        sent.update(json.loads(route.request.post_data or "{}"))
        route.fulfill(status=200, content_type="application/json", body='{"ok":true}')
    pg = ctx.new_page(); pg.route("https://ablestore-api.dana-sara9905.workers.dev/api/lead", lead); pg.goto(BASE + "/")
    pg.fill("#f-name", "Test"); pg.fill("#f-email", "t@example.com"); pg.fill("#f-url", "mystore.com")
    pg.click("#intake button[type=submit]")
    pg.wait_for_function("document.getElementById('form-status').textContent.includes('Thanks')", timeout=5000)
    check(sent.get("url") == "https://mystore.com", f"quote form accepts mystore.com ({sent.get('url')})")

    # 4c. sticky header never covers the focused element (WCAG 2.2 2.4.11)
    pg.set_viewport_size({"width": 1280, "height": 800}); pg.emulate_media(reduced_motion="reduce")
    pg.goto(BASE + "/#contact"); pg.wait_for_timeout(300)
    covered = []
    for _ in range(25):
        pg.keyboard.press("Shift+Tab"); pg.wait_for_timeout(120)
        r = pg.evaluate("""() => { const a = document.activeElement; if(!a || a === document.body) return null;
          const b = a.getBoundingClientRect(), h = document.querySelector('header.top').getBoundingClientRect();
          return a.closest('header.top') ? null : (b.top < h.bottom - 2 ? (a.id || a.textContent.trim().slice(0,30)) : null) }""")
        if r: covered.append(r)
    check(not covered, f"focused elements not hidden under the sticky header {covered[:3]}")
    pg.close()

    # 6. alt text checker with a mocked API
    API = "https://ablestore-api.dana-sara9905.workers.dev"
    def api(route):
        u = route.request.url
        if "/api/products" in u:
            body = {"store": "demo.example", "page": 1, "more": False, "products": [
                {"handle": "linen-shirt", "title": "Linen <b>shirt</b>", "images": 3},
                {"handle": "cap", "title": "Cap", "images": 1}]}
        elif "/api/media" in u:
            body = {"products": [
                {"handle": "linen-shirt", "title": "Linen <b>shirt</b>", "url": "https://demo.example/products/linen-shirt", "images": [
                    {"pos": 1, "alt": "", "src": "https://cdn.example/1.jpg"},
                    {"pos": 2, "alt": "IMG_2041.jpg", "src": "https://cdn.example/2.jpg"},
                    {"pos": 3, "alt": "", "src": "https://cdn.example/3.jpg"}]},
                {"handle": "cap", "title": "Cap", "url": "https://demo.example/products/cap", "images": [
                    {"pos": 1, "alt": "Red cap, front", "src": "https://cdn.example/4.jpg"}]}]}
        else:
            return route.fulfill(status=204, body="")
        route.fulfill(status=200, content_type="application/json", body=json.dumps(body))
    pg = ctx.new_page(); pg.route(API + "/**", api)
    pg.goto(BASE + "/tools/shopify-alt-text-checker/")
    pg.click("#ac-run")
    check("Enter your store address" in pg.text_content("#ac-status"), "alt checker asks for an address when empty")
    pg.fill("#ac-store", "demo.example"); pg.click("#ac-run")
    pg.wait_for_selector("#ac-results:not([hidden])", timeout=10000)
    summ = pg.text_content("#ac-summary"); table = pg.text_content("#ac-table-wrap")
    check("2 of 4 product images have no alt text, across 1 product." in summ and "1 more is" in summ, f"alt checker summary ({summ})")
    check("image #1, #3" in table and "looks like a file name" in table and "Cap" not in table, "alt checker table lists the right images")
    check(pg.locator("#ac-table-wrap b").count() == 0, "alt checker escapes product titles")
    href = pg.get_attribute("#ac-quote", "href")
    check(not pg.locator("#ac-upsell").is_hidden() and "ref=alt-checker" in href and "store=demo.example" in href and "missing" in href, f"alt checker quote link ({href})")
    pg2 = ctx.new_page(); pg2.goto(BASE + href.split("#")[0] + "#contact")
    check("Alt text check:" in pg2.input_value("#f-scan") and pg2.input_value("#f-url") == "https://demo.example", "quote form prefilled from the alt checker")
    pg2.close()
    with pg.expect_download() as d: pg.click("#ac-csv")
    c = pathlib.Path(d.value.path()).read_text()
    check(c.count("\n") == 4 and "Missing" in c and "Red cap, front" in c, "alt checker CSV has every image")
    pg3 = ctx.new_page(); pg3.route(API + "/**", api)
    pg3.goto(BASE + "/tools/shopify-alt-text-checker/?store=demo.example")
    pg3.wait_for_selector("#ac-results:not([hidden])", timeout=10000)
    check("2 of 4" in pg3.text_content("#ac-summary"), "alt checker runs from a shared ?store= link")
    pg3.close()
    pg.add_script_tag(content=AXE)
    r = pg.evaluate("""() => axe.run(document, {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice']}})""")
    check(not r["violations"], f"alt checker with results: 0 violations {[x['id'] for x in r['violations']]}")
    pg.close()
    b.close()

srv.shutdown()
print("\nALL PASSED" if not fails else f"\n{len(fails)} FAILED")
sys.exit(1 if fails else 0)
