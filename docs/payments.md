# Payments: Razorpay → licence keys, automatically

Devvy is free (decided 15 December 2026, [plans.md](plans.md)). The only thing sold through Razorpay now is sponsorship;
Enterprise is a quote. Pro is no longer sold, but the webhook still handles the Pro products that already exist, so
existing subscriptions keep renewing. The licence server only listens:

| Product | Razorpay product | What happens |
|---|---|---|
| **Founder licence** (retired: deactivate the page) | Payment Page | A stray payment still issues a Pro licence: perpetual, 12 months of updates (`support_until` = today + 12 months), the policy's default device limit (3). |
| **Pro monthly** (retired: no new subscriptions) | Subscription plan. `/api/licensing/subscribe` now redirects to `https://thedevvy.com/contribute/` and starts nothing | Existing subscriptions keep their Pro licence (AI features only; everything else is free). Each charge extends it; cancelling or failed payments make it lapse at the end of the paid period. |
| **Buy me a coffee** (any amount) | Payment Page, customer decides the amount | The supporter is recorded (name, email, amount, GitHub username, request link). No licence. |
| Enterprise | none (quote only) | |

The buyer gets the key two ways:
1. **Thank-you page** `https://thedevvy.com/thanks.html`: Razorpay redirects there after payment. The page asks the licence server for the key (`POST /api/licensing/claim`), shows it **once** with a Copy button and the activation steps. After that only a hint (`DVY-…-ABCDE`) is shown.
2. **Email**, sent by the licence server when SMTP is configured (plain text: the key and the steps).

Code: `backend/licensing/payments.py` (webhook, claim, subscribe link, admin), `backend/licensing/mailer.py`, `backend/licensing/app.py` (the licence server on its own), `backend/services/razorpay_service.py` (signatures and API calls), `website/public/thanks.html`, `website/public/coffee-thanks.html`. Tests: `backend/tests/test_payments.py`.


> **Sponsor button (live):** the website's "Sponsor ❤️" section embeds Razorpay Payment Button `pl_U90bGan0lYkxY0`. Set `RZP_COFFEE_PAGE_ID=pl_U90bGan0lYkxY0` in `license.env` so its payments are recorded as sponsorships, and set the button's redirect to `https://thedevvy.com/coffee-thanks.html`.
>
> **Founder button (retired):** the website no longer shows the Founder licence button (`pl_U90ut6fXpF80Ra`). **Owner:** deactivate that Payment Page and the Pro subscription plan in the Razorpay dashboard. Keep `RZP_FOUNDER_PAGE_ID` and `RZP_PRO_PLAN_ID` set in `license.env` until then, so a stray payment or a renewal still issues or extends a licence.

## Where it runs

The licence server is its own container, `license` in `deploy/staging/compose.yml`, at
**`https://api.thedevvy.com/api/licensing/*`** (the address the desktop app and the VS Code extension already
use to activate). It runs `uvicorn licensing.app:app`: only the licensing routes, none of the backend's
others, so `public_guard.py` is not involved. Data: SQLite in the `license_data` volume. **Back it up.**

## Owner steps

### 0. Before anything

1. DNS: an `A` record for `api` pointing at the VM (`deploy/staging/README.md`), and `api.thedevvy.com` in the VM's Caddy (`deploy/staging/host-caddy.snippet`).
2. A real signing key, if not done yet (`docs/licensing-mechanism.md`, "Create the signing key").
3. Razorpay: **Settings → API Keys → Generate key** (test mode first, then live). Keep the Key Id and Key Secret.
4. To charge in **USD**, international payments must be enabled on the account (**Account & Settings → International payments**; Razorpay reviews the request). Until then, price everything in **INR** (see "Prices" below).

### 1. Founder licence: a Payment Page (retired)

Kept for reference. Do not create a new one; deactivate the existing page.

**Payment Pages → Create Payment Page** (any template):
- Title: *Devvy Studio Founder licence*. Description: one year of updates, keeps working forever, up to 3 devices.
- Price field: **Fixed amount**, $99 (or the INR price), label *Founder licence (early bird)*.
- Customer fields: **Name** (required) and **Email** (required). Phone as Razorpay requires.
- **Settings → Action after successful payment → Redirect to your website**: `https://thedevvy.com/thanks.html`
- Publish. The page id is the `pl_…` in its address (`https://pages.razorpay.com/pl_XXXXXXXXXXXX/view`): that is **`RZP_FOUNDER_PAGE_ID`**.
- Optional fallback: if the page lets you add a fixed note or hidden field, name it `product` with the value `founder`.

The website no longer links to it.

### 2. Pro monthly: a Subscription plan (retired)

Kept for reference: existing subscriptions keep renewing through the webhook. `/subscribe` no longer creates subscriptions; it redirects to the pricing page.

**Subscriptions → Plans → Create plan**: name *Devvy Studio Pro (monthly)*, billing **every 1 month**, amount $5 (or INR). Its id `plan_…` is **`RZP_PRO_PLAN_ID`**.

Formerly, **`https://api.thedevvy.com/api/licensing/subscribe`** was the website's monthly button; each visit created a subscription for that plan (120 monthly cycles; `RZP_SUBSCRIPTION_CYCLES`) and sends the buyer to Razorpay's hosted page, where they enter their email and authorise the card. A Subscription Link made by hand in the dashboard works for **one** customer only, so it cannot be the public button. This link needs `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`.

Razorpay's hosted subscription page does not redirect back to the website, so subscribers get their key **by email** (SMTP must be set up). Subscriptions you create some other way (a Subscription Button, or a link you send someone) are handled the same way, as long as they use this plan. If the checkout does redirect to `thanks.html` with `razorpay_subscription_id`, `razorpay_payment_id` and `razorpay_signature`, the page shows the key as well.

### 3. Buy me a coffee: a Payment Page

**Payment Pages → Create Payment Page**:
- Price field: **Customers decide the amount** (set a minimum, e.g. $3 / ₹100), label *Coffee*.
- Customer fields: **Name** and **Email** (required); **GitHub username** (optional, single-line text); **Request link** (optional, single-line text, "link to the tool request or issue to prioritise").
- **Action after successful payment → Redirect to your website**: `https://thedevvy.com/coffee-thanks.html`
- Its `pl_…` id is **`RZP_COFFEE_PAGE_ID`**.

Custom fields are matched by name: anything with `github` in it is the GitHub username, anything with `request`, `issue` or `link` is the request link.

### 4. The webhook

**Account & Settings → Webhooks → Add new webhook**:
- URL: **`https://api.thedevvy.com/api/licensing/razorpay/webhook`**
- Secret: a long random string → **`RAZORPAY_WEBHOOK_SECRET`** (e.g. `openssl rand -hex 32`).
- Active events: `payment.captured`, `order.paid`, `payment_link.paid`, `subscription.authenticated`, `subscription.activated`, `subscription.charged`, `subscription.pending`, `subscription.halted`, `subscription.cancelled`, `subscription.completed`, `subscription.paused`, `subscription.resumed`, `refund.processed`.

Test mode and live mode have separate webhooks and keys: set up both.

### 5. Settings on the server

On the VM, in **`/etc/devvy/license.env`** (mode 600, root only; never in the repository or `staging.env`), then re-run the deploy:

```bash
# Licence server
DEVVY_LICENSE_KEY_ID=k1
DEVVY_LICENSE_PRIVATE_KEY=...            # from scripts/license_keygen.py
DEVVY_LICENSE_ADMIN_TOKEN=...            # 24+ random characters, for the admin endpoints
DEVVY_PAYMENTS_SECRET=...                # 32+ random characters: encrypts keys until they are claimed
# Razorpay
RAZORPAY_KEY_ID=rzp_live_...
RAZORPAY_KEY_SECRET=...
RAZORPAY_WEBHOOK_SECRET=...
RZP_FOUNDER_PAGE_ID=pl_...               # several ids: comma-separated (e.g. a test-mode page too)
RZP_COFFEE_PAGE_ID=pl_...
RZP_PRO_PLAN_ID=plan_...
# Email (optional; without it keys are shown on the thank-you page only)
SMTP_HOST=smtp.example.com
SMTP_PORT=587                            # 465 = TLS from the start; otherwise STARTTLS
SMTP_USER=...
SMTP_PASSWORD=...
SMTP_FROM=Devvy Studio <admin@thedevvy.com>
```

Optional, with their defaults: `RZP_FOUNDER_SUPPORT_MONTHS=12`, `RZP_SUBSCRIPTION_GRACE_DAYS=3` (days after a period ends before an unpaid subscription lapses, while Razorpay retries the card), `RZP_SUBSCRIPTION_CYCLES=120`, `RZP_COFFEE_EMAIL=1` (thank-you email to coffee buyers), `DEVVY_CLAIM_WAIT_SECONDS=8` (how long a claim waits for the webhook), `DEVVY_LICENSE_CORS=https://thedevvy.com,https://www.thedevvy.com` (sites allowed to call `/claim`), `SMTP_REPLY_TO`, `SMTP_STARTTLS=1`.

If `DEVVY_PAYMENTS_SECRET` is not set, the encryption key is derived from the signing key; rotating the signing key would then make unclaimed keys unreadable on the thank-you page (they were still emailed).

### 6. Try it in test mode

1. Use test-mode keys, pages, plan and webhook. Pay the Founder page with a [test card](https://razorpay.com/docs/payments/payments/test-card-details/).
2. You land on `thanks.html` with the key. The email arrives. Activate the key in the desktop app.
3. `GET /api/licensing/admin/payments` (below) shows the payment as `founder / licensed`. If it shows `unknown / unmatched`, the page id did not reach the webhook: check the `sources` in its `detail`, set the id it shows, and resolve the payment (`POST /admin/payments/resolve`).
4. Refund it in the dashboard: the licence is revoked and the app drops the licence the next time it is online.
5. Subscribe through `/subscribe`, then cancel the subscription in the dashboard: the licence lapses at the end of the period.

## Prices

Charging USD needs international payments enabled. Without it, use INR on the page and the plan, e.g. Founder **₹8,299** (normally ₹24,999), Pro **₹449/month**, and say "billed in INR" next to the button. Card issuers convert for buyers outside India. The licence server never looks at amounts or currencies: what was bought is decided by the page or plan id.

## Endpoints

All under `https://api.thedevvy.com/api/licensing`.

| Method and path | Who | What |
|---|---|---|
| `POST /razorpay/webhook` | Razorpay | Checks `X-Razorpay-Signature` (HMAC-SHA256 of the raw body with the webhook secret, constant-time). Each event is handled once (`X-Razorpay-Event-Id`); each payment once (`payment.captured` and `order.paid` for the same payment do not issue twice). |
| `POST /claim` | thanks.html | Body: the `razorpay_*` query parameters (and `email` when there is no signature). Returns `{status: "ok", key, …}` once, then `{status: "claimed", key_hint, email_hint}`. `202 {status: "pending"}` if the payment is not known yet (the page retries); `401 {status: "email_required"}` without a signature; `400` for a bad signature. |
| `GET /subscribe` | website button | Creates a subscription for `RZP_PRO_PLAN_ID` and redirects (303) to Razorpay's hosted page. Limited to 10 per address per hour. |
| `GET /admin/payments?q=&status=` | you | Payments: product (`founder`, `coffee`, `pro_monthly`, `unknown`), status (`licensed`, `supporter`, `charged`, `unmatched`, `refunded`), buyer, licence id, ids found. |
| `GET /admin/supporters` | you | Coffee supporters: name, email, amount, GitHub username, request link. |
| `GET /admin/subscriptions` | you | Subscriptions: status, paid until, licence hint, expiry. |
| `POST /admin/payments/resolve` | you | `{payment_id, product: "founder" \| "coffee"}` handles an `unmatched` payment. |
| `GET /admin/licenses`, `POST /admin/revoke`, … | you | As before (`docs/licensing-mechanism.md`). |

Admin calls need `Authorization: Bearer $DEVVY_LICENSE_ADMIN_TOKEN`, e.g.
`curl -H "Authorization: Bearer $TOKEN" https://api.thedevvy.com/api/licensing/admin/payments`.

## How the claim is checked

Razorpay appends parameters to the redirect URL, and the page sends them on:
- **Payment Link**: `razorpay_payment_id`, `razorpay_payment_link_id`, `razorpay_payment_link_reference_id`, `razorpay_payment_link_status`, `razorpay_signature` = HMAC(`link_id|reference_id|status|payment_id`, key secret).
- **Checkout with an order** (what a Payment Page uses when it passes the payment on): `razorpay_payment_id`, `razorpay_order_id`, `razorpay_signature` = HMAC(`order_id|payment_id`, key secret).
- **Subscription checkout**: `razorpay_payment_id`, `razorpay_subscription_id`, `razorpay_signature` = HMAC(`payment_id|subscription_id`, key secret).
- **Only a payment id, no signature** (Razorpay does not document what a Payment Page appends): the page asks for the email address used to pay, and the key is shown only if it matches. Limited to 6 tries per payment per 10 minutes.

If the webhook has not arrived yet, the claim waits up to 8 seconds, then asks Razorpay's API for the payment (and its order or subscription) and handles it the same way the webhook would. If it still is not known, the page retries every 3 seconds for about half a minute, then says the key will come by email.

## Subscriptions and licence expiry

- `subscription.activated` / `subscription.charged` / `subscription.resumed`: the first one issues the licence (needs the buyer's email: from the payment, else from the Razorpay customer); every one sets `expires_at` = end of the paid period + grace days.
- `subscription.cancelled` / `halted` / `completed`: `expires_at` = end of the paid period, no grace.
- The licence server's `/refresh` answers `revoked: true, expired: true` once today is after `expires_at`, so the app drops the licence the next time it checks (at most once a day, when online) and shows "Your Pro subscription ended on …". A later charge extends `expires_at` and the next refresh restores Pro. Activation of a lapsed subscription licence is refused.
- One-time licences (Founder, admin-issued) have no `expires_at` and never lapse; their support date works as before.

## Refunds

`refund.processed` with the full amount refunded (`refund_status: full`, or `amount_refunded >= amount`) revokes the licence for that payment (Founder licence or the subscription's licence) and deletes an unclaimed key. Partial refunds change nothing. A refunded coffee is marked refunded.

## Limitations

- **What a Payment Page sends.** Razorpay does not document whether a Payment Page's webhook carries the page id (`pl_…`) or which parameters its redirect appends. The code looks for the id on the payment, its order and in their notes, and falls back to a `product` note; payments that match nothing are kept as `unmatched` (nothing issued) for you to resolve. Do the test-mode run above once to confirm.
- **Offline devices.** A lapsed subscription or a refund takes effect when the device next goes online (as for any revocation).
- **The old `/checkout/order` + `/checkout/verify` flow** (Razorpay Checkout on our own page, `DEVVY_PRO_PRICE_PAISE`) still works but nothing in the apps or the website uses it.
- **Lost keys.** After the key was shown, only its hint is stored. Look the buyer up (`/admin/licenses?q=email`), revoke the old licence and issue a new one (`/admin/issue`).
- **Customer-chosen amounts in USD** also need international payments enabled.
