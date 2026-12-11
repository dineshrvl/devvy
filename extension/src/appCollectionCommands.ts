/**
 * Commands on the app's Collections in the sidebar's Collections view (devvy.appCollections; appCollections.ts): open a saved
 * item, new collection, new folder, rename, delete, refresh, and save the Devvy tab in front to a
 * collection. Every change reaches the open Devvy views (their Collections pane) at once.
 */
import * as vscode from 'vscode';
import { slugForSavedTool, folderPath, type AppCollections, type AppCollectionsData } from './appCollections';
import type { AppCollectionNode, AppCollectionsTree } from './collectionsTree';
import { ToolPanel, targetFor } from './toolPanel';
import { StudioPanel } from './panel';
import type { AppHost } from './appHost';

/** A row of the view, or an id given to the command. */
type Arg = AppCollectionNode | string | undefined;

/** Where a new folder or saved tab goes. */
interface Place { collectionId: string; folderId: string | null }

const placeOf = (arg: Arg): Place | undefined => {
  if (!arg || typeof arg !== 'object') return undefined;
  if (arg.kind === 'appCollection') return { collectionId: arg.collection.id, folderId: null };
  if (arg.kind === 'appFolder') return { collectionId: arg.folder.collection_id, folderId: arg.folder.id };
  return undefined;
};

/** The tool tab a saved item's tool opens in, if this version has it (or it is one of the user's own tools). */
export function savedToolTarget(toolId: string) {
  if (!toolId || toolId.startsWith('@')) return undefined;
  const slug = slugForSavedTool(toolId);
  const target = targetFor(slug);
  return target ? { slug, target } : undefined;
}

type PlacePick = vscode.QuickPickItem & { place?: Place; create?: boolean };

/** Every collection and folder, for a quick pick. */
function placeItems(d: AppCollectionsData): PlacePick[] {
  const out: PlacePick[] = [];
  for (const c of [...d.collections].sort((a, b) => a.name.localeCompare(b.name))) {
    out.push({ label: `$(bookmark) ${c.name}`, place: { collectionId: c.id, folderId: null } });
    const folders = d.folders.filter((f) => f.collection_id === c.id)
      .map((f) => ({ f, path: folderPath(d, f.id) }))
      .sort((a, b) => a.path.join('/').localeCompare(b.path.join('/')));
    for (const { f, path } of folders) out.push({ label: `$(folder) ${path.join(' / ')}`, description: c.name, place: { collectionId: c.id, folderId: f.id } });
  }
  return out;
}

export function registerAppCollectionCommands(context: vscode.ExtensionContext, app: AppCollections, tree: AppCollectionsTree) {
  const cmd = (id: string, fn: (...args: any[]) => unknown) => context.subscriptions.push(vscode.commands.registerCommand(id, fn));
  const fail = (what: string) => (e: unknown) => { void vscode.window.showErrorMessage(`${what}: ${e instanceof Error ? e.message : String(e)}`); return undefined; };

  const openItem = (arg: Arg) => {
    const id = typeof arg === 'string' ? arg : arg?.kind === 'appItem' ? arg.item.id : undefined;
    if (!id) return undefined;
    let item;
    try { item = app.getItem(id); } catch { void vscode.window.showWarningMessage('This saved item is no longer in the collection.'); return undefined; }
    const t = savedToolTarget(item.tool_id);
    if (!t) { void vscode.window.showWarningMessage(`"${item.name}" was saved from ${item.tool_id}, which this version of Devvy cannot open.`); return undefined; }
    return ToolPanel.openSaved(context, t.slug, item)?.key;
  };
  cmd('devvy.openAppCollectionItem', openItem);

  const askName = (title: string, value = '', prompt?: string) => vscode.window.showInputBox({
    title, value, prompt, valueSelection: [0, value.length],
    validateInput: (v) => (v.trim() ? undefined : 'Enter a name'),
  });

  const newCollection = async (name?: unknown) => {
    const n = typeof name === 'string' ? name : await askName('New collection', '', 'A collection keeps saved tabs of any Devvy tool, in folders.');
    if (!n?.trim()) return undefined;
    return app.createCollection(n).then((c) => c.id, fail('Could not create the collection'));
  };
  cmd('devvy.newAppCollection', newCollection);

  /** The collection or folder to put something in: the row it was asked on, else one the user picks. */
  const pickPlace = async (arg: Arg, title: string, allowNew: boolean): Promise<Place | undefined> => {
    const given = placeOf(arg);
    if (given) return given;
    const items: PlacePick[] = placeItems(app.data());
    if (allowNew) items.push({ label: '$(add) New collection…', create: true, alwaysShow: true });
    if (!items.length) {
      void vscode.window.showInformationMessage('Create a collection first.', 'New Collection').then((a) => { if (a) void newCollection(); });
      return undefined;
    }
    const pick = await vscode.window.showQuickPick(items, { title, placeHolder: 'Choose a collection or folder', matchOnDescription: true });
    if (!pick) return undefined;
    if (pick.create) {
      const id = await newCollection();
      return typeof id === 'string' ? { collectionId: id, folderId: null } : undefined;
    }
    return pick.place;
  };

  cmd('devvy.newAppFolder', async (arg?: Arg, name?: unknown) => {
    const place = await pickPlace(arg, 'New folder in…', false);
    if (!place) return undefined;
    const n = typeof name === 'string' ? name : await askName('New folder');
    if (!n?.trim()) return undefined;
    return app.createFolder(place.collectionId, n, place.folderId).then((f) => f.id, fail('Could not create the folder'));
  });

  cmd('devvy.renameAppCollectionNode', async (arg?: Arg, name?: unknown) => {
    if (!arg || typeof arg !== 'object') return undefined;
    const r = arg.kind === 'appCollection' ? { kind: 'collection' as const, id: arg.collection.id, name: arg.collection.name }
      : arg.kind === 'appFolder' ? { kind: 'folder' as const, id: arg.folder.id, name: arg.folder.name }
      : arg.kind === 'appItem' ? { kind: 'item' as const, id: arg.item.id, name: arg.item.name } : undefined;
    if (!r) return undefined;
    const n = typeof name === 'string' ? name : await askName(`Rename ${r.kind === 'item' ? 'saved item' : r.kind}`, r.name);
    if (!n?.trim() || n.trim() === r.name) return undefined;
    return app.rename(r.kind, r.id, n).then(() => n.trim(), fail('Could not rename'));
  });

  cmd('devvy.deleteAppCollectionNode', async (arg?: Arg, confirmed?: unknown) => {
    if (!arg || typeof arg !== 'object') return undefined;
    const d = arg.kind === 'appCollection' ? { name: arg.collection.name, what: 'with its folders and saved items', run: () => app.deleteCollection(arg.collection.id) }
      : arg.kind === 'appFolder' ? { name: arg.folder.name, what: 'and everything in it', run: () => app.deleteFolder(arg.folder.id) }
      : arg.kind === 'appItem' ? { name: arg.item.name, what: '', run: () => app.deleteItem(arg.item.id) } : undefined;
    if (!d) return undefined;
    if (confirmed !== true) {
      const ok = await vscode.window.showWarningMessage(`Delete "${d.name}"${d.what ? ` ${d.what}` : ''}?`, { modal: true, detail: 'This cannot be undone. It is deleted in every Devvy tab and window.' }, 'Delete');
      if (ok !== 'Delete') return false;
    }
    return d.run().then(() => true, fail('Could not delete'));
  });

  cmd('devvy.refreshCollections', () => { tree.refresh(); });

  /** The Devvy tab in front (a tool tab, or Devvy Studio), else the only tool tab open. */
  const frontHost = (): { host: AppHost; tab?: ToolPanel } | undefined => {
    const tab = ToolPanel.active() ?? (ToolPanel.all().length === 1 && !StudioPanel.current ? ToolPanel.all()[0] : undefined);
    if (tab) return { host: tab.host, tab };
    if (StudioPanel.current?.panel.active) return { host: StudioPanel.current.host };
    return undefined;
  };

  cmd('devvy.saveTabToCollection', async (arg?: Arg, name?: unknown) => {
    const front = frontHost();
    if (!front) { void vscode.window.showInformationMessage('Open a Devvy tool tab first, then save it to a collection.'); return undefined; }
    const data = await front.host.tabData();
    if (!data) { void vscode.window.showWarningMessage('The Devvy tab did not answer. Try again once it has loaded.'); return undefined; }
    if (!data.tool_id) { void vscode.window.showInformationMessage(data.reason || 'This tab cannot be saved to a collection.'); return undefined; }
    const input = { tool_id: data.tool_id, tool_data: data.tool_data ?? {}, description: '' };
    // A tab opened from a saved item (or saved before) can update it in place.
    const savedId = front.tab?.savedItemId ?? data.savedItemId;
    let existing;
    try { existing = savedId ? app.getItem(savedId) : undefined; } catch { existing = undefined; }
    if (existing && !placeOf(arg) && typeof name !== 'string') {
      const pick = await vscode.window.showQuickPick([
        { label: `$(save) Update "${existing.name}"`, update: true },
        { label: '$(add) Save as a new item…', update: false },
      ], { title: 'Save tab to collection' });
      if (!pick) return undefined;
      if (pick.update) {
        const ex = existing;
        return app.updateItem(ex.id, { ...input, name: ex.name, collection_id: ex.collection_id, folder_id: ex.folder_id })
          .then((it) => { void vscode.window.showInformationMessage(`Updated "${it.name}"`); return it.id; }, fail('Could not save the tab'));
      }
    }
    const place = await pickPlace(arg, 'Save tab to collection', true);
    if (!place) return undefined;
    const n = typeof name === 'string' ? name : await askName('Name for the saved tab', data.name ?? '', data.note);
    if (!n?.trim()) return undefined;
    return app.createItem({ ...input, name: n, collection_id: place.collectionId, folder_id: place.folderId }).then((it) => {
      if (front.tab) front.tab.savedItemId = it.id;
      if (typeof name !== 'string') void vscode.window.showInformationMessage(`Saved "${it.name}"`);
      return it.id;
    }, fail('Could not save the tab'));
  });
}
