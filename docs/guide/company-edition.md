# Company editions: your own build of the app

A **company edition** is the app with your company's name, logo, colours, font, menus, start
screen and tools, built from one folder: `editions/<id>/`. Every feature stays the same; nothing on
screen says where it came from. It is meant for Enterprise customers who keep a fork of this
repository and pull updates from it.

**Single maintenance, two distributions.** The public code has only small, generic hooks (one
module, `studio/src/platform/edition.ts`, that the shell reads). Everything company-specific lives in
`editions/<id>/`. A fork changes nothing outside that folder, so pulling updates never conflicts.

```
editions/
  example/                 the template (neutral placeholder "Toolbox")
    edition.json           name, logo, theme, groups or functions, hidden tools, home, toggles, packaging
    logo.svg
    README.md              how this fork keeps its edition
    tools/
      tidy-lines/          one folder per company tool; the folder name is its id
        devvy-tool.json    the devvy-tool v1 format (docs/guide/custom-tools.md)
        script.js          optional: a script tool's code, instead of inline
      status-check/
        devvy-tool.json
```

Nothing changes unless a build selects an edition: without `VITE_EDITION` the app is exactly the
public one (the tests check that categories, catalogue and texts are untouched).

## 1. Create an edition

1. Copy `editions/example/` to `editions/<your-id>/` (lower-case letters, digits and `-`).
2. In `edition.json`, set `"id"` to the folder name, and `name`, `shortName`, `tagline`, `org`.
3. Replace `logo.svg` (SVG or PNG, square). `favicon` defaults to the logo.
4. Check it: `cd studio && npm run edition:check` (all editions) or `npm run edition:check -- <id>`.
5. Run it: `cd studio && VITE_EDITION=<id> npm run dev`.

`edition.json` is described by a JSON Schema,
[`website/public/schemas/devvy-edition-v1.json`](../../website/public/schemas/devvy-edition-v1.json);
editors that understand `$schema` complete and check it as you type.

| Field | What it does |
|---|---|
| `id`, `name`, `shortName`, `tagline`, `org` | Names everywhere: window and page title, top bar, home, settings, licence, extension commands ("Open Toolbox"), installer. |
| `logo`, `favicon` | Files in the edition folder. Built into the app as data URLs. |
| `supportUrl` | Where "Request a tool", "Contact support" and "I don't have a key" go (https). The request goes in the query: `?tool=…&detail=…`. |
| `theme` | Colours for light and dark, font, corner radius, density, default mode (below). |
| `icons` | The icon set: `lucide` (default, the public app's) or `tabler` ([Tabler Icons](https://tabler.io/icons), MIT). Below. |
| `groups` | The top-level menu: each group holds existing category ids, in order (below). Optional when `functions` is given. |
| `functions` | Two-level grouping (schema 1.1): business functions, each mapping categories (and optionally some of their tools) into it. A category or tool can be in several functions. Section 3, "Two-level grouping". |
| `categories` | Categories of the edition's own besides the built-in ones, e.g. `{ "id": "networking", "name": "Networking", "icon": "Network" }`. Groups and tools may use their ids. |
| `toolCategories` | Move public tools into another category (built-in or your own), by tool id: `{ "rf-link": "networking" }`. |
| `categoryNames` | Rename categories, e.g. `{ "office": "Spreadsheets" }`. |
| `hiddenTools` | Public tool ids to leave out entirely: sidebar, home, search, palette, workflows' tool list and deep links. |
| `pinnedTools` | Tools or modes shown first on the home screen. |
| `home` | `title`, `subtitle`, `sections` in order (`licence`, `addTool`, `pinned`, `recent`, `groups`, `links`) and `links`. |
| `licensing` | `true` (default): features come from the company's licence key. `false`: no licensing at all (section 6). |
| `plan`, `features` | The edition is built for Enterprise; `features` lists the licence features the onboarding shows as included. |
| `toggles` | Show or hide parts of the app: `toolBuilder`, `ai`, `mcp`, `workflows`, `toolPacks`, `toolAccess`, `collections`, `requestTool`. All on by default, except `requestTool`, which is on only with a `supportUrl`. |
| `tools` | Settings for the edition's own tools by folder name: `category`, `icon` (a [lucide](https://lucide.dev/icons) name), `keywords`, `network`, `secrets`. |
| `catalogUrl`, `catalogKey` | The company's tool catalog (its hosted instance) and its public key (`kid:publicKey` from `devvy-tool keygen`). Every app of the edition is subscribed to it with no set-up (section 9). |
| `companyServer` | The company server's address (https origin), e.g. `https://devvy.example.com`: the apps offer "Where tools run: Company server" and sign-in there with no set-up. See [company-server.md](company-server.md). |
| `updateUrl`, `updatePubkey` | The desktop app's own update server (a Tauri updater `latest.json`) and the updater's public key (section 9). |
| `desktop` | `productName`, `identifier` (e.g. `com.yourco.toolbox`), `publisher`, `icons`. |
| `extension` | `name`, `displayName`, `publisher`, `description`, `icon` (PNG) for the VS Code extension. |

## 2. Look and feel

```json
"theme": {
  "defaultMode": "light",
  "font": "\"Segoe UI\", Calibri, Arial, sans-serif",
  "fontFile": "brand-font.woff2",
  "radius": 12,
  "density": "comfortable",
  "light": { "canvas": "#f6f5f1", "panel": "#fffdf9", "raised": "#efece5", "hover": "#e6e2d9",
             "line": "#e3ded3", "line-strong": "#cbc4b5", "fg": "#1d1b26", "fg-muted": "#545064",
             "fg-subtle": "#8a8698", "accent": "#c2410c", "accent-fg": "#ffffff" },
  "dark":  { … the same keys … }
}
```

- **Palette.** The keys are the app's colour variables (`studio/src/index.css`): `canvas` (the
  window), `panel` (sidebar, tool panes), `raised` (cards, inputs), `hover`, `line`, `line-strong`,
  `fg`, `fg-muted`, `fg-subtle`, `accent` (buttons, selection, focus) and `accent-fg` (text on the
  accent); optionally `ok`, `warn`, `danger`, `info`. The older component colour sets and the code
  editor's colours are derived from them. The palette replaces the default Light and Dark themes;
  the other themes in Settings (high contrast and so on) stay available.
- **Font.** Any CSS font list. `fontFile` is registered under the first name and built into the
  app, so nothing is fetched at run time: one woff2 (a variable font), or one per weight, e.g.
  `{ "400": "fonts/brand-400.woff2", "600": "fonts/brand-600.woff2" }`. Use a font whose licence
  allows bundling (SIL OFL fonts from Google Fonts do) and keep its licence file in the folder.
- **Radius** in px (the public app uses 8). **Density**: `compact`, `normal` or `comfortable`
  scales every spacing slightly.
- **defaultMode**: what a new install starts in; people can still switch.
- **Icons.** `"icons": "tabler"` draws the app's icons (top bar, sidebar, categories, home, tool
  headers, tools' own icons) from Tabler instead of lucide. Icons keep their lucide names everywhere,
  including `tools.<id>.icon`; `studio/src/platform/icons/tabler-aliases.json` maps the names Tabler
  spells differently, and a name with no Tabler match is drawn from lucide. Only the Tabler icons
  some lucide name maps to are bundled, and only into that edition's build.

## 3. Menus: groups and categories

```json
"groups": [
  { "id": "engineering", "name": "Engineering", "icon": "Code2", "categories": ["developer", "data", "api", "devops", "security", "workflows"] },
  { "id": "office", "name": "Office Utils", "icon": "Briefcase", "categories": ["office", "pdf", "text", "files", "business"] },
  { "id": "everyday", "name": "Everyday use", "icon": "Sun", "categories": ["utilities", "images", "media", "design", "social", "my-tools"] }
]
```

Your own categories go in `categories` (an id that is not a built-in one, a name, a lucide icon
name and optionally a hue), and `toolCategories` moves public tools into them or into any other
category, so a group can hold, say, every networking tool:

```json
"categories": [{ "id": "networking", "name": "Networking", "icon": "Network" }],
"toolCategories": { "rf-link": "networking", "link-calculators": "networking", "network-calc": "networking" },
"groups": [{ "id": "networking", "name": "Networking", "icon": "Network", "categories": ["networking"] }, …]
```

The sidebar shows each group as a heading with its categories under it (collapsible, as before);
the home screen shows one card per group; the search palette labels each result with its group. A
category belongs to one group at most; categories in no group appear last under "More", so no tool
is ever unreachable. Category ids: `developer data text api devops office security images pdf media
files design utilities business social workflows my-tools`.

### Two-level grouping: business functions

Groups are one level, and a category sits in one group only. When people look for tools by what
their team does, add `functions` (schema version 1.1): the tool list's first level is the
**business function** (Engineering, Networking, People & HR, Finance & Ops…), its second level the
**category** (Data, Text, Documents…), then the tools.

It is a mapping, not copies. A function lists category ids (built-in or your own); `tools`
narrows a category to the listed tool ids, in that order; leave it out for every tool of the
category. The same category, and the same tool, can be in as many functions as you like: each tool
keeps one definition, so its favourites, recents, collections, access rules and settings are the
same wherever it is listed.

```json
"functions": [
  { "id": "engineering", "name": "Engineering", "icon": "Code2", "description": "Code, data, APIs and operations",
    "categories": [{ "id": "developer" }, { "id": "data" }, { "id": "api" }, { "id": "devops" }],
    "pinned": ["json-formatter"] },
  { "id": "networking", "name": "Networking", "icon": "Network",
    "categories": [
      { "id": "devops", "tools": ["network-diagnostics", "link-calculators", "rf-link"] },
      { "id": "developer", "tools": ["network-calc"] }
    ] },
  { "id": "people", "name": "People & HR", "icon": "Users",
    "categories": [{ "id": "office", "tools": ["word-tools", "certificate-generator"] }, { "id": "pdf", "tools": ["pdf-form-filler"] }],
    "pinned": ["payroll"] },
  { "id": "finance-ops", "name": "Finance & Ops", "icon": "Landmark", "categories": [{ "id": "business" }, { "id": "office" }] }
]
```

Here Network Calculators is under Engineering (with all of Developer) and under Networking, and
Spreadsheets (`office`) is whole under Finance & Ops and three tools of it under People & HR.

| Field | |
|---|---|
| `id`, `name` | Lower-case id (not `more`) and the name shown. |
| `icon`, `description` | A lucide icon name; a line for the home tile. Optional. |
| `categories` | `[{ "id": <category>, "tools"?: [<tool id>, …] }]`, in order, at least one. |
| `pinned` | Tools or modes shown first inside the function. Optional. |

What people see:

- **Tools list.** "Group by" becomes a function switcher: *All functions* shows Function ▸
  Category ▸ Tool as folders; picking a function shows its pinned tools, then Category ▸ Tool. The
  choice is remembered on the device. The filter box searches every tool whatever the function, and
  each result names its functions ("Engineering +1").
- **Tool page.** The eyebrow above the tool's name is a breadcrumb, *Function › Category*, for the
  function it was opened from (or the one the list shows, or its first). Clicking the function goes
  back to it in the list.
- **Home.** "Browse by function": a tile per function with its categories; a tile opens that
  function in the list, a category opens it with that category expanded.
- **Search palette.** Each result carries its functions as badges. Typing a function's name
  ("networking", "people") finds its tools.
- **VS Code.** The Tools view's default grouping shows Function ▸ Category ▸ Tool; "Group Tools
  By…" Team or Industry still work.

Tools in no function are listed last under **More**, so none is unreachable. With `functions`,
`groups` is optional; when both are there, groups only order the categories in places that list
plain categories (tool access settings). An edition without `functions` behaves exactly as before:
every version 1 `edition.json` is valid as it is, with the same `$schema`.

`npm run edition:check` checks the mapping: duplicate function ids, unknown or repeated categories
in a function, empty `tools` lists, mapped or pinned tools that the edition hides, mapped tools that
are no tool, and functions that end up with no tool.

## 4. Adding tools

Anyone with an existing script, service or web app can make it a tool, two ways.

### a. In the app (anyone, no build)

The edition's home has **Add a tool**: *From a script*, *From an HTTP service*, *From a web app*,
or *Import a tool file*. Each opens the Tool Builder, which guides through the parts (input,
options, the request, the address) and has a live test run beside it (*Test input* and *Test
output*; *Send test* for an HTTP tool). The tool is then in the sidebar and search like any other,
on that device. **Export** gives a `devvy-tool` JSON file to share; a teammate imports it from the
same card. See [Custom tools](custom-tools.md) for the three kinds in detail.

Plugins from the public **Marketplace** install in an edition like anywhere else. A company can also
run its own marketplace for private plugins: the same `devvy-plugin.json` packages and registry
layout, signed with the company key, added by address under Marketplace > Installed. See
[Publish a plugin](publish-a-plugin.md#a-companys-own-marketplace-enterprise).

### b. In the fork (ships to everyone with the next build)

1. Make the tool in the app and **Export** it (or write the JSON by hand).
2. Create `editions/<id>/tools/<tool-id>/` and save the file there as `devvy-tool.json`. The folder
   name is the tool's id: lower-case letters, digits and `-`, and not the id of a public tool.
3. For a script tool you may leave `script` out of the JSON and put the code in `script.js` beside it.
4. Optionally add settings in `edition.json`:
   `"tools": { "<tool-id>": { "category": "devops", "icon": "Activity", "network": true } }`.
   Without a category the tool goes in Utilities. Script tools get no network unless `network` is
   true; HTTP and web app tools get it unless it is false. `secrets` (secret variables) is off unless
   true. Unlike an imported file, edition tools keep these permissions: they were reviewed in your
   repository.
5. `npm run edition:check` checks every tool against the devvy-tool schema, that its id is free,
   and that hidden and pinned ids exist. Run it in CI.

Edition tools run exactly like Tool Builder tools: scripts in the sandbox, HTTP tools through the
engine when it runs.

## 5. Hiding or replacing a public tool

- **Hide**: add its id to `hiddenTools`. A tool's id is the last part of its link, or listed in
  `docs/tools/`.
- **Replace**: add your own tool under a **new** id in `tools/`, and hide the public one by id. Never
  reuse a public id: a later update of the public tool would collide with yours.

## 6. Licence and Enterprise features

An edition has one of two licence modes, set by `"licensing"` in `edition.json`.

### No licensing (`"licensing": false`)

For an internal edition that the company builds and runs for itself. The app is **Enterprise with
every feature on**: no licence section in Settings, no licence card or dialog on the home screen, no
upgrade prompts, no activation, and no calls to the licence server. The engine is unlocked the same
way: started with the environment variable `DEVVY_EDITION_UNLOCKED=1`, its licence check reports
Enterprise with every feature, the route guard lets every paid route through and scheduled workflows
run.

It is a build and launch switch only; nothing in the app, no setting and no request can change it:

| Where the engine runs | How it gets the switch |
|---|---|
| Desktop app | Compiled in: build with `DEVVY_EDITION_UNLOCKED=1` in the environment (`npm run edition:tauri` prints the full command). The app then starts its engine with it. |
| VS Code extension | Compiled in by `npm run package:edition` (from `"licensing": false`); the extension starts its engine with it. |
| A server or container you deploy | Set `DEVVY_EDITION_UNLOCKED=1` in the engine's environment. |

Public builds never pass the switch on, even when the app itself was started with it in its
environment. The engine is open source: the switch is an honest build setting for your own
deployment, not a protection.

### Company licence (`"licensing": true`, the default)

An edition shows Enterprise features (AI, org tools, workspaces) with no plans, prices or
"Talk to us" anywhere. **It does not unlock them**: the
entitlement still comes from a licence key, verified by the engine.

- On first start, when the engine reports no Enterprise licence, the edition asks once for the
  company licence key (and the home keeps a card until it is active). Settings > Licence works too.
- A locked feature says it "needs the company licence" and offers **Enter licence** and **Contact
  support**, never an upgrade.
- The key is an ordinary Enterprise licence key from the licence server (`docs/plans.md`,
  `docs/licensing-mechanism.md`).

If an edition toggle turns on a feature that the licence plan does not include (for example
`ai-authoring`, which needs Enterprise), the company gets it through its licence, not through the edition:

- Issue the company an **Enterprise** licence: Enterprise includes every paid feature
  listed in `backend/licensing/policy.json`.
- To give one feature to a lower plan, the owner changes that feature's `"plan"` in the policy
  (`"features": { "ai-authoring": { "plan": "enterprise", … } }`) and publishes a signed policy from the
  licence server. Editions never edit `policy.json`; a fork must not either, or its builds stop
  matching the licence server.

## 7. Building

All commands from the repository root's sub-folders, with the edition selected by `VITE_EDITION`.

**Web**

```sh
cd studio
VITE_EDITION=<id> npm run build        # dist/, title and favicon already the edition's
```

**Desktop** (Tauri)

```sh
cd studio
npm run edition:tauri -- <id>           # writes src-tauri/tauri.edition.conf.json (git-ignored)
VITE_EDITION=<id> npx tauri build --config src-tauri/tauri.edition.conf.json
# with "licensing": false:
DEVVY_EDITION_UNLOCKED=1 VITE_EDITION=<id> npx tauri build --config src-tauri/tauri.edition.conf.json
```

The override sets the product name (window title, tray, installer), binary name, bundle identifier
and publisher, and the icons: `desktop.icons` if you list them, otherwise a full set made from the
logo with `tauri icon` into `src-tauri/icons-edition/` (git-ignored). Use a 1024 px PNG or a square
SVG logo for sharp installer icons. `tauri.conf.json` is never changed. A different identifier makes
it a separate app; it still shares the engine's data folder with the public app on the same machine.

**VS Code extension**

```sh
cd extension
npm run package:edition -- <id>         # devvy-<id>.vsix
```

It builds the extension with the edition's app inside, then packages a staged copy whose
`package.json` has the edition's name, display name, publisher, description and icon, and the
edition's wording in commands, views and settings ("Open Toolbox", "Toolbox: Run Tool on
Selection…"). Command ids and setting keys stay `devvy.*`, so keybindings and settings carry over.
The `package.json` in the repository is not changed. `--skip-build` packages an existing build.

**JetBrains plugin** (preview)

```sh
cd jetbrains
./gradlew buildPlugin -Pedition=<id>    # build/distributions/<id>-studio-<version>.zip
```

The optional `jetbrains` block in `edition.json` sets the plugin's id, name, vendor, description,
icon (`icon`, 40×40 SVG), tool window icon (`toolWindowIcon`, 13×13 one-colour SVG, and optionally
`toolWindowIconDark`), hosted address and private repository address. Icons the edition leaves out
are a neutral toolbox glyph, never the Devvy logo. The build fails if the plugin still says "Devvy"
where people read it, or carries a Devvy icon. See [JetBrains IDEs](jetbrains.md#company-editions).

## 8. Keeping the fork in sync

The fork differs from upstream only in `editions/<id>/` (and its CI, if you like):

```sh
git remote add upstream <public repository URL>
git fetch upstream
git merge upstream/main          # no conflicts: upstream never touches editions/<id>/
cd studio && npm ci && npm run edition:check && VITE_EDITION=<id> npm run build
```

Rules that keep merges clean:

- Change nothing outside `editions/<id>/`. If you need a hook the edition format does not have, ask
  for it upstream (a generic field in `edition.json`) rather than patching shell code.
- Do not edit `editions/example/`; upstream may update the template.
- New public tools appear in your edition automatically, in the group that holds their category.
  Hide the ones you do not want.
- Run `npm run edition:check` after every merge: a public tool you hid or pinned may have been
  renamed, and a new public tool may take an id you used.

## 9. Your own catalog and update server

An edition can point at the company's **hosted instance** (the web app and engine in public mode,
deployed from the fork; `deploy/org-hosted/`), which is also its tool catalog and its update server:

- `catalogUrl` + `catalogKey`: every app of the edition is subscribed to that catalog from its first
  start (Settings > Tool catalogs shows it as *Built in*; it cannot be unsubscribed), checks its
  signature with `catalogKey`, and installs new and updated tools by itself (at start-up, at most every
  six hours, and on *Check now*). Nobody adds a key or an address. Tools published to the catalog with
  `devvy-tool publish --to <host>` reach everyone this way.
- `updateUrl` + `updatePubkey`: the desktop app checks `updateUrl` (a [Tauri updater](https://v2.tauri.app/plugin/updater/)
  `latest.json`) at each start instead of the public website. `npm run edition:tauri` then writes
  the updater's endpoint and public key into the edition's Tauri config, turns on signed update
  bundles, and prints the build command with `--features updater` (the in-app updater,
  `src-tauri/src/updater.rs`, is compiled only into such builds). The status bar offers **Install
  <version>**: the app downloads the bundle, checks its signature against `updatePubkey`, installs it
  and restarts. Builds without the updater link to the release folder instead. Sign the bundles with
  `TAURI_SIGNING_PRIVATE_KEY` (and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`) from `npx tauri signer generate`.

A value starting with `TODO`, or a host under `example.internal`, counts as not filled in yet:
`npm run edition:check` lists them, and the app simply finds nothing there.

## What stays visible

The app's own name is gone from the window, top bar, home, settings, licence, dialogs, status bar,
extension commands and installers. A few technical places still show it: licence keys keep their
`DVY-` prefix, the engine's data folder keeps its name, and the open-source licences page lists the
software the app is built on (the AGPL requires keeping those notices available).

An edition also leaves out what belongs to the public product: the public desktop update check (an edition with `updateUrl` checks its own server instead), the
anonymous usage counts (never asked, counted or sent), the email updates and Discord in Settings,
and the "Report an issue" and "Report this" links (they open public GitHub issues), and Share (its links go to the public website and app). "Request a tool"
goes to `supportUrl` and is hidden when there is none.
