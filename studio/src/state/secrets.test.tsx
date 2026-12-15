/**
 * Secret variable values in the system keychain (state/secrets.ts): never in this window's storage nor
 * in what is written through to the engine's database, moved out of both when an older version left
 * them there, loaded before tools need them, the editor's secret storage while no engine runs, and the
 * web app keeping them in the browser (or memory only) and saying so.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import * as Tooltip from '@radix-ui/react-tooltip';
import { resetPersistenceForTests, startPersistence, type StoreItem } from '~/platform/persist';
import { connectSecretsToStore, resetSecretsForTests, setMemoryOnly, startSecrets, type SecretsOptions } from './secrets';
import { getSecretStatus, pendingSecretNote, resetSecretValuesForTests } from '~/core/secretValues';
import { activeVars, useStore } from './store';
import { resolveTemplate, type Environment } from '~/core/variables';
import { runMode } from '~/core/runner';
import type { SecureBackend } from '~/platform/secureStore';
import type { Mode } from '~/core/types';
import { api } from '~/platform/api';
import { readConnections, setKeepSecrets, watchConnectionSecrets, writeConnections } from '~/legacy/lib/connections';
import { VariablesPane } from '~/shell/Variables';

const SECRET = 'sk-live-0123456789abcdef';
const KEY = 'devvy-studio-v2';

let db: Map<string, StoreItem>;
let keychain: Map<string, string>;
let payloads: string[];
let compacts: number;
let engineKind: 'keychain' | 'memory';
let engineDown: boolean;
let gate: Promise<void> | null;
let oldInKeychain: Map<string, string> | null;   // macOS: what an older version left in the keychain
let legacyCalls: string[];
const LEGACY = 'Secrets saved by an older version are in the macOS keychain. Unlock them once (macOS asks for your Mac password), or start fresh.';
const legacyStatus = () => (oldInKeychain ? { legacy: true, keychain: 'locked-legacy', message: LEGACY } : { legacy: false, keychain: 'not-used', message: '' });

const json = (v: unknown) => new Response(JSON.stringify(v), { headers: { 'Content-Type': 'application/json' } });
const serve = () => vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
  const u = String(url);
  const method = init?.method ?? 'GET';
  if (engineDown) throw new TypeError('Failed to fetch');
  if (u.endsWith('/api/studio/store/compact')) { compacts++; return json({ ok: true }); }
  if (u.endsWith('/api/studio/store')) {
    if (method === 'GET') return json({ items: [...db.values()] });
    payloads.push(String(init!.body));
    for (const it of JSON.parse(String(init!.body)).items as StoreItem[]) {
      const k = `${it.ns}/${it.key}`;
      if (!db.has(k) || it.updated > db.get(k)!.updated) db.set(k, it);
    }
    return json({ saved: 1 });
  }
  if (u.endsWith('/api/studio/secrets/legacy/unlock') || u.endsWith('/api/studio/secrets/legacy/fresh')) {
    legacyCalls.push(u.split('/').pop()!);
    if (u.endsWith('unlock')) for (const [k, v] of oldInKeychain ?? []) if (!keychain.has(k)) keychain.set(k, v);
    oldInKeychain = null;
    return json({ kind: 'encrypted-file', persistent: true, ...legacyStatus() });
  }
  if (u.endsWith('/api/studio/secrets')) {
    if (gate) await gate;
    const persistent = engineKind !== 'memory';
    if (method === 'GET') return json({ kind: engineKind, persistent, values: Object.fromEntries(keychain), ...(oldInKeychain ? legacyStatus() : {}) });
    const b = JSON.parse(String(init!.body));
    for (const id of b.delete ?? []) keychain.delete(id);
    for (const [id, v] of Object.entries(b.put ?? {})) keychain.set(id, v as string);
    return json({ kind: engineKind, persistent, stored: Object.fromEntries(Object.keys(b.put ?? {}).map((id) => [id, engineKind])) });
  }
  return new Response('{}', { status: 404 });
}));

function fakeHost(): SecureBackend & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    name: 'host', data,
    load: async () => ({ where: 'host', persistent: true, values: Object.fromEntries(data) }),
    write: async (put, remove) => { remove.forEach((id) => data.delete(id)); Object.entries(put).forEach(([k, v]) => data.set(k, v)); return { where: 'host', persistent: true }; },
  };
}

const settle = (ms = 650) => new Promise((r) => setTimeout(r, ms));
const env = (vars: Environment['vars']): Environment[] => [{ id: 'default', name: 'Default', vars }];
const saved = () => localStorage.getItem(KEY) ?? '';
const everythingSaved = () => [saved(), ...payloads, JSON.stringify([...db.values()])].join('\n');
const resolve = (t: string) => resolveTemplate(t, activeVars(useStore.getState()));
function seed(vars: Environment['vars'], inDb = true) {
  const value = JSON.stringify({ state: { envs: env(vars), activeEnvId: 'default' }, version: 1 });
  localStorage.setItem(KEY, value);
  if (inDb) db.set(`ls/${KEY}`, { ns: 'ls', key: KEY, value, updated: 5000 });
}

async function boot(opts: SecretsOptions = {}, { persist = true } = {}) {
  serve();
  if (persist) await startPersistence({ waitMs: 300 });
  await startSecrets({ flushDelayMs: 10, ...opts });
  await useStore.persist.rehydrate();
  connectSecretsToStore(useStore);
  await settle();
}

beforeEach(() => {
  localStorage.clear();
  db = new Map(); keychain = new Map(); payloads = []; compacts = 0; engineKind = 'keychain'; engineDown = false; gate = null;
  oldInKeychain = null; legacyCalls = [];
  resetPersistenceForTests(); resetSecretsForTests(); resetSecretValuesForTests();
  useStore.setState({ envs: env([]), activeEnvId: 'default' });
});
afterEach(() => { resetSecretsForTests(); resetPersistenceForTests(); resetSecretValuesForTests(); vi.unstubAllGlobals(); });

describe('secret variables with the engine (desktop app, or any window with an engine)', () => {
  it('a new secret goes to the keychain; neither this window\'s storage nor the database gets its value', async () => {
    await boot();
    useStore.getState().saveEnvs(env([{ key: 'token', value: SECRET, secret: true }, { key: 'host', value: 'api.example.com' }]), 'default');
    await settle();
    expect([...keychain.values()]).toContain(SECRET);
    expect(everythingSaved()).not.toContain(SECRET);
    expect(saved()).toContain('api.example.com');           // plain variables are saved as before
    const v = useStore.getState().envs[0].vars[0];
    expect(v).toMatchObject({ key: 'token', secret: true, stored: 'keychain' });
    expect(JSON.parse(saved()).state.envs[0].vars[0]).toMatchObject({ key: 'token', value: '', secret: true, stored: 'keychain', sid: v.sid });
    expect(resolve('Bearer {{token}}').text).toBe(`Bearer ${SECRET}`);
    // Changing it changes the keychain, still not the saved copies.
    useStore.getState().saveEnvs(env([{ ...useStore.getState().envs[0].vars[0], value: `${SECRET}-2` }]), 'default');
    await settle();
    expect(keychain.get(v.sid!)).toBe(`${SECRET}-2`);
    expect(everythingSaved()).not.toContain(SECRET);
  });

  it('marking an existing variable secret moves its value out', async () => {
    await boot();
    useStore.getState().saveEnvs(env([{ key: 'pw', value: 'hunter2-hunter2' }]), 'default');
    await settle();
    expect(saved()).toContain('hunter2-hunter2');
    useStore.getState().saveEnvs(env([{ key: 'pw', value: 'hunter2-hunter2', secret: true }]), 'default');
    await settle();
    expect(saved()).not.toContain('hunter2-hunter2');
    expect([...keychain.values()]).toContain('hunter2-hunter2');
  });

  it('deleting the variable or its environment deletes the value', async () => {
    await boot();
    const two: Environment[] = [...env([{ key: 'a', value: 'value-a', secret: true }]), { id: 'e2', name: 'Two', vars: [{ key: 'b', value: 'value-b', secret: true }] }];
    useStore.getState().saveEnvs(two, 'default');
    await settle();
    expect(new Set(keychain.values())).toEqual(new Set(['value-a', 'value-b']));
    useStore.getState().saveEnvs([{ ...useStore.getState().envs[0], vars: [] }, useStore.getState().envs[1]], 'default');
    await settle();
    expect([...keychain.values()]).toEqual(['value-b']);
    useStore.getState().saveEnvs([useStore.getState().envs[0]], 'default');
    await settle();
    expect(keychain.size).toBe(0);
  });

  it('moves plain secret values left by an older version out of this window and the database, then compacts it', async () => {
    seed([{ key: 'token', value: SECRET, secret: true }, { key: 'host', value: 'api.example.com' }]);
    await boot();
    expect([...keychain.values()]).toEqual([SECRET]);
    expect(saved()).not.toContain(SECRET);
    expect(String(db.get(`ls/${KEY}`)!.value)).not.toContain(SECRET);
    expect(String(db.get(`ls/${KEY}`)!.value)).toContain('api.example.com');
    expect(compacts).toBeGreaterThan(0);
    expect(localStorage.getItem('devvy:persist:compact')).toBeNull();
    expect(resolve('{{token}}').text).toBe(SECRET);
    // A restart reads it back from the keychain.
    resetSecretsForTests(); resetSecretValuesForTests(); resetPersistenceForTests();
    await boot();
    expect(resolve('{{token}}').text).toBe(SECRET);
    expect(everythingSaved()).not.toContain(SECRET);
  });

  it('with no keychain on the computer, keeps the plain values (never the only copy deleted) and says so', async () => {
    engineKind = 'memory';
    seed([{ key: 'token', value: SECRET, secret: true }]);
    await boot();
    expect(saved()).toContain(SECRET);
    expect(keychain.size).toBe(0);
    expect(compacts).toBe(0);
    expect(getSecretStatus()).toMatchObject({ phase: 'unavailable', where: 'plain' });
    expect(getSecretStatus().error).toMatch(/No system keychain/);
    expect(resolve('{{token}}').text).toBe(SECRET);
  });

  it('covers the loading gap: a {{secret}} is missing while loading, and a run waits for it', async () => {
    keychain.set('v.tok', SECRET);
    seed([{ key: 'token', value: '', secret: true, sid: 'v.tok', stored: 'keychain', rev: 1 }]);
    serve();
    await startPersistence({ waitMs: 300 });
    let open!: () => void;
    gate = new Promise((r) => { open = r; });
    const started = startSecrets({ flushDelayMs: 10 });
    await useStore.persist.rehydrate();
    connectSecretsToStore(useStore);
    expect(getSecretStatus().phase).toBe('loading');
    const r = resolve('{{token}}');
    expect(r.missing).toEqual(['token']);
    expect(pendingSecretNote(r.missing, useStore.getState().envs)).toMatch(/still loading/);
    let seen = '';
    const mode = { id: 'm', name: 'm', inputs: [{ id: 'in', kind: 'code' }], run: async ({ input }: { input: Record<string, string> }) => { seen = input.in; return { kind: 'text', value: input.in }; } } as unknown as Mode;
    const run = runMode(mode, { input: { in: 'Bearer {{token}}' }, opt: {}, files: {} }, activeVars(useStore.getState()), api, new AbortController().signal);
    await settle(50);
    expect(seen).toBe('');
    open();
    await started;
    const out = await run;
    expect(seen).toBe(`Bearer ${SECRET}`);
    expect(out.missing).toEqual([]);
    expect(useStore.getState().envs[0].vars[0].value).toBe(SECRET);
    await settle();
    expect(everythingSaved()).not.toContain(SECRET);
    expect(keychain.get('v.tok')).toBe(SECRET);    // loading never wrote an empty value over it
  });

  it('reads a value again when another window (a VS Code view) changed it', async () => {
    await boot();
    useStore.getState().saveEnvs(env([{ key: 'token', value: SECRET, secret: true }]), 'default');
    await settle();
    const v = useStore.getState().envs[0].vars[0];
    keychain.set(v.sid!, 'changed-elsewhere');
    localStorage.setItem(KEY, JSON.stringify({ state: { envs: env([{ ...v, value: '', rev: v.rev! + 1000 }]), activeEnvId: 'default' }, version: 1 }));
    await useStore.persist.rehydrate();
    expect(resolve('{{token}}').text).toBe(SECRET);          // memory, until read again
    await settle(900);
    expect(resolve('{{token}}').text).toBe('changed-elsewhere');
    expect(keychain.get(v.sid!)).toBe('changed-elsewhere');
  });

  it('remembered connection secrets go to the keychain, not this device\'s storage', async () => {
    await boot();
    watchConnectionSecrets();
    setKeepSecrets(true);
    writeConnections('llm_config', { provider: 'openai', apiKey: 'sk-conn-secret-value' });
    await settle();
    expect(localStorage.getItem('llm_config')).not.toContain('sk-conn-secret-value');
    expect(keychain.get('conn.llm_config')).toContain('sk-conn-secret-value');
    expect(readConnections<{ apiKey: string }>('llm_config').apiKey).toBe('sk-conn-secret-value');
    setKeepSecrets(false);
    await settle();
    expect(keychain.has('conn.llm_config')).toBe(false);
  });
});

describe('in VS Code with no engine running', () => {
  it('uses the editor\'s secret storage, then moves the values into the engine\'s keychain once it is up', async () => {
    engineDown = true;
    const host = fakeHost();
    let engineUp = false;
    let up: () => void = () => undefined;
    await boot({ inHost: true, host, engineUp: () => engineUp, onEngineUp: (f) => { up = f; return () => undefined; } });
    useStore.getState().saveEnvs(env([{ key: 'token', value: SECRET, secret: true }]), 'default');
    await settle();
    expect([...host.data.values()]).toEqual([SECRET]);
    expect(useStore.getState().envs[0].vars[0].stored).toBe('host');
    expect(saved()).not.toContain(SECRET);
    expect(getSecretStatus().where).toBe('host');
    engineDown = false; engineUp = true;
    up();
    await settle();
    expect([...keychain.values()]).toEqual([SECRET]);
    expect(host.data.size).toBe(0);
    expect(useStore.getState().envs[0].vars[0].stored).toBe('keychain');
    expect(getSecretStatus().where).toBe('keychain');
    expect(resolve('{{token}}').text).toBe(SECRET);
  });
});

describe('macOS: secrets an older version left in the keychain', () => {
  const render = () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(<Tooltip.Provider><VariablesPane /></Tooltip.Provider>));
    return { host, done: () => { act(() => root.unmount()); host.remove(); } };
  };

  it('the app keeps working, says so, and reads them only when Unlock is pressed', async () => {
    engineKind = 'encrypted-file' as typeof engineKind;
    seed([{ key: 'token', value: '', secret: true, sid: 'v.old', stored: 'keychain' }]);
    oldInKeychain = new Map([['v.old', SECRET]]);
    await boot();
    expect(getSecretStatus()).toMatchObject({ phase: 'ready', legacy: { state: 'locked-legacy', message: LEGACY } });
    expect(resolve('{{token}}').text).not.toBe(SECRET);
    expect(legacyCalls).toEqual([]);                                   // nothing is asked on its own
    const ui = render();
    const note = ui.host.querySelector('[data-testid="secrets-legacy"]')!;
    expect(note.textContent).toContain('Unlock them once');
    expect(note.textContent).not.toMatch(/Always Allow/);
    await act(async () => { (ui.host.querySelector('[data-testid="secrets-legacy-unlock"]') as HTMLButtonElement).click(); await settle(50); });
    expect(legacyCalls).toEqual(['unlock']);
    expect(getSecretStatus().legacy).toBeUndefined();
    expect(resolve('{{token}}').text).toBe(SECRET);
    expect(ui.host.querySelector('[data-testid="secrets-legacy"]')).toBeNull();
    ui.done();
  });

  it('Start fresh asks for a confirmation and leaves them', async () => {
    engineKind = 'encrypted-file' as typeof engineKind;
    seed([{ key: 'token', value: '', secret: true, sid: 'v.old', stored: 'keychain' }]);
    oldInKeychain = new Map([['v.old', SECRET]]);
    await boot();
    const ui = render();
    act(() => { (ui.host.querySelector('[data-testid="secrets-legacy-fresh"]') as HTMLButtonElement).click(); });
    expect(legacyCalls).toEqual([]);
    expect(ui.host.textContent).toContain('renamed .old');
    await act(async () => { (ui.host.querySelector('[data-testid="secrets-legacy-fresh-confirm"]') as HTMLButtonElement).click(); await settle(50); });
    expect(legacyCalls).toEqual(['fresh']);
    expect(getSecretStatus().legacy).toBeUndefined();
    expect(resolve('{{token}}').text).not.toBe(SECRET);
    ui.done();
  });
});

describe('on the web app (no keychain)', () => {
  it('keeps values in this browser\'s storage as before, says so, and can keep them in memory only', async () => {
    await boot({ hosted: true }, { persist: false });
    useStore.getState().saveEnvs(env([{ key: 'token', value: SECRET, secret: true }]), 'default');
    await settle(50);
    expect(saved()).toContain(SECRET);
    expect(getSecretStatus().where).toBe('browser');
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement('div'); document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(<Tooltip.Provider><VariablesPane /></Tooltip.Provider>));
    expect(host.querySelector('[data-testid="secrets-web-note"]')!.textContent).toMatch(/kept in this browser's storage.*desktop app or the VS Code extension/);
    act(() => root.unmount()); host.remove();
    setMemoryOnly(true);
    await settle(50);
    expect(saved()).not.toContain(SECRET);
    expect(resolve('{{token}}').text).toBe(SECRET);
    expect(getSecretStatus().where).toBe('memory-only');
    setMemoryOnly(false);
    await settle(50);
    expect(saved()).toContain(SECRET);
  });
});

describe('the web app paired with Devvy on this computer', () => {
  it('uses the engine store once the pairing is connected', async () => {
    const { engineReachable, onEngineReachable } = await import('./secrets');
    const { useLocalEngine } = await import('~/platform/localEngine');
    const seen = vi.fn();
    const off = onEngineReachable(seen);
    useLocalEngine.getState().set({ status: 'checking' });
    expect(engineReachable()).toBe(false);
    useLocalEngine.getState().set({ status: 'connected', port: 47700 });
    expect(engineReachable()).toBe(true);
    expect(seen).toHaveBeenCalledTimes(1);
    off();
    useLocalEngine.getState().set({ status: 'off', port: null });
  });
});
