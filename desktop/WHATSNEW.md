# What's new in Devvy Studio

Newest first. Each section is one release of the desktop app, the website and the web app.

<!-- The commercial line's release notes: the desktop app's release feed (deploy/build/publish.py reads
     the newest section into releases/latest.json, which the app's update dialog and the website show).
     The open-source VS Code extensions have their own: extension/WHATSNEW.md.

     One "## YYYY-MM-DD — Title" section per user-visible release, newest at the top: 2 to 6 short
     bullets in plain words, and an optional "**Do this:**" line. Keep each date unique and never
     change it once released. -->

## 2026-12-20.1 — Parcel triggers, freight class estimate and EU packaging check

- **Billable weight with UPS and FedEx triggers.** In **Volumetric and chargeable weight**, choose UPS or FedEx: the sides are rounded as the carrier rounds them, and every Additional Handling, Large Package or Oversize trigger the package trips is listed with the measured value against the limit, the minimum billable weight it brings, and how much to trim to avoid it. It shows triggers and billable weight, not prices.
- **Rules are dated.** The ship date picks the rule version in force that day, so an older quote still gives the same answer, and each result names the version, its source and how it was checked. A change that could not be read on the carrier's own page is shown as reported and is not applied.
- **Freight class (density estimate).** Enter handling units with the pallet, packaging and projections included: density is looked up, unrounded, on the NMFC density scale in force on the ship date (13 subs from 19 July 2025). The result is labelled an estimate, because the NMFC item for the commodity governs.
- **EU packaging empty space (PPWR).** The empty space ratio of grouped, transport or e-commerce packaging against the 50% maximum of Regulation (EU) 2025/40, Article 24, with void fill counted as empty space, the article reference and the date it applies from. A calculation aid, not legal advice.
- **All three run on your device** with nothing sent anywhere. Devvy is not affiliated with UPS, FedEx or NMFTA.

## 2026-12-17.2 — Find and import variables, and optional background updates

- **Variables: find and import.** From six variables on, a **Find** box filters the list by name. **Import…** reads a `.env`, YAML or JSON file, joins nested names with `_`, marks passwords, tokens and keys as secret, leaves out empty and `CHANGE_ME` values, and shows what is added or replaced before anything changes.
- **The desktop app can update in the background.** In Settings, About, set **New versions** to **Automatic**: a new version is then downloaded and checked while you work, and **Restart to update** installs it (on macOS it is also installed when you quit). **Ask first** stays the default. An install that fails keeps the download.
- **Desktop app: downloads work.** A tool's **Download** button saves into your Downloads folder and says where; on macOS nothing used to happen.
- **Desktop app started from the Dock or Finder** finds your own Python and other programs, as a terminal does.
- **Two browser tabs of Devvy** no longer undo each other's changes to tools, variables, favourites and settings.

## 2026-12-17.1 — Devvy: not just an API client

- **The API client comes first.** REST, GraphQL, gRPC, WebSocket and SSE in one collection, with environments, OAuth 2.0, pre-request and test scripts using Postman's `pm` API, and a collection runner with JUnit and HTML reports.
- **Switching from Postman or Insomnia?** Import your collections and environments, or an OpenAPI, HAR or curl file, from the upload icon above the collection.
- **Every tool around it.** The built-in tools, your own tools (any script, HTTP service or app) and workflows with schedules sit next to your requests, and AI agents in your editor can use them over MCP.
- **This extension is open source** (AGPL-3.0), and so is Dmeter. The website now leads with the desktop app and links each extension to its own Marketplace and Open VSX page and its source.

## 2026-12-15.2 — No more keychain password prompts on Mac

- **Devvy no longer asks for your Mac password.** Secret variables, database passwords and cloud sign-ins stay encrypted on your computer, with the key in your user folder instead of the keychain, so updates never ask again.
- **Saved secrets in an older version?** Variables, Connections and Database Studio show an **Unlock** button once. Press it to bring them over (macOS asks for your password one last time), or choose **Start fresh**.
- **Contribute instead of Pricing:** the website's Pricing page is now a Contribute page, with ways to help, sponsoring, and Enterprise for companies.

## 2026-12-15.1 — Devvy is now completely free. For everyone, forever.

- **Every tool, every feature, free.** PDF and Office tools, converters, API and data tools, workflows with schedules, the tool builder, device sync, split view and the MCP server for AI assistants. No plans, no locks, no upgrade prompts, no sign-up.
- **Still private.** Your files stay on your own computer, as always.
- **Need a tool we don't have? Ask, and we build it free.** Use **Request a tool** (the lightbulb in the sidebar, or the Help menu).
- **For companies:** AI tool authoring, AI workflow steps, team workspaces, private tool libraries, SSO and custom tools come as Enterprise. Talk to us at thedevvy.com/enterprise.
- **Like Devvy?** Sponsoring keeps it free: thedevvy.com/contribute.

## 2026-12-14.2 — Dmeter: JMeter-style load testing on k6

- **Devvy Perf is now Dmeter** (same extension, updates in place). Build test plans the JMeter way: thread groups, samplers, controllers, CSV data, extractors, assertions and timers, run on k6.
- **Open and save .jmx files.** Run existing JMeter plans on k6 and export back to JMX; anything not supported is kept as it is.
- **Run across machines over SSH.** Add nodes, install k6 on them, split the load, and see the combined results live; SSH tunnels and jump hosts included.
- **Live views** like JMeter's: Summary and Aggregate reports, graphs and View Results Tree, plus an HTML report. Start, Shutdown and Stop from the panel or the status bar.
- **Light on your editor.** k6 runs outside VS Code, memory stays flat on long runs, and runs stop cleanly on exit or recover after a crash.

## 2026-12-14.1 — Fewer macOS password prompts

- **One keychain item for all your secrets.** Connections, secret variables and database passwords now live in an encrypted vault with a single key in the keychain, so macOS asks at most once after an update instead of once per secret.
- **Your saved secrets move over automatically** the first time each one is needed.
- **No more stuck screens.** If a keychain prompt is waiting or was denied, Variables and Connections explain why and offer **Try again**.

**Do this:** after updating, choose **Always Allow** on the macOS prompt.

## 2026-12-13.1 — Devvy Perf: load, API, gRPC and SOAP tests with k6

- **Devvy Net Perf is now Devvy Perf** (same extension, updates in place). Build and run k6 load tests for REST, GraphQL, SOAP (from a WSDL), gRPC and WebSocket, with smoke, load, stress, spike, soak and breakpoint profiles.
- **Perf Hub.** Collections with scenarios and environments, a run queue with rerun and stop, a dashboard with trends, baselines and regression flags, and HTML, Markdown, JUnit and CSV reports.
- **Every speed check in one place.** Internet speed, HTTP timing, DNS, TCP connect, TLS handshake, WebSocket round trip and throughput.

## 2026-12-11.2 — UI Recorder records any website

- **Record in a window (desktop app).** API Studio's UI Recorder opens the site in a recorder window and keeps recording through page loads and logins: clicks, typing, choices and form submits, with Pause, Stop and click-to-assert. Passwords are never recorded.
- **Record with Playwright.** With the engine running, one button starts Playwright's own recorder and brings the steps back into Devvy when you close it.
- **Links open again in the desktop app.** "Open in browser" buttons now open your default browser.

## 2026-12-11.1 — Save any tab to a collection

- **Save to collection… is easy to find.** Right-click a tab, use the bookmark button next to the favourite star, the command palette, or Alt+S (Option+S on Mac). Pick a collection and folder, or update the item you saved before.
- **Many more screens keep their work.** JSON Explorer, Regex Studio, Diff, Code Playground, CSV grid and charts, DataFrame Studio, SQL on Files, LaTeX, Mermaid, the SSH tools and more now save what you typed and chose. Files you picked are named so you can choose them again; passwords are never saved.
- **Design and office screens too.** Design Studio, the résumé builder, PDF workspace and form filler, meme and collage makers, pixel art, teleprompter, viewers (where you were in the file) and more.
- **No more "cannot be saved".** Any other screen saves as a shortcut that reopens it.
- **Desktop app updates itself.** Each build now has its own version (2.0.24 onward). Settings → About → Check for updates; "Update now" downloads, checks and installs it. Installs on 2.0.0 need one last manual download.

## 2026-12-10.6 — Internet Speed Test and HTTP Timing (curl)

- **Internet Speed Test.** Download, upload, latency and jitter, plus latency under load (bufferbloat grade). Uses Cloudflare's public speed servers or your own. Live gauge, a result you can copy or save as a picture, and history with CSV export. Works on phones.
- **HTTP Timing (curl).** DNS, connect, TLS, time to first byte, transfer and total, over many runs and several URLs: min, median, p95, jitter and a waterfall. The desktop app runs curl for you; anywhere, it builds the curl command and reads what curl prints.
- **New VS Code extension: Devvy Net Perf.** The speed test and HTTP timing inside VS Code, "time the URL under the cursor", and the last result in the status bar. Small, no telemetry.

## 2026-12-10.5 — SSH toolkit: build, explain and check SSH commands, configs and keys

- **SSH Command Builder.** Pick a task (tunnel, jump host, copy files, rsync, keys…), fill in the values and get the exact command for Linux, macOS or Windows, with every flag explained and a live tunnel diagram.
- **Paste a command to understand it.** ssh, scp, rsync, sftp, ssh-keygen and more, explained flag by flag, with risky options flagged.
- **Config and server checks.** Lint `~/.ssh/config` and see the settings a host really gets; grade an `sshd_config`; rate algorithms.
- **Keys and host files.** Inspect and convert keys (OpenSSH, PEM, PuTTY PPK); tidy `authorized_keys`; find and remove hosts in `known_hosts`.
- **On your engine:** run a command on many servers at once, browse and edit files over SFTP, and test a connection step by step.

## 2026-12-10.4 — Design Studio: posters, posts, flyers and more, on your device

- **Design Studio.** Make posters, flyers, Instagram posts and stories, YouTube thumbnails, invitations, certificates, business cards, menus, logos, résumés and slides. Start from 50 original templates or a blank page.
- **A real editor.** Layers, text with effects and curved text, shapes, icons, emoji, picture frames, QR codes, tables and charts; snapping, alignment, grouping, undo; several pages per design.
- **Your brand in one click.** Save your colours, fonts and logo, then apply them to any design. 32 fonts download only when you use them.
- **Magic resize and export.** Turn a post into a story or a thumbnail, and export PNG, JPG, print-ready PDF with bleed and crop marks, SVG, GIF or MP4 slideshows.
- **Bulk create.** Fill a design from a spreadsheet: one certificate, badge or card per row. Designs are saved on your device and work offline.

## 2026-12-10.3 — More office formats, email, contacts and calendars

- **More document formats.** Convert OpenDocument (ODT, ODS, ODP), RTF, older Word, Excel and PowerPoint files, Apple Pages, Numbers and Keynote, XPS, Visio and Publisher files to Word, Excel, PowerPoint, PDF or pictures. Some older formats need the desktop app.
- **Email.** Turn EML and Outlook MSG emails into PDF or HTML with their attachments, and open MBOX archives to search, read and export messages.
- **Contacts and calendars.** Make vCards from a spreadsheet (Google and Outlook columns understood) and back, build a calendar (.ics) from a sheet with repeats and reminders, and turn any .ics into a sheet or a PDF agenda.
- **Slides to video.** Turn a PowerPoint into an MP4 or GIF with each slide's timing.
- **Pictures to Word or Excel.** Text recognition can now give you a Word document or an Excel table.

## 2026-12-10.2 — Sign PDFs, image to text, ebooks and creator tools

- **Sign a PDF.** In PDF Studio, draw, type or upload your signature, add initials, dates and text, place them on any page (or every page) and save a flattened PDF. Saved signatures stay on your device only if you ask.
- **Image to text.** Paste a screenshot or drop photos and get the text, a searchable PDF or a table as CSV. Works in bulk.
- **Ebooks.** Read EPUBs (and MOBI/AZW3), convert EPUB to PDF, text, Markdown or HTML, make an EPUB from Word, PDF, Markdown or HTML, turn MOBI/AZW3 into EPUB, and edit an ebook's title, author and cover. DRM-protected books are refused.
- **For creators.** Image to SVG (logos, line art, Cricut), a collage maker, a meme maker that keeps GIFs animated, YouTube thumbnails under 2 MB with a face cut-out, an Instagram grid and carousel splitter, and a teleprompter with mirror mode and remote-key control.
- Everything runs on your device; the text-recognition model downloads once, the first time you use it.

## 2026-12-10.1 — Convert anything, data science tools, and a cleaner tool list

- **Convert anything.** Drop a file or paste data and pick what it should become: JSON, YAML, TOML, XML, CSV, Excel, Parquet, Avro, MessagePack, Protobuf and more, any to any. Word, PDF, PowerPoint, images, audio, video and archives go through the existing converters. Drop many files to get a ZIP back.
- **Data science.** **DataFrame Studio** runs pandas on your CSV, Excel, JSON or Parquet file, with one-click group by, pivot, merge and clean-up that write the code for you. **SQL on Files** queries files with DuckDB. **Data Profiler** shows types, gaps, statistics and correlations and saves an HTML report. **Notebook Viewer** opens .ipynb files.
- **Installed only when you need them.** pandas, pyarrow and DuckDB download the first time a tool asks, after you agree, so the install stays small.
- **A cleaner tool list.** Duplicates are merged and preset-only entries are folded into one screen (for example, Case Converter is now one screen). Old names still find the same tool, and saved tabs, favourites and workflows keep working.
- **Fixes.** The résumé builder's "replace with example" and "clear" questions now show inside the app, so they work in VS Code.

## 2026-12-09.9 — Run tools in bulk from a spreadsheet or a folder

- **Run in bulk.** Tools marked **Bulk** have a **Run in bulk** tab: add a CSV, Excel or ODS sheet (or paste a list) and the tool runs once per row, or add many files or a folder and it runs once per file.
- **Your columns, your file names.** Columns are matched to the tool's fields by name, or pick them yourself; text results come back as new columns of the same sheet, and files come in one ZIP named from your columns, such as `{name}-{id}.png`.
- **Big lists, safely.** Up to 50,000 rows of text results or 5,000 files a run, with a progress bar, pause, cancel and **Retry failed**. A row that fails never stops the others, and every run ends with a summary sheet.
- **For example:** QR codes and barcodes from a product sheet, 10,000 GSTINs or IBANs checked, EMIs for every loan, a folder of photos resized, 200 PDFs compressed, Word files turned into PDFs. Search **bulk** to see them all.
- **Run Devvy: Run a Tool in Bulk…** to pick a tool and open it straight in Bulk. Everything runs on your computer.

## 2026-12-09.8 — Share tools and results to WhatsApp, Slack, Teams, email and more

- **Share a tool or Devvy.** Click **Share** in any tool's header, run **Devvy: Share…**, or right-click a tool in the Tools view. Send its page to WhatsApp, email, Slack, Teams, Discord, Telegram, LinkedIn, X or Reddit, copy the link, or show a QR code. With My team set, Share Devvy links to your team's page.
- **Share a result.** You see exactly what goes out and can edit it. A small result goes in the message. A larger one can go as a link that opens the tool with the same input on the other person's device. The data travels in the link itself, never on our server.
- **A warning before you share secrets.** If a result looks like it holds keys, tokens, emails or card numbers, Devvy says so and can redact them first.
- **Plain links, no tracking.** Nothing is sent until you choose where to share. A shared link fills in the tool but never runs it by itself.

## 2026-12-09.7 — New-tool updates by email, and optional anonymous usage counts

- **Get new-tool updates by email.** Run **Devvy: Get New-Tool Updates by Email…** (also in Get Help and in the app's Settings). Nothing is sent until you enter your address, and every email has a one-click unsubscribe link. Questions? Join the Devvy Discord.
- **Optional anonymous usage counts, off by default.** After you have used tools on 3 different days, Devvy asks once whether to share them. If you say yes, it sends one message a day: which built-in tools you used and how many times, with the date, the app, its version and your OS family.
- **Never your files.** The counts never include file names, contents, paths, what you typed, results, or any user or machine ID. Offline, the day's counts are dropped, not queued.
- **Never while VS Code telemetry is off,** whatever the setting says. Turn it on or off with **devvy.usageCounts** or in Settings, and see the exact message with **Devvy: Show What Usage Counts Send**.
- **Get Devvy for your team.** Join the teams waitlist from Home, next to Browse by team.

## 2026-12-09.6 — Request a tool in one click, and smoother updates

- **Request a tool without leaving Devvy.** Your request goes straight to us and you see "Thanks, we got it". Add your email if you want to hear when it is ready.
- **Fixed:** after Devvy updated in the background, changing Group by or My team could fail with "not a registered configuration". Your choice is now kept, and Devvy offers to reload the window to finish the update.

## 2026-12-09.5 — Browse by team and industry, and about 100 new tools for work

- **Your team's tools first.** Group the tool list by Category, Team or Industry, and pick your team (and industry) to pin its starter tools at the top. Run **Devvy: Choose My Team…** or use Settings.
- **Works in your country.** VAT / GST / sales tax for about 40 countries, take-home pay for India, the US, UK, Canada, Australia, UAE and Singapore, and IBAN, BIC, routing, sort code, ABN, GSTIN and PAN checks. Every rate shows its source and date.
- **Reconcile & Match.** Bank statement against your books, vendor statements, GSTR-2B, stock counts and marketplace payouts, plus fuzzy matching, duplicate finding and AR/AP ageing, on 100,000 rows in seconds.
- **Documents in bulk.** Label and barcode sheets from a spreadsheet, certificates, a different password per PDF, split a PDF by its text and name each file, compress to a target size, and passport photos.
- **Privacy and IT.** Anonymise spreadsheet columns, find secrets and tokens in logs, check card and national ID numbers, read email headers and DMARC reports, decode SAML, clean HAR files before sharing.
- **Calculators and video.** Property (yield, DSCR, stamp duty), quality (AQL, Cpk, control charts, OEE), depreciation, GPA/CGPA, A/B tests, and Social Video: watermark, join, reframe and check a video against each platform's limits.

## 2026-12-09.4 — Your editor's AI can now build with Devvy, not just use it

- **The AI can make things for you.** Ask it to save API requests, add environments and variables, build mocks with rules, save workflows and My tools, and add items to Collections. They appear in Devvy straight away.
- **And open them.** The AI can open any tool with its inputs filled in, open a saved item, or show a result in a Devvy tab.
- **You stay in control.** Changes are off until you turn them on with **Devvy: Let AI Make Changes…**, deletes need a confirmation, and **Devvy: Undo the AI's Last Change** puts things back. Secret values are never shown to the AI.

**Do this:** run **Devvy: Let AI Make Changes…**, then ask your AI: "Create an API collection Orders with GET and POST /orders, and a mock that returns 3 sample orders."

## 2026-12-09.3 — Database Studio, and an engine that stays light

- **Database Studio.** Connect to PostgreSQL, MySQL/MariaDB, ClickHouse, SQLite, MongoDB and Redis (DuckDB downloads on first use), browse the schema, run queries in tabs, cancel them on the server and export results. Passwords stay in your system keychain.
- **Settings → Engine.** See how much memory and CPU the engine uses, and stop, restart or free memory from there, or with **Devvy: Stop the engine**.
- **Light when you are not using it.** The engine now uses almost no CPU when idle, gives memory back, and stops by itself 15 minutes after you close the last Devvy tab (**devvy.engine.idleStopMinutes**). It starts again when a tool needs it.
- **Fixed:** scripts and document conversions no longer leave processes or temporary files behind.

## 2026-12-09.2 — The AI in your editor can use Devvy's tools, and a full Mock API workspace

- **The AI in your editor can use Devvy's tools.** Ask Copilot agent mode, Cursor, Windsurf, Antigravity, Claude Desktop or Claude Code to convert JSON to CSV, make a mock API or turn a Word file into a PDF. VS Code finds Devvy by itself; for the others run **Devvy: Connect AI Assistants…**. Everything runs on your computer.
- **Mock API workspace.** Your mocks in a list on the left, several open in tabs, routes with rules on headers, query, body and cookies, several responses per route, templates and a live log. Deleting a mock now works.
- **Report an issue from any tool.** A small link at the bottom right of every tool opens a ready-to-send GitHub issue, with error details and a screenshot if you tick them.
- **Settings take effect at once.** Changing the theme or the backend address updates open Devvy tabs without reopening them.

**Do this:** in Copilot agent mode, ask "what Devvy tools do you have for JWTs?" to try it.

## 2026-12-09 — Collections in the sidebar, and previews that run inside VS Code

- **Collections in the sidebar.** Save any Devvy tool tab into a collection with **Devvy: Save Tab to Collection…** (also in the tab's right-click menu), then reopen it later with everything you had filled in. Create collections and folders, rename and delete them from the **Collections** view. Collections and API Collections are now separate views, as in the desktop app: requests saved in the API Client are in **API Collections**.
- **Previews run inside VS Code.** The playgrounds, the LaTeX editor and PDF to HTML now show their live preview in the tool's tab.
- **Tools fit narrow editor panes.** Buttons and panels wrap instead of making you scroll sideways when a tool is open beside your code.
- **Mac engine.** The engine for the heavy tools (video, audio, OCR, Office to PDF) now runs on Macs with Apple silicon. Where there is no engine for your computer yet, Devvy says which computers are supported and which tools still work without it.
- **Faster.** Tools open in about a second instead of several.
- **Fixed:** "No view is registered" after the extension updated while VS Code was open. Devvy now offers to reload the window instead.

**Do this:** on a Mac, run **Devvy: Set up the engine** to get the heavy tools.

If Devvy helps you, a rating or a GitHub star helps others find it: [rate it on the Marketplace](https://marketplace.visualstudio.com/items?itemName=Devvy.devvy&ssr=false#review-details) (or [on Open VSX](https://open-vsx.org/extension/Devvy/devvy/reviews)) and [star it on GitHub](https://github.com/dineshrvl/devvy).
