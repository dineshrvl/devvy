# Plans: Free (unlimited, for life), Pro, Enterprise

The approved product, pricing and distribution model. Code, website and extension follow this file;
change it first when the model changes.

## In one line each

Decided 7 December 2026: every tool is free; Pro is for automation and comfort at scale.

- **Free: unlimited, free for life.** Every tool with unlimited use, heavy tools included, no
  account. Open source (AGPL). "Built and offered with love." Optional Buy me a coffee.
- **Pro: for power users**: early access to new tools, prioritised support and tool requests
  (custom tools included), plus automation, sync and comfort; and a way to back the project. $5 a
  month, or the one-time Founder licence ($299; early bird $99) with a year of updates that keeps
  working forever.
- **Enterprise: for companies** that need central control, SSO, private custom tools or their own
  brand. Yearly contract priced by company size band, never per seat; self-hosted or hosted.

## Who each licence is for

| | Free | Pro | Enterprise |
|---|---|---|---|
| For | Everyone, including at work | Power users: one person who automates and uses several devices; bought by them or their employer | Companies that need central control or custom tools |
| Licence | GNU AGPL v3 | Pro licence: one named person, up to 3 devices, commercial use | Commercial licence for the organisation, yearly, priced by company size band (no per-seat licences) |
| Change the code and run it for others | Yes, publishing changes (AGPL) | Yes, publishing changes (AGPL) | Yes, changes can stay private |
| White-labelling | | | ✓ |

## What each plan includes

| | Free | Pro | Enterprise |
|---|---|---|---|
| Every browser tool (text, JSON, data, code, PDF and images), unlimited | ✓ | ✓ | ✓ |
| Heavy tools on your own machine (media, OCR, Office to PDF, background removal, PDF compression) | ✓ | ✓ | ✓ |
| SheetVue, API client, gRPC, DevOps, data compare and every other screen | ✓ | ✓ | ✓ |
| Office and Google Sheets linked to local files (desktop) | ✓ | ✓ | ✓ |
| Works offline: tools run on your computer and your files and data never leave it (desktop app and VS Code) | ✓ | ✓ | ✓ |
| Anonymous daily usage counts (the only optional network use, besides update checks; [privacy.md](privacy.md)) | Off unless you turn them on | Off unless you turn them on | Off unless you turn them on |
| New tools in the app, no reinstall | A few weeks after Pro | Early access | Early access |
| Prioritised support | | ✓ (email) | ✓ (contracted, SLA) |
| Tabs, favourites, recent, command palette | ✓ | ✓ | ✓ |
| Collections, variables, Workflows | ✓ | ✓ | ✓ |
| Tool builder (no AI): make, edit and import your own tools (scripts, HTTP service tools, web apps); tools you made keep running on Free | | ✓ | ✓ |
| Tool access by role on a device, with an admin lock | | ✓ | ✓, plus policies signed with the company key |
| Batch and automation: whole folders, watch folders, schedules | | ✓ | ✓ |
| AI steps in workflows, with your own AI key or a local model | | ✓ | ✓ |
| AI tool authoring with your own AI key | | ✓ | ✓ with review |
| Sync across your devices through your own Drive, OneDrive or Dropbox | | ✓ | ✓ via the company server |
| Split view, pinned tabs, saved tab sets | | ✓ | ✓ |
| Early builds, vote on the roadmap; Supporter badge | | ✓ | ✓ |
| Request a tool | Public roadmap, votes; a coffee prioritises one request | Prioritised, custom tools included | Custom tools built for you |
| Custom tools shipped privately to your company only | | | ✓ |
| White-labelling: your name, logo and colours, your domain, your installers | | | ✓ |
| MCP server for Claude and other assistants, with policies | | | ✓ |
| Team workspaces: shared collections, variables, workflows | | | ✓ |
| Org tool library: publish to everyone, versions, staged rollout | | | ✓ |
| Governance: approvals, duplicate detection, approved libraries, owners, expiry | | | ✓ |
| SSO, SCIM, roles, audit log, policies | | | ✓ |
| Managed desktop installs, central processing, self-hosting | | | ✓ |
| Support | Community (GitHub); coffee: priority reply | Prioritised, by email | Contracted, SLA |
| *Coming soon:* share links (data inside the link, nothing stored) | ✓ | ✓ | ✓ |
| *Coming soon:* end-to-end encrypted links (we store only ciphertext, deleted on expiry) | Small (1 MB), up to 7 days | Larger (25 MB), up to 30 days | Larger, or their own share server |
| *Coming soon:* build docs sites, mock API sites, dashboards and forms as a folder or zip | ✓ | ✓ | ✓ |
| *Coming soon:* publish to your own GitHub Pages or Gist, Netlify, Vercel, Cloudflare Pages, S3-compatible storage or server (SSH/SFTP); one-click republish; Publish workflow step | | ✓ | ✓ |
| *Coming soon:* iPhone and Android apps | Web app in the phone's browser | ✓ | ✓ |
| *Coming soon:* Devvy Cloud, separate and opt-in: hosted mock APIs, forms, scheduled workflows, team spaces, region choice, SSO | | | ✓ (and a possible Team plan) |

Rule of thumb: never lock a tool. Charge for automation and comfort at scale (Pro) and for what a
company needs (Enterprise).

## Tools are never finished

Requirements change and new formats and trends appear all the time, so the catalogue keeps growing.
Everyone gets them:

- **Tool packs.** New tools ship as signed tool packs that the app downloads and adds without a
  reinstall (same sandboxed format as My tools; the signature means only Devvy, or for a private
  pack the customer's own org key, can publish one). Pro and Enterprise get each new pack first, as early
  access; it becomes free for everyone on its free-from date, a few weeks later.
- **Request a tool**, from the website or inside the app (palette "Request a tool", and when a
  search finds nothing). Free requests go to the public roadmap where people vote, and each coffee
  prioritises one request; Pro requests are always prioritised; Enterprise can have custom tools built for it, shipped as a private pack that
  only its people receive.
- **App updates**: the desktop app updates itself; the extension updates through the Marketplace;
  the web app is always current.

## Buy me a coffee

A one-time thank-you, not a subscription, for people Free already covers. It unlocks no tools (or it
would undercut Pro). Each coffee gets:

- a Supporter badge: the Supporters wall, the app's About page, and a `supporter` label on the
  person's GitHub issues;
- one tool request or bug report moved to the front of the queue, with a priority reply;
- a mention in the release notes.

Pro keeps the ongoing benefits: priority on every request while subscribed, plus automation and sync.
Fulfilment is manual for now: match the Buy me a coffee note (GitHub username, request link) and
add the label and the wall entry.

## Distribution

| Where | Free | Upgrade path inside it |
|---|---|---|
| Web (app.thedevvy.com) | Browser tools, local collections | Pro features prompt "Get Pro"; heavy tools point to desktop / VS Code with Pro |
| Desktop (Windows, macOS, Linux) | Everything free | Pro: activate a key; the backend pack downloads in one click. Enterprise: sign in to the company workspace |
| VS Code and Cursor | Every browser tool, run on selection, custom editors | Pro: heavy tools, set up in one click, started and stopped with VS Code. Enterprise: workspace, org tools |
| MCP | Not available | Enterprise only |
| Source | GitHub, AGPL; Enterprise and Pro code in `ee/` folders under the commercial licence | |

The user never starts a server. The backend pack is self-contained (its own Python, ffmpeg, qpdf,
Tesseract), installed into the app's or extension's own folder, started on demand on a random local
port with a secret, restarted if it crashes, and updated in the background. LibreOffice and AI models
download on first use. If the desktop app is installed, VS Code uses its backend.

## How entitlements work in code

- `backend/licensing/policy.json` is the single list of what is paid: `pro.features`,
  `enterprise.features`, backend `routes` per plan. A newer signed policy from the licence server
  overrides the bundled one, so the line can move without a release.
- A licence key carries a `plan` (`pro` or `enterprise`). Enterprise includes everything in Pro.
- Pro one-time keys are perpetual: a build released while the key's update period was active stays
  unlocked forever (`support_until` compared with the build's release date, never the clock).
- The app asks `can(feature)`; a locked feature shows the upgrade dialog, which names the plan that
  unlocks it and links to pricing.

## Roadmap

1. Entitlements (Free, Pro, Enterprise) in licence, policy, app, extension; upgrade prompts. **Done in this change.**
2. Website: pricing, Enterprise page, Supporters and Buy me a coffee. **Done in this change.**
3. Local-first collections: browser storage without a backend, the backend when present. **Done in this change.**
4. Backend pack: standalone build per platform, one-click install and lifecycle in desktop and VS Code.
5. Windows installer (and signing), then macOS signing and notarisation.
6. Tool packs: signed packs, in-app delivery, Request a tool (website and app). **Skeleton in this sweep.**
7. Pro features: AI steps in workflows (BYO key or local model), batch and watch folders, AI tool authoring (BYO key), device sync through the user's cloud, split view and pinned tabs.
8. Workspace server (Enterprise): accounts, workspaces, shared collections, sync.
9. Org tool library and governance: publish, review, versions, rollout, duplicate detection, approved libraries.
10. MCP server (Enterprise), with policies.
11. SSO and SCIM, roles, audit log, admin console, managed installs.
12. Share links (L0), then end-to-end encrypted links (L1).
13. Publish to your own hosting (L2) and the Publish workflow step.
14. Mobile apps (Tauri 2), store billing, phone pairing with the desktop engine.
15. Devvy Cloud (L3), opt-in, under its own terms.

## Share, publish, Devvy Cloud and mobile

Approved direction, December 2026; the architecture is
[design/publish-and-mobile.md](design/publish-and-mobile.md). None of it has shipped except
work in progress on link-only shares; the website marks all of it "coming soon".

- **Levels:** L0 link-only shares (data in the URL fragment, nothing stored), L1 end-to-end
  encrypted links (ciphertext with an expiry of 1 to 30 days, no accounts), L2 publish to the
  user's own hosting (Pro; building the artifact as a folder or zip stays free), L3 Devvy Cloud
  (later, opt-in, separate terms; Team and Enterprise).
- **The public server never stores readable user data.** Devvy Cloud is a separate product.
- **Entitlements:** policy v8 adds `publish`, `share-plus` and `mobile` (Pro), `share-admin`
  (Enterprise), the `/studio/publish` Pro route and a `limits.share` block. A Team plan is not
  added until Devvy Cloud exists (design doc §6).

## Next phase: mobile (paid apps)

Phones get the client-side tools (788 of 819 tools and modes), not the heavy ones. Steps:
1. The web app gets a phone layout (one tool at a time, bottom navigation, touch targets), installs as
   a PWA and works offline; on Android it accepts files shared from other apps.
2. The same studio code ships to the App Store and Google Play with Tauri 2 mobile (replacing the
   earlier Capacitor plan), adding the share sheet, camera scan-to-PDF with OCR, and pairing with the
   user's desktop engine for heavy tools. The store apps are a Pro feature.

Office conversion (LibreOffice) and the Python backend cannot run on a phone: heavy tools run through
the user's paired desktop, or later Devvy Cloud. Store billing (StoreKit, Play Billing) issues the
same Pro licence through the licence server; both stores' small-business rates are 15%. Details,
accounts and review requirements: design/publish-and-mobile.md §7.

## Owner inputs still needed

- One-time Pro price: **decided**, $299 with a year of updates; early-bird $99 for a limited time.
- Buy me a coffee page name.
- Enterprise contact: email or booking link.
- Payment provider that handles worldwide sales tax (Paddle or Lemon Squeezy suggested).
