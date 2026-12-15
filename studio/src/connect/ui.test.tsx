/** The connection dialogs mounted in jsdom against a stand-in for the backend. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import type { CloudFile, ConflictInfo, ProviderInfo } from './types';

const h = vi.hoisted(() => ({ api: {} as Record<string, any> }));
vi.mock('./client', async (orig) => ({ ...(await orig<typeof import('./client')>()), connectApi: h.api }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), message: vi.fn(), warning: vi.fn() }), Toaster: () => null }));

import { CloudBrowserDialog, type CloudPick } from './CloudBrowser';
import { ConflictDialog, SaveConflictDialog, type ConflictChoice } from './ConflictDialog';
import { ConnectionsPanel } from './Connections';
import { connectAccount, useConnect } from './store';
import { FILE_TYPES } from '~/platform/files';

const provider = (over: Partial<ProviderInfo>): ProviderInfo => ({
  provider: 'google', name: 'Google Drive and Sheets', configured: true, missing: [], source: 'env', client_id: 'cid', has_secret: true, secret: 'required',
  scope_mode: 'minimal', scopes: [], sharepoint: false, tenant: 'common', picker: true, redirect_uri: 'http://127.0.0.1:8001/api/connect/google/callback',
  setup: ['Create a project.', 'Create an OAuth client ID of type Desktop app.'], revoke_note: '', env: { client_id: 'DEVVY_GOOGLE_CLIENT_ID', client_secret: 'DEVVY_GOOGLE_CLIENT_SECRET' }, accounts: [], ...over,
});
const ann = { id: 'google:1', provider: 'google' as const, name: 'Ann', email: 'ann@gmail.test', scopes: [], scope_mode: 'minimal' as const, storage: 'keychain' as const, needs_reconnect: false, connected_at: 1 };
const dbx = { ...ann, id: 'dropbox:1', provider: 'dropbox' as const, email: 'ann@dropbox.test' };
const file = (name: string, over: Partial<CloudFile> = {}): CloudFile => ({ id: name, name, kind: 'file', mime: null, size: 1200, modified: '2026-01-01T00:00:00Z', revision: 'r1',
  web_url: null, parent_id: null, path: null, native: null, can_edit: true, export_formats: [], ...over });

let root: Root | null = null, host: HTMLDivElement;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  for (const k of Object.keys(h.api)) delete h.api[k];
  useConnect.setState({ providers: [], links: [], loaded: false, error: null, storage: null });
});
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); document.body.innerHTML = ''; localStorage.clear(); });
async function mount(el: ReactElement) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(Tooltip.Provider, null, el)); });
  await settle();
}
const settle = () => act(async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0)); });
const page = () => document.body.textContent ?? '';
const button = (label: string) => [...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label) as HTMLButtonElement;
const click = async (el: Element | undefined | null) => { expect(el, 'element to click').toBeTruthy(); await act(async () => { el!.dispatchEvent(new MouseEvent('click', { bubbles: true })); }); await settle(); };
const dblclick = async (el: Element) => { await act(async () => { el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); }); await settle(); };
const type = async (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => { setter.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); });
};

describe('Connections', () => {
  it('says exactly what to set up for a provider that is not configured', async () => {
    h.api.providers = vi.fn(async () => ({ storage: { kind: 'keychain', persistent: true }, providers: [
      provider({ configured: false, source: null, client_id: null, has_secret: false, missing: ['DEVVY_GOOGLE_CLIENT_ID', 'DEVVY_GOOGLE_CLIENT_SECRET'] }),
      provider({ provider: 'dropbox', name: 'Dropbox', secret: 'optional', accounts: [dbx] }),
    ] }));
    h.api.links = vi.fn(async () => ({ links: [] }));
    await mount(createElement(ConnectionsPanel));
    const g = document.querySelector('[data-provider="google"]')!;
    expect(g.textContent).toContain('Not set up');
    expect(g.textContent).toContain('DEVVY_GOOGLE_CLIENT_ID and DEVVY_GOOGLE_CLIENT_SECRET');
    expect([...g.querySelectorAll('button')].find((b) => b.textContent?.includes('Connect'))!.disabled).toBe(true);
    const d = document.querySelector('[data-provider="dropbox"]')!;
    expect(d.textContent).toContain('ann@dropbox.test');
    expect(d.textContent).toContain('in the system keychain');
    expect(page()).toContain('never sees your password');
    // "Use my own client ID" shows the provider steps and the redirect URI, and saves through the backend.
    await click([...g.querySelectorAll('button')].find((b) => b.textContent?.includes('Use my own client ID')));
    expect(g.textContent).toContain('Create an OAuth client ID of type Desktop app.');
    expect(g.textContent).toContain('http://127.0.0.1:8001/api/connect/google/callback');
    h.api.setConfig = vi.fn(async () => provider({}));
    const [clientId, secret] = [...g.querySelectorAll('input')] as HTMLInputElement[];
    expect(secret.type).toBe('password');
    await type(clientId, ' my-id.apps.googleusercontent.com ');
    await type(secret, 's3cret');
    await click([...g.querySelectorAll('button')].find((b) => b.textContent === 'Save'));
    expect(h.api.setConfig).toHaveBeenCalledWith('google', { client_id: 'my-id.apps.googleusercontent.com', scopes: 'minimal', sharepoint: false, client_secret: 's3cret' });
  });

  it('macOS: offers Unlock for sign-ins an older version left in the keychain, and asks nothing before', async () => {
    let legacy = true;
    const storage = () => (legacy
      ? { kind: 'encrypted-file', persistent: true, keychain: 'locked-legacy', legacy: true, message: 'Secrets saved by an older version are in the macOS keychain. Unlock them once (macOS asks for your Mac password), or start fresh.' }
      : { kind: 'encrypted-file', persistent: true, keychain: 'not-used', legacy: false, message: '' });
    h.api.providers = vi.fn(async () => ({ storage: storage(), providers: [provider({ accounts: [{ ...ann, storage: 'encrypted-file' }] })] }));
    h.api.links = vi.fn(async () => ({ links: [] }));
    h.api.keychainRetry = vi.fn();
    h.api.legacyUnlock = vi.fn(async () => { legacy = false; return storage(); });
    h.api.legacyFresh = vi.fn();
    await mount(createElement(ConnectionsPanel));
    const note = document.querySelector('[data-testid="connect-legacy"]')!;
    expect(note.textContent).toContain('Unlock them once');
    expect(page()).not.toContain('Always Allow');
    expect(page()).toContain('encrypted on this device');
    expect(h.api.legacyUnlock).not.toHaveBeenCalled();
    await click(document.querySelector('[data-testid="connect-legacy-unlock"]'));
    expect(h.api.legacyUnlock).toHaveBeenCalledTimes(1);
    expect(h.api.legacyFresh).not.toHaveBeenCalled();
    expect(h.api.keychainRetry).not.toHaveBeenCalled();
    expect(document.querySelector('[data-testid="connect-legacy"]')).toBeNull();
  });

  it('warns when sign-ins cannot be kept, lists links, and says sync is not live editing', async () => {
    h.api.providers = vi.fn(async () => ({ storage: { kind: 'memory', persistent: false }, providers: [provider({ accounts: [{ ...ann, storage: 'memory', needs_reconnect: true }] })] }));
    h.api.links = vi.fn(async () => ({ links: [{ id: 'L1', account_id: 'google:1', provider: 'google', local: { kind: 'file', path: '/Users/ann/stock.xlsx', name: 'stock.xlsx' }, remote_id: 'r',
      remote_name: 'Stock', remote_url: null, mode: 'gsheet', format: 'xlsx', sheet: null, state: 'conflict', last_synced: null, last_checked: null, last_error: null, paused: false,
      auto: { interval: 300, on_save: false }, created: 1, history: [] }] }));
    await mount(createElement(ConnectionsPanel));
    expect(page()).toContain('No system keychain is available');
    expect(page()).toContain('in memory only: connect again after a restart');
    expect(page()).toContain('Connect again');
    const row = document.querySelector('[data-link="L1"]')!;
    expect(row.textContent).toContain('stock.xlsx');
    expect(row.textContent).toContain('/Users/ann/stock.xlsx');
    expect(row.textContent).toContain('Conflict');
    expect(page()).toContain('Sync is not live co-editing');
  });

  it('reports a backend that is not running', async () => {
    h.api.providers = vi.fn(async () => { throw new Error('Backend not connected. Start the Devvy backend to use this tool.'); });
    h.api.links = vi.fn(async () => ({ links: [] }));
    await mount(createElement(ConnectionsPanel));
    expect(page()).toContain('Backend not connected');
  });
});

describe('signing in', () => {
  it('opens the consent page and waits for the backend to finish the flow', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    let polls = 0;
    const api: any = {
      startSignIn: vi.fn(async () => ({ state: 'st', auth_url: 'https://accounts.google.com/o/oauth2/v2/auth?x=1', opened: false, expires_in: 600 })),
      flow: vi.fn(async () => (++polls < 3 ? { status: 'pending' } : { status: 'done', account_id: 'google:1' })),
    };
    h.api.providers = vi.fn(async () => ({ storage: null, providers: [provider({ accounts: [ann] })] }));
    h.api.links = vi.fn(async () => ({ links: [] }));
    expect(await connectAccount('google', { api, pollMs: 1 })).toBe('google:1');
    expect(open).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth?x=1', '_blank', 'noopener,noreferrer');
    expect(api.flow).toHaveBeenCalledTimes(3);
    expect(useConnect.getState().providers[0].accounts[0].email).toBe('ann@gmail.test');
    api.flow = vi.fn(async () => ({ status: 'error', error: 'Sign-in was cancelled, or permission was not given.' }));
    await expect(connectAccount('google', { api, pollMs: 1 })).rejects.toThrow('Sign-in was cancelled');
    const abort = new AbortController();
    api.flow = vi.fn(async () => ({ status: 'pending' }));
    const waiting = connectAccount('google', { api, pollMs: 50, signal: abort.signal });
    abort.abort();
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
    open.mockRestore();
  });
});

describe('conflict dialog', () => {
  const conflict: ConflictInfo = { remote_revision: 'v9', remote_modified: '2026-01-02T10:00:00Z', remote_name: 'Stock', local_modified: null, can_merge: true, stale: false,
    merge: { auto_local: 2, auto_remote: 1, total: 2, warnings: [], conflicts: [
      { id: 'S!B2', kind: 'content', sheet: 'S', cell: 'B2', base: { text: '3' }, local: { text: '4' }, remote: { text: '7' }, choice: null },
      { id: 'S!B3', kind: 'content', sheet: 'S', cell: 'B3', base: { text: '5' }, local: null, remote: { text: '60' }, choice: null }] } };

  it('lists overlapping cells and merges only when every one has a choice', async () => {
    const closed: (ConflictChoice | null)[] = [];
    await mount(createElement(ConflictDialog, { name: 'stock.xlsx', conflict, onClose: (c) => closed.push(c) }));
    expect(page()).toContain('Nothing has been overwritten');
    expect(page()).toContain('3 changes to different cells merge on their own (2 of yours, 1 from the cloud)');
    const rows = [...document.querySelectorAll('[data-conflict]')];
    expect(rows.map((r) => r.getAttribute('data-conflict'))).toEqual(['S!B2', 'S!B3']);
    expect(rows[1].textContent).toContain('(empty)');
    expect(button('Merge').disabled).toBe(true);
    await click(document.querySelector('input[aria-label="S · B2: keep mine"]'));
    expect(button('Merge').disabled).toBe(true);
    await click(document.querySelector('input[aria-label="S · B3: keep cloud"]'));
    expect(button('Merge').disabled).toBe(false);
    await click(button('Merge'));
    expect(closed).toEqual([{ strategy: 'merge', choices: { 'S!B2': 'local', 'S!B3': 'remote' } }]);
  });

  it('offers the whole-file choices, and only those for files that cannot be merged', async () => {
    const closed: (ConflictChoice | null)[] = [];
    await mount(createElement(ConflictDialog, { name: 'notes.docx', conflict: { ...conflict, can_merge: false, merge: undefined, stale: true }, onClose: (c) => closed.push(c) }));
    expect(button('Merge')).toBeUndefined();
    expect(page()).toContain('cannot be merged');
    expect(page()).toContain('changed again while you were deciding');
    await click(button('Keep my version'));
    await click(button('Keep cloud version'));
    await click(button('Take cloud, save mine as a copy'));
    await click(button('Decide later'));
    expect(closed).toEqual([{ strategy: 'keep_local' }, { strategy: 'keep_remote' }, { strategy: 'save_copy' }, null]);
  });

  it('use mine for all fills every choice', async () => {
    const closed: (ConflictChoice | null)[] = [];
    await mount(createElement(ConflictDialog, { name: 'stock.xlsx', conflict, onClose: (c) => closed.push(c) }));
    await click(button('Use cloud for all'));
    await click(button('Merge'));
    expect(closed[0]).toEqual({ strategy: 'merge', choices: { 'S!B2': 'remote', 'S!B3': 'remote' } });
  });

  it('the save conflict dialog never replaces without being told to', async () => {
    const closed: unknown[] = [];
    await mount(createElement(SaveConflictDialog, { name: 'notes.md', modified: null, onClose: (c) => closed.push(c) }));
    expect(page()).toContain('nothing has been overwritten');
    await click(button('Cancel'));
    await click(button('Save mine as a copy'));
    await click(button('Replace the cloud version'));
    expect(closed).toEqual([null, 'copy', 'overwrite']);
  });
});

describe('cloud file browser', () => {
  const listing: Record<string, CloudFile[]> = {
    '': [file('Reports', { kind: 'folder', size: null, revision: null }), file('Budget', { native: 'gsheet', export_formats: ['xlsx', 'csv'] }), file('notes.md'), file('stock.xlsx')],
    Reports: [file('q1.xlsx')],
  };
  beforeEach(() => {
    h.api.providers = vi.fn(async () => ({ storage: null, providers: [provider({ accounts: [ann] }), provider({ provider: 'dropbox', name: 'Dropbox', accounts: [dbx] })] }));
    h.api.links = vi.fn(async () => ({ links: [] }));
    h.api.list = vi.fn(async (_account: string, o: any) => ({ items: o.q ? [file('found.xlsx')] : listing[o.folder ?? ''] ?? [], next: null }));
  });
  const names = () => [...document.querySelectorAll('[data-file]')].map((e) => e.getAttribute('data-file'));

  it('opens: lists matching files, walks folders, searches, and returns the pick with its conversion', async () => {
    const picks: (CloudPick | null)[] = [];
    await mount(createElement(CloudBrowserDialog, { mode: 'open', types: [FILE_TYPES.excel], onClose: (p) => picks.push(p) }));
    expect(h.api.list).toHaveBeenCalledWith('google:1', { folder: undefined, q: undefined, page: undefined });
    expect(names()).toEqual(['Reports', 'Budget', 'stock.xlsx']);           // notes.md is hidden by the type filter
    expect(page()).toContain('sees only the files you picked with it or that it created');
    expect(button('Open').disabled).toBe(true);
    await click(button('All files'));
    expect(names()).toContain('notes.md');

    await dblclick(document.querySelector('[data-file="Reports"]')!);
    expect(names()).toEqual(['q1.xlsx']);
    expect(document.querySelector('nav')!.textContent).toContain('Reports');
    await click(document.querySelector('nav button'));                       // back to the top through the breadcrumb
    expect(names()).toContain('Budget');

    const search = document.querySelector('input[aria-label="Search files"]') as HTMLInputElement;
    await type(search, 'found');
    await act(async () => { search.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    await settle();
    expect(names()).toEqual(['found.xlsx']);
    await type(search, '');
    await settle();

    await click(document.querySelector('[data-file="Budget"]'));
    expect(button('Open').disabled).toBe(false);
    await click(button('Open'));
    expect(picks[0]).toMatchObject({ mode: 'open', account: { id: 'google:1' }, file: { name: 'Budget' }, exportAs: 'xlsx' });
  });

  it('switches accounts and saves with a name into the folder being shown', async () => {
    const picks: (CloudPick | null)[] = [];
    await mount(createElement(CloudBrowserDialog, { mode: 'save', types: [FILE_TYPES.excel], suggestedName: 'plan.xlsx', allowGoogleSheet: true, onClose: (p) => picks.push(p) }));
    expect(page()).toContain('As a Google Sheet');                            // offered for a spreadsheet going to Google
    await click(document.querySelector('[data-account="dropbox:1"]'));
    expect(h.api.list).toHaveBeenLastCalledWith('dropbox:1', { folder: undefined, q: undefined, page: undefined });
    expect(page()).not.toContain('As a Google Sheet');
    await dblclick(document.querySelector('[data-file="Reports"]')!);
    const name = document.querySelector('input[aria-label="File name"]') as HTMLInputElement;
    expect(name.value).toBe('plan.xlsx');
    await type(name, 'q2 plan.xlsx');
    await click(button('Save here'));
    expect(picks[0]).toEqual({ mode: 'save', account: expect.objectContaining({ id: 'dropbox:1' }), parent: 'Reports', name: 'q2 plan.xlsx', asGoogleSheet: false, replace: undefined });
  });

  it('opens a pasted link through the backend', async () => {
    const picks: (CloudPick | null)[] = [];
    h.api.resolveLink = vi.fn(async () => ({ account: 'google:1', file: file('Linked sheet', { native: 'gsheet', export_formats: ['xlsx'] }) }));
    await mount(createElement(CloudBrowserDialog, { mode: 'open', types: [FILE_TYPES.excel], onClose: (p) => picks.push(p) }));
    const link = document.querySelector('input[aria-label="Paste a link"]') as HTMLInputElement;
    await type(link, 'https://docs.google.com/spreadsheets/d/abc/edit');
    await act(async () => { link.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    await settle();
    expect(h.api.resolveLink).toHaveBeenCalledWith('https://docs.google.com/spreadsheets/d/abc/edit');
    expect(picks[0]).toMatchObject({ mode: 'open', file: { name: 'Linked sheet' }, exportAs: 'xlsx' });
  });

  it('shows recent files: the ones used here first, then the provider\'s own list', async () => {
    const { rememberRecent } = await import('./CloudBrowser');
    rememberRecent('google:1', { id: 'used-here', name: 'used here.xlsx' });
    rememberRecent('dropbox:1', { id: 'other-account', name: 'elsewhere.xlsx' });
    h.api.meta = vi.fn(async (_a: string, id: string) => file('used here.xlsx', { id }));
    h.api.list = vi.fn(async (_a: string, o: any) => ({ items: o.recent ? [file('from provider.xlsx'), file('used here.xlsx', { id: 'used-here' })] : [], next: null }));
    await mount(createElement(CloudBrowserDialog, { mode: 'open', onClose: () => undefined }));
    await click(button('Recent'));
    expect(h.api.list).toHaveBeenLastCalledWith('google:1', { recent: true });
    expect(h.api.meta).toHaveBeenCalledTimes(1);
    expect(names()).toEqual(['used here.xlsx', 'from provider.xlsx']);
  });

  it('with no account connected it points to Connections', async () => {
    h.api.providers = vi.fn(async () => ({ storage: null, providers: [provider({})] }));
    await mount(createElement(CloudBrowserDialog, { mode: 'open', onClose: () => undefined }));
    expect(page()).toContain('No cloud account is connected');
    expect(button('Open Connections')).toBeTruthy();
  });
});
