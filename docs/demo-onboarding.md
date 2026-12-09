# Demo: bring your own tool, any stack (about 5 minutes)

What it shows: a Python tool and a Java tool, written outside Devvy, become Devvy tools; the trust
prompt; the live test panel; and a company catalog delivering a tool to another app.
Full guide: [docs/guide/onboard-a-tool.md](guide/onboard-a-tool.md).

## Before the demo

- The desktop app (or the editor extension) running, with a Pro licence; Enterprise for part 4.
- Python 3.9+ and Java 17+ on the computer (`python3 --version`, `java -version`).
- A terminal at the root of this repository. Two scratch folders:
  ```bash
  node tools/devvy-tool/devvy-tool.mjs init python /tmp/demo-checksum
  node tools/devvy-tool/devvy-tool.mjs init java /tmp/demo-units
  ```
- For part 4, a hosted catalog. Locally, a backend with the catalog on:
  ```bash
  node tools/devvy-tool/devvy-tool.mjs keygen demo-1          # note the two lines it prints
  cd backend && DEVVY_CATALOG_DIR=/tmp/demo-catalog DEVVY_CATALOG_KEY_ID=demo-1 \
    DEVVY_CATALOG_PRIVATE_KEY=<private> DEVVY_CATALOG_PUBLISH_TOKEN=demo-token \
    uvicorn server:app --port 8100
  ```
  and the public key `demo-1:…` added in the app: Settings > Tool packs > Add company pack key.

## 1. A Python tool from a repository (90 s)

1. Show `/tmp/demo-checksum/tool/devvy-tool.json`: name, inputs, a `select` option, outputs,
   `"backend": {"type": "http", "start": ["python3", "backend/server.py"]}`, `"runtimes": ["python>=3.9"]`.
   "This is the only Devvy-specific file. The service is plain Python with the standard library."
2. `cd /tmp/demo-checksum && node .devvy-tool/devvy-tool.mjs test`: the backend starts, health, the
   token check and three contract cases pass, then bulk.
3. `node .devvy-tool/devvy-tool.mjs dev`: "it registers the folder with the running Devvy".

## 2. Add it in the app, trust it, test it (90 s)

1. Tool Builder > New tool > **Add a tool (any stack)** > **From devvy-tool dev** > Checksum > Add.
2. The tool's page: **Where it runs** (the engine on this computer), **What you trust** (publisher,
   the command it starts, the runtimes). Choose **Review and trust**: the same lines in a prompt.
3. **Run the tests**: the checks in the live test panel. **Sample run**: the digest of "hello".
4. **Open tool**: it is a normal Devvy tool: a tab, the algorithm option, Copy and Download, search
   (Ctrl+K "checksum").
5. Point out: change `start` in the manifest and press **Reload**: the tool asks for trust again.

## 3. A Java tool from a folder (60 s)

1. Add a tool > **Folder** > `/tmp/demo-units` > Add. The manifest says `java>=17`; the page shows
   the Java version found.
2. Review and trust, **Run the tests** (the first start compiles `Main.java`, a few seconds), then
   open it and convert 1 km to feet.
3. "Same contract, different language: `GET /health`, `POST /run`, the token header."

## 4. Publish to the company catalog, receive it elsewhere (90 s)

1. `cd /tmp/demo-units && DEVVY_CATALOG_TOKEN=demo-token node .devvy-tool/devvy-tool.mjs publish --to http://127.0.0.1:8100`
   (in CI the reusable workflow does this on each release).
2. `curl http://127.0.0.1:8100/api/catalog/`: the catalog's name, key and one tool.
3. In the app (or a second profile / the editor extension): Settings > **Tool catalogs** >
   `http://127.0.0.1:8100` > Subscribe. The Length converter appears in My tools, installed after the
   signature and its sha256 were checked.
4. Bump `version` to `1.0.1`, publish again, **Check now**: "Updated Length converter 1.0.1".

## 5. Wrap-up (30 s)

- Any stack: command (stdin/stdout JSON), local or remote HTTP, container, or client-side JavaScript;
  a form or the tool's own web app in a sandboxed frame with the `window.devvy` bridge.
- Safe by default: trust on first run, declared hosts and secrets only, timeouts and memory caps,
  signed catalogs, roles, and the hosted web app never runs programs.
- Templates for Python, Java, Node, Go, a command, a form and a web app, each with contract tests and
  a CI workflow.

## If something goes wrong

- "needs the Devvy engine": start the desktop app; the web app cannot run programs.
- "java … is installed, but the tool needs java>=17": point `JAVA_HOME`/`PATH` at a newer JDK.
- "The catalog is signed with the key …, which you have not added": add the `demo-1:` key first.
- The service does not start: the live test shows the last lines of its output.
