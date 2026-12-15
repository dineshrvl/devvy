# Backlog: the fix-it slot

> **Update, 15 December 2026:** Pro is retired. Devvy is completely free, the MCP server included; AI
> and company features are Enterprise ("Talk to us"). Where this file says Pro, it is out of date:
> [plans.md](plans.md) is the source of truth.

Everything reported by early users and the owner, plus what was already open, in the order it
will be done. Each item ends with how it is checked. Newest reports go in "Inbox" until sorted.

## Slot 0: fortify (the 2026-12-08 repo review), before anything else

Source: the two-axis review of `e96b463` (Standards and Spec, 157 findings). Done in this order:

| # | Area | What | Check |
|---|---|---|---|
| 0.1 | Security, backend | Caller address from one trusted helper (X20) for every limit; drop `temp_license_activator.py`; Command steps never inherit `DEVVY_RUNNER_TOKEN`; outbound URLs (`/pdf/sign`, HTTP/WebSocket/gRPC proxies) refuse private and link-local addresses on public and paired-web requests; uploads streamed to disk before the size test (pdf, ocr, image); pixel limit before decode; OCR honours the chosen pages and DPI; Drive resumable upload bounded; secrets temp file `O_EXCL`; Dropbox folder names checked; the schedule Pro rule in one place; `DEVVY_PUBLIC` set by compose, not baked into the image | New backend tests per item; the public-guard wiring test runs instead of skipping |
| 0.2 | Security, app and extension | Workflow runner: JS steps in a separate realm that cannot reach `process` (escape reproduced); desktop file access limited to what the user picks, and a CSP for the webview; the extension's engine key only reachable by the engine's origin (`connect-src`); extension type-checked in its build | The escape probe in a test; Tauri scope test; CSP test |
| 0.3 | Gates | Staging runs studio `tsc` + `vitest`, extension `tsc`, `src/legacy` brought into type-checking step by step, generated docs compared (`WRITE_DOCS=1` + `git diff --exit-code`), notices scan (npm + Cargo + Python, failing closed). Note: build-web.sh now gates on studio tsc (also tsconfig.legacy.json: the .ts/.tsx under src/legacy, 0 errors; its 53 .js/.jsx stay unchecked) + vitest + notices --check (npm, and Cargo crates found in Cargo's cache; uncached crates are a warning) + extension tsc. Left: generated-docs diff, Python notices in the gate | A failing test or type error stops the deploy |
| 0.4 | Truth: what leaves the device | One locality helper from mode data (`runsOn`, `usesBackendWhenAvailable`, `prefer`) used by the drop zone, footer, help, tool pages and the website; device-first where a screen promises it (PDF search, Word export, TIFF/HEIC with "this device only"); hosted refusals named as refusals, not "backend not running" | A test reads every mode's locality against its sentence |
| 0.5 | Correctness | Redaction (rotated text, case on built-in patterns, truncation), image export hang, contrast picks (one WCAG helper), schedule exports (`*/45`, YAML env), cron 0-7, finance rounding, branch name length, regex extract, chart "Other", JSON search cap, sheet `#NAME?`, Office scrub on bad XML, PowerPoint Save As, unit precision, docs drift (`engine.md`, Cron Manager, AI chat copy) and the rest of the per-lane rows | Each fix lands with the probe from the review as a test |
| 0.6 | Standards | Duplicates that drifted first (X14: HTTP executors, type inference, sandbox console, `findMode`), then heavy work to workers (X4), caps on page loops (X8), tool folders matching categories (X2), catalogue coverage (X3) | Same answer from every copy; UI stays responsive on big files |

## Slot 1: VS Code parity and polish (what users hit first)

| # | Item | Notes | Check |
|---|---|---|---|
| 1 | Engine setup in VS Code | "Set up the engine" reported not working. Reproduce on a clean machine (Windows, Linux, macOS), fix download/start, clear errors. Old engines on port 8001 (a removed desktop app) must not take over | Fresh VS Code profile: setup succeeds, Engine status shows "started by this window" |
| 2 | Favourites visible | Star in the tool header and a Favourites group in the tools view, in step with the app | Star a tool: it shows under Favourites in the sidebar and the app |
| 3 | Collections in VS Code | API collections (requests, gRPC steps) reachable from the sidebar and a command | Save a request, find it in the sidebar, run it |
| 4 | Tab options | Rename a tab, duplicate, close others; names kept across reloads | Rename a gRPC tab, reload the window, name kept |
| 5 | Full screen | A command and header button: maximise the editor group / zen mode for a tool | Button and command both work |
| 6 | Tool load time | Measure first paint per tool in the webview; preload the shell, cache chunks, keep panels alive when hidden | Target: under 500 ms for a warm tool, under 1.5 s cold |
| 7 | Feature audit: app vs VS Code | One table of every app feature and where it lives in VS Code (sidebar, command, settings), filling the gaps found | Table in docs/guide, no "missing" rows |
| 8 | gRPC through a corporate proxy | Engine honours the system/HTTPS proxy for native gRPC if Postman works and Devvy does not | Call via a proxy succeeds |
| 9 | Workflows: any tool fits, by contract | Every tool mode declares what it takes and gives (text, number, JSON, table, file, files) and whether it can run without a person (no viewer-only screens in a run). A catalogue test lists every mode as workflow-ready or not with the reason; files flow as references, not copies, so large files do not sit in memory; tools with several outputs expose each as a port; per-item runs over files and table rows | The test: every mode either runs headless on sample input of its declared type or says why not |

## Slot 2: buyers (no sign-up for everyone, an account for those who pay)

| # | Item | Notes | Check |
|---|---|---|---|
| 9 | "My licence" portal | Sign in by emailed link (no password) for anyone who bought: see plan, renewal date, invoices, devices (release one), cancel or update the subscription (Razorpay), download keys again | Buy, sign in by email link, see the licence and devices |
| 10 | Support from the portal and the app | "Contact support" with the licence attached; Pro requests marked priority | Message reaches admin@thedevvy.com tagged Pro |
| 11 | Subscription lifecycle | Renewal extends, failed payment warns, cancel ends at period end; emails for each | Razorpay test events walk through each state |

## Slot 3: reach

| # | Item | Notes | Check |
|---|---|---|---|
| 12 | MCP server | Devvy tools as an MCP server for VS Code/Cursor/Claude agents, local, over the engine. Decided: Pro for now, built so a policy toggle makes local MCP free (no code change) | An agent lists and runs a tool |
| 13 | Claude marketplace listing | Package the MCP server (and skills) as a Claude plugin, submit | Installs from the marketplace |

## Already open (carried over)

| # | Item | Notes |
|---|---|---|
| 14 | macOS build | Owner builds on a Mac (deploy/build/build-mac.sh); then the website switches from "Coming soon" |
| 15 | Release asset updates | Nightly release replaces the website's .vsix and installers; the runner must be online |
| 16 | Private repo split | Licence server, payments, business docs out of the public repo |
| 17 | API Client "Remember on this device" into the keychain | Like secret variables |
| 18 | Tool packs beyond script tools | HTTP service and web-app tools in packs |
| 19 | Engine extras on first use | ffmpeg, Tesseract, LibreOffice, background removal |
| 20 | Code signing, auto-update | Owner buys certificates; then signed updates |
| 21 | Pro "coming soon" features | Batch and watch folders, AI tool authoring, device sync, split view |

## Inbox (reported, not yet sorted)

- "Bunch of glitches": owner to send them as found; each one gets a row above.
