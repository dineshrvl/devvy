/**
 * Sidebar views that cannot stop the extension from starting.
 *
 * VS Code reads the list of views from package.json when the window loads. When the extension
 * updates while a window is open, the window can keep the old list while the new code runs, and
 * createTreeView then throws "No view is registered with id: ...". Thrown during activation, that
 * would stop every command after it from being registered. Here the view is skipped instead, and
 * the user is offered a reload, once, which loads the new list.
 */
import * as vscode from 'vscode';

let offered = false;

export function treeView<T>(id: string, options: vscode.TreeViewOptions<T>): vscode.Disposable {
  try {
    return vscode.window.createTreeView(id, options);
  } catch (e) {
    console.warn(`[devvy] view ${id} is not available yet: ${e instanceof Error ? e.message : String(e)}`);
    offerReload();
    return { dispose() { /* nothing was created */ } };
  }
}

export function offerReload(): void {
  if (offered) return;
  offered = true;
  void vscode.window.showInformationMessage('Devvy was updated. Reload the window to finish the update.', 'Reload Window')
    .then((choice) => { if (choice) void vscode.commands.executeCommand('workbench.action.reloadWindow'); });
}

/** For tests. */
export function resetReloadOffer(): void { offered = false; }
