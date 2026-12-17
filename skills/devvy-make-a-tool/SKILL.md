---
name: devvy-make-a-tool
description: Make a custom tool for Devvy Studio. Use when the user wants to add their own tool to Devvy, turn a script, a command-line program, a service or a web app into a Devvy tool, write a devvy-tool.json or tool.json, use the devvy-tool command (new, build, doctor, test, dev, publish), write a Tool Builder script or HTTP tool, or fix a tool that fails devvy-tool build or validate.
license: AGPL-3.0-only
metadata:
  source: devvy
  owner: Devvy
  version: 1.0.0
  tags: devvy, tools, authoring
  tools: tool-builder
---

# Making a custom tool for Devvy

A custom tool gets the same place in Devvy as a built-in one: search, tabs, favourites, the input
and output panes. There are two ways to make one. Pick the smallest that fits.

| The tool is… | Make it as | Where it is described |
|---|---|---|
| A few lines of JavaScript on text | A **script** tool in the Tool Builder | `docs/guide/custom-tools.md` |
| A call to a service that already exists | An **HTTP service** tool in the Tool Builder | `docs/guide/custom-tools.md` |
| A web app that already exists, shown in a tab | A **web app** tool in the Tool Builder | `docs/guide/custom-tools.md` |
| A program with its own code, in any language (Python, Node, Java, Go, Rust, a container, a command) | A **tool folder**, built with `devvy-tool` | `docs/guide/onboard-a-tool.md` |

Both guides are in the Devvy repository (https://github.com/dineshrvl/devvy). Read the one that
applies before writing anything beyond what this skill shows.

## A: a Tool Builder tool (one JSON file)

Write a file in the `devvy-tool` format, version 1. The user imports it in the app: **Settings > My
tools > New tool**, or the Tool Builder's import.

A script: the code is the body of an async function that receives `input` (the text), `options`
(by id) and `vars` (the environment's non-secret variables) and returns the output (a string as it
is, anything else as indented JSON). It runs in a sandbox: no network unless the user turns it on,
5 seconds.

```json
{
  "$schema": "https://thedevvy.com/schemas/devvy-tool-v1.json",
  "format": "devvy-tool",
  "version": 1,
  "kind": "script",
  "name": "Keep matching lines",
  "description": "Keeps only the lines that contain a word.",
  "options": [{ "id": "word", "label": "Word", "kind": "text", "default": "error" }],
  "script": { "code": "return input.split('\\n').filter((l) => l.includes(options.word)).join('\\n');" }
}
```

An HTTP service: `{{input}}`, `{{options.id}}` and `{{variable}}` are filled in; `{{input | json}}`
writes a JSON string with its quotes.

```json
{
  "$schema": "https://thedevvy.com/schemas/devvy-tool-v1.json",
  "format": "devvy-tool",
  "version": 1,
  "kind": "http",
  "name": "Summarise with our service",
  "http": {
    "method": "POST",
    "url": "{{summaryBaseUrl}}/v1/summarise",
    "headers": [{ "name": "Authorization", "value": "Bearer {{summaryToken}}" }],
    "body": "{ \"text\": {{input | json}} }",
    "timeoutSeconds": 60,
    "responsePath": "result.summary"
  }
}
```

Options are `text`, `number` or `toggle`. A web app tool is `"kind": "webapp"` with
`"webapp": { "url": "https://…", "bridge": true }`. Several tools go in one file as
`"format": "devvy-tools"` with a `"tools"` list.

Permissions are never part of a file: an imported tool starts without network access and without
secret variables, and the user turns on what it needs after reading it. Tell them which switches
the tool needs (**Network access**, **Use secret variables**) and why.

With Devvy connected over MCP and the user's permission ("My tools" under **Devvy: Let AI Make
Changes…**, or "Allow changes to your saved data" in Claude's Devvy settings), `devvy_my_tool_save`
adds a Tool Builder tool directly; `devvy_my_tools` lists what is there.

## B: a tool folder, built with devvy-tool

`devvy-tool` is one file with no dependencies (Node 18 or later): `tools/devvy-tool/devvy-tool.mjs`
in the Devvy repository, or `.devvy-tool/devvy-tool.mjs` in a repository that `devvy-tool init`
set up. Below, `devvy-tool` stands for `node <path>/devvy-tool.mjs`.

1. **Start the folder**, or lay it out by hand:

   ```sh
   devvy-tool new word-count --lang python      # also: node, java, rust, go
   ```

   ```text
   tools/word-count/
     tool.json          { "name": "Word count", "description": "Counts the words in a text." }
     backend/           the program: main.py, main.mjs, Main.java, Cargo.toml, go.mod, a Dockerfile or an executable `run`
     frontend/          optional: index.html (the tool's own page), form.json (form overrides), run.js (no server)
     tests/*.json       { "inputs": { "text": "a b" }, "expect": { "words": 2 } }
   ```

2. **Write one function.** `new` copies a small helper beside it (nothing to install). Return a
   string for the output `result`, an object for outputs by name; raise an error for the tool's
   error message.

   ```python
   import devvy


   @devvy.tool
   def run(inputs, options):
       words = inputs.get("text", "").split()
       if options.get("unique"):
           words = set(words)
       return {"words": len(words)}
   ```

   ```js
   import devvy from './devvy.mjs';

   devvy.tool(async (inputs, options) => {
     const words = String(inputs.text ?? '').split(/\s+/).filter(Boolean);
     return { words: (options.unique ? new Set(words) : words).length };
   });
   ```

   A program without the helper works too: it reads one JSON request on stdin,
   `{"devvy": 1, "tool": "word-count", "inputs": {…}, "options": {…}}`, and prints one JSON reply,
   `{"outputs": {…}}` or `{"error": "…"}`.

3. **Write tests** in `tests/*.json`: one case, a list, or `{ "cases": [...] }`. Each is
   `{ "name"?, "inputs", "options"?, "files"?, "expect" }`; `expect` is the outputs, or
   `{ "error": true }`. The build also reads input, option and output names from the tests, so a
   tool with tests needs nothing more in `tool.json`.

4. **Check and build.**

   ```sh
   devvy-tool doctor      # what is detected for each tool, and which build tools are missing
   devvy-tool build       # build, write .devvy/devvy-tool.json, validate, run the tests, pack dist/tools/<id>-<version>.zip
   ```

   `tool.json` is never changed by the build. Override what it infers only when it is wrong:
   `"id"`, `"version"`, `"inputs"`, `"options"`, `"outputs"`, `"category"`, `"icon"`,
   `"build"`, `"stack"`, `"backend": { "type": "http" }`.

5. **Try it in Devvy.** `devvy-tool dev` builds the tool and adds the folder to a running Devvy.
   Or in the app: Tool Builder > Add a tool > **Folder** (a built folder) or **Zip** (a package from
   `dist/tools/`). An unbuilt folder is refused with "run devvy-tool build".

6. **Publish, when the user asks.** `devvy-tool publish --to <catalog url>` with the token in the
   environment variable `DEVVY_CATALOG_TOKEN`. In CI: `devvy-tool build && devvy-tool publish --to
   "$DEVVY_CATALOG_URL"`. Versions already in the catalog are skipped.

For a tool that needs a full manifest (its own web page, a long-running HTTP service, a container,
secrets, roles), write `devvy-tool.json` with `"manifestVersion": 2` as the reference half of
`docs/guide/onboard-a-tool.md` describes, and check it with `devvy-tool validate` and
`devvy-tool test`.

## Rules

- No credentials in `tool.json`, the manifest, the code or the tests. A tool that needs one
  declares it (`"secrets": [{ "name": "API_KEY", "variable": "acme_api_key" }]` in the manifest, or
  a `{{variable}}` in an HTTP tool) and the user keeps the value in Devvy's Variables.
- A tool gets no network and no secrets until the user gives them. Never tell the user to turn on
  more than the tool needs.
- Add `.devvy/`, `dist/`, `_deps/`, `target/` and `node_modules/` to `.gitignore` (`new` and `init`
  do). Do not commit build output.
- Do not publish, push or add a tool to the user's Devvy unless they asked.
- Rust and Go tools build for the computer that builds them: say so when the tool must run on
  other systems.

## Done means

- Path A: the JSON file is valid against the schema, and the user knows how to import it and which
  switches to turn on.
- Path B: `devvy-tool build` passes with the tests, and the user has the folder or the zip to add,
  or the publish command to run.
