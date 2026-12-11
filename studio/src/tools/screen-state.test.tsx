/**
 * Screens of their own that save their state with the tab (state/screenState.ts): each one starts from a
 * saved state (a collection item, or the tab it is a copy of), publishes what it holds in the same shape,
 * and keeps secrets out of what is saved. One row per screen.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import type React from 'react';
import type { ComponentType } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ToolViewProps } from '~/core/types';
import { getTool } from '~/core/registry';
import { useStore } from '~/state/store';
import { currentScreenState, resetScreenStates, screenStart, seedScreenState, SCREEN_SECRET_KEY, type ScreenState } from '~/state/screenState';
import { seedOver } from '~/state/screenSeed';
import { sampleDraft } from './business/_docs';
import { SAMPLE_NOTEBOOK } from './data/_NotebookView';
import { newUserTool } from '~/usertools/convert';
vi.setConfig({ testTimeout: 60000 });

vi.mock('~/workbench/Workbench', () => ({
  PaneHead: ({ title, children, right }: { title: string; children?: React.ReactNode; right?: React.ReactNode }) => <div><span>{title}</span>{children}{right}</div>,
  Handle: () => <div />,
}));
vi.mock('~/workbench/monaco', () => ({ monaco: { editor: { setTheme: () => {}, defineTheme: () => {}, colorize: async () => '' }, languages: { getLanguages: () => [], register: () => {}, setMonarchTokensProvider: () => {}, setLanguageConfiguration: () => {} } } }));
// Charts draw on a canvas, which jsdom does not have.
vi.mock('echarts', () => ({ init: () => ({ setOption: () => {}, clear: () => {}, dispose: () => {}, resize: () => {}, getDataURL: () => '', renderToSVGString: () => '' }) }));
vi.mock('@monaco-editor/react', () => ({ default: () => null, Editor: () => null, DiffEditor: () => null, loader: { config: () => {} }, useMonaco: () => null }));

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView ??= () => {};
  HTMLCanvasElement.prototype.getContext = (() => null) as any;
});

let root: Root | null = null, host: HTMLDivElement | null = null;
const unmount = () => { act(() => root?.unmount()); host?.remove(); root = null; host = null; };
afterEach(() => { unmount(); localStorage.clear(); resetScreenStates(); vi.unstubAllGlobals(); });

async function mount(toolId: string, tabId: string) {
  unmount();
  const View = (await getTool(toolId)!.view!()).default as ComponentType<ToolViewProps>;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<Tooltip.Provider><View tabId={tabId} fullscreen={false} /></Tooltip.Provider>); });
  await act(async () => { await new Promise((r) => setTimeout(r, 80)); });
  return host;
}

interface Case {
  tool: string;
  seed: ScreenState;
  /** What the screen publishes after starting from the seed (a subset). */
  publishes: ScreenState;
  /** Text the screen shows once restored. */
  shows?: string[];
  /** Secret values that must stay in the tab and never be in the saved state. */
  secrets?: string[];
  before?: () => void;
}

const draft = { ...sampleDraft('quote-generator'), number: 'QUO-0777' };
const CASES: Case[] = [
  { tool: 'regex-studio', seed: { pattern: 'a+b', flags: 'g', text: 'aab xab', replacement: 'X', tab: 'replace', lang: 'python' },
    publishes: { pattern: 'a+b', flags: 'g', text: 'aab xab', replacement: 'X', tab: 'replace', lang: 'python' } },
  { tool: 'diff-tool', seed: { left: 'one\ntwo', right: 'one\nthree', layout: 'inline', whitespace: 'all', ignoreCase: true },
    publishes: { left: 'one\ntwo', right: 'one\nthree', layout: 'inline', whitespace: 'all', ignoreCase: true } },
  { tool: 'json-explorer', seed: { text: '{"a":1}', tab: 'query', lang: 'jq', exprs: { jq: '.a' }, indent: '4' },
    publishes: { text: '{"a":1}', tab: 'query', lang: 'jq', indent: '4', exprs: { jq: '.a' } } },
  { tool: 'json-explorer', seed: { text: '', file: 'huge.json' }, publishes: { text: '' }, shows: ['Choose the file again: huge.json'] },
  { tool: 'cheatsheets', seed: { id: 'typescript', query: '' }, publishes: { id: 'typescript', query: '' } },
  { tool: 'key-events', seed: { showUp: true, showRepeat: true }, publishes: { showUp: true, showRepeat: true } },
  { tool: 'code-playground', seed: { code: { html: '<p>hi</p>', css: 'p{}', js: 'let a = 1', lang: 'ts' }, layout: 'rows', auto: false, tab: 'css' },
    publishes: { code: { html: '<p>hi</p>', css: 'p{}', js: 'let a = 1', lang: 'ts' }, layout: 'rows', auto: false, tab: 'css' } },
  { tool: 'totp', seed: { issuer: 'Acme', account: 'me@example.com', digits: 8, period: 60, algorithm: 'SHA256', [SCREEN_SECRET_KEY]: { secret: 'JBSWY3DPEHPK3PXP' } },
    publishes: { issuer: 'Acme', account: 'me@example.com', digits: 8, period: 60, algorithm: 'SHA256' }, secrets: ['JBSWY3DPEHPK3PXP'] },
  { tool: 'business-documents', seed: { draft }, publishes: { draft: { type: 'quote-generator', number: 'QUO-0777' } }, shows: ['QUO-0777'] },
  { tool: 'cloud-files', seed: { account: 'acct-1', path: [{ id: 'f1', name: 'Reports' }] }, publishes: { path: [{ id: 'f1', name: 'Reports' }] },
    before: () => vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 }))) },
  { tool: 'google-sheets', seed: { account: 'acct-1', id: 'sheet-1', tab: 2 }, publishes: { account: 'acct-1', id: 'sheet-1', tab: 2 },
    before: () => vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 }))) },
  { tool: 'csv-charts', seed: { csv: 'month,sales\nJan,3\nFeb,5', type: 'line', title: 'Sales', smooth: false, yNames: ['sales'] },
    publishes: { csv: 'month,sales\nJan,3\nFeb,5', type: 'line', title: 'Sales', smooth: false, yNames: ['sales'] } },
  { tool: 'csv-charts', seed: { csv: '', file: 'big.csv', type: 'bar' }, publishes: { csv: '' }, shows: ['Choose the file again: big.csv'] },
  { tool: 'csv-grid', seed: { data: 'name,age\nAda,36\nAlan,41', name: 'people.csv', header: true, query: 'Ada' },
    publishes: { name: 'people.csv', query: 'Ada', header: true }, shows: ['people.csv'] },
  { tool: 'csv-grid', seed: { data: '', name: 'giant.csv' }, publishes: { data: '' }, shows: ['Choose the file again: giant.csv'] },
  { tool: 'data-profiler', seed: { text: 'a,b\n1,2\n3,4', label: 'Pasted data', file: '' }, publishes: { text: 'a,b\n1,2\n3,4', label: 'Pasted data' }, shows: ['Pasted data'] },
  { tool: 'data-profiler', seed: { text: '', label: '', file: 'sales.xlsx' }, publishes: { file: 'sales.xlsx' }, shows: ['Choose the file again: sales.xlsx'] },
  { tool: 'dataframe-studio', seed: { cells: [{ id: 'c1', code: 'df.head()' }], timeout: '60', files: ['orders.csv'] },
    // Without Python (as in tests) the screen asks for it first; the note on the files shows once Python is there.
    publishes: { cells: [{ id: 'c1', code: 'df.head()' }], timeout: '60', files: ['orders.csv'] },
    before: () => vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 }))) },
  { tool: 'notebook-viewer', seed: { text: SAMPLE_NOTEBOOK, name: 'sales.ipynb', showCode: false },
    publishes: { text: SAMPLE_NOTEBOOK, name: 'sales.ipynb', showCode: false, showOutputs: true }, shows: ['sales.ipynb'] },
  { tool: 'sql-on-files', seed: { sql: 'select 1', rows: '50', files: ['a.csv', 'b.parquet'] }, publishes: { sql: 'select 1', rows: '50', files: ['a.csv', 'b.parquet'] },
    before: () => vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 }))) },
  { tool: 'file-encryption', seed: { mode: 'decrypt', rounds: 'pbkdf2-600k', file: 'report.pdf.enc', [SCREEN_SECRET_KEY]: { pass: 'hunter2-secret', confirm: '' } },
    publishes: { mode: 'decrypt', rounds: 'pbkdf2-600k', file: 'report.pdf.enc' }, shows: ['Choose the file again: report.pdf.enc'], secrets: ['hunter2-secret'] },
  { tool: 'folder-analysis', seed: { entries: [{ path: 'site/a.txt', size: 10 }, { path: 'site/img/b.png', size: 2048 }], folder: 'site', tab: 'types', query: '' },
    publishes: { entries: [{ path: 'site/a.txt', size: 10 }, { path: 'site/img/b.png', size: 2048 }], folder: 'site', tab: 'types' }, shows: ['Total size', '.png'] },
  { tool: 'zip-tools', seed: { tab: 'open', create: { name: 'backup', kind: 'tar', level: '9' }, open: { file: 'photos.zip', filter: 'jpg', flatten: true }, [SCREEN_SECRET_KEY]: { create: 'zip-pass-1', open: 'zip-pass-2' } },
    publishes: { tab: 'open', create: { name: 'backup', kind: 'tar', level: '9' }, open: { file: 'photos.zip', filter: 'jpg', flatten: true } },
    shows: ['Choose the file again: photos.zip'], secrets: ['zip-pass-1', 'zip-pass-2'] },
  { tool: 'speed-test', seed: { server: 'custom', down: 'http://speed.lan/down?bytes={bytes}', up: 'http://speed.lan/up', streams: '3', seconds: '5', upload: false },
    publishes: { server: 'custom', down: 'http://speed.lan/down?bytes={bytes}', up: 'http://speed.lan/up', streams: '3', seconds: '5', upload: false } },
  { tool: 'ssh-commands', seed: { task: 'scp', os: 'linux', values: {}, paste: '', advanced: true }, publishes: { task: 'scp', os: 'linux', advanced: true } },
  { tool: 'ssh-runner', seed: { hosts: 'deploy@web1\ndeploy@web2', command: 'df -h', limit: 3, timeout: 20, auth: 'password', [SCREEN_SECRET_KEY]: { password: 'runner-pass' } },
    publishes: { hosts: 'deploy@web1\ndeploy@web2', command: 'df -h', limit: 3, timeout: 20, auth: 'password' }, secrets: ['runner-pass'] },
  { tool: 'sftp-browser', seed: { adhoc: 'deploy@web1', auth: 'password', folder: '/var/www', [SCREEN_SECRET_KEY]: { password: 'sftp-pass' } },
    publishes: { adhoc: 'deploy@web1', auth: 'password', folder: '/var/www' }, secrets: ['sftp-pass'] },
  { tool: 'latex-studio', seed: { src: '\\documentclass{article}\\begin{document}Hi\\end{document}', side: 'pdf', attached: ['fig.png'] },
    publishes: { src: '\\documentclass{article}\\begin{document}Hi\\end{document}', side: 'pdf', attached: ['fig.png'] }, shows: ['Choose the file again: fig.png'],
    before: () => vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 }))) },
  { tool: 'mermaid-studio', seed: { code: 'graph TD\n  A-->B', theme: 'dark', scale: '3' }, publishes: { code: 'graph TD\n  A-->B', theme: 'dark', scale: '3' } },
  { tool: 'qr-reader', seed: { source: 'picture', keepGoing: true, results: [{ text: 'hello from a code', format: 'QR code', at: 1, from: 'scan.png' }] },
    publishes: { source: 'picture', keepGoing: true, results: [{ text: 'hello from a code', format: 'QR code' }] }, shows: ['hello from a code'] },
  { tool: 'workflows', seed: { workflow: 'wf-saved' }, publishes: { workflow: 'wf-saved' } },
  { tool: 'tool-builder', seed: { tool: 'ut-two' }, publishes: { tool: 'ut-two' },
    before: () => useStore.setState({ userTools: [{ ...newUserTool(), id: 'ut-one', name: 'One' }, { ...newUserTool(), id: 'ut-two', name: 'Two' }], editingUserTool: 'ut-one' }) },
];

describe('screens that save their state with the tab', () => {
  it.each(CASES.map((c, i) => [`${c.tool} #${i}`, c] as const))('%s starts from a saved state and publishes it', async (_name, c) => {
    expect(getTool(c.tool)?.savesState, c.tool).toBe(true);
    c.before?.();
    const tabId = `t-${c.tool}`;
    seedScreenState(tabId, c.seed);
    const el = await mount(c.tool, tabId);
    const saved = currentScreenState(tabId)!;
    expect(saved).toMatchObject(c.publishes);
    expect(saved).not.toHaveProperty(SCREEN_SECRET_KEY);
    for (const s of c.shows ?? []) expect(el.textContent, s).toContain(s);
    for (const s of c.secrets ?? []) {
      expect(JSON.stringify(saved)).not.toContain(s);
      // The secret stays with the tab (a copy of the tab gets it).
      expect(JSON.stringify(screenStart(tabId))).toContain(s);
    }
    // Saved items travel as JSON.
    expect(JSON.parse(JSON.stringify(saved))).toEqual(saved);
    expect(JSON.stringify(saved).length).toBeLessThan(1024 * 1024);
  });

  it.each([...new Set(CASES.map((c) => c.tool))])('%s starts as usual from a state of the wrong shape', async (tool) => {
    CASES.find((c) => c.tool === tool)?.before?.();
    const tabId = `bad-${tool}`;
    seedScreenState(tabId, { text: 42, code: [1], tab: 'nope', entries: 'x', results: {}, cells: 7, values: [], draft: { type: 'nope' }, path: 'x', [SCREEN_SECRET_KEY]: 5 });
    await mount(tool, tabId);
    const saved = currentScreenState(tabId);
    expect(saved && typeof saved === 'object').toBe(true);
    expect(saved).not.toHaveProperty(SCREEN_SECRET_KEY);
  });

  it('TOTP: a saved item (no secret) starts with a new secret, not an empty one', async () => {
    seedScreenState('totp-saved', { issuer: 'Acme' });
    await mount('totp', 'totp-saved');
    const secret = (screenStart('totp-saved') as any)[SCREEN_SECRET_KEY].secret;
    expect(secret).toMatch(/^[A-Z2-7]{16,}$/);
  });

  it('seedOver keeps the base where the saved value has another type or fails its check', () => {
    expect(seedOver({ a: 'x', n: 1, list: [] as string[], k: 'one' }, { a: 3, n: Infinity, list: 'no', k: 'three', extra: 1 }, { k: (v) => v === 'one' || v === 'two' }))
      .toEqual({ a: 'x', n: 1, list: [], k: 'one' });
    expect(seedOver({ a: 'x', k: 'one' }, { a: 'y', k: 'two' }, { k: (v) => v === 'two' })).toEqual({ a: 'y', k: 'two' });
  });
});
