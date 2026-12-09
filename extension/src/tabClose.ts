/**
 * Which Devvy tabs "Close Other Devvy Tabs" closes (tabCommands.ts): every Devvy tab but the one kept,
 * leaving pinned tabs open, as VS Code's own Close Others does. VS Code tells extensions a tab is pinned
 * through its tab groups (`vscode.window.tabGroups`), not through the webview panel, so each panel is
 * matched to its tab by view type, title and editor column.
 *
 * Kept free of the `vscode` module so it can be tested on its own.
 */

/** A Devvy webview panel: its title and the editor column it is in. */
export interface DevvyPanel<P> { panel: P; viewType: string; title: string; column: number | undefined }
/** A webview tab as VS Code's tab groups list it. VS Code prefixes the view type ("mainThreadWebview-devvy.tool"). */
export interface WebviewTab { viewType: string; label: string; column: number; pinned: boolean }

const sameType = (tabType: string, panelType: string) => tabType === panelType || tabType.endsWith(`-${panelType}`);

/** The panels to close: all but `keep`, and none that is pinned. */
export function panelsToClose<P>(panels: DevvyPanel<P>[], keep: P, tabs: WebviewTab[]): P[] {
  const pinned = (p: DevvyPanel<P>) => tabs.some((t) => t.pinned && sameType(t.viewType, p.viewType) && t.label === p.title && (p.column === undefined || t.column === p.column));
  return panels.filter((p) => p.panel !== keep && !pinned(p)).map((p) => p.panel);
}
