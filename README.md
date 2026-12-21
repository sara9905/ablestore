# Ablestore — getablestore.com

Free barcode tools for small sellers: UPC-A, EAN-13 and Code 128 (SKU) barcodes made in the browser, a check digit
calculator, a printable label sheet and a guide to getting a real UPC. Static site on GitHub Pages, no backend.

## Layout
- `_pages/*.html` — page bodies with a metadata comment. **Edit these, then run `python3 build.py`**, which writes
  the published HTML (`index.html`, `how-to-get-a-upc-code/index.html`, …), `sitemap.xml` and `robots.txt`.
- `assets/barcode.js` — encoders (checked bit for bit against python-barcode 0.16.1) and the generator, check digit and label sheet.
- `assets/site.css`, `assets/site.js` (config: `contactEmail`, optional `cfBeacon` for Cloudflare Web Analytics).
- `tests/test_site.py` — Playwright: axe self-audit of every page at desktop and mobile widths, plus generator checks.
  `pip install playwright && playwright install chromium && python3 tests/test_site.py path/to/axe.min.js` (axe from `npm i axe-core@4.10.3`).
- `worker/`, `monitor/` — left from the earlier accessibility service. The new site doesn't use them.
