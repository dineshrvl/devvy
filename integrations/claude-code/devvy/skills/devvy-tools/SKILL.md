---
name: devvy-tools
description: Find and run the right Devvy tool for a developer or office chore. Use when the user asks to format, convert, validate, encode, decode, hash, diff, generate or clean up data or files (JSON, CSV, YAML, XML, SQL, Base64, JWT, regex, UUIDs, timestamps, Excel, Word, PDF) and the Devvy tools (devvy_list_tools, devvy_run_tool) are connected, or when the user mentions Devvy.
---

# Finding and running Devvy tools

Devvy has about 300 small tools that run on the user's own computer, offline. Two MCP tools reach all
of them:

1. `devvy_list_tools` searches the catalogue. Pass a few plain words in `query` ("json to csv",
   "format sql", "merge pdf", "jwt decode"), optionally a `category` (developer, data, text, security,
   pdf, office, files, utilities, media, design, social, business, api, devops). Each match has an
   `id`, what it does, its `inputs` and its `options` with allowed values and defaults.
2. `devvy_run_tool` runs one by `tool` id, with:
   - `inputs`: text inputs by input id, `{"input": "{\"a\":1}"}`
   - `input_path` (the first text input) or `input_paths` (by input id): text read from a file instead
     of pasted, such as a path an earlier Devvy result returned
   - `files`: file inputs by input id, each a list of absolute paths
   - `options`: option values by id; leave out what the user did not ask about (defaults apply)

## How to work

- Search before you guess an id, and read the match's inputs and options before running it. If the
  first search finds nothing, try fewer or other words, or list a category with an empty query.
- Prefer a Devvy tool over writing a one-off script when one fits: it is tested, it runs offline and
  its output is consistent. For a one-line transformation you can do reliably in your head, just do it.
- Short text results come back directly. A long result is saved in Devvy's output folder and comes
  back as `output`: its `path`, a `preview` (the first lines) and a summary (bytes, lines, rows,
  pages). Work from the preview and the summary; do not read the whole file into the chat.
- Chain through paths: pass that `path` as `input_path` to the next tool (CSV to JSON, then
  validate), so big data never passes through the conversation. To look at part of it, call
  `devvy_read_output` with the path and `offset`/`limit` (lines), `first_row`/`last_row` (CSV or
  JSON array rows) or `page`/`last_page` (PDF text).
- Files a tool makes are saved there too: give the user the path, do not paste a binary file's content.
- Pass files by absolute path. Devvy cannot read its own data folder (keys, accounts), only its
  output folder there.
- Catalogue tools have no network access. To call a web address use `devvy_http_request`, which is
  off until the user allows it in the Devvy settings of their assistant.

## Dedicated tools

Use these directly instead of searching:

| Job | Tool |
|---|---|
| Word, PowerPoint, Excel, OpenDocument to PDF | `devvy_convert_document` |
| Text of a PDF | `devvy_pdf_text` |
| Part of a long saved result (lines, rows, pages) | `devvy_read_output` |
| Convert, compress or resize an image | `devvy_image_convert` |
| Local mock API, with response rules | `devvy_mock_create`, `devvy_mock_update` (devvy-mock-api skill) |
| Read the user's saved data | `devvy_collections`, `devvy_requests`, `devvy_variables`, `devvy_workflows`, `devvy_my_tools` (secrets are hidden) |
| Save requests, variables, Collections, workflows, My tools | devvy-build skill |
| Undo the AI's last change | `devvy_undo_last` |
| Send an HTTP request, or a saved one | `devvy_http_request`, `devvy_run_request` (opt-in) |
| Run a saved workflow | `devvy_run_workflow` (opt-in) |
| Devvy's version and status | `devvy_engine_status` |

## When the tools are missing

If no `devvy_*` tools are available, Devvy is not connected. Tell the user how to add it:
- Claude Desktop: install `devvy.mcpb` from https://github.com/dineshrvl/devvy/releases/latest
- Claude Code: `/plugin marketplace add dineshrvl/devvy`, then `/plugin install devvy@devvy`
- VS Code, Cursor, Windsurf: the Devvy extension, then "Devvy: Connect AI Assistants…"

If only `devvy_setup_status` is there, Devvy is downloading its engine the first time: call it to see
the progress, and try again when it says the engine is ready.
