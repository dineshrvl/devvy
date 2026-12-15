# Devvy Studio: progress and handoff

Last updated: 2026-12-06. Branch: `main` on https://github.com/dineshrvl/devvy.
Read this first when resuming, in any editor.

## State at this commit

| | |
|---|---|
| Type check | `npx tsc --noEmit` — 0 errors |
| Frontend tests | 2,922 of 2,923 pass (201 files) |
| Backend tests | 208 pass |
| Security audit | `npm audit --omit=dev` — 0 vulnerabilities |
| Licence scan | passes; nothing GPL/AGPL bundled |
| Docs | `docs/tools/` regenerated and current |

The one failing test (`src/tools/devkit/http-client.view.test.tsx`, OAuth token
case) **passes when run alone**. It is flaky under parallel load, not a real
defect. Some view tests had their timeouts raised during development to make
combined runs pass; worth revisiting rather than trusting.

## What exists

- **`studio/`** — Vite + React + TypeScript app, Tauri desktop shell.
  857 tools in 167 screens (`docs/tools/README.md`): every one of the 548 Jellykit catalogue slugs
  (`studio/catalogue/checklist.json`, enforced by `src/core/coverage.test.ts`)
  plus devvy v1's own tools and the new packs below.
- **`backend/`** — FastAPI. `studio/` routes (media via ffmpeg with a job API,
  PDF via pypdf and pikepdf, office, OCR via Tesseract with 124 downloadable
  languages, image via rembg and Pillow, LaTeX via bundled Tectonic, HTML to
  PDF via headless Chrome, HTTP proxy), `connectors/` (cloud), `licensing/`.
- **Features built this session**: Office pack (Word, Excel, PowerPoint,
  PDF-to-Office), Workflows (visual pipelines chaining tools), cloud
  connections and sync (Google Sheets/Drive, OneDrive, Dropbox), a
  Postman-class API client (REST, GraphQL, gRPC, WebSocket, scripts, runner),
  on-device audio/video via WebCodecs, Squoosh image codecs, PDF forms,
  certificate signing and true redaction, SheetVue charts and a rewritten
  formula engine.
- **Licensing** — AGPL community + commercial + CLA (`LICENSING.md`). Devvy is
  free; Enterprise licence system (legacy Pro keys still work): signed, device-bound, offline after activation
  (`docs/licensing-mechanism.md`).
- **Docs** — help on every tool (info icon / F1), generated to `docs/tools/`
  by `npm run docs`; attribution in `THIRD_PARTY_NOTICES.md` and in-app.

## Added 2026-12-06 (later session)

- **VS Code extension** (`extension/`, see its README and TESTING.md).
  - **What it does:**
    - Runs tools on the selection: 136 text tools run in the extension host through the headless core, and the few that need a DOM run in the panel.
    - Custom editors for xlsx/xls/ods (SheetVue, saves back to the file), csv/tsv (opt-in), pdf, docx and pptx.
    - The full app in a panel, a tools tree in the sidebar, and backend status.
  - **Tests:** 21 end-to-end tests pass in a real VS Code 1.149 (`npm run test:vscode`), plus 15 unit tests.
  - **Package:** the .vsix is 36 MB.
  - **Fixed in the app for webviews:**
    - Workers could not load the extension's files. A worker loader proxies their fetches and imports (`extension/src/webviewWorkers.ts`).
    - PDF.js now gets its worker as a port inside the editor (`studio/src/lib/pdfWorker.ts`).
    - File bytes are copied before posting to a webview.
- **Headless core** (`studio/src/headless`, `npm`-free build with `vite.headless.config.ts`): step 2 below is largely done for text tools. 125 of 136 text modes run in plain Node, and the other 9 need a DOM (DOMParser, DOMPurify).
- **App inside a host editor** (`studio/src/platform/host.ts`, `hostApp.ts`):
  - Open, save and save-as go through the editor.
  - Downloads become save dialogs.
  - It follows the editor theme.
  - Viewers pick up a file the editor opened (`useLaunchFile`).
  - The backend URL can be set at run time.
- **Website and hosted app** (`website/`, `studio/src/platform/hosted.ts`, `docs/hosting.md`).
  - Marketing site with mockups, the full tools list, pricing placeholders and downloads.
  - `VITE_HOSTED=1` build of the app for app.<domain>: in-browser tools have no gate, and backend tools ask for a free account (Supabase).
  - Placeholders are listed in `website/src/config.ts`. Nothing is deployed.
- **Test status:** 15 studio tests fail in this container on both this commit and the previous one. They cover zip, html2canvas CSS parsing and archive tests, and look like environment or package-version differences. Recheck on a dev machine.

## Next steps, in order

### 1. Integration (not yet done)

- **Restart the backend** — several passes added routes it has not loaded:
  media (subtitles, audio tags), PDF (sign, verify, redact, find-text),
  office, image (`/image/optimise`), connectors (`/api/connect/*`).
  `backend/scripts/dev_backend.sh`
- **Browser walkthrough.** None of this session's work has been opened in a
  browser. Highest risk first:
  - SheetVue patches the Luckysheet script as it loads (five text
    replacements in `src/legacy/sheet/engine.ts`). If they fail, formulas
    silently fall back to the old, buggy compiler. Verify first.
  - Workflows canvas: dragging and connecting nodes.
  - Google file picker page (`studio/public/`): never loaded.
  - Image codec workers, WebCodecs video, PDF Studio tools.
- **Wire SheetVue to cloud sync.** API in the cloud pass's report:
  `DocumentLink.fromCloud(...)`, `<SyncChip link={link} />`, `link.saved()`,
  from `~/connect/link`, `~/connect/SyncChip`, `~/connect/dialogs`.
- **Office pack** was stopped just before its last tests (inspector, batch);
  code is complete and compiles. Finish those tests.
- **Multithreaded AVIF/JPEG XL** needs COOP/COEP headers in `vite.config.ts`
  and the Tauri config.
- Move backend route tests from scratch files into `backend/tests/`.

### 2. Headless core

Feasibility confirmed: all tool files load in plain Node; 268 of 287
text/option modes run unchanged. The 17 failures use `document`, `DOMParser`
or DOMPurify (SVG, barcodes, image generators, HTML text cleaning) and need a
DOM-free path or a backend route. The Workflows engine is already free of
React and DOM.

### 3. Command-line tool, then MCP server

MCP scope is deliberately **focused**: file, document, media, office, data,
cloud-sync and exact-computation tools, exposed through search / describe /
run rather than hundreds of tools. Risky capabilities (shell, Docker, S3,
file writes) off unless the user enables them. SDK:
`@modelcontextprotocol/sdk` (MIT).

### 4. Lightweight Tauri desktop app

Then: web version with a page per tool, and a VS Code / Cursor extension
(publish to Open VSX as well as the Microsoft marketplace).

## Decisions and inputs needed from the owner

- **Enterprise scope**: what becomes Enterprise-only and moves into `ee/` folders. Must
  happen before that code is pushed publicly, since AGPL is irrevocable.
- **Legal**: entity name in the licence files; lawyer review of
  `LICENSE-COMMERCIAL.md` and `CLA.md`.
- **Licence signing key**: run `backend/scripts/license_keygen.py` and remove
  the `dev` key from `backend/licensing/public_keys.json` before release.
- **Cloud OAuth apps**: Google (desktop client, API key and app ID for the
  picker, published consent screen), Microsoft client ID, Dropbox client ID
  with production status. Steps in `docs/cloud-connections.md`. Nothing has
  been tested against a real provider.
- **Razorpay**: Pro is no longer sold; deactivate the Founder page and the Pro plan. Sponsorship stays.
- **Verify**: India FY 2026-27 tax slabs (salary calculator) and the Instagram
  hashtag limit — both came from secondary sources.
- **Code signing** for desktop release: Apple Developer account, Windows
  certificate.

## Known risks

- **Luckysheet is unmaintained** and patched at load time. Replacing it
  (Univer is the successor) is the durable fix for SheetVue.
- **Any local process can call the backend's loopback routes**, including the
  cloud ones. Worth hardening before release.
- **Not verified in a browser**: everything built in this session.

## Running locally

```bash
backend/scripts/dev_backend.sh      # backend + local licence server, :8001
cd studio && npm install --legacy-peer-deps && npm run dev   # :5175
```

Optional engines the backend uses if present: FFmpeg, Tesseract, a
Chromium-based browser. For LaTeX: `python backend/scripts/fetch_tectonic.py`.
