# AI assistants: let the AI in your editor use Devvy's tools

AI agents in your editor can call Devvy's tools: format and convert data, turn a Word file into a
PDF, read a PDF, convert an image, create a mock API, or run one of your workflows. Devvy offers
its tools through **MCP** (the Model Context Protocol), which VS Code (Copilot agent mode), Cursor,
Windsurf, Antigravity, Claude Desktop and Claude Code all understand.

Everything runs on your own computer, in Devvy's engine. You need the engine set up once: in VS
Code run **Devvy: Set up the engine** (the desktop app has it already).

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

## The tools

| Tool | What it does | Asks first? |
|---|---|---|
| `devvy_list_tools` | Searches Devvy's catalogue (about 300 tools: JSON, CSV, YAML, XML, SQL, text, encoders, hashes, JWT, regex, Excel, Word, PowerPoint, PDF…) and returns each tool's inputs and options. | read-only |
| `devvy_run_tool` | Runs one catalogue tool: text inputs, file paths, options. Text comes back; files it makes are saved in Devvy's output folder. | read-only |
| `devvy_convert_document` | Word, PowerPoint, Excel or OpenDocument to PDF (LibreOffice). | read-only |
| `devvy_pdf_text` | The text of a PDF, page by page. | read-only |
| `devvy_image_convert` | Convert, compress or resize an image (PNG, JPEG, WebP, AVIF, GIF; reads HEIC too). | read-only |
| `devvy_mock_list`, `devvy_mock_create`, `devvy_mock_delete` | Your local [mock APIs](mock-api.md). | delete is marked destructive |
| `devvy_collections` | Your saved Collections, with passwords, tokens, keys and cookies hidden. | read-only |
| `devvy_http_request` | Sends an HTTP request from your computer. | **off** until you allow it |
| `devvy_run_workflow` | Runs one of your saved [workflows](workflows.md), or lists them. | **off** until you allow it |

"Read-only" tools only read the files you name and write new files into Devvy's output folder
(`<data folder>/ai-output/`, cleared after a week). Each tool tells the editor whether it is
read-only, destructive or reaches the network, so the editor can ask you before running it.

Some catalogue tools are not offered: picture, video and design tools that need a browser (use
`devvy_image_convert` for pictures), and the desktop-only screens (Shell, Docker, S3, cloud files).

## Safety

- **Your computer only.** The tools are served by the engine on `127.0.0.1` and need the engine
  key. Web pages are refused even with the key, and so are websites you connected with
  [Use Devvy on this computer](web-app-local.md). The public Devvy server never offers them.
- **Off until you allow:** tools that reach the network or run code. Run **Devvy: Choose Which AI
  Tools May Reach the Network or Run Code…**, or set `devvy.ai.allowedTools` in VS Code's settings
  (`devvy_http_request`, `devvy_run_workflow`). Your editor still asks before each use unless you
  tell it not to.
- **Catalogue tools have no network.** `devvy_run_tool` runs tools with no internet access and no
  access to Devvy's shell, code, SSH, request proxy, saved data or secrets; with Node.js 20 or later
  it also cannot start programs or write outside its output folder.
- **No secrets out.** Secret variables are never filled in, and saved requests come back with
  their credentials hidden.
  Files in Devvy's own data folder (which holds the engine key, accounts and licence) cannot be
  read by the tools, except its output folder.
- **Limits.** A request can be at most 8 MB, each text argument 2 MB, each file 50 MB, and results
  are shortened past 200,000 characters (long text is also saved whole as a file).
- **Turn it all off:** set `devvy.ai.enabled` to off. Editors then see no Devvy tools.

## Troubleshooting

- **"Devvy's engine is not running"** or the tools never appear: open VS Code with the Devvy
  extension and run **Devvy: Set up the engine**, then **Devvy: Connect AI Assistants…** again.
- **Catalogue tools fail with "needs Node.js 20+"**: install Node.js from nodejs.org; Devvy runs
  its catalogue tools with it.
- **The editor shows the server but no tools**: restart the editor after connecting. In Cursor,
  the MCP log is in the Output panel (MCP Logs).
