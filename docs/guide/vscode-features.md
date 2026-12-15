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
| Close other tabs | **Devvy: Close Other Devvy Tabs** (Devvy tabs only; your files and pinned tabs stay open) |
| Full screen | The tool header's full screen button, the title bar button, or **Devvy: Full Screen**. **Devvy: Zen Mode for the Devvy Tab** hides the rest of VS Code |
| Favourites | Star in each tool's header, or right-click a tool > **Add to Favorites**. Both stay in step, and the **Favorites** group at the top of the Tools view lists them |
| Recent tools | **Recent** group in the Tools view; also first in Search Tools |
| API Collections (API requests, gRPC steps) | **API Collections** view in the Devvy sidebar (below Collections), by folder as in the API Client, and **Devvy: Open Collection…**. Click a request to open it in the API Client, or a gRPC step in the gRPC Tester. Saving in a tab updates the view |
| Collections (saved tabs of any tool) | **Collections** view in the Devvy sidebar, below Tools: one row per collection, with its folders and saved items. Click an item to open its tool in a tab with the saved state (a new tab when the tool is already open, so nothing you are working on is overwritten; the tab that already shows the item comes to the front, also after **Reload Window**). Items saved from your own tools (My Tools) open the same way. **New Collection…** is in the view's title bar; right-click a collection, folder or item for **New Folder…**, **Rename…**, **Delete…** (asks first) and **Save Tab to Collection…**. **Devvy: Save Tab to Collection…** (tab right-click, the tab's `…` menu, command palette; on the Devvy Studio tab too, where it saves Studio's active tab) saves the Devvy tab in front; a tab opened from an item can update it instead. The same collections show in Devvy Studio's Collections pane, and a change in either shows in the other at once |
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
| Licence (Enterprise) | Devvy Settings > Enterprise licence; **Devvy: Enterprise: Talk to Us** |
| Request a tool | **Devvy: Request a Tool…** |
| Diagnostics | **Devvy: Diagnostics** |
| Getting started, what's new | The **Get started with Devvy Studio** walkthrough opens once after installing; **Devvy: Get Started** opens it again. After an update one message names what changed; **Devvy: What's New** shows every update (`extension/WHATSNEW.md`; `devvy.showWhatsNew` to turn the message off) |

## Gaps

- **Home and the focus picker ("What do you work on?")**: they are not shown in a tool tab. The Tools view
  and Search Tools cover finding tools. Plan: add a "Focus" filter to the Tools view title menu that uses
  the same list.
- **Collections in VS Code are kept by the extension**, in `vscode-collections/` in the Devvy data folder
  (**Devvy: Open My Data Folder**). They need no engine, are the same in every Devvy tab and VS Code
  window, and survive uninstalling the extension. Collections a Devvy view had kept before (on the device,
  or in the engine) are copied in once, the first time that view's Collections pane opens. They are not
  shared with the desktop app, which keeps its collections in the engine.
- **Which tabs can be saved to a collection**: the tools on the standard workbench (their mode, inputs and
  options; secret options such as keys and tokens, and chosen files, are left out) and the screens carried
  over from Devvy v1, and these screens of their own: Mock API (the mock being edited, which opens as a
  new mock), Cron Helper (expression, syntax, time zone), Scientific Calculator (entry line, angle unit,
  history, variables and graph) and Clocks and Timers (the clock on show and the settings of each clock,
  not a running stopwatch or the time left). Other tools with a screen of their own keep their state
  inside that screen: their tab is saved as a shortcut that opens the tool again, without what was in
  it, and the name prompt says so.
- **Renaming or duplicating from a tab's right-click menu** acts on the active Devvy tab. VS Code does not
  tell extensions which webview tab was right-clicked. Click the tab first.
