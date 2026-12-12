# Monitor ($49/month product) — zero-cost delivery

- `scan.mjs` scans each client's key pages with axe-core (same engine as the free scanner) and
  records history; a regression = a rule newly failing on a page or more failing elements.
- Runs monthly on GitHub Actions in a **private** repo (client list stays private; 2,000 free
  minutes/month on GitHub Free covers well over 100 stores at one run each).
- Each run opens a GitHub issue with the summary, which GitHub emails to you. You then review,
  fix what's in scope (up to 1 hour), and send the client their monthly note (template in ops/).
- Client-facing alerts stay human-approved: you forward or summarise; nothing is emailed to
  clients automatically.

Local run: `npm install && npx playwright install chromium && node scan.mjs clients.example.json results`
