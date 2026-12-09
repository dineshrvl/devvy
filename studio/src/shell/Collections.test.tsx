import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';

vi.setConfig({ testTimeout: 30000 });

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); vi.restoreAllMocks(); });

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });

function typeInto(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  set.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('CollectionsPane without a backend', () => {
  it('works on this device: no "backend not connected" state, and a collection can be created', async () => {
    // Any backend call would fail: the pane must not need one.
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    const { useStore } = await import('~/state/store');
    const { CollectionsPane } = await import('./Collections');
    useStore.getState().set({ backendUp: false });

    host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(<Tooltip.Provider><CollectionsPane /></Tooltip.Provider>); });
    await settle();

    expect(host.textContent).not.toContain('Backend not connected');
    expect(host.textContent).toContain('No collections yet');
    expect(host.querySelector('[data-testid="collections-where"]')).not.toBeNull();
    expect(host.textContent).not.toContain('Saved in the Devvy backend');

    const newBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('New collection'))!;
    await act(async () => { newBtn.click(); });
    const input = host.querySelector<HTMLInputElement>('input[aria-label="Collection name"]')!;
    await act(async () => { typeInto(input, 'Scratch'); });
    await act(async () => { input.form!.requestSubmit(); });
    await settle();

    expect(host.textContent).toContain('Scratch');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('loads a closed collection when "New folder" is pressed on it, instead of showing "Loading…" for ever', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    const { useStore } = await import('~/state/store');
    const { CollectionsPane } = await import('./Collections');
    useStore.getState().set({ backendUp: false });
    const mount = async () => {
      host = document.createElement('div'); document.body.appendChild(host);
      root = createRoot(host);
      await act(async () => { root!.render(<Tooltip.Provider><CollectionsPane /></Tooltip.Provider>); });
      await settle();
    };
    await mount();
    const newBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('New collection'))!;
    await act(async () => { newBtn.click(); });
    const input = host.querySelector<HTMLInputElement>('input[aria-label="Collection name"]')!;
    await act(async () => { typeInto(input, 'Later'); });
    await act(async () => { input.form!.requestSubmit(); });
    await settle();
    // Next visit: the collection is listed but closed, its contents not loaded yet.
    act(() => root?.unmount()); host.remove();
    await mount();
    expect(host.textContent).toContain('Later');
    const folderBtn = host.querySelector<HTMLButtonElement>('button[aria-label="New folder"]')!;
    await act(async () => { folderBtn.click(); });
    await settle();
    expect(host.textContent).not.toContain('Loading…');
    expect(host.querySelector('input[aria-label="Folder name"]')).not.toBeNull();
  });

  it('renames a collection, a folder and a saved item, and keeps the new names', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    const { useStore } = await import('~/state/store');
    const { CollectionsPane } = await import('./Collections');
    const { localStore } = await import('~/collections/store');
    useStore.getState().set({ backendUp: false });
    const st = localStore();
    const col = await st.createCollection({ name: 'Alpha' });
    const folder = await st.createFolder({ collection_id: col.id, name: 'Drafts', parent_folder_id: null });
    await st.createItem({ name: 'Get users', tool_id: 'rest', tool_data: { url: 'https://x' }, collection_id: col.id, folder_id: null });
    const mount = async () => {
      host = document.createElement('div'); document.body.appendChild(host);
      root = createRoot(host);
      await act(async () => { root!.render(<Tooltip.Provider><CollectionsPane /></Tooltip.Provider>); });
      await settle();
    };
    const rowOf = (text: string) => [...host.querySelectorAll('div.group')].find((d) => d.textContent?.includes(text))!;
    const rename = async (text: string, label: string, to: string) => {
      await act(async () => { rowOf(text).querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click(); });
      const input = host.querySelector<HTMLInputElement>('input[aria-label^="New "]')!;
      expect(input.value).toBe(text);
      await act(async () => { typeInto(input, to); });
      await act(async () => { input.form!.requestSubmit(); });
      await settle();
    };
    await mount();
    await rename('Alpha', 'Rename collection', 'Omega');
    await act(async () => { [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Omega'))!.click(); });
    await settle();
    await rename('Drafts', 'Rename folder', 'Final');
    await rename('Get users', 'Rename saved item', 'List users');
    // Stored, not only shown: a fresh pane reads the new names.
    act(() => root?.unmount()); host.remove();
    await mount();
    expect(host.textContent).toContain('Omega');
    expect(host.textContent).not.toContain('Alpha');
    expect((await st.listFolders(col.id)).find((f) => f.id === folder.id)?.name).toBe('Final');
    const items = await st.listItems(col.id);
    expect(items.map((i) => [i.name, i.tool_data])).toEqual([['List users', { url: 'https://x' }]]);
  });

  it('saves a tab of a workbench tool (not only v1 tools) and opens it again with its values', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    const { useStore } = await import('~/state/store');
    const { allTools } = await import('~/core/registry');
    const { CollectionsPane } = await import('./Collections');
    const { localStore } = await import('~/collections/store');
    const tool = allTools().find((t) => !t.view && t.modes?.length)!;
    const mode = tool.modes![0];
    useStore.getState().set({ backendUp: false });
    useStore.setState({ tabs: [{ id: 'wb1', toolId: tool.id, modeId: mode.id, values: { [mode.id]: { input: { x: 'kept text' }, opt: {} } } }], activeTabId: 'wb1' });
    const st = localStore();
    const col = await st.createCollection({ name: 'Workbench' });
    host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(<Tooltip.Provider><CollectionsPane /></Tooltip.Provider>); });
    await settle();
    const row = [...host.querySelectorAll('div.group')].find((d) => d.textContent?.includes('Workbench'))!;
    const save = row.querySelector<HTMLButtonElement>(`button[aria-label^="Save"]`)!;
    expect(save.disabled).toBe(false);
    await act(async () => { save.click(); });
    await settle();
    const input = host.querySelector<HTMLInputElement>('input[aria-label="Saved item name"]')!;
    await act(async () => { typeInto(input, 'My saved tab'); });
    await act(async () => { input.form!.requestSubmit(); });
    await settle();
    const [item] = await st.listItems(col.id);
    expect(item).toMatchObject({ name: 'My saved tab', tool_id: tool.id });
    expect((item.tool_data as any).values[mode.id].input).toEqual({ x: 'kept text' });

    // Opened from the pane in a new tab: the same values, under the item's name.
    useStore.setState({ tabs: [], activeTabId: null });
    const open = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('My saved tab'))!;
    await act(async () => { open.click(); });
    await settle();
    const tab = useStore.getState().tabs.find((t) => t.id === useStore.getState().activeTabId)!;
    expect(tab).toMatchObject({ toolId: tool.id, title: 'My saved tab' });
    expect(tab.values[mode.id].input).toEqual({ x: 'kept text' });
  });
});
