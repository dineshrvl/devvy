# Tool load time

Backlog Slot 1, item 6: "each tool takes some time to load", mostly in VS Code, also on app.thedevvy.com.
Target: under 500 ms for a warm tool, under 1.5 s cold.

## Results

Time from opening a tool to the tool being on screen and settled, in milliseconds (median of 3 runs;
before → **after**). Dev machine (Linux container, headless Chromium through Playwright), files
served from this computer, so network transfer time is close to zero.

| Tool | VS Code, no engine: cold | warm | VS Code, engine running: cold | warm | Web app: cold | warm |
|---|---|---|---|---|---|---|
| JSON Formatter | 6704 → **1486** | 6453 → **1374** | 4402 → **1468** | 4510 → **1551** | 1502 → **1383** | 1588 → **1359** |
| Text Diff | 6258 → **1342** | 6215 → **1335** | 4545 → **1856** | 4961 → **1513** | 2130 → **1643** | 1359 → **1348** |
| CSV Studio | 5002 → **646** | 5163 → **797** | 4368 → **1312** | 3704 → **733** | 1722 → **842** | 917 → **1328** |
| SheetVue | 6860 → **2202** | 6819 → **2147** | 5520 → **2093** | 5189 → **2091** | 2618 → **2192** | 2313 → **2210** |
| Excel Viewer | 4944 → **632** | 4970 → **656** | 4432 → **1366** | 3702 → **800** | 917 → **685** | 1011 → **824** |
| PDF Studio | 5115 → **565** | 5607 → **429** | 4401 → **1484** | 3831 → **1387** | 1564 → **1309** | 1548 → **864** |
| Word Viewer | 5037 → **541** | 5052 → **603** | 4112 → **1420** | 3466 → **875** | 1339 → **1555** | 1418 → **1377** |
| API Client | 5765 → **1290** | 5565 → **1206** | 4222 → **1397** | 4200 → **1283** | 1685 → **1423** | 1937 → **1663** |
| gRPC Tester | 5778 → **1282** | 5547 → **1190** | 4201 → **1371** | 4223 → **1355** | 1939 → **1373** | 2136 → **1327** |
| Regex | 5655 → **714** | 5602 → **836** | 4227 → **1427** | 3745 → **882** | 1601 → **1323** | 1467 → **1289** |
| Image Compressor | 5111 → **790** | 5086 → **875** | 4267 → **1431** | 3664 → **973** | 1514 → **1396** | 1361 → **809** |

The web column varies by a few hundred ms from run to run; read it as "unchanged". The tool header
itself shows much earlier than these numbers (about 0.5 s after the start in a VS Code tab now, was
4.8 s): the numbers include the tool's editor, its language support and its workers settling.

## What was slow

Waterfall of one VS Code tool tab before the fix (JSON Formatter, no engine running):

```
   25 ms  index.js (entry, 238 KB)
 80-1314  5 tries to reach the engine's saved-data store, 300 ms apart (nothing listening)
1314-4316  nothing: waiting for the editor to answer "secret values" (a 3 s time-out)
 4316 ms  app-main.js (2.9 MB) + ui.js (0.8 MB) + app CSS requested
 4671 ms  CodeEditor + monaco (4 MB) + fonts
 4789 ms  tool header on screen
```

1. **Secret values: a reply nobody heard (3 s on every tool tab).** Before importing the app,
   main.tsx asks the editor for secret variable values. The editor answers at once, but the page
   only started listening for replies in `startHost`, which runs after the app is imported. The
   reply was dropped and the start waited for its 3 s time-out; the secrets request itself then
   failed after 8 s. Fix: `request()` installs the reply listener on first use
   (studio/src/platform/host.ts). Secret values from VS Code's secret storage now also load.
2. **Waiting for an engine that is not running (1.5 s on every tool tab).** Each page retried the
   engine's saved-data store for up to 1.5 s. VS Code starts the engine on demand and gives the page
   the engine's key when one is running, and reloads the page when an engine starts. With no key
   there is nothing to wait for: one try, then the usual retry every 15 s (studio/src/main.tsx).
3. **The app's code was fetched only after the wait.** index.html now preloads app-main, the chunks
   it imports and its stylesheet (`devvy-preload-app` in studio/vite.config.ts), so they download and
   compile during the startup wait instead of after it. This also helps the web app on a slow network.

Checked and already fine: tool tabs and the Studio panel use `retainContextWhenHidden`, so switching
between open tabs does not reload anything; tool views, Monaco, Luckysheet, PDF.js and the codecs
are lazy-loaded and their chunks are fetched in parallel with the view (Vite's preload helper).

## What is left (next steps)

What every tool still pays, in a VS Code tab and on the web:

| Cost | Size | Notes |
|---|---|---|
| app-main.js | 2.9 MB | Every tool definition with its run functions and their libraries (registry: `import.meta.glob(..., { eager: true })`). About 250-300 ms to compile and run on a dev machine, more on a laptop. |
| ui.js | 0.8 MB | Shared UI. |
| monaco.js | 4.0 MB | For tools with a code editor; about 300 ms to run before the editor shows. |
| luckysheet.umd.js | 3.0 MB | SheetVue: the slowest tool (about 2.1 s). |

1. Split app-main: keep tool metadata eager, load each mode's `run` (and its libraries) on first use.
   This is the biggest remaining win for every tool and for the web's cold start; it touches every
   tool file, so it is a change of its own with the catalogue tests as its safety net.
2. Start Monaco's download as soon as the page knows its tool uses an editor (the tool tab's slug is
   known before the app runs), instead of after app-main has run.
3. SheetVue: load Luckysheet's script and CSS in parallel, and consider showing the grid frame first.
4. Measure inside real VS Code (resources come through the webview service worker, file by file);
   the emulation here serves them over HTTP from this computer.

## Method

`studio/scripts/perf/tool-load.mjs` (Playwright, Chromium):

```
cd studio
VITE_HOSTED=1 npx vite build --outDir /tmp/hosted          # the web app as deployed
(cd ../extension && node scripts/build.mjs)                # extension/media/app
node scripts/perf/tool-load.mjs --web /tmp/hosted --webview ../extension/media/app --runs 3
node scripts/perf/tool-load.mjs --webview ../extension/media/app --engine --runs 3
node scripts/perf/tool-load.mjs --webview ../extension/media/app --diag --tools json-tools   # waterfall
```

- **Web**: a static server with the hosted app's cache headers (assets immutable, index.html
  no-cache), opening `/?tool=<slug>`. Cold: a fresh browser profile. Warm: a second tab in the same
  profile (HTTP cache filled).
- **VS Code webview (emulated)**: the page the extension builds (`buildPage` from
  extension/src/html.ts, the real CSP and bootstrap) on one origin and the app's files on another, as
  with vscode-resource URIs; `acquireVsCodeApi` is a stub that answers requests the way the
  extension does (at once). Every panel is a fresh document with nothing shared in memory. Cold: the
  first panel in a fresh profile; warm: a second panel. Without `--engine` the backend address has
  nothing listening (the usual state when a tool tab opens); with `--engine` a stub answers the
  saved-data store and the page has an engine key.
- Hosts other than this computer are blocked (as offline), so background requests (tool pack index,
  update check) do not count.
- **Shown** = the tool's header is on screen, no "Loading…" placeholder is left, then the time of the
  last DOM change before 400 ms with no change and no request in flight.

## Guard

`studio/scripts/perf/budget.mjs` checks a built app: the entry chunk, app-main and the total code
loaded before any tool against a budget, and that index.html preloads app-main. The extension build
runs it (extension/scripts/build.mjs); `npm run perf:budget` runs it on studio/dist.
`studio/src/platform/host.test.ts` checks that a request made before the app starts gets its reply.

## Keeping app-main small

Every tool definition module (`src/tools/<category>/<tool>.ts`) is in app-main: the registry, search
and docs need its ids, names, keywords, help and options at once. Its computation does not have to be.
A mode's `run` loads the module that does the work on first use:

```ts
run: async (ctx) => (await import('./_payrollRun')).runTakeHomePay(ctx),
```

- Run functions, and the helpers only they use, live in a `_<tool>Run.ts` module next to the tool (or in
  the tool's existing `_x.ts` helper). Rate tables, parsers and libraries are imported from there, never
  from the tool module. Tests import the pure functions from that module and `await` a mode's `run`.
- When an option needs a little data from a big module (regions, presets, label templates, ID types),
  that data gets a small module of its own (`data/_reconcilePresets.ts`, `_shared/idMeta.ts`,
  `_shared/regions/payroll-*-options.ts`, `business/_payrollRegions.ts`) and the big module re-exports it.
- A module that is imported statically by anything in app-main and also with `import()` stays in
  app-main; the build prints INEFFECTIVE_DYNAMIC_IMPORT for it.
- To see what grew: `npx vite build --sourcemap` and add up app-main's source map by source file.

December 2026: about 100 new tools had taken app-main to 3.74 MB and the code before any tool to
4.85 MB. Their run functions and data (payroll engines, sales tax and ID tables, reconcile, quality,
mail authentication) and those of a few large older screens were moved behind `import()` this way:
app-main 3.20 MB, before any tool 4.30 MB.
