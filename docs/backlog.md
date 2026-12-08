# Backlog: the fix-it slot

Everything reported by early users and the owner, plus what was already open, in the order it
will be done. Each item ends with how it is checked. Newest reports go in "Inbox" until sorted.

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

## Slot 2: buyers (no sign-up for everyone, an account for those who pay)

| # | Item | Notes | Check |
|---|---|---|---|
| 9 | "My licence" portal | Sign in by emailed link (no password) for anyone who bought: see plan, renewal date, invoices, devices (release one), cancel or update the subscription (Razorpay), download keys again | Buy, sign in by email link, see the licence and devices |
| 10 | Support from the portal and the app | "Contact support" with the licence attached; Pro requests marked priority | Message reaches admin@thedevvy.com tagged Pro |
| 11 | Subscription lifecycle | Renewal extends, failed payment warns, cancel ends at period end; emails for each | Razorpay test events walk through each state |

## Slot 3: reach

| # | Item | Notes | Check |
|---|---|---|---|
| 12 | MCP server | Devvy tools as an MCP server for VS Code/Cursor/Claude agents, local, over the engine. Decision needed: free locally, or Pro/Enterprise (today: Enterprise) | An agent lists and runs a tool |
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
