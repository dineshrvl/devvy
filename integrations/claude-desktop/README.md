# Devvy Studio for Claude Desktop

`devvy.mcpb` is a Claude Desktop extension (an [MCP Bundle](https://github.com/modelcontextprotocol/mcpb)).
It gives Claude about 300 of Devvy's developer and office tools, run by the Devvy engine on your own
computer: convert and format JSON, CSV, YAML, XML and SQL; Word, PowerPoint and Excel to PDF; the
text of a PDF; convert and compress images; local mock APIs; and your saved workflows (when you
allow them).

## Install

1. Download `devvy.mcpb` from the [latest release](https://github.com/dineshrvl/devvy/releases/latest).
2. Double-click it, or drag it into Claude Desktop, or use **Settings > Extensions > Advanced
   settings > Install Extension…**.
3. Review the settings and press **Install**.

If Devvy is already on the computer (the desktop app or the VS Code extension), its engine is used.
Otherwise the extension downloads the engine for your computer the first time (about 100 MB) from
Devvy's GitHub releases (the list is at `https://thedevvy.com/releases/engine.json`), checks its
SHA-256 checksum, and unpacks it into Devvy's data folder, where Devvy's other apps share it. While it
downloads, the progress shows in Claude's MCP log and through the `devvy_setup_status` tool; the other
tools appear when it is ready. A download whose checksum does not match is refused.

Updates: the extension checks Devvy's release list once a day and keeps a newer engine for the next
start. A new version of the extension itself is installed by opening the new `devvy.mcpb`.

## Settings

| Setting | Default | What it does |
|---|---|---|
| Allow web requests | off | Turns on `devvy_http_request` and `devvy_run_request` (send HTTP requests from this computer). |
| Allow running workflows | off | Turns on `devvy_run_workflow` (your saved workflows; their steps may run code). |
| Allow mock API changes | on | Lets Claude create, change and delete mock APIs. |
| Allow changes to your saved data | off | Saved requests, variables, Collections, workflows and My tools. Without VS Code open, only Collections and workflows can be changed. |
| Download the engine | on | Downloads the engine when Devvy is not installed. Off: install Devvy yourself. |

## Privacy Policy

Devvy's tools run on your computer, in the Devvy engine; the files and text Claude passes to them are
not sent to Devvy or anyone else. The extension contacts the internet only to download the engine and
check for engine updates (`thedevvy.com` and `github.com`), and, when you allow it,
`devvy_http_request` and `devvy_run_request` send the requests Claude makes to the addresses it names. Devvy stores the
results in its output folder on your computer (cleared after a week). Nothing is collected,
shared with third parties or retained by Devvy. Full policy: <https://thedevvy.com/privacy.html>.
Contact: admin@thedevvy.com.

## Building it

```sh
node integrations/claude-desktop/build.mjs            # writes out/devvy.mcpb
node --test integrations/test/*.test.mjs                # launcher and manifest tests
```

The build stages `manifest.json`, the launcher shared with the Claude Code plugin
(`integrations/claude-code/devvy/server/devvy-mcp.mjs`) and the app icon in a temporary folder, then
validates and packs it with the official CLI (`npx @anthropic-ai/mcpb@2.1.2`). Releases build it in
`deploy/build/desktop.sh` and the Desktop workflow, and publish it as a release asset.

The bundle is not signed. To sign it, run `npx @anthropic-ai/mcpb@2.1.2 sign devvy.mcpb --cert cert.pem
--key key.pem` with a code-signing certificate.
