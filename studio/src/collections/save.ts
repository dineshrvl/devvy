/**
 * Saving a tab to a collection, from wherever it is asked: the "Save to collection…" dialog (the tab's
 * context menu, the tool header, the command palette, Alt+S) and the Collections pane's own row
 * actions. Both write through these, so a tab saved either way is remembered the same way (`markSaved`)
 * and every open Collections pane refreshes.
 *
 * The dialog itself (shell/SaveToCollection.tsx) is a lazy chunk; this file and its small store are
 * all the app's main chunk carries.
 */
import { create } from 'zustand';
import { findEntry } from '~/core/registry';
import { useStore, type Tab } from '~/state/store';
import { collectionsChanged, type CollectionsStore, type SavedItem } from './store';
import { markSaved, saveBlock, tabSaveData } from './tabs';

/** A collection, and a folder in it (null: the collection's top level). */
export interface SavePlace { collectionId: string; folderId: string | null }

/** The name a tab is saved under unless the user types another. */
export function tabSaveName(tab: Tab): string {
  return tab.title ?? findEntry(tab.entry ?? tab.toolId)?.name ?? findEntry(tab.toolId)?.tool.name ?? tab.toolId;
}

const tabById = (tabId: string) => useStore.getState().tabs.find((t) => t.id === tabId);

/** What the tab saves, or an error saying why it cannot be saved. */
function dataOf(tabId: string) {
  const tab = tabById(tabId);
  if (!tab) throw new Error('The tab was closed');
  const data = tabSaveData(tab);
  if (!data) throw new Error(saveBlock(tab.toolId) ?? 'This tab cannot be saved to a collection');
  return { tab, data };
}

/** Saves the tab as a new item in `place`, and remembers that the tab is that item now. */
export async function saveTabAsNew(store: CollectionsStore, tabId: string, name: string, place: SavePlace): Promise<SavedItem> {
  const { tab, data } = dataOf(tabId);
  const made = await store.createItem({ name: name.trim(), description: '', ...data, collection_id: place.collectionId, folder_id: place.folderId });
  if (made?.id) markSaved(tab.id, made.id);
  rememberPlace(place);
  collectionsChanged();
  return made;
}

/** Writes the tab's current contents over a saved item, keeping its name and place. */
export async function updateSavedFromTab(store: CollectionsStore, tabId: string, itemId: string): Promise<SavedItem> {
  const { tab, data } = dataOf(tabId);
  // Read the item itself: the name and place it has now are kept.
  const it = await store.getItem(itemId);
  const saved = await store.updateItem(it.id, { name: it.name, description: it.description ?? '', ...data, collection_id: it.collection_id, folder_id: it.folder_id });
  markSaved(tab.id, it.id);
  rememberPlace({ collectionId: it.collection_id, folderId: it.folder_id });
  collectionsChanged();
  return saved ?? it;
}

/* ------------------------------------------------------------ recent places ------------------------------------------------------------ */

const RECENT_KEY = 'devvy:collections:recentPlaces';
const placeKey = (p: SavePlace) => `${p.collectionId}/${p.folderId ?? ''}`;

/** The places saved to last, most recent first. */
export function recentPlaces(): SavePlace[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((p) => p && typeof p.collectionId === 'string').map((p) => ({ collectionId: p.collectionId, folderId: typeof p.folderId === 'string' ? p.folderId : null })) : [];
  } catch { return []; }
}
function rememberPlace(p: SavePlace) {
  const list = [p, ...recentPlaces().filter((x) => placeKey(x) !== placeKey(p))].slice(0, 8);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* storage blocked */ }
}

/* --------------------------------------------------------------- dialog ---------------------------------------------------------------- */

interface SaveDialogState {
  /** The tab the dialog is saving; null while it is closed. */
  tabId: string | null;
  /** A place the Collections pane should open and show (after "Show in Collections"). */
  reveal: (SavePlace & { itemId?: string; n: number }) | null;
  close(): void;
}
export const useSaveDialog = create<SaveDialogState>((set) => ({
  tabId: null,
  reveal: null,
  close: () => set({ tabId: null }),
}));

/** Opens "Save to collection…" for a tab (the active one when not given). False when there is no tab to save. */
export function openSaveDialog(tabId?: string): boolean {
  const st = useStore.getState();
  // One tool in an editor tab may have no active tab set: its only tab is the one on screen.
  const id = tabId ?? st.activeTabId ?? (st.tabs.length === 1 ? st.tabs[0].id : undefined);
  if (!id || !st.tabs.some((t) => t.id === id)) return false;
  useSaveDialog.setState({ tabId: id });
  return true;
}

/** Shows a place in the Collections pane: opens the pane, and the collection and folder in it. */
export function showInCollections(place: SavePlace, itemId?: string): void {
  useStore.getState().set({ pane: 'collections', sidebarOpen: true });
  useSaveDialog.setState((s) => ({ reveal: { ...place, itemId, n: (s.reveal?.n ?? 0) + 1 } }));
}

const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const typesText = (t: EventTarget | null) => t instanceof Element && !!t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], .monaco-editor');

/** The key, as menus and tooltips show it. */
export const SAVE_TAB_KEYS = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌥S' : 'Alt+S';

/**
 * Alt+S (Option+S on a Mac): the key that opens "Save to collection…". Ctrl/Cmd+S and Ctrl/Cmd+Shift+S
 * stay with the screens that save files with them. On a Mac, Option+S types "ß" in a text field, so
 * there it works outside text fields only. A key a screen already used for itself is left alone.
 */
export function isSaveTabKey(e: Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'code' | 'key' | 'target' | 'defaultPrevented'>, mac = isMac()): boolean {
  if (e.defaultPrevented || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false;
  if (e.code !== 'KeyS' && e.key.toLowerCase() !== 's') return false;
  return !(mac && typesText(e.target));
}
