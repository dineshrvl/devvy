<h1 align="center">Devvy Studio</h1>

<p align="center">
  <strong>800+ developer and document tools in one app: desktop, web and VS Code. Private by default, powerful when you need more.</strong>
</p>

<p align="center">
  <a href="https://thedevvy.com"><strong>Website</strong></a> ·
  <a href="https://app.thedevvy.com"><strong>Open the web app</strong></a> ·
  <a href="https://github.com/dineshrvl/devvy/releases/latest"><strong>Download (Windows, Linux, VS Code)</strong></a> ·
  <a href="docs/guide/README.md"><strong>User guide</strong></a> ·
  <a href="https://thedevvy.com/contact/"><strong>Contact</strong></a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="Licence: AGPL-3.0" src="https://img.shields.io/badge/licence-AGPL--3.0-blue"></a>
  <a href="LICENSING.md"><img alt="Commercial licence available" src="https://img.shields.io/badge/commercial-available-green"></a>
</p>

---

> **Always free.** Every tool, automation, the tool builder and the MCP server, with no account. Enterprise (AI features, SSO, workspaces, white-labelling) is for companies: [talk to us](https://thedevvy.com/enterprise/). Devvy stays free thanks to [sponsors](https://thedevvy.com/contribute/#sponsor). Want to help? See [ways to contribute](https://thedevvy.com/contribute/).
>
> **Need a tool we don't have?** [Ask, and we build it free](https://thedevvy.com/request/).

> Questions, Enterprise quotes or custom tools: [admin@thedevvy.com](mailto:admin@thedevvy.com) or the [contact form](https://thedevvy.com/contact/).
> Bugs and ideas: [GitHub issues](https://github.com/dineshrvl/devvy/issues). Questions and chat: [Discord](https://discord.gg/N4AWwxfkE).

> **Status: in development.** The app runs and is extensively tested, but it has
> not had its first release yet. See [PROGRESS.md](PROGRESS.md) for exactly what
> is done, what is in flight, and what is next.

## What it is

Devvy Studio puts the tools developers reach for every day into one place: JSON,
text, encoding, regex, diffs, hashes and keys, images, PDFs, spreadsheets,
audio and video, calculators, and an API client. Open as many as you like in
tabs, search across every tool at once, and keep working offline.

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
