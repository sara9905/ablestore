# Ablestore — getablestore.com

Static site (GitHub Pages) + free Cloudflare Worker API + free GitHub Actions monitor. Zero recurring cost.

## Layout
- `_pages/*.html` — page bodies with a metadata comment. **Edit these, then run `python3 build.py`**, which writes
  the published HTML (`index.html`, `agencies/index.html`, …), `sitemap.xml` and `robots.txt`.
- `assets/site.css`, `assets/site.js` (config: `contactEmail`, `apiBase`, `cfBeacon`), `assets/scanner.js` (free scanner).
- `worker/` — Cloudflare Worker: contact form → D1 + email, URL fetch for the scanner, anonymous funnel counters. See `worker/README.md`.
- `monitor/` — Monitor product: monthly axe-core scans with history and regression alerts on GitHub Actions (run it from a private repo).
- `tests/test_site.py` — Playwright: axe self-audit of every page at desktop and mobile widths (must be 0 violations), scanner, downloads, bookmarklet, statement generator, form fallback.
  `pip install playwright && playwright install chromium && python3 tests/test_site.py path/to/axe.min.js` (axe from `npm i axe-core@4.10.3`).

Scanner engine: [axe-core](https://github.com/dequelabs/axe-core) 4.10.3 (MPL-2.0), loaded unmodified from cdnjs; attribution in the footer.
Until `apiBase` is set, the form falls back to `mailto:` and the URL-scan tab is hidden, so the site works with or without the Worker.
