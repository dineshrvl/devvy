# Design: sharing, publishing, Devvy Cloud and mobile apps

> **Update, 15 December 2026:** Pro is retired. Devvy is completely free, the MCP server included; AI
> and company features are Enterprise ("Talk to us"). Where this file says Pro, it is out of date:
> [plans.md](../plans.md) is the source of truth.

Status: **approved direction, not built** (December 2026). This document is the architecture; the
features are built in later changes. The exceptions are level 0 (link-only shares), which has
shipped (`app.thedevvy.com/open#d=...`, section 2), and the responsive public web layout (§7.4).
The native store apps remain separate.

Positioning, unchanged by anything here:

- **Local-first.** "Tools run on your computer and work offline. Your files and data never leave it."
- **The public server never stores readable user data.** Everything below that touches a Devvy
  server either stores nothing (level 0) or stores only ciphertext it has no key for (level 1).
- **Devvy Cloud is a separate, later, opt-in product** with its own terms, its own privacy policy and
  its own domain. It is the only place where Devvy would hold readable user data, and only for
  people who sign up for it.

Contents:

1. [Share levels at a glance](#1-share-levels-at-a-glance)
2. [L0: link-only shares](#2-l0-link-only-shares)
3. [L1: end-to-end encrypted links](#3-l1-end-to-end-encrypted-links)
4. [L2: publish to your own hosting](#4-l2-publish-to-your-own-hosting)
5. [L3: Devvy Cloud (later, opt-in)](#5-l3-devvy-cloud-later-opt-in)
6. [What each plan unlocks, and the entitlement changes](#6-what-each-plan-unlocks-and-the-entitlement-changes)
7. [Mobile apps (iOS and Android, paid)](#7-mobile-apps-ios-and-android-paid)
8. [Security, privacy and threat model](#8-security-privacy-and-threat-model)
9. [What the website may and may not claim](#9-what-the-website-may-and-may-not-claim)
10. [Phased plan and milestones](#10-phased-plan-and-milestones)
11. [Owner decisions still needed](#11-owner-decisions-still-needed)

---

## 1. Share levels at a glance

| Level | What it is | Where the data lives | What a Devvy server sees | Account | Plans |
|---|---|---|---|---|---|
| **L0** link-only share | The tool, mode and inputs packed into the URL fragment | Only inside the link | Nothing: the fragment is never sent to a server | None | Free and up |
| **L1** encrypted link | Larger payloads (files, workbooks, collections) encrypted in the browser; ciphertext uploaded with an expiry | Ciphertext on the share service for 1 to 30 days | Ciphertext, its size, expiry, a hash of the deletion token | None | Free (small, short), Pro and up (larger, longer) |
| **L2** publish to your own | Build a static site (docs, mock API, dashboard, form) and deploy it to the user's GitHub, Netlify, Vercel, Cloudflare, S3 or own server | The user's own hosting account | Nothing: Devvy's servers are not involved | The user's account at their host, kept in their keychain | Pro and up (export to a folder or zip stays free) |
| **L3** Devvy Cloud | Always-on hosted mock APIs, form collection, scheduled workflows, team spaces | Devvy Cloud, in a region the customer picks | Readable data, under separate terms | Devvy Cloud account | Team and Enterprise (later) |

The rule that keeps the positioning honest: **L0 to L2 never put readable user data on a Devvy
server.** L3 does, which is why it is a different product that people choose explicitly.

---

## 2. L0: link-only shares

Shipped: `studio/src/platform/shareLink.ts` (pack, unpack), `shareReceive.ts` (opening), `components/ShareDialog.tsx`.

- **Format:** `https://app.thedevvy.com/open#d=<payload>` where the payload is
  `base64url(deflate(JSON {v: 1, t: mode slug, i: text inputs, o: options}))` (short keys: every byte
  counts in a URL). The fragment is never sent in an
  HTTP request, so neither the static host nor Devvy's analytics sees it.
- **Size:** practical URL limits (chat apps, email clients, QR codes) put the useful ceiling at
  roughly 8 KB of link; anything larger is offered as Save as file for now (an L1 link once it exists), with the reason shown.
- **Opening:** the app decodes, shows a "Shared with you: review before running" banner, and fills
  the tool. Nothing runs on its own: a shared HTTP request, workflow or script is shown, not sent.
- **No secrets:** secret variables and `{{env.*}}` values are never included; the share dialog lists
  what is in the link before it is copied.
- **Cost to Devvy:** zero storage, zero moderation surface beyond the static page.

---

## 3. L1: end-to-end encrypted links

### 3.1 User flow

1. In any tool, Share → "Encrypted link" (or automatically when L0 would be too long).
2. The user picks an expiry (1, 7 or 30 days, capped by plan) and optionally "Delete after first
   open" (later).
3. The app shows the link, a QR code, and the deletion link. The deletion token is also kept in a
   local "My shares" list (local database, never synced through Devvy).
4. The recipient opens `https://app.thedevvy.com/s/<id>#k=<key>`; the page downloads the
   ciphertext, decrypts it in the browser and opens the tool with the review banner.

### 3.2 Cryptography (all in the client)

- Key: 256 random bits from `crypto.getRandomValues`, carried only in the URL fragment as
  `#k=<base64url>`.
- Payload: `deflate(CBOR or JSON {v, tool, mode, inputs, files[]})`, padded up to the next size
  bucket (4 KB, 64 KB, 1 MB, then 1 MB steps) so the stored size reveals little.
- Cipher: AES-256-GCM via WebCrypto, 96-bit random IV, additional authenticated data
  `"devvy-share-v1" || id || expires_at`, so a blob cannot be replayed under another id or expiry.
- Stored blob: `version (1 byte) || iv (12) || ciphertext+tag`.
- Optional password (Pro, later): the fragment key is combined with
  `PBKDF2-SHA256(password, salt, 600 000)` through HKDF; the salt travels in the blob header.
  A leaked link alone then does not open the share.
- The server never receives the key, the password, the plaintext size before padding, the tool
  name or the file names.

### 3.3 Share service

A small separate service, `share` in `deploy/staging/compose.yml`, at
`https://api.thedevvy.com/api/share/*`. Its own container, like the licence server, so a bug in the
tool backend cannot read share storage and vice versa.

| Endpoint | Does |
|---|---|
| `POST /api/share` | Body: the blob, `expires_days`, optional plan proof. Returns `{id, delete_token, expires_at}`. `id`: 128 random bits, base64url. |
| `GET /api/share/<id>` | Returns the blob with `Cache-Control: no-store`, or 404 / 410 (expired, deleted, blocked). Never `text/html`: always `application/octet-stream`, `X-Content-Type-Options: nosniff`, `Content-Disposition: attachment`. |
| `DELETE /api/share/<id>` | Header `X-Delete-Token`. The server compares `sha256(token)` with what it stored. |
| `POST /api/share/<id>/report` | Abuse report (§3.5). |

Stored per share: `id`, the blob (disk volume or an S3-compatible bucket with a lifecycle rule),
`size`, `created_at`, `expires_at`, `sha256(blob)` (for blocking), `sha256(delete_token)`, and the
plan tier the limits were checked against. **Not stored:** IP addresses, user agents, licence keys,
referrers. Access logs are off for this path (as for `mcp.thedevvy.com`); aggregate counters only
(shares created per day, bytes stored, reports). Expired blobs are deleted by a sweeper every hour
and by the bucket lifecycle rule as a backstop; the share volume is excluded from backups, so
"deleted" means deleted.

### 3.4 Limits per plan, without accounts

| | Free | Pro | Enterprise / Team |
|---|---|---|---|
| Largest encrypted link | 1 MB | 25 MB | 100 MB, or self-host the share service with their own limits |
| Longest expiry | 7 days | 30 days | 30 days (self-hosted: their choice) |
| New links per day | 20 per IP | 200 per licence | Contract |
| Password-protected links | | ✓ (later) | ✓ |

Numbers are a starting point, set in policy (§6) so they move without a release.

Proving the plan without an account: the app sends its existing signed activation token (Ed25519,
`backend/licensing/tokens.py`) in `X-Devvy-Licence`. The share service verifies it with the public
keys only (`public_keys.json`), checks the plan and expiry, and counts creations per licence id in a
memory-only rate limiter that resets daily. It does not store the licence id next to the share.
Later, blind tokens (Privacy Pass style) can remove even the transient link between a licence and a
share.

Rate limiting for Free uses the caller address from the one trusted helper (backlog item X20), held
in memory only.

### 3.5 Abuse, takedown and deletion

The service cannot see content, so moderation works on reports and hashes, and the design keeps the
service unattractive for abuse:

- **Unattractive by design:** small caps, short expiry, no listing, no search, no previews, and the
  blob is never served as a web page: the viewer decrypts it into a tool (text, JSON, a table, a
  PDF viewer). HTML-capable tools render shared content in a sandboxed iframe with an opaque origin,
  under a "Shared by someone else, not by Devvy" banner. That removes the phishing-page use case
  that sinks most paste services.
- **Report link:** every opened share has "Report this link". The form takes the id, a reason and,
  optionally, the full link with its key, so a reviewer can decrypt and look. Without the key the
  operator can still act on legal notices.
- **Takedown:** delete the blob and add `sha256(blob)` and the id to a block list. Re-uploads of the
  same blob are refused. Honest limit: encrypting the same file again produces a different blob, so
  hash blocking stops mirrors of one upload, not the content itself. This is stated in the policy.
- **Notice and action:** a published contact for legal notices (EU Digital Services Act, DMCA),
  response targets, and a yearly transparency count of reports and takedowns.
- **Creator deletion:** the deletion link (or "My shares" → Delete) removes the blob at once.
- **Emergency switch:** `DEVVY_SHARE_READONLY=1` stops new uploads without breaking existing links.

---

## 4. L2: publish to your own hosting

### 4.1 Principle

Devvy builds the artifact on the user's machine and uploads it straight from the user's machine to
the user's own hosting account. No Devvy server is in the path, and the credentials never leave the
keychain except to go to the host they belong to.

Publishing runs in the local engine (desktop app and VS Code), which avoids browser CORS limits and
keeps tokens out of web pages. The hosted web app can publish only while paired with the engine on
the same computer ("Use Devvy on this computer", `backend/pairing.py`). On mobile, publishing goes
through the paired desktop engine or, later, Devvy Cloud.

**Free stays complete:** every artifact can be built and saved as a folder or zip on Free. Pro adds
the one-click upload, saved targets, republish and the Publish workflow step. That keeps the rule
in `docs/plans.md`: never lock a tool; charge for automation and comfort.

### 4.2 Artifacts

| Artifact | Built from | Output |
|---|---|---|
| **Docs site** | A folder of Markdown, an OpenAPI file, or an API client collection | Static HTML with navigation, a search index (JSON, searched in the page), code samples, light and dark theme |
| **Static mock API** | A Mock API definition (`backend/mockapi`, the Mock API tool) | One JSON file per route and method, plus the host's routing file (`_redirects`, `vercel.json`, `_routes.json`, S3 index rules) and CORS headers. GET and fixed responses only; dynamic rules, state and latency simulation need the engine or Devvy Cloud, and the builder says which routes were dropped and why. |
| **Dashboard or report** | SheetVue workbooks, data tools, workflow outputs | One self-contained HTML page with charts and tables. Option: encrypt the page with a password (AES-GCM in the page, key from PBKDF2), for a private report on public hosting. |
| **Form** | A form builder (fields, validation) | A static page that posts to an endpoint the user owns: their API, a webhook, a Google Apps Script, a form backend they chose. Devvy never receives submissions. Optional honeypot field and the user's own captcha key. |

Every build writes `.devvy-publish.json` (artifact kind, source, file hashes, Devvy version) so a
republish uploads only what changed and the user can see what was published.

### 4.3 Targets

| Target | Credential (in the keychain) | How it uploads |
|---|---|---|
| **GitHub Pages** | Fine-grained token (Contents and Pages: write), or GitHub device-flow sign-in | Git Data API: blobs, a tree, a commit, then move the branch (`gh-pages` or a folder on `main`); enable Pages through the API on first publish. No git binary needed. |
| **GitHub Gist** | Token with the gist scope | Gist API, for single-page artifacts (a report, a form) |
| **Netlify** | Personal access token | File-digest deploy: send the SHA1 map, upload only the files Netlify asks for |
| **Vercel** | Token, optional team id | Upload files by SHA, then create a deployment of the static output |
| **Cloudflare Pages** | API token with Pages edit | Direct upload of assets, then a deployment (the flow wrangler uses; check the current API before building) |
| **S3-compatible** | Access key and secret; endpoint and region (AWS S3, Cloudflare R2, Backblaze B2, DigitalOcean Spaces, MinIO, Wasabi) | SigV4 `PUT` per changed object with the right `Content-Type`; optional website configuration; optional CloudFront invalidation later |
| **Own server (SSH/SFTP)** | SSH key or password, the host's fingerprint pinned on first use | The existing SSH layer (`ssh` workflow steps): upload to `releases/<time>/`, then switch a `current` symlink, so a failed upload never leaves a half-published site; keep the last 3 releases |

Credentials are ordinary **secret variables** (`studio/src/platform/secureStore.ts`: the engine's
keychain store, or VS Code SecretStorage). A publish target is a saved profile in the local
database: `{provider, site or repo, branch, path, secret: "{{env.NETLIFY_TOKEN}}"}`. Profiles can be
exported with collections; the secret value never is.

### 4.4 One-click republish and workflows

- Each artifact remembers its target. "Republish" rebuilds from the same source and uploads the
  difference; the toolbar shows the live URL and the time of the last publish.
- A local publish history (time, files changed, URL, outcome) per artifact; nothing about it is sent
  to Devvy.
- **Workflow step `publish`**, in a new "Publish" group in `studio/src/workflows/steps`: inputs are
  files (from a zip, output or tool step) or an artifact definition, and a target profile; outputs
  are the URL and the deployment id. With the existing schedules this gives "every morning, pull the
  API, rebuild the dashboard, publish it", all on the user's machine.
- The engine route is `/api/studio/publish/*`, listed under `pro.routes` (§6), so the backend refuses
  it without Pro just as it does `/studio/batch`.

---

## 5. L3: Devvy Cloud (later, opt-in)

A separate hosted product for the things that by nature need a server that is always on. Not built,
not promised on a date; the website marks it "coming soon".

- **Always-on mock APIs** at `<name>.devvy.app`, with the full Mock API rules (dynamic responses,
  state, latency, auth), request logs the owner can see and clear.
- **Forms that collect responses**, viewable and exportable (CSV, JSON), with webhooks to the
  customer's systems.
- **Scheduled workflows and webhooks**, running in an isolated runner per workspace (the same
  sandbox model as the public MCP runner: no ambient network except what the workflow declares).
- **Team spaces:** shared collections, variables, workflows and the org tool library, the hosted
  form of the Enterprise workspace server.
- **Region choice** at workspace creation (for example EU and US first), data kept in that region.
- **Delete anytime:** workspace and account deletion in the product, effective at once in the
  service and within 30 days in backups; full export before deleting.
- **SSO** (SAML, OIDC) and SCIM for Team and Enterprise; audit log.

Separation from the local-first product:

- Its own domain (`devvy.app`), its own terms and privacy policy, its own sign-up. Nothing in the
  desktop app, extension or web app talks to it until a user signs in to it.
- Its own infrastructure and logs, separate from the licence server, the share service and the
  public tool server. The public server's promise (no readable user data) is not weakened by Cloud,
  because Cloud is not the public server.
- Data in Cloud is readable by the service by necessity (it has to serve a mock response or show a
  form answer). It is encrypted at rest and in transit, but it is **not** end-to-end encrypted, and
  the website must say so.
- Self-hosting stays available to Enterprise: the same Cloud services in their own infrastructure.

---

## 6. What each plan unlocks, and the entitlement changes

### 6.1 Per level and plan

| | Free | Pro | Team (proposed) | Enterprise |
|---|---|---|---|---|
| All offline tools, unlimited | ✓ | ✓ | ✓ | ✓ |
| L0 share links (data in the link) | ✓ | ✓ | ✓ | ✓ |
| L1 encrypted links | Small (1 MB), up to 7 days | Larger (25 MB), up to 30 days, password option | As Pro | Larger (100 MB), or self-hosted share service |
| Build docs sites, mock API sites, dashboards, forms and save them as a folder or zip | ✓ | ✓ | ✓ | ✓ |
| L2 publish to your own GitHub, Netlify, Vercel, Cloudflare, S3 or server; saved targets; republish | | ✓ | ✓ | ✓ |
| Publish step in workflows, scheduled publishing | | ✓ | ✓ | ✓ |
| iPhone and Android apps | Web app in the phone's browser | ✓ | ✓ | ✓ (managed through MDM) |
| Early access (new tools, new levels first) | | ✓ | ✓ | ✓ |
| L3 Devvy Cloud: hosted mock APIs, forms, schedules, team spaces | | | ✓ | ✓ (hosted or self-hosted) |
| Admin controls: who may share and publish, which targets are allowed | | Device-level (tool access) | ✓ | ✓, signed company policy |
| SSO, SCIM, audit log | | | ✓ for Cloud | ✓ |

**Team does not exist today** (the website's "Get Devvy for your team" waitlist collects interest). `policy.json`, the app and the website have Free, Pro and
Enterprise. Recommendation: do not add Team until Devvy Cloud exists; until then, teams that want
these things are Enterprise early access, and the website says "Team and Enterprise" only next to
"coming soon" items.

### 6.2 Changes to `backend/licensing/policy.json` (when each level is built)

New `features` (the app checks them with `can(feature)`):

| Feature | Plan | Gate |
|---|---|---|
| `publish` | pro | One-click publish, saved targets, republish, the Publish step |
| `share-plus` | pro | Larger and longer encrypted links, password links |
| `mobile` | pro | The store apps beyond the free web layout (§7.4) |
| `share-admin` | enterprise | Company policy: allow or forbid L1 and L2, allowed targets, maximum expiry |

New `pro.routes`: `/studio/publish`. Nothing new under `enterprise.routes` for L0 to L2.

New `limits` block, read by the share service and the app, so caps move without a release:

```json
"limits": {
  "share": {
    "community":  { "max_mb": 1,   "max_days": 7,  "per_day": 20 },
    "pro":        { "max_mb": 25,  "max_days": 30, "per_day": 200 },
    "enterprise": { "max_mb": 100, "max_days": 30, "per_day": 1000 }
  }
}
```

The policy is already signed and overridable from the licence server
(`policy.py: accept_signed`), and `version` goes from 7 to 8 with these additions.

Code that changes with it: `DEFAULT_FEATURES` in `studio/src/platform/license.ts` (the offline
fallback list), `policy.py` `public_view()` to pass `limits` through, and the website comparison.

**If Team is added later**, it is a real plan with a rank, and the ranks are hard-coded in three
places that must change together: `PLAN_RANK` in `backend/licensing/policy.py`, `RANK`, `Plan` and
`planOf` in `studio/src/platform/license.ts`, and `plans` in `policy.json` (Team 2, Enterprise 3);
plus the licence server's key issuance and `website/src/config.ts` `PRICING`. Devvy Cloud
entitlements themselves belong to the Cloud account (its own billing), not to the desktop licence.

Note: `docs/plans.md` says Pro and Enterprise code lives in `ee/` folders; there are none in the
repository today. New paid code (publish targets, share-plus) should start that convention:
`studio/src/ee/publish/`, `backend/ee/publish/`, under `LICENSE-COMMERCIAL.md`.

---

## 7. Mobile apps (iOS and Android, paid)

### 7.1 Approach: Tauri 2 mobile from the same studio code

The desktop app is Tauri 2 (`studio/src-tauri`, tauri 2.8). Tauri 2 builds iOS and Android from the
same project, so the phone apps reuse the React studio build and the Rust shell. This replaces the
Capacitor plan in `docs/plans.md` ("Next phase: mobile"); the phone layout and PWA steps from that
plan still come first and carry over.

Work in the shell:

- `lib.rs`: `#[cfg_attr(mobile, tauri::mobile_entry_point)]` on the run function; `tray.rs` and the
  engine sidecar (`engine.rs`) behind `#[cfg(desktop)]`, since phones have no tray and cannot run the
  Python engine.
- Plugins: `fs` and `dialog` support mobile; `persisted-scope` and the tray do not and stay desktop
  only. Add `tauri-plugin-http` so the API client sends requests natively (no CORS, no Devvy proxy),
  `tauri-plugin-barcode-scanner` for pairing QR codes, and a share-sheet plugin so files shared from
  other apps open in a tool.
- WebView limits to design for: WKWebView memory on large PDFs and images, no SharedArrayBuffer
  unless the custom protocol sends COOP/COEP headers (set them), file access only through the
  document picker and share sheet.
- iOS: tool packs (§7.6) deliver data, not new code; new tool code ships with app updates.

### 7.2 Which tools run on the phone

Counted from the real registry (`node website/scripts/tools.mjs`, which reads
`studio/src/core/registry.ts`; 9 December 2026):

| | Entries (screens and modes, aliases excluded) | Screens |
|---|---|---|
| Total | 819 | 193 |
| **Run on the device** (client-side: no engine needed) | **788 (96%)** | **183** |
| of which use the engine when one is there, with an in-browser path otherwise | 134 | |
| Need the engine (heavy tools) | 26 | 5 |
| Desktop only (local OS access: Docker UI, shell executor, Google Sheets link, cloud files, S3 visualizer) | 5 | 5 |

(The website's tool list counts 981 entries because it also counts the 162 aliases; of those 981,
937 are browser tools, 32 heavy and 12 desktop-only.)

So 788 of 819 tools and modes run fully on a phone. The 26 heavy ones are media (12: video join,
frames, watermark, reframe, captions, audio tempo and pitch...), PDF (12: OCR, certificate signing
and verification, protect and unlock...), Office (3) and one data/devops tool. Expect some of the
788 to be slow on large inputs on phones (big PDFs, large images, big spreadsheets); the app warns
above a size and suggests the desktop.

### 7.3 Heavy tools on a phone

1. **Pair with your own desktop (first).** Extend the existing pairing (`backend/pairing.py`, today
   localhost-only on ports 47700-47702 with origin-bound tokens) with "Allow my phone": the desktop
   app shows a QR code holding the engine's LAN address, a one-time pairing secret and the
   fingerprint of a self-signed TLS certificate the engine creates. The phone pins the fingerprint,
   exchanges the secret for a device token, and sends heavy jobs to the desktop over TLS on the local
   network. Off by default, revocable in Settings → Paired devices, and only on the LAN.
2. **Devvy Cloud (later, opt-in):** heavy tools on Cloud runners for people who choose it, under
   Cloud's terms, or a relay to the user's desktop that carries only end-to-end encrypted traffic.
3. Without either, the tool says what it needs and offers the desktop app.

### 7.4 What is paid

The free web app at `app.thedevvy.com` automatically uses the phone layout on small screens and touch
devices in landscape; it retains the full web catalogue and the usual hosted/desktop gates. The
curated, installable phone edition is separate (`docs/guide/mobile.md`). The store apps (native file
handling, share sheet, offline, camera scan to PDF with on-device OCR later, pairing) are described
here as a Pro feature (`mobile`); the current free plan is in `docs/plans.md`. Options for first open:
a free download with a read-only or time-limited trial, then Pro through the store or an existing
licence key.

### 7.5 Store billing mapped to the same licence server

- **iOS:** StoreKit 2 auto-renewable subscription (Pro monthly; nearest price point $4.99). The app
  sends the signed transaction (JWS) to `POST /api/licensing/store/apple`; the licence server
  verifies it against Apple's certificates and the App Store Server API, then issues the same Pro
  licence token as a Razorpay purchase (plan `pro`, device limit from policy). App Store Server
  Notifications v2 extend or lapse it, as Razorpay subscription webhooks do today
  (`backend/licensing/payments.py`).
- **Android:** Play Billing subscription; the app sends the purchase token to
  `POST /api/licensing/store/google`; the server verifies it with the Play Developer API and
  acknowledges it; Real-time Developer Notifications (Pub/Sub) handle renewals and cancellations.
- **Existing licences:** a Pro key bought on the website can be activated in the app (allowed for
  multiplatform services when in-app purchase is also offered). Link-outs to web checkout follow
  each store's current rules per country; check before launch, they changed in 2025.
- **Founder licence** (one-time) is sold on the website only, at first.
- **Commission:** Apple App Store Small Business Program, 15% for developers under $1M proceeds a
  year (enrolment required). Google Play: 15% on the first $1M of earnings each year (enrolment
  through the developer account), and 15% on subscriptions. Price shown in the app is the store's.

### 7.6 Accounts, costs and review

| Need | Detail |
|---|---|
| Apple Developer Program | $99 a year. As an organisation it needs a D-U-N-S number; also a Mac (or macOS CI runners) for Xcode builds and signing |
| Google Play Console | $25 once. A new personal account must run a closed test with at least 12 testers for 14 days before production; an organisation account needs a D-U-N-S number |
| EU trader status | Both stores require it for EU distribution; the trader's address and contact are shown publicly |
| Privacy labels / Data safety | Declare what is collected: with no accounts, likely only purchase records (store transaction id, not linked to identity) and crash data if crash reporting is added. Tool content: not collected |
| Account deletion | Apple guideline 5.1.1(v) and Google Play require in-app (and, for Google, web) account deletion **if the app lets people create an account**. L0 to L2 have no accounts, so nothing is needed; Devvy Cloud sign-in in the app brings this requirement with it |
| Export compliance | The app uses standard encryption (HTTPS, AES-GCM for shares); declare it (`ITSAppUsesNonExemptEncryption` and the annual self-classification as needed) |
| Downloaded code | Apple 2.5.2: no new executable code after review, so on iOS tool packs carry data and catalogue updates only; new tools arrive with app updates. User tools that need Python or shell are desktop-only anyway |
| Privacy policy | The existing policy plus a mobile section (pairing, store purchases, what never leaves the phone) |

---

## 8. Security, privacy and threat model

### 8.1 Assets

User files and inputs; secret variables and publish credentials; share keys and deletion tokens;
the licence signing key (licence server only); the share service's stored ciphertext; Devvy Cloud
customer data (L3 only).

### 8.2 Threats and answers

| Threat | Answer |
|---|---|
| Devvy server compromised (share service) | It holds only padded ciphertext, sizes and expiries. Keys live in links that never reach it. Old shares expire within 30 days. |
| Devvy operator curious or compelled | Same: nothing readable to hand over for L0 to L2. The service can be compelled to stop serving a link or to start logging IPs going forward; the policy says so. |
| Link leaked (forwarded, pasted in a public channel, browser history, a link-preview bot) | Anyone with the full link can read it: that is the model, and the share dialog says it. Mitigations: short expiries, delete link, password option (Pro), "delete after first open" (later). Link previews fetch only the path, never the fragment, so they get ciphertext at most. |
| Malicious page served from the share origin (XSS, phishing) | Shares are never served as HTML; the viewer is the app, which decrypts into tools; HTML-capable tools use a sandboxed opaque-origin iframe; strict CSP on `app.thedevvy.com`. |
| A share that is an exploit for a tool parser | Shared inputs go through the same parsers as local files; they are not run automatically; shared workflows, HTTP requests and scripts are shown for review before anything runs. |
| Abuse: illegal content, malware distribution | Caps, expiry, no listing, reports, hash blocks, legal notice process (§3.5). The limit of hash blocking is documented. |
| Storage exhaustion and cost attacks | Per-IP and per-licence limits, size caps, a global quota with the read-only switch. |
| Publish credentials stolen | Kept in the OS keychain through the existing secret store; sent only to the host they belong to; never in exports, workflows or shares; fine-grained tokens recommended in the setup dialog. |
| Publishing the wrong thing (secrets in a published site) | The builder scans output for `{{env.*}}` values and common key patterns before upload and lists every file; dashboards can be password-encrypted. |
| Phone pairing hijacked on a hostile Wi-Fi | One-time secret in a QR code, pinned TLS fingerprint, explicit approval on the desktop, LAN-only, revocable. |
| Fake store receipts | Verified server-side with Apple and Google; the licence is issued only after verification. |
| Devvy Cloud breach (L3) | Separate infrastructure and keys from everything else; encryption at rest; region isolation; customer deletion; incident notification under the Cloud terms. |

### 8.3 Privacy notes for the policy page

When L1 ships, `website/public/privacy.html` gets a "Encrypted links" section: what is stored
(ciphertext, size, expiry, a hash of the deletion token), for how long, that IPs are used in memory
for rate limits and not stored, and how reports and legal requests are handled. When store apps
ship, a "Mobile apps" section. Devvy Cloud gets its own policy.

---

## 9. What the website may and may not claim

**May claim (when the feature has shipped; until then only as "coming soon"):**

- "Tools run on your computer and work offline. Your files and data never leave it." (true for
  every tool use; sharing and publishing are actions the user takes explicitly)
- "Share links carry the data inside the link; nothing is stored on our servers." (L0)
- "Encrypted links: encrypted on your device; the key stays in the link; we store only data we
  cannot read, and delete it when the link expires." (L1)
- "Publish to your own GitHub, Netlify, Vercel, Cloudflare, S3 or server, straight from your
  computer; Devvy's servers are not involved." (L2)
- "Devvy Cloud is optional and separate: nothing goes there unless you sign up." (L3)

**May not claim:**

- That any of these exist before they ship. Every one is "coming soon" on the site today.
- "Nothing is ever stored on our servers" once L1 ships. The current line "Nothing you work on is
  kept on our servers" (Pricing page) must become "Nothing readable is kept on our servers: encrypted
  links store only data we cannot read" at that point.
- That anonymous usage counts are "the only optional network use" once sharing or publishing ships.
  The current wording (FAQ "Does it work offline?" and "Does Devvy send anything from my
  computer?", the Features privacy panel, the comparison row, `docs/privacy.md`) must then add:
  "and what you choose to share or publish, when you press Share or Publish".
- "Anonymous": the share service sees IP addresses in transit.
- "Zero-knowledge" or "end-to-end encrypted" for Devvy Cloud, or "the server cannot read" for
  anything in L3.
- "Secure even if the link leaks": a full link opens the share.
- That hash blocking prevents re-sharing of illegal content in general.
- That the mobile apps run every tool: say "most tools on the phone; heavy tools through your
  desktop", with the counted numbers (§7.2).
- Store availability, prices in the stores or dates, until the listings are live.

---

## 10. Phased plan and milestones

| Phase | Scope | Done when |
|---|---|---|
| **P0** (in progress) | L0 link-only shares | `open#d=` opens tools with the review banner; no network request carries the payload (checked in a test) |
| **P1** | Website "coming soon" copy and pricing rows (this change); policy v8 with `publish`, `share-plus`, `mobile`, `limits` (no gates active until the features exist) | Site builds; claims reviewed against §9 |
| **P2** | L1 encrypted links: client crypto, share service container, sweeper, report and block list, privacy policy section | Crypto test vectors; server never logs or stores IPs (test); expiry deletion test; abuse runbook written |
| **P3** | L2 builders (docs site, static mock API, dashboard, form) free as folder or zip; Pro targets GitHub Pages, Netlify, S3-compatible, SSH first; then Vercel, Cloudflare Pages, Gist | Publish and republish against each provider's test account in CI (nightly, secrets in CI only); secret scan before upload |
| **P4** | Workflow Publish step and scheduled publishing | Template "API to dashboard to Netlify every morning" |
| **P5** | Mobile: phone layout and PWA (from `docs/plans.md`), then Tauri 2 Android build (internal test track, the 12-tester closed test), then iOS (TestFlight) | 788 client-side tools pass the headless test suite in the mobile WebViews; store review passed |
| **P6** | Mobile store billing (StoreKit 2, Play Billing) on the licence server; LAN pairing with the desktop engine | Receipt verification tests; a purchase on either store activates Pro on the phone and the desktop with one key |
| **P7** | Devvy Cloud private beta: hosted mock APIs and forms, one region, own terms, account deletion | Separate infrastructure, security review, DPA template, deletion tested |
| **P8** | Cloud: scheduled workflows and webhooks, team spaces, SSO and SCIM, second region; decide on a Team plan | Enterprise pilot customers on Cloud or self-hosted |

---

## 11. Owner decisions still needed

- Whether a **Team** plan is added (and its price) when Devvy Cloud starts, or Cloud stays
  Enterprise-only at first.
- The L1 caps in §3.4 (1 MB / 7 days Free, 25 MB / 30 days Pro).
- The Devvy Cloud domain (`devvy.app` is assumed: check it is registered) and first regions.
- Store pricing ($4.99 a month is the nearest store price to $5) and whether the Founder licence is
  offered in the stores.
- Apple and Google developer accounts as an organisation (D-U-N-S) or a person.
- Contact for legal notices on the share service.
