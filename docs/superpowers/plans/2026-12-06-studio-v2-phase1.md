# Devvy Studio v2, Phase 1 Implementation Plan

**Goal:** A new Devvy Studio frontend in `studio/` with a Postman-style shell,
one tool format, `{{variables}}`, and consolidated screens that cover all 548
entries of the Jellykit catalogue, using the existing backend where a browser
cannot do the job.

**Architecture:** A Vite + React + TypeScript app beside the old `frontend/`
(which stays untouched). A tool is a *screen* with one or more *modes*. Search
indexes every mode, so users find "camelCase" and land on the Case Converter
screen with that mode selected. Simple modes run in the client; modes marked
`runsOn: 'backend'` call new routes in `backend/studio_tools.py`.

**Tech stack:** Vite, React 18, TypeScript, Tailwind 3, Radix/shadcn (copied
from `frontend/src/components/ui`), Monaco (bundled, no CDN), Zustand, Vitest,
Tauri 2, FastAPI.

**Spec:** `docs/superpowers/specs/2026-12-06-devvy-toolkit-design.md`, amended
by the owner on 2026-12-06: phase 1 replicates the whole Jellykit catalogue as
consolidated screens with granular search; AI moves to phase 2.

## Global constraints

- No Jellykit code, assets or copy. `studio/catalogue/checklist.json` holds
  only the 548 slugs, used as a coverage checklist.
- Client-side work stays client-side and must run with the backend down.
- Bundled libraries: MIT, BSD, Apache, ISC or OFL only.
- Production build: minified, no source maps.
- Nothing is committed without the owner asking. `frontend/` and the owner's
  uncommitted backend edits are not modified, except one `include_router`
  line in `backend/server.py`.

## Review focus

1. Invalid input (bad JSON, wrong file type) shows an error card, never a
   blank or crashed tab.
2. Large input (5 MB text) does not freeze typing: live run is debounced and
   switches to manual above 500 KB.
3. Unknown `{{name}}` is left as written and reported in the status bar.
4. Corrupt saved state in localStorage falls back to defaults.
5. A backend mode with the backend down shows "backend not connected" with
   a retry, and client modes on the same screen still work.

## Interfaces (`studio/src/core/types.ts`)

```ts
type InputSpec =
  | { id: string; kind: 'code'; label?: string; language?: string; placeholder?: string; sample?: string }
  | { id: string; kind: 'file'; label?: string; accept?: string; multiple?: boolean };

type OptionSpec = { id: string; label: string; help?: string; showIf?: (opt: Record<string, any>) => boolean } & (
  | { kind: 'text'; default?: string; placeholder?: string; multiline?: boolean }
  | { kind: 'number'; default?: number; min?: number; max?: number; step?: number; unit?: string }
  | { kind: 'range'; default?: number; min: number; max: number; step?: number; unit?: string }
  | { kind: 'select'; default?: string; choices: { value: string; label: string }[] }
  | { kind: 'toggle'; default?: boolean }
  | { kind: 'color'; default?: string }
  | { kind: 'date'; default?: string; withTime?: boolean });

type Output =
  | { kind: 'code'; value: string; language?: string; filename?: string }
  | { kind: 'kv'; rows: { label: string; value: string; hint?: string }[] }
  | { kind: 'table'; columns: string[]; rows: (string | number)[][] }
  | { kind: 'image'; blob: Blob; filename: string }
  | { kind: 'media'; blob: Blob; filename: string; type: 'audio' | 'video' }
  | { kind: 'files'; files: { blob: Blob; filename: string }[] }
  | { kind: 'html'; html: string }
  | { kind: 'multi'; parts: { title: string; output: Output }[] };

interface RunContext {
  input: Record<string, string>;   // code inputs, variables resolved
  files: Record<string, File[]>;
  opt: Record<string, any>;        // option values, text ones resolved
  api: ApiClient;                  // backend client
  signal: AbortSignal;
}

interface Mode {
  id: string;                      // Jellykit slug when one corresponds
  name: string; description?: string; keywords?: string[];
  inputs?: InputSpec[]; options?: OptionSpec[];
  live?: boolean;                  // default true for client modes without files
  runsOn?: 'client' | 'backend';   // default client
  run(ctx: RunContext): Output | Promise<Output>;
}

interface Tool {
  id: string; name: string; description: string;
  category: Category; icon?: string; tier?: 'free' | 'premium';
  modes?: Mode[];
  view?: () => Promise<{ default: React.ComponentType<ToolViewProps> }>;
  aliases?: { id: string; name: string; keywords?: string[] }[];  // for view tools
}
```

One file per screen at `studio/src/tools/<category>/<screen>.ts(x)`, default
export `defineTool({...})`, discovered by `import.meta.glob`.

## Tasks

1. **Scaffold.** `studio/` with Vite, Tailwind, shadcn UI copy, bundled
   Monaco, fonts, Vitest, Tauri config. Done when `npm run build` and
   `npm test` pass.
2. **Core.** `types.ts`, `registry.ts` (`allTools`, `getTool`,
   `searchEntries`, `findEntry(slug)`), `variables.ts`
   (`resolveTemplate(text, vars) -> { text, missing }`), `runner.ts`
   (`runMode(mode, values, env, api, signal) -> { output | error, ms,
   missing }`), `store.ts`. Tests: variable resolution incl. unknown names;
   search returns a mode entry that points at its screen; runner turns a
   thrown error into `error`; corrupt storage loads defaults.
3. **Shell and workbench.** Activity rail, sidebar, tabs, status bar, command
   palette, home, settings, variables view; workbench with mode picker,
   Monaco inputs, file drop, option fields, output views for every `Output`
   kind. Verified in the browser.
4. **Backend additions.** `backend/studio_tools.py` with ffmpeg media routes,
   PDF protect/unlock and office-to-PDF (reporting clearly when a required
   system tool is missing); `ApiClient` with health polling.
5. **Screens by category** (each screen's `run` functions unit-tested where
   they are pure): developer, data, text, security, utilities, business,
   design, images, social, files, pdf, media.
6. **Devvy carry-over.** Old tool components run through an adapter as
   `view` tools; API testers, collections and AI chat appear under their own
   categories.
7. **Coverage and verification.** A test asserts every slug in
   `checklist.json` resolves through `findEntry`. Production build, browser
   walkthrough of each category, report of what was and was not verified.

## Out of phase 1

User-made tools editor and sandbox, AI, desktop sidecar packaging, signing.
