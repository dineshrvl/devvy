# Devvy Studio v2: progress and handoff

Last updated: 2026-12-06. Branch: `studio-v2`. Read this first when resuming.

## Done and verified

- **App** (`studio/`): Vite + React + TypeScript, Tauri config. Postman-style shell,
  698 searchable tools in 143 screens, covering all 548 Jellykit catalogue slugs
  (`studio/catalogue/checklist.json`, enforced by `src/core/coverage.test.ts`) plus
  29 carried-over devvy v1 tools (SheetVue, REST/gRPC testers, DevOps, JSON tools).
- **Quality upgrade**: every area brought to current best-tool standards (see
  `studio/UPGRADE_BRIEF.md`); 37 defects found by code review fixed with tests.
- **Backend additions** (`backend/studio/`): media (ffmpeg, job API), PDF (pypdf),
  office, LaTeX (bundled Tectonic in `backend/bin`, fetched by
  `backend/scripts/fetch_tectonic.py`), HTML to PDF (headless Chrome), OCR
  (Tesseract), image (rembg background removal, Pillow), HTTP proxy.
- **Licensing**: AGPL community + commercial licence + CLA (`LICENSING.md`).
  Pro licence system rebuilt: signed, device-bound, offline after activation
  (`backend/licensing/`, `docs/licensing-mechanism.md`, 14 tests).
- **Docs**: help panel on every tool (info icon / F1); generated reference in
  `docs/tools/` (`npm run docs`); attribution in `THIRD_PARTY_NOTICES.md` and
  in-app (Settings > Open-source licences).
- **Security**: `npm audit --omit=dev` reports 0 vulnerabilities; licence scan
  passes (no GPL/AGPL bundled).
- **Last full check** (before the current passes): 2,113 frontend tests pass in
  three time zones; all 143 screens and 376 tool modes ran in a real browser.

## In progress when this was written (not yet integrated or verified)

Eight parallel build passes were editing the tree. Their work may be partial.

| Pass | Area | Brief |
|---|---|---|
| Image codecs | `studio/src/tools/images/` | `studio/GAPS_BRIEF.md` |
| PDF forms, cert signing, true redaction, OCR languages | `studio/src/tools/pdf/`, `backend/studio/pdf_routes.py`, `ocr_routes.py` | same |
| SheetVue charts, Excel fidelity, print | SheetVue files in `studio/src/legacy/` | same |
| API tools (OAuth PKCE, scripts, runner, WebSocket) | REST/gRPC in `studio/src/legacy/`, HTTP client in `studio/src/tools/devkit/` | same |
| On-device audio/video (mediabunny) | `studio/src/tools/media/` | same |
| Extras (jq, 2D barcodes, Mermaid, archives, Argon2) | developer, devkit, text, data, files, security, utilities | same |
| New Office pack | `studio/src/tools/office/`, `backend/studio/office_routes.py` | same |
| Cloud connections and sync | `backend/connectors/`, `studio/src/connect/`, `studio/src/tools/connect/` | in-session brief |
| Workflows (visual pipelines chaining tools, API calls, transforms, conditions, loops) | `studio/src/workflows/`, `studio/src/tools/workflow/`, rail entry in `src/shell/Shell.tsx` | in-session brief |

The API-tools pass was also extended to a Postman-class client: REST, gRPC, GraphQL (introspection, autocomplete, explorer, subscriptions), WebSocket and SSE in one collection, with tests, scripts and a collection runner, plus an engine function Workflows can call.

## Next steps, in order

1. Integrate the passes: `cd studio && npx tsc --noEmit && npx vitest run`;
   fix failures; `npm audit --omit=dev`; `node scripts/notices.mjs`;
   `npm run docs`; `npm run build`; browser walkthrough.
2. Wire SheetVue to cloud sync (API from the cloud-connections pass).
3. Headless core package. Feasibility checked: all 119 tool files load in plain
   Node; 268 of 287 text/option modes run unchanged. The 17 failures use
   `document`, `DOMParser` or DOMPurify (SVG, barcodes, image generators,
   HTML text cleaning): give them a DOM-free path or route to the backend.
4. Command-line tool on the core.
5. MCP server, **focused scope**: file, document, media, office, data, cloud
   sync and exact-computation tools, via search / describe / run, risky
   capabilities off by default. SDK: `@modelcontextprotocol/sdk` (MIT).
6. Lightweight Tauri desktop app (signed, auto-update); web version with a page
   per tool; VS Code / Cursor extension (also on Open VSX).

## Decisions that are the owner's to make

- What becomes Pro-only and moves into `ee/` folders (must happen before the
  public repo receives that code).
- Legal entity name in the licence files; lawyer review of the commercial
  licence and CLA.
- Real licence signing key (`backend/scripts/license_keygen.py`); remove the
  `dev` key from `backend/licensing/public_keys.json`.
- Cloud OAuth apps (Google, Microsoft, Dropbox) and Razorpay credentials.
- Confirm India FY 2026-27 tax slabs and the Instagram hashtag limit.

## Running locally

```bash
backend/scripts/dev_backend.sh      # backend + local licence server, port 8001
cd studio && npm run dev            # app, http://localhost:5175
```
