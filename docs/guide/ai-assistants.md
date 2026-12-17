# AI assistants: let the AI in your editor use Devvy's tools

AI agents in your editor can call Devvy's tools: format and convert data, turn a Word file into a
PDF, read a PDF, convert an image, create a mock API, or run one of your workflows. When you allow
it, they can also build things in Devvy for you (saved API requests, environments, mocks,
workflows, your own tools) and open them in Devvy tabs in VS Code. Devvy offers its tools through
**MCP** (the Model Context Protocol), which VS Code (Copilot agent mode), Cursor, Windsurf,
Antigravity, Claude Desktop and Claude Code all understand.

Everything runs on your own computer, in Devvy's engine. You need the engine set up once: in VS
Code run **Devvy: Set up the engine** (the desktop app has it already). In claude.ai on the web and
Claude's mobile apps, the [hosted connector](#claudeai-desktop-and-mobile-the-hosted-connector)
offers Devvy's text tools without installing anything.

### Why tools, if the AI can do it?

- Big files never enter the chat, so you save tokens and the context stays clean.
- Exact, tested results every time.
- What it makes is saved in Devvy and keeps working after the chat: collections, mocks, workflows.
- Scheduled workflows run with no AI and no tokens.
- Your data stays on your computer.

## Try it

In VS Code, open the Chat view in agent mode (or Cursor or Claude Code, connected as below, with VS
Code open). Run **Devvy: Let AI Make Changes…** once and tick *API Collections*, *Environments and
variables*, *Mock APIs* and *Run your saved API requests*. Then ask, one at a time:

1. *Create an API collection "Orders" with GET /orders and POST /orders against {{baseUrl}}, and an
   environment "local" with baseUrl=http://localhost:4000.*
   The folder and both requests appear in the **API Collections** view as they are saved.
2. *Create a mock for it returning 3 sample orders, and a 400 when the body has no items.*
3. *Run GET /orders against the mock.*
4. *Open the JSON formatter with that response.* A Devvy tab opens with the response in it.
5. *Undo the last change.* (Or run **Devvy: Undo the AI's Last Change** yourself.)

Without step zero, the first change is refused with one line telling the AI (and you) which
command to run and what to tick. The 400 rule in step 2 needs a Devvy engine whose Mock API has
response rules; with an older one the tool says so, and the AI can make the mock without it.

## Connect your editor

### VS Code (Copilot agent mode)

Nothing to do. With the Devvy extension installed, **Devvy** appears in VS Code's list of MCP
servers (VS Code 1.101 or later: **MCP: List Servers**, or the tools button in the Chat view in
agent mode). When VS Code starts it, Devvy starts its engine, or offers to set it up.

VS Code gets the engine's address and key from the extension and keeps them in memory: they are
not written to any file.

### Cursor, Windsurf, Antigravity, Claude Desktop, Claude Code

In VS Code (with the Devvy extension), run **Devvy: Connect AI Assistants…** from the Command
Palette.

1. Pick the editors to connect. Those found on this computer are already ticked.
2. Devvy shows the exact entry it will add and the file it goes into, for example for Cursor
   (`~/.cursor/mcp.json`):

   ```json
   {
     "mcpServers": {
       "devvy": { "command": "/home/you/.local/share/devvy-studio/mcp/devvy-mcp", "args": [] }
     }
   }
   ```

3. Press **Connect**. Only the `devvy` entry is written; every other setting in the file stays as
   it is.
4. Restart the editor, or reload its MCP servers, and the Devvy tools appear.

To take it back, press **Undo** in the message, or run **Devvy: Undo Connecting AI Assistants**.
Undo removes only the entry Devvy wrote (or puts back a `devvy` entry that was there before) and
keeps any other change you made to the file since.

| Editor | File |
|---|---|
| Cursor | `~/.cursor/mcp.json` |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` |
| Antigravity | `~/.gemini/config/mcp_config.json` (or `~/.gemini/antigravity/mcp_config.json` from older releases, when only that one exists) |
| Claude Desktop | macOS `~/Library/Application Support/Claude/claude_desktop_config.json`, Windows `%APPDATA%\Claude\claude_desktop_config.json`, Linux `~/.config/Claude/claude_desktop_config.json` |
| Claude Code | `~/.claude.json` (your user-wide servers, with `"type": "stdio"`) |

Good to know:

- **No key in those files.** The entry starts a small launcher in Devvy's data folder
  (`<data folder>/mcp/devvy-mcp`, `devvy-mcp.cmd` on Windows), which runs the engine as
  `devvy-engine --mcp-stdio`. That reads the running engine's address and key when it starts, so
  nothing secret is written into another program's settings. On Windows the entry runs the
  launcher through `cmd /c`.
- **If no engine is running**, the launcher starts one for as long as the editor uses it. When VS
  Code or the desktop app is open, they all share one engine.
- **Engine updates** rewrite the launcher; the editors' settings do not change.
- **A file with comments** (not plain JSON) is never edited: Devvy tells you, and you can paste
  the entry yourself.
- **By hand:** any MCP client can start the launcher above as a stdio server, or connect over
  HTTP to `<engine url>/mcp` (Streamable HTTP) with the engine key in an `X-Devvy-Key` or
  `Authorization: Bearer` header. The engine's address and key are in `engine.json` in Devvy's
  data folder and change every time the engine starts, which is why the launcher is preferred.

## Claude

Claude Desktop and Claude Code can also get Devvy on their own, without VS Code: the Desktop
extension and the Claude Code plugin find Devvy's engine on your computer, or download it once.

### Claude Desktop: one-click extension

1. Download `devvy.mcpb` from the [latest release](https://github.com/dineshrvl/devvy/releases/latest).
2. Double-click it (or drag it into Claude Desktop, or **Settings > Extensions > Advanced settings >
   Install Extension…**), check the settings and press **Install**.

The extension uses Devvy's engine if Devvy is already installed (the desktop app or the VS Code
extension). Otherwise it downloads the engine for your computer the first time (about 100 MB) from
the release list (`https://thedevvy.com/releases/engine.json`, served from GitHub releases), checks
its SHA-256 checksum, refuses it if the checksum does not match, and unpacks it into Devvy's data
folder in the layout the VS Code extension uses, so they share it. While it downloads, Claude
sees one tool, `devvy_setup_status`, with the progress (also in Claude's MCP log); the other tools
appear when the engine is ready. It looks for a newer engine once a day and uses it from the next
start. A newer extension is installed by opening the new `devvy.mcpb`.

Its settings (**Settings > Extensions > Devvy Studio**) decide what Claude Desktop may do, in place
of the VS Code settings below:

| Setting | Default | Turns on |
|---|---|---|
| Allow web requests | off | `devvy_http_request`, `devvy_run_request` |
| Allow running workflows | off | `devvy_run_workflow`, `devvy_run_my_tool` |
| Allow mock API changes | on | `devvy_mock_create`, `devvy_mock_update`, `devvy_mock_delete` (the `mocks` area) |
| Allow changes to your saved data | off | Saved API requests, variables, Collections, workflows, My tools |
| Download the engine | on | The one-time engine download when Devvy is not installed |

The extension is not in Claude's extension directory: Anthropic's directory no longer accepts
desktop extensions (local servers are listed as plugins now), so it is installed from the file.

### Claude Code: plugin

```
/plugin marketplace add dineshrvl/devvy
/plugin install devvy@devvy
```

The plugin brings the same MCP server (`plugin:devvy:devvy` in `/mcp`), started by the same
launcher, which needs Node.js 18 or later on your PATH. It also brings skills that tell Claude when
to use which Devvy tool (`devvy-tools`, `devvy-data`, `devvy-mock-api`, `devvy-documents`,
`devvy-build`) and two commands: `/devvy:tools [job]` finds tools for a job, and
`/devvy:mock [description]` builds a mock API, with response rules for the error cases. Its
settings are the ones in the table above: `/plugin configure devvy@devvy`. Updates come with
`/plugin marketplace update devvy`.

### claude.ai: skills

The plugin's skills also work in claude.ai and the Claude apps. Download `devvy-skills.zip` from
the [latest release](https://github.com/dineshrvl/devvy/releases/latest) (or build it with
`node integrations/claude-ai/build.mjs`), unzip it, and upload each skill's zip in claude.ai under
**Customize > Skills > Add > Upload skill** (skills need code execution on, in **Settings >
Capabilities**). The skills only guide Claude: Devvy's tools themselves
run on your computer, so in claude.ai on the web they help only where the Devvy tools are
connected: Claude Desktop with the extension, or the hosted connector below for the text tools.

### More skills: the skills catalogue

The repository's [skills catalogue](skills.md) has more skills, for Claude Code, a single project
or Claude chat: `devvy-mcp` (finding and running Devvy's tools, and connecting an assistant),
`devvy-api-testing` (API tests with collections in git and the `devvy` command), `devvy-make-a-tool`
(custom tools), and a set of general skills from other publishers. Install one with
`node skills/skills.mjs install <name>`.

### claude.ai, Desktop and mobile: the hosted connector

Devvy's text tools (formatters, converters, validators, encoders and decoders, hashes, JWT,
timestamps, case and line tools…) also run on Devvy's server, for Claude on the web and on your phone, with nothing
to install. In claude.ai open **Settings > Connectors > Add custom connector**, name it *Devvy* and
enter the URL:

```
https://mcp.thedevvy.com/mcp
```

No sign-in is needed. Claude then has three read-only tools: `devvy_list_tools` (find a tool),
`devvy_run_tool` (run it on text) and `devvy_status`. Ask, for example: *Use Devvy to convert this
JSON to CSV*, *Format this SQL with Devvy*, *Decode this JWT with Devvy*.

What it does not do: tools that take files (Office, PDF, images), your saved data (collections,
requests, mocks, workflows) and anything that reaches the network stay with Devvy on your computer.
Each call takes at most 1 MB of text and returns at most 150,000 characters, and a conversation can
make 60 calls a minute and 1,000 a day. The text you send and the results are not stored or
logged ([privacy](https://thedevvy.com/privacy.html)). Use Claude Desktop with the Devvy extension
when you want everything to stay on your computer.

## The tools

| Tool | What it does | Asks first? |
|---|---|---|
| `devvy_list_tools` | Searches Devvy's catalogue (about 300 tools: JSON, CSV, YAML, XML, SQL, text, encoders, hashes, JWT, regex, Excel, Word, PowerPoint, PDF…) and returns each tool's inputs and options. | read-only |
| `devvy_run_tool` | Runs one catalogue tool: text inputs (or `input_path`, a text file), file paths, options. Short text comes back; long text and files it makes are saved in Devvy's output folder. | read-only |
| `devvy_convert_document` | Word, PowerPoint, Excel or OpenDocument to PDF (LibreOffice). | read-only |
| `devvy_pdf_text` | The text of a PDF, page by page (a long one is saved to a file). | read-only |
| `devvy_read_output` | Reads part of a result Devvy saved to a file: lines, rows of a CSV or JSON array, or pages. Only files in Devvy's output folder. | read-only |
| `devvy_image_convert` | Convert, compress or resize an image (PNG, JPEG, WebP, AVIF, GIF; reads HEIC too). | read-only |
| `devvy_mock_list` | Your local [mock APIs](mock-api.md). | read-only |
| `devvy_collections`, `devvy_requests`, `devvy_variables`, `devvy_workflows`, `devvy_my_tools` | Read your Collections, saved API requests, environments, workflows and My tools. Passwords, tokens, keys, cookies and secret variable values are never shown. | read-only |
| `devvy_http_request` | Sends an HTTP request from your computer. | **off** until you allow it |
| `devvy_run_request` | Sends one of your saved API requests, with your environment's variables (never secret ones). | **off** until you allow it |
| `devvy_run_workflow` | Runs one of your saved [workflows](workflows.md), or lists them. | **off** until you allow it |
| `devvy_run_my_tool` | Runs one of the tools you [onboarded](onboard-a-tool.md) and trusted on this computer (without secrets), or lists them. | **off** until you allow it |
| `devvy_engine_status` | The engine's version and whether VS Code is connected to it. | read-only |

### Building things in Devvy

Each of these is **off until you allow its area** (see [Safety](#safety)), and every change can be
undone.

| Tool | What it does | Area |
|---|---|---|
| `devvy_request_save`, `devvy_request_delete` | Saved API requests and their folders, as the API Client keeps them ({{variables}} for credentials; no scripts). | API Collections (`requests`) |
| `devvy_variable_set`, `devvy_variable_delete` | Environments and plain variables. For a credential the AI can only add an **empty secret** for you to fill in. | Environments (`variables`) |
| `devvy_mock_create`, `devvy_mock_update`, `devvy_mock_delete` | Mock APIs: endpoints, or routes with response rules when your engine has them. | Mock APIs (`mocks`) |
| `devvy_collection_save`, `devvy_collection_delete` | Collections: collections, folders and saved tool tabs. | Collections (`collections`) |
| `devvy_workflow_save`, `devvy_workflow_delete` | Workflows, checked against the workflow format (known step kinds, connected steps, no loops) and marked for your review. | Workflows (`workflows`) |
| `devvy_my_tool_save`, `devvy_my_tool_delete` | Your own tools (Tool Builder): script, HTTP and web-app tools. Their permissions (secrets, network) stay yours to give. | My tools (`my_tools`) |
| `devvy_undo_last` | Undoes the AI's last change (or the last few), newest first. | always on |

### Showing things in VS Code

| Tool | What it does |
|---|---|
| `devvy_open_tool` | Opens a Devvy tool in a VS Code tab with its inputs and options filled in (it does not run it). |
| `devvy_open_saved` | Opens a saved Collections item, a saved API request or a workflow in its Devvy tab. |
| `devvy_show_result` | Shows text in a new editor tab, a file Devvy's tools made, or text in a Devvy tool. |

These need VS Code open with the Devvy extension: the AI in Cursor or Claude Code opens the tabs in
the VS Code window you used last.

"Read-only" tools only read the files you name and write new files into Devvy's output folder
(`<data folder>/ai-output/`, cleared after a week). Each tool tells the editor whether it is
read-only, destructive or reaches the network, so the editor can ask you before running it.

### Big results stay out of the chat

Whatever a tool returns goes into the AI's context, and a long result costs tokens and crowds out
the conversation. So a result longer than **8 KB** (setting `devvy.ai.inlineLimitKB`) is saved in
Devvy's output folder instead, and the AI gets its path, the first lines and a summary: its size,
lines, rows for CSV and JSON arrays, pages for a PDF. This applies to `devvy_run_tool`,
`devvy_pdf_text`, `devvy_http_request`, `devvy_run_request` and the tools that list things.

- `devvy_read_output` reads only the part the AI needs (some lines, rows or pages).
- Text inputs take `input_path` as well as text, so one tool's result goes straight into the next
  (Excel to CSV, CSV to JSON, validate) without passing through the chat. The same rules apply as
  for any file: an absolute path, and nothing in Devvy's data folder except its output folder.
- Each result says how many tokens it kept out of the context (`tokens_saved_estimate`, characters
  kept out ÷ 4). **Devvy: Engine status** and **Devvy: Diagnostics** show the day's total ("Devvy
  kept ~N tokens out of your AI's context today"), kept in `ai-usage.json` in Devvy's data folder.
  It never leaves your computer.

Some catalogue tools are not offered: picture, video and design tools that need a browser (use
`devvy_image_convert` for pictures), and the desktop-only screens (Shell, Docker, S3, cloud files).

## Safety

- **Your computer only.** The tools are served by the engine on `127.0.0.1` and need the engine
  key. Web pages are refused even with the key, and so are websites you connected with
  [Use Devvy on this computer](web-app-local.md). The public Devvy server never offers them.
- **Read-only until you allow changes.** Run **Devvy: Let AI Make Changes…**: one list where you
  tick what AI assistants may change (API Collections, environments and variables, mock APIs,
  Collections, workflows, My tools: the setting `devvy.ai.write`) and which tools that reach the
  network or run code they may use (`devvy_http_request`, `devvy_run_request`,
  `devvy_run_workflow`, `devvy_run_my_tool`: the setting `devvy.ai.allowedTools`). A refused change says, in one line,
  which command to run and what to tick. Your editor still asks before each use unless you tell it
  not to. The Claude Desktop extension and the Claude Code plugin have these choices in their own
  settings instead ([Claude](#claude)); they apply to that assistant only, and turning
  `devvy.ai.enabled` off still turns everything off.
- **Every change can be undone.** Each change is kept in a short undo list
  (`<data folder>/ai-undo.json`, the last 50). **Devvy: Undo the AI's Last Change** shows what it
  will undo and asks first; the AI can also call `devvy_undo_last`. A record you changed yourself
  since is left as it is, and the undo says so.
- **Deletes ask.** Delete tools are marked destructive, so editors ask you, and they only run with
  `confirm: true`.
- **Changes go where the app keeps them.** With VS Code open, changes go through the Devvy
  extension, the same way the Devvy views save them, so every open view and the sidebar update at
  once. Without VS Code, the engine changes only what it keeps itself (Collections, workflows,
  mocks); saved API requests, variables and My tools then wait for VS Code, rather than being
  written behind the app's back.
- **How the engine reaches VS Code.** The extension asks the engine for work (a long-held request
  to `/api/ai/host/poll` with the engine key) and posts each answer back. Nothing listens in the
  extension, web pages and Devvy's own views are refused, and the tools are listed once: as MCP
  tools, not again as VS Code language model tools.
- **Secrets stay yours.** Secret variable values are never shown to the AI or set by it: it can only
  add an empty secret for you to fill in, and cannot change or remove one that holds a value. Your
  own tools' and workflows' permissions to use secrets or the network are never shown or changed.
- **Checked.** Every argument is checked against the tool's schema, and workflows against the
  workflow format, before anything is written.
- **Catalogue tools have no network.** `devvy_run_tool` runs tools with no internet access and no
  access to Devvy's shell, code, SSH, request proxy, saved data or secrets; with Node.js 20 or later
  it also cannot start programs or write outside its output folder.
- **No secrets out.** Secret variables are never filled in, and saved requests come back with
  their credentials hidden.
  Files in Devvy's own data folder (which holds the engine key, accounts and licence) cannot be
  read by the tools, except its output folder.
- **Limits.** A request can be at most 8 MB, each text argument 2 MB, each file 50 MB. Results past
  the inline limit (8 KB by default) are saved whole as files in the output folder.
- **Turn it all off:** set `devvy.ai.enabled` to off. Editors then see no Devvy tools.

## Troubleshooting

- **"Devvy's engine is not running"** or the tools never appear: open VS Code with the Devvy
  extension and run **Devvy: Set up the engine**, then **Devvy: Connect AI Assistants…** again.
- **Catalogue tools fail with "needs Node.js 20+"**: install Node.js from nodejs.org; Devvy runs
  its catalogue tools with it.
- **The editor shows the server but no tools**: restart the editor after connecting. In Cursor,
  the MCP log is in the Output panel (MCP Logs).
- **"VS Code with the Devvy extension is not open"**: the tools that open tabs, and changes to
  saved API requests, variables and My tools, need a VS Code window with Devvy open, using the same
  engine.
- **"The Devvy engine … is too old for AI assistants"**: the engine on this computer was released
  before Devvy's AI tools. Update the desktop app, or in VS Code run **Devvy: Set up the engine**.
  An engine the Claude extension or plugin downloaded is replaced once a newer release is out.
- **Claude shows only `devvy_setup_status`**: the extension or plugin is downloading the engine;
  ask Claude to call it for the progress. If the download failed (no internet, a proxy, a checksum
  that does not match), it says why, and calling it again tries again. On Linux the download needs
  `unzip` (or `bsdtar` or Python 3). The launcher's messages are in Claude Desktop's MCP server log
  for the extension, or in `claude --debug` in Claude Code.
- **A newly allowed tool does not show**: VS Code reads the tool list again by itself; other
  editors are told the list changed, and some need their MCP servers reloaded.
