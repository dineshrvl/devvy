# Devvy Studio v2: design

Date: 2026-12-06. Revision 2 (backend and full devvy vision restored).
Status: awaiting approval.

## Intent

Devvy keeps every part of its vision: the FastAPI backend, the power tools
it enables, accounts, licence tiers, subscriptions, collections, the API
testers and AI. Two things are added to it:

1. A tool catalogue on the scale of Jellykit Site (548 tools), rebuilt
   natively. No Jellykit code or assets are used; its catalogue is the
   checklist.
2. A modern shell and a tool format that makes devvy extensible by its
   users.

Then it launches publicly, closed source, aiming for Jellykit-level reach.

## Decided by the owner

- Devvy's vision stays whole, backend included. The backend is devvy's
  advantage over a browser-only tool site.
- Tauri desktop app with a different UI experience from Jellykit.
- Look: ultra modern but professional, like Postman or Hoppscotch. Every
  code surface looks like the VS Code editor.
- Extensible: users add variables in Settings and build their own tools.
- Rebuild Jellykit's tools natively; do not use its bundles.
- Closed source; only compiled, minified builds are distributed.
- AI with bring-your-own-key.
- GitHub repo and hosting details will be supplied by the owner.

## What exists today (devvy, branch `tauri-build`)

- **Backend:** FastAPI, 2,496-line `server.py`. Dual mode: web (MongoDB,
  Postgres in progress) and desktop (SQLite). Routes for auth, organisations
  and admin, licence activation, subscriptions (Razorpay), tool config and
  access checks, usage tracking, favourites, collections, folders, saved
  items, environment variables, AI chat, and the power tools: Docker, S3,
  cron, code and shell execution, gRPC, schema compare, OpenAPI test
  generation, UI recorder.
- **Frontend:** Create React App with craco, React 18, JavaScript, Tailwind,
  Radix/shadcn, Monaco. 54 tool components, each taking
  `{ tab, tabs, setTabs, editorTheme }`. A 1,273-line `App.js` holds the
  shell. `toolconfig.json` lists about 330 planned tools in 26 categories
  with `free` and `premium` tiers; most have no component yet.
- **Desktop:** Tauri 2 with 22 lines of Rust; PyInstaller specs exist for
  the backend.
- Uncommitted work in progress on the backend and Smart JSON Diff.

## Goals

1. A new shell: activity rail, tool sidebar, tabs, split editor panes,
   status bar, command palette.
2. One tool format for built-in, existing and user-made tools.
3. Variables and environments usable in any tool as `{{name}}`.
4. All existing devvy tools and features keep working through the change.
5. Catalogue growth to cover Jellykit's categories, in phases.
6. Desktop app that bundles the backend; web app served with the backend.

## Non-goals

- Reusing or embedding Jellykit code.
- 22 languages. English only for now.
- Rewriting the backend. It is extended, not replaced.

## Anti-goals

- A tool grid that looks like a rebranded Jellykit.
- Simple tools that stop working when the backend is unreachable.
- User tools that can read files or secrets without being asked.

## Constraints

- Node 25, Rust 1.85, Python backend as it stands.
- Bundled libraries must allow closed-source redistribution (MIT, BSD,
  Apache, ISC). No GPL or AGPL code. Third-party notices ship with builds.
- The owner's uncommitted work must not be lost or committed without their
  say.

## Approaches considered

1. **Wrap Jellykit's compiled site.** Not extensible, no licence. Rejected.
2. **New project without the backend.** Revision 1 of this document.
   Rejected by the owner: it throws away devvy's advantage.
3. **Rebuild the frontend inside the devvy repo, keep the backend.** Chosen.
   The frontend moves from Create React App to Vite, the shell is replaced,
   and a tool format is introduced. Existing tool components are wrapped by
   an adapter so all of them work in the new shell from the first day.
   New catalogue tools are written as small definitions.

## Design

### Shell

```
+----+----------------+---------------------------------------------+
|    | Search (Cmd K) | [JSON Format x] [JWT Decode x] [+]   env: dev|
| R  |----------------|---------------------------------------------|
| a  | Favourites     |  INPUT  (Monaco)      |  OUTPUT (Monaco)    |
| i  | Recent         |                       |                     |
| l  | > Data         |                       |                     |
|    | > Developer    |-----------------------+---------------------|
|    | > DevOps  PRO  |  Options: indent [2]  sort keys [ ]  [Run]  |
|    | > My tools     |                                             |
+----+----------------+---------------------------------------------+
| backend: connected · valid JSON · 3 ms      user · plan · vars: 4  |
+--------------------------------------------------------------------+
```

- Activity rail: Tools, Collections, Variables, My tools, AI, Admin
  (admins only), Settings, Account.
- Sidebar tool tree by category with favourites and recents; premium tools
  carry a badge and open the existing upgrade flow when locked.
- Tabs keep per-tab state, restore on restart, and save to collections as
  they do today.
- Dark theme by default, light theme available; Monaco themes match.

### Tool format

```ts
interface ToolDefinition {
  id: string; name: string; description: string;
  category: string; keywords: string[];
  tier: 'free' | 'premium';
  runsOn: 'client' | 'backend';
  inputs: InputSpec[];    // text, code(language), file(s), none
  options: OptionSpec[];  // text, number, select, toggle
  outputs: OutputSpec[];  // code(language), text, table, image, file, html
  live?: boolean;         // default true for client tools
  run?(ctx: RunContext): Promise<RunResult> | RunResult;
  view?: () => Promise<ComponentType>;  // custom UI replaces the workbench
}
```

- **Client tools** have a `run` function executed in the app. They work
  offline and without the backend.
- **Backend tools** call the API through `ctx.api`. They show a clear
  "backend not connected" state when it is unreachable.
- **Existing devvy components** are registered with `view` through an
  adapter that supplies the `{ tab, tabs, setTabs, editorTheme }` props
  they expect. They are restyled over time, not rewritten up front.
- Tier and enabled state continue to come from the backend's tool config
  and access checks; `toolconfig.json` stays the fallback.

### Variables and user tools

- Environments hold key and value pairs with a secret flag, stored through
  the backend's existing `/env` routes, with a local cache.
- `{{name}}` resolves in any text input or option before a tool runs,
  including the REST and gRPC testers.
- A user tool is a definition stored as data: metadata, inputs, options and
  a JavaScript `run` body written in Monaco inside the app. It is saved
  through the backend so it follows the account, and listed under My tools.
- User code runs in a worker inside a sandboxed, origin-less iframe under a
  strict content security policy. It gets only the variables it declares.
  Secrets and network access are per-tool permissions the user grants.
- Export and import as one JSON file. Exports never contain secret values
  or permissions; imports start with none and show the code before first
  run.

### Backend

- Kept as is, with additions only: storage routes for user tools, and
  whatever new backend tools need.
- Desktop: the Tauri app starts the packaged backend as a sidecar on a
  local port and stops it on quit (SQLite mode). The app opens immediately
  and client tools work while the backend starts.
- Web: the same frontend served with the hosted backend (web mode).

### Stack

Vite, React 18, TypeScript for new code with existing JavaScript kept,
Tailwind, Radix/shadcn, Monaco, Zustand, Tauri 2, Vitest. FastAPI backend.

### Closed-source distribution

- Private source repository.
- Minified frontend with no source maps; backend shipped as a compiled
  PyInstaller binary.
- Proprietary licence and third-party notices in each build.
- Minified web code can be read with effort. It is deterrence; logic that
  must stay private belongs in the backend or the Rust side.

### AI (bring your own key)

The existing AI settings (provider, key, custom endpoint) and `/ai/chat`
route are kept. Added: the AI panel in the new shell, and "generate a tool
from a description", which drafts a user tool for review.

## Phases

1. **New shell and tool format.** Vite migration, new shell, workbench,
   adapter, all 54 existing tools and all existing features (auth, licence,
   collections, favourites, settings, AI chat, API testers) working in it.
   Variables with `{{name}}`. First catalogue pack: about 100 new client
   tools across developer, data, text and security.
2. **User tools.** Editor, sandbox, permissions, backend storage,
   import and export.
3. **Desktop packaging.** Backend sidecar, macOS installer, closed-source
   build settings. Signing, auto-update, Windows and Linux need the owner's
   accounts and follow.
4. **AI tool generation.**
5. **Catalogue expansion:** images, PDF, files, media, utilities,
   calculators, then the rest. LaTeX only if a suitably licensed engine is
   found.

Each phase gets its own plan. This document is detailed enough to plan
phase 1.

## Builder's calls (not yet confirmed by the owner)

- Work happens in the devvy repo on a new branch, not a new project.
- Existing tools are adapted first and restyled gradually.
- Client tools must work without the backend.
- User tools and variables are stored through the backend per account.
- English only.
- Phase order above.

## Left to the builder

File layout, state shape, component breakdown, exact tool list per phase,
theme tokens, test layout, build scripts.
