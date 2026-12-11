/**
 * "Save to collection…": saves a tab (the active one, or the one right-clicked) to a collection and
 * folder the user picks, the places saved to last first. A tab already saved can update that item
 * or be saved as a new one. With no collection yet, one is named and made here.
 *
 * A tab of a screen that keeps its state to itself saves as a shortcut that opens the tool again; the
 * dialog says so (collections/tabs.ts `shortcutNote`).
 *
 * Opened through collections/save.ts `openSaveDialog`; loaded only when first opened (a lazy chunk).
 */
import { useEffect, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { toast } from 'sonner';
import { Button, Icon, IconButton, Segmented, TextInput } from '~/components/ui';
import { cn } from '~/lib/util';
import { useStore } from '~/state/store';
import { isSingleToolView } from '~/platform/host';
import { collectionsStore, type Collection, type CollectionsStore, type Folder, type SavedItem } from '~/collections/store';
import { saveBlock, savedItemOf, shortcutNote } from '~/collections/tabs';
import { recentPlaces, saveTabAsNew, showInCollections, tabSaveName, updateSavedFromTab, useSaveDialog, type SavePlace } from '~/collections/save';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);
const keyOf = (p: SavePlace) => `${p.collectionId}/${p.folderId ?? ''}`;

interface Row extends SavePlace { label: string; path: string; depth: number }

/** Every collection and the folders in it, as rows of a tree. */
function treeRows(collections: Collection[], folders: Record<string, Folder[]>): Row[] {
  const out: Row[] = [];
  for (const c of [...collections].sort(byName)) {
    out.push({ collectionId: c.id, folderId: null, label: c.name, path: c.name, depth: 0 });
    const all = folders[c.id] ?? [];
    const walk = (parent: string | null, depth: number, path: string, seen: Set<string>) => {
      for (const f of all.filter((x) => (x.parent_folder_id ?? null) === parent && !seen.has(x.id)).sort(byName)) {
        const p = `${path} › ${f.name}`;
        out.push({ collectionId: c.id, folderId: f.id, label: f.name, path: p, depth });
        walk(f.id, depth + 1, p, new Set(seen).add(f.id));
      }
    };
    walk(null, 1, c.name, new Set());
  }
  return out;
}

export default function SaveToCollectionDialog() {
  const tabId = useSaveDialog((s) => s.tabId);
  const close = useSaveDialog((s) => s.close);
  const tab = useStore((s) => (tabId ? s.tabs.find((t) => t.id === tabId) : undefined));
  const backendUp = useStore((s) => s.backendUp);

  const [store, setStore] = useState<CollectionsStore | null>(null);
  const [collections, setCollections] = useState<Collection[] | null>(null);
  const [folders, setFolders] = useState<Record<string, Folder[]>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [existing, setExisting] = useState<SavedItem | null>(null);
  const [mode, setMode] = useState<'update' | 'new'>('new');
  const [name, setName] = useState('');
  const [place, setPlace] = useState<SavePlace | null>(null);
  const [newCollection, setNewCollection] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // A fresh start for each tab the dialog is opened for.
  useEffect(() => {
    setCollections(null); setFolders({}); setLoadError(null); setExisting(null); setMode('new'); setPlace(null); setNewCollection(null);
    const t = tabId ? useStore.getState().tabs.find((x) => x.id === tabId) : undefined;
    setName(t ? tabSaveName(t) : '');
  }, [tabId]);

  useEffect(() => {
    if (!tabId) return;
    let stale = false;
    void collectionsStore.select(backendUp).then((s) => { if (!stale && s) setStore(s); });
    return () => { stale = true; };
  }, [tabId, backendUp]);

  useEffect(() => {
    if (!tabId || !store) return;
    let stale = false;
    void (async () => {
      try {
        const list = await store.listCollections();
        const fs = Object.fromEntries(await Promise.all(list.map(async (c) => [c.id, await store.listFolders(c.id).catch(() => [])] as const)));
        if (stale) return;
        setCollections(list); setFolders(fs); setLoadError(null);
        if (!list.length) setNewCollection((n) => n ?? 'My collection');
        // The item this tab was opened from (or saved as) earlier, if it is still there.
        const savedId = savedItemOf(tabId);
        const it = savedId ? await store.getItem(savedId).catch(() => null) : null;
        if (stale) return;
        setExisting(it);
        if (it) setMode('update');
        const ids = new Set(list.map((c) => c.id));
        const folderIds = new Set(Object.values(fs).flat().map((f) => f.id));
        const fits = (p: SavePlace) => ids.has(p.collectionId) && (!p.folderId || folderIds.has(p.folderId));
        const first = (it && fits({ collectionId: it.collection_id, folderId: it.folder_id }) ? { collectionId: it.collection_id, folderId: it.folder_id } : undefined)
          ?? recentPlaces().find(fits)
          ?? (list.length ? { collectionId: [...list].sort(byName)[0].id, folderId: null } : null);
        setPlace((p) => p ?? first);
      } catch (e) {
        if (!stale) setLoadError(message(e));
      }
    })();
    return () => { stale = true; };
  }, [tabId, store]);

  const rows = useMemo(() => (collections ? treeRows(collections, folders) : []), [collections, folders]);
  const recent = useMemo(() => {
    const known = new Map(rows.map((r) => [keyOf(r), r]));
    return recentPlaces().map((p) => known.get(keyOf(p))).filter((r): r is Row => !!r).slice(0, 3);
  }, [rows]);

  if (!tabId) return null;
  const blocked = tab ? saveBlock(tab.toolId) : 'The tab was closed.';
  const note = tab && !blocked ? shortcutNote(tab.toolId) : undefined;
  const updating = mode === 'update' && !!existing;
  const making = newCollection !== null;
  const ready = !blocked && !!store && !!collections && (updating || (!!name.trim() && (making ? !!newCollection.trim() : !!place)));

  const save = async () => {
    if (!ready || !store || !tab || busy) return;
    setBusy(true);
    try {
      if (updating) {
        const it = await updateSavedFromTab(store, tab.id, existing!.id);
        done(`Updated "${it.name}"`, { collectionId: it.collection_id, folderId: it.folder_id }, it.id);
        return;
      }
      let target = place;
      if (making) {
        const c = await store.createCollection({ name: newCollection.trim(), description: '' });
        target = { collectionId: c.id, folderId: null };
      }
      const it = await saveTabAsNew(store, tab.id, name, target!);
      done(`Saved "${it.name}"`, target!, it.id);
    } catch (e) {
      toast.error(`Could not save the tab: ${message(e)}`);
    } finally {
      setBusy(false);
    }
  };
  const done = (text: string, where: SavePlace, itemId: string) => {
    close();
    // One tool in an editor tab has no Collections pane: the editor's Collections view shows it.
    toast.success(text, isSingleToolView() ? undefined : { action: { label: 'Show in Collections', onClick: () => showInCollections(where, itemId) }, duration: 5000 });
  };

  const placeRow = (r: Row, group: string) => {
    const on = !making && !!place && keyOf(place) === keyOf(r);
    return (
      <button key={`${group}:${keyOf(r)}`} type="button" role="radio" aria-checked={on} onClick={() => { setNewCollection(null); setPlace(r); }}
        title={r.path}
        className={cn('flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left text-xs transition-colors',
          on ? 'bg-accent/10 text-fg' : 'text-fg-muted hover:bg-raised hover:text-fg')}
        style={{ paddingLeft: 8 + (group === 'all' ? r.depth * 14 : 0) }}>
        <Icon name={r.folderId ? 'Folder' : 'Bookmark'} size={13} className={cn('shrink-0', on ? 'text-accent' : 'text-fg-subtle')} />
        <span className="truncate">{group === 'recent' ? r.path : r.label}</span>
        {on && <Icon name="Check" size={13} className="ml-auto shrink-0 text-accent" />}
      </button>
    );
  };

  return (
    <Dialog.Root open onOpenChange={(v) => { if (!v) close(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/40 animate-in fade-in-0" />
        <Dialog.Content aria-describedby={undefined} data-testid="save-to-collection"
          className="fixed left-1/2 top-1/2 z-[81] flex max-h-[85vh] w-[min(440px,94vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-panel shadow-pop animate-in fade-in-0 zoom-in-95">
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-line pl-4 pr-2">
            <Dialog.Title className="truncate text-[13px] font-semibold">Save to collection</Dialog.Title>
            <Dialog.Close asChild><IconButton label="Close" icon="X" /></Dialog.Close>
          </div>
          <form className="flex min-h-0 flex-col" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            <div className="min-h-0 space-y-3 overflow-auto p-4 scroll-thin">
              {blocked ? (
                <p role="alert" className="text-xs text-fg-muted">{blocked}</p>
              ) : (<>
                {note && (
                  <div data-testid="save-shortcut-note" className="flex items-start gap-2 rounded-md border border-line bg-raised p-2 text-xs text-fg-muted">
                    <Icon name="Info" size={13} className="mt-px shrink-0 text-accent" /><span>{note}</span>
                  </div>
                )}
                {existing && (
                  <Segmented value={mode} onChange={setMode} as="radio" aria-label="Update or save as new"
                    items={[{ value: 'update', label: 'Update saved item' }, { value: 'new', label: 'Save as new' }]} />
                )}
                {updating ? (
                  <p className="text-xs text-fg-muted">Writes this tab over <span className="font-medium text-fg">{existing!.name}</span>{(() => {
                    const r = rows.find((x) => x.collectionId === existing!.collection_id && x.folderId === existing!.folder_id);
                    return r ? <> in {r.path}</> : null;
                  })()}.</p>
                ) : (<>
                  <label className="block space-y-1">
                    <span className="text-2xs font-medium text-fg-muted">Name</span>
                    <TextInput autoFocus value={name} aria-label="Saved item name" onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} />
                  </label>
                  <div className="space-y-1">
                    <span className="text-2xs font-medium text-fg-muted">Save in</span>
                    {loadError ? <p role="alert" className="text-xs text-danger">Could not load collections: {loadError}</p>
                      : !collections ? <p className="text-xs text-fg-subtle">Loading…</p>
                      : (
                        <div role="radiogroup" aria-label="Collection or folder" className="max-h-[38vh] overflow-auto rounded-md border border-line p-1 scroll-thin">
                          {recent.length > 0 && rows.length > 1 && (<>
                            <div className="eyebrow px-2 pb-0.5 pt-1">Recent</div>
                            {recent.map((r) => placeRow(r, 'recent'))}
                            <div className="eyebrow px-2 pb-0.5 pt-2">All collections</div>
                          </>)}
                          {rows.map((r) => placeRow(r, 'all'))}
                          {making ? (
                            <div className="flex items-center gap-1 px-1 py-1">
                              <Icon name="Plus" size={13} className="shrink-0 text-fg-subtle" />
                              <TextInput value={newCollection} aria-label="New collection name" placeholder="New collection name" className="h-7"
                                autoFocus={!!collections.length} onChange={(e) => setNewCollection(e.target.value)} />
                              {collections.length > 0 && <IconButton label="Cancel new collection" icon="X" size={13} onClick={() => setNewCollection(null)} />}
                            </div>
                          ) : (
                            <button type="button" onClick={() => setNewCollection('')}
                              className="flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-left text-xs text-fg-muted hover:bg-raised hover:text-fg">
                              <Icon name="Plus" size={13} className="shrink-0 text-fg-subtle" />New collection
                            </button>
                          )}
                        </div>
                      )}
                    {collections && !collections.length && <p className="text-2xs text-fg-subtle">No collections yet: this one is made when you save.</p>}
                  </div>
                </>)}
              </>)}
            </div>
            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line px-4 py-2.5">
              <Button type="button" variant="ghost" onClick={close}>Cancel</Button>
              {!blocked && <Button type="submit" variant="primary" disabled={!ready || busy}>{updating ? 'Update' : 'Save'}</Button>}
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
