/** Onboarded tools on the company server (usertools/pkg/run.ts) and collections kept in step with it
 * (collections/sync.ts): where a tool runs, the request, errors, and the "this computer lacks Java" offer. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('~/components/ask', () => ({ askConfirm: vi.fn(async () => true) }));

import { askConfirm } from '~/components/ask';
import { useStore, type UserToolDef } from '~/state/store';
import { resetCompanyForTests, saveSettings, useCompany } from '~/platform/companyServer';
import { connectCompany, flush, resetPersistenceForTests, type StoreItem } from '~/platform/persist';
import { cannotRunHere, callPackage } from './run';
import type { Manifest } from './manifest.mjs';
import { localStore } from '~/collections/store';
import { registerCollectionsSync, resetCollectionsSyncForTests } from '~/collections/sync';

const URL_ = 'https://devvy.corp';
const manifest = (type: 'command' | 'container' = 'command'): Manifest => ({
  manifestVersion: 2, id: 'nms-check', name: 'NMS check', version: '1.0.0', inputs: [], options: [], outputs: [],
  frontend: { type: 'form' }, backend: { type, command: ['java', '-jar', 'x.jar'], secrets: [{ name: 'NMS_TOKEN', variable: 'nmsToken' }] },
} as unknown as Manifest);
const def = (m: Manifest): UserToolDef => ({ id: 'u-nms', name: m.name, description: '', kind: 'package', inputLanguage: 'json', outputLanguage: 'json', options: [], code: '',
  pkg: { manifest: m, source: { kind: 'catalog', ref: 'x' }, engine: true } });

let calls: { url: string; body: any; headers: Headers }[];
let reply: (url: string) => Response;
let realFetch: typeof fetch;

beforeEach(() => {
  realFetch = globalThis.fetch;
  localStorage.clear();
  calls = [];
  resetCompanyForTests();
  resetPersistenceForTests();
  vi.mocked(askConfirm).mockClear();
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init?.headers) });
    return reply(url);
  }) as typeof fetch;
  useStore.setState({ envs: [{ id: 'default', name: 'Default', vars: [{ key: 'nmsToken', value: 'mine' }] }], activeEnvId: 'default', backendUp: true } as never);
});
afterEach(() => { globalThis.fetch = realFetch; resetCollectionsSyncForTests(); resetPersistenceForTests(); });

const ok = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });

describe('tools on the company server', () => {
  it('runs there when chosen, as the signed-in person, with their variables for the declared secrets', async () => {
    saveSettings({ url: URL_, where: 'company' });
    useCompany.getState().set({ status: 'signed-in', user: { id: 'u1', email: 'a@corp', name: 'A' } });
    reply = () => ok({ outputs: { up: 3 } });
    const r = await callPackage(def(manifest()), { inputs: { host: 'r1' }, options: {} });
    expect(r.outputs).toEqual({ up: 3 });
    expect(calls[0].url).toBe(`${URL_}/api/studio/toolhost/tools/nms-check/run`);
    expect(calls[0].body).toMatchObject({ inputs: { host: 'r1' }, secrets: { NMS_TOKEN: 'mine' } });
  });

  it('the web app may run engine tools when they run on the company server', () => {
    expect(cannotRunHere(manifest(), true)).toMatch(/never runs programs/);
    saveSettings({ url: URL_, where: 'company' });
    expect(cannotRunHere(manifest(), true)).toBeNull();
  });

  it('asks to sign in first, and explains a tool the server does not have', async () => {
    saveSettings({ url: URL_, where: 'company' });
    await expect(callPackage(def(manifest()), { inputs: {}, options: {} })).rejects.toThrow(/Sign in/);
    expect(useCompany.getState().dialog).toBe(true);
    useCompany.getState().set({ status: 'signed-in', user: { id: 'u1', email: 'a@corp', name: 'A' } });
    reply = () => ok({ detail: 'Not found' }, 404);
    await expect(callPackage(def(manifest()), { inputs: {}, options: {} })).rejects.toThrow(/not on the company server/);
  });

  it('offers the company server when this computer lacks what the tool needs', async () => {
    saveSettings({ url: URL_, where: 'local' });
    useCompany.getState().set({ status: 'signed-in', user: { id: 'u1', email: 'a@corp', name: 'A' } });
    reply = (url) => url.startsWith(URL_) ? ok({ outputs: { ran: 'server' } })
      : ok({ detail: { message: 'java 17 is not installed.', code: 'runtime' } }, 424);
    const r = await callPackage(def(manifest()), { inputs: {}, options: {} });
    expect(askConfirm).toHaveBeenCalled();
    expect(r.outputs).toEqual({ ran: 'server' });
    expect(useCompany.getState().perTool['nms-check']).toBe('company');
  });
});

describe('collections kept in step with the company server', () => {
  it('sends changes to collections as items of their own and takes the server\'s', async () => {
    const server = new Map<string, StoreItem>();
    server.set('col/collections/c-remote', { ns: 'col', key: 'collections/c-remote', value: { id: 'c-remote', name: 'From my laptop' }, updated: Date.now() + 5000 });
    registerCollectionsSync();
    const applied = await connectCompany({
      get: async () => [...server.values()],
      put: async (items) => { for (const it of items) server.set(`${it.ns}/${it.key}`, it); },
    }, 'test|u1');
    expect(applied.map((a) => a.key)).toContain('collections/c-remote');
    const store = localStore();
    expect((await store.listCollections()).map((c) => c.name)).toContain('From my laptop');
    const c = await store.createCollection({ name: 'NMS checks' });
    await new Promise((r) => setTimeout(r, 450));
    await flush();
    expect(server.get(`col/collections/${c.id}`)?.value).toMatchObject({ name: 'NMS checks' });
    await store.deleteCollection(c.id);
    await new Promise((r) => setTimeout(r, 450));
    await flush();
    expect(server.get(`col/collections/${c.id}`)?.value).toBeNull();
  });
});
