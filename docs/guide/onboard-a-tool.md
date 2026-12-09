# Onboard a tool, in any stack

## Add a tool in 3 steps

Backends can be Python, Java, Rust, Node, Go, a container or any program. You place files, build,
and push; `devvy-tool` works out the rest.

**1. Place files.** One folder per tool under `tools/` (or start one with
`node tools/devvy-tool/devvy-tool.mjs new word-count --lang python`; also `node`, `java`, `rust`, `go`):

```text
tools/word-count/
  tool.json          { "name": "Word count", "description": "Counts the words in a text." }
  backend/           your program: main.py, Main.java, Cargo.toml, main.mjs, go.mod, a Dockerfile or `run`
  frontend/          optional: index.html (your own web app), form.json (form overrides), run.js (no server)
  tests/*.json       optional: { "inputs": { "text": "a b" }, "expect": { "words": 2 } }
```

**2. Build.** `node tools/devvy-tool/devvy-tool.mjs build` finds every tool, detects its stack,
builds it with that stack's own tools, writes the full manifest to `tools/<id>/.devvy/devvy-tool.json`
(your `tool.json` is never changed), validates it, runs the tests and packs each tool into
`dist/tools/<id>-<version>.zip`. `devvy-tool doctor` shows what it detected and which build tools are
missing, before you build.

**3. Push.** CI runs `devvy-tool build && devvy-tool publish --to $CATALOG_URL`: every new version
lands in your organisation's catalog, and every Devvy subscribed to it installs it. That is the whole
flow. (Versions already in the catalog are skipped, so publishing on every push is safe.)

### What is detected

The stack comes from the files in `backend/` (or the tool folder itself), checked in this order:

| Files | Stack | Build | Runs |
|---|---|---|---|
| an executable `run` (and `run.cmd` for Windows) | any program | none | `backend/run` |
| `Dockerfile` | container | `docker build -t devvy-tool/<id>:<version>` | the image, port from `EXPOSE` (else 8080) |
| `Cargo.toml` | Rust | `cargo build --release` | `.devvy/bin/<id>` |
| `go.mod` | Go | `go build` (CGO off) | `.devvy/bin/<id>` |
| `pom.xml` / `build.gradle(.kts)` | Java | `mvn -q package` / `gradle build` (the wrappers when present) | `java -jar .devvy/tool.jar` |
| `package.json` | Node | `npm ci` (or `npm install`), `npm run build --if-present`, then only runtime dependencies | `node <main>` (`main.mjs`, `index.js`, …) |
| `pyproject.toml` / `requirements.txt` / `main.py` | Python | `pip install --target backend/_deps` (shipped with the tool) | `python3 backend/main.py` |
| `*.java` only | Java | `javac --release 17` into `.devvy/tool.jar` | `java -jar .devvy/tool.jar` |
| `*.ts` / `*.js` / `*.py` / `*.go` only | Node / Python / Go | as above | as above |
| no backend, `frontend/run.js` | no server | none | in Devvy's sandbox |

| Setting | Inferred from | Override in `tool.json` |
|---|---|---|
| `id` | the folder name (`Word_Count` → `word-count`) | `"id"` |
| `version` | a git tag on the commit (`<id>-v1.2.0` first, then `v1.2.0`), then the package file (`package.json`, `Cargo.toml`, `pyproject.toml`, `pom.xml`, `build.gradle`), else `0.1.0`; CI can set `DEVVY_TOOL_VERSION` | `"version"` |
| contract | **command** (JSON on stdin, JSON on stdout), unless the program reads `$PORT` and does not use the helper: then **http** | `"backend": { "type": "http" }` (a partial `backend` is merged; a full one with `command`/`start`/`image` is used as it is) |
| inputs, options, outputs | `frontend/form.json`, then the tests (input and option names, types and samples; output names and kinds), else one text input and whatever the tool returns | `"inputs"`, `"options"`, `"outputs"` |
| frontend | `frontend/index.html` → your web app; otherwise a form | `"frontend"` |
| category, icon | `my-tools`, a package icon | `"category"`, `"icon"`, any other manifest field |
| how to build | the table above | `"build": "make"` (or a list), `"stack": "python"` |

A `tests/*.json` file is one case `{ "name"?, "inputs", "options"?, "files"?, "expect" }`, a list of
cases, or `{ "cases": [...] }`. `expect` is the outputs (`"Hello"` is the output `result`;
`{ "words": 2 }` the output `words`), or `{ "error": true }`.

### One function per language

`devvy-tool new` (and `init`) copy a small helper into the tool (vendored: nothing to install, no
registry). You write one function; the helper reads the request, calls it, and prints the reply. It
also answers as an HTTP service when the tool says `"backend": { "type": "http" }`. A string becomes
the output `result`, an object becomes the outputs by name, an exception becomes the error.

Python (`backend/main.py` + `backend/devvy.py`):

```python
import devvy


@devvy.tool
def run(inputs, options):
    words = inputs.get("text", "").split()
    if options.get("unique"):
        words = set(words)
    return {"words": len(words)}
```

Java (`backend/Main.java` + `backend/DevvyTool.java`, JDK 17+ only):

```java
public class Main {
  public static void main(String[] args) {
    DevvyTool.run((inputs, options) -> {
      String text = DevvyTool.str(inputs, "text", "").trim();
      int words = text.isEmpty() ? 0 : text.split("\\s+").length;
      return DevvyTool.map("words", words);
    });
  }
}
```

Rust (`backend/Cargo.toml` with `serde_json = "1"`, `backend/src/main.rs` + `backend/src/devvy.rs`):

```rust
mod devvy;
use serde_json::{json, Value};

fn main() {
    devvy::run(|inputs: &Value, _options: &Value| {
        let text = devvy::text(inputs, "text");
        Ok(json!({ "words": text.split_whitespace().count() }))
    });
}
```

Node (`backend/main.mjs` + `backend/devvy.mjs`, no dependencies):

```js
import devvy from './devvy.mjs';

devvy.tool(async (inputs, options) => {
  const words = String(inputs.text ?? '').split(/\s+/).filter(Boolean);
  return { words: (options.unique ? new Set(words) : words).length };
});
```

Go (`backend/go.mod`, `backend/main.go` + `backend/devvy/devvy.go`) is the same shape:
`devvy.Run(func(inputs, options map[string]any) (any, error) { … })`. A program without a helper
works too: read one JSON request on stdin, print one JSON reply (see
[Backends and their contracts](#backends-and-their-contracts)).

### CI

GitHub Actions: `devvy-tool init` adds `.github/workflows/devvy-tool.yml`, which calls the reusable
workflow in this repository (`.github/workflows/devvy-tool.yml`). It sets up only the toolchains the
tools need (from `devvy-tool doctor --json`), builds and tests on every push and pull request,
uploads `dist/` as an artifact and, on pushes to the default branch, publishes to the catalog when
the repository has the variable `DEVVY_CATALOG_URL` and the secret `DEVVY_CATALOG_TOKEN`.

Bitbucket Pipelines (or any CI: the steps are the same two commands), with `DEVVY_CATALOG_URL` and a
secured `DEVVY_CATALOG_TOKEN` as repository variables and the CLI vendored by `init` in
`.devvy-tool/`:

```yaml
# bitbucket-pipelines.yml
image: node:22
definitions:
  steps:
    - step: &tools
        name: Build, test and publish Devvy tools
        script:
          # Toolchains your tools need ("node .devvy-tool/devvy-tool.mjs doctor" lists them), for example:
          - apt-get update -qq && apt-get install -y -qq python3 python3-pip openjdk-17-jdk-headless golang > /dev/null
          - curl -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal && . "$HOME/.cargo/env"
          - node .devvy-tool/devvy-tool.mjs build --out dist
          - if [ "$BITBUCKET_BRANCH" = "main" ]; then node .devvy-tool/devvy-tool.mjs publish --to "$DEVVY_CATALOG_URL" --out dist; fi
        artifacts: [dist/**]
pipelines:
  default: [ { step: *tools } ]
```

### In the app

Tool Builder > Add a tool > **Folder** takes a tool folder **after `devvy-tool build`**: the engine
reads the manifest the build wrote in `.devvy/` and never builds or guesses anything itself, so the
app, the CLI and CI run exactly the same manifest. (We chose this over a second copy of the detection
in the engine: one implementation, and building needs the toolchains anyway.) An unbuilt folder is
refused with "run devvy-tool build". **Zip** takes the packages in `dist/tools/`. `devvy-tool dev`
builds the tool and adds the folder to a running Devvy in one step.

### Good to know

- Rust and Go build a native program for the computer that builds it (CI builds for Linux x64). For
  tools that must run on Windows and macOS as well, build there too, or set
  `"backend": { "command": ["go", "run", "./backend"] }` (or `cargo run`), which needs the
  toolchain on each computer. Python, Node, Java and a `run` script (with `run.cmd` for Windows) are portable as they are.
- Python dependencies are installed with `pip --target` into `backend/_deps` and shipped with the
  tool: pure-Python packages work everywhere; packages with native code work on the build platform.
- A container image built by `devvy-tool build` exists only on that computer: push it to a registry
  and set `"backend": { "image": "ghcr.io/acme/tool:1.0", "port": 8080 }`.
- In HTTP mode there is no per-run output folder: return output files as `{ "name", "base64" }`.
- Add `.devvy/`, `dist/`, `_deps/`, `target/` and `node_modules/` to `.gitignore` (`new` and
  `init` do).
- A full `devvy-tool.json` (with `"manifestVersion": 2`) still works everywhere as before and is used
  as it is: `build` validates, tests and packs it without inferring anything. The rest of this page
  is the reference for that manifest, which is also what `build` generates.

---

# Reference

Devvy can host tools your team already has, or builds, in **any language**: a Python script, a Java
service, a Go or Rust binary, a Node server, a .NET program, a container. Every tool is described by
a `devvy-tool.json` (written by you, or generated by `devvy-tool build` from a minimal `tool.json`, as
above), and it gets the same place as the built-in tools: search, tabs, favourites, the input and
output panes, roles, and the AI assistants.

There are two ways in:

- **In the app, no repository needed.** Tool Builder > New tool > **Add a tool**: from a folder on
  your computer, a zip, a Git URL or a manifest. A live test panel checks it before you use it.
- **From a repository.** Tools in `tools/<id>/`, built and published by CI (see the three steps
  above); every subscribed Devvy app installs each new version by itself.

> The [Tool Builder's own kinds](custom-tools.md) (a script, an HTTP front, a web page by address)
> are still the quickest way to make a small tool inside the app. Use a `devvy-tool.json` when the
> tool has its own code base, its own frontend, or a backend in another language.

## Contents

- [How it fits together](#how-it-fits-together)
- [The manifest: devvy-tool.json](#the-manifest-devvy-tooljson)
- [Backends and their contracts](#backends-and-their-contracts)
- [Frontends and the bridge](#frontends-and-the-bridge)
- [Add a tool in the app](#add-a-tool-in-the-app)
- [From a repository](#from-a-repository)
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
| **Folder** | The path of the tool's folder on this computer: a full `devvy-tool.json`, or a `tool.json` folder after `devvy-tool build` (read from `.devvy/`). Linked, not copied: build again and **Reload** to pick up edits. | Desktop app or editor extension |
| **Zip** | A package from `devvy-tool build` (`dist/tools/`) or `pack` (its checksums are verified), or a zip of a folder with a full manifest. Client-side tools are read in the browser. | Any; the engine for tools that run programs |
| **Git URL** | An `https://` repository (and a branch or tag) with a full `devvy-tool.json` at the top or in `tool/` (the engine does not build; for `tool.json` folders use the package). The engine clones it shallowly, without submodules. | Desktop app or editor extension |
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

## From a repository

The CLI lives in this repository at `tools/devvy-tool` (Node 18+, no dependencies). `init` starts a
repository from an example and copies the CLI (with the language helpers) into it (`.devvy-tool/`),
so the repository and its CI work on their own:

```bash
node tools/devvy-tool/devvy-tool.mjs init python ../my-tools   # python | java | node | go | rust | command | form | webapp
cd ../my-tools
node .devvy-tool/devvy-tool.mjs new word-count --lang rust     # another tool next to it
node .devvy-tool/devvy-tool.mjs doctor       # what is detected for each tool, what is missing
node .devvy-tool/devvy-tool.mjs build        # build, generate .devvy/devvy-tool.json, test, pack into dist/
node .devvy-tool/devvy-tool.mjs dev tools/checksum   # build, a preview page at http://127.0.0.1:5199, and add it to a running Devvy
node .devvy-tool/devvy-tool.mjs publish --to https://devvy.example.com   # DEVVY_CATALOG_TOKEN=…; every tool build packed
```

The layout:

```text
my-tools/
  tools/
    checksum/
      tool.json            { "name", "description", … }: the rest is inferred
      backend/             main.py and devvy.py (the helper)
      tests/*.json         { "inputs", "options", "expect" }
      .devvy/              written by build: devvy-tool.json, tests.json, built programs (git-ignored)
    word-count/…
  dist/                    written by build: tools/<id>-<version>.zip (+ .sha256), devvy-build.json
  .github/workflows/devvy-tool.yml   calls the reusable workflow
  .devvy-tool/                       the CLI, vendored
```

`build [root] [--out dist] [--no-test] [--no-pack]` takes `./tools` (or the current folder) by
default, builds every tool it finds and fails when any tool fails (the others are still built).
`validate`, `test`, `dev` and `pack` still take one tool's folder; for a `tool.json` folder `validate`
checks what would be generated, and `test` and `pack` use what `build` wrote.

Publishing targets: `publish --to <hosted Devvy>` (above), `publish --catalog <folder> [--base-url …]`
keeps a signed static catalog in a folder (for any web server or object store; needs
`DEVVY_CATALOG_PRIVATE_KEY` and `DEVVY_CATALOG_KEY_ID`), and `publish --github-release <tag>`
attaches the packages to a release. Without a folder, `publish` takes every tool in
`dist/devvy-build.json`; with a folder that has a full `devvy-tool.json`, it packs and publishes that
one tool as before.

## End to end: a Python tool

1. `node tools/devvy-tool/devvy-tool.mjs init python ../my-tools && cd ../my-tools`
2. `tools/checksum/backend/main.py` is one function with `@devvy.tool`: it returns
   `{"digest": …}` or raises. `tool.json` adds the `algorithm` select and `bulk`; the text input
   comes from the tests.
3. Add a case as `tools/checksum/tests/<name>.json`, then `node .devvy-tool/devvy-tool.mjs build`:
   ```text
   ▸ tools/checksum
     stack python, from backend/main.py; command backend: uses the devvy helper: JSON on stdin, JSON on stdout
     manifest: checksum 0.1.0, form frontend, command backend (.devvy/devvy-tool.json)
     test: ✓ start the backend: command
     test: ✓ md5
     test: ✓ sha256
     test: ✓ unknown-algorithm: error: Unknown algorithm 'crc0'; use one of md5, sha1, sha256, sha512.
     test: ✓ bulk: items in one call: 2 items
     packed dist/tools/checksum-0.1.0.zip (5234 bytes)
   ```
4. `node .devvy-tool/devvy-tool.mjs dev tools/checksum` with the desktop app open: the tool appears
   under Tool Builder > Add a tool > From devvy-tool dev. Add it, choose **Review and trust**, then
   **Open tool**.
5. Tag `checksum-v1.0.0` (or set `"version"`) and push. CI builds, tests and publishes
   `checksum-1.0.0.zip` to your catalog. Everyone subscribed gets **Checksum** in My tools.

## End to end: a Java tool

1. `node tools/devvy-tool/devvy-tool.mjs init java ../units && cd ../units`
2. `tools/unit-convert/backend/Main.java` calls `DevvyTool.run((inputs, options) -> …)`;
   `DevvyTool.java` is the helper (one file, JDK only). `build` compiles both with
   `javac --release 17` into `.devvy/tool.jar` and the manifest runs `java -jar .devvy/tool.jar`
   with `"runtimes": ["java>=17"]`.
3. A Maven or Gradle project works the same way: put `pom.xml` or `build.gradle` in `backend/`;
   `build` runs `mvn -q package` or `gradle build` and takes the largest jar (make it runnable: a
   `Main-Class` and its dependencies, for example with the shade or assembly plugin). A service
   (Spring Boot, Quarkus, Micronaut) that reads `PORT` and checks `X-Devvy-Tool-Token` is detected
   as `http`, or say `"backend": { "type": "http" }`.
4. A person with an older Java sees "java 11.0.2 is installed, but the tool needs java>=17." (or
   "java is not installed …") instead of a failure.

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
| `devvy-tool` CLI (`new`, `build`, `doctor`, `publish`), language helpers, templates, CI workflow | ✓ (open source) | ✓ | ✓ |
| Subscribe to a company tool catalog, host one | | | ✓ |

## Limits and what is not there yet

- The memory cap is not enforced on Windows (the timeout is).
- The `container` backend is implemented and unit-tested but has had less real-world use than the
  others; prefer `http` with `start` where you can.
- Workflows and the scheduled (headless) runner do not run onboarded tools yet: open them in the app,
  or from an AI assistant with `devvy_run_my_tool`.
- The CLI is not on npm yet: use it from this repository or the copy `init` vendors.
- The app does not build: a `tool.json` folder is added after `devvy-tool build` (the app says so).
- `build` makes Rust and Go programs for the computer it runs on: build on each platform you serve,
  or set `"backend": { "command": ["cargo", "run", "--release", "-q"] }` (or `go run .`).
- The Maven, Gradle and Docker builds are detected and run as usual, but only the plain `javac`,
  pip, npm, cargo and go builds are exercised by the CLI tests.
