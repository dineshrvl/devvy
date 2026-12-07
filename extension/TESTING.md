# Testing the Devvy extension

## Automated (already passing)

| Suite | Command | What it covers |
|---|---|---|
| Unit | `npm test` | Webview page and security policy, the worker loader's source rewriting, message validation, result handling (15 tests) |
| Real VS Code | `npm run build && npm run test:vscode` (Linux without a screen: `xvfb-run -a npm run test:vscode`) | Downloads VS Code into `.vscode-test/` and runs `test/vscode/suite.cjs` inside it: 25 end-to-end tests |

The VS Code suite checks:
- Run Tool on Selection with replace, a new tab, several selections, and the whole file.
- Run Last.
- Tools that need a browser running in their own tool tab.
- A tool opening in a tab of its own with only the tool in it, one tab per tool, and the settings tab.
- Favorites and Recent in the Devvy view.
- Open Devvy Studio still opening the full app.
- Every custom editor opening a real file: xlsx, csv, pdf, docx and pptx.
- Ctrl+S in a spreadsheet writing the file back.
- A self-test of workers and WebAssembly inside the webview.
- No page errors in any Devvy view.

Run one test with `DEVVY_ONLY="<regex>"`. Results are written to `test-results.json`.

## By hand (about 15 minutes)

```bash
cd extension
npm install
npm run build        # builds the app, the headless core and the extension (about 30 s)
code .               # then press F5: "Run Devvy extension"
```

Or install the package into your everyday editor:

```bash
npm run package      # writes devvy.vsix
code --install-extension devvy.vsix        # Cursor: cursor --install-extension devvy.vsix
```

### 1. Run on selection
1. In a new file, paste `{"b":[1,2],"a":{"c":true}}`, select it, press **Ctrl+Alt+D** (**Cmd+Alt+D**).
   - Type `format`, pick *Format (JSON)*, then choose **Replace the selection**.
   - It should become indented JSON.
2. With nothing selected, press **Ctrl+Alt+D** and pick *Base64 encode*. The whole file is encoded.
3. **Ctrl+Alt+Shift+D** runs it again.
4. Select `<p>Hello <b>world</b></p>` and run *Strip HTML tags*.
   - The tool's own tab opens beside the editor, because this tool needs a browser engine.
   - The selection becomes `Hello world`.
5. Right-click a selection and choose **Devvy: Open Selection in a Tool…**. The tool's tab opens with your text as its input.
6. Set `devvy.selectionResult` to `newTab` in Settings. The result now opens in a new tab and the source is left alone.

### 2. Documents
1. Double-click an `.xlsx` in the Explorer. It opens in SheetVue.
   - Formulas should calculate. Type `=SUM(B2:B3)` in a cell to check.
   - Edit a cell and press **Ctrl+S**.
   - Close the tab and reopen the file: the change is there, and Excel or LibreOffice opens it.
2. Right-click a `.csv` and choose **Open with Devvy**. Edit it, save, then reopen it as text and check the result.
3. Open a `.pdf`.
   - Pages render, and thumbnails appear on the left.
   - Try Sign, Highlight and Redact.
   - **Save PDF** asks where to save a new file.
4. Open a `.docx`. It shows as pages, read-only, with an outline.
5. Open a `.pptx`. Slides show, arrow keys move between them, and **Present** goes full screen.

### 3. Tool tabs and the Devvy view
1. The Devvy icon in the activity bar lists tools by category, with icons. Click *JSON Formatter*: it opens in an editor tab named after it, with its icon, showing only the tool (no Devvy sidebar, tab bar or status bar).
2. Click it again in the tree: the same tab comes forward, no second one. Right-click another tool and choose **Open to the Side**: it opens in the next group.
3. Right-click a tool and choose **Add to Favorites**: a Favorites section appears at the top. **Recent** lists the tools you opened.
4. The search button at the top of the view searches every tool; the split button on a result opens it to the side.
5. Type in a tool, close and reopen VS Code: its tab comes back with what you typed.
6. In a tool, the (x) button opens **Environments and Variables** in a tab and the gear opens **Settings**. Add a variable: an open API Client tab sees it.
7. In any tool, use Download or Export. A save dialog appears, and **Open** shows the saved file.
8. Switch VS Code between a light and a dark theme. Devvy follows.
9. The play icon on a text tool runs it on the selection.
10. **Devvy: Open Devvy Studio** opens the whole app, with its own tabs, in one tab.
11. Image tools: open *Image Compress*, add a JPEG, choose AVIF or WebP. It should convert. This uses WebAssembly codecs in workers, the part most specific to editors.
12. **Devvy: Diagnostics** lists the webview self-test. Every line should start with `ok`.

### 4. Backend
- With the backend stopped, the status bar shows `⊘ Devvy`. Click it for the explanation.
- Start it with `backend/scripts/dev_backend.sh` and click **Check again**. The status changes to `✓ Devvy`.
- With the backend running, open *Video to frames* or *OCR*. They work.

### 5. Cursor and Windsurf
Install the same `devvy.vsix`, then repeat 1.1, 2.1 and 3.1.

## What to report
For anything that does not work, include:
- the editor and its version (Help > About);
- the output of **Devvy: Diagnostics**;
- any errors from **Developer: Open Webview Developer Tools** (the console of the Devvy tab).

## Publishing
- **VS Code Marketplace:**
  1. Create the `devvy` publisher (or change `publisher` in package.json).
  2. Create an Azure DevOps token, then run `npx vsce login devvy`.
  3. Run `npm run publish:vscode`.
- **Open VSX** (Cursor, Windsurf, VSCodium, Gitpod):
  1. Create an account at open-vsx.org.
  2. Claim the namespace with `npx ovsx create-namespace devvy -p <token>`.
  3. Run `npx ovsx publish devvy.vsix -p <token>`.

Publish the same `.vsix` to both.

## Known limits
- **Read-only documents:** Word and PowerPoint files are read-only. PDF edits are saved as a new file, by design.
- **Changes made outside the editor:** if another program changes a spreadsheet while it is open in Devvy, Devvy does not reload it. Close the tab and reopen the file.
- **Save is outside VS Code's own Save:**
  - The spreadsheet's Save writes the file directly, so VS Code's dirty dot and **File > Save** are not used.
  - Save from the sheet: Ctrl+S, or its Save button.
  - Hot exit does not keep unsaved sheet edits. SheetVue's own draft recovery does.
- **Install size:** about 110 MB once installed (the full app plus the headless core). The download is 36 MB.
