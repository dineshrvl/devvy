# Custom tools and the devvy-tool format

Make tools of your own in the **Tool Builder** (Settings > My tools > New tool, the My tools pane in
the sidebar, or search for "Tool Builder"). A custom tool gets the same place as the built-in ones:
search, tabs, favourites and the My Tools category. Making, editing, importing, exporting and deleting custom tools is
free. Writing a tool with AI is an Enterprise feature.

> **Want to share a tool with everyone?** Publish it to the Marketplace as a plugin, from your own
> GitHub repository: [Publish a plugin](publish-a-plugin.md). Installing other people's plugins is on
> the **Marketplace** screen, and is free.

> **A tool with its own code base, in any language?** Python, Java, Go, Node, .NET, a command-line
> program or a container: describe it in a `devvy-tool.json` and add it with Tool Builder > New tool >
> **Add a tool**, or publish it from its repository to your company's catalog. See
> [Onboard a tool, in any stack](onboard-a-tool.md).

## Three kinds

| Kind | Where the logic lives | Use it for |
|---|---|---|
| **Script** | JavaScript in a sandbox on your device | A transformation you repeat often: input text in, output out |
| **HTTP service** | Your own backend | Logic that needs a server, a database or a library you run yourself |
| **Web app** | Your own app, frontend and backend | A standalone tool with its own screen, shown in a Devvy tab |

### Script

The code is the body of an async function. It receives `input` (the text in the input editor),
`options` (by id) and `vars` (the active environment's variables; secret ones only if you allow it)
and returns the output: a string as it is, anything else as indented JSON. It runs in a Worker inside
an origin-less sandboxed frame: no access to the app, your files or other tabs, no network unless you
turn on **Network access**, and a 5-second limit.

To show a table or a list of facts instead of text, return an object with `$output`:
`{ "$output": "table", "columns": [...], "rows": [[...]], "filename": "name" }` (shown as a table;
`filename` names its download) or `{ "$output": "kv", "rows": [{ "label": ..., "value": ..., "hint": ... }] }`.

### HTTP service: a tool whose backend is yours

Describe the request; Devvy fills it in and shows the reply with the same screen as any tool (input,
options, output with Copy and Download).

- **Method, URL, headers and body template.** Write `{{input}}` where the input goes,
  `{{options.id}}` for an option and `{{name}}` for a variable of the active environment. Add a filter
  when needed: `{{input | json}}` writes a JSON string with its quotes (use it inside a JSON body),
  `{{input | url}}` encodes for a URL, `{{input | trim}}` trims.
- **Secrets.** A variable marked secret is filled in only when you turn on **Use secret variables**
  for the tool; otherwise the request is not sent and the tool says which variable it needs.
- **Response.** The reply is parsed as JSON when it is JSON. An error status (400 and up) is shown
  as the tool's error. Set a **response path** (`data.result`, `items[0].name`) to show part of it,
  or turn on **Post-process the reply** for a few lines of JavaScript that get `response`, `input`,
  `options` and `vars` and return what to show; it runs in the script sandbox, without network.
- **Timeout.** 30 seconds unless you set another, up to 300.
- **How the request travels.** When the Devvy backend is running (the desktop app, or the engine
  that VS Code starts), requests go through its local HTTP proxy, the same one the API Client uses, so
  your service does not need to allow requests from web pages (CORS). Without the backend, and always
  on the web app, the request goes straight from the app and your service must send CORS headers
  (`Access-Control-Allow-Origin`). The builder says which applies, and **Send test** shows how a test
  request travelled.

### Web app: onboard a standalone tool

Give the address of your app: `https://…`, or `http://localhost` / `http://127.0.0.1` for one running
on your computer. It opens in its own tab, in a sandboxed frame that keeps the page's own origin (so
its own login and storage work) and never the app's: it cannot read Devvy's data, files or variables.
The tab always shows that the page is a third-party site. Some sites refuse to be shown inside another
app (`X-Frame-Options` or `frame-ancestors`); your app has to allow it.

With **Bridge** on, Devvy and the page talk with `postMessage`:

| Direction | Message |
|---|---|
| Devvy → page | `{ "type": "devvy:init", "input": "…", "options": { … }, "vars": { … }, "theme": "dark" }` when the page loads, when it sends `devvy:ready`, and when you press **Send to page**. `vars` holds non-secret variables only. |
| page → Devvy | `{ "type": "devvy:ready" }`: the page is listening (Devvy answers with `devvy:init`). |
| page → Devvy | `{ "type": "devvy:output", "text": "…" }`: shown in the tab's output panel, with Copy and Download. |

```js
// In your app's page
window.addEventListener('message', (e) => {
  if (e.data?.type !== 'devvy:init') return;
  const { input, options, vars, theme } = e.data;
  const text = input.toUpperCase(); // your app's work, perhaps a call to its own backend
  e.source.postMessage({ type: 'devvy:output', text }, e.origin);
});
parent.postMessage({ type: 'devvy:ready' }, '*');
```

Devvy accepts messages only from the frame it opened and only from the origin of the address you
gave.

## Where custom tools are stored

On **this device**, in the app's local store: the desktop engine's database (shared by the desktop
app and VS Code on the same computer) or, on the web app, this browser's storage. There is no limit
on how many tools you keep. Custom tools are never sent to or stored on Devvy's servers.

To share tools: **export a file** and import it elsewhere, or on Enterprise ship them as signed
**company tool packs** ([tool packs](../tool-packs.md)), which appear for everyone who added the
company key and run on any plan.

## The file format

Export writes JSON in the **devvy-tool** format, version 1. The JSON Schema is published at
<https://thedevvy.com/schemas/devvy-tool-v1.json> (source: `website/public/schemas/devvy-tool-v1.json`),
so editors such as VS Code validate and complete the file when it has the `"$schema"` line.

- One tool: `"format": "devvy-tool"`, with the tool's fields at the top level.
- Several: `"format": "devvy-tools"` and a `"tools"` list.
- Every tool has `kind` (`script`, `http` or `webapp`), `name`, and optionally `description`,
  `inputLanguage`, `outputLanguage` (syntax colouring, for example `json`) and `options` (each
  `{ "id", "label", "kind": "text" | "number" | "toggle", "default" }`), plus the part for its kind:
  `script.code`; `http.method`, `http.url`, `http.headers`, `http.body`, `http.timeoutSeconds`,
  `http.responsePath`, `http.transform`; or `webapp.url`, `webapp.bridge`.

What import does:

- It checks the file and lists every problem with its place, for example
  `tools[1].http.url: must start with https:// or http://`.
- Every imported tool gets a new id and is added beside your tools; it never replaces one.
- **Permissions are never part of a file.** An imported tool starts without network access (a
  script cannot fetch, an HTTP tool cannot send, a web app's page is not loaded) and without secret
  variables, even if the file claims them. The builder opens it with a "review before use" notice:
  read its code, request or address, then turn on what it needs.
- Files exported before the format had a name (`"kind": "devvy-studio-tools"`) are still read; their
  tools become scripts.

### Example: a script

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

### Example: an HTTP service

```json
{
  "$schema": "https://thedevvy.com/schemas/devvy-tool-v1.json",
  "format": "devvy-tool",
  "version": 1,
  "kind": "http",
  "name": "Summarise with our service",
  "description": "Sends the text to the team's summary service.",
  "outputLanguage": "markdown",
  "options": [{ "id": "length", "label": "Sentences", "kind": "number", "default": 3 }],
  "http": {
    "method": "POST",
    "url": "{{summaryBaseUrl}}/v1/summarise",
    "headers": [
      { "name": "Authorization", "value": "Bearer {{summaryToken}}" },
      { "name": "Accept", "value": "application/json" }
    ],
    "body": "{ \"text\": {{input | json}}, \"sentences\": {{options.length}} }",
    "timeoutSeconds": 60,
    "responsePath": "result.summary"
  }
}
```

Here `summaryBaseUrl` and `summaryToken` are variables of your environment; mark the token secret and
turn on **Use secret variables** for the tool.

### Example: a web app, in a bundle with a second tool

```json
{
  "$schema": "https://thedevvy.com/schemas/devvy-tool-v1.json",
  "format": "devvy-tools",
  "version": 1,
  "tools": [
    {
      "kind": "webapp",
      "name": "Invoice checker",
      "description": "Our invoice checking app, with its own backend.",
      "webapp": { "url": "https://invoices.example.com/check", "bridge": true }
    },
    {
      "kind": "script",
      "name": "Upper case",
      "script": { "code": "return input.toUpperCase();" }
    }
  ]
}
```

## Plans

| | Free | Enterprise |
|---|---|---|
| Make, edit, import, run, export and delete custom tools | ✓ | ✓ |
| Write a tool with AI | | ✓ |
| Install plugins from the Marketplace, and publish your own | ✓ | ✓ |
| Ship tools privately to your company (org tools, custom packs, a company marketplace) | | ✓ |

Tools that arrive through an active tool pack (including your company's) are not custom tools in
this sense: they run whatever the plan of the person using them.
