/**
 * Commands on Devvy's editor tabs and its collection: rename, duplicate and close the other Devvy tabs
 * but pinned ones (the tab's title bar menu; tabClose.ts), full screen and zen mode, and opening a saved request of the API Client's
 * collection (the API Collections view, Open Collection…).
 */
import * as vscode from 'vscode';
import { ToolPanel } from './toolPanel';
import { StudioPanel } from './panel';
import { AppHost } from './appHost';
import { EXIT_ZEN, FULL_SCREEN_CHOICES, OFF, isMode, observed, stepsFrom, toggled, type FullScreenMode, type FullState, type Observed } from './fullScreen';
import { panelsToClose, type DevvyPanel, type WebviewTab } from './tabClose';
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
    const panels: DevvyPanel<vscode.WebviewPanel>[] = [
      ...ToolPanel.all().map((t) => t.panel), ...(StudioPanel.current ? [StudioPanel.current.panel] : []),
    ].map((panel) => ({ panel, viewType: panel.viewType, title: panel.title, column: panel.viewColumn }));
    // Pinned tabs stay open, as with VS Code's own Close Others.
    const tabs: WebviewTab[] = vscode.window.tabGroups.all.flatMap((g) => g.tabs.flatMap((t) => (t.input instanceof vscode.TabInputWebview
      ? [{ viewType: t.input.viewType, label: t.label, column: g.viewColumn, pinned: t.isPinned }] : [])));
    const close = panelsToClose(panels, keep, tabs);
    for (const p of close) p.dispose();
    return close.length;
  });

  // Full screen (fullScreen.ts): the tab fills the editor area, the screen, or Zen Mode; Exit Full Screen undoes it.
  const status = vscode.window.createStatusBarItem('devvy.fullScreen', vscode.StatusBarAlignment.Left, 1000);
  status.name = 'Devvy: Exit full screen';
  status.text = '$(screen-normal) Exit full screen';
  status.tooltip = 'Devvy: leave full screen';
  status.command = 'devvy.exitFullScreen';
  context.subscriptions.push(status);
  let state: FullState = OFF;
  // The editor group Devvy maximised, and whether the window was last seen filling the screen.
  let maximisedGroup: vscode.ViewColumn | undefined;
  let windowFull: boolean | undefined;
  const inFront = (panel: vscode.WebviewPanel | undefined) => { if (panel && !panel.active) panel.reveal(undefined, false); };
  const publish = () => {
    const mode = state.mode;
    void vscode.commands.executeCommand('setContext', 'devvy.fullScreen', mode !== 'off');
    if (mode === 'off') status.hide(); else status.show();
    AppHost.fullScreen = mode;
    AppHost.broadcast({ type: 'fullscreen', mode });
  };
  const setMode = async (next: FullScreenMode) => {
    const steps = stepsFrom(state, next);
    // The Devvy tab first, so its group is the one maximised.
    if (next !== 'off') inFront(targetPanel());
    state = { mode: next, undone: [] };
    // Measured again from here: only a change seen while in this mode counts.
    windowFull = undefined;
    for (const c of steps) await vscode.commands.executeCommand(c);
    maximisedGroup = next === 'tab' || next === 'window' ? vscode.window.tabGroups.activeTabGroup.viewColumn : undefined;
    publish();
    return state.mode;
  };
  /** VS Code left (part of) the mode by its own commands (fullScreen.ts `observed`, #36). */
  const follow = (seen: Observed) => {
    const next = observed(state, seen);
    if (next === state) return;
    state = next;
    if (state.mode === 'off') maximisedGroup = undefined;
    publish();
  };
  // A page in a Devvy tab measured whether the window fills the screen.
  AppHost.onWindowState = (full) => {
    const was = windowFull;
    windowFull = full;
    if (state.mode === 'off') return;
    follow({ window: { was, now: full }, zenFullScreen: vscode.workspace.getConfiguration('zenMode').get<boolean>('fullScreen', true) });
  };
  // Another editor group became active: VS Code restored the maximised group first.
  context.subscriptions.push(vscode.window.tabGroups.onDidChangeTabGroups(() => {
    const active = vscode.window.tabGroups.activeTabGroup.viewColumn;
    if (maximisedGroup !== undefined && active !== maximisedGroup) follow({ otherGroup: true });
  }));
  const mode = () => state.mode;
  /** Full screen from a tool's header: choose how, or leave it. */
  const choose = async () => {
    if (mode() !== 'off') return setMode('off');
    const pick = await vscode.window.showQuickPick(FULL_SCREEN_CHOICES, {
      title: 'Full screen', placeHolder: 'How should this Devvy tab fill the screen? "Exit full screen" in the tab or the status bar brings it back.',
    });
    return pick ? setMode(pick.mode) : mode();
  };
  cmd('devvy.toggleFullScreen', () => setMode(toggled(mode(), 'tab')));
  cmd('devvy.toggleWindowFullScreen', () => setMode(toggled(mode(), 'window')));
  cmd('devvy.toggleZenMode', () => setMode(toggled(mode(), 'zen')));
  // Off already: Zen Mode may still be on (entered from VS Code's own menu); leaving it is harmless when it is not.
  cmd('devvy.exitFullScreen', () => (mode() === 'off' ? vscode.commands.executeCommand(EXIT_ZEN).then(() => mode()) : setMode('off')));
  cmd('devvy.fullScreen', (m?: unknown) => (m === 'exit' ? setMode('off') : isMode(m) ? setMode(m) : choose()));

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
