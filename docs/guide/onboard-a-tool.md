# Onboard a tool, in any stack

Devvy can host tools your team already has, or builds, in **any language**: a Python script, a Java
service, a Go binary, a Node server, a .NET program, a container. You describe the tool once in a
`devvy-tool.json`, and it gets the same place as the built-in tools: search, tabs, favourites, the
input and output panes, roles, and the AI assistants.

There are two ways in:

- **In the app, no repository needed.** Tool Builder > New tool > **Add a tool**: from a folder on
  your computer, a zip, a Git URL or a manifest. A live test panel checks it before you use it.
- **From a GitHub repository.** `devvy-tool init` gives you a template with tests and a CI workflow;
  each release is published to your organisation's **tool catalog**, and every subscribed Devvy app
  installs it and its updates by itself.

> The [Tool Builder's own kinds](custom-tools.md) (a script, an HTTP front, a web page by address)
> are still the quickest way to make a small tool inside the app. Use a `devvy-tool.json` when the
> tool has its own code base, its own frontend, or a backend in another language.

## Contents

- [How it fits together](#how-it-fits-together)
- [The manifest: devvy-tool.json](#the-manifest-devvy-tooljson)
- [Backends and their contracts](#backends-and-their-contracts)
- [Frontends and the bridge](#frontends-and-the-bridge)
- [Add a tool in the app](#add-a-tool-in-the-app)
- [From a GitHub repository](#from-a-github-repository)
- [End to end: a Python tool](#end-to-end-a-python-tool)
- [End to end: a Java tool](#end-to-end-a-java-tool)
- [Your organisation's catalog](#your-organisations-catalog)
- [Security](#security)
- [Plans](#plans)
- [Limits and what is not there yet](#limits-and-what-is-not-there-yet)

## How it fits together

```mermaid
flowchart LR
  subgraph Repo["Tool repository (any language)"]
    M["devvy-tool.json"] --- B["backend/ (Python, Java, Go, Node…)"]
    M --- F["frontend/ (optional web app)"]
    M --- T["tests/contract.json"]
  end
  Repo -- "CI: validate, test, pack, publish --to" --> H
  subgraph H["Your organisation's hosted Devvy"]
    C["/api/catalog/catalog.json (signed)"] --- Z["/api/catalog/tools/*.zip"]
  end
  H -- "subscribe: signature + sha256 checked" --> A
  Dev["Developer's folder / zip / Git URL"] -- "Tool Builder: Add a tool" --> A
  subgraph A["Devvy app (desktop, editor, web)"]
    UI["Form or sandboxed web app"] -- "bridge: devvy.run()" --> R["Runner"]
    R -- "backend: none" --> S["Sandboxed worker"]
    R -- "command / container / local http" --> E
    R -- "remote http" --> X["https service (declared hosts only)"]
  end
  subgraph E["Local engine (this computer)"]
    TP["Trust check, limits, secrets"] --> P["Process / service / container"]
  end
```

- The **app** shows the tool: a form built from the manifest, or the tool's own web app in a locked
  frame. It never runs programs itself.
- The **local engine** (the desktop app's or the editor extension's backend) starts commands,
  services and containers, only after the person trusted the tool, with time and memory limits and
  only the secrets the manifest declares.
- A **hosted Devvy** (yours, deployed from your repository) serves the catalog. It runs in public
  mode and never runs tools' programs.

## The manifest: devvy-tool.json

One JSON file at the top of the tool's folder (or in `tool/`). The JSON Schema is
[`devvy-tool-v2.json`](https://thedevvy.com/schemas/devvy-tool-v2.json) (in this repository:
`tools/devvy-tool/schema/devvy-tool-v2.schema.json`); the app, the CLI, the engine and CI all use the
same validator, so a manifest that passes `devvy-tool validate` is accepted everywhere.

```json
{
  "$schema": "https://thedevvy.com/schemas/devvy-tool-v2.json",
  "manifestVersion": 2,
  "id": "checksum",
  "name": "Checksum",
  "version": "1.0.0",
  "description": "Hash text with MD5, SHA-1, SHA-256 or SHA-512.",
  "category": "security",
  "icon": "Hash",
  "keywords": ["hash", "sha256"],
  "owner": { "name": "Platform team", "team": "Platform", "email": "platform@example.com" },
  "audiences": { "teams": ["Engineering"] },
  "access": { "roles": ["engineering"] },
  "inputs": [{ "id": "text", "label": "Text", "kind": "code", "sample": "hello" }],
  "options": [{ "id": "algorithm", "label": "Algorithm", "kind": "select", "default": "sha256",
                "choices": [{ "value": "md5" }, { "value": "sha256" }] }],
  "outputs": [{ "id": "digest", "label": "Digest", "kind": "text" }],
  "bulk": { "supported": true, "maxItems": 1000 },
  "frontend": { "type": "form" },
  "backend": { "type": "http", "start": ["python3", "backend/server.py"], "timeoutSeconds": 30 },
  "runtimes": ["python>=3.9"]
}
```

| Field | What it is |
|---|---|
| `manifestVersion` | `2`. (Files with `"format": "devvy-tool", "version": 1` are the Tool Builder's [export format](custom-tools.md).) |
| `id` | Lower case, digits and `-`, 3 to 64 characters. Stable: a new version with the same id updates the tool. |
| `name`, `version`, `description` | Shown in search and the tool's header. `version` is semver (`1.4.0`); catalogs only accept newer versions. |
| `category`, `icon`, `keywords` | Where it is listed (`developer`, `data`, `text`, `security`, …), a [Lucide](https://lucide.dev/icons) icon name, extra search words. |
| `owner`, `audiences` | Who publishes it (shown in the trust prompt) and who it is for. |
| `access.roles` | Optional. Role ids or names (Settings > Tool access) that see the tool; other roles do not. A device with no roles set up sees it. |
| `inputs` | `text`, `code` (with `language`) or `file` (with `accept`, `multiple`). `sample` fills the sample run. |
| `options` | `text`, `number`, `range`, `select`, `toggle`, `color`, `date`, with `default`, `min`/`max`/`step`, `choices`. |
| `outputs` | `text`, `code`, `json`, `table` (`{columns, rows}`), `html`, `kv` (object or `[{label, value}]`), `file`. |
| `bulk` | The backend accepts `{"items": [...]}` and answers `{"items": [...]}`. Without it, Devvy sends items one by one. |
| `frontend` | `form` (built from inputs and options), `webapp` (your page, `entry`), or `view` (an existing Devvy screen by id). |
| `backend` | `none`, `command`, `http` or `container`: see below. |
| `runtimes` | What must be installed: `python>=3.9`, `java>=17`, `node>=18`, `go>=1.21`, `dotnet>=8`, `docker`, … Checked before a run, with a clear message. Devvy never installs anything. |
| `tests` | The contract tests file (default `tests/contract.json`). |

## Backends and their contracts

Every backend gets the same request and gives the same reply:

```text
request  {"devvy": 1, "tool": "checksum", "inputs": {"text": "hello"}, "options": {"algorithm": "sha256"}}
reply    {"outputs": {"digest": "2cf2…"}}            one value per declared output
      or {"files": [{"name": "out.json", "base64": "…"}]}   (command: {"name", "path"} in outputDir)
      or {"error": "Type some text."}                shown to the person as the error
bulk     {"items": [{"inputs": …, "options": …}, …]} -> {"items": [reply, …]}
```

| `backend.type` | Runs | Contract |
|---|---|---|
| `none` | In the app's sandboxed worker: no network, no access to the app, 10 seconds at most. | `script`: a JavaScript file defining `async function run({ inputs, options })` that returns the reply. |
| `command` | In the local engine: a new process per run. | `command` (and `commandWindows`): the argv. The request is on **stdin**, the reply on **stdout**; stderr is the log. File inputs arrive as `[{name, path}]`; write output files to `outputDir` (also `DEVVY_OUTPUT_DIR`). |
| `http` (local) | In the local engine: `start` launches your service once and keeps it running (stopped after 15 idle minutes). | Listen on `127.0.0.1:$PORT`. `GET /health` → 2xx; `POST /run` → the reply; `GET /devvy/manifest` optional. Refuse requests without the header `X-Devvy-Tool-Token: $DEVVY_TOOL_TOKEN`. Optional: answer `text/event-stream` with `event: progress` and a final `event: result`. |
| `http` (remote) | Your server. `url` plus `hosts` (the only hosts it may reach). | The same `POST <url>/run`. Through the engine when it runs; from the browser in the web app (your service must allow CORS). Secrets can go in a header (`secrets[].header`, `prefix`). |
| `container` | In the local engine with Docker or Podman: `--memory`, `--pids-limit`, `--cap-drop=ALL`, `no-new-privileges`, only 127.0.0.1 published. | `image` and `port`: the same HTTP contract inside the container. |

Common settings: `timeoutSeconds` (1 to 600, default 60), `memoryMB` (32 to 16384, default 2048;
enforced on Linux and macOS), `startTimeoutSeconds` (default 30), `env` (fixed variables), `cwd`, and
`secrets`: `[{ "name": "API_KEY", "variable": "acme_api_key", "required": true }]`. A secret is read
from the person's Variables (active environment) by `variable` and handed to the tool as the
environment variable `name` (or the header). A tool gets **only** the secrets it declares, never the
engine's own credentials or other tools' secrets.

## Frontends and the bridge

- **form**: Devvy draws the inputs and options; nothing to write.
- **webapp**: your own page (any framework that builds to static files; the template is vanilla
  TypeScript). Devvy shows it in a frame with `sandbox="allow-scripts allow-forms"` (no same origin,
  no top navigation, no popups) and a Content Security Policy that blocks all network access. Its
  CSS, scripts and images are inlined from the tool's files. It talks to Devvy through `window.devvy`:

  ```ts
  const { inputs, options } = await devvy.getInputs();     // from Devvy's input panel
  const reply = await devvy.run({ inputs, options });      // runs the backend, wherever it runs
  devvy.output(reply.outputs);                             // shows it in Devvy's output (copy, download)
  const theme = await devvy.theme();                       // { mode, tokens } to match Devvy's colours
  devvy.on('inputs', (d) => …); devvy.on('theme', (t) => …);
  ```

  On the wire these are `{devvy: 2, id, method, params}` messages; Devvy checks every message and
  answers `{devvy: 2, id, result | error}`. The page cannot call anything else.
- **view**: reuse a built-in Devvy screen by id (`"view": "json-formatter"`), with your backend.

## Add a tool in the app

Tool Builder > **New tool** > **Add a tool (any stack)**:

| From | How | Needs |
|---|---|---|
| **Folder** | The path of the tool's folder on this computer. Linked, not copied: **Reload** picks up your edits. | Desktop app or editor extension |
| **Zip** | A package from `devvy-tool pack` (its checksums are verified) or a zip of the folder. Client-side tools are read in the browser. | Any; the engine for tools that run programs |
| **Git URL** | An `https://` repository (and a branch or tag). The engine clones it shallowly, without submodules. | Desktop app or editor extension |
| **Manifest** | Paste a `devvy-tool.json`: a remote service, or a service already on the computer. Checked as you type. | Any |
| **From devvy-tool dev** | Tools the engine already has, for example the one `devvy-tool dev` registered. | Desktop app or editor extension |

The tool's page then shows where it runs, **what you trust** (publisher, the command or service, the
hosts, the secrets), missing runtimes, and the **live test** panel:

- **Run the tests**: for a service, `GET /health`, `GET /devvy/manifest`, the check that it refuses
  requests without the token, and every case in `tests/contract.json` against the declared outputs.
  For a client-side tool, the cases run in the sandbox.
- **Sample run**: the tool once with its sample inputs, shown as the real output.

The tool is saved in **My tools** on this device. To give it to your team, publish it to your
organisation's catalog (below). Export gives its `devvy-tool.json`.

## From a GitHub repository

The CLI lives in this repository at `tools/devvy-tool` (Node 18+, no dependencies). `init` copies it
into the new repository (`.devvy-tool/`), so the repository and its CI work on their own:

```bash
node tools/devvy-tool/devvy-tool.mjs init python ../checksum-tool    # python | java | node | go | command | form | webapp
cd ../checksum-tool
node .devvy-tool/devvy-tool.mjs validate     # the manifest against the schema and the files
node .devvy-tool/devvy-tool.mjs test         # start the backend, health, token, contract cases
node .devvy-tool/devvy-tool.mjs dev          # backend + a preview page at http://127.0.0.1:5199, and add it to a running Devvy
node .devvy-tool/devvy-tool.mjs pack         # dist/checksum-1.0.0.zip with checksums.sha256 inside, .sha256 beside
node .devvy-tool/devvy-tool.mjs publish --to https://devvy.example.com   # DEVVY_CATALOG_TOKEN=…
```

The layout:

```text
checksum-tool/
  tool/
    devvy-tool.json
    backend/…            your code, any language
    frontend/…           only for a web app
    tests/contract.json  { "cases": [{ "name", "inputs", "options", "expect": { "outputs" | "error" } }] }
  .github/workflows/devvy-tool.yml   calls the reusable workflow
  .devvy-tool/                       the CLI, vendored
```

`.github/workflows/devvy-tool.yml` calls Devvy's reusable workflow (`.github/workflows/devvy-tool.yml`
in this repository): it sets up the runtimes the manifest names, validates, runs the contract tests,
packs, uploads the package as an artifact, attaches it to each GitHub release, and publishes the
release to your catalog when the repository has the variable `DEVVY_CATALOG_URL` and the secret
`DEVVY_CATALOG_TOKEN`.

Other publishing targets: `publish --catalog <folder> [--base-url …]` keeps a signed static catalog
in a folder (for any web server or object store; needs `DEVVY_CATALOG_PRIVATE_KEY` and
`DEVVY_CATALOG_KEY_ID`), and `publish --github-release <tag>` attaches the package to a release.

## End to end: a Python tool

1. `node tools/devvy-tool/devvy-tool.mjs init python ../checksum-tool && cd ../checksum-tool`
2. Edit `tool/backend/tool.py`: `run(inputs, options)` returns `{"outputs": {...}}` or raises
   `BadInput`. `backend/server.py` is the HTTP contract with the standard library only: `/health`,
   `/devvy/manifest`, `/run` with bulk, the token check, `127.0.0.1:$PORT`.
3. Add cases to `tool/tests/contract.json`, then `node .devvy-tool/devvy-tool.mjs test`:
   ```text
   ✓ start the backend: http://127.0.0.1:41733
   ✓ GET /health: HTTP 200
   ✓ GET /devvy/manifest: matches devvy-tool.json
   ✓ refuses requests without the Devvy token: HTTP 401
   ✓ SHA-256 of hello
   ✓ MD5 of hello
   ✓ An unknown algorithm is an error: error: …
   ✓ bulk: items in one call: 2 items
   ```
4. `node .devvy-tool/devvy-tool.mjs dev` with the desktop app open: the tool appears under Tool
   Builder > Add a tool > From devvy-tool dev. Add it, choose **Review and trust**, then **Open tool**.
5. Push to GitHub; create a release `v1.0.0`. CI tests it, attaches `checksum-1.0.0.zip` and publishes
   it to your catalog. Everyone subscribed gets **Checksum** in My tools.

## End to end: a Java tool

1. `node tools/devvy-tool/devvy-tool.mjs init java ../unit-convert && cd ../unit-convert`
2. `tool/backend/Main.java` is a single-file Java 17 program on the JDK's own `HttpServer` (no
   framework, no build step): the manifest starts it with `["java", "-Xmx256m", "backend/Main.java"]`
   and declares `"runtimes": ["java>=17"]` and `"startTimeoutSeconds": 60` (the first start compiles).
   Put your logic in `convert(...)`; keep the `/health`, `/run` and token handling.
3. `node .devvy-tool/devvy-tool.mjs test` starts the JVM, checks health and the token, runs the cases.
4. A larger service (Spring Boot, Quarkus, Micronaut) works the same way: `start` runs your built jar
   (`["java", "-jar", "build/app.jar"]`), the service reads `PORT` and checks `X-Devvy-Tool-Token`.
   Build the jar in CI before `pack`, or ship it as a `container` backend with `image` and `port`.
5. Release as for Python. A person with an older Java sees "java 11.0.2 is installed, but the tool needs java>=17." (or "java is not installed …") instead of a failure.

## Your organisation's catalog

A company runs its own Devvy (the web app and backend, deployed by its CI/CD from its repository:
[`deploy/org-hosted`](../../deploy/org-hosted/README.md)). With `DEVVY_CATALOG_DIR` set, the backend is
also the organisation's tool catalog:

| | |
|---|---|
| `GET /api/catalog/` | Name, key id, public key (`trustKey`), number of tools. |
| `GET /api/catalog/catalog.json` | `{"format": "devvy-tool-catalog", "version": 1, "token": "<body>.<signature>"}`, Ed25519-signed. |
| `GET /api/catalog/tools/<id>-<version>.zip` | The packages. |
| `POST /api/catalog/publish` | A package from CI (`Authorization: Bearer <DEVVY_CATALOG_PUBLISH_TOKEN>`). The server checks its checksums and manifest, refuses versions that are not newer, re-signs the catalog. |

In each app (Enterprise): add the company key (Settings > Tool packs > **Add company pack key**, the
`trustKey` above; or ship it in your signed company policy), then Settings > **Tool catalogs** >
your Devvy's address > **Subscribe**. The app verifies the signature, installs the catalog's tools,
and checks again at start-up every six hours (or **Check now**): new versions are installed by
themselves. Each package's sha256 must match the signed catalog. Tools you added yourself with the
same id are never replaced by a catalog.

## Security

- **Sandboxed web apps**: an opaque origin (no `allow-same-origin`), no top navigation, no popups, a
  CSP with no network (`default-src 'none'; connect-src 'none'`), every bridge message validated.
- **Programs only through the local engine**, never the hosted web app (public mode refuses the
  tool host entirely), never a paired website, never a remote engine.
- **Trust prompt on first run** for anything that is not client-side: publisher, command or service,
  hosts, secrets and runtimes. The person's acceptance is a fingerprint of exactly those fields; any
  change to them asks again (also after a catalog update).
- **Declared hosts and secrets only**: remote calls only to `backend.hosts`, no redirects; only
  declared secret variables reach the tool; engine credentials and `DEVVY_SECRET_*` are stripped from
  its environment.
- **Limits**: a timeout per run (the whole process tree is killed), a memory cap (Linux and macOS),
  output files only from the run's own folder, replies up to 50 MB.
- **Local services** bind to 127.0.0.1 and must check `X-Devvy-Tool-Token`, so other programs and
  web pages on the computer cannot use them. The live test checks this.
- **Signed catalogs**: Ed25519 over the catalog with your company key; package sha256s pinned by it;
  zip paths checked (no `..`, no absolute paths), sizes capped.
- **Roles**: `access.roles` hides the tool from other roles, on top of your [tool access policy](tool-access.md).
- **Assistants**: the MCP tool `devvy_run_my_tool` is opt-in (off by default) and runs only tools
  already trusted on that computer, without secrets.

## Plans

| | Free | Pro | Enterprise |
|---|---|---|---|
| Use onboarded tools you have | ✓ | ✓ | ✓ |
| Add tools (folder, zip, Git, manifest), live test | | ✓ | ✓ |
| `devvy-tool` CLI, templates, CI workflow | ✓ (open source) | ✓ | ✓ |
| Subscribe to a company tool catalog, host one | | | ✓ |

## Limits and what is not there yet

- The memory cap is not enforced on Windows (the timeout is).
- The `container` backend is implemented and unit-tested but has had less real-world use than the
  others; prefer `http` with `start` where you can.
- Workflows and the scheduled (headless) runner do not run onboarded tools yet: open them in the app,
  or from an AI assistant with `devvy_run_my_tool`.
- The CLI is not on npm yet: use it from this repository or the copy `init` vendors.
