/**
 * Commands on Devvy's editor tabs and its collection: rename, duplicate and close the other Devvy tabs
 * (the tab's title bar menu), full screen and zen mode, and opening a saved request of the API Client's
 * collection (the API Collections view, Open Collection…).
 */
import * as vscode from 'vscode';
import { ToolPanel } from './toolPanel';
import { StudioPanel } from './panel';
import { describeRequest, folderName, screenForRequest, type SyncHub } from './sync';

/** The Devvy tab in front: a tool tab or the Studio panel. */
function activePanel(): vscode.WebviewPanel | undefined {
  return ToolPanel.active()?.panel ?? (StudioPanel.current?.panel.active ? StudioPanel.current.panel : undefined);
}

/** The Devvy tab to act on: the one in front, else the only one open. */
function targetPanel(): vscode.WebviewPanel | undefined {
  const open = [...ToolPanel.all().map((t) => t.panel), ...(StudioPanel.current ? [StudioPanel.current.panel] : [])];
  return activePanel() ?? (open.length === 1 ? open[0] : undefined);
}

const noTab = () => void vscode.window.showInformationMessage('Open a Devvy tool tab first, then run this again.');

export function registerTabCommands(context: vscode.ExtensionContext, hub: SyncHub) {
  const cmd = (id: string, fn: (...args: any[]) => unknown) => context.subscriptions.push(vscode.commands.registerCommand(id, fn));

  cmd('devvy.renameTab', async (name?: unknown) => {
    const tab = ToolPanel.active() ?? (ToolPanel.all().length === 1 ? ToolPanel.all()[0] : undefined);
    if (!tab) return noTab();
    const next = typeof name === 'string' ? name : await vscode.window.showInputBox({
      title: 'Rename tab', value: tab.title, valueSelection: [0, tab.title.length],
      prompt: `A name for this ${tab.target.title} tab. Leave it empty to go back to "${tab.target.title}". Kept when the window reloads.`,
    });
    if (next === undefined) return;
    tab.rename(next);
    return tab.title;
  });

  cmd('devvy.duplicateTab', async () => {
    const tab = ToolPanel.active() ?? (ToolPanel.all().length === 1 ? ToolPanel.all()[0] : undefined);
    if (!tab) return noTab();
    const copy = await tab.duplicate();
    return copy.key;
  });

  cmd('devvy.closeOtherTabs', () => {
    const keep = targetPanel();
    if (!keep) return noTab();
    let closed = 0;
    for (const t of ToolPanel.all()) if (t.panel !== keep) { t.panel.dispose(); closed++; }
    if (StudioPanel.current && StudioPanel.current.panel !== keep) { StudioPanel.current.panel.dispose(); closed++; }
    return closed;
  });

  // Full screen: the Devvy tab's editor group fills the window (the command again restores it).
  const inFront = (panel: vscode.WebviewPanel | undefined) => { if (panel && !panel.active) panel.reveal(undefined, false); };
  cmd('devvy.toggleFullScreen', async () => {
    inFront(targetPanel());
    await vscode.commands.executeCommand('workbench.action.toggleMaximizeEditorGroup');
  });
  cmd('devvy.toggleZenMode', async () => {
    inFront(targetPanel());
    await vscode.commands.executeCommand('workbench.action.toggleZenMode');
  });

  // The API Client's collection (sync.ts): a saved request opens in its screen's tab.
  const openItem = (id: unknown) => {
    const r = hub.collection.requests.find((x) => x.id === id);
    if (!r) { void vscode.window.showWarningMessage('This saved request is no longer in the collection.'); return undefined; }
    const tab = ToolPanel.open(context, screenForRequest(r));
    tab?.host.send({ type: 'openSaved', id: r.id, collection: hub.collection });
    return tab?.key;
  };
  cmd('devvy.openCollectionItem', (arg?: unknown) => openItem(typeof arg === 'string' ? arg : (arg as { request?: { id?: string } } | undefined)?.request?.id));
  cmd('devvy.openCollection', async () => {
    const c = hub.collection;
    if (!c.requests.length) {
      const a = await vscode.window.showInformationMessage('No saved requests yet. Save a request in the API Client (or a call in the gRPC Tester as a collection step) and it is listed here.', 'Open API Client');
      if (a) ToolPanel.open(context, 'rest-api-tester');
      return undefined;
    }
    const pick = await vscode.window.showQuickPick(c.requests.map((r) => ({ label: r.name, description: describeRequest(r), detail: folderName(c, r), id: r.id })), {
      title: 'Open from the collection', placeHolder: `${c.requests.length} saved request${c.requests.length === 1 ? '' : 's'} and steps`, matchOnDescription: true, matchOnDetail: true,
    });
    return pick ? openItem(pick.id) : undefined;
  });
}
