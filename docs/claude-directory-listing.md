# Devvy in Claude's connector directory: listing copy

What to paste into the developer portal at <https://claude.ai/directory/manage> for the hosted
connector (phase 1, no sign-in; `backend/mcp_public.py`, `docs/design/claude-connector.md` §4).
The owner submits; nothing here is sent anywhere by itself. Before submitting: the server answers at
the URL below, it was added as a custom connector in claude.ai and each tool was run from a
conversation, and it passes MCP Inspector.

## Connection

| Field | Value |
|---|---|
| Server URL | `https://mcp.thedevvy.com/mcp` |
| Transport | Streamable HTTP |
| Authentication | None (phase 1: read-only tools, nothing stored) |

## Listing

**Name** (up to 100 characters)

```
Devvy
```

**One-liner** (up to 200 characters)

```
Developer text tools for Claude: format, convert, validate, encode and decode JSON, YAML, XML, SQL, CSV, JWT, URLs and more, with exact results. Nothing is stored.
```

**Description** (up to 2,000 characters)

```
Devvy gives Claude a toolbox of tested developer text tools, so routine conversions come out exact every time instead of being retyped by the model.

Claude can search Devvy's catalogue and run any of its 130-odd text tools on text from the conversation:
- Convert JSON to CSV, SQL or TypeScript types, YAML to JSON and back, CSV to SQL inserts
- Format, minify and validate JSON, YAML, XML, SQL, HTML, CSS and JavaScript; query JSON with JSONPath; check it against a JSON Schema
- Encode and decode URLs, HTML entities, Base32, hex and Unicode; decode Base64; decode and inspect JWTs
- Make hashes, mock JSON and CSV data, slugs and query strings; parse URLs and user agents; convert timestamps and cURL commands
- Change case (camel, snake, kebab, title…), sort, trim and de-duplicate lines, find and replace, count words, extract emails, URLs and numbers
- Markdown to HTML, HTML to Markdown, Markdown tables of contents

Three tools, all read-only:
- devvy_list_tools: search the catalogue and see each tool's inputs and options
- devvy_run_tool: run one tool on text and get the result back
- devvy_status: the connector's version and limits

Privacy: the text you send and the results are used only to run the call. They are never stored or logged, and the tools run with no network access. Only the tool's name, its duration and the sizes in and out are kept. Each call takes up to 1 MB of text and returns up to 150,000 characters.

Devvy is also a free, open-source app for VS Code and the desktop. Installed on your computer, it adds Office, PDF and image tools, mock APIs, saved API requests and workflows to Claude Desktop and Claude Code, with files that never leave your machine. See thedevvy.com/ai/.
```

**Categories** (1 to 5; pick the closest names the portal offers)

1. Developer tools
2. Data
3. Productivity

**URLs and contact**

| Field | Value |
|---|---|
| Website | <https://thedevvy.com> |
| Documentation | <https://thedevvy.com/ai/> (or <https://github.com/dineshrvl/devvy/blob/main/docs/guide/ai-assistants.md#claudeai-desktop-and-mobile-the-hosted-connector>) |
| Privacy policy | <https://thedevvy.com/privacy.html> (section "Claude connector") |
| Support contact | admin@thedevvy.com |
| Icon | `website/public/favicon.png` (or the 512 px app icon) |
| URL slug | `devvy` (permanent once published) |

## Example prompts

Each uses the connector's tools (`devvy_list_tools` to find the tool, `devvy_run_tool` to run it).

1. *Use Devvy to convert this JSON array to CSV.* (paste a JSON array)
2. *Format this SQL query with Devvy and uppercase the keywords.*
3. *Decode this JWT with Devvy and tell me when it expires.*
4. *Validate this YAML with Devvy and show me the first error.*
5. *What Devvy tools are there for URLs?*
6. *Turn this JSON response into TypeScript types with Devvy.*
7. *Use Devvy to make a SHA-256 hash of this text.*
8. *Convert this YAML to JSON with Devvy.*

## Use cases (portal step 4)

- What people need first: nothing. No account, no install.
- What it does: reads text from the conversation and returns a transformed copy. It reads and
  changes no data anywhere: every tool is read-only.

## Data handling (portal step 7)

- Our own API, run by us on our server (`mcp.thedevvy.com`).
- No health data, no payment data, no sponsored content, no advertising.
- Arguments and results are not stored or logged; per call only the tool's name, duration, byte and
  character counts and outcome. Rate-limit counters per conversation are kept in memory only.

## Test & launch (portal step 8)

Run each tool once from a conversation with the custom connector, for example:

- `devvy_status`: *What version is the Devvy connector?*
- `devvy_list_tools`: *What Devvy tools are there for JWTs?*
- `devvy_run_tool`: *Use Devvy to convert [{"a":1},{"a":2}] to CSV.*
