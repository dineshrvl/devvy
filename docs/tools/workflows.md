# Workflows

1 screens, 1 tools. [Back to the index](README.md)

- [Workflows](#workflows)

## Workflows

Build a pipeline from the app's tools, API requests, transforms and control steps on a canvas, pass data from step to step, and run it on this device. Save, version, share and reuse workflows.

A workflow is a set of steps joined by arrows. Each step takes values on its input ports (left), does one job, and puts results on its output ports (right); arrows carry those results to later steps. A step can be any of the app's tools, an API request, a transform such as filter or sort, or a control step such as If / else or For each. Use it for jobs you repeat: clean a file, convert it and save it; call an API and turn the answer into a table; process a folder of files.

1. Choose New workflow (or a template) in the Workflows list on the left. The sidebar's Workflows button lists them too.
2. Add steps with the + button, the / key, or a right-click on the canvas, and pick from the palette. Built-in steps come first; every workbench tool follows, grouped by category. Interactive screens (editors, studios) are listed but cannot be steps.
3. Add a Workflow input step for each value the workflow should ask for (text, number, JSON, yes/no, a choice, or files) and a Workflow output step for each result.
4. Join steps: drag from an output dot on the right of one step to an input dot on the left of another. Dot colours show the data type: text blue, JSON amber, table green, files purple, number pink, yes/no cyan, anything grey. Values are converted where it is safe: JSON or a table becomes text (a table as CSV), text becomes JSON or a table by parsing it.
5. Select a step to set it up in the panel on the right. An input without an arrow can take a fixed value or a template such as {{steps.fetch.output.body.items[0].id}}, {{inputs.city}} or {{env.API_KEY}}. Type {{ to see the fields you can use; after a run, the fields inside earlier results are offered too.
6. Press Run (or Cmd/Ctrl+Enter). If the workflow has inputs, a form asks for them; file inputs can be chosen on this device or, with From cloud, from a connected cloud account. Each step shows its status and time on the canvas; the Run log, Outputs, Problems and History tabs at the bottom give the details. Stop cancels the run.
7. To try a change without starting over, select a step and use Run from this step (this step and everything after it run again; earlier steps reuse their last output) or Run only this step. Pin output on the Last run tab keeps a step's result fixed for later runs.
8. Export downloads the workflow as a .devvy-workflow.json file; Import (the upload button above the list) reads one. Versions lists earlier saves to restore.

Example:

```
in:  Template "Clean a CSV file and convert it to JSON" with people.csv: "name , email / Ada , ada@x.com / (empty line) / Ada,ada@x.com / Bob,bob@x.com"
out: [{"name": "Ada", "email": "ada@x.com"}, {"name": "Bob", "email": "bob@x.com"}], downloaded as clean.json
```

The cleaner trims cells and drops the empty row; Remove duplicate rows drops the second Ada; CSV to JSON writes the result.

- Templates: clean a CSV and convert it to JSON; fetch JSON from an API, extract with JSONPath and save as CSV; Markdown to HTML to PDF; resize and compress images into a ZIP; decode a JWT and branch on its expiry; extract, de-duplicate and sort email addresses; generate TypeScript types from JSON; hash a batch of files into a table; filter and sort CSV rows. All but the API one run without the backend.
- Templates and expressions: {{...}} reads a value. Paths use dots and [index] (negative counts from the end, so items[-1] is the last). Filters follow a |: json, parse, text, number, upper, lower, trim, length, default:"x", first, last, keys, values, join:",", split:",", lines, slice:0,5, replace:"a","b", contains:"x", startswith, endswith, sort, unique, reverse, map:"field", get:"a.b", round:2, floor, ceil, abs, base64, unbase64, urlencode, urldecode, iso (seconds or milliseconds to an ISO date). Conditions can use ! * / % + - < <= > >= == != && || ?? and a ? b : c. now is the current time in seconds. A value that is exactly one {{expression}} keeps its type (a list stays a list); mixed with text it becomes text.
- Expressions cannot call functions, assign, or read __proto__, prototype or constructor; they only read plain data. For real code use a JavaScript step: it runs in the same sandbox as Tool Builder tools (no network, no access to the app, your files or other variables, stopped after its time limit, 5 seconds by default).
- Steps: Workflow input, Workflow output (can also download the result, ask where to save it with Save As, or save it to a connected cloud account), Value; API request (REST or GraphQL, with method, URL, query, headers, body, Bearer, Basic or API-key auth, timeout, redirects, TLS check and assertions such as status == 200); Saved API request (a request saved in the REST API Tester, run with its own auth, scripts and checks, with variables you set per call); JavaScript, Pick and rename fields, Filter rows, Map each item, Sort, Remove duplicates, Join two tables, Split text, Merge JSON, Parse (JSON, CSV, TSV, YAML, JSON Lines, lines), Format as text, Make table, Make ZIP; If / else, Switch, For each, First available, Wait, Stop with error, Run workflow (another saved workflow, with its inputs and outputs as ports); and any workbench tool.
- Tool steps: the tool's text inputs and file inputs become input ports, its options become settings (any setting can be switched to a template), and its result becomes the Output port. A result with several parts (tabs in the workbench) gets one port per part, and key/value results get a port per row; these extra ports appear after the step has run once. Tools that need the backend fail with a clear message when it is not running.
- API request steps go through the Devvy backend, so any server can be called without browser CORS limits. When the backend is not running the request is sent from the browser directly, which works only with servers that allow requests from web pages. Bodies that look like JSON are parsed so {{steps.name.output.body.field}} works. A 4xx or 5xx answer fails the step unless you turn that off.
- Branches: If / else sends its value to Yes or No; steps after the side not taken are skipped, and so is anything that only depends on them. Put a First available step where branches meet. Switch does the same with named cases.
- For each runs its own small workflow (the loop body) once per list item or table row; Open loop body edits it. Read the current item with {{inputs.item}} and its position with {{inputs.index}}. Results come back in order. Set how many items run at once (up to 16) and whether a failed item stops the loop or is left out (failures are listed on the Errors port).
- Errors: each step can stop the run (the default), carry on (later steps that need it are skipped), or follow its own On error port, which carries {message, step}. Retries repeat a failing step up to 10 times, waiting the set time and multiplying it by the backoff factor each time. A timeout fails a step that runs too long. Stop with error ends the run with your message.
- Independent branches run at the same time, up to the limit in Workflow settings (4 by default). The engine checks the workflow before every run: loops between steps, required inputs with no value, arrows between types that cannot be converted, two arrows into one input, unknown tools, steps or inputs named in templates that do not exist, and expression syntax. These appear on the Problems tab and as a warning sign on the step.
- Variables: {{env.NAME}} reads the active environment (top bar). Secret variables are hidden from a workflow until you turn on "Use secret variables" in its settings. Put tokens in variables rather than in steps.
- Keyboard: / or N adds a step, Delete removes the selection, Cmd/Ctrl+Z undo, Shift+Cmd/Ctrl+Z redo, Cmd/Ctrl+C and V copy and paste steps (references between them follow), Cmd/Ctrl+D duplicates, Cmd/Ctrl+A selects all, Shift+L tidies the layout, Cmd/Ctrl+Enter runs, Cmd/Ctrl+S saves a version, Esc clears the selection or leaves a loop body. Shift-drag draws a selection box; scroll to pan, pinch or Ctrl+scroll to zoom.
- Storage: workflows, their last 30 versions and the last 25 runs of each are kept on this device (IndexedDB). Run history keeps shortened values (long text cut at 20,000 characters, tables at 200 rows) and files as names only, so a file input must be chosen again to repeat a run with it. Pinned data lasts until the app is closed.
- Sharing: the export file (format "devvy-workflows", version 1) holds the steps, settings, arrows and notes. It never contains secret values: token, password and key settings are blanked unless they are a template such as {{env.API_KEY}}, and pinned data and the secret-variable permission are left out. Imported workflows get new ids, have secret variables off, and cannot run until you choose "I have reviewed it".
- Limits: the canvas shows live status for top-level steps; steps inside a loop body report through the loop step. Delete removes a workflow and its history for good. Tools that draw on a canvas or use the camera need the app window to be open while they run.

Also found by searching for: Workflow builder (`workflow-builder`).
