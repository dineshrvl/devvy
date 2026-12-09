# Devvy Studio for Claude Code

Gives Claude Code about 300 of Devvy's developer and office tools, run by the Devvy engine on your own
computer: convert, format and validate JSON, CSV, YAML, XML and SQL; Word, PowerPoint and Excel to
PDF; the text of a PDF and other PDF jobs; convert and compress images; local mock APIs; and your
saved Devvy workflows when you allow them. Skills tell Claude which Devvy tool fits a job.

## Install

```
/plugin marketplace add dineshrvl/devvy
/plugin install devvy@devvy
```

Then run `/reload-plugins` or start a new session. `/mcp` shows the server as `plugin:devvy:devvy`.
The MCP server needs Node.js 18 or later on your PATH (Devvy's catalogue tools want Node.js 20+).

## What you get

- **MCP server** `devvy`: the catalogue (`devvy_list_tools`, `devvy_run_tool`), documents and
  images (`devvy_convert_document`, `devvy_pdf_text`, `devvy_image_convert`), long results saved
  to files and read in parts (`devvy_read_output`, and `input_path` to chain tools), mock APIs with
  response rules, reading and, once allowed, changing your saved requests, variables, Collections,
  workflows and My tools, `devvy_undo_last`, and, once allowed, `devvy_http_request`,
  `devvy_run_request` and `devvy_run_workflow`.
- **Skills**: `devvy-tools` (finding the right tool), `devvy-data` (data conversion),
  `devvy-mock-api` (mock APIs), `devvy-documents` (documents, PDFs and images), `devvy-build`
  (building and undoing things in Devvy).
- **Commands**: `/devvy:tools [job]` finds tools for a job; `/devvy:mock [description]` builds a
  mock API with response rules for the error cases.

## Settings

`/plugin`, then Devvy, then **Configure** (or `/plugin configure devvy@devvy`):

| Setting | Default | What it does |
|---|---|---|
| Allow web requests | off | Turns on `devvy_http_request` and `devvy_run_request`. |
| Allow running workflows | off | Turns on `devvy_run_workflow` (workflow steps may run code). |
| Allow mock API changes | on | Lets Claude create, change and delete mock APIs. |
| Allow changes to your saved data | off | Saved requests, variables, Collections, workflows, My tools. |
| Download the engine | on | Downloads the engine when Devvy is not installed. |

## How it runs, and what it sends

`server/devvy-mcp.mjs` (Node.js standard library only, no packages) looks for an installed Devvy
engine: the desktop app's, the VS Code extension's, or one it installed before. It runs it as
`devvy-engine --mcp-stdio`. If there is none, it downloads the engine for your computer once (about
100 MB) from Devvy's release list (`https://thedevvy.com/releases/engine.json`, served from
`github.com/dineshrvl/devvy` releases), checks its SHA-256 checksum, and unpacks it into Devvy's data
folder, where Devvy's other apps share it. It checks that list once a day for engine updates.

The files and text Claude passes to the tools stay on your computer. Nothing is sent to Devvy.
`devvy_http_request` and `devvy_run_request`, when you allow them, send the requests Claude makes to the addresses it names.
Privacy policy: https://thedevvy.com/privacy.html.

## License

AGPL-3.0 (see the repository's LICENSE and LICENSING.md).
