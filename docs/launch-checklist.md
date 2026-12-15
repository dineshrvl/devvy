# Launch checklist: the first audience

> **Update, 15 December 2026:** Pro is retired. Devvy is completely free, the MCP server included; AI
> and company features are Enterprise ("Talk to us"). Where this file says Pro, it is out of date:
> [plans.md](plans.md) is the source of truth.

Status as of 8 December 2026. **Owner** marks what only you can do.

## Your to-do list (Owner), in order

1. **Razorpay: Pro monthly subscription ($5 a month).**
   - Dashboard → **Subscriptions**: turn it on if asked. For USD, International Payments must be on;
     otherwise make the plan in ₹.
   - Subscriptions → Plans → **Create plan**: name *Devvy Studio Pro (monthly)*, billing every
     **1 month**, amount **$5**. Copy the plan id (`plan_...`).
   - Account & Settings → **Webhooks**: the webhook for
     `https://api.thedevvy.com/api/licensing/razorpay/webhook` must have every `subscription.*`
     event ticked, as well as `payment.captured`, `order.paid`, `payment_link.paid` and `refund.processed`.
   - Details: [payments.md](payments.md), section "Pro monthly: a Subscription plan".
2. **Email (SMTP) for licence keys.** Subscribers get their key only by email (Razorpay's subscription
   page does not return to the website), and every buyer gets a copy.
   - Make a mailbox such as admin@thedevvy.com (Zoho Mail, Google Workspace, Brevo...) and an app
     password.
   - You need: SMTP host, port (465 or 587), user, password, and the From name
     (`Devvy Studio <admin@thedevvy.com>`).
3. **Put them on the server.** On the VM, in the repository folder:
   `sudo bash deploy/staging/setup-license.sh` (it asks for the plan id and the SMTP details, typing
   hidden; values already saved are kept). Then GitHub → Actions → **Staging** → Run workflow.
   **Tell me**: I check `https://api.thedevvy.com/api/licensing/subscribe` reaches Razorpay, buy one
   test month with you, and switch the website's $5 button from "Get notified" to "Get Pro".
4. **macOS build on your Mac.** `deploy/build/build-mac.sh` (10–20 minutes the first time; it installs
   Python, Node and Rust if missing). It builds for the Mac you run it on:
   - Apple Silicon Mac → `out/Devvy-Studio_aarch64.dmg`;
   - Intel Mac → `out/Devvy-Studio_x64.dmg` (an Intel build needs an Intel Mac, or ask me for the
     cross-build flags);
   - plus `out/devvy-engine-<version>-macos-<arch>.zip`, which the VS Code extension uses on Macs.
   - Attach them to the latest release: GitHub → Releases → latest → Edit → drag the files in →
     Update release. **Tell me**: I switch the website's macOS entry from "Coming soon" to the
     download, and add the engine zip to the extension's manifest.
   - Unsigned: the first open needs right-click → Open (see [testing-desktop.md](testing-desktop.md)).
5. **Open VSX (Cursor, Windsurf, VSCodium).** Wait for the namespace claim you filed at (done: published 2.0.263420311)
   github.com/EclipseFdn/open-vsx.org to be approved. **Tell me**: I mark it listed on the website and
   Cursor users get updates automatically. Until then, install the .vsix by hand.
6. **Search engines.** Add thedevvy.com to Google Search Console and Bing Webmaster Tools (DNS TXT
   record), then submit `https://thedevvy.com/sitemap.xml`.
7. **Privacy and terms pages.** Add your legal name and address if you trade as a company.
8. **Test the latest .vsix in Cursor** and the website; send screenshots of anything odd.

## Ready now

- **Web app** (app.thedevvy.com): 1,000+ browser tools, no signup, nothing uploaded.
  - Every tool is free (Free is unlimited, for life); only Pro features (batch and automation, AI
    authoring, sync, split view) say "Pro", and most of them are still "coming soon".
  - Desktop-only tools say "free in the desktop app".
- **Website** (thedevvy.com):
  - features, the full tool list with filters, and pricing with who each licence is for;
  - the Enterprise page, Request a tool, the FAQ and downloads;
  - privacy and terms pages.
- **Desktop app** (Windows, Linux; macOS from `deploy/build/build-mac.sh`):
  - starts its engine by itself, restarts it after a crash and stops it on quit;
  - desktop-only tools are free there.
- **VS Code extension:**
  - every browser tool, run on a selection;
  - opens spreadsheets, PDFs and Office files;
  - sets up the engine in one click, or uses the desktop app's.
- **Licences:** Free, Pro and Enterprise plans, signed keys, upgrade prompts in every app, tool
  packs, and Request a tool.
- **Security:**
  - the local engine answers only the Devvy apps (key and Host check);
  - the public server serves only file tools, with limits.

## Tomorrow: your test (Owner)

1. Follow [testing-desktop.md](testing-desktop.md) on Windows: download from thedevvy.com →
   Download.
2. Run the same test on your Mac. First build the .dmg there with `deploy/build/build-mac.sh`.
3. Install the extension from the release's `devvy.vsix`: in VS Code, Extensions → … → Install from
   VSIX.
4. Write down anything confusing. First impressions are what the first audience sees.

## Before inviting the first audience

| # | Item | Who | Notes |
|---|---|---|---|
| 1 | Fix what tomorrow's test finds | Me | Send screenshots and notes |
| 2 | GitHub billing lock | **Owner** | Optional now: you build the macOS files on your Mac (to-do 4). Billing would let CI build them every night |
| 3 | Payments | **Owner** | Founder licence ($99) and the coffee page are live. Pro monthly: to-dos 1–3 above |
| 4 | Contact email that works: admin@thedevvy.com | **Owner** | Used by Request a tool, privacy, terms and Enterprise; the same mailbox can send licence keys (to-do 2) |
| 5 | Buy me a coffee page name | **Owner** | Placeholder `buymeacoffee.com/devvy` today |
| 6 | Decide: free online trial of heavy tools (keep or remove) | **Owner** | It shows only if accounts are switched on; today it is off |
| 7 | Decide: MCP free locally, or Enterprise only | **Owner** | Plan today: Enterprise only |
| 8 | Read the privacy and terms pages | **Owner** | Add your legal name and address if you trade as a company. The refund period is 14 days |

The first audience can start without 3–7 if they get free use or free Pro keys.

## Soon after (first weeks)

| # | Item | Who | Notes |
|---|---|---|---|
| 9 | Google, Microsoft and Dropbox sign-in apps | **Owner**, then me | You register the apps (the privacy page URL is ready: thedevvy.com/privacy.html); I wire in the IDs. Until then, Cloud files and Sheets sync can't sign in |
| 10 | Code signing | **Owner**, then me | Windows certificate (about $70–300/year) removes SmartScreen. Apple Developer ID ($99/year) removes the Gatekeeper warning and allows notarisation |
| 11 | Publish the extension to the VS Code Marketplace and Open VSX | Done | Live on both: the Marketplace and Open VSX (namespace Devvy), from 2.0.263420311 |
| 12 | Engine extras on first use: ffmpeg, Tesseract, LibreOffice, background-removal model | Me | Today the media, OCR and Office tools need these installed separately |
| 13 | macOS builds in CI | Me, once 2 is done | Today the .dmg is built on your Mac |
| 14 | Auto-update of the desktop app (signed updates) | Me | Today the app shows "update available" with a link |
| 15 | Private repo split (licence server, payments, business docs) | Me, with your OK | Do it before payments go live |
| 16 | Pro features marked "coming soon": batch and watch folders, AI tool authoring, device sync, split view | Me | Ship one by one; each one is a reason to upgrade |
| 17 | Mobile: the web app as an installable phone app (PWA) | Me | Next phase |
| 18 | Enterprise: workspace server, org tool library, governance, SSO, audit, MCP | Me | After the first paying Pro users |

## Inviting the first audience

- Short pitches are in [docs/marketing/outreach.md](marketing/outreach.md); launch posts are in
  `docs/marketing/launch-posts.md`.
- Start with 10–20 people you know, then creators.
- Ask each of them three things: what they tried first, what confused them, and what they would
  pay for.
- Log requests through Request a tool; that tells us what to build next.
