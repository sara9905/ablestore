# Ablestore API worker (free)

Runs on the Cloudflare Workers **Free** plan: 100,000 requests/day, D1 free tier, and email to a
*verified destination address* (free on all plans). Nothing here can create a bill.

Already done: D1 database `ablestore` (id `ec4ea5c3-67db-4eea-b7ed-152cdbda0927`) created with `schema.sql`.

## Status
Deployed 15 Dec 2026 from the Cloudflare dashboard as `ablestore-api` at https://ablestore-api.dana-sara9905.workers.dev
(bindings DB + LEAD_MAIL, vars ALLOWED_ORIGINS/FORM_FROM/LEAD_TO, secret HASH_SALT). To change the code, paste
`src/index.js` into the dashboard editor (Workers & Pages › ablestore-api › Edit code) and click Deploy.

## Marketplace version (v2, Dec 2026)
`src/index.js` now also serves the Ablestore home-services marketplace under `/api/v2/` (customers post requests,
pros in the same trade and city see them and send quotes, the customer picks one). Tables: `schema-v2.sql`
(already created in the `ablestore` D1 database on 26 Dec 2026). Pages: `/join/`, `/pro/`, `/my/`, `/subscribe/`.
To switch it on, paste the new `src/index.js` into the dashboard editor and Deploy (bindings stay the same).
Check: `/api/health` answers `{"ok":true,"v":2}`. Until then `/join/` falls back to `/api/lead`.

## Deploy with Wrangler instead (optional)
1. Cloudflare dashboard → Email Routing for getablestore.com → Destination addresses:
   confirm your inbox (the one hello@ forwards to) shows **Verified**.
2. Put that address in `wrangler.toml` in both `LEAD_TO` and `destination_address`.
3. From this folder:
   ```
   npx wrangler login
   npx wrangler secret put HASH_SALT      # paste any long random string
   npx wrangler deploy
   ```
4. Wrangler prints a URL like `https://ablestore-api.<you>.workers.dev`. Put it in
   `assets/site.js` → `apiBase`, rebuild (`python3 build.py`) and push.
5. Test: `curl https://ablestore-api.<you>.workers.dev/api/health` → `{"ok":true}`.

## Read leads and funnel numbers
```
npx wrangler d1 execute ablestore --remote --command "SELECT id,created_at,name,email,url,plan,status FROM leads ORDER BY id DESC LIMIT 20"
npx wrangler d1 execute ablestore --remote --command "SELECT name,SUM(n) FROM events WHERE day>=date('now','-30 day') GROUP BY name"
```
Update a lead: `UPDATE leads SET status='quoted', quote_usd=490 WHERE id=1`.
