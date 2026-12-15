# Devvy Studio: positioning

> **Update, 15 December 2026:** Pro is retired. Devvy is completely free, the MCP server included; AI
> and company features are Enterprise ("Talk to us"). Where this file says Pro, it is out of date:
> [plans.md](../plans.md) is the source of truth.

Source of truth for plans and prices: [`docs/plans.md`](../plans.md). Numbers below come from
`website/src/data/tools.json` (generated from the tool registry on 2026-12-10): **1,056 tools in 186
screens: 1,008 run in the browser (758 entirely, 250 can hand some files to the Devvy engine) and 48 need the local backend**, in 17
categories. Regenerate with `npm run tools` in `website/` and update the numbers here when it changes.

How "800+ tools" is counted, so nobody is caught out: it is the number of entries search can find.
A screen such as *Encode & Decode* holds several modes (*Base64 encode*, *URL decode*, ...), and each
mode is counted, as are a few alternative names for a screen (*Cron expression builder* opens *Cron
Helper*). 186 screens, 655 modes, 215 alternative names. Say "800+ tools" in headlines and be ready to
explain it; never say "800+ apps" or "800+ screens".

---

## One-liner

**800+ developer and document tools in one workbench that runs in your browser, on your desktop and
in VS Code. Free and open source.**

Alternatives for tight spaces:
- "The tools you open ten times a day, in one window." (site copy)
- "800+ tools. One workbench." (site hero)
- "More than a toolkit: one workbench for the small jobs and the big ones."

## 25 words

Devvy Studio puts 800+ developer and document tools (JSON, regex, JWT, PDFs, spreadsheets, images,
an API client) into one VS Code-style workbench. Most run in your browser. Free, open source.

## 50 words

Devvy Studio is one workbench for the tools developers reach for every day: JSON, regex, JWTs, cron,
diffs, hashes, PDFs, Excel files, images and an API client, 800+ in all. It works like your editor,
with tabs, favourites and a ⌘K palette. Most tools run entirely in your browser. Web, desktop and VS
Code. Free and AGPL.

---

## Who it is for

### 1. The everyday developer ("I have 14 tabs of single-purpose sites open")
Full-stack or backend developer who decodes a JWT, formats a JSON response, checks a cron
expression, converts a curl command and diffs two configs before lunch. Lives in VS Code or Cursor.

- **Pain**: a different site for each job, each with its own ads, layout and privacy policy; pasting
  tokens and customer data into sites they do not control.
- **What they use**: JSON Formatter and JSON Studio, JWT, Regex, Cron Helper, Diff, Timestamps, HTTP
  Request Code (curl to fetch, axios, Python, Go...), the API client, the extension's
  **Run Tool on Selection** (Ctrl+Alt+D).
- **Message**: "One window, the same layout for every tool, and your data stays on your machine."

### 2. The person who lives in files ("Can you just merge these PDFs and send me a CSV?")
Analyst, QA, ops or support engineer, or a developer who gets handed spreadsheets and documents.
Works with Excel, CSV, PDF and Word files that often contain customer data.

- **Pain**: online converters that upload the file; no Excel on this machine; repetitive steps.
- **What they use**: SheetVue (real .xlsx with formulas and charts), CSV Studio, Data Compare, Excel
  Convert, PDF Organise (merge, split, reorder), Fill PDF Form, Mail Merge, Workflows to chain steps.
- **Message**: "Open the real file, do the job, save the real file. No upload."

### 3. The tech lead or IT owner ("Our people paste data into random websites")
Leads a team or owns tooling at a company that cares where data goes. Wants a known, inspectable
set of tools, and in time a way to share and govern the team's own little tools.

- **Pain**: no control over which sites staff use; useful internal scripts that live on one laptop.
- **What they use today**: the Free app and extension (open source, auditable, works offline); the
  Tool builder and Workflows for the team's own small tools, exported as files.
- **What is coming**: Enterprise (early access): team workspaces, an org tool library with review
  and governance, MCP for AI assistants, SSO and audit, self-hosted or hosted.
- **Message**: "Start with the open-source app today; talk to us about Enterprise early access."

---

## The five key messages

### 1. One workbench instead of fifty tabs
Every tool sits in the same VS Code-style shell: tabs, a sidebar by category, favourites, recent,
and a ⌘K / Ctrl+K palette that finds the tool and mode, not just a category ("camel case",
"merge pdf", "emi").

Proof points:
- 800+ tools in 186 screens across 17 categories (Developer, Data, Text, API, DevOps, Sheets &
  Office, Security, Images, PDF, Audio & Video, Files, Design, Utilities, Business, Social,
  Workflows, My Tools).
- Every tool has the same input and output panes, a fullscreen view, copy and download on every
  result, and help behind an info icon (F1).
- `{{variables}}` resolve from the selected environment in any input; collections save requests and
  inputs on the device.

### 2. Private by default: most tools never leave your browser
most of the 800+ tools never send anything anywhere, and 250 more run in the browser but can hand some files to the Devvy engine for a better result (or the desktop app's web view). The heavy ones
(video, OCR, Office to PDF, background removal, PDF compression) run on a local backend on your own
machine, not on our servers.

Proof points:
- Tool help says where each tool runs ("runs on the device" or "uses the Devvy backend").
- JWT signatures, hashes (MD5 to BLAKE3), file encryption (AES-256-GCM), key and certificate
  generation are all computed on the device.
- You can check it: open the browser's network panel while using a tool.
- The source is on GitHub under the AGPL, so anyone can read what a tool does.

### 3. Small jobs and big ones in the same place: more than a toolkit
Not just formatters. Full editors for the jobs that normally need a separate app.

Proof points:
- **SheetVue**: opens and saves real .xlsx, .xls, .ods and CSV with formulas, charts, pivot tables,
  filters and conditional formatting.
- **PDF Studio**: view, search, annotate, reorder, fill forms and sign in one screen.
- **API client**: collections, environments, auth helpers, pre-request scripts, tests and a runner,
  for REST, GraphQL, gRPC, WebSocket and SSE; imports Postman, OpenAPI and curl.
- **Workflows**: chain tools, API requests and transforms on a canvas and run the pipeline again.
- **Tool builder (My tools)**: write your own tool in JavaScript; it runs sandboxed, appears next to
  the built-in ones, and exports as a JSON file.

### 4. Where you already work: web, desktop and your editor
The same tools on app.thedevvy.com (no signup), as a desktop app for Windows, macOS and Linux, and as
an extension for VS Code, Cursor, Windsurf and VSCodium.

Proof points:
- Extension: select text, press **Ctrl+Alt+D** (Cmd+Alt+D), pick one of 140+ text tools; the result
  replaces the selection, goes below it, opens in a tab or is copied. They run in the extension
  host, with no window and nothing sent anywhere.
- Extension: .xlsx/.xls/.ods open in SheetVue and save back; .pdf opens in PDF Studio; .docx and
  .pptx open in read-only viewers.
- Desktop app and extension work with no connection; the web app keeps working once loaded.

### 5. Tools are never finished
Requirements change and new formats appear, so the catalogue keeps growing, and anyone can ask for
the tool they are missing.

Proof points:
- **Request a tool** from the website, the app's palette, or the extension
  (**Devvy: Request a Tool…**). Free requests go to the public roadmap where people vote; Pro
  requests are prioritised; Enterprise can have custom tools built and shipped privately.
- New tools ship as signed tool packs that arrive without a reinstall. Pro gets each pack as soon as
  it ships; Free gets those tools in the next release. (Delivery skeleton exists; describe it as how
  new tools will arrive, not as something users have already received.)
- Or build it yourself today with the free Tool builder.

---

## Plans in one breath (for every channel)

- **Free**: a complete toolkit for one person. Every browser tool, SheetVue, API client, Workflows,
  Tool builder, collections and variables. Open source (AGPL). No account.
- **Pro**: $5 a month, or a one-time payment that includes a year of updates and keeps working
  forever (price: **[ONE-TIME PRICE]**, owner to set). Everything runs on your own machine.
  - Available: heavy tools on your machine (media, OCR, Office to PDF, background removal, PDF
    compression); new tools as soon as they ship; prioritised tool requests; Office and Google Sheets
    linked to local files (desktop); early builds.
  - Coming soon: one-click setup of the heavy tools, batch and automation (folders, watch folders,
    schedules), AI tool authoring with your own key, device sync through your own Drive, OneDrive
    or Dropbox, split view, pinned tabs and saved tab sets.
- **Enterprise**: early access. Team workspaces, org tool library with governance, custom tools
  shipped privately, MCP server for AI assistants, SSO, SCIM, audit log, self-hosted or hosted.
  Yearly per user.

Rule of thumb to repeat: **"We charge for what a company needs, never for what one person needs to
do their work."**

---

## Objections and answers

### "Why not just ask an AI to write me a script?"
Often you should, for a one-off that nothing else does. But for the jobs you repeat:
- A tool is already written and tested, and it behaves the same way every time. A fresh script has
  to be read, run, debugged and trusted, and it needs a runtime and packages.
- The details are where scripts go wrong: Quartz cron counts Sunday as 1, JSON numbers above 2^53
  lose digits, a merged PDF loses its bookmarks. Devvy's tools handle those cases and say so in the
  help.
- You do not have to paste a production token, a customer spreadsheet or a contract into a chatbot
  to get the job done.
- When you do want something custom, the free Tool builder keeps it next to the other tools. AI tool
  authoring with your own AI key is a Pro feature that is coming soon. Exposing approved tools to AI
  assistants over MCP is part of Enterprise (early access).

### "Is my data really not uploaded?"
- most of the 800+ tools run entirely in the browser or the desktop app. Open the network panel and check.
- The heavy tools run on a backend on your own computer (desktop app or VS Code), not on our servers.
- Cloud tools (Google Drive and Sheets, OneDrive, SharePoint, Dropbox) talk directly to the
  provider you connect; sign-in is OAuth with PKCE in your system browser, and Devvy never sees your
  password.
- No account needed for the browser tools, no ads, no selling data. The code is open for anyone to
  check.
- Be precise in public: say "most tools" or "most of the 800+", never "everything", and do not imply that
  the hosted web app runs the heavy tools on the visitor's machine.

### "Why would I pay?"
You do not have to. Free is complete for one person and stays that way. Pro is for people who want
more on their own machine: heavy media, OCR and Office work locally, new tools as soon as they ship,
prioritised requests, and (coming soon) batch automation, AI authoring, device sync and split view.
It costs $5 a month or a one-time payment, and because it runs on your machine it needs no Devvy
server. Paying is also how the project keeps shipping tools.

### "Open source: how is this sustainable? Will it be rug-pulled?"
- The Community Edition is AGPL v3 on GitHub. The AGPL means anyone who runs a modified version as a
  service must publish their changes, so nobody can take it closed.
- Pro and Enterprise code lives in `ee/` folders under a commercial licence. Say plainly that this
  is an open-core model, not "100% open source".
- Revenue comes from Pro (individuals) and Enterprise (companies), plus optional "Buy me a coffee",
  which unlocks no features. Pro costs nothing to serve because it runs on the user's machine.
- A commercial licence is available for organisations that cannot use AGPL software. Contributions
  are under a CLA.

---

## Competitive framing (factual and fair)

Use comparison language that respects the alternatives. Never claim they upload files unless their
own documentation says so; say "check where your files go" instead.

### vs single-purpose web tool sites (JSON formatter sites, PDF converters, regex testers)
- **They do well**: instant, nothing to install, often very good at their one job.
- **Devvy differs**: one consistent layout for all of them, tabs, favourites and search across 800+
  tools; most tools run on the device, so you are not trusting a different privacy policy per site;
  works offline in the desktop app and extension; no ads.
- **Line**: "Keep the sites you love. Devvy is for when you are tired of finding a new one for every
  job."

### vs Postman and Hoppscotch (API clients)
- **Postman** is a mature API platform: team workspaces, mocks, monitors, documentation and a large
  ecosystem. **Hoppscotch** is an open-source, browser-based API client that teams can self-host.
- **Devvy's API client** covers the individual developer's loop: collections, environments and
  `{{variables}}`, auth helpers, pre-request scripts, tests and a runner, for REST, GraphQL, gRPC,
  WebSocket and SSE; imports from Postman, OpenAPI and curl. Next to it are the tools you use with an
  API: JWT, JSON Studio, OpenAPI to Test Cases, Swagger Payload Builder, HTTP Request Code.
- **Do not claim**: team collaboration, mocking or monitoring parity. Team workspaces are part of
  Enterprise, which is early access.
- **Line**: "If your team lives in Postman, keep it. If you want an API client next to the JSON,
  JWT and diff tools you use with it, on your machine, try Devvy."

### vs CyberChef
- **CyberChef** (GCHQ, Apache 2.0) is an excellent in-browser "Cyber Swiss Army Knife" with hundreds
  of operations chained into recipes; it is the deeper tool for encoding, crypto and data forensics,
  and it can run from a single downloaded HTML file.
- **Devvy** covers a wider range of everyday work (spreadsheets, PDFs, Office files, images, audio
  and video, an API client, calculators) in an editor-style workbench, with a VS Code extension and a
  desktop app. Workflows chain tools in a similar spirit to recipes.
- **Line**: "CyberChef is the knife for data surgery. Devvy is the workbench for the rest of the day."
  Do not claim Devvy has more encoding or forensics operations.

---

## Words to use and avoid

- Use: workbench, tools, on your device, on your own machine, no upload, no signup, open source,
  AGPL, "more than a toolkit", "tools are never finished", early access, coming soon.
- Avoid: revolutionary, game-changing, ultimate, all-in-one platform for everything, AI-powered (not
  true of Free today), "100% private" or "never uploaded" without the "most tools" qualifier,
  user counts, testimonials or logos (we have none yet).
