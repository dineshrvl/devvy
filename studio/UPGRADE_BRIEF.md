# Upgrade brief: bring every tool up to today's standard

Devvy Studio v2 (`/Users/dineshrvl/devvy/devvy/studio`, backend in
`/Users/dineshrvl/devvy/devvy/backend`) already has every tool working. The
owner's instruction for this pass:

> No tool may exist "just for the sake of having a tool". Each one must do
> what the best current tool of its kind does. There is a standard best way
> today for each job; use it. Simplified stand-ins are not acceptable.

Read `studio/TOOL_GUIDE.md` and `studio/PACK_BRIEF.md` first; all their rules
and limits still apply (stay inside your folders, no installs, no git, no
servers, no browser, no Jellykit or GPL/AGPL code).

## How to work

1. For each screen in your area, ask: what does the best widely-used tool for
   this job offer (formats, options, accuracy, limits, speed, conveniences)?
   Compare with what the mode does now. Use your own knowledge of the leading
   tools; you may search the web to confirm facts such as current platform
   limits or format details.
2. Fix every gap you find, most valuable first. The specific gaps listed in
   your brief are known and mandatory; they are not the whole list. You are
   expected to find more.
3. Prefer the engine that gives the best result:
   - On the device when the browser does it as well as anything else.
   - The backend when it does it better: ffmpeg, Pillow (with AVIF and WebP),
     rembg segmentation models, headless Chrome for HTML to PDF, Tesseract
     OCR, pypdf. Always keep a working on-device path for when the backend is
     offline, and say in the mode description which engine gives which result.
4. Keep modes fast and live where they are today. Large inputs must not
   freeze the UI: move heavy work to a Web Worker or the backend.
5. Update and add tests. Everything that passed before must still pass.

## New shared pieces you can use

- `src/tools/_shared/pdf-export.ts`: `htmlToPdf(api, html, opts, signal)`
  prints HTML with the backend's browser engine (selectable text, all scripts
  and fonts, CSS print rules). It returns `null` when unavailable so you can
  fall back. `useNotoSans(doc)` registers a Unicode font for jsPDF fallbacks
  so currency symbols and Latin/Greek/Cyrillic draw correctly;
  `notoSansCovers(text)` tells you when the fallback is enough.
- Backend routes already running at `http://127.0.0.1:8001/api/studio`:
  `POST /html/to-pdf` (JSON: html, page_size, landscape, margin_mm,
  javascript, use_css_page), `GET /html/engine`, `POST /ocr/image`
  (multipart: file, lang, psm; returns `{text}`), `GET /ocr/engine`
  (available, languages), plus the media, pdf, office, latex and http routes.
  Source in `backend/studio/*.py`.
- Newly installed npm packages: `prettier` (use `prettier/standalone` with
  its plugins), `csso`, `terser`, `ua-parser-js` (v1), `@zip.js/zip.js`,
  `unicode-name`, `@pdf-lib/fontkit`, `luckysheet`.
- Backend Python: `rembg` with onnxruntime, `Pillow` 13 (AVIF, WebP, TIFF,
  GIF, ICO), `pypdf`, `httpx`, `numpy`.

Do not restart the shared backend. Test new or changed routes with
`fastapi.testclient` against an app that includes only your router
(`cd backend && venv/bin/python - <<'EOF' ...`).

## Before you report

```
cd studio
npx tsc --noEmit 2>&1 | grep -E "src/tools/(<your folders>)/"   # prints nothing
npx vitest run src/tools/<each of your folders>                  # passes
```

## Report (under 300 words)

1. What you upgraded, per screen, in one line each: before -> after.
2. Test results as printed.
3. Anything still below the standard of the best current tools, and exactly
   what it would take (a library, a system tool, a model). Be blunt: the
   owner wants this list complete.
