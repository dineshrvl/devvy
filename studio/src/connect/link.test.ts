/** The document link API a tool such as SheetVue uses, against a stand-in for the backend. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { _resetAutoSync, dueLinks, notifySaved, registerDocument, tick } from './autosync';
import type { ConnectApi } from './client';
import { DocumentLink, ago, findLinkForDocument, type DocumentBinding } from './link';
import { useConnect } from './store';
import type { SyncLink, SyncResult } from './types';

const b64 = (s: string) => btoa(s);
const text = (b: Uint8Array) => new TextDecoder().decode(b);
const baseLink = (over: Partial<SyncLink> = {}): SyncLink => ({
  id: 'L1', account_id: 'google:1', provider: 'google', local: { kind: 'app', name: 'Book.xlsx', doc: 'tab-1' }, remote_id: 'r1', remote_name: 'Book',
  remote_url: null, mode: 'gsheet', format: 'xlsx', sheet: null, state: 'in_sync', last_synced: '2026-01-01T00:00:00Z', last_checked: null, last_error: null,
  paused: false, auto: { interval: 0, on_save: false }, created: 1, history: [], ...over,
});
const result = (state: SyncResult['state'], over: Partial<SyncResult> = {}): SyncResult => ({ state, message: '', link: baseLink({ state: state === 'conflict' ? 'conflict' : 'in_sync' }), ...over });

function setup() {
  const doc = { content: 'local v1', applied: [] as string[], copies: [] as string[], failApply: false };
  const binding: DocumentBinding = {
    name: 'Book.xlsx', doc: 'tab-1',
    getContent: () => new TextEncoder().encode(doc.content),
    applyContent: (bytes, why) => { if (doc.failApply) throw new Error('could not load'); doc.content = text(bytes); doc.applied.push(why.reason); },
    saveCopy: (bytes, name) => { doc.copies.push(`${name}=${text(bytes)}`); },
  };
  const api = {
    createLink: vi.fn(), link: vi.fn(), linkSync: vi.fn(), linkStatus: vi.fn(), linkResolve: vi.fn(),
    linkAck: vi.fn(async () => baseLink()), linkSettings: vi.fn(), linkDelete: vi.fn(async () => ({ ok: true })),
  };
  return { doc, binding, api, asApi: api as unknown as ConnectApi };
}

beforeEach(() => { _resetAutoSync(); useConnect.setState({ links: [], providers: [] }); });

describe('DocumentLink', () => {
  it('opens a cloud file into the tool and only then confirms it', async () => {
    const { doc, binding, api, asApi } = setup();
    api.createLink.mockResolvedValue(result('linked', { link: baseLink({ state: 'new' }), content_b64: b64('cloud v1'), pending: 'p1' }));
    const link = await DocumentLink.fromCloud(binding, { account: 'google:1', remoteId: 'r1' }, asApi);
    expect(api.createLink).toHaveBeenCalledWith({ account: 'google:1', local: { kind: 'app', name: 'Book.xlsx', doc: 'tab-1' }, initial: 'pull', remote_id: 'r1', sheet: undefined });
    expect(doc.content).toBe('cloud v1');
    expect(doc.applied).toEqual(['linked']);
    expect(api.linkAck).toHaveBeenCalledWith('L1', 'p1');
    expect(link.getSnapshot().link.state).toBe('in_sync');
    expect(useConnect.getState().links.map((l) => l.id)).toEqual(['L1']);
    expect(findLinkForDocument('tab-1')?.id).toBe('L1');
  });

  it('does not confirm, and removes the link, when the tool could not load the content', async () => {
    const { doc, binding, api, asApi } = setup();
    doc.failApply = true;
    api.createLink.mockResolvedValue(result('linked', { content_b64: b64('cloud v1'), pending: 'p1' }));
    await expect(DocumentLink.fromCloud(binding, { account: 'google:1', remoteId: 'r1' }, asApi)).rejects.toThrow('could not load');
    expect(api.linkAck).not.toHaveBeenCalled();
    expect(api.linkDelete).toHaveBeenCalledWith('L1');
    expect(doc.content).toBe('local v1');
    expect(useConnect.getState().links).toEqual([]);
  });

  it('puts the open document in the cloud', async () => {
    const { binding, api, asApi } = setup();
    api.createLink.mockResolvedValue(result('linked'));
    await DocumentLink.toCloud(binding, { account: 'google:1', parent: 'folder', asGoogleSheet: true }, asApi);
    const [spec, content] = api.createLink.mock.calls[0];
    expect(spec).toMatchObject({ initial: 'push', parent: 'folder', as_gsheet: true, local: { kind: 'app', name: 'Book.xlsx' } });
    expect(text(content)).toBe('local v1');
  });

  it('syncs with the current content and loads what comes back', async () => {
    const { doc, binding, api, asApi } = setup();
    api.link.mockResolvedValue(baseLink());
    const link = await DocumentLink.attach('L1', binding, asApi);
    const seen: boolean[] = [];
    link.subscribe(() => seen.push(link.getSnapshot().busy));

    doc.content = 'local v2';
    api.linkSync.mockResolvedValueOnce(result('pushed'));
    expect((await link.sync()).state).toBe('pushed');
    expect(text(api.linkSync.mock.calls[0][1])).toBe('local v2');
    expect(api.linkAck).not.toHaveBeenCalled();
    expect(seen[0]).toBe(true);
    expect(link.getSnapshot().busy).toBe(false);

    api.linkSync.mockResolvedValueOnce(result('merged', { content_b64: b64('merged v3'), pending: 'p2' }));
    await link.sync();
    expect(doc.content).toBe('merged v3');
    expect(doc.applied).toEqual(['merged']);
    expect(api.linkAck).toHaveBeenCalledWith('L1', 'p2');

    api.linkSync.mockResolvedValueOnce(result('retry')).mockResolvedValueOnce(result('in_sync'));
    expect((await link.sync()).state).toBe('in_sync');
  });

  it('a failed load after a pull is not confirmed, so it is offered again next time', async () => {
    const { doc, binding, api, asApi } = setup();
    api.link.mockResolvedValue(baseLink());
    const link = await DocumentLink.attach('L1', binding, asApi);
    doc.failApply = true;
    api.linkSync.mockResolvedValue(result('pulled', { content_b64: b64('cloud v2'), pending: 'p3' }));
    await expect(link.sync()).rejects.toThrow('could not load');
    expect(api.linkAck).not.toHaveBeenCalled();
    expect(link.getSnapshot().error).toBe('could not load');
    expect(link.getSnapshot().busy).toBe(false);
  });

  it('holds a conflict until the user decides, then resolves against the revision that was shown', async () => {
    const { doc, binding, api, asApi } = setup();
    api.link.mockResolvedValue(baseLink());
    const link = await DocumentLink.attach('L1', binding, asApi);
    const conflict = { remote_revision: 'v9', remote_modified: null, remote_name: 'Book', local_modified: null, can_merge: true, stale: false,
      merge: { auto_local: 1, auto_remote: 1, total: 1, warnings: [], conflicts: [{ id: 'S!B2', kind: 'content' as const, sheet: 'S', cell: 'B2', base: { text: '3' }, local: { text: '4' }, remote: { text: '7' }, choice: null }] } };
    api.linkSync.mockResolvedValue(result('conflict', { conflict }));
    const r = await link.sync();
    expect(r.state).toBe('conflict');
    expect(doc.content).toBe('local v1');
    expect(link.getSnapshot().conflict?.merge?.conflicts[0].id).toBe('S!B2');
    expect(link.getSnapshot().link.state).toBe('conflict');

    api.linkResolve.mockResolvedValue(result('merged', { content_b64: b64('merged'), pending: 'p4' }));
    await link.resolve('merge', { choices: { 'S!B2': 'local' } });
    const [id, strategy, opts] = api.linkResolve.mock.calls[0];
    expect([id, strategy, opts.choices, opts.remoteRevision, text(opts.content)]).toEqual(['L1', 'merge', { 'S!B2': 'local' }, 'v9', 'local v1']);
    expect(doc.content).toBe('merged');
    expect(link.getSnapshot().conflict).toBeNull();

    api.linkResolve.mockResolvedValue(result('saved_copy', { copy_b64: b64('mine'), copy_name: 'Book (conflicted copy).xlsx', content_b64: b64('theirs'), pending: 'p5' }));
    await link.resolve('save_copy');
    expect(doc.copies).toEqual(['Book (conflicted copy).xlsx=mine']);
    expect(doc.content).toBe('theirs');
    expect(doc.applied).toEqual(['merged', 'saved_copy']);
  });

  it('runs one operation at a time', async () => {
    const { binding, api, asApi } = setup();
    api.link.mockResolvedValue(baseLink());
    const link = await DocumentLink.attach('L1', binding, asApi);
    let active = 0, peak = 0;
    api.linkSync.mockImplementation(async () => { active++; peak = Math.max(peak, active); await new Promise((r) => setTimeout(r, 5)); active--; return result('in_sync'); });
    await Promise.all([link.sync(), link.sync(), link.sync()]);
    expect(peak).toBe(1);
    expect(api.linkSync).toHaveBeenCalledTimes(3);
  });

  it('syncs on save only when asked to, and unlinks without touching either side', async () => {
    const { binding, api, asApi } = setup();
    api.link.mockResolvedValue(baseLink());
    const link = await DocumentLink.attach('L1', binding, asApi);
    expect(await link.saved()).toBeNull();
    api.linkSettings.mockResolvedValue(baseLink({ auto: { interval: 300, on_save: true } }));
    await link.settings({ on_save: true, interval: 300 });
    api.linkSync.mockResolvedValue(result('pushed', { link: baseLink({ auto: { interval: 300, on_save: true } }) }));
    expect((await link.saved())?.state).toBe('pushed');
    await link.unlink();
    expect(api.linkDelete).toHaveBeenCalledWith('L1');
    expect(useConnect.getState().links).toEqual([]);
  });
});

describe('automatic sync', () => {
  const NOW = Date.parse('2026-01-01T01:00:00Z');
  it('picks the links whose interval has passed', () => {
    const links = [
      baseLink({ id: 'due', local: { kind: 'file', path: '/a.xlsx', name: 'a.xlsx' }, auto: { interval: 300, on_save: false }, last_checked: '2026-01-01T00:50:00Z' }),
      baseLink({ id: 'fresh', local: { kind: 'file', path: '/b.xlsx', name: 'b.xlsx' }, auto: { interval: 900, on_save: false }, last_checked: '2026-01-01T00:50:00Z' }),
      baseLink({ id: 'paused', local: { kind: 'file', path: '/c.xlsx', name: 'c.xlsx' }, auto: { interval: 60, on_save: false }, paused: true }),
      baseLink({ id: 'manual', local: { kind: 'file', path: '/d.xlsx', name: 'd.xlsx' } }),
      baseLink({ id: 'conflicted', local: { kind: 'file', path: '/e.xlsx', name: 'e.xlsx' }, auto: { interval: 60, on_save: false }, state: 'conflict' }),
      baseLink({ id: 'closed-doc', auto: { interval: 60, on_save: false } }),
      baseLink({ id: 'open-doc', auto: { interval: 60, on_save: false } }),
    ];
    const open = new Set(['open-doc']);
    expect(dueLinks(links, NOW, new Map(), open).map((l) => l.id)).toEqual(['due', 'open-doc']);
    expect(dueLinks(links, NOW, new Map([['due', NOW - 1000]]), open).map((l) => l.id)).toEqual(['open-doc']);
  });

  it('syncs file links through the backend and open documents through their owner; conflicts wait for the user', async () => {
    const file = baseLink({ id: 'F', local: { kind: 'file', path: '/a.xlsx', name: 'a.xlsx' }, auto: { interval: 60, on_save: true } });
    const app = baseLink({ id: 'A', auto: { interval: 60, on_save: false } });
    useConnect.setState({ links: [file, app] });
    const api = { linkSync: vi.fn(async () => result('conflict', { link: { ...file, state: 'conflict' } })) } as unknown as ConnectApi;
    const owner = vi.fn(async () => result('pushed', { link: app }));
    registerDocument('A', owner);
    expect(await tick(NOW, api)).toBe(2);
    expect(api.linkSync).toHaveBeenCalledWith('F');
    expect(owner).toHaveBeenCalledTimes(1);
    expect(useConnect.getState().links.find((l) => l.id === 'F')?.state).toBe('conflict');
    expect(await tick(NOW + 120_000, api)).toBe(1);          // the conflicted link is left alone until resolved
    expect(api.linkSync).toHaveBeenCalledTimes(1);
  });

  it('syncs on save for links that ask for it', async () => {
    const yes = baseLink({ id: 'Y', local: { kind: 'file', path: '/a.xlsx', name: 'a.xlsx' }, auto: { interval: 0, on_save: true } });
    const no = baseLink({ id: 'N', local: { kind: 'file', path: '/b.xlsx', name: 'b.xlsx' } });
    useConnect.setState({ links: [yes, no] });
    const api = { linkSync: vi.fn(async () => result('pushed', { link: yes })) } as unknown as ConnectApi;
    expect((await notifySaved('Y', api))?.state).toBe('pushed');
    expect(await notifySaved('N', api)).toBeNull();
    expect(await notifySaved('missing', api)).toBeNull();
    expect(api.linkSync).toHaveBeenCalledTimes(1);
  });
});

describe('ago', () => {
  it('describes a last-synced time', () => {
    const now = Date.parse('2026-01-01T12:00:00Z');
    expect(ago(null)).toBe('never');
    expect(ago('2026-01-01T11:59:55Z', now)).toBe('just now');
    expect(ago('2026-01-01T11:59:20Z', now)).toBe('40 seconds ago');
    expect(ago('2026-01-01T11:59:00Z', now)).toBe('1 minute ago');
    expect(ago('2026-01-01T11:30:00Z', now)).toBe('30 minutes ago');
    expect(ago('2026-01-01T09:00:00Z', now)).toBe('3 hours ago');
  });
});
