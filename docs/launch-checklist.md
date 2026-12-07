# Launch checklist: the first audience

Status as of 6 December 2026. **Owner** marks what only you can do.

## Ready now

- **Web app** (app.thedevvy.com): 825 browser tools, no signup, nothing uploaded.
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
| 2 | GitHub billing lock | **Owner** | github.com/settings/billing, or support.github.com → Billing. It unblocks macOS builds in CI |
| 3 | Payment links: Pro monthly ($5) and the Founder licence ($99 early bird, was $299), plus the Buy me a coffee page | **Owner** | Then I wire up checkout and licence issuing |
| 4 | Contact email that works: hello@thedevvy.com | **Owner** | Used by Request a tool, privacy, terms and Enterprise |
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
| 11 | Publish the extension to the VS Code Marketplace and Open VSX | **Owner**, then me | Needs publisher accounts (free); listing copy is ready in docs/marketing |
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
