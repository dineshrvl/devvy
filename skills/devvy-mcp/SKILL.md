---
name: devvy-mcp
description: Find and run Devvy Studio's tools from an AI assistant over MCP, and connect an assistant to Devvy when the tools are missing. Use when the user mentions Devvy, asks to format, convert, validate, encode, hash or diff data or files (JSON, CSV, YAML, XML, SQL, JWT, Excel, Word, PDF, images) and devvy_* tools are available, asks why a Devvy tool is "off" or refused, or asks how to connect Devvy to Claude, Cursor, Windsurf, VS Code or another MCP client.
license: AGPL-3.0-only
metadata:
  source: devvy
  owner: Devvy
  version: 1.0.0
  tags: devvy, mcp, tools
---

# Devvy's tools over MCP

Devvy Studio offers its tools to AI assistants through MCP (the Model Context Protocol). The tools
run in Devvy's engine on the user's own computer: files are read from disk by path, nothing is
uploaded, and large results are saved to files instead of filling the conversation.

The full guide for people is `docs/guide/ai-assistants.md` in the Devvy repository
(https://github.com/dineshrvl/devvy).

## Steps

1. **Check the connection.** If you have tools whose names start with `devvy_`, Devvy is connected:
   go on. If you have none, go to [Connect an assistant](#connect-an-assistant). If the only one is
   `devvy_setup_status`, the engine is being downloaded for the first time: call it for the
   progress and try again when it says the engine is ready.
2. **Find the tool.** Call `devvy_list_tools` with a few plain words in `query` (`"json to csv"`,
   `"format sql"`, `"merge pdf"`, `"jwt decode"`), and optionally a `category`: developer, data,
   text, security, pdf, office, files, utilities, media, design, social, business, api, devops.
   Each match has an `id`, what it does, its `inputs` and its `options` with allowed values and
   defaults. Search before you guess an id. If nothing matches, use fewer or other words, or list
   a category with an empty query.
3. **Run it.** Call `devvy_run_tool` with the `tool` id and:
   - `inputs`: text by input id, for example `{"input": "{\"a\":1}"}`;
   - `input_path` (the first text input) or `input_paths` (by input id): text read from a file, as
     an absolute path, in place of pasted text;
   - `files`: file inputs by input id, each a list of absolute paths;
   - `options`: by option id. Leave out what the user did not ask about; the defaults apply.
4. **Read the result.** Short text comes back directly. A result longer than about 8 KB is saved
   in Devvy's output folder and comes back as its `path`, a `preview` (the first lines) and a
   summary (bytes, lines, rows, pages). Work from the preview and the summary. To see more, call
   `devvy_read_output` with the path and `offset`/`limit` (lines), `first_row`/`last_row` (rows of
   a CSV or JSON array) or `page`/`last_page` (PDF text).
5. **Chain through files.** Pass one result's `path` to the next tool as `input_path` (Excel to
   CSV, then CSV to JSON, then validate), so the data stays on the user's computer and out of the
   conversation.
6. **Tell the user** what was done, with the path of any file Devvy made.

## Tools to call directly

| Job | Tool |
|---|---|
| Word, PowerPoint, Excel or OpenDocument to PDF | `devvy_convert_document` |
| The text of a PDF, page by page | `devvy_pdf_text` |
| Convert, compress or resize an image | `devvy_image_convert` |
| Part of a saved result | `devvy_read_output` |
| The user's local mock APIs | `devvy_mock_list` |
| The user's saved data, with secrets hidden | `devvy_collections`, `devvy_requests`, `devvy_variables`, `devvy_workflows`, `devvy_my_tools` |
| Undo the assistant's last change in Devvy | `devvy_undo_last` |
| The engine's version, and whether VS Code is connected | `devvy_engine_status` |

## Tools that need the user's say-so

| Tool | What it does |
|---|---|
| `devvy_http_request` | Sends an HTTP request from the user's computer |
| `devvy_run_request` | Sends one of the user's saved API requests (never with secret variables) |
| `devvy_run_workflow` | Runs one of the user's saved workflows |
| `devvy_run_my_tool` | Runs a tool the user onboarded and trusted |
| `devvy_request_save`, `devvy_request_delete` | Change the user's saved API requests and their folders |
| `devvy_variable_set`, `devvy_variable_delete` | Change environments and plain variables (a credential can only be added as an empty secret) |
| `devvy_mock_create`, `devvy_mock_update`, `devvy_mock_delete` | Change local mock APIs |
| `devvy_collection_save`, `devvy_collection_delete` | Change Collections |
| `devvy_workflow_save`, `devvy_workflow_delete` | Change workflows (checked against the workflow format, marked for the user's review) |
| `devvy_my_tool_save`, `devvy_my_tool_delete` | Change the user's own tools (Tool Builder) |
| `devvy_open_tool`, `devvy_open_saved`, `devvy_show_result` | Open a Devvy tab in VS Code; they need VS Code open with the Devvy extension |

The tools that send requests, run things or change saved data are off until the user allows them.
A tool that is off is not listed, or its call is refused with one line that says what the user
must allow. Pass that line on:

- **VS Code, Cursor, Windsurf, Antigravity:** the command **Devvy: Let AI Make Changes…** in VS
  Code, where the user ticks the areas and tools.
- **Claude Desktop extension, Claude Code plugin:** their own Devvy settings ("Allow web
  requests", "Allow running workflows", "Allow mock API changes", "Allow changes to your saved
  data").

Deletes also need `confirm: true`: ask the user first.

## Connect an assistant

| Assistant | How |
|---|---|
| VS Code (Copilot agent mode) | Install the Devvy extension. **Devvy** then appears under **MCP: List Servers**; nothing else to do. |
| Cursor, Windsurf, Antigravity, Claude Desktop, Claude Code | In VS Code with the Devvy extension, run **Devvy: Connect AI Assistants…**, pick the editors and press **Connect**. It adds one `devvy` entry to each editor's MCP settings. Restart the editor. |
| Claude Desktop, without VS Code | Download `devvy.mcpb` from https://github.com/dineshrvl/devvy/releases/latest and open it. |
| Claude Code, without VS Code | `/plugin marketplace add dineshrvl/devvy`, then `/plugin install devvy@devvy`. |
| claude.ai on the web, Claude on a phone | **Settings > Connectors > Add custom connector** with the URL `https://mcp.thedevvy.com/mcp`. This hosted connector has the text tools only (`devvy_list_tools`, `devvy_run_tool`, `devvy_status`) and runs them on Devvy's server, not on the user's computer: say so before the user sends anything private. |
| Any other MCP client | Start the launcher `<Devvy data folder>/mcp/devvy-mcp` (`devvy-mcp.cmd` on Windows) as a stdio server. |

The engine must be set up once: the desktop app has it; in VS Code run **Devvy: Set up the engine**.
If a tool answers "Devvy's engine is not running", that is the fix.

## Rules

- Prefer a Devvy tool to a one-off script when one fits: it is tested and gives the same result
  every time. For a one-line change you can do reliably yourself, just do it.
- Pass files by absolute path. Do not read a large file into the conversation to pass it back as text.
- Catalogue tools run by `devvy_run_tool` have no network. Do not try to reach the internet through them.
- Never ask for, print or store a secret value. Devvy hides secrets from assistants; a credential
  goes in an empty secret variable that the user fills in.
- When a call is refused, do not look for another tool to get around it. Tell the user what to allow.
- Devvy's own data folder cannot be read by the tools, except its output folder.
- Picture, video and design tools that need a browser, and the desktop-only screens (Shell, Docker,
  S3, cloud files), are not offered over MCP: point the user to the Devvy app for those.

## Done means

- The user has the result, or the path of the file Devvy saved, and knows which Devvy tool made it.
- If Devvy was not connected or a tool was off, the user has the exact step that turns it on.
