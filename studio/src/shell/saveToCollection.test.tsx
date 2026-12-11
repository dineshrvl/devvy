/**
 * "Save to collection…": the dialog (new collection when there is none, a folder picked, update or
 * save as new, the shortcut note for a screen that keeps its state to itself), and the places it opens
 * from: the tab's right-click menu, the tool header, the command palette, the Collections pane and Alt+S.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { useStore, type Tab } from '~/state/store';
import { allTools } from '~/core/registry';
import { createLocalStore, memoryBackend, type CollectionsStore } from '~/collections/store';
import { isSaveTabKey, openSaveDialog, saveTabAsNew, updateSavedFromTab, useSaveDialog } from '~/collections/save';
import { savedItemOf, SHORTCUT_FORMAT } from '~/collections/tabs';
import { LEGACY_SCREENS } from '~/tools/devvy/_ids';

vi.setConfig({ testTimeout: 30000 });

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  (Element.prototype as any).scrollIntoView ??= () => {};
});

let root: Root | null = null, host: HTMLDivElement;
beforeEach(() => { vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch')); useStore.getState().set({ backendUp: false }); });
afterEach(() => {
  act(() => root?.unmount()); root = null; host?.remove();
  useSaveDialog.setState({ tabId: null, reveal: null });
  document.body.innerHTML = '';
  localStorage.clear();
  vi.restoreAllMocks();
});

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 40)); });
function typeInto(input: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function render(node: React.ReactNode) {
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider>{node}</Tooltip.Provider>); });
  await settle();
}
const buttonBy = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text || b.getAttribute('aria-label') === text) as HTMLButtonElement | undefined;

const legacyIds = new Set(LEGACY_SCREENS.map((s) => s.id));
const workbench = allTools().find((t) => !t.view && t.modes?.length)!;
const ownScreen = allTools().find((t) => t.view && !t.savesState && !legacyIds.has(t.id))!;
const wbTab = (id = 'w1'): Tab => ({ id, toolId: workbench.id, modeId: workbench.modes![0].id, values: { [workbench.modes![0].id]: { input: { x: 'kept' }, opt: {} } } });

/** The dialog with the app's store swapped for one in memory, so each test starts empty. */
async function mountDialog(store: CollectionsStore) {
  const sel = await import('~/collections/store');
  vi.spyOn(sel.collectionsStore, 'select').mockResolvedValue(store);
  const { default: Dialog } = await import('./SaveToCollection');
  await render(<Dialog />);
}

describe('Save to collection dialog', () => {
  it('with no collection yet, makes one and saves the tab in it, with a toast that shows it in Collections', async () => {
    const store = createLocalStore(memoryBackend());
    useStore.setState({ tabs: [wbTab()], activeTabId: 'w1', sidebarOpen: false, pane: 'tools' });
    const sonner = await import('sonner');
    const success = vi.spyOn(sonner.toast, 'success');
    await mountDialog(store);
    expect(openSaveDialog()).toBe(true);
    await settle();
    const dlg = document.querySelector('[data-testid="save-to-collection"]')!;
    expect(dlg).not.toBeNull();
    expect(dlg.textContent).toContain('No collections yet');
    expect(document.querySelector('[data-testid="save-shortcut-note"]')).toBeNull();
    const name = document.querySelector<HTMLInputElement>('input[aria-label="Saved item name"]')!;
    expect(name.value).toBe(workbench.name);
    expect(document.querySelector<HTMLInputElement>('input[aria-label="New collection name"]')!.value).toBe('My collection');
    typeInto(name, 'Mine');
    await act(async () => { buttonBy('Save')!.click(); });
    await settle();

    const [col] = await store.listCollections();
    expect(col.name).toBe('My collection');
    const [item] = await store.listItems(col.id);
    expect(item).toMatchObject({ name: 'Mine', tool_id: workbench.id, folder_id: null });
    expect(savedItemOf('w1')).toBe(item.id);
    expect(useSaveDialog.getState().tabId).toBeNull();
    expect(success).toHaveBeenCalledWith('Saved "Mine"', expect.objectContaining({ action: expect.objectContaining({ label: 'Show in Collections' }) }));
    // "Show in Collections" opens the pane at that place.
    act(() => { (success.mock.calls[0][1] as any).action.onClick(); });
    expect(useStore.getState()).toMatchObject({ pane: 'collections', sidebarOpen: true });
    expect(useSaveDialog.getState().reveal).toMatchObject({ collectionId: col.id, folderId: null, itemId: item.id });
  });

  it('saves into a folder that is picked, and offers the places saved to last first', async () => {
    const store = createLocalStore(memoryBackend());
    const a = await store.createCollection({ name: 'Alpha' });
    const b = await store.createCollection({ name: 'Beta' });
    const f = await store.createFolder({ collection_id: b.id, name: 'Drafts', parent_folder_id: null });
    useStore.setState({ tabs: [wbTab('w2'), wbTab('w3')], activeTabId: 'w2' });
    await saveTabAsNew(store, 'w3', 'Earlier', { collectionId: b.id, folderId: f.id });
    await mountDialog(store);
    act(() => { openSaveDialog('w2'); });
    await settle();
    const radios = [...document.querySelectorAll<HTMLButtonElement>('[role="radiogroup"] [role="radio"]')];
    expect(radios.map((r) => r.textContent)).toEqual(['Beta › Drafts', 'Alpha', 'Beta', 'Drafts']);
    // The recent place is chosen to start with.
    expect(radios[0].getAttribute('aria-checked')).toBe('true');
    await act(async () => { radios[1].click(); });
    await act(async () => { buttonBy('Save')!.click(); });
    await settle();
    expect((await store.listItems(a.id)).map((i) => i.name)).toEqual([workbench.name]);
  });

  it('a tab saved before offers Update saved item or Save as new', async () => {
    const store = createLocalStore(memoryBackend());
    const c = await store.createCollection({ name: 'C' });
    useStore.setState({ tabs: [wbTab('w4')], activeTabId: 'w4' });
    const first = await saveTabAsNew(store, 'w4', 'Kept name', { collectionId: c.id, folderId: null });
    useStore.setState({ tabs: [{ ...wbTab('w4'), values: { [workbench.modes![0].id]: { input: { x: 'changed' }, opt: {} } } }] });
    await mountDialog(store);
    act(() => { openSaveDialog(); });
    await settle();
    expect(buttonBy('Update saved item')).toBeTruthy();
    expect(buttonBy('Save as new')).toBeTruthy();
    await act(async () => { buttonBy('Update')!.click(); });
    await settle();
    const items = await store.listItems(c.id);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: first.id, name: 'Kept name' });
    expect((items[0].tool_data as any).values[workbench.modes![0].id].input).toEqual({ x: 'changed' });

    act(() => { openSaveDialog(); });
    await settle();
    await act(async () => { buttonBy('Save as new')!.click(); });
    await act(async () => { buttonBy('Save')!.click(); });
    await settle();
    expect(await store.listItems(c.id)).toHaveLength(2);
  });

  it('says plainly that a screen keeping its state to itself is saved as a shortcut, and saves one', async () => {
    const store = createLocalStore(memoryBackend());
    const c = await store.createCollection({ name: 'C' });
    useStore.setState({ tabs: [{ id: 's1', toolId: ownScreen.id, values: {} }], activeTabId: 's1' });
    await mountDialog(store);
    act(() => { openSaveDialog(); });
    await settle();
    expect(document.querySelector('[data-testid="save-shortcut-note"]')!.textContent)
      .toBe(`This saves a shortcut to ${ownScreen.name}; its current contents are not kept.`);
    await act(async () => { buttonBy('Save')!.click(); });
    await settle();
    const [item] = await store.listItems(c.id);
    expect(item).toMatchObject({ tool_id: ownScreen.id, tool_data: { format: SHORTCUT_FORMAT, version: 1 } });
  });

  it('updateSavedFromTab keeps the item\'s name and place', async () => {
    const store = createLocalStore(memoryBackend());
    const c = await store.createCollection({ name: 'C' });
    useStore.setState({ tabs: [wbTab('w5')], activeTabId: 'w5' });
    const it = await saveTabAsNew(store, 'w5', 'N', { collectionId: c.id, folderId: null });
    await store.updateItem(it.id, { name: 'Renamed', tool_id: it.tool_id, tool_data: {}, collection_id: c.id, folder_id: null });
    const saved = await updateSavedFromTab(store, 'w5', it.id);
    expect(saved.name).toBe('Renamed');
    expect((saved.tool_data as any).format).toBe('devvy.tab');
  });
});

describe('where Save to collection is offered', () => {
  it('in the tab\'s right-click menu, for the tab right-clicked', async () => {
    const { TabBar } = await import('./Shell');
    useStore.setState({ tabs: [wbTab('t1'), wbTab('t2')], activeTabId: 't1' });
    await render(<TabBar />);
    const tabs = [...document.querySelectorAll<HTMLElement>('[role="tablist"] > [role="tab"]')];
    await act(async () => { tabs[1].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5, button: 2 })); });
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.startsWith('Save to collection…'))!;
    expect(item).toBeTruthy();
    await act(async () => { item.click(); });
    expect(useSaveDialog.getState().tabId).toBe('t2');
  });

  it('in the tool header', async () => {
    const { ToolFrame } = await import('~/workbench/ToolFrame');
    useStore.setState({ tabs: [wbTab('h1')], activeTabId: 'h1' });
    await render(<ToolFrame tool={workbench} favSlug={workbench.id}><div /></ToolFrame>);
    const b = document.querySelector<HTMLButtonElement>('button[data-save-to-collection]')!;
    expect(b.getAttribute('aria-label')).toBe('Save to collection…');
    await act(async () => { b.click(); });
    expect(useSaveDialog.getState().tabId).toBe('h1');
  });

  it('in the command palette', async () => {
    const { Palette } = await import('./Palette');
    useStore.setState({ tabs: [wbTab('p1')], activeTabId: 'p1', paletteOpen: true });
    await render(<Palette />);
    const row = [...document.querySelectorAll<HTMLElement>('[cmdk-item]')].find((i) => i.textContent?.includes('Save to collection…'))!;
    expect(row).toBeTruthy();
    await act(async () => { row.click(); });
    expect(useSaveDialog.getState().tabId).toBe('p1');
    expect(useStore.getState().paletteOpen).toBe(false);
  });

  it('in the Collections pane: a header button and an empty-state hint pointing at it', async () => {
    const sel = await import('~/collections/store');
    vi.spyOn(sel.collectionsStore, 'select').mockResolvedValue(createLocalStore(memoryBackend()));
    const { CollectionsPane } = await import('./Collections');
    useStore.setState({ tabs: [wbTab('c1')], activeTabId: 'c1' });
    await render(<CollectionsPane />);
    expect(host.textContent).toContain('Save to collection…');
    const header = host.querySelector<HTMLButtonElement>('[data-testid="collections-save-tab"]')!;
    expect(header.disabled).toBe(false);
    await act(async () => { header.click(); });
    expect(useSaveDialog.getState().tabId).toBe('c1');
  });

  it('a shortcut saved from the pane\'s list opens its tool', async () => {
    const store = createLocalStore(memoryBackend());
    const c = await store.createCollection({ name: 'Shortcuts' });
    await store.createItem({ name: 'My screen', tool_id: ownScreen.id, tool_data: { format: SHORTCUT_FORMAT, version: 1 }, collection_id: c.id, folder_id: null });
    const sel = await import('~/collections/store');
    vi.spyOn(sel.collectionsStore, 'select').mockResolvedValue(store);
    const { CollectionsPane } = await import('./Collections');
    useStore.setState({ tabs: [], activeTabId: null });
    await render(<CollectionsPane />);
    await act(async () => { buttonBy('Shortcuts')!.click(); });
    await settle();
    const open = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('My screen'))!;
    expect(open.title).toBe(`Open in ${ownScreen.name}`);
    await act(async () => { open.click(); });
    await settle();
    const tab = useStore.getState().tabs.find((t) => t.id === useStore.getState().activeTabId)!;
    expect(tab).toMatchObject({ toolId: ownScreen.id, title: 'My screen' });
  });

  it('with Alt+S (Option+S on a Mac, outside text fields); Ctrl/Cmd+S stays with the screens', () => {
    const key = (o: Partial<KeyboardEvent>) => ({ altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, code: 'KeyS', key: 's', target: document.body, defaultPrevented: false, ...o });
    expect(isSaveTabKey(key({ altKey: true }), false)).toBe(true);
    expect(isSaveTabKey(key({ altKey: true, key: 'ß' }), true)).toBe(true);
    expect(isSaveTabKey(key({ ctrlKey: true }), false)).toBe(false);
    expect(isSaveTabKey(key({ metaKey: true }), true)).toBe(false);
    expect(isSaveTabKey(key({ altKey: true, shiftKey: true }), false)).toBe(false);
    expect(isSaveTabKey(key({ altKey: true, defaultPrevented: true }), false)).toBe(false);
    const input = document.createElement('input');
    expect(isSaveTabKey(key({ altKey: true, target: input }), true)).toBe(false);
    expect(isSaveTabKey(key({ altKey: true, target: input }), false)).toBe(true);
  });

  it('opens for the active tab, and not when no tab is open', () => {
    useStore.setState({ tabs: [], activeTabId: null });
    expect(openSaveDialog()).toBe(false);
    expect(useSaveDialog.getState().tabId).toBeNull();
    useStore.setState({ tabs: [wbTab('o1')], activeTabId: 'o1' });
    expect(openSaveDialog()).toBe(true);
    expect(useSaveDialog.getState().tabId).toBe('o1');
  });
});
