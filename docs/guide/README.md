# Devvy Studio user guide

Welcome. This guide shows you how to install Devvy Studio, find your way around, and get real
work done with it. It is written for anyone who uses the tools: developers, analysts, students,
and anyone who just needs to turn one file into another.

Devvy Studio puts 800+ everyday tools in one place: JSON, text, encoding, regex, diffs, hashes,
images, PDFs, spreadsheets, audio and video, an API client, and workflows that chain tools
together. Most tools run entirely on your own computer and upload nothing; every tool says where
its input goes (see [Privacy: what runs where](first-steps.md#privacy-what-runs-where)).

Every tool is free, with no limits and no account. Everything else is free too, including
automation and the MCP server; [Enterprise](free-and-enterprise.md) is for companies.

## Quick start (2 minutes)

1. **Open it.** Go to [app.thedevvy.com](https://app.thedevvy.com) in your browser. Nothing to
   install. (Want the desktop app or the VS Code extension instead? See [Install](install.md).)
2. **Find a tool.** Press **Ctrl+K** (**Cmd+K** on a Mac) and type what you want to do, for
   example `json formatter`, `merge pdf` or `camel case`. Press **Enter** to open it.
3. **Give it something to work on.** Paste text into the input pane on the left, or drop a file
   on it. Many tools update as you type. If you see a **Run** button, press it (or
   **Ctrl+Enter** / **Cmd+Enter**).
4. **Take the result.** Use the copy or download button at the top of the **Output** pane.
5. **Keep it handy.** Click the star next to the tool's name to add it to your favourites.

Try it now: open **JSON Formatter**, paste `{"name":"Devvy","tags":["a","b"]}`, and watch it
lay the JSON out neatly.

## Contents

| Page | What you will find |
|---|---|
| [Install](install.md) | The web app, Windows, macOS, Linux and VS Code. Why Windows warns you, and how to check a download. Uninstalling, and where your data lives. |
| [First steps](first-steps.md) | Search, tabs, favourites, recent tools, the input and output panes, variables and environments, collections, and what stays private. |
| [Examples](examples.md) | 14 walkthroughs with exact inputs and the results to expect: JWTs, JSON, CSV, regex, diffs, checksums, PDFs, images, OCR, video, API requests and your own tool. |
| [Workflows](workflows.md) | Chaining tools, API calls, code and AI on a canvas. Each example template, step by step. Secrets, and running on a schedule. |
| [Data Science](data-science.md) | DataFrame Studio (pandas), SQL on Files (DuckDB), Data Profiler and Notebook Viewer: what each does, and where Python comes from (engine add-ons, or Python in the browser), with download sizes. |
| [API collections in git](git-collections.md) | Keeping the API Client's collection as YAML files in a repository: Open folder and Save collection to folder, how the app and the files stay in step, the file format, and why secrets never land in the files. |
| [The devvy command (CI runner)](cli.md) | Running a collection folder in CI: options, exit codes, JUnit/JSON/HTML reports, data files, secrets from environment variables, importing Postman and OpenAPI files, a GitHub Actions example, and the script sandbox. |
| [Mock APIs](mock-api.md) | Fake APIs to build and test against: on your computer, or as a shareable link that expires. Paths, templates, and making a mock from a response. |
| [Use Devvy on this computer](web-app-local.md) | Letting the web app use the desktop app or the extension on your computer: connecting, disconnecting, which browsers work, and how it is kept safe. |
| [AI assistants](ai-assistants.md) | Letting the AI in VS Code, Cursor, Windsurf, Antigravity, Claude Desktop or Claude Code use Devvy's tools (MCP): connecting each editor, the tools, and what they may do. |
| [Skills for AI assistants](skills.md) | The skills catalogue: Devvy's own skills (run Devvy's tools over MCP, API tests with collections and the CLI, make a tool) and skills from other publishers; installing one into Claude Code, a project or Claude chat; adding one. |
| [VS Code](vscode.md) | Running tools on your selection, opening spreadsheets and PDFs in Devvy's editors, and the engine for heavy tools. |
| [JetBrains IDEs (preview)](jetbrains.md) | IntelliJ IDEA, PyCharm, WebStorm, GoLand and the others: installing the plugin offline from disk, the tool tree, tools in editor tabs, the engine, settings, and company editions. |
| [Devvy on phones](mobile.md) | The mobile edition: the phone shell, which tools are on and why, the installable web app (PWA), Android and iOS builds with Tauri, signing, store listing and privacy drafts. |
| [Troubleshooting](troubleshooting.md) | What to do when something gets in your way, and how to report a bug. |
| [Custom tools](custom-tools.md) | The Tool Builder's three kinds (script, HTTP service, web app), where your tools are stored, and the devvy-tool file format with examples. |
| [Publish a plugin](publish-a-plugin.md) | The Marketplace: sharing your tools with everyone from your own GitHub repository. The `devvy-plugin.json` manifest, permissions, the validator, the pull request, and a company's own marketplace. |
| [Onboard a tool, in any stack](onboard-a-tool.md) | Bringing a tool written in Python, Java, Go, Node or anything else into Devvy with a `devvy-tool.json`: in the app, or from a GitHub repository with the `devvy-tool` CLI, templates and CI; your company's own catalog; the contracts and the security model. |
| [Tool access](tool-access.md) | Turning tools off by role on a device, the admin lock, and signed company policies. |
| [Company editions](company-edition.md) | Enterprise: your own build of the app (name, logo, colours, menus, tools) from one folder, editions/<id>/; building web, desktop and VS Code; keeping a fork in sync. |
| [Company server](company-server.md) | Your own Devvy server with sign-in (OIDC or a sign-in proxy): tools run there for signed-in people by role, each person's data and secrets sync to their devices, audit log; set-up for Google Workspace and Entra, backups, security model. |
| [Free and Enterprise](free-and-enterprise.md) | What Free includes (everything), Request a tool, Enterprise, activating a key, and what happened to Pro. |

## Reference

Each tool has its own detailed help: what it does, every option, and examples. You can read it
in the app (the **i** icon next to a tool's name, or press **F1**) or here on GitHub in the
[tool reference](../tools/README.md). This guide links to it rather than repeating it.

## Getting help

- Something not working? Start with [Troubleshooting](troubleshooting.md).
- Found a bug or want a tool? Open an issue on
  [GitHub](https://github.com/dineshrvl/devvy/issues), or use **Request a tool** in the app.
- Anything else, including licences and refunds: [admin@thedevvy.com](mailto:admin@thedevvy.com).
