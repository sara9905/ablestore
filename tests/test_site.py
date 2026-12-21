#!/usr/bin/env python3
"""End-to-end checks for getablestore.com (barcode tools).
Usage: python3 tests/test_site.py path/to/axe.min.js
Serves the repo locally, then:
  1. axe self-audit of every built page at desktop and mobile widths (must be 0 WCAG A/AA violations)
  2. generator: 11 digits get a check digit, a wrong check digit shows an error, Code 128 draws
  3. check digit calculator and bulk label sheet
"""
import sys, threading, http.server, functools, pathlib
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
AXE = pathlib.Path(sys.argv[1]).read_text()
PAGES = ["/", "/how-to-get-a-upc-code/", "/accessibility/", "/privacy/", "/terms/", "/404.html"]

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
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1280, "height": 900})
    ctx.route("https://static.cloudflareinsights.com/**", lambda r: r.abort())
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
            check(pg.evaluate("document.documentElement.scrollWidth <= innerWidth"), f"no sideways scroll {width}px {path}")
            pg.close()

    pg = ctx.new_page(); pg.goto(BASE + "/")
    pg.fill("#code", "03600029145")
    check(pg.locator("#out svg").get_attribute("aria-label") == "UPC-A barcode 036000291452", "UPC-A check digit added")
    pg.fill("#code", "036000291453")
    check("should be 2" in pg.locator("#err").inner_text(), "wrong check digit is reported")
    pg.check("#t-ean13", force=True); pg.fill("#code", "400638133393")
    check(pg.locator("#out svg").get_attribute("aria-label") == "EAN-13 barcode 4006381333931", "EAN-13 check digit added")
    pg.check("#t-code128", force=True); pg.fill("#code", "SKU-1042-Blue")
    check(pg.locator("#out svg rect").count() > 20, "Code 128 draws bars")
    pg.fill("#cd", "03600029145")
    check(pg.locator("#cdOut").inner_text().strip() == "2", "check digit calculator")
    pg.check("#t-upca", force=True)
    check(pg.locator("#sheet .lab").count() == 3, "bulk sheet draws 3 labels")
    b.close()

print("\n%d failure(s)" % len(fails))
sys.exit(1 if fails else 0)
