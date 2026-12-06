import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendDown } from '~/platform/api';
import { ConnectError, b64ToBytes, connectApi, isConflict } from './client';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let calls: { url: string; init: RequestInit }[] = [];
let reply: (url: string, init: RequestInit) => Response | Promise<Response>;

beforeEach(() => {
  calls = [];
  reply = () => json({});
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => { calls.push({ url, init }); return reply(url, init); }));
});
afterEach(() => vi.unstubAllGlobals());
const fields = (i = 0) => Object.fromEntries([...(calls[i].init.body as FormData).entries()].map(([k, v]) => [k, typeof v === 'string' ? v : `file:${(v as File).name}:${(v as File).size}`]));

describe('connect client', () => {
  it('lists files with only the parameters that are set', async () => {
    reply = () => json({ items: [], next: null });
    await connectApi.list('google:1', { folder: 'F 1', q: '', page: null });
    expect(calls[0].url).toBe('http://127.0.0.1:8001/api/connect/files?account=google%3A1&folder=F+1');
    await connectApi.list('google:1', { recent: true });
    expect(calls[1].url).toContain('recent=true');
  });

  it('opens a file as bytes with its metadata', async () => {
    reply = () => json({ file: { id: 'f', name: 'Budget', revision: 'v3' }, name: 'Budget.xlsx', content_b64: btoa('PK\u0003\u0004') });
    const opened = await connectApi.open('google:1', 'f', 'xlsx');
    expect(calls[0].url).toContain('/files/open?account=google%3A1&id=f&export=xlsx');
    expect([...opened.bytes]).toEqual([80, 75, 3, 4]);
    expect(opened.name).toBe('Budget.xlsx');
    expect([...b64ToBytes(btoa('ÿ\u0000'))]).toEqual([255, 0]);
  });

  it('sends uploads and preconditioned updates as form data', async () => {
    reply = () => json({ id: 'f', revision: 'r2' });
    await connectApi.upload('dropbox:1', '/Team', 'a.txt', new Uint8Array([1, 2, 3]));
    expect(calls[0].url).toMatch(/\/files\/upload$/);
    expect(calls[0].init.method).toBe('POST');
    expect(fields(0)).toEqual({ account: 'dropbox:1', name: 'a.txt', parent: '/Team', file: 'file:a.txt:3' });
    await connectApi.update('dropbox:1', 'id:1', new Blob(['hello']), 'r1');
    expect(fields(1)).toEqual({ account: 'dropbox:1', id: 'id:1', if_revision: 'r1', file: 'file:content:5' });
    await connectApi.update('dropbox:1', 'id:1', new Uint8Array(2), null);
    expect(fields(2)).not.toHaveProperty('if_revision');
  });

  it('reports a remote change as a conflict carrying the current file', async () => {
    reply = () => json({ detail: 'The file changed in Dropbox since it was last read.', code: 'conflict', current: { id: 'id:1', revision: 'r9', modified: '2026-01-01T00:00:00Z' } }, 409);
    const err = await connectApi.update('dropbox:1', 'id:1', new Uint8Array(1), 'r1').catch((e) => e);
    expect(err).toBeInstanceOf(ConnectError);
    expect(isConflict(err)).toBe(true);
    expect(err.message).toBe('The file changed in Dropbox since it was last read.');
    expect(err.current.revision).toBe('r9');
    expect(isConflict(new Error('x'))).toBe(false);
  });

  it('gives plain errors for a missing backend and for an old backend', async () => {
    reply = () => { throw new TypeError('Failed to fetch'); };
    await expect(connectApi.providers()).rejects.toBeInstanceOf(BackendDown);
    reply = () => json({ detail: 'Not Found' }, 404);
    await expect(connectApi.providers()).rejects.toThrow(/Update and restart the Devvy backend/);
    reply = () => json({ detail: 'Google Drive and Sheets is not set up yet.', code: 'not_configured' }, 400);
    const err = await connectApi.startSignIn('google', true).catch((e) => e);
    expect(err.code).toBe('not_configured');
    expect(JSON.parse(calls[2].init.body as string)).toEqual({ open_browser: true });
  });

  it('creates links and resolves conflicts with the document content attached', async () => {
    reply = () => json({ state: 'linked', link: { id: 'L1' } });
    await connectApi.createLink({ account: 'google:1', local: { kind: 'app', name: 'Book.xlsx', doc: 'tab-1' }, initial: 'push', as_gsheet: true }, new Uint8Array(4));
    expect(JSON.parse(fields(0).spec)).toEqual({ account: 'google:1', local: { kind: 'app', name: 'Book.xlsx', doc: 'tab-1' }, initial: 'push', as_gsheet: true });
    expect(fields(0).content).toBe('file:Book.xlsx:4');
    await connectApi.linkSync('L1', new Uint8Array(2), 'pull');
    expect(calls[1].url).toMatch(/\/links\/L1\/sync$/);
    expect(fields(1)).toEqual({ direction: 'pull', content: 'file:content:2' });
    await connectApi.linkSync('L1');
    expect(fields(2)).toEqual({ direction: 'both' });
    await connectApi.linkResolve('L1', 'merge', { choices: { 'S!B2': 'local' }, remoteRevision: 'v9', content: new Uint8Array(1) });
    expect(fields(3)).toEqual({ strategy: 'merge', choices: '{"S!B2":"local"}', remote_revision: 'v9', content: 'file:content:1' });
    await connectApi.linkAck('L1', 'p1');
    expect(calls[4].url).toMatch(/\/links\/L1\/ack$/);
    await connectApi.linkSettings('L1', { paused: true });
    expect(calls[5].init.method).toBe('PATCH');
  });

  it('writes a workbook to Google Sheets with a revision precondition', async () => {
    reply = () => json({ id: 's', cells: 2 });
    await connectApi.sheetsWrite('google:1', { sheets: [{ name: 'S', cells: { A1: { v: 1 } } }] }, { id: 's', ifRevision: 'v4' });
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ account: 'google:1', workbook: { sheets: [{ name: 'S', cells: { A1: { v: 1 } } }] }, id: 's', if_revision: 'v4' });
    await connectApi.sheetsPush('google:1', { data: new Uint8Array(3), name: 'list.csv' }, { id: 's', sheet: 'Prices' });
    expect(fields(1)).toEqual({ account: 'google:1', id: 's', sheet: 'Prices', file: 'file:list.csv:3' });
  });
});
