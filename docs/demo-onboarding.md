# Demo: bring your own tool, any stack (about 5 minutes)

What it shows: drop a folder with one function in it, run `build`, and it is a Devvy tool. A Python
tool and a Java tool; the trust prompt; the live test panel; and a company catalog delivering a
tool to another app.
Full guide: [docs/guide/onboard-a-tool.md](guide/onboard-a-tool.md).

## Before the demo

- The desktop app (or the editor extension) running, with a Pro licence; Enterprise for part 4.
- Python 3.9+ and Java 17+ on the computer (`python3 --version`, `java -version`).
- A terminal at the root of this repository. A scratch repository with the Python example in it:
  ```bash
  node tools/devvy-tool/devvy-tool.mjs init python /tmp/demo-tools
  ```
- For part 4, a hosted catalog. Locally, a backend with the catalog on:
  ```bash
  node tools/devvy-tool/devvy-tool.mjs keygen demo-1          # note the two lines it prints
  cd backend && DEVVY_CATALOG_DIR=/tmp/demo-catalog DEVVY_CATALOG_KEY_ID=demo-1 \
    DEVVY_CATALOG_PRIVATE_KEY=<private> DEVVY_CATALOG_PUBLISH_TOKEN=demo-token \
    uvicorn server:app --port 8100
  ```
  and the public key `demo-1:…` added in the app: Settings > Tool packs > Add company pack key.

## 1. Place files, build (90 s)

1. Show `/tmp/demo-tools/tools/checksum/`: `tool.json` (a name, a description, the algorithm
   select), `backend/main.py` (one function with `@devvy.tool`) and `tests/*.json`
   (`{ "inputs", "options", "expect" }`). "No manifest, no server, no contract to learn."
2. `cd /tmp/demo-tools && node .devvy-tool/devvy-tool.mjs doctor`: stack python, command mode, the
   Python version found.
3. `node .devvy-tool/devvy-tool.mjs build`: it writes `.devvy/devvy-tool.json` (show it: inputs and
   outputs inferred from the tests), runs the cases and bulk, and packs
   `dist/tools/checksum-0.1.0.zip`.
4. `node .devvy-tool/devvy-tool.mjs dev tools/checksum`: "it registers the folder with the running
   Devvy".

## 2. Add it in the app, trust it, test it (90 s)

1. Tool Builder > New tool > **Add a tool (any stack)** > **From devvy-tool dev** > Checksum > Add.
2. The tool's page: **Where it runs** (the engine on this computer), **What you trust** (publisher,
   the command it starts, the runtimes). Choose **Review and trust**: the same lines in a prompt.
3. **Run the tests**: the checks in the live test panel. **Sample run**: the digest of "hello".
4. **Open tool**: it is a normal Devvy tool: a tab, the algorithm option, Copy and Download, search
   (Ctrl+K "checksum").
5. Point out: edit `main.py`, `build` again and press **Reload**: a changed command asks for trust
   again.

## 3. A Java tool in four files (60 s)

1. `node .devvy-tool/devvy-tool.mjs new length --lang java`: `tool.json`, `backend/Main.java`,
   `backend/DevvyTool.java` (the helper, JDK only) and `tests/hello.json`. Show `Main.java`: one
   lambda.
2. `node .devvy-tool/devvy-tool.mjs build`: both tools; the Java one is compiled with `javac` into
   `.devvy/tool.jar`, with `java>=17` in the generated manifest.
3. Add a tool > **Folder** > `/tmp/demo-tools/tools/length` > Add. The page shows the Java version
   found. Review and trust, **Run the tests**, open it. "Same idea, different language. Rust, Node
   and Go work the same way."

## 4. Publish to the company catalog, receive it elsewhere (90 s)

1. `DEVVY_CATALOG_TOKEN=demo-token node .devvy-tool/devvy-tool.mjs publish --to http://127.0.0.1:8100`:
   every tool `build` packed (in CI: `devvy-tool build && devvy-tool publish --to $CATALOG_URL`).
2. `curl http://127.0.0.1:8100/api/catalog/`: the catalog's name, key and the two tools.
3. In the app (or a second profile / the editor extension): Settings > **Tool catalogs** >
   `http://127.0.0.1:8100` > Subscribe. Checksum appears in My tools, installed after the signature
   and its sha256 were checked.
4. Add `"version": "1.0.1"` to `tools/checksum/tool.json` (or tag `checksum-v1.0.1`), `build`,
   publish again, **Check now**: "Updated Checksum 1.0.1".

## 5. Wrap-up (30 s)

- Any stack: Python, Java, Rust, Node, Go, a Dockerfile or any executable; detected from the files,
  with a one-file helper per language so the tool is one function.
- Under the hood the same contracts as before (command, HTTP, container, client-side JavaScript),
  and a full `devvy-tool.json` still works for anyone who wants control.
- Safe by default: trust on first run, declared hosts and secrets only, timeouts and memory caps,
  signed catalogs, roles, and the hosted web app never runs programs.

## If something goes wrong

- "needs the Devvy engine": start the desktop app; the web app cannot run programs.
- "not built yet: run devvy-tool build": the app adds a `tool.json` folder after `build`.
- `doctor` lists what is missing on the computer (Python, a JDK, cargo …) and how to get it.
- "java … is installed, but the tool needs java>=17": point `JAVA_HOME`/`PATH` at a newer JDK.
- "The catalog is signed with the key …, which you have not added": add the `demo-1:` key first.
- A test fails: `build` prints the case, what was expected and what came back.
