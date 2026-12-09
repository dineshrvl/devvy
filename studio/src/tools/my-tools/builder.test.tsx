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
import { useLicence, useUpgrade, type LicenceStatus } from '~/platform/license';

const pro = { plan: 'pro', pro: true, enterprise: false, activated: true } as unknown as LicenceStatus;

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
    expect(() => importIntoBuilder('{"a":1}', [])).toThrow('not a Devvy tool file');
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
    // the three kinds, where tools live, and the format
    expect(help).toMatch(/Script/); expect(help).toMatch(/HTTP service/); expect(help).toMatch(/Web app/);
    expect(help).toMatch(/Where tools are stored: on this device/); expect(help).toMatch(/never sent to or stored on Devvy's servers/);
    expect(help).toMatch(/devvy-tool-v1\.json/); expect(help).toMatch(/Pro/);
    expect(help).toMatch(/review before use/);
    expect(help).not.toMatch(/open the My tools pane in the sidebar: Export all/);
  });
});

describe('Tool Builder screen', () => {
  let root: Root | null = null;
  let host: HTMLElement | null = null;
  const wait = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
  const until = async (ok: () => boolean, ms = 5000) => { const end = Date.now() + ms; while (!ok() && Date.now() < end) await wait(25); expect(ok()).toBe(true); };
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
  beforeEach(() => { downloads.length = 0; localStorage.clear(); useStore.setState({ userTools: [], editingUserTool: null }); useLicence.setState({ status: pro }); useUpgrade.setState({ ask: null }); });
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

  it('on Free, keeps tools working and visible but asks for Pro to import, edit or make one', async () => {
    useLicence.setState({ status: null });
    const own = mine({ id: 'my-own001', name: 'Kept' });
    useStore.setState({ userTools: [own], editingUserTool: own.id });
    await mount();
    expect(host!.textContent).toContain('Making and editing tools is part of Pro');
    const name = [...host!.querySelectorAll('input')].find((i) => (i as HTMLInputElement).value === 'Kept') as HTMLInputElement;
    expect(name.readOnly).toBe(true);
    await act(async () => { button('Import')!.click(); });
    expect(useUpgrade.getState().ask?.feature).toBe('tool-builder');
    useUpgrade.setState({ ask: null });
    await importFile(hostileFile([{ name: 'Sneaky' }]));
    expect(useStore.getState().userTools).toEqual([own]);
    expect(useUpgrade.getState().ask?.feature).toBe('tool-builder');
    // export still works: the user's tools are never held back
    await act(async () => { button('Export')!.click(); });
    expect(downloads).toHaveLength(1);
  });

  it('adds an onboarded tool from a manifest and shows its page with trust and the live test panel', async () => {
    await mount();
    await act(async () => { button('New tool')!.click(); });
    await act(async () => { (host!.querySelector('[aria-label="Add a tool from a folder, zip, Git URL or manifest"]') as HTMLButtonElement).click(); });
    await until(() => !!host!.querySelector('textarea[aria-label="devvy-tool.json"]') || [...host!.querySelectorAll('button')].some((b) => b.textContent === 'Manifest'));
    expect(host!.textContent).toContain('Add a tool');
    await act(async () => { ([...host!.querySelectorAll('[role="tab"], button')].find((b) => b.textContent === 'Manifest') as HTMLButtonElement).click(); });
    const area = host!.querySelector('textarea[aria-label="devvy-tool.json"]') as HTMLTextAreaElement;
    const manifest = { manifestVersion: 2, id: 'remote-hash', name: 'Remote hash', version: '1.0.0', description: 'Hash text on a remote service.', category: 'security', icon: 'Hash',
      owner: { name: 'Platform team' }, inputs: [{ id: 'text', kind: 'text' }], outputs: [{ id: 'sha256', kind: 'text' }],
      frontend: { type: 'form' }, backend: { type: 'http', url: 'https://hash.example.com', hosts: ['hash.example.com'] } };
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    await act(async () => { setter.call(area, '{ "manifestVersion": 2, "id": "Bad" }'); area.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(host!.textContent).toMatch(/name:/);
    await act(async () => { setter.call(area, JSON.stringify(manifest)); area.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(host!.textContent).toContain('✓ Valid: Remote hash 1.0.0');
    await act(async () => { button('Add')!.click(); });
    await until(() => host!.textContent!.includes('Live test'));
    const t = useStore.getState().userTools[0];
    expect(t).toMatchObject({ id: 'pkg-remote-hash', kind: 'package' });
    expect(t.pkg!.manifest.backend.url).toBe('https://hash.example.com');
    expect(useStore.getState().editingUserTool).toBe('pkg-remote-hash');
    expect(host!.textContent).toContain('What you trust');
    expect(host!.textContent).toContain('Sends your input to: https://hash.example.com');
    expect(host!.textContent).toContain('Live test');
    expect(host!.textContent).toContain('devvy-tool.mjs publish --to');
  });

  it('makes each kind of tool from the kind picker', async () => {
    await mount();
    await act(async () => { button('New tool')!.click(); });
    expect(host!.textContent).toContain('What kind of tool?');
    await act(async () => { (host!.querySelector('[aria-label="New HTTP service tool"]') as HTMLButtonElement).click(); });
    await wait();
    const http = useStore.getState().userTools[0];
    expect(http.kind).toBe('http');
    expect(http.allowNetwork).toBe(true);
    expect(host!.querySelector('[aria-label="URL"]')).toBeTruthy();
    expect(host!.textContent).toMatch(/CORS/);
    expect(host!.querySelector('[aria-label="Request preview"]')?.textContent).toMatch(/^POST https:\/\//);
    expect(host!.querySelector('[aria-label="Request preview"]')?.textContent).toContain('{ "text": "hello world" }');

    await act(async () => { (host!.querySelector('[aria-label="New tool"]') as HTMLButtonElement).click(); });
    await act(async () => { (host!.querySelector('[aria-label="New Web app tool"]') as HTMLButtonElement).click(); });
    await wait();
    const web = useStore.getState().userTools[1];
    expect(web.kind).toBe('webapp');
    expect(host!.querySelector('[aria-label="Web app address"]')).toBeTruthy();
    expect(host!.textContent).toContain('Third-party page');
    expect(host!.textContent).toContain('Load the web page');
  });
});
