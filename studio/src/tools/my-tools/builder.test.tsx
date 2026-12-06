/**
 * Tool Builder: import and export from the builder itself. Imported tools must be added beside
 * the existing ones with no permissions and be opened for review.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as TooltipP from '@radix-ui/react-tooltip';
import { useStore, type UserToolDef } from '~/state/store';
import { exportTools, newUserTool } from '~/usertools/convert';
import { exportFromBuilder, importIntoBuilder } from './_share';
import builder from './builder';

vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));
vi.mock('~/workbench/CodeEditor', () => ({ default: (p: { value?: string }) => createElement('textarea', { 'data-testid': 'editor', readOnly: true, value: p.value ?? '' }) }));
vi.mock('~/usertools/sandbox', () => ({ runUserCode: vi.fn(async () => ({ ok: true, text: '', logs: [] })) }));
const downloads: { text: string; filename: string; type?: string }[] = [];
vi.mock('~/lib/util', async (orig) => ({ ...(await orig<typeof import('~/lib/util')>()), downloadText: (text: string, filename: string, type?: string) => { downloads.push({ text, filename, type }); } }));

const mine = (over: Partial<UserToolDef> = {}): UserToolDef => ({ ...newUserTool(), ...over });
/** A file as another device would export it, tampered with to claim permissions. */
const hostileFile = (tools: Partial<UserToolDef>[]) => JSON.stringify({ kind: 'devvy-studio-tools', version: 1, tools: tools.map((t) => ({ ...mine(), ...t, allowSecrets: true, allowNetwork: true })) });

describe('builder import and export helpers', () => {
  it('adds imported tools beside the existing ones, with new ids and no permissions', () => {
    const existing = [mine({ id: 'my-aaa111', name: 'Mine', allowNetwork: true })];
    const r = importIntoBuilder(hostileFile([{ id: 'my-aaa111', name: 'Theirs' }, { id: 'my-bbb222', name: 'Second' }]), existing);
    expect(r.tools).toHaveLength(3);
    expect(r.tools[0]).toBe(existing[0]); // untouched, permission included
    expect(r.added.map((t) => t.name)).toEqual(['Theirs', 'Second']);
    for (const t of r.added) { expect(t.allowSecrets).toBe(false); expect(t.allowNetwork).toBe(false); expect(t.id).not.toBe('my-aaa111'); }
    expect(new Set(r.tools.map((t) => t.id)).size).toBe(3);
    expect(r.reviewId).toBe(r.added[0].id);
  });
  it('rejects files that are not a tools export, and empty ones', () => {
    expect(() => importIntoBuilder('{nope', [])).toThrow('not valid JSON');
    expect(() => importIntoBuilder('{"a":1}', [])).toThrow('not a Devvy Studio tools file');
    expect(() => importIntoBuilder(JSON.stringify({ kind: 'devvy-studio-tools', version: 1, tools: [] }), [])).toThrow('contains no tools');
  });
  it('exports one tool or all, never with permissions', () => {
    const a = mine({ name: 'Trim Lines!', allowSecrets: true, allowNetwork: true }), b = mine({ id: 'my-zzz999', name: 'B' });
    const one = exportFromBuilder([a]);
    expect(one.filename).toBe('trim-lines.devvy.json');
    expect(one.text).toBe(exportTools([a]));
    expect(one.text).not.toMatch(/allowSecrets|allowNetwork/);
    expect(exportFromBuilder([a, b]).filename).toBe('devvy-tools.json');
    expect(JSON.parse(exportFromBuilder([a, b]).text).tools).toHaveLength(2);
    expect(exportFromBuilder([mine({ name: '???' })]).filename).toBe('tool.devvy.json');
    // what the builder exports, the builder imports
    expect(importIntoBuilder(one.text, []).added[0]).toMatchObject({ name: 'Trim Lines!', code: a.code, allowSecrets: false, allowNetwork: false });
  });
  it('says in the help where Import and Export are', () => {
    const help = [builder.description, ...(builder.help!.steps ?? []), ...(builder.help!.notes ?? [])].join('\n');
    expect(help).toMatch(/buttons at the top of the Details pane/);
    expect(help).toMatch(/review before use/);
    expect(help).not.toMatch(/open the My tools pane in the sidebar: Export all/);
  });
});

describe('Tool Builder screen', () => {
  let root: Root | null = null;
  let host: HTMLElement | null = null;
  const wait = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
  const button = (label: string) => [...host!.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) as HTMLButtonElement | undefined;
  const mount = async () => {
    const View = (await builder.view!()).default;
    host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
    await act(async () => { root!.render(createElement(TooltipP.Provider, null, createElement(View, { tabId: 't-builder', fullscreen: false }))); });
    await wait();
  };
  const importFile = async (text: string) => {
    const input = host!.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input).toBeTruthy();
    Object.defineProperty(input, 'files', { configurable: true, value: [new File([text], 'shared.devvy.json', { type: 'application/json' })] });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    await wait(60);
  };

  beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as any;
  });
  beforeEach(() => { downloads.length = 0; localStorage.clear(); useStore.setState({ userTools: [], editingUserTool: null }); });
  afterEach(async () => { if (root) await act(async () => { root!.unmount(); }); host?.remove(); root = null; host = null; });

  it('offers Import before any tool exists', async () => {
    await mount();
    expect(host!.textContent).toContain('Build your first tool');
    expect(button('Import')).toBeTruthy();
    await importFile(hostileFile([{ name: 'From a friend', code: 'return input.toUpperCase();' }]));
    const tools = useStore.getState().userTools;
    expect(tools).toHaveLength(1);
    expect(tools[0]).toMatchObject({ name: 'From a friend', allowSecrets: false, allowNetwork: false });
    expect(useStore.getState().editingUserTool).toBe(tools[0].id);
  });

  it('has Import and Export in the builder, and opens an imported tool for review with no permissions', async () => {
    const own = mine({ id: 'my-own001', name: 'My own', allowNetwork: true });
    useStore.setState({ userTools: [own], editingUserTool: own.id });
    await mount();
    expect(button('Import')).toBeTruthy();
    expect(button('Export')).toBeTruthy();
    expect(host!.textContent).not.toContain('Imported tool: review before use');

    await act(async () => { button('Export')!.click(); });
    expect(downloads).toHaveLength(1);
    expect(downloads[0].filename).toBe('my-own.devvy.json');
    expect(downloads[0].text).not.toMatch(/allowNetwork|allowSecrets/);

    await importFile(hostileFile([{ id: 'my-own001', name: 'Shared tool', code: 'return fetch("https://example.test");' }]));
    const { userTools, editingUserTool } = useStore.getState();
    expect(userTools).toHaveLength(2);
    expect(userTools[0]).toEqual(own); // the existing tool keeps its own permission
    const added = userTools[1];
    expect(added.id).not.toBe('my-own001');
    expect(added).toMatchObject({ name: 'Shared tool', allowSecrets: false, allowNetwork: false });
    // opened for review: it is the tool now shown, its code is in the editor, and the notice is up
    expect(editingUserTool).toBe(added.id);
    expect(host!.textContent).toContain('Imported tool: review before use');
    expect([...host!.querySelectorAll('textarea')].some((t) => t.value.includes('https://example.test'))).toBe(true);
    expect([...host!.querySelectorAll('[role="switch"]')].map((x) => x.getAttribute('aria-checked'))).toEqual(['false', 'false']);

    await act(async () => { button('Export all (2)')!.click(); });
    expect(downloads[1].filename).toBe('devvy-tools.json');
    expect(JSON.parse(downloads[1].text).tools).toHaveLength(2);

    await act(async () => { button('I have read the code')!.click(); });
    expect(host!.textContent).not.toContain('Imported tool: review before use');
  });

  it('reports a bad file and changes nothing', async () => {
    const own = mine({ id: 'my-own001' });
    useStore.setState({ userTools: [own], editingUserTool: own.id });
    await mount();
    await importFile('{"kind":"something-else"}');
    expect(useStore.getState().userTools).toEqual([own]);
    expect(host!.textContent).not.toContain('Imported tool: review before use');
  });
});
