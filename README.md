# Ablestore

Website and free WCAG scanner for Ablestore, an accessibility-fix service for Shopify stores.

- `index.html`: the whole site (single self-contained page). Deploy as-is to GitHub Pages, Cloudflare Pages or Netlify.
- Before going public, set `CONTACT_EMAIL` at the top of the script to the real business inbox.
- Scanner engine: [axe-core](https://github.com/dequelabs/axe-core) 4.10.3, MPL-2.0, loaded unmodified from cdnjs. Because we don't modify or redistribute its source files, MPL obligations are met by attribution (see footer).
- `tests/test_site.py`: Playwright test. It runs the sample scan, the bookmarklet, and an axe self-audit of the site (it must stay at 0 violations).
  `python3 tests/test_site.py index.html path/to/axe.min.js`
