/** The Cloud Files and Google Sheets screens mounted in jsdom against a stand-in for the backend, plus the sync chip a document tool embeds. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import type { Tool } from '~/core/types';
import type { CloudFile, SyncLink } from '~/connect/types';

const h = vi.hoisted(() => ({ api: {} as Record<string, any>, downloads: [] as { name: string; text?: string }[], toast: { success: [] as string[], error: [] as string[] } }));
vi.mock('~/components/ask', () => ({ askConfirm: vi.fn(async () => true), askText: vi.fn(async () => null), tell: vi.fn(async () => undefined) }));
vi.mock('~/connect/client', async (orig) => ({ ...(await orig<typeof import('~/connect/client')>()), connectApi: h.api }));
vi.mock('sonner', () => ({ toast: Object.assign((m: string) => h.toast.success.push(m), { success: (m: string) => h.toast.success.push(m), error: (m: string) => h.toast.error.push(m), message: (m: string) => h.toast.success.push(m), warning: () => undefined }), Toaster: () => null }));
vi.mock('~/lib/util', async (orig) => ({ ...(await orig<typeof import('~/lib/util')>()),
  download: (_b: Blob, name: string) => h.downloads.push({ name }), downloadText: (text: string, name: string) => h.downloads.push({ name, text }), copyText: async (t: string) => { h.downloads.push({ name: 'clipboard', text: t }); } }));

import { askConfirm, askText } from '~/components/ask';
import { ConnectError } from '~/connect/client';
import { DocumentLink } from '~/connect/link';
import { SyncChip } from '~/connect/SyncChip';
import { useConnect } from '~/connect/store';
import CloudFilesView from './_CloudFilesView';
import GoogleSheetsView from './_GoogleSheetsView';

const modules = import.meta.glob<{ default: Tool }>(['./*.ts', '!./*.test.ts', '!./_*'], { eager: true });
const tools = Object.values(modules).map((m) => m.default);

const ann = { id: 'google:1', provider: 'google' as const, name: 'Ann', email: 'ann@gmail.test', scopes: [], scope_mode: 'minimal' as const, storage: 'keychain' as const, needs_reconnect: false, connected_at: 1 };
const google = (accounts = [ann], over = {}) => ({ provider: 'google', name: 'Google Drive and Sheets', configured: true, missing: [], source: 'env', client_id: 'c', has_secret: true, secret: 'required',
  scope_mode: 'minimal', scopes: [], sharepoint: false, tenant: 'common', picker: true, redirect_uri: 'x', setup: [], revoke_note: '', env: { client_id: 'DEVVY_GOOGLE_CLIENT_ID', client_secret: null }, accounts, ...over });
const file = (name: string, over: Partial<CloudFile> = {}): CloudFile => ({ id: name, name, kind: 'file', mime: null, size: 10, modified: '2026-01-01T00:00:00Z', revision: 'v1',
  web_url: `https://example.test/${name}`, parent_id: null, path: null, native: null, can_edit: true, export_formats: [], ...over });
const SHEET = file('Budget', { id: 'sheet-1', native: 'gsheet', export_formats: ['xlsx', 'csv', 'pdf'] });
const WORKBOOK = { title: 'Budget', sheets: [
  { name: 'Plan', id: 1, cells: { A1: { v: 'Item', s: { b: true } }, B1: { v: 'Cost' }, A2: { v: 'Rent' }, B2: { v: 1200, w: '$1,200' }, B3: { f: '=SUM(B2:B2)', v: 1200, w: '$1,200' } }, frozen: { rows: 1, cols: 0 } },
  { name: 'Notes', id: 2, cells: { A1: { v: 'second tab' } } }] };
const link = (over: Partial<SyncLink> = {}): SyncLink => ({ id: 'L1', account_id: 'google:1', provider: 'google', local: { kind: 'file', path: '/Users/ann/Budget.xlsx', name: 'Budget.xlsx' }, remote_id: 'sheet-1',
  remote_name: 'Budget', remote_url: 'https://docs.google.com/x', mode: 'gsheet', format: 'xlsx', sheet: null, state: 'local_changes', last_synced: '2026-01-01T00:00:00Z', last_checked: null, last_error: null,
  paused: false, auto: { interval: 0, on_save: false }, created: 1, history: [{ at: '2026-01-01T00:00:00Z', action: 'linked', detail: 'Downloaded the cloud version' }], ...over });

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  for (const k of Object.keys(h.api)) delete h.api[k];
  h.downloads.length = 0; h.toast.success.length = 0; h.toast.error.length = 0;
  useConnect.setState({ providers: [], links: [], loaded: false, error: null, storage: null });
  h.api.providers = vi.fn(async () => ({ storage: null, providers: [google()] }));
  h.api.links = vi.fn(async () => ({ links: [] }));
});
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); document.body.innerHTML = ''; localStorage.clear(); vi.restoreAllMocks(); });
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); });
async function mount(el: ReactElement) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(Tooltip.Provider, null, el)); });
  await settle();
}
const page = () => document.body.textContent ?? '';
const button = (label: string) => [...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label) as HTMLButtonElement;
const click = async (el: Element | undefined | null) => { expect(el, 'element to click').toBeTruthy(); await act(async () => { el!.dispatchEvent(new MouseEvent('click', { bubbles: true })); }); await settle(); };
const choose = async (input: HTMLInputElement, f: File) => { Object.defineProperty(input, 'files', { value: [f], configurable: true }); await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); }); await settle(); };
const props = { tabId: 't', fullscreen: false };

describe('tool definitions', () => {
  it('are in Sheets & Office, need the backend, and carry complete help', () => {
    expect(tools.map((t) => t.id).sort()).toEqual(['cloud-files', 'google-sheets']);
    for (const t of tools) {
      expect(t.category).toBe('office');
      expect(t.needsBackend).toBe(true);
      expect(t.view).toBeTypeOf('function');
      expect(t.help?.summary?.length ?? 0).toBeGreaterThan(80);
      expect(t.help?.steps?.length ?? 0).toBeGreaterThanOrEqual(3);
      expect(t.help?.notes?.length ?? 0).toBeGreaterThanOrEqual(5);
      expect(t.aliases?.length ?? 0).toBeGreaterThanOrEqual(3);
    }
    const sheets = tools.find((t) => t.id === 'google-sheets')!;
    expect(sheets.help!.notes!.join(' ')).toContain('not live co-editing');
  });
});

describe('Cloud Files screen', () => {
  beforeEach(() => {
    h.api.list = vi.fn(async () => ({ items: [file('Team', { kind: 'folder' }), file('report.pdf'), SHEET], next: null }));
  });

  it('lists files and enables actions for the selection', async () => {
    await mount(createElement(CloudFilesView, props));
    expect([...document.querySelectorAll('[data-file]')].map((e) => e.getAttribute('data-file'))).toEqual(['Team', 'report.pdf', 'Budget']);
    expect(button('Download').disabled).toBe(true);
    await click(document.querySelector('[data-file="report.pdf"]'));
    expect(button('Download').disabled).toBe(false);

    h.api.download = vi.fn(async () => new Blob(['%PDF']));
    await click(button('Download'));
    expect(h.api.download).toHaveBeenCalledWith('google:1', 'report.pdf', undefined);
    expect(h.downloads[0].name).toBe('report.pdf');

    h.api.share = vi.fn(async (_a: string, _id: string, pub: boolean) => ({ url: pub ? 'https://public.test/x' : 'https://example.test/report.pdf', public: pub }));
    await click(button('Copy link'));
    expect(h.api.share).toHaveBeenCalledWith('google:1', 'report.pdf', false);
    expect(h.downloads.at(-1)).toEqual({ name: 'clipboard', text: 'https://example.test/report.pdf' });
    const confirm = vi.mocked(askConfirm).mockClear().mockResolvedValue(false);
    await click(button('Public link'));                                       // asks first; declined, so nothing is shared
    expect((confirm.mock.calls[0][0] as { title: string }).title).toContain('anyone who has it');
    expect(h.api.share).toHaveBeenCalledTimes(1);
  });

  it('downloads a Google file in the chosen format', async () => {
    await mount(createElement(CloudFilesView, props));
    await click(document.querySelector('[data-file="Budget"]'));
    h.api.download = vi.fn(async () => new Blob(['PK']));
    await click(button('Download'));
    expect(h.api.download).toHaveBeenCalledWith('google:1', 'sheet-1', 'xlsx');
    expect(h.downloads[0].name).toBe('Budget.xlsx');
  });

  it('uploads into the current folder, renames, and deletes only after confirming', async () => {
    await mount(createElement(CloudFilesView, props));
    h.api.upload = vi.fn(async () => file('new.txt'));
    await choose(document.querySelector('[data-testid="upload"]') as HTMLInputElement, new File(['hi'], 'new.txt'));
    expect(h.api.upload.mock.calls[0].slice(0, 3)).toEqual(['google:1', null, 'new.txt']);
    expect(h.toast.success).toContain('Uploaded new.txt');
    expect(h.api.list.mock.calls.length).toBeGreaterThan(1);                  // the list is reloaded

    await click(document.querySelector('[data-file="report.pdf"]'));
    vi.mocked(askText).mockResolvedValue('final.pdf');
    h.api.rename = vi.fn(async () => file('final.pdf'));
    await click(button('Rename'));
    expect(h.api.rename).toHaveBeenCalledWith('google:1', 'report.pdf', 'final.pdf');

    await click(document.querySelector('[data-file="report.pdf"]'));
    h.api.remove = vi.fn(async () => ({ ok: true, trash: true }));
    const confirm = vi.mocked(askConfirm).mockClear().mockResolvedValue(false);
    await click(button('Delete'));
    expect(h.api.remove).not.toHaveBeenCalled();
    confirm.mockResolvedValue(true);
    await click(button('Delete'));
    expect((confirm.mock.calls[1][0] as { body: string }).body).toContain('can be restored');
    expect(h.api.remove).toHaveBeenCalledWith('google:1', 'report.pdf');
  });

  it('shows a provider error in plain words', async () => {
    h.api.list = vi.fn(async () => { throw new ConnectError('Google no longer accepts this connection. Connect the account again.', 401, 'reconnect_required'); });
    await mount(createElement(CloudFilesView, props));
    expect(page()).toContain('Could not list files');
    expect(page()).toContain('Connect the account again');
  });
});

describe('Google Sheets screen', () => {
  beforeEach(() => {
    h.api.sheetsRead = vi.fn(async () => ({ file: SHEET, workbook: WORKBOOK }));
    localStorage.setItem('devvy:google-sheets:last', JSON.stringify({ account: 'google:1', id: 'sheet-1' }));
  });

  it('says what is missing when Google is not set up', async () => {
    h.api.providers = vi.fn(async () => ({ storage: null, providers: [google([], { configured: false, missing: ['DEVVY_GOOGLE_CLIENT_ID', 'DEVVY_GOOGLE_CLIENT_SECRET'] })] }));
    await mount(createElement(GoogleSheetsView, props));
    expect(page()).toContain('No Google account is connected');
    expect(page()).toContain('DEVVY_GOOGLE_CLIENT_ID and DEVVY_GOOGLE_CLIENT_SECRET must be set');
  });

  it('previews the sheet that was open last time and switches tabs', async () => {
    await mount(createElement(GoogleSheetsView, props));
    expect(h.api.sheetsRead).toHaveBeenCalledWith('google:1', 'sheet-1');
    expect(document.querySelector('[data-testid="title"]')!.textContent).toBe('Budget');
    const cells = [...document.querySelectorAll('[data-testid="preview"] tbody td')].map((td) => td.textContent);
    expect(cells).toEqual(['Item', 'Cost', 'Rent', '$1,200', '', '$1,200']);
    expect(document.querySelector('[data-testid="preview"] tbody tr:nth-child(3) td:nth-child(3)')!.getAttribute('title')).toBe('=SUM(B2:B2)');
    expect(page()).toContain('3 rows × 2 columns');
    expect(page()).toContain('Sync is not live co-editing');
    await click([...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent === 'Notes'));
    expect(document.querySelector('[data-testid="preview"] tbody td')!.textContent).toBe('second tab');
  });

  it('downloads XLSX through Google and CSV of the tab being shown', async () => {
    await mount(createElement(GoogleSheetsView, props));
    h.api.download = vi.fn(async () => new Blob(['PK']));
    await click(button('XLSX'));
    expect(h.api.download).toHaveBeenCalledWith('google:1', 'sheet-1', 'xlsx');
    await click(button('CSV of this sheet'));
    expect(h.downloads).toEqual([{ name: 'Budget.xlsx' }, { name: 'Budget - Plan.csv', text: 'Item,Cost\nRent,"$1,200"\n,"$1,200"\n' }]);
  });

  it('sends a CSV into the tab being shown with the revision it was read at', async () => {
    await mount(createElement(GoogleSheetsView, props));
    h.api.sheetsPush = vi.fn(async () => ({ id: 'sheet-1', cells: 3, file: SHEET }));
    await choose(document.querySelector('[data-testid="push-file"]') as HTMLInputElement, new File(['a,b\n1,2\n'], 'plan.csv'));
    const [account, sent, opts] = h.api.sheetsPush.mock.calls[0];
    expect([account, sent.name, opts]).toEqual(['google:1', 'plan.csv', { id: 'sheet-1', sheet: 'Plan', ifRevision: 'v1' }]);
    expect(h.toast.success).toContain('3 cells updated in "Plan"');
    expect(h.api.sheetsRead).toHaveBeenCalledTimes(2);                        // reloaded afterwards
  });

  it('asks before replacing the whole spreadsheet, and before sending over somebody else\'s newer edit', async () => {
    await mount(createElement(GoogleSheetsView, props));
    const confirm = vi.mocked(askConfirm).mockClear().mockResolvedValue(false);
    const said = (i: number) => { const o = confirm.mock.calls[i][0] as { title: string; body?: string }; return `${o.title} ${o.body ?? ''}`; };
    h.api.sheetsPush = vi.fn(async () => { throw new ConnectError('The Google Sheet changed since it was last read.', 409, 'conflict'); });
    const input = document.querySelector('[data-testid="push-file"]') as HTMLInputElement;
    await choose(input, new File(['PK'], 'all.xlsx'));
    expect(said(0)).toContain('Sheets that are not in the file are removed');
    expect(h.api.sheetsPush).not.toHaveBeenCalled();
    await choose(input, new File(['a\n'], 'plan.csv'));                       // a conflict: declined, so it reloads instead of sending
    expect(said(1)).toContain('edited after it was loaded here');
    expect(h.api.sheetsPush).toHaveBeenCalledTimes(1);
    expect(h.api.sheetsRead).toHaveBeenCalledTimes(2);
  });

  it('creates a new Google Sheet from a file and opens it', async () => {
    await mount(createElement(GoogleSheetsView, props));
    h.api.sheetsPush = vi.fn(async () => ({ id: 'new-1', cells: 4, file: file('Q1 sales', { id: 'new-1', native: 'gsheet' }), created: true }));
    await choose(document.querySelector('[data-testid="new-from-file"]') as HTMLInputElement, new File(['PK'], 'Q1 sales.xlsx'));
    expect(h.api.sheetsPush.mock.calls[0].length).toBe(2);                    // no id: a new spreadsheet
    expect(h.api.sheetsRead).toHaveBeenLastCalledWith('google:1', 'new-1');
    expect(h.toast.success).toContain('Created the Google Sheet "Q1 sales"');
  });

  it('shows the links of this sheet with status and history, and syncs one', async () => {
    h.api.links = vi.fn(async () => ({ links: [link(), link({ id: 'other', remote_id: 'another-sheet' })] }));
    await mount(createElement(GoogleSheetsView, props));
    const rows = [...document.querySelectorAll('[data-testid="sync"] [data-link]')];
    expect(rows.map((r) => r.getAttribute('data-link'))).toEqual(['L1']);
    expect(rows[0].textContent).toContain('/Users/ann/Budget.xlsx');
    expect(rows[0].textContent).toContain('Local changes');
    expect(rows[0].textContent).toContain('Downloaded the cloud version');
    expect(page()).toContain('needs the desktop app');                        // this test runs as a browser
    h.api.linkSync = vi.fn(async () => ({ state: 'pushed', message: '', link: link({ state: 'in_sync' }) }));
    await click([...rows[0].querySelectorAll('button')].find((b) => b.textContent === 'Sync'));
    expect(h.api.linkSync).toHaveBeenCalledWith('L1', undefined, 'both');
    expect(h.toast.success).toContain('Sent local changes to the cloud');
    expect(document.querySelector('[data-link="L1"]')!.textContent).toContain('In sync');
  });

  it('walks a sync conflict through the dialog and resolves with the chosen cells', async () => {
    h.api.links = vi.fn(async () => ({ links: [link()] }));
    await mount(createElement(GoogleSheetsView, props));
    const conflict = { remote_revision: 'v7', remote_modified: null, remote_name: 'Budget', local_modified: null, can_merge: true, stale: false,
      merge: { auto_local: 0, auto_remote: 0, total: 1, warnings: [], conflicts: [{ id: 'Plan!B2', kind: 'content', sheet: 'Plan', cell: 'B2', base: { text: '1200' }, local: { text: '1300' }, remote: { text: '1250' }, choice: null }] } };
    h.api.linkSync = vi.fn(async () => ({ state: 'conflict', message: '', link: link({ state: 'conflict' }), conflict }));
    h.api.linkResolve = vi.fn(async () => ({ state: 'merged', message: '', link: link({ state: 'in_sync' }) }));
    await click([...document.querySelectorAll('[data-link="L1"] button')].find((b) => b.textContent === 'Sync'));
    await settle();
    expect(page()).toContain('Conflict: Budget.xlsx');
    await click(document.querySelector('input[aria-label="Plan · B2: keep mine"]'));
    await click(button('Merge'));
    await settle();
    expect(h.api.linkResolve).toHaveBeenCalledWith('L1', 'merge', { choices: { 'Plan!B2': 'local' }, remoteRevision: 'v7' });
    expect(h.toast.success).toContain('Merged local and cloud changes');
  });
});

describe('sync chip for a document tool', () => {
  it('shows the state and syncs through the document link', async () => {
    const doc = { content: 'v1' };
    const api: any = {
      link: vi.fn(async () => link({ local: { kind: 'app', name: 'Budget.xlsx', doc: 'tab-1' }, state: 'local_changes' })),
      linkSync: vi.fn(async () => ({ state: 'pushed', message: '', link: link({ local: { kind: 'app', name: 'Budget.xlsx', doc: 'tab-1' }, state: 'in_sync' }) })),
    };
    const dl = await DocumentLink.attach('L1', { name: 'Budget.xlsx', doc: 'tab-1', getContent: () => new TextEncoder().encode(doc.content), applyContent: () => undefined }, api);
    await mount(createElement(SyncChip, { link: dl }));
    const chip = document.querySelector('[data-sync-state]')!;
    expect(chip.getAttribute('data-sync-state')).toBe('local_changes');
    expect(chip.textContent).toContain('Local changes');
    await click(button('Sync now'));
    expect(api.linkSync).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-sync-state]')!.getAttribute('data-sync-state')).toBe('in_sync');
    expect(h.toast.success).toContain('Sent your changes to the cloud');
    dl.dispose();
  });
});
