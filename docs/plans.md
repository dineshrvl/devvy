# Plans: Free (always), Enterprise

The approved product, pricing and distribution model. Code, website and extension follow this file;
change it first when the model changes.

## Positioning (22 December 2026)

thedevvy.com sells the commercial offering: one governed, offline-first home for a company's tools and micro apps, ready
for AI, instead of risky online tools and scattered in-house scripts. It is not positioned as an API client, and the site
has no feature-by-feature table against named products. The licence is perpetual and per company; it includes 12 months
of updates and support, and renewing them is optional. The open-source edition, contributing and sponsoring are on https://dineshrvl.github.io/devvy/,
and thedevvy.com only links there (`/contribute/` and `/sponsor/` redirect).

## In one line each

Decided 15 December 2026: Devvy is completely free, the MCP server included. There is no Pro plan.

- **Free: always free.** Every tool with unlimited use, heavy tools included, automation, the tool
  builder, sync and the MCP server. No account. Open source (AGPL). Optional sponsorship ("Buy me a
  coffee") keeps it that way.
- **Enterprise: for companies** that need AI features, central control, SSO, private custom tools or
  their own brand. A perpetual licence per company ("Talk to us"), never per user; self-hosted or hosted.

Pro is no longer sold. Existing Pro licences keep working (see [Legacy Pro licences](#legacy-pro-licences)).

## Who each licence is for

| | Free | Enterprise |
|---|---|---|
| For | Everyone, including at work | Companies that need AI features, central control or custom tools |
| Licence | GNU AGPL v3 | Commercial licence for the organisation, priced by company size (no per-seat licences) |
| Change the code and run it for others | Yes, publishing changes (AGPL) | Yes, changes can stay private |
| White-labelling | | ✓ |

## What each plan includes

| | Free | Enterprise |
|---|---|---|
| Every browser tool (text, JSON, data, code, PDF and images), unlimited | ✓ | ✓ |
| Heavy tools on your own machine (media, OCR, Office to PDF, background removal, PDF compression) | ✓ | ✓ |
| SheetVue, API client, gRPC, DevOps, data compare and every other screen | ✓ | ✓ |
| Works offline: tools run on your computer and your files never leave it (desktop app and VS Code) | ✓ | ✓ |
| Anonymous daily usage counts (the only optional network use, besides update checks; [privacy.md](privacy.md)) | Off unless you turn them on | Off unless you turn them on |
| New tools in the app, no reinstall | ✓ as soon as they ship | ✓ |
| Tabs, favourites, recent, command palette, split view, pinned tabs, saved tab sets | ✓ | ✓ |
| Collections, variables, Workflows | ✓ | ✓ |
| Batch and automation: whole folders, watch folders, schedules, webhooks | ✓ | ✓ |
| Tool builder (no AI): make, edit and import your own tools | ✓ | ✓ |
| Tool access by role on a device, with an admin lock | ✓ | ✓, plus policies signed with the company key |
| Sync across your devices through your own Drive, OneDrive or Dropbox | ✓ | ✓ via the company server |
| MCP server for Claude and other assistants | ✓ | ✓ with policies |
| Request a tool | ✓ Ask, and we build it free (one public queue) | ✓ plus custom tools built for you |
| AI tool authoring, AI steps in workflows (your own AI key or a local model) | | ✓ |
| Custom tools shipped privately to your company only | | ✓ |
| White-labelling: your name, logo and colours, your domain, your installers | | ✓ |
| Team workspaces: shared collections, variables, workflows | | ✓ |
| Org tool library: publish to everyone, versions, staged rollout | | ✓ |
| Governance: approvals, duplicate detection, approved libraries, owners, expiry | | ✓ |
| SSO, SCIM, roles, audit log, signed company policies | | ✓ |
| Managed desktop installs, central processing, self-hosting | | ✓ |
| Support | Community (GitHub) | Priority support, contracted SLA |

Rule of thumb: never lock a tool or a convenience. Charge only for what a company needs (Enterprise).

## Tools are never finished

- **Tool packs.** New tools ship as signed tool packs that the app downloads and adds without a
  reinstall. Everyone gets each pack when it ships; there is no early access.
- **Request a tool**, from the website (header, hero, every tool page, footer) and inside the
  app (tools pane, Help menu, command palette, and when a search finds nothing), the VS Code and
  JetBrains plugins and the phone layout. "Need a tool we don't have? Ask, and we build it free."
  Requests go to one public queue. Enterprise can also have custom tools built privately.
- **App updates**: the desktop app updates itself; the extension updates through the Marketplace;
  the web app is always current.

## Sponsors (Buy me a coffee)

A one-time thank-you that keeps Devvy free. It unlocks nothing. Each sponsorship gets a Supporter
badge (the Supporters wall, the app's About page, a `supporter` label on GitHub issues) and a mention
in the release notes. Sponsoring is on the open-source site (`pages/sponsor.html`), not on thedevvy.com.

## Legacy Pro licences

- Pro (monthly) and the Founder licence are no longer sold; `/subscribe` on the licence server
  redirects to the Contribute page (`/contribute/`) and the Pro checkout routes are gone.
- Everything Pro used to unlock is now free, except the AI features (`ai-authoring`, `workflow-ai`).
  A legacy Pro key keeps those while its subscription is paid or, for a Founder key, for builds
  released before its `support_until` (the same perpetual rule as before). Policy: `legacy_pro`.
- Subscriptions that are still active renew through the existing Razorpay webhook. The owner should
  deactivate the Founder payment page and the Pro plan in Razorpay.

## Distribution

| Where | Free | Enterprise |
|---|---|---|
| Web (app.thedevvy.com) | Browser tools, local collections | Heavy tools point to desktop / VS Code |
| Desktop (Windows, macOS, Linux) | Everything | Activate a key, or the company edition |
| VS Code and Cursor | Every tool, run on selection, custom editors, MCP | Workspace, org tools, AI |
| JetBrains IDEs | Every tool through the engine | Same as VS Code |
| MCP | ✓ | ✓ with policies |
| Source | GitHub, AGPL; Enterprise code in `ee/` folders under the commercial licence | |

## How entitlements work in code

- `backend/licensing/policy.json` (version 8) is the single list of what is paid. Free features stay
  listed with plan `community` so older apps (which treat an unlisted feature as paid) unlock them.
  No feature has plan `pro`. `legacy_pro.features` lists what a legacy Pro key keeps.
- Backend routes: `pro.routes` (`/studio/ai`) need a legacy Pro or Enterprise licence;
  `enterprise.routes` need Enterprise. Everything else, MCP included, is free.
- The licence server signs a copy of the policy for older engines in which the legacy Pro features
  are marked `pro`, so an older engine keeps a legacy Pro user's AI. A v8 engine ignores a signed
  policy that is not newer than its own.
- The app asks `can(feature)`. A feature the app itself lists as free is always allowed, whatever an
  older engine says. A locked Enterprise feature shows the "Enterprise feature" note with "Talk to us".
- The company edition (`edition.json`, `licensingOff`) is unchanged.

## Share, publish, Devvy Cloud and mobile

Approved direction; the architecture is [design/publish-and-mobile.md](design/publish-and-mobile.md)
(written while Pro existed: wherever it says Pro, read Free). None of it has shipped except work in
progress on link-only shares; the website marks all of it "coming soon". The public server never
stores readable user data. Devvy Cloud, if it comes, is a separate, opt-in product.

## Owner inputs still needed

- Enterprise contact: email or booking link (the website uses the Enterprise page's contact form).
- Deactivate the Founder payment page and the Pro plan in Razorpay.
