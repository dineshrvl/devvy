# Devvy in VS Code: where each app feature lives

The VS Code extension runs the same app as the desktop and web app. Each tool opens in an editor tab of its
own. VS Code's own tabs, sidebar and command palette take the place of the app's tab bar, side panel and
search. **Devvy: Open Devvy Studio** opens the whole app, with its own tabs, in one editor tab.

| App feature | Where it is in VS Code |
|---|---|
| Tool browser (by category) | Devvy icon in the activity bar, **Tools** view |
| Search tools, command palette (⌘K) | **Devvy: Search Tools…** / **Open Tool…**, and the search button in the Tools view |
| Tabs | One editor tab per tool. Splits, groups and drag to reorder are VS Code's own |
| Rename a tab | **Devvy: Rename Tab…** (tab right-click, the tab's `…` menu, command palette). The name is kept when the window reloads |
| Duplicate a tab | **Devvy: Duplicate Tab**: a second tab of the same tool, starting from what the first one shows |
| Close other tabs | **Devvy: Close Other Devvy Tabs** (Devvy tabs only; your files stay open) |
| Full screen | The tool header's full screen button, the title bar button, or **Devvy: Full Screen**. **Devvy: Zen Mode for the Devvy Tab** hides the rest of VS Code |
| Favourites | Star in each tool's header, or right-click a tool > **Add to Favorites**. Both stay in step, and the **Favorites** group at the top of the Tools view lists them |
| Recent tools | **Recent** group in the Tools view; also first in Search Tools |
| Collections (API requests, gRPC steps) | **Collections** view in the Devvy sidebar, and **Devvy: Open Collection…**. Click a request to open it in the API Client, or a gRPC step in the gRPC Tester. Saving in a tab updates the view |
| Request history | In the API Client (its History list), as in the app |
| Environments and variables | The `{x}` button in a tool's header, or **Devvy: Settings: Environments and Variables**. The environment picker is in the tool header when there is more than one |
| Settings (theme, licence, tool packs, backend) | Gear in the tool header, or **Devvy: Settings**. VS Code settings: `devvy.theme`, `devvy.backendUrl`, `devvy.selectionResult` |
| Connections, cloud accounts | **Devvy: Settings: Connections** (sections of Devvy Settings) |
| My tools, Tool Builder | **Devvy: Settings: My Tools**; editing a tool opens the Tool Builder in a tab |
| Tool access by role | **Devvy: Settings: Tool Access**; the Tools view and pickers follow it |
| Workflows | The Workflows tool (Tools view, category Workflows) |
| Import and export | Inside each tool. Downloads become a save dialog, and file inputs use VS Code's open dialog |
| Sharing (playground links, mock APIs) | Inside each tool; links open in your browser |
| Theme | Follows VS Code's light or dark theme (`devvy.theme` to force one) |
| Documents (xlsx, csv, pdf, docx, pptx) | Custom editors: open the file, or **Open with Devvy** |
| Run a tool on the selection | **Devvy: Run Tool on Selection…** (Ctrl+Alt+D), **Run Last Tool Again** |
| Engine (backend) | Status bar item, **Devvy: Set up the engine**, **Engine status**, **Restart the engine** |
| Licence, Pro | Devvy Settings > General; **Devvy: Get Devvy Pro** |
| Request a tool | **Devvy: Request a Tool…** |
| Diagnostics | **Devvy: Diagnostics** |

## Gaps

- **Home and the focus picker ("What do you work on?")**: they are not shown in a tool tab. The Tools view
  and Search Tools cover finding tools. Plan: add a "Focus" filter to the Tools view title menu that uses
  the same list.
- **The app's Collections pane (saved tool tabs of other tools)**: this store is separate from the API
  Client's collection. It is only reachable in **Open Devvy Studio** for now. Plan: list it in the
  Collections view too, using the same sync as the API collection.
- **Renaming or duplicating from a tab's right-click menu** acts on the active Devvy tab. VS Code does not
  tell extensions which webview tab was right-clicked. Click the tab first.
