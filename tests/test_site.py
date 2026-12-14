#!/usr/bin/env python3
"""End-to-end checks for getablestore.com.
Usage: python3 tests/test_site.py path/to/axe.min.js
Serves the repo locally, routes the cdnjs axe-core URL to the local file, then:
  1. axe self-audit of every built page (must be 0 WCAG A/AA violations)
  2. sample scan renders results, downloads and the upsell
  3. bookmarklet runs on a page and opens its panel
  4. statement generator produces text
  5. contact form falls back to mailto when no API is configured
  6. scanner tabs: URL tab hidden when apiBase is empty
"""
import sys, threading, http.server, functools, pathlib, json
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
AXE = pathlib.Path(sys.argv[1]).read_text()
PAGES = ["/", "/agencies/", "/demand-letter/", "/eu-accessibility-act/", "/guides/shopify-accessibility-checklist/", "/guides/", "/guides/accessibility-overlays-shopify/", "/guides/shopify-cart-drawer-accessibility/", "/guides/test-shopify-store-screen-reader/", "/guides/shopify-variant-swatches-accessibility/", "/guides/shopify-sale-price-badge-contrast/", "/guides/shopify-newsletter-popup-accessibility/", "/guides/shopify-dawn-theme-accessibility/",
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
    check(pg.locator("#tab-url").count() == 0 and pg.locator("#tab-live").get_attribute("aria-selected") == "true",
          "URL tab hidden and bookmark tab selected when apiBase is empty")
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
    pg.click("#intake button[type=submit]")
    pg.wait_for_timeout(500)
    check("email app" in pg.text_content("#form-status"), "form falls back to mailto without API")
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
    pg.close()
    b.close()

srv.shutdown()
print("\nALL PASSED" if not fails else f"\n{len(fails)} FAILED")
sys.exit(1 if fails else 0)
