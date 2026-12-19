# Changelog

## December 2026 (current release)

The newest changes are at the top. Updates install automatically; run **Devvy: What's New** for a short summary of each update.

- **Free and open source, with its home on GitHub.** The extension's home page, guides and release notes are at https://dineshrvl.github.io/devvy/. **Request a Tool…** opens a GitHub issue; the engine is listed in this repository's GitHub Releases and checked against its SHA-256; there are no usage counts and no mailing list.

- **Completely free, for everyone.** Every tool, automation and schedules, the tool builder, split view, sync, tool access and the MCP server, with no plans, locks or sign-up. New **Request a Tool…** command, on the Tools view title bar and its welcome page.

- **UI Recorder**: Playwright codegen from the app, with the steps brought back into Devvy.

- **Collections**: Save to collection… from the tab menu, tool header, palette and Alt+S; screen tools save their state or a shortcut.

- **Network performance**: Internet Speed Test (download, upload, latency, jitter, bufferbloat) and HTTP Timing (curl phases, repeats, jitter, waterfall); a separate **Dmeter** extension for VS Code (JMeter-style load testing on k6).

- **SSH toolkit**: command builder and explainer, config linter, sshd_config audit, key inspector and converter, authorized_keys and known_hosts editors; multi-host runner, SFTP browser and connection test on the engine.

- **Design Studio**: a template-based design editor (50 templates, brand kit, magic resize, PNG/JPG/PDF/SVG/GIF/MP4 export, bulk create from a sheet).

- **Office formats**: ODT/ODS/ODP, RTF, DOC/XLS/PPT, Pages/Numbers/Keynote, XPS, Visio and Publisher conversions; PowerPoint to MP4/GIF; image to Word/Excel.
- **Email Converter** (EML/MSG to PDF/HTML, MBOX viewer) and **Contacts & Calendar** (CSV/Excel ↔ vCard, sheet ↔ ICS).

- **Sign PDF** in PDF Studio: drawn, typed or uploaded signatures, initials, dates, on every page, flattened.
- **Image to Text** (OCR for photos and screenshots), **EPUB Reader** and **Ebook Converter** (EPUB, MOBI/AZW3, PDF, Word, Markdown, HTML).
- **Creator tools**: Image to SVG, Collage Maker, Meme Maker, thumbnail and cover templates, Instagram grid and carousel splitter, Teleprompter.

- **Convert anything**: one screen that converts data, documents, images, audio, video and archives between formats, any to any where possible.
- **Data science**: DataFrame Studio (pandas), SQL on Files (DuckDB), Data Profiler and Notebook Viewer (also under Open With for .ipynb). pandas, pyarrow and DuckDB install on first use.
- **Tool list clean-up**: duplicate tools merged, presets folded into their screen, a few novelty modes removed; every old id still opens. About 190 tools and 640 modes.

- **My team**: set `devvy.myTeam` (and optionally `devvy.myIndustry`), or run **Devvy: Choose My Team…**, and a pinned "For <team>" section with that team's starter tools tops the Tools view. The Devvy app in its tabs shows the same section and keeps the same choice, both ways. Both settings, and `devvy.tools.groupBy`, go with Export / Import.
- A **Get started with Devvy Studio** walkthrough opens once after installing (**Devvy: Get Started** any time). After an update, one small message says what changed (**Devvy: What's New**, `devvy.showWhatsNew`). After a few days of use, Devvy asks once whether you would rate it (`devvy.askForRating`).

- Every tool opens in an editor tab of its own, with the tool's name and icon and just the tool in it (no app sidebar, tab bar or status bar). Opening an open tool shows its tab. Tool tabs come back after a restart.
- The Devvy view is a tool browser: Favorites, Recent and every tool by category, with icons. Right-click: Open, Open to the Side, Add to or Remove from Favorites. A search button searches every tool.
- Settings and Environments and Variables open in tabs of their own.
- Tools that need a browser engine for Run Tool on Selection run in their own tab instead of the full app.
- **Open Devvy Studio** still opens the whole app in one tab.
- Favourites stay in step: starring a tool in its header or in the Devvy view shows in both, and in every open Devvy tab.
- An **API Collections** view lists the API Client's saved requests and gRPC steps by folder. Click one to open it, or use **Devvy: Open Collection…**. Requests you save in a tab appear at once.
- A **Collections** view lists your collections of saved tool tabs, with their folders. Create, rename and delete them there, and save the tab in front with **Devvy: Save Tab to Collection…**. Collections and API Collections are separate views.
- Tool tabs can be renamed, duplicated and closed together (**Rename Tab…**, **Duplicate Tab**, **Close Other Devvy Tabs**), from the tab's menu or the command palette. Names are kept when the window reloads.
- Full screen: a button in each tool's header and in the tab's title bar maximises the editor group (again to restore); **Zen Mode for the Devvy Tab** hides the rest of VS Code.

## Earlier (first release)

First release: run tools on the selection, Devvy viewers for spreadsheets, PDF, Word and PowerPoint, the full app in a panel, tools in the sidebar, backend status.
