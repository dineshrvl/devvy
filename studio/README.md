# Devvy Studio v2

Desktop (Tauri) and web toolkit: 680 searchable tools in 136 screens, a
Postman-style shell, `{{variables}}`, user-made tools, and a FastAPI backend
for what a browser cannot do.

## Run

```bash
# backend (from ../backend), desktop mode on http://127.0.0.1:8001
venv/bin/python launcher_desktop.py

# app (from this folder), http://localhost:5175
npm install --legacy-peer-deps
npm run dev
```

Set `VITE_BACKEND_URL` to point the app at another backend.

## Check

```bash
npm test              # unit tests, the 548-slug catalogue coverage test included
npm run build         # type-check and production build to dist/ (minified, no source maps)
node scripts/notices.mjs   # third-party notices; fails on licences unfit for closed source
npm run tauri dev     # desktop shell
```

## Layout

- `src/core` tool format, registry and search, variables, runner
- `src/shell` top bar, sidebar, tabs, palette, settings, collections, variables
- `src/workbench` the standard tool screen: inputs, options, outputs, fullscreen
- `src/tools/<category>` one file per screen; see `TOOL_GUIDE.md`
- `src/usertools` user-made tools and their sandbox
- `src/legacy` devvy v1 tools carried over through an adapter
- `catalogue/checklist.json` the 548 slugs the catalogue test checks
- `../backend/studio` backend routes for media, PDF, office, LaTeX, HTTP proxy
