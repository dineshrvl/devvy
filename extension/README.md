# Devvy Studio for VS Code

856 developer and document tools inside your editor. Works in VS Code, Cursor, Windsurf, VSCodium and other editors built on VS Code.

## Run a tool on your selection

Select some text and press **Ctrl+Alt+D** (**Cmd+Alt+D** on macOS), or right-click and choose **Devvy: Run Tool on Selection…**. Pick a tool, for example *JSON formatter*, *Base64 encode*, *JWT decoder*, *SQL formatter* or *YAML to JSON*, and choose what to do with the result:

- replace the selection,
- insert it below,
- open it in a new tab,
- or copy it.

Nothing selected? The tool runs on the whole file. Each of several selections is processed on its own. **Ctrl+Alt+Shift+D** runs the last tool again. Set `devvy.selectionResult` to stop being asked what to do with the result.

136 text tools run directly in the editor, with no window and nothing sent anywhere. The few that need a browser engine (SVG tools, Markdown to HTML, HTML cleaning) run in the Devvy panel, which opens beside your editor.

## Open documents in Devvy's viewers

| File | Opens in | Saves back to the file |
|---|---|---|
| `.xlsx`, `.xlsm`, `.xls`, `.ods` | SheetVue spreadsheet editor | Yes |
| `.csv`, `.tsv` | SheetVue, via **Open with Devvy** or **Reopen Editor With…** (they still open as text by default) | Yes |
| `.pdf` | PDF Studio: view, annotate, fill forms, reorder pages, sign | Edits are saved as a new file |
| `.docx` | Word viewer | Read only |
| `.pptx` | PowerPoint viewer and presenter | Read only |

Double-click a file in the Explorer, or right-click it and choose **Open with Devvy**. In a spreadsheet, **Ctrl+S** (**Cmd+S**) or the sheet's Save button writes the file.

## The full app

**Devvy: Open Devvy Studio** opens the whole app in an editor tab, and the Devvy icon in the activity bar lists every tool by category. **Devvy: Open Tool…** searches all 856 tools. Downloads from any tool become a save dialog.

Devvy follows your editor's light or dark theme (`devvy.theme` to fix one).

## The backend (optional)

Most tools run entirely on your computer. Media conversion (FFmpeg), OCR, LaTeX, Office to PDF and a few network tools need the Devvy backend. The status bar shows whether it is running (`devvy.backendUrl`, default `http://127.0.0.1:8001`). See the repository for how to start it.

## Privacy

Tools run on your computer. Nothing is sent anywhere unless a tool says it uses the backend, which also runs on your computer.

## Licence

AGPL-3.0, with a commercial licence available. See LICENSE and THIRD_PARTY_NOTICES.md.
