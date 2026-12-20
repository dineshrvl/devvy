# Devvy Studio for VS Code

Free and open source (AGPL-3.0). No account, no ads, no telemetry. [Home page](https://dineshrvl.github.io/devvy/) · [Source](https://github.com/dineshrvl/devvy)

## The AI in your editor can use Devvy's 300 developer tools

Install Devvy and the AI assistant you already use (Copilot agent mode, Cursor, Windsurf, Antigravity, Claude Desktop, Claude Code) can call Devvy's tools over MCP, on your own computer. Just ask in chat:

- *"Format this JSON and convert it to CSV."*
- *"Make a mock API for /users that returns 3 users."*
- *"Convert ~/Documents/report.docx to PDF."*
- *"Compress these screenshots to WebP, under 200 KB each."*
- *"What tools do you have for JWTs?"*

The assistant can search and run about 300 catalogue tools (JSON, CSV, YAML, SQL, encoders, hashes, JWT, regex, Excel, Word, PDF…), convert Office documents to PDF, read the text of a PDF, convert, compress and resize images, create, list and delete local mock APIs, and read your Collections with secrets hidden. Sending web requests and running your saved workflows are there too, off until you turn them on.

**Turn it on:**

- **VS Code (Copilot agent mode, 1.101+):** nothing to do. **Devvy** appears in VS Code's MCP servers (**MCP: List Servers**, or the tools button in agent mode).
- **Cursor, Windsurf, Antigravity:** run **Devvy: Connect AI Assistants…**, tick the editor, check the entry it shows, press **Connect** and restart that editor.
- **Claude Desktop, Claude Code:** the same command writes their config after showing you the exact entry; **Undo** takes it back.

The tools run in Devvy's engine: set it up once with **Devvy: Set up the engine**.

**Why tools, if the AI can do it?**

- Big files never enter the chat, so you save tokens and the context stays clean.
- Exact, tested results every time.
- What it makes is saved in Devvy and keeps working after the chat: collections, mocks, workflows.
- Scheduled workflows run with no AI and no tokens.
- Your data stays on your computer.

Results longer than 8 KB (`devvy.ai.inlineLimitKB`) are saved to a file and the AI gets the path, a preview and a summary; **Devvy: Engine status** shows how many tokens that kept out of its context today.

**Safe by default:** the tools are served only on your computer (127.0.0.1) and need the engine's key, and requests from web pages are refused even with it. Tools that reach the network or run code stay off until you allow them (**Devvy: Choose Which AI Tools May Reach the Network or Run Code…**), and catalogue tools run with no network access. Passwords, tokens and keys in your Collections are hidden, and no key is written into another program's settings. Your editor still asks before each call unless you tell it not to; `devvy.ai.enabled` turns it all off. Full guide: [AI assistants](https://github.com/dineshrvl/devvy/blob/main/docs/guide/ai-assistants.md).

## Build with Devvy

The assistant can also build things in Devvy for you, once you allow it (**Devvy: Let AI Make Changes…**). Every change shows up in Devvy as it is saved, and **Devvy: Undo the AI's Last Change** takes it back. Try, one at a time:

1. *"Create an API collection Orders with GET /orders and POST /orders against {{baseUrl}}, and an environment local with baseUrl=http://localhost:4000."*
2. *"Create a mock for it returning 3 sample orders, and a 400 when the body has no items."*
3. *"Run GET /orders against the mock."*
4. *"Open the JSON formatter with that response."*
5. *"Undo the last change."*

## Everything else

**800+ developer and document tools inside your editor, and counting.** Format JSON, decode a JWT, convert YAML or change case on the text you have selected, without leaving the editor. Open Excel, CSV, PDF, Word and PowerPoint files in Devvy's own editors. Open the full Devvy Studio app in a tab when you need more.

Works in VS Code, Cursor, Windsurf, VSCodium and other editors built on VS Code. Free and open source (AGPL-3.0). The text tools run on your computer, and nothing is sent anywhere.

**Getting started:** after installing, the **Get started with Devvy Studio** walkthrough opens once and ticks off each step as you do it (set up the engine, let your AI use Devvy, open a tool, star a favourite, run a tool on the selection, save a tab to a collection). Open it again any time with **Devvy: Get Started**; **Devvy: What's New** shows what changed in each update.

<!-- SCREENSHOT: run-on-selection.gif (select JSON, Ctrl+Alt+D, pick "JSON formatter", result replaces the selection) -->

## Features

| | Plan |
|---|---|
| Run 140+ text tools on your selection (JSON, Base64, JWT, SQL, YAML, case conversion and more) | Free |
| SheetVue spreadsheet editor for `.xlsx`, `.xlsm`, `.xls`, `.ods` (`.xlsx` saves back to the file, the others save as a new `.xlsx`); `.csv` and `.tsv` on request | Free |
| PDF Studio: view, annotate, fill forms, reorder pages, sign | Free |
| Word and PowerPoint viewers (read only) | Free |
| The full Devvy Studio app in an editor tab, and every tool in the activity bar | Free |
| Request a tool: need a tool we don't have? Ask in a GitHub issue, filled in for you | Free |
| Database Studio: connections to PostgreSQL, MySQL and MariaDB, ClickHouse, SQLite, DuckDB (also to query CSV, Parquet and Excel files), MongoDB and Redis; schema browser, query tabs with autocomplete, results export, read-only connections, passwords in the system keychain | Free |
| Heavy tools on your own machine: video and audio, OCR, Office to PDF, background removal, PDF compression, LaTeX | Free |
| One-click setup of the engine that runs the heavy tools, started and stopped with VS Code | Free |
| New tools, for everyone as soon as they are released | Free |
| Batch and automation (whole folders, watch folders, schedules), sync across your devices, split view, pinned tabs | Free |
| Tool builder: your own tools as scripts, fronts for your own HTTP services or web apps of your own | Free |
| Tool access by role: turn tools off for a role, with an admin lock | Free |
| MCP server: let Claude and other AI assistants run your tools | Free |
| AI tool authoring and AI steps in workflows | Not in this extension: part of the commercial desktop edition |
| Custom tools built for a company, private tool distribution, workspaces, SSO, audit, white-label | Not in this extension: part of the commercial desktop edition |

**Free and open source**: every tool, the heavy ones too, automation and the MCP server, with no sign-up. The code is on [GitHub](https://github.com/dineshrvl/devvy) under AGPL-3.0; see [how to contribute](https://github.com/dineshrvl/devvy/blob/main/CONTRIBUTING.md).

## Run a tool on your selection

Select some text and press **Ctrl+Alt+D** (**Cmd+Alt+D** on macOS), or right-click and choose **Devvy: Run Tool on Selection…**. Pick a tool, for example *JSON formatter*, *Base64 encode*, *JWT decoder*, *SQL formatter* or *YAML to JSON*, and choose what to do with the result:

- replace the selection,
- insert it below,
- open it in a new tab,
- or copy it.

Nothing selected? The tool runs on the whole file. Each of several selections is processed on its own. **Ctrl+Alt+Shift+D** runs the last tool again. Set `devvy.selectionResult` to stop being asked what to do with the result.

About 140 text tools run directly in the editor, with no window and nothing sent anywhere. The few that need a browser engine (SVG tools, Markdown to HTML, HTML cleaning) run in the tool's own tab, which opens beside your editor.

## Open documents in Devvy's viewers

| File | Opens in | Saves back to the file |
|---|---|---|
| `.xlsx` | SheetVue spreadsheet editor | Yes |
| `.xlsm`, `.xls`, `.ods` | SheetVue spreadsheet editor | Saved as a new `.xlsx`, so the original stays as it is (macros in `.xlsm` are not kept) |
| `.csv`, `.tsv` | SheetVue, via **Open with Devvy** or **Reopen Editor With…** (they still open as text by default) | Yes |
| `.pdf` | PDF Studio: view, annotate, fill forms, reorder pages, sign | Edits are saved as a new file |
| `.docx` | Word viewer | Read only |
| `.pptx` | PowerPoint viewer and presenter | Read only |

Double-click a file in the Explorer, or right-click it and choose **Open with Devvy**. In a spreadsheet, **Ctrl+S** (**Cmd+S**) or the sheet's Save button writes the file.

## Tools in editor tabs

Every tool opens in an editor tab of its own, named after the tool and with its icon, showing just the tool. Split, drag and close them like any other tab; opening a tool that is already open shows its tab. Tool tabs come back with their state when you restart the editor.

The Devvy icon in the activity bar is a tool browser: your favourites, the tools you opened recently, and every tool by category. Click a tool to open it; right-click to open it to the side or add it to your favourites. The search button (or **Devvy: Open Tool…**) searches every tool. Downloads from any tool become a save dialog.

The **Collections** view below it lists your collections of saved tool tabs, with their folders. Click a saved item to open its tool with the saved state. Create collections and folders, rename and delete from the view, and save the tab in front with **Devvy: Save Tab to Collection…** (also in the tab's right-click menu). Collections are kept in the Devvy data folder, need no engine, and are the same in Devvy Studio's Collections pane and every VS Code window.

The **API Collections** view below that lists the requests and gRPC steps you saved in the API Client, by folder. Click one to open it in the API Client (or the gRPC Tester), or use **Devvy: Open Collection…**.

**Devvy: Environments and Variables** and **Devvy: Settings** open in tabs of their own too (also from the two buttons at the top right of every tool). **Devvy: Open Devvy Studio** still opens the whole app, with its own tabs and sidebar, in one editor tab.

Devvy follows your editor's light or dark theme (`devvy.theme` to fix one).

## Commands

Open the Command Palette (**Ctrl+Shift+P** / **Cmd+Shift+P**) and type "Devvy".

| Command | What it does |
|---|---|
| **Devvy: Open Tool…** | Searches every tool and opens the one you pick in its own tab. |
| **Devvy: Open Tool to the Side…** | The same, in the editor group to the side. |
| **Devvy: Environments and Variables** | The environments and `{{variables}}` tools use, in a tab. |
| **Devvy: Settings** | Devvy's settings (plan, theme, tool packs), in a tab. |
| **Devvy: Settings: My Tools** | Your own tools: make one (it opens in the Tool Builder), import, export, delete. Stored on this computer, never on Devvy's servers. |
| **Devvy: Settings: Tool Access** | Roles, which tools each may use, the active role and the admin lock. A tool turned off for the active role leaves the tool browser, Open Tool and Run Tool on Selection. |
| **Devvy: Open Devvy Studio** | Opens the full app in an editor tab. |
| **Devvy: Run Tool on Selection…** | Runs a text tool on the selection (or the whole file). **Ctrl+Alt+D** / **Cmd+Alt+D**. |
| **Devvy: Run Last Tool Again** | Repeats the last tool. **Ctrl+Alt+Shift+D** / **Cmd+Alt+Shift+D**. |
| **Devvy: Open Selection in a Tool…** | Opens a tool in its tab with the selection (or the whole file) as its input, so you can change options and see the result there. |
| **Devvy: Open with Devvy** | Opens a spreadsheet, CSV, PDF, Word or PowerPoint file in Devvy's editor. |
| **Devvy: Backend Status** | Shows whether the heavy tools are available. |
| **Devvy: Connect AI Assistants…** | Lets Cursor, Windsurf, Antigravity, Claude Desktop and Claude Code use Devvy's tools: shows the entry it will add to each one's MCP config, then writes it. |
| **Devvy: Undo Connecting AI Assistants** | Removes the entries the last connect wrote. |
| **Devvy: Choose Which AI Tools May Reach the Network or Run Code…** | Turns on sending web requests and running saved workflows for AI assistants (off by default). |
| **Devvy: Set up the engine** | Sets up the engine that runs the heavy tools on your computer. Free, one click. |
| **Devvy: Request a Tool…** | Need a tool we don't have? Opens a GitHub issue filled in with what you type. Also in the Tools view's title bar. |
| **Devvy: Share…** | Shares a tool, Devvy, or (in a tool tab) a result to WhatsApp, email, Slack, Teams and more. You edit the message first; nothing is sent until you pick where. |
| **Devvy: Diagnostics** | Runs a self-test and shows the results, for bug reports. |
| **Devvy: Get Started** | Opens the getting-started walkthrough. |
| **Devvy: What's New** | Shows what changed in each update. |

## Settings

| Setting | Default | What it does |
|---|---|---|
| `devvy.selectionResult` | `ask` | What Run Tool on Selection does with the result: `ask`, `replace`, `insertBelow`, `newTab` or `copy`. |
| `devvy.backendUrl` | `http://127.0.0.1:8001` | Address of the Devvy backend. Media, OCR, LaTeX and Office to PDF tools need it; everything else runs without it. Reopen Devvy views after changing it. |
| `devvy.checkBackend` | `true` | Show whether the backend is running in the status bar. |
| `devvy.showWhatsNew` | `true` | After an update, one small message says what changed, with a **What's new** button. |
| `devvy.askForRating` | `true` | Once, after a few days of use, asks whether you would rate Devvy Studio (a second "Not now" ends it). Nothing is sent anywhere. |
| `devvy.theme` | `auto` | Devvy's colours: follow the editor theme, or always `light` or `dark`. |
| `devvy.previewHosts` | none | Extra origins that previews (the playground, HTML outputs, other preview frames) may load scripts, stylesheets, fonts, media and requests from, such as `https://cdnjs.cloudflare.com`. When the editor's content policy blocks a host in a preview, the preview offers to add it here. Only `https` origins are accepted (`http` for localhost). Changing it reloads open Devvy views. |
| `devvy.ai.inlineLimitKB` | `8` | The longest tool result handed to an AI assistant in the chat, in KB. Longer results are saved in Devvy's output folder and the AI gets the path, a preview and a summary. |

## Heavy tools and the backend

Most tools run entirely on your computer. Media conversion (FFmpeg), OCR, LaTeX, Office to PDF, background removal, PDF compression and a few network tools need the Devvy backend, which also runs on your computer. These heavy tools are free: set up the engine (free, one click) to run them.

The status bar shows whether the backend is running; click it (or run **Devvy: Backend Status**) for details. The first time you use a heavy tool, the extension offers to set up the engine (or run **Devvy: Set up the engine**); it then starts and stops it with VS Code. To use a backend you run yourself (see the [repository](https://github.com/dineshrvl/devvy)), point `devvy.backendUrl` at it.

## Privacy

Tools run on your computer and work offline. Your files and data never leave it. The extension has no account, no ads, no usage counts and no telemetry of any kind.

What it contacts by itself, all on GitHub:

- **github.com** (and GitHub's download host for release files): the engine's release list (`engine.json` of this repository's [latest release](https://github.com/dineshrvl/devvy/releases/latest)) when you set up the engine and about once a day after that, and the engine download itself, which is checked against the SHA-256 in that list before it is used.
- **dineshrvl.github.io**: the list of signed tool packs (`packs/index.json` on this project's GitHub Pages site), at start and at most every six hours. A pack is installed only if its signature is valid.

What a tool contacts when you use that tool, and only then:

- **api.frankfurter.dev** and **api.frankfurter.app**: exchange rates, in the currency tools.
- **cdn.jsdelivr.net** and **webr.r-wasm.org**: the Python, Ruby, Lua and R runtimes of the API client's script runners. Previews (the playground, HTML outputs) also load scripts, stylesheets and fonts from cdn.jsdelivr.net when the preview uses it.
- **speed.cloudflare.com**: the Internet Speed Test's default server.
- **Hosts you allow for previews** (`devvy.previewHosts`): the playground and HTML previews load scripts, stylesheets and fonts from those addresses, only after you allow them in a preview or add them to the setting.
- The addresses you type yourself: API requests, database connections, SSH hosts and the like go where you send them, through the engine on your computer.
- Optional downloads the engine asks about first (pandas, DuckDB, the text-recognition model) come from their own public sources.

What opens in your browser, when you choose it:

- **Request a Tool…** and **Report a Bug** open a new GitHub issue, filled in. Nothing is sent until you submit it there.
- **Share** sends nothing itself: it opens the share page you pick (or copies the message) with a plain link and no tracking.

The same list, kept up to date: [Privacy](https://dineshrvl.github.io/devvy/#privacy).

## Tools are never finished

Missing a tool? Run **Devvy: Request a Tool…**: it opens a GitHub issue with what you typed, for you to submit. Requests are public, and people vote on them in the [ideas board](https://github.com/dineshrvl/devvy/discussions/categories/ideas). Or build it: the Tool Builder makes your own tools, and [pull requests are welcome](https://github.com/dineshrvl/devvy/blob/main/CONTRIBUTING.md). New tools reach everyone with the extension's updates.

## Get help, report a bug

- **In VS Code:** run **Devvy: Get Help / Report an Issue** (also in the Devvy view's `…` menu). "Report a bug" opens a GitHub issue with your Devvy and VS Code versions filled in.
- **Questions and ideas:** [Discord](https://discord.gg/N4AWwxfkE)
- **Bugs and tool requests:** [GitHub issues](https://github.com/dineshrvl/devvy/issues)

If Devvy helps you, a rating or a GitHub star helps others find it: [rate it on the Marketplace](https://marketplace.visualstudio.com/items?itemName=Devvy.devvy&ssr=false#review-details) (or [on Open VSX](https://open-vsx.org/extension/Devvy/devvy/reviews)) and [star it on GitHub](https://github.com/dineshrvl/devvy).

## Links

- Home page: [dineshrvl.github.io/devvy](https://dineshrvl.github.io/devvy/)
- Source and issues: [github.com/dineshrvl/devvy](https://github.com/dineshrvl/devvy)
- Contribute: [CONTRIBUTING.md](https://github.com/dineshrvl/devvy/blob/main/CONTRIBUTING.md)
- Build from source: [dineshrvl.github.io/devvy/#build](https://dineshrvl.github.io/devvy/#build)
- Dmeter, the load-testing extension: [Marketplace](https://marketplace.visualstudio.com/items?itemName=Devvy.devvy-net-perf) · [Open VSX](https://open-vsx.org/extension/Devvy/devvy-net-perf)
- Community: [Discord](https://discord.gg/N4AWwxfkE)

## Licence

AGPL-3.0. See LICENSE and THIRD_PARTY_NOTICES.md.
