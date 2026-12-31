# Checkout worker (replaces the code of the `ablestore-api` Worker)

1. Allpay: Settings > Integrations: copy the API login and key. Payment modules: enable Apple Pay and Google Pay. Charges are in ILS, so USD is not needed.
2. Cloudflare > Workers & Pages > ablestore-api > Settings > Variables and Secrets:
   secrets `ALLPAY_LOGIN`, `ALLPAY_KEY`; variable `ALLPAY_VAT` (`0` VAT-exempt dealer, `3` 0% VAT, `1` 18% included).
3. Edit code: replace everything with `index.js`, Deploy.
4. Check `/api/health` answers `{"ok":true,"payments":true}`. Test with Allpay Test Mode on (Google Pay is hidden in test mode).

The store falls back to ordering by email until step 4 succeeds.

## Optional

- `RESEND_KEY` (secret): sends the customer an order confirmation through resend.com. getablestore.com must be verified there first.
- Daily page and cart counts are in the D1 table `shop_stats`; newsletter signups are in `shop_subscribers`.
