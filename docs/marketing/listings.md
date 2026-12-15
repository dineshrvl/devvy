# Store and directory listings

> **Update, 15 December 2026:** Pro is retired. Devvy is completely free, the MCP server included; AI
> and company features are Enterprise ("Talk to us"). Where this file says Pro, it is out of date:
> [plans.md](../plans.md) is the source of truth.

Copy for every place Devvy Studio is listed. Numbers from `website/src/data/tools.json`
(1,056 tools, 1,008 in the browser, 758 of them entirely) and `extension/test-results.json` (140+ text tools on the selection).
Plans from [`../plans.md`](../plans.md).

---

## 1. VS Code Marketplace and Open VSX

Both read the same `extension/package.json` and `extension/README.md`; the README is the listing page.
Open VSX is where Cursor, Windsurf and VSCodium install from, so publish to both with the same .vsix
(`npm run publish:vscode`, `npm run publish:openvsx`).

### displayName

`Devvy Studio` (unchanged)

### Short description (`description`, ≤ 200 characters)

Kept as it is in `package.json` (154 characters); it already says what the extension does and is
specific:

> 800+ developer and document tools inside the editor: run them on your selection, and open
> spreadsheets, PDFs, Word and PowerPoint files in Devvy's viewers.

Alternative if the owner wants "free and open source" in search snippets (177 characters):

> 800+ developer and document tools in your editor, free and open source: run JSON, Base64, JWT, SQL
> and 130 more on your selection, and open Excel, PDF, Word and PowerPoint files.

### Keywords (≤ 30; 25 used, written to `package.json`)

```
json, json formatter, yaml, base64, jwt, sql formatter, regex, uuid, hash, timestamp,
case converter, encoder, csv, xlsx, excel, spreadsheet, pdf, pdf viewer, docx, pptx,
converter, formatter, developer tools, toolkit, offline
```

Why these: they are the jobs people search for (the selection tools and the custom editors), all
are real features, and none are competitor names (the Marketplace removes listings that keyword-stuff
other products' names).

### Categories (from the allowed Marketplace list)

Keep the current four: **Formatters**, **Data Science**, **Visualization**, **Other**.

- Formatters: JSON, SQL, YAML, HTML/CSS/JS formatting on the selection.
- Data Science: CSV and spreadsheet editors, data compare, statistics.
- Visualization: SheetVue charts, CSV charts, Mermaid diagrams in the app.
- Other: everything else.

Do not add "AI", "Chat" or "Machine Learning": no AI feature ships in the extension today.
(Allowed list for reference: AI, Azure, Chat, Data Science, Debuggers, Education, Extension Packs,
Formatters, Keymaps, Language Packs, Linters, Machine Learning, Notebooks, Other, Programming
Languages, SCM Providers, Snippets, Testing, Themes, Visualization.)

### Gallery banner (suggestion, not yet in `package.json`)

```json
"galleryBanner": { "color": "#0A0B0D", "theme": "dark" }
```

`#0A0B0D` is the site's dark canvas colour (`--canvas: 10 11 13` in `website/src/index.css`), so the
Marketplace header matches the website and the app's default dark theme, and the cyan d/ icon stands
out on it. Add it when the owner next edits `package.json` (it was left out here to avoid touching
other fields).

Other listing fields to check before publishing:
- `publisher` is `devvy`: the Marketplace publisher ID must exist and match (see `checklist.md`).
- `"private": true` is set. It only stops `npm publish`; confirm with `vsce package` and an Open VSX
  dry run that neither objects, and remove it if either does.
- `homepage` and `bugs` are not set. Suggested: `"homepage": "https://thedevvy.com"`,
  `"bugs": { "url": "https://github.com/dineshrvl/devvy/issues" }`.
- Screenshots/GIFs in the README must be HTTPS URLs (relative images are rewritten from the
  repository URL only if the repo is public).

---

## 2. Desktop stores and package managers

### Microsoft Store

**Product name**: Devvy Studio

**Short description** (Store limit 1,000; keep it to one paragraph):

> 800+ developer and document tools in one workbench: JSON, regex, JWT, cron, diff and hashes, a real
> Excel-compatible spreadsheet, PDF editing, image and media tools, and an API client. Tabs,
> favourites and a command palette, like your code editor. Most tools run entirely on your computer
> and work offline. Free and open source.

**Description**:

> Devvy Studio puts the tools developers and office workers reach for every day into one window.
> Open as many as you like in tabs, search across every tool with Ctrl+K, and keep working offline.
>
> QUICK TOOLS
> • JSON format, validate, sort and flatten; JSON to types for nine languages; YAML and XML
> • JWT decode, verify and sign; hashes from MD5 to BLAKE3; passwords, keys and certificates
> • Regex with plain-language explanations; cron for Unix, Quartz and AWS EventBridge
> • Diff and three-way merge; timestamps in every format; UUIDs and ULIDs; Base64, URL and hex
>
> FULL SCREENS
> • SheetVue: open and save real .xlsx, .xls, .ods and CSV with formulas, charts and pivot tables
> • PDF Studio: view, annotate, reorder pages, fill forms and sign
> • API client: REST, GraphQL, gRPC and WebSocket, with collections, environments, tests and a runner
> • Workflows: chain tools on a canvas and run them again
> • Tool builder: write your own tools in JavaScript; they run sandboxed next to the built-in ones
>
> PRIVATE BY DEFAULT
> Most tools run entirely on your computer and nothing is uploaded. Cloud tools talk directly to the
> service you connect, such as Google Drive.
>
> FREE AND PRO
> Devvy Studio is free and open source (GNU AGPL v3). Devvy Pro ($5 a month, or a one-time payment)
> adds heavy tools that run on your own machine (video and audio conversion, OCR, Office to PDF,
> background removal, PDF compression) and more; some Pro features are still coming soon. See
> thedevvy.com/contribute.

**Feature bullets** (Store "Product features", up to 20, ≤ 200 characters each):

1. 800+ developer and document tools in one window, with tabs, favourites and a Ctrl+K command palette
2. Most tools run entirely on your computer: nothing is uploaded
3. Works offline
4. JSON, YAML, XML, CSV and SQL formatting, validation and conversion
5. JWT decode, verify and sign; hashes; password, key and certificate generators
6. SheetVue spreadsheet: open and save real Excel files with formulas and charts
7. PDF Studio: annotate, reorder pages, fill forms and sign
8. API client for REST, GraphQL, gRPC and WebSocket
9. Workflows that chain tools together
10. Write your own sandboxed tools in JavaScript
11. Free and open source (GNU AGPL v3)

**Category**: Developer tools. **Price**: Free (in-app upgrade handled outside the Store; check
Store policy on external payment before listing; see `checklist.md`).

### Homebrew cask `desc` (≤ 80 characters)

Homebrew style: no leading article, no app name, no "for macOS", no trailing full stop.

> Developer and document tools in one workbench: JSON, PDF, sheets and API client

(79 characters.) Shorter alternative: `Workbench of developer and document tools that run locally` (58).

### Flathub (AppStream metainfo)

- `<name>`: Devvy Studio
- `<summary>` (Flathub asks for short, ideally under 35 characters, no trailing full stop, no app
  name): **`Developer and document tools`** (28)
- `<developer_name>`: [OWNER / ENTITY NAME]
- `<project_license>`: `AGPL-3.0-only` (check the exact SPDX id matches `LICENSE`; the `ee/` parts
  are commercial and must not be in the Flathub build if Flathub requires the whole app to be
  under the stated licence)
- `<categories>`: `Development`, `Utility`, `Office`
- `<description>`:

  > Devvy Studio is one workbench for the tools developers reach for every day: JSON, regex, JWT,
  > cron, diffs and hashes, an Excel-compatible spreadsheet, PDF editing, image tools and an API
  > client. Open tools in tabs, keep favourites, and find any tool with the command palette.
  >
  > Most tools run entirely on your computer and work offline. Write your own tools in JavaScript
  > with the built-in Tool builder, or chain tools together with Workflows.

- `<url type="homepage">`: https://thedevvy.com
- `<url type="bugtracker">`: https://github.com/dineshrvl/devvy/issues
- `<url type="vcs-browser">`: https://github.com/dineshrvl/devvy
- Screenshots: at least one, 16:9, PNG, hosted at a stable URL (see `checklist.md`).
- Content rating: OARS, all "none" (no social features, no in-app purchases inside the Flatpak if
  the licence key is bought on the website; otherwise mark `money-purchasing` mild).

---

## 3. GitHub repository

### Description (≤ 350 characters; shows on the repo page and in search)

> 800+ developer and document tools in one workbench: JSON, regex, JWT, PDFs, spreadsheets, images
> and an API client. Runs in your browser, on Windows, macOS and Linux, and in VS Code. Most tools
> run locally. AGPL.

**Website field**: https://thedevvy.com

### Topics (≤ 20)

```
developer-tools, devtools, json, jwt, regex, pdf, spreadsheet, xlsx, csv, api-client,
vscode-extension, tauri, react, typescript, privacy, offline-first, local-first,
productivity, toolkit, agpl
```

(20 topics; GitHub allows up to 20, lowercase with hyphens.)

### README headline (suggestion for the owner; not changed here)

The repo README still says "700+ developer and document tools in one desktop app". Suggested
replacement, consistent with the site:

> **800+ developer and document tools in one workbench: in your browser, on your desktop and in VS
> Code. Private by default, powerful when you need more.**
