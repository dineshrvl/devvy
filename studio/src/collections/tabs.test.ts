import { describe, expect, it, vi } from 'vitest';
import { allTools } from '~/core/registry';
import { secretOptionIds, type Tab } from '~/state/store';
import { LEGACY_SCREENS } from '~/tools/devvy/_ids';
import { seedLegacyTab } from '~/legacy/tabState';
import { createEditorStore, createLocalStore, createStoreSelector, EDITOR_IMPORTED, memoryBackend } from './store';
import { saveBlock, savedItemOf, savesContents, screenForItem, shortcutNote, SHORTCUT_FORMAT, tabFromItem, tabSaveData, TAB_FORMAT } from './tabs';

const legacyIds = new Set(LEGACY_SCREENS.map((s) => s.id));
/** A workbench tool (modes, no screen of its own) with a secret option, and one without. */
const withSecret = allTools().find((t) => !t.view && t.modes?.some((m) => secretOptionIds(m.id).size))!;
const plain = allTools().find((t) => !t.view && t.modes?.length && t.modes.every((m) => !secretOptionIds(m.id).size))!;
const ownScreen = allTools().find((t) => t.view && !t.savesState && !legacyIds.has(t.id))!;

describe('saving tabs of any tool to a collection', () => {
  it('saves a workbench tool\'s mode and values, without secret option values, and opens them again', () => {
    expect(withSecret && plain).toBeTruthy();
    const mode = withSecret.modes!.find((m) => secretOptionIds(m.id).size)!;
    const secret = [...secretOptionIds(mode.id)][0];
    const tab: Tab = { id: 't1', toolId: withSecret.id, modeId: mode.id, values: { [mode.id]: { input: { in: 'hello' }, opt: { [secret]: 's3cr3t', other: 2 } } } };
    expect(saveBlock(withSecret.id)).toBeUndefined();
    const data = tabSaveData(tab)!;
    expect(data.tool_id).toBe(withSecret.id);
    expect(data.tool_data).toMatchObject({ format: TAB_FORMAT, version: 1, modeId: mode.id });
    expect(JSON.stringify(data.tool_data)).not.toContain('s3cr3t');
    expect(screenForItem(data.tool_id)).toBe(withSecret.id);

    const made = tabFromItem({ id: 'i1', name: 'Mine', tool_id: data.tool_id, tool_data: data.tool_data, collection_id: 'c', folder_id: null }, 't2')!;
    expect(made.legacy).toBeNull();
    expect(made.tab).toMatchObject({ id: 't2', toolId: withSecret.id, modeId: mode.id, title: 'Mine' });
    expect(made.tab.values[mode.id]).toEqual({ input: { in: 'hello' }, opt: { other: 2 } });
    expect(savedItemOf('t2')).toBe('i1');
  });

  it('opens an item with an unknown mode or no values on the tool\'s first mode', () => {
    const made = tabFromItem({ id: 'i2', name: 'X', tool_id: plain.id, tool_data: { modeId: 'nope' }, collection_id: 'c', folder_id: null }, 't3')!;
    expect(made.tab.modeId).toBe(plain.modes![0].id);
    expect(made.tab.values).toEqual({});
  });

  it('opens items saved from screens later merged into another one, in the mode they came from', () => {
    for (const [old, tool, modeId] of [['jwt-inspect', 'jwt-tools', 'jwt-inspect'], ['case-converter', 'case-tools', 'case-converter']]) {
      expect(screenForItem(old)).toBe(tool);
      const made = tabFromItem({ id: `m-${old}`, name: 'Old', tool_id: old, tool_data: { format: TAB_FORMAT, version: 1, modeId, values: { [modeId]: { input: { src: 'abc' }, opt: {} } } }, collection_id: 'c', folder_id: null }, `tm-${old}`)!;
      expect(made.tab).toMatchObject({ toolId: tool, modeId });
      expect(made.tab.values[modeId].input).toEqual({ src: 'abc' });
    }
  });

  it('saves a tool with a screen of its own that keeps its state to itself as a shortcut that opens the tool', () => {
    expect(ownScreen).toBeTruthy();
    expect(saveBlock(ownScreen.id)).toBeUndefined();
    expect(savesContents(ownScreen.id)).toBe(false);
    expect(shortcutNote(ownScreen.id)).toBe(`This saves a shortcut to ${ownScreen.name}; its current contents are not kept.`);
    const data = tabSaveData({ id: 't4', toolId: ownScreen.id, values: {} })!;
    expect(data).toEqual({ tool_id: ownScreen.id, tool_data: { format: SHORTCUT_FORMAT, version: 1 } });
    expect(screenForItem(ownScreen.id)).toBe(ownScreen.id);
    const made = tabFromItem({ id: 'i-short', name: 'Mine', tool_id: ownScreen.id, tool_data: data.tool_data, collection_id: 'c', folder_id: null }, 't5')!;
    expect(made.tab).toMatchObject({ id: 't5', toolId: ownScreen.id, entry: ownScreen.id, title: 'Mine' });
    expect(made.legacy).toBeNull();
    expect(made.screen).toBeUndefined();
    expect(savedItemOf('t5')).toBe('i-short');
  });

  it('opens a shortcut saved before its tool kept its state as the tool starts, and saves full state for such tools', () => {
    const publishing = allTools().find((t) => t.view && t.savesState)!;
    expect(publishing).toBeTruthy();
    expect(savesContents(publishing.id)).toBe(true);
    expect(shortcutNote(publishing.id)).toBeUndefined();
    expect(tabSaveData({ id: 't7', toolId: publishing.id, values: {} })!.tool_data).toMatchObject({ format: 'devvy.screen' });
    const made = tabFromItem({ id: 'i-old', name: 'Old', tool_id: publishing.id, tool_data: { format: SHORTCUT_FORMAT, version: 1 }, collection_id: 'c', folder_id: null }, 't8')!;
    expect(made.tab.toolId).toBe(publishing.id);
    expect(made.screen).toBeUndefined();
  });

  it('still refuses a tab whose tool is not available, and a v1 screen with nothing to save', () => {
    expect(saveBlock('no-such-tool')).toMatch(/not available/);
    expect(tabSaveData({ id: 't9', toolId: 'no-such-tool', values: {} })).toBeUndefined();
    expect(shortcutNote('no-such-tool')).toBeUndefined();
    expect(screenForItem('no-such-tool')).toBeUndefined();
    expect(saveBlock('devvy-connections')).toMatch(/nothing to save/);
  });

  it('keeps saving v1 screens with their own state under the v1 id', () => {
    seedLegacyTab({ tabId: 't6', id: 'markdown-preview', name: 'Markdown', data: { text: '# hi' } });
    expect(tabSaveData({ id: 't6', toolId: 'markdown-visualizer', values: {} })).toEqual({ tool_id: 'markdown-preview', tool_data: { text: '# hi' } });
    const made = tabFromItem({ id: 'i3', name: 'Notes', tool_id: 'markdown-preview', tool_data: { text: '# hi' }, collection_id: 'c', folder_id: null }, 't7')!;
    expect(made.tab.toolId).toBe('markdown-visualizer');
    expect(made.legacy).toMatchObject({ tabId: 't7', data: { text: '# hi' }, savedItemId: 'i3', customName: 'Notes' });
  });
});

describe('the editor\'s store (VS Code)', () => {
  it('asks the editor for every change, and hands over what this view had before, once', async () => {
    localStorage.removeItem(EDITOR_IMPORTED);
    const calls: Record<string, unknown>[] = [];
    const ask = vi.fn(async (method: string, params: Record<string, unknown>) => {
      expect(method).toBe('appCollections');
      calls.push(params);
      return (params.op === 'listCollections' ? [] : { id: 'x' }) as never;
    });
    const before = createLocalStore(memoryBackend());
    const c = await before.createCollection({ name: 'Old' });
    await before.createItem({ name: 'Saved', tool_id: plain.id, tool_data: { a: 1 }, collection_id: c.id, folder_id: null });
    const s = createEditorStore(ask, async () => [before]);
    expect(s.kind).toBe('editor');
    await s.listCollections();
    await vi.waitFor(() => expect(calls.some((p) => p.op === 'import')).toBe(true));
    const imp = calls.find((p) => p.op === 'import')!;
    expect((imp.collections as unknown[]).length).toBe(1);
    expect(imp.items).toEqual([expect.objectContaining({ name: 'Saved', tool_data: { a: 1 } })]);
    expect(localStorage.getItem(EDITOR_IMPORTED)).toBe('1');

    await s.createFolder({ collection_id: c.id, name: 'F', parent_folder_id: null });
    expect(calls.at(-1)).toEqual({ op: 'createFolder', input: { collection_id: c.id, name: 'F', parent_folder_id: null } });
    await s.renameCollection(c.id, 'New');
    expect(calls.at(-1)).toEqual({ op: 'renameCollection', id: c.id, name: 'New' });

    // A second view of the same origin does not hand it over again.
    calls.length = 0;
    await createEditorStore(ask, async () => [before]).listCollections();
    await new Promise((r) => setTimeout(r, 10));
    expect(calls.some((p) => p.op === 'import')).toBe(false);
  });

  it('is the store chosen in an editor, whatever the backend does', async () => {
    const editor = createEditorStore(async () => [] as never, async () => []);
    const probe = vi.fn(async () => 'yes' as const);
    const sel = createStoreSelector({ editor: () => editor, probe, url: () => 'u' });
    expect(await sel.select(true)).toBe(editor);
    expect(await sel.select(null)).toBe(editor);
    expect(probe).not.toHaveBeenCalled();
  });
});
