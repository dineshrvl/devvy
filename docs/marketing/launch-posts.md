# Launch posts: drafts

> **Update, 15 December 2026:** Pro is retired. Devvy is completely free, the MCP server included; AI
> and company features are Enterprise ("Talk to us"). Where this file says Pro, it is out of date:
> [plans.md](../plans.md) is the source of truth.

All drafts follow [`positioning.md`](positioning.md) and [`../plans.md`](../plans.md). Before posting:

- Replace every `[PLACEHOLDER]` (one-time price, links, your name and story).
- Re-check the numbers against `website/src/data/tools.json` (1,056 tools, 186 screens, 1,008 in the
  browser, about 140 text tools in the extension).
- Post from the maker's own account, say you are the maker, and stay in the comments for the day.
- Never ask for upvotes anywhere (HN, Product Hunt and Reddit all penalise it).

Links used below:
- Web app: https://app.thedevvy.com
- Site: https://thedevvy.com · Contribute and sponsor: https://thedevvy.com/contribute/
- Source: https://github.com/dineshrvl/devvy
- Marketplace: https://marketplace.visualstudio.com/items?itemName=devvy.devvy (placeholder until published)
- Open VSX: https://open-vsx.org/extension/devvy/devvy (placeholder until published)

---

## 1. Show HN

**Title** (HN limit 80 characters):

> Show HN: Devvy Studio – 800+ dev and document tools in one open-source workbench

Alternative: `Show HN: Devvy – JSON, JWT, PDF, Excel and API tools in one VS Code-style app`

**URL field**: https://app.thedevvy.com (HN prefers something people can try without signing up; the
web app needs no account).

**First comment** (post immediately after submitting):

> Hi HN, I'm [NAME], and I built Devvy Studio.
>
> [ONE OR TWO SENTENCES OF YOUR OWN STORY, e.g. "I kept a bookmarks folder of about forty
> single-purpose sites: a JSON formatter, a JWT decoder, a cron explainer, a PDF merger... and I
> never knew which of them uploaded what I pasted."]
>
> Devvy puts those tools into one workbench that works like a code editor: tabs, a sidebar,
> favourites, and a ⌘K palette that finds the tool *and* the mode ("merge pdf", "camel case",
> "epoch to date").
>
> What's in it:
>
> - Quick tools: JSON format/validate (big numbers keep every digit), JWT decode/verify/sign
>   (HS, RS, PS, ES, EdDSA), regex with explanations and export to Python/Go/Java/.NET, cron in Unix,
>   Quartz and EventBridge syntax with next runs in any time zone, diff with three-way merge, hashes
>   up to BLAKE3, curl to fetch/axios/Python/Go.
> - Bigger screens: SheetVue (real .xlsx with formulas, charts and pivots), PDF Studio (annotate,
>   reorder, fill forms, sign), an API client (REST, GraphQL, gRPC, WebSocket, SSE; imports Postman
>   and OpenAPI), Workflows to chain tools, and a Tool builder where you write your own sandboxed
>   tool in JavaScript.
> - A VS Code / Cursor extension: select text, Ctrl+Alt+D, pick one of 140+ text tools, and the
>   result replaces the selection. Excel and PDF files open in Devvy's editors.
>
> About the number: "800+" counts screens and their modes (Encode & Decode has Base64,
> URL, hex...); alternative names are not counted. It's 186 screens.
>
> Privacy: Most of them run entirely in the browser; you can watch the network panel. 250 more run
> there too but can hand some files to the local engine for a better result. The last
> 31 (video, OCR, Office to PDF, background removal) need a local backend (FastAPI + ffmpeg,
> Tesseract, LibreOffice) that runs on your own machine.
>
> Stack: React + Vite, a Tauri desktop shell, a headless build of the tool core that the VS Code
> extension runs in Node, and the FastAPI backend for the heavy tools.
>
> Business model: the app is AGPL and Free is meant to be complete for one person. Pro is $5/month
> or a one-time [ONE-TIME PRICE] with a year of updates, and runs everything on your machine (heavy
> tools; batch, AI authoring with your own key and device sync are still coming). Enterprise
> (team workspaces, an org tool library, MCP for assistants) is early access. Pro/Enterprise code
> is in `ee/` folders under a commercial licence, so this is open core, to be clear.
>
> Rough edges I know about: [EDIT THIS LIST BEFORE POSTING, e.g. desktop builds are not code-signed
> yet so Windows and macOS will warn; one-click setup of the heavy tools isn't done, today you run
> the backend yourself; cloud sync with Google/Microsoft/Dropbox is new.]
>
> Tools are never finished, so the thing I'd most like from you is: what tool do you open every
> week that's missing? There's a "Request a tool" in the palette, or just reply here.
>
> Source: https://github.com/dineshrvl/devvy

HN notes:
- Post Tuesday to Thursday, around 8 to 10 am US Eastern.
- Do not post the site URL with marketing anchors (no `?ref=hn`); HN strips nothing but readers notice.
- Answer criticism plainly; "you're right, that's a gap" works best.

---

## 2. Product Hunt

**Name**: Devvy Studio

**Tagline** (≤ 60 characters):

> 800+ dev and document tools in one open-source workbench

(55 characters.) Alternative: `JSON, PDF, Excel and API tools in one VS Code-style app` (56).

**Description** (≤ 260 characters):

> Formatters, converters, a real spreadsheet, PDF editing and an API client in one window that works
> like your editor: tabs, favourites, ⌘K. most of the 800+ tools run entirely in your browser, so files stay on
> your device. Web, desktop and VS Code. Free and open source.

(About 250 characters; recount after edits.)

**Topics**: Developer Tools, Productivity, Open Source, Privacy (pick the four PH offers that match).

**Pricing on PH**: Free (with optional paid plan).

**Maker's first comment**:

> Hi Product Hunt! I'm [NAME], the maker of Devvy Studio.
>
> Devvy started as my answer to a bookmarks folder full of single-purpose tool sites. Now it's one
> workbench with 800+ tools: JSON, regex, JWT, cron, diff and hash tools for the quick jobs, and full
> screens for the big ones: SheetVue for real Excel files, PDF Studio, an API client and Workflows.
>
> A few things I care about:
> - **Your files stay with you.** Most of the tools run entirely in your browser. No signup.
> - **Where you work.** Web app, desktop app (Windows, macOS, Linux) and a VS Code / Cursor
>   extension that runs tools on your selection.
> - **Tools are never finished.** Tell me what's missing with "Request a tool" and vote on the
>   public roadmap, or write your own tool in the built-in Tool builder.
>
> Free is complete for one person and open source (AGPL). Pro is $5/month or a one-time payment,
> and runs heavy tools (video, OCR, Office to PDF) on your own machine; batch automation, AI tool
> authoring and device sync are coming soon.
>
> I'd love to hear which tool you'd open first, and which one you can't find.

**Gallery captions** (5 images, 1270 x 760; see `checklist.md` for sizes):

1. "800+ tools, one workbench: tabs, sidebar, favourites and a ⌘K palette that finds the tool and the mode."
2. "SheetVue: open a real .xlsx, edit formulas and charts, save it back as Excel. No upload."
3. "An API client next to your JSON and JWT tools: REST, GraphQL, gRPC, WebSocket; import from Postman or OpenAPI."
4. "In VS Code and Cursor: select text, press Ctrl+Alt+D, pick a tool, and the result replaces the selection."
5. "Chain tools into a Workflow, or write your own sandboxed tool in JavaScript with the Tool builder."

---

## 3. Reddit

General Reddit rules for all three:
- Read each subreddit's sidebar rules on the day; they change. The notes below were right when
  written but must be rechecked.
- Use your own account with some history in the community; say "I made this" in the first line.
- One subreddit per day. Do not cross-post the same text.
- No link shorteners, no tracking parameters, no upvote requests. Reply to every comment.

### r/webdev

Rule check: r/webdev allows self-promotion only in **Showoff Saturday** posts (post on a Saturday,
with the Showoff Saturday flair). Confirm in the sidebar before posting.

**Title**: `[Showoff Saturday] I made a browser workbench with 800+ dev tools (JSON, regex, JWT, cron, CSS, images), most run locally`

**Body**:

> I made Devvy Studio, a set of the tools I kept opening in separate tabs, in one app that works like
> a code editor (tabs, sidebar, ⌘K palette).
>
> Web-dev bits that might be useful to you:
> - **CSS**: units and fluid `clamp()` builder, gradient/shadow generators, colour conversion with
>   OKLCH and Display P3 gamut warnings, contrast checker.
> - **Code**: Prettier formatting for HTML/CSS/JS/TS, minify with csso and terser (sizes before and
>   after), an HTML/CSS/JS/TS/React playground with a sandboxed preview.
> - **Data**: JSON formatter that keeps big numbers exact, JSON to TypeScript types, JSONPath,
>   YAML/XML.
> - **Images**: Squoosh codecs for compression (MozJPEG, OxiPNG, WebP, AVIF), favicon and app icon
>   sets, link preview images.
> - **HTTP**: an API client, curl to fetch/axios conversion, JWT decode and verify.
>
> most of the 800+ tools run entirely in the browser, so pasted data and dropped files stay on your
> machine; you can check the network tab. No signup: https://app.thedevvy.com
>
> It's open source (AGPL): https://github.com/dineshrvl/devvy. There's also a desktop app and a
> VS Code extension.
>
> Feedback I'd find useful: which tool is missing, and which one behaves differently from what you
> expect.

### r/vscode

Rule check: extension announcements are generally welcome if they are substantive and the author is
transparent. Use the post flair the sub offers for extensions, if any.

**Title**: `I made an extension that runs 140+ text tools on your selection (JSON, Base64, JWT, SQL, YAML...) and opens .xlsx/.pdf in custom editors`

**Body**:

> Hi r/vscode, I made the Devvy Studio extension and wanted to share how it works, since it leans on
> a few VS Code APIs.
>
> **Run on selection**: select text, press Ctrl+Alt+D (Cmd+Alt+D), pick a tool (JSON format, Base64
> encode, JWT decode, SQL format, YAML to JSON, case conversion...). The result can replace the
> selection, go below it, open in a new tab or go to the clipboard (`devvy.selectionResult` to stop
> being asked). Multiple cursors are handled one selection at a time, nothing selected means the
> whole file, and Ctrl+Alt+Shift+D repeats the last tool.
>
> Those 140+ text tools run in the extension host through a headless build of the tool core: no
> webview, nothing sent anywhere.
>
> **Custom editors**: .xlsx/.xlsm/.xls/.ods open in a spreadsheet editor (SheetVue) that saves back
> to the file; .csv/.tsv can be opened with it via "Reopen Editor With…"; PDFs open in a PDF editor
> (annotate, fill forms, reorder, sign; saves as a new file); .docx and .pptx open read-only.
>
> **The full app** (800+ tools) opens in an editor tab, and the activity bar lists every tool by
> category. It follows your theme.
>
> Works in VS Code, Cursor, Windsurf and VSCodium (published on the Marketplace and Open VSX).
> Free and AGPL. A few heavy tools (video, OCR, Office to PDF) need a local backend, which is part of
> Devvy Pro; everything above is free.
>
> Marketplace: [MARKETPLACE LINK] · Open VSX: [OPEN VSX LINK] · Source: https://github.com/dineshrvl/devvy
>
> I'd like to hear about keybinding conflicts or tools you'd want on the selection menu.

### r/selfhosted

Rule check: r/selfhosted expects posts to be about software you can host yourself, and has rules
about self-promotion and new projects (including set days and disclosure requirements). **Read the
current rules before posting; if a weekly self-promotion or new-project thread exists, post there.**
Only post once a short self-hosting guide exists in the repo (see `checklist.md`).

**Title**: `Devvy Studio: an open-source (AGPL) web workbench of 800+ dev and document tools you can host yourself`

**Body**:

> Disclosure: I'm the developer.
>
> Devvy Studio is a collection of developer and document tools (JSON, regex, JWT, cron, diff,
> hashes, CSV/Excel, PDF, images, an API client) in one editor-style web app. I'm posting here
> because the web app is a static build, so you can serve it yourself instead of using mine:
>
> - **App**: `npm run build:hosted` in `studio/` gives static files; most of the 800+ tools run
>   entirely in the visitor's browser, with no server calls. Any static host or a Caddy/nginx
>   container works. [LINK TO SELF-HOSTING GUIDE]
> - **Backend (optional)**: a FastAPI service with a Dockerfile for the heavy tools (ffmpeg,
>   Tesseract, LibreOffice). Heavy tools are part of Devvy Pro and need a licence key; the browser
>   tools don't.
> - **No account, no telemetry in the browser tools.** [CONFIRM BEFORE POSTING: no analytics in the
>   app build.]
>
> There are also desktop builds (Windows, macOS, Linux) and a VS Code extension if you'd rather not
> host anything. Licence is AGPL v3; the Pro/Enterprise parts live in `ee/` under a commercial
> licence.
>
> Repo: https://github.com/dineshrvl/devvy
>
> If you run it, I'd like to know what broke and what's missing for a homelab setup.

---

## 4. X / Twitter thread (7 posts)

Each post is under 280 characters. Attach the image noted in brackets.

1/
> I built Devvy Studio: 800+ developer and document tools in one workbench that works like your
> editor. Tabs, sidebar, favourites, ⌘K.
>
> Free, open source, and most of it runs in your browser.
>
> https://app.thedevvy.com
>
> [hero screenshot]

2/
> The quick jobs: JSON format and validate (big numbers keep every digit), JWT decode, verify and
> sign, regex with plain-language explanations, cron for Unix, Quartz and EventBridge, diff with
> 3-way merge, hashes up to BLAKE3.
>
> [palette search GIF]

3/
> The big ones, in the same window:
> · SheetVue: real .xlsx with formulas, charts and pivots
> · PDF Studio: annotate, reorder, fill forms, sign
> · An API client: REST, GraphQL, gRPC, WebSocket
> · Workflows: chain tools and run them again
>
> [SheetVue screenshot]

4/
> most of the 800+ tools run entirely in your browser. Paste a production JWT or drop a customer
> spreadsheet and it stays on your machine. Check the network tab.
>
> The heavy ones (video, OCR, Office to PDF) run on a backend on your own computer, not ours.

5/
> In VS Code and Cursor: select text, Ctrl+Alt+D, pick a tool. The result replaces the selection.
>
> 140+ text tools run right in the extension host. .xlsx and .pdf files open in Devvy's editors.
>
> [extension GIF]

6/
> Tools are never finished. Missing one? "Request a tool" from the app, the site or the extension.
> Or write your own in JavaScript with the Tool builder: it runs sandboxed next to the built-in ones.

7/
> Free is complete for one person (AGPL). Pro is $5/mo or one-time, and runs everything on your own
> machine. Enterprise is in early access.
>
> Web, Windows, macOS, Linux, VS Code.
> https://thedevvy.com
> Source: https://github.com/dineshrvl/devvy

---

## 5. LinkedIn post

> I've just launched Devvy Studio, a project I've been building for [TIME].
>
> It started with a simple annoyance: a bookmarks folder full of single-purpose websites, one to
> format JSON, one to decode a token, one to merge PDFs, one to convert a spreadsheet, and no idea
> which of them kept a copy of what I pasted in.
>
> Devvy Studio puts 800+ of those tools into one workbench that works like a code editor: tabs,
> favourites and a search that finds the tool you mean. Alongside the quick tools are full screens
> for bigger jobs: a spreadsheet that opens and saves real Excel files, a PDF editor, an API client,
> and Workflows that chain tools together.
>
> Three things I held to:
> 1. Private by default. most of the 800+ tools run entirely in the browser, so files stay on your
>    device.
> 2. Where people already work: on the web with no signup, as a desktop app for Windows, macOS and
>    Linux, and inside VS Code and Cursor.
> 3. Free for individuals, and open source under the AGPL. Pro ($5 a month, or a one-time payment)
>    adds heavy local tools and, soon, automation. Enterprise, for companies that want a governed
>    library of their own tools, is in early access.
>
> Tools are never finished, so I'd value your input: which tool do you or your team open every week
> that should be in there?
>
> Try it: https://app.thedevvy.com
> More: https://thedevvy.com
>
> #developertools #opensource #privacy #vscode

---

## 6. Launch blog post (~600 words)

**Title**: Devvy Studio: more than a toolkit

**Subtitle**: 800+ developer and document tools in one workbench, on the web, the desktop and in VS Code.

Every developer has a bookmarks folder like mine: a JSON formatter, a JWT decoder, a cron
explainer, a regex tester, a PDF merger, a CSV converter. Each site has its own layout, its own ads
and its own idea of what happens to the text you paste. None of them talk to each other.

Devvy Studio is my answer to that folder. It is one workbench with 800+ tools, and it works like the
editor you already know: tools open in tabs, a sidebar lists them by category, you star the ones
you use, and ⌘K (Ctrl+K) finds the tool and the mode you mean. Type "merge pdf", "camel case" or
"epoch to date" and you land on the right screen with the right option selected.

### Small jobs and big ones

The quick tools are the ones you expect, done carefully. The JSON formatter keeps numbers larger
than JavaScript can hold exactly as you typed them. The JWT tool decodes, checks signatures with a
secret, a PEM key, a JWK or a JWKS, and warns about `alg: none`. Cron Helper speaks Unix, Quartz and
AWS EventBridge syntax and lists the next runs in any time zone, because the dialects disagree about
what Sunday is.

Then there are the jobs that normally need a separate app. SheetVue opens real .xlsx, .xls, .ods and
CSV files with formulas, charts and pivot tables, and saves them back as Excel. PDF Studio lets you
annotate, reorder pages, fill forms and sign. The API client has collections, environments,
`{{variables}}`, scripts, tests and a runner for REST, GraphQL, gRPC and WebSocket. Workflows chain
tools on a canvas so a monthly chore becomes one click. That is what I mean by more than a toolkit.

### Your files stay with you

most of the 800+ tools run entirely in your browser or in the desktop app. Drop a spreadsheet of
customer data or paste a production token and it does not leave your machine; open the network panel
and see for yourself. The 31 heavy tools (video conversion, OCR, Office to PDF, background removal)
use a backend that runs on your own computer, not on ours.

### Where you already work

Use it at app.thedevvy.com with no account, install the desktop app for Windows, macOS or Linux, or
add the extension to VS Code, Cursor, Windsurf or VSCodium. In the editor, select some text, press
Ctrl+Alt+D, pick one of 140+ text tools, and the result replaces your selection. Excel and PDF files
open in Devvy's editors right in a tab.

### Tools are never finished

Requirements change, new formats appear, and a toolkit that stops growing goes stale. So the
catalogue will keep growing, delivered as signed tool packs without a reinstall. If something is
missing, use Request a tool from the app, the website or the extension; requests go to a public
roadmap where everyone can vote. Or build it yourself: the Tool builder lets you write a tool in
JavaScript that runs sandboxed next to the built-in ones and exports as a file you can share.

### Free, Pro and Enterprise

Free is a complete toolkit for one person and it is open source under the AGPL. Pro is for people
who want more power on their own machine: the heavy tools, new tools as soon as they ship, and
prioritised requests, with batch automation, AI tool authoring with your own key, device sync and
split view coming soon. It is $5 a month, or a one-time payment of [ONE-TIME PRICE] that includes a
year of updates and keeps working forever. Because Pro runs on your machine, it needs no server of
ours. Enterprise turns Devvy into a company's own tool platform, with shared workspaces, a reviewed
tool library and MCP for AI assistants; it is in early access.

Try it now at [app.thedevvy.com](https://app.thedevvy.com), read the source on
[GitHub](https://github.com/dineshrvl/devvy), and tell me which tool you would open first.
