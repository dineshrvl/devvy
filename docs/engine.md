# The Devvy engine

The engine is the backend packaged to run on the user's own computer. The desktop app and the
VS Code extension start it themselves: **the user never runs a server.**

It powers the tools that a web page can't run:
- **Desktop-only tools, free:** Docker, Shell, S3, Cloud files, Google Sheets sync.
- **Heavy tools, free:** media, OCR, Office conversion, PDF security. Every tool is free, and so are
  schedules and the MCP server; the licence the engine checks only unlocks Enterprise features such as
  AI, never a tool.

## The package

- One self-contained folder per platform, built by PyInstaller from `backend/engine.spec`:
  `devvy-engine-<version>-<platform>.zip`, holding `devvy-engine/devvy-engine[.exe]`.
- The platforms are `windows-x64`, `macos-arm64`, `macos-x64` and `linux-x64`.
- It is built in CI (`.github/workflows/engine.yml`), on GitHub-hosted runners for each operating
  system.
- Releases go to GitHub Releases under the tag `engine-v<version>`. A manifest at
  `${SITE_URL}/releases/engine.json` lists them:

  ```json
  { "version": "2.0.0",
    "assets": { "linux-x64": { "url": "https://…zip", "sha256": "…", "size": 123 } } }
  ```

- External programs (ffmpeg, qpdf, Tesseract, LibreOffice) are found on PATH, or downloaded on
  first use into the data folder. They are not in the first package.
- `runner.mjs`, the workflow runner, sits next to the executable: the engine's scheduler runs
  scheduled workflows with it and Node.js (docs/workflows-scheduling.md). `devvy-engine --remote`
  serves the engine as a remote workflow runner behind a token (deploy/runner).

### Layers

```
devvy-engine/
  devvy-engine[.exe]   the base: Python and every package, frozen by PyInstaller
  _internal/           the base's libraries and data
  app/                 the app layer: our code (backend/*.py, studio/, connectors/, licensing/,
                       services/, scheduling/, mockapi/, stats/), version.json and the licensing
                       JSON files, as .py files with compiled __pycache__ (hash-checked .pyc)
  runner.mjs
```

- **The base** is `backend/engine_boot.py` and everything our code imports, with our own
  modules left out. The boot script puts `app/` first on the import path and runs `engine.py`.
  Our files find their data next to themselves (`Path(__file__)`), in `app/` as in a checkout.
- **The base's key** (`python scripts/engine_layers.py key`) is `requirements-engine.lock`,
  `engine.spec`, `engine_boot.py`, `scripts/engine_layers.py`, `pyi_hooks/`, and the sorted list
  of modules our shipped code imports that are not ours (every `import x.y` and
  `from x.y import z`, read from the source, wherever it is). The list is also the base's
  hidden imports, so a module is in the base because our code names it, not because PyInstaller
  followed it. A code-only change keeps the key; a new import changes it.
- **Building:** `pyinstaller engine.spec` builds both layers in one go (CI, `build-mac.sh`) and
  writes `dist/devvy-engine.base.json` (the key, and the submodules of imported packages that
  the base does not hold). `deploy/build/desktop.sh` keeps a built base per key and only runs
  `scripts/engine_layers.py assemble`, a copy, while the key is unchanged; `assemble --base`
  refuses (exit 3, so the base is rebuilt) when the code now does `from x import y` for a
  submodule `x.y` the base lacks.
- **Imports by a variable name** (`__import__(name)`) cannot be read from the source: their
  modules are listed in `engine_layers.DYNAMIC`, and `tests/test_engine_layers.py` fails when a new
  one appears. `scripts/engine_smoke.py` checks every tool module loads in the built engine.
- **boto3/botocore** carry only the S3 data (`backend/pyi_hooks`): the engine makes S3 clients
  only, with the keys the user gives. A new AWS service needs its data added there.

## Starting it (the contract)

```
devvy-engine --port <n|0> --owner desktop|vscode --parent-pid <pid>
env: DEVVY_ENGINE_KEY=<random secret, 32+ bytes, base64url>
```

- **Port:** the engine listens on `127.0.0.1:<port>` only. The caller picks a free port, so it
  knows the address before the engine is up.
- **Key:** the caller makes a random key and passes it in the environment. It never goes in the
  arguments, where the process list would show it.
- **Ready:** stdout prints one JSON line, `{"ready": true, "url": …, "pid": …, "version": …}`. Until
  then, `GET <url>/api/` fails.
- **Discovery file:** the engine writes `<data dir>/engine.json`,
  `{url, port, key, pid, version, owner, started}`, with mode 0600, and removes it on exit. The data
  dir is:
  - macOS: `~/Library/Application Support/Devvy Studio`
  - Windows: `%APPDATA%\Devvy Studio`
  - Linux: `$XDG_DATA_HOME/devvy-studio` (default `~/.local/share/devvy-studio`)
  - `DEVVY_DATA_DIR` overrides all of these.
- **One engine per user:**
  - A leftover engine.json counts only if its engine answers `GET <url>/api/` (a pid can be reused after a crash).
  - If engine.json names a live process, a second start prints
    `{"already_running": true, …engine.json}` and exits with code 3.
  - Callers should read engine.json first, check `GET <url>/api/`, and use that engine if it
    answers.
  - The desktop app and VS Code share one engine this way.
- **Shutdown:** `--parent-pid` makes the engine exit when that process exits. If the owner dies,
  the other app sees the engine go away (its health check fails) and starts its own. On SIGTERM
  (or when told to stop) open requests get 5 seconds to finish, then the engine ends every helper
  it started (LibreOffice, ffmpeg, a browser, code runs) and removes its temp folder.
- **Temp folder:** `<system temp>/devvy-engine-<pid>`, which Python's `tempfile` points at for the
  life of the engine. Folders left by an engine that was killed outright are removed by the next
  start (`backend/engine_runtime.py`).
- **Exit codes:** 0 stopped; 3 already running; 75 asked to restart (`POST /api/engine/restart`):
  the app that started it starts it again; 76 stopped by the app that started it
  (`POST /api/engine/stop`): do not start it again until asked.
- **Status and controls** (`backend/engine_routes.py`, key or pairing token): `GET /api/engine/status`
  (version, pid, owner, uptime, memory of the engine and of each helper it started, open mocks,
  WebSocket relays, gRPC streams, media jobs, open files, temp folder size), `POST
  /api/engine/free-memory`, and `POST /api/engine/restart` / `stop`. The asking app names itself in
  `X-Devvy-App` (`desktop`, `vscode`, `web`). Restart is only for the app that started the engine;
  Stop is for that app, or anyone when no app watches the engine. Others get 409 with
  `{code: "engine_owned", owner, detail}` saying where to do it. Paired websites can read the status
  and free memory only.
- **Other commands:** `devvy-engine --info` prints the live engine.json, and `--version` prints the
  version. `devvy-engine --mcp-stdio` serves Devvy's tools to an AI assistant over MCP's stdio
  transport (`backend/mcp_bridge.py`): it passes each message to the running engine's `/mcp`,
  reading its address and key from engine.json, and starts an engine (`--owner mcp`) when none runs.
- **AI tools:** `POST /mcp` is an MCP server (Streamable HTTP, JSON replies, `backend/mcp_server.py`)
  behind the same key (also accepted as `Authorization: Bearer` on this path). Web pages and paired
  websites are refused there; it is not mounted in public mode or on a remote runner. See
  [AI assistants](guide/ai-assistants.md).

## Talking to it

- **Every request needs the key:** send it in the `X-Devvy-Key` header. Only `GET /api/` (the health
  check) and CORS preflights work without it.
- **Host check:** the Host must be `127.0.0.1` or `localhost`, which blocks DNS rebinding.
- **Refusals:** a request without the key gets 401 `{"code":"engine_key_required"}`. A bad Host
  gets 421.
- **In the app:** `studio/src/platform/engine.ts` adds the key to every fetch sent to the engine's
  origin, and to nothing else.
  - The desktop app sets `window.__DEVVY_ENGINE__ = {url, key}` in a Tauri initialization script,
    before the page loads.
  - VS Code webviews get `__DEVVY_HOST__.backendUrl` and `.engineKey`.
  - The extension host (Node) calls `setBackendUrl(url, key)` from the headless core.
- **Paired websites:** the hosted web app can use the engine after the user allows it in the
  desktop app or VS Code. It finds the engine on a fixed discovery port (first free of
  47700-47702) and sends a per-browser token in `X-Devvy-Pair` instead of the key, accepted only
  from the origin it was issued to. See [Use Devvy on this computer](guide/web-app-local.md) and
  `backend/pairing.py`.

## Who starts it

| App | Finds it | Gets it | Starts it | Stops it |
|---|---|---|---|---|
| Desktop | engine.json, then the copy bundled with the app (`<resources>/engine/devvy-engine/devvy-engine[.exe]`, the zip's layout), then `<data dir>/engine/devvy-engine/…` | Bundled in the installer. Later, an "engine only" update downloads it again | At app start, in the background | When the app quits (`--parent-pid`) |
| VS Code | engine.json; the desktop app's engine if it is running | First use of a tool that needs it: one click, "Set up the Devvy engine (about 100 MB)". Downloads the zip for the platform, checks sha256, unpacks into the extension's global storage | On demand, when a tool needs it | When VS Code closes; after 15 minutes with no Devvy view open and nothing running in it (`devvy.engine.idleStopMinutes`, 0 to keep it); "Devvy: Stop the engine" or Settings → Engine |

- **After a reload:** the desktop page asks `engine_connection` for the current address and key, since the initialization script keeps the ones from when the window opened.
- **Crashes:** both apps restart the engine up to 3 times in 5 minutes, then show "The engine
  stopped" with a Restart button.
- **Updates:** checked against `releases/engine.json`. A newer engine is downloaded in the
  background and used from the next start.

## Onboarded tools (the tool host)

The engine also runs the tools people onboard with a `devvy-tool.json` (commands, local HTTP
services, containers): `/api/studio/toolhost/*`, in `backend/studio/toolhost.py`. Its library is
`<data dir>/tools/` (`index.json`, `trust.json`, copied packages). It runs a tool only after the person
trusted its current fingerprint, with the tool's timeout and memory cap and only its declared secrets;
services it starts listen on 127.0.0.1 and get a per-service token, and stop after 15 idle minutes or
with the engine. The tool host is refused in public mode, on a remote engine and to paired websites.
See [Onboard a tool](guide/onboard-a-tool.md).
