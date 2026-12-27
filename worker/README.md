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

## Accounts and paid subscription (v3, Dec 2026)
Every marketplace call (`/api/v2/customer`, `/pro`, `/pro/jobs`, `/pro/quote`, `/job`, `/job/hire`, `/mine`) needs a signed-in
account (`Authorization: Bearer <session>`) with a paid subscription. Accounts: `/api/v2/auth/register|login|logout`, `/api/v2/me`.
Billing uses the Allpay API v16 (native monthly subscription): `/api/v2/billing/start` returns the Allpay payment page,
Allpay calls `/api/v2/billing/webhook` after each charge (HMAC-SHA256 signature checked with `ALLPAY_KEY`), and `/me`
asks Allpay for the subscription status when a paid month isn't on record yet. Tables: `schema-v3.sql`.

Settings (Workers & Pages > ablestore-api > Settings > Variables and Secrets):
- `ALLPAY_LOGIN` (text) and `ALLPAY_KEY` (secret): from Allpay, Settings > Integrations (API). Without them nobody can subscribe.
- `ALLPAY_VAT` (text, optional): `1` = price includes 18% VAT (default), `0` = VAT-exempt business.
- `ALLPAY_PRICE` (text, optional): default `9.99`.
- `FREE_EMAILS` (text, optional): comma list of accounts that never need to pay (for the owner's own tests).
- `GOOGLE_CLIENT_ID` (text, optional): OAuth 2.0 Client ID (type Web) from Google Cloud Console, with
  `https://getablestore.com` as an authorized JavaScript origin. Shows the "Sign in with Google" button.
- `APPLE_SERVICE_ID` (text, optional): Services ID from Apple Developer (Sign in with Apple), with domain
  `getablestore.com` and return URL `https://getablestore.com/account/`. Shows the "Sign in with Apple" button.
  Google/Apple ID tokens are verified in `/api/v2/auth/oauth` (RS256 against the provider's keys, issuer, audience, expiry).


## Renewal reminder (cron)
One-month payers (Bit / Apple Pay / Google Pay, no auto-renewal) get one email about two days before their access ends, with a link to /subscribe/ to pay the next month (added on top of the current one).
- Add a Cron Trigger to the Worker: `0 * * * *` (hourly). In wrangler.toml: `[triggers] crons = ["0 * * * *"]`.
- Sending to subscribers needs Cloudflare Email Sending: the Workers Paid plan and getablestore.com added as a sending domain. On the Free plan the send is refused; the owner (LEAD_TO) then gets one email per subscriber per period so she can remind them herself.
- Schema: run the v3.1 lines at the end of schema-v3.sql (users.plan, users.reminded_for).

## Admin page
/admin/ shows sign-up counts, subscribers, pros and the latest 200 accounts. Only ADMIN_EMAILS (comma list; default LEAD_TO) may open it, and only after signing in with Google/Apple.
