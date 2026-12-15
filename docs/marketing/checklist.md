# Launch checklist

> **Update, 15 December 2026:** Pro is retired. Devvy is completely free, the MCP server included; AI
> and company features are Enterprise ("Talk to us"). Where this file says Pro, it is out of date:
> [plans.md](../plans.md) is the source of truth.

In order. Each step lists who or what it blocks. Placeholders in the code are marked `PLACEHOLDER`
in `website/src/config.ts`; the owner inputs below come from `docs/plans.md` ("Owner inputs still
needed"), `PROGRESS.md` and `docs/cloud-connections.md`.

Do not post anywhere until section 4 ("Go / no-go") is all ticked.

---

## 1. Decisions and placeholders the owner must fill

| # | What | Where it goes | Blocks |
|---|---|---|---|
| 1.1 | **One-time Pro price** (plans.md suggests $49–79 with a year of updates) | `PRICING.plans[1].oneTime.price` in `website/src/config.ts`; `[ONE-TIME PRICE]` in `docs/marketing/*.md` | pricing page, all posts |
| 1.2 | **Payment provider.** plans.md suggests Paddle or Lemon Squeezy (they handle worldwide sales tax). The backend has a **Razorpay** integration (`backend/services/razorpay_service.py`, INR orders) that is untested. Decide which one; if Razorpay, create the account, complete KYC, set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, and confirm how foreign sales tax/VAT is handled | checkout | Pro sales |
| 1.3 | **Pro checkout links** (monthly and one-time) | `PRICING.plans[1].cta.href` (currently `#download`) | "Get Pro" everywhere, `devvy.getPro` lands on `#pricing` |
| 1.4 | **Licence signing key**: run `backend/scripts/license_keygen.py`, remove the `dev` key from `backend/licensing/public_keys.json` | backend | issuing Pro keys |
| 1.5 | **Buy me a coffee page name** | `SPONSOR.buyMeACoffee` (currently `https://buymeacoffee.com/devvy`, unclaimed until created) | footer, pricing |
| 1.6 | **GitHub Sponsors** enabled for the account, or remove the link | `SPONSOR.githubSponsors` | pricing |
| 1.7 | **Enterprise contact**: email that is actually read, and optional booking link | `ENTERPRISE.email`, `ENTERPRISE.bookingUrl` | Enterprise section |
| 1.8 | **Support / request mailbox** `admin@thedevvy.com` exists and is monitored (or change `SITE.email`) | `SITE.email`, `REQUESTS.email` | Request a tool (it is a `mailto:`) |
| 1.9 | **Public roadmap**: GitHub Discussions enabled with an "Ideas" category | `REQUESTS.roadmap` | Request a tool, extension README |
| 1.10 | **Legal entity name** in licence files; lawyer review of `LICENSE-COMMERCIAL.md` and `CLA.md` | repo root | going public |
| 1.11 | **Pro scope moved into `ee/` folders before the code is public.** AGPL is irrevocable for anything pushed publicly | repo | going public |
| 1.12 | Whether cloud connections are Free or Pro (free today; see `docs/cloud-connections.md` step 6) | `backend/licensing/policy.json` | copy about cloud sync |
| 1.13 | Hosted web app and heavy tools: plans.md says heavy tools on the web point to desktop / VS Code with Pro; `studio/src/platform/hosted.ts` offers a free account (Supabase) and a hosted backend for them. Pick one and make the copy match | studio hosted build, site copy | privacy claims |
| 1.14 | Release version and download asset URLs (`DOWNLOADS.version`, each `href`, `extension.vsix`) | `website/src/config.ts` | Download section |
| 1.15 | Confirm the app and site have no analytics or telemetry (or disclose what there is) | privacy copy, r/selfhosted post | privacy claims |

---

## 2. Accounts to create (start early; several need review time)

| Account | Notes | Lead time |
|---|---|---|
| **GitHub**: repo public, description and topics from `listings.md`, social preview image, Discussions on | after 1.10, 1.11 | hours |
| **Visual Studio Marketplace publisher** `devvy` | Sign in at marketplace.visualstudio.com/manage with a Microsoft account, create publisher id `devvy` (must match `publisher` in `extension/package.json`), create an Azure DevOps personal access token with Marketplace "Manage" scope for `vsce`. Consider domain verification of thedevvy.com for the verified badge | 1 day (verification longer) |
| **Open VSX** namespace `devvy` | Eclipse Foundation account, sign the Open VSX Publisher Agreement, link GitHub, create an access token, `ovsx create-namespace devvy`; request namespace ownership verification | days |
| **Microsoft Partner Center** (Microsoft Store) | Individual developer account (one-time fee), reserve the name "Devvy Studio". Check Store policy for apps that sell licences outside the Store before submitting | days to weeks |
| **Apple Developer Program** | needed to sign and notarise the macOS app; Homebrew casks need notarised apps | 1–2 days |
| **Windows code-signing certificate** | avoids SmartScreen warnings on the installer | days to weeks |
| **Flathub** | GitHub account; submission is a PR to `flathub/flathub` with a manifest that builds from source | weeks of review |
| **Homebrew cask** | PR to `Homebrew/homebrew-cask` after a notarised .dmg is on a stable URL; Homebrew has notability requirements (stars/usage), so this may wait until after launch | after launch |
| **Google Cloud project** | OAuth "Desktop app" client, picker API key and app ID, publish consent screen, brand verification (`docs/cloud-connections.md`) | 1–6 weeks for verification |
| **Microsoft Entra app registration** | public client ID; publisher verification if business users are expected | days |
| **Dropbox app** | app key; apply for production status | days |
| **Payment provider** | see 1.2 | days (KYC) |
| **Buy me a coffee** | see 1.5 | minutes |
| **Google Search Console** and **Bing Webmaster Tools** | verify thedevvy.com by DNS; submit `sitemap.xml` once tool pages ship | minutes |
| **Product Hunt** | maker account (personal, not a brand account); fill profile; optionally line up a hunter | create 1+ week before |
| **Hacker News** | use a real personal account with some comment history | existing |
| **Reddit** | personal account with history in r/webdev, r/vscode, r/selfhosted | weeks of genuine participation |
| **X / Twitter**, **LinkedIn** | personal accounts; optional @devvy handle on X | minutes |
| **Supabase** (only if 1.13 keeps hosted accounts) | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | hours |

---

## 3. Assets to make (with sizes)

There is no screenshot, GIF, video or Open Graph image in the repo yet. Make them from the real app,
in the dark theme (the default), with realistic but fake data (no real tokens or customer data).

| Asset | Size / format | Used by |
|---|---|---|
| **Hero screenshot**: workbench with several tabs, sidebar, palette open | 2560x1600 PNG master; export down | site, PH, X, blog |
| **Open Graph / social card** | 1200x630 PNG (under 1 MB). The site sets `twitter:card summary_large_image` but has **no `og:image`**; add one | thedevvy.com, every link share |
| Per-category OG images (for tool pages) | 1200x630 PNG, 17 images, or one template | `seo-tool-pages.md` |
| **GitHub social preview** | 1280x640 PNG | repo settings |
| **Product Hunt thumbnail** | 240x240 PNG or GIF (under 3 MB) | PH |
| **Product Hunt gallery**: 5 images matching the captions in `launch-posts.md` | 1270x760 PNG each | PH |
| **Demo video** (optional, recommended) | 60–90 s, 1920x1080, no music needed; upload to YouTube | PH, site, blog |
| **Extension GIFs**: run on selection; Excel file in SheetVue; PDF Studio | 1280 px wide max, under 5 MB each, GIF or animated WebP; hosted at an HTTPS URL (README images must be absolute HTTPS URLs or from the public repo) | `extension/README.md` (placeholder comment at the top) |
| Extension icon | 128x128 PNG. **Exists**: `extension/media/icon.png` | Marketplace, Open VSX |
| Marketplace gallery banner colour | `#0A0B0D`, dark (see `listings.md`) | Marketplace |
| **Microsoft Store**: screenshots | at least 1, up to 10; 1920x1080 or 1366x768 PNG | Store |
| Microsoft Store: logos | 300x300 (1:1) store logo PNG; optional 1920x1080 hero art. Tauri icons in `studio/src-tauri/icons/` cover the package tiles | Store |
| **Flathub** | icon: SVG or PNG at least 128x128 (256x256 recommended); screenshots 16:9 PNG at stable URLs, listed in the metainfo | Flathub |
| X profile and header | 400x400 and 1500x500 | X |
| LinkedIn post image | 1200x627 PNG | LinkedIn |
| Blog post header | 1200x630 (reuse the OG card) | blog |

---

## 4. Go / no-go (the product must be ready)

From `PROGRESS.md`. Every item must be done or consciously accepted and mentioned as a known rough
edge in the Show HN comment.

- [ ] Browser walkthrough of the risky screens: SheetVue formulas (Luckysheet patches), Workflows
      canvas, PDF Studio tools, image codec workers, WebCodecs video.
- [ ] Hosted app deployed at app.thedevvy.com, site at thedevvy.com, `?tool=<slug>` deep links work.
- [ ] Desktop builds for Windows, macOS (Apple Silicon and Intel) and Linux (AppImage, .deb)
      attached to a GitHub release; checksums published; signing done or the warning documented.
- [ ] The release has update.json, and `releases/latest.json` on the site shows its version (both are automatic: deploy/build/publish.py, backend/releases_feed.py).
- [ ] Extension packaged (`npm run package`), `npm run test:vscode` passes, installed by hand in VS
      Code and Cursor from the .vsix.
- [ ] Pro purchase tested end to end: pay, receive key, activate, heavy tool runs, `devvy.backendStatus`
      shows "Pro".
- [ ] Cloud connections tried with real Google, Microsoft and Dropbox accounts
      (`docs/cloud-connections.md`, "Before launch" step 5), **or** cloud sync left out of launch copy.
- [ ] Root `README.md` updated (it still says "700+ tools in one desktop app" and "not had its first
      release yet").
- [ ] All placeholders in section 1 filled; `grep -rn PLACEHOLDER website/src` reviewed.
- [ ] Short self-hosting guide in the repo (needed only for the r/selfhosted post).

---

## 5. Order of release and posting

Times are suggestions. Post on Tuesday to Thursday; avoid US holidays and big tech launch days.

**T-14 to T-7 days**
1. Make the repo public (after 1.10 and 1.11). Set description, topics, social preview.
2. Publish the extension to the **VS Code Marketplace** and **Open VSX** (same .vsix). Replace the
   placeholder links in `website/src/config.ts` with the real listing URLs.
3. Submit to the **Microsoft Store** and open the **Flathub** PR (both take review time; launch does
   not wait for them).
4. Create the Product Hunt draft (name, tagline, description, gallery, first comment) and schedule it.

**T-3 to T-1**
5. Deploy the final site and app. Publish the GitHub release with desktop builds.
6. Publish the launch blog post (draft in `launch-posts.md`) on the site or a blog, so posts can link
   to it.
7. Verify Search Console and Bing; submit the sitemap if tool pages are live.
8. Dry run: open every link in every draft; check prices and counts against `tools.json`.

**Day 0 (Tuesday): Product Hunt**
9. Product Hunt goes live at 12:01 am Pacific. Post the maker's first comment straight away.
10. Same morning: X thread and LinkedIn post, both linking to the PH page or the site.
11. Stay in the PH comments all day.

**Day 1 or 2 (Wednesday or Thursday): Show HN**
12. Submit Show HN around 8–10 am US Eastern, then the first comment immediately. Do not post HN and
    PH on the same day: you cannot answer both properly.

**Day 2 to 3: r/vscode**
13. Post the r/vscode draft (extension-focused).

**Next Saturday: r/webdev**
14. Showoff Saturday post with the r/webdev draft and flair.

**When the self-hosting guide exists: r/selfhosted**
15. Post per the sub's current rules (new-project day or thread if there is one).

**After launch**
16. Homebrew cask PR once the notarised .dmg is on a stable URL and the project meets Homebrew's
    notability bar.
17. Add tool requests from launch feedback to the public roadmap and reply to each requester.
18. Thank supporters on the Supporters wall (`SUPPORTERS` in `website/src/config.ts`) and in the
    release notes, as promised for Buy me a coffee.
