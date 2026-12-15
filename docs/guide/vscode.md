# Using Devvy in VS Code

[Back to the guide](README.md)

The Devvy Studio extension brings the tools into your editor. It works in VS Code, Cursor,
Windsurf, VSCodium and other editors built on VS Code. It is free, needs no account, and the text
tools run on your computer with nothing sent anywhere.

To install it, see [Install](install.md#vs-code-extension). The extension's own
[README](../../extension/README.md) has the complete list of features and settings.

## Run a tool on your selection

This is the extension's best trick.

1. Select some text in the editor, for example a line of minified JSON.
2. Press **Ctrl+Alt+D** (**Cmd+Alt+D** on a Mac), or right-click and choose **Devvy: Run Tool on
   Selection…**.
3. Pick a tool: for example *JSON formatter*, *Base64 encode*, *JWT decoder*, *SQL formatter* or
   *YAML to JSON*.
4. Choose what to do with the result: replace the selection, insert it below, open it in a new
   tab, or copy it.

A few things that help:

- Nothing selected? The tool runs on the whole file.
- Several selections (multiple cursors)? Each one is processed on its own.
- **Ctrl+Alt+Shift+D** (**Cmd+Alt+Shift+D**) runs the last tool again, with no questions.
- Tired of being asked what to do with the result? Set `devvy.selectionResult` to `replace`,
  `insertBelow`, `newTab` or `copy`.

About 140 text tools run directly in the editor. The few that need a browser engine (SVG tools,
Markdown to HTML, HTML cleaning) open in the Devvy panel beside your editor instead.

**Want to change options first?** Use **Devvy: Open Selection in a Tool…**. It opens the tool in
the Devvy panel with your selection as the input, so you can adjust the options and see the result
before you copy it.

## Open spreadsheets, PDFs and Office files

Devvy adds its own editors for these files. Double-click one in the Explorer, or right-click it
and choose **Open with Devvy**.

| File | Opens in | Saving |
|---|---|---|
| `.xlsx`, `.xlsm`, `.xls`, `.ods` | SheetVue spreadsheet editor | **Ctrl+S** (**Cmd+S**) or the sheet's Save button writes the file |
| `.csv`, `.tsv` | SheetVue, through **Open with Devvy** or **Reopen Editor With…** (they still open as text by default) | Saves back to the file |
| `.pdf` | PDF Studio: view, annotate, fill forms, reorder pages, sign | Edits are saved as a new file |
| `.docx` | Word viewer | Read only |
| `.pptx` | PowerPoint viewer and presenter | Read only |

## The full app and every tool

- **Devvy: Open Devvy Studio** opens the whole app in an editor tab: tabs, search, variables,
  workflows, everything in this guide.
- The **Devvy icon in the activity bar** lists every tool by category.
- **Devvy: Open Tool…** searches all the tools and opens the one you pick.
- When a tool offers a download, you get a normal save dialog.

Devvy follows your editor's light or dark theme. Set `devvy.theme` to `light` or `dark` to fix one.

## Heavy tools and the engine

Video and audio, OCR, LaTeX, Office to PDF, background removal and PDF compression need the
Devvy engine, which runs on your own computer. They are free.

- The first time you use one, the extension offers to set the engine up: "Devvy needs its engine
  for this tool (about 100 MB, runs only on this computer). Set it up?" Choose **Set up**.
- It downloads once, is checked, and from then on starts and stops with your editor.
- If the Devvy desktop app is running, the extension uses its engine and downloads nothing.
- The status bar shows your plan and whether the engine is running. Click it, or run **Devvy:
  Backend Status**, for details.

Some of these tools also need FFmpeg, Tesseract or LibreOffice installed; the tool tells you if
one is missing. See [Install](install.md#extra-programs-for-some-heavy-tools).

## All commands

Open the Command Palette (**Ctrl+Shift+P**, or **Cmd+Shift+P** on a Mac) and type "Devvy".

| Command | What it does |
|---|---|
| **Devvy: Open Devvy Studio** | Opens the full app in an editor tab. |
| **Devvy: Open Tool…** | Searches every tool and opens the one you pick. |
| **Devvy: Run Tool on Selection…** | Runs a text tool on the selection, or the whole file. **Ctrl+Alt+D** / **Cmd+Alt+D**. |
| **Devvy: Run Last Tool Again** | Repeats the last tool. **Ctrl+Alt+Shift+D** / **Cmd+Alt+Shift+D**. |
| **Devvy: Open Selection in a Tool…** | Opens a tool in the Devvy panel with the selection as its input. |
| **Devvy: Open with Devvy** | Opens a spreadsheet, CSV, PDF, Word or PowerPoint file in Devvy's editor. |
| **Devvy: Backend Status** | Shows your plan and whether the heavy tools are available. |
| **Devvy: Set up the engine** | Downloads and starts the engine for heavy tools. |
| **Devvy: Restart the engine** | Restarts the engine if it has stopped answering. |
| **Devvy: Engine status** | Shows which engine is in use, including the desktop app's one when shared. |
| **Devvy: Request a Tool… (we build it free)** | Asks which tool you need and opens the request on thedevvy.com. Also the lightbulb on the Tools view and the link on its welcome page. |
| **Devvy: Enterprise: Talk to Us** | Opens the Enterprise page in your browser. |
| **Devvy: Diagnostics** | Runs a self-test and shows the results. Useful for bug reports. |

## Settings

| Setting | Default | What it does |
|---|---|---|
| `devvy.selectionResult` | `ask` | What Run Tool on Selection does with the result: `ask`, `replace`, `insertBelow`, `newTab` or `copy`. |
| `devvy.backendUrl` | `http://127.0.0.1:8001` | The address of a Devvy backend you run yourself. Most people never change this; the engine is found automatically. |
| `devvy.checkBackend` | `true` | Show your plan and the engine's state in the status bar. |
| `devvy.theme` | `auto` | Follow the editor's theme, or always `light` or `dark`. |

## Privacy

Tools run on your computer. Nothing is sent anywhere unless a tool says it uses the engine, which
also runs on your computer. There is no account and no ads. **Request a Tool…** and **Enterprise:
Talk to Us** open thedevvy.com in your browser; the request page receives only the tool name you typed
and your plan.

## Licences in VS Code

Everything in the extension is free. An Enterprise (or older Pro) licence works in the extension too. Open **Devvy: Open Devvy Studio**, then **Settings** in
the app, and activate your key there. See [Free and Enterprise](free-and-enterprise.md).
