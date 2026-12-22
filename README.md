<h1 align="center">Devvy Studio</h1>

<p align="center">
  <strong>Not just an API client.</strong><br>
  An API client for REST, GraphQL, gRPC, WebSocket and SSE, plus 900+ tools around it, workflows and your own tools. Free, offline, no account.
</p>

<p align="center">
  <a href="https://thedevvy.com"><strong>Website</strong></a> ·
  <a href="https://app.thedevvy.com"><strong>Open the web app</strong></a> ·
  <a href="https://thedevvy.com/download/"><strong>Download the desktop app (Windows, Linux)</strong></a> ·
  <a href="docs/guide/README.md"><strong>User guide</strong></a> ·
  <a href="https://thedevvy.com/contact/"><strong>Contact</strong></a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="Licence: AGPL-3.0" src="https://img.shields.io/badge/licence-AGPL--3.0-blue"></a>
  <a href="LICENSING.md"><img alt="Commercial licence available" src="https://img.shields.io/badge/commercial-available-green"></a>
</p>

---

> **Always free.** Every tool, automation, the tool builder and the MCP server, with no account. Enterprise (AI features, SSO, workspaces, white-labelling) is for companies: [talk to us](https://thedevvy.com/enterprise/). Devvy stays free thanks to [sponsors](https://dineshrvl.github.io/devvy/#sponsor). Want to help? See [ways to contribute](https://dineshrvl.github.io/devvy/#contribute).
>
> **Need a tool we don't have?** [Ask, and we build it free](https://thedevvy.com/request/).

> Questions, Enterprise quotes or custom tools: [admin@thedevvy.com](mailto:admin@thedevvy.com) or the [contact form](https://thedevvy.com/contact/).
> Bugs and ideas: [GitHub issues](https://github.com/dineshrvl/devvy/issues). Questions and chat: [Discord](https://discord.gg/N4AWwxfkE).

> **Status: in development.** The app runs and is extensively tested, but it has
> not had its first release yet. See [PROGRESS.md](PROGRESS.md) for exactly what
> is done, what is in flight, and what is next.

## What it is

Devvy Studio is a desktop app (Windows and Linux; macOS coming soon) that starts as an API client
and keeps going. It also runs in the browser, and as open-source VS Code extensions.

1. **API client.** REST, GraphQL, gRPC, WebSocket and SSE in one collection: environments and
   `{{variables}}`, auth up to OAuth 2.0 (PKCE, device code, client credentials) and AWS Signature
   v4, pre-request and test scripts with Postman's `pm` API, and a collection runner with data files
   and JSON, JUnit and HTML reports. See [API](docs/tools/api.md).
2. **Every tool around it.** 900+ built-in tools: JSON and data, text and encoding, files, PDF,
   Office and spreadsheets, images, network and security, all in tabs with one search.
3. **Bring your own tool.** Any script, HTTP service or app, in any stack, becomes a tool with the
   same tabs, inputs and outputs as the built-in ones. See [Custom tools](docs/guide/custom-tools.md)
   and [Onboard a tool, in any stack](docs/guide/onboard-a-tool.md). A public tool marketplace is
   coming soon.
4. **Run it anywhere.** Chain requests, tools, code and AI in workflows and run them on a schedule;
   AI agents in your editor use every tool over MCP ([AI assistants](docs/guide/ai-assistants.md)).
   Collections stored in Git and a command-line runner for CI are coming soon.
5. **Local-first.** No login, works offline, and your requests, files and secrets stay on your
   computer.

**Switching from Postman or Insomnia?** Import your collections and environments, or an OpenAPI,
Swagger, HAR or curl file. Exports to Postman v2.1 and OpenAPI go the other way.

**VS Code extensions (open source, AGPL-3.0):**
[Devvy Studio](https://marketplace.visualstudio.com/items?itemName=Devvy.devvy) ([Open VSX](https://open-vsx.org/extension/Devvy/devvy), source in [`extension/`](extension/))
and [Dmeter](https://marketplace.visualstudio.com/items?itemName=Devvy.devvy-net-perf) for load testing ([Open VSX](https://open-vsx.org/extension/Devvy/devvy-net-perf), source in [`extension-net-perf/`](extension-net-perf/)).

Most tools run entirely on your own machine and nothing is uploaded. Where a
browser genuinely cannot do the job well — compressing a video, removing a
photo background with a model, reading text from a scan, compiling LaTeX — a
local backend does the work, still on your computer. In the web app, those
tools (and a few others, for some files) use Devvy's server instead, which
processes the file and does not keep it. Every tool says where its input goes,
in its help and where you drop a file.

## User guide

**New here? Read the [user guide](docs/guide/README.md).** It covers installing the app
(web, Windows, macOS, Linux and VS Code), a two-minute quick start, worked examples with exact
inputs and results, workflows, troubleshooting, and Free and Enterprise.

## Highlights

- **Search that finds the tool, not the category.** Type "camel case", "merge
  pdf" or "emi" and land on the right screen with the right mode selected.
- **One consistent workbench.** Every tool has the same input and output panes,
  a fullscreen view, copy and download on every result, and help behind an info
  icon.
- **Variables and environments.** Write `{{name}}` in any input and it resolves
  from the environment you have selected.
- **Extensible.** Write your own tools in JavaScript inside the app. They run
  sandboxed, appear alongside the built-in ones, and can be exported and
  shared.
- **A real API client.** Collections, environments, auth, scripts, tests and a
  runner, for REST, GraphQL, gRPC and WebSocket.
- **Tools for your AI assistant.** Copilot in VS Code, Cursor, Windsurf, Antigravity and
  Claude can call Devvy's tools on your computer over MCP: see
  [AI assistants](docs/guide/ai-assistants.md).
- **Spreadsheets, documents and PDFs.** Open, edit and save real files: Excel
  workbooks with formulas and charts, Word and PowerPoint conversion, PDF
  editing, forms, signing and redaction.

## Running it

You need Node 20+ and Python 3.12+.

```bash
# backend (tool engines and licensing), on http://127.0.0.1:8001
cd backend
python -m venv venv && venv/bin/pip install -r requirements.txt
venv/bin/python launcher_desktop.py

# app, on http://localhost:5175
cd studio
npm install --legacy-peer-deps
npm run dev
```

Optional extras the backend will use if present: **FFmpeg** for audio and
video, **Tesseract** for reading text from scans, and a **Chromium-based
browser** for high-fidelity PDF output. For LaTeX, run
`python backend/scripts/fetch_tectonic.py` once to fetch the TeX engine.

## Documentation

| | |
|---|---|
| [User guide](docs/guide/README.md) | Install, first steps, examples, workflows, VS Code, troubleshooting, Free and Enterprise |
| [Tool reference](docs/tools/README.md) | Every tool, what it does, its options and examples |
| [PROGRESS.md](PROGRESS.md) | Current state and what comes next |
| [studio/TOOL_GUIDE.md](studio/TOOL_GUIDE.md) | How to write a tool |
| [docs/licensing-mechanism.md](docs/licensing-mechanism.md) | How licensing works (Enterprise keys, legacy Pro) |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to contribute |

The same help that appears in the app is generated into `docs/tools/`, so the
two cannot drift apart.

## Licence

Devvy Studio Community Edition is free software under the
[GNU AGPL v3](LICENSE). A separate [commercial licence](LICENSE-COMMERCIAL.md)
is available for organisations that cannot use AGPL software. See
[LICENSING.md](LICENSING.md) for which applies to what, and
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the open-source components
included.

Contributions are welcome under the [CLA](CLA.md).
