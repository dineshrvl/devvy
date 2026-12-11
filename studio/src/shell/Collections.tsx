import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { collectionsStore, onCollectionsChanged, type Collection, type CollectionsStore, type Folder, type LocalStore, type SavedItem } from '~/collections/store';
import { saveBlock, savedItemOf, screenForItem, shortcutNote, tabFromItem } from '~/collections/tabs';
import { openSaveDialog, SAVE_TAB_KEYS, saveTabAsNew, tabSaveName, updateSavedFromTab, useSaveDialog } from '~/collections/save';
import { findEntry } from '~/core/registry';
import { useStore } from '~/state/store';
import { Button, Empty, Icon, IconButton, TextInput } from '~/components/ui';
import { cn } from '~/lib/util';
import { seedLegacyTab } from '~/legacy/tabState';
import { seedScreenState } from '~/state/screenState';

interface Contents { folders: Folder[]; items: SavedItem[] }
/** Where a new folder or saved tab goes. */
interface Target { collectionId: string; folderId: string | null }
type Draft = (Target & { kind: 'folder' | 'save'; name: string }) | null;
/** A collection, folder or saved item whose name is being edited in place. */
type Renaming = { kind: 'collection' | 'folder' | 'item'; id: string; name: string } | null;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);

export function CollectionsPane() {
  const backendUp = useStore((s) => s.backendUp);
  const activeTab = useStore((s) => s.tabs.find((t) => t.id === s.activeTabId));

  /** Where collections are kept: the backend when it serves them, otherwise this device. */
  const [store, setStore] = useState<CollectionsStore | null>(null);
  const [persistent, setPersistent] = useState(true);
  const [collections, setCollections] = useState<Collection[] | null>(null);
  const [contents, setContents] = useState<Record<string, Contents>>({});
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [draft, setDraft] = useState<Draft>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<Renaming>(null);
  const openRef = useRef(open);
  openRef.current = open;

  const storeRef = useRef(store);
  storeRef.current = store;
  useEffect(() => {
    let stale = false;
    void collectionsStore.select(backendUp).then((s) => {
      if (stale || s === storeRef.current) return;
      // A different store holds different collections: start over rather than mix them.
      setCollections(null); setContents({}); setLoadError(null); setDraft(null); setConfirming(null);
      setStore(s);
    });
    return () => { stale = true; };
  }, [backendUp]);

  const need = () => { if (!store) throw new Error('Collections are still loading'); return store; };

  const loadContents = useCallback(async (collectionId: string) => {
    if (!store) return;
    const [folders, items] = await Promise.all([store.listFolders(collectionId), store.listItems(collectionId)]);
    setContents((c) => ({ ...c, [collectionId]: { folders, items } }));
  }, [store]);

  const refresh = useCallback(async () => {
    if (!store) return;
    setBusy(true);
    try {
      const list = await store.listCollections();
      setCollections(list);
      setPersistent(store.kind !== 'local' || (store as LocalStore).persistent);
      setLoadError(null);
      const still = list.filter((c) => openRef.current.has(c.id));
      await Promise.all(still.map((c) => loadContents(c.id).catch(() => undefined)));
    } catch (e) {
      setLoadError(message(e));
    } finally {
      setBusy(false);
    }
  }, [store, loadContents]);

  useEffect(() => { void refresh(); }, [refresh]);
  // Changes made elsewhere (another editor tab, the editor's sidebar).
  useEffect(() => onCollectionsChanged(() => { void refresh(); }), [refresh]);

  // "Show in Collections" after a save: open the collection and folder it went to.
  const reveal = useSaveDialog((s) => s.reveal);
  useEffect(() => { if (reveal && store) expand(reveal.collectionId, reveal.folderId); }, [reveal?.n, store]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Runs a change against the store and reports a failure as a toast, not a crash. */
  const act = async (what: string, fn: () => Promise<void>) => {
    try { await fn(); } catch (e) { toast.error(`${what}: ${message(e)}`); }
  };

  const toggle = (id: string, collectionId?: string) => {
    const next = new Set(open);
    if (next.has(id)) next.delete(id);
    else {
      next.add(id);
      if (!collectionId) void act('Could not load collection', () => loadContents(id));
    }
    setOpen(next);
  };
  /** Opens a collection (and a folder in it), loading the collection's contents if they were never loaded. */
  const expand = (collectionId: string, folderId?: string | null) => {
    setOpen((o) => { const n = new Set(o); n.add(collectionId); if (folderId) n.add(folderId); return n; });
    if (!contents[collectionId]) void act('Could not load collection', () => loadContents(collectionId));
  };

  const createCollection = () => act('Could not create collection', async () => {
    const name = newName.trim();
    if (!name) return;
    const made = await need().createCollection({ name, description: '' });
    setNewName(''); setCreating(false);
    await refresh();
    if (made?.id) { expand(made.id); setContents((c) => ({ ...c, [made.id]: c[made.id] ?? { folders: [], items: [] } })); }
    toast.success('Collection created');
  });

  const deleteCollection = (c: Collection) => act('Could not delete collection', async () => {
    await need().deleteCollection(c.id);
    setConfirming(null);
    setContents(({ [c.id]: _gone, ...rest }) => rest);
    await refresh();
    toast.success(`Deleted "${c.name}"`);
  });

  const deleteFolder = (f: Folder) => act('Could not delete folder', async () => {
    await need().deleteFolder(f.id);
    setConfirming(null);
    await loadContents(f.collection_id);
    toast.success(`Deleted "${f.name}"`);
  });

  const deleteItem = (it: SavedItem) => act('Could not delete item', async () => {
    await need().deleteItem(it.id);
    setConfirming(null);
    await loadContents(it.collection_id);
    toast.success(`Deleted "${it.name}"`);
  });

  const submitRename = (r: NonNullable<Renaming>, collectionId: string) => act('Could not rename', async () => {
    const name = r.name.trim();
    if (!name) return;
    const st = need();
    if (r.kind === 'collection') { await st.renameCollection(r.id, name); await refresh(); }
    else if (r.kind === 'folder') { await st.renameFolder(r.id, name); await loadContents(collectionId); }
    else {
      // Read the item itself so its saved contents are written back unchanged.
      const it = await st.getItem(r.id);
      await st.updateItem(it.id, { name, description: it.description ?? '', tool_id: it.tool_id, tool_data: it.tool_data ?? {}, collection_id: it.collection_id, folder_id: it.folder_id });
      await loadContents(collectionId);
    }
    setRenaming(null);
  });

  const submitDraft = () => act(draft?.kind === 'save' ? 'Could not save tab' : 'Could not create folder', async () => {
    if (!draft) return;
    const name = draft.name.trim();
    if (!name) return;
    if (draft.kind === 'folder') {
      await need().createFolder({ collection_id: draft.collectionId, name, parent_folder_id: draft.folderId });
      toast.success('Folder created');
    } else {
      const st = useStore.getState();
      if (!st.activeTabId) throw new Error('Open a tab first');
      await saveTabAsNew(need(), st.activeTabId, name, { collectionId: draft.collectionId, folderId: draft.folderId });
      toast.success(`Saved "${name}"`);
    }
    expand(draft.collectionId, draft.folderId);
    setDraft(null);
    await loadContents(draft.collectionId);
  });

  const updateItem = (it: SavedItem, tabId: string) => act('Could not update item', async () => {
    await updateSavedFromTab(need(), tabId, it.id);
    await loadContents(it.collection_id);
    toast.success(`Updated "${it.name}"`);
  });

  const openItem = (it: SavedItem) => act('Could not open item', async () => {
    const st = useStore.getState();
    const already = st.tabs.find((t) => savedItemOf(t.id) === it.id);
    if (already) { st.activate(already.id); return; }
    const screen = screenForItem(it.tool_id);
    if (!screen || !findEntry(screen)) {
      toast.error(`"${it.name}" was saved from ${it.tool_id}, which this version cannot open yet.`);
      return;
    }
    // The list can be stale: read the item itself so the tab starts from what is stored now.
    const full = await need().getItem(it.id);
    st.openEntry(screen, { newTab: true });
    const tabId = useStore.getState().activeTabId;
    if (!tabId) return;
    const made = tabFromItem(full, tabId);
    if (!made) return;
    if (made.legacy) seedLegacyTab(made.legacy);
    if (made.screen) seedScreenState(tabId, made.screen);
    const { id: _same, ...rest } = made.tab;
    useStore.setState({ tabs: useStore.getState().tabs.map((t) => (t.id === tabId ? { ...t, ...rest } : t)) });
  });

  if (!store) return <div className="p-4 text-xs text-fg-subtle">Loading…</div>;
  const where = store.kind === 'editor' ? { icon: 'HardDrive', text: 'Saved in the Devvy data folder, shared with the VS Code sidebar' }
    : store.kind === 'backend' ? { icon: 'Server', text: 'Saved in the Devvy backend' }
    : persistent ? { icon: 'HardDrive', text: 'Saved on this device' }
    : { icon: 'TriangleAlert', text: 'This browser blocks storage: collections last until you close the app' };

  const blocked = activeTab ? saveBlock(activeTab.toolId) : undefined;
  const savable = !!activeTab && !blocked;
  const activeName = activeTab ? tabSaveName(activeTab) : '';
  const activeNote = activeTab && savable ? shortcutNote(activeTab.toolId) : undefined;
  const activeSavedItem = activeTab && savable ? savedItemOf(activeTab.id) : undefined;
  const saveHint = !activeTab ? 'Open a tab to save it here'
    : savable ? `Save "${activeName}" here${activeNote ? ' (a shortcut: its contents are not kept)' : ''}`
    : blocked!;

  const draftRow = (t: Target) => draft && draft.collectionId === t.collectionId && draft.folderId === t.folderId && (
    <form className="flex items-center gap-1 py-1 pl-2 pr-1" onSubmit={(e) => { e.preventDefault(); void submitDraft(); }}>
      <Icon name={draft.kind === 'folder' ? 'FolderPlus' : 'BookmarkPlus'} size={13} className="shrink-0 text-fg-subtle" />
      <TextInput autoFocus value={draft.name} placeholder={draft.kind === 'folder' ? 'Folder name' : 'Name for the saved tab'}
        aria-label={draft.kind === 'folder' ? 'Folder name' : 'Saved item name'} className="h-6"
        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        onKeyDown={(e) => { if (e.key === 'Escape') setDraft(null); }} />
      <Button type="submit" variant="primary" className="h-6 px-2" disabled={!draft.name.trim()}>{draft.kind === 'folder' ? 'Add' : 'Save'}</Button>
      <IconButton label="Cancel" icon="X" size={13} className="h-6 w-6" onClick={() => setDraft(null)} />
    </form>
  );

  /** The name field that takes the place of a row while it is renamed. */
  const renameRow = (kind: NonNullable<Renaming>['kind'], id: string, collectionId: string) => renaming && renaming.kind === kind && renaming.id === id && (
    <form className="flex h-7 items-center gap-1 pl-1 pr-1" onSubmit={(e) => { e.preventDefault(); void submitRename(renaming, collectionId); }}>
      <TextInput autoFocus value={renaming.name} aria-label={`New ${kind === 'item' ? 'saved item' : kind} name`} className="h-6"
        onChange={(e) => setRenaming({ ...renaming, name: e.target.value })}
        onKeyDown={(e) => { if (e.key === 'Escape') setRenaming(null); }} />
      <Button type="submit" variant="primary" className="h-6 px-2" disabled={!renaming.name.trim()}>Rename</Button>
      <IconButton label="Cancel" icon="X" size={13} className="h-6 w-6" onClick={() => setRenaming(null)} />
    </form>
  );
  const renameButton = (kind: NonNullable<Renaming>['kind'], id: string, name: string) => (
    <IconButton label={`Rename ${kind === 'item' ? 'saved item' : kind}`} icon="Pencil" size={13} className="h-6 w-6" onClick={() => { setConfirming(null); setRenaming({ kind, id, name }); }} />
  );

  const confirmRow = (id: string, label: string, onYes: () => void) => confirming === id && (
    <div className="mb-1 ml-2 mr-1 flex items-center gap-1 rounded-md border border-danger/30 bg-danger/5 px-2 py-1 text-2xs text-fg-muted">
      <span className="min-w-0 flex-1">{label}</span>
      <Button variant="danger" className="h-6 px-2" onClick={onYes}>Delete</Button>
      <Button variant="ghost" className="h-6 px-2" onClick={() => setConfirming(null)}>Cancel</Button>
    </div>
  );

  const rowActions = (t: Target, deleteId: string, deleteLabel: string, rename: ReactNode) => (
    <span className="hidden shrink-0 items-center group-focus-within:flex group-hover:flex [@media(hover:none)]:flex">
      {rename}
      <IconButton label={saveHint} icon="BookmarkPlus" size={13} className="h-6 w-6" disabled={!savable}
        onClick={() => { expand(t.collectionId, t.folderId); setDraft({ ...t, kind: 'save', name: activeName }); }} />
      <IconButton label="New folder" icon="FolderPlus" size={13} className="h-6 w-6"
        onClick={() => { expand(t.collectionId, t.folderId); setDraft({ ...t, kind: 'folder', name: '' }); }} />
      <IconButton label={deleteLabel} icon="Trash2" size={13} className="h-6 w-6 hover:!text-danger" onClick={() => setConfirming(deleteId)} />
    </span>
  );

  const renderItem = (it: SavedItem) => {
    const screen = screenForItem(it.tool_id);
    const tool = screen ? findEntry(screen)?.tool : undefined;
    const isOpenHere = !!activeSavedItem && activeSavedItem === it.id;
    return (
      <div key={it.id}>
        {renameRow('item', it.id, it.collection_id) || <div className={cn('group flex h-7 items-center rounded-md pl-2 pr-1 text-xs transition-colors',
          isOpenHere ? 'bg-accent/10 text-fg' : 'text-fg-muted hover:bg-raised hover:text-fg', !tool && 'opacity-60')}>
          <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => void openItem(it)}
            title={tool ? `Open in ${tool.name}` : `Saved from ${it.tool_id}, which is not available in this version`}>
            <Icon name={tool?.icon ?? 'FileQuestion'} size={13} className="shrink-0 text-fg-subtle" />
            <span className="truncate">{it.name}</span>
            {tool && <span className="truncate text-2xs text-fg-subtle">{tool.name}</span>}
          </button>
          <span className="hidden shrink-0 items-center group-focus-within:flex group-hover:flex [@media(hover:none)]:flex">
            {isOpenHere && activeTab && <IconButton label="Update with the tab's current contents" icon="Save" size={13} className="h-6 w-6"
              onClick={() => void updateItem(it, activeTab.id)} />}
            {renameButton('item', it.id, it.name)}
            <IconButton label="Delete saved item" icon="Trash2" size={13} className="h-6 w-6 hover:!text-danger" onClick={() => setConfirming(it.id)} />
          </span>
        </div>}
        {confirmRow(it.id, `Delete "${it.name}"?`, () => void deleteItem(it))}
      </div>
    );
  };

  const renderLevel = (c: Collection, data: Contents, parent: string | null, seen: Set<string>): ReactNode => {
    const folders = data.folders.filter((f) => (f.parent_folder_id ?? null) === parent && !seen.has(f.id)).sort(byName);
    const known = new Set(data.folders.map((f) => f.id));
    // Items whose folder no longer exists are shown at the top level rather than lost.
    const items = data.items.filter((i) => (parent === null ? !i.folder_id || !known.has(i.folder_id) : i.folder_id === parent)).sort(byName);
    return (
      <>
        {draftRow({ collectionId: c.id, folderId: parent })}
        {folders.map((f) => {
          const isOpen = open.has(f.id);
          return (
            <div key={f.id}>
              {renameRow('folder', f.id, c.id) || <div className="group flex h-7 items-center rounded-md pl-1 pr-1 text-xs text-fg-muted transition-colors hover:bg-raised hover:text-fg">
                <button type="button" aria-expanded={isOpen} className="flex min-w-0 flex-1 items-center gap-1.5 text-left" onClick={() => toggle(f.id, c.id)}>
                  <Icon name="ChevronRight" size={12} className={cn('shrink-0 text-fg-subtle transition-transform', isOpen && 'rotate-90')} />
                  <Icon name={isOpen ? 'FolderOpen' : 'Folder'} size={13} className="shrink-0 text-fg-subtle" />
                  <span className="truncate">{f.name}</span>
                </button>
                {rowActions({ collectionId: c.id, folderId: f.id }, f.id, 'Delete folder', renameButton('folder', f.id, f.name))}
              </div>}
              {confirmRow(f.id, `Delete "${f.name}" and everything in it?`, () => void deleteFolder(f))}
              {isOpen && <div className="mb-1 ml-[11px] border-l border-line pl-1">{renderLevel(c, data, f.id, new Set(seen).add(f.id))}</div>}
            </div>
          );
        })}
        {items.map(renderItem)}
        {!folders.length && !items.length && !(draft && draft.collectionId === c.id && draft.folderId === parent)
          && <div className="px-2 py-1 text-2xs text-fg-subtle">{parent === null ? 'Nothing saved here yet.' : 'Empty folder.'}</div>}
      </>
    );
  };

  return (
    <>
      <div className="flex items-center gap-1 p-2">
        {creating ? (
          <form className="flex min-w-0 flex-1 items-center gap-1" onSubmit={(e) => { e.preventDefault(); void createCollection(); }}>
            <TextInput autoFocus value={newName} placeholder="Collection name" aria-label="Collection name"
              onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setCreating(false); setNewName(''); } }} />
            <Button type="submit" variant="primary" disabled={!newName.trim()}>Create</Button>
            <IconButton label="Cancel" icon="X" onClick={() => { setCreating(false); setNewName(''); }} />
          </form>
        ) : (
          <>
            <Button className="min-w-0 flex-1 justify-start" onClick={() => setCreating(true)}><Icon name="Plus" size={13} />New collection</Button>
            <IconButton label={savable ? `Save the current tab to a collection…` : saveHint} keys={savable ? SAVE_TAB_KEYS : undefined} icon="BookmarkPlus" disabled={!savable}
              data-testid="collections-save-tab" onClick={() => { openSaveDialog(); }} />
            <IconButton label="Refresh" icon="RefreshCw" disabled={busy} className={busy ? '[&_svg]:animate-spin' : ''} onClick={() => void refresh()} />
          </>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-2 pb-3 scroll-thin">
        {loadError && !collections ? (
          <Empty icon="TriangleAlert" title="Could not load collections" hint={loadError}>
            <Button className="mt-2" onClick={() => void refresh()}>Try again</Button>
          </Empty>
        ) : !collections ? (
          <div className="p-2 text-xs text-fg-subtle">Loading…</div>
        ) : !collections.length ? (
          <Empty icon="Bookmark" title="No collections yet"
            hint={<>To keep a tab and reopen it later, right-click it and choose <b>Save to collection…</b>, click the bookmark in the tool's header, or press {SAVE_TAB_KEYS}. A collection is made for you.</>}>
            {savable && <Button className="mt-2" variant="primary" onClick={() => { openSaveDialog(); }}><Icon name="BookmarkPlus" size={13} />Save "{activeName}"…</Button>}
          </Empty>
        ) : [...collections].sort(byName).map((c) => {
          const isOpen = open.has(c.id);
          const data = contents[c.id];
          return (
            <div key={c.id} className="mb-0.5">
              {renameRow('collection', c.id, c.id) || <div className="group flex h-8 items-center rounded-md pl-1.5 pr-1 text-xs font-medium text-fg hover:bg-raised">
                <button type="button" aria-expanded={isOpen} className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => toggle(c.id)} title={c.description || c.name}>
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-accent/10 text-accent"><Icon name="Bookmark" size={12} strokeWidth={2} /></span>
                  <span className="truncate">{c.name}</span>
                </button>
                {rowActions({ collectionId: c.id, folderId: null }, c.id, 'Delete collection', renameButton('collection', c.id, c.name))}
                {data && <span className="ml-1 font-mono text-[10px] font-normal text-fg-subtle group-focus-within:hidden group-hover:hidden [@media(hover:none)]:hidden">{data.items.length}</span>}
                <Icon name="ChevronRight" size={13} className={cn('ml-1 shrink-0 text-fg-subtle transition-transform', isOpen && 'rotate-90')} />
              </div>}
              {confirmRow(c.id, `Delete "${c.name}" with its folders and saved items?`, () => void deleteCollection(c))}
              {isOpen && (
                <div className="mb-1.5 ml-[13px] border-l border-line pl-1">
                  {data ? renderLevel(c, data, null, new Set()) : <div className="px-2 py-1 text-2xs text-fg-subtle">Loading…</div>}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-1.5 border-t border-line px-3 py-1.5 text-2xs text-fg-subtle" data-testid="collections-where">
        <Icon name={where.icon} size={11} className="shrink-0" />
        <span className="truncate">{where.text}</span>
      </div>
    </>
  );
}
