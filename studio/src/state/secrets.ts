/**
 * Secret variable values: kept in a secure store, not with the app's saved data.
 *
 * Which secure store (platform/secureStore.ts):
 * - the desktop app, and any window with a running engine: the engine's store on this computer (an
 *   encrypted file; on macOS its key is in the user's folder and the keychain is never asked, on
 *   Windows and Linux its key is in the system keychain), one source of truth shared by the desktop
 *   app and the VS Code extension. On macOS, values an older version kept in the keychain wait for
 *   Unlock or Start fresh (`resolveLegacySecrets`; the status's `legacy` says so);
 * - VS Code with no engine running: the editor's secret storage (also the system keychain). Once the
 *   engine is up (platform/persist.ts connects), its values move into the engine's store;
 * - the web app paired with Devvy on this computer (platform/localEngine.ts): that engine's store,
 *   like the desktop app, once the pairing is confirmed (`engineReachable`);
 * - the web app without a paired engine: no keychain. Values stay in this browser's storage as before,
 *   unless the visitor chooses to keep them in memory only (`setMemoryOnly`); the Variables page says so.
 *
 * At start (main.tsx, before the app loads) the values are read into memory (core/secretValues.ts),
 * so tools see them from the first render. If that takes longer, a {{secret}} counts as missing until
 * it is loaded, and runs wait for it a few seconds (`whenSecretsLoaded`).
 *
 * Saved environments keep a secret's name, an id and where it is (`sid`, `stored`), never the value
 * (state/store.ts saves `forStorage(envs)`). Every change to a value is written to the secure store;
 * deleting the variable or its environment deletes the value.
 *
 * Migration: values that an older version saved in plain text (in this window's storage and the
 * engine's database) are written to the secure store, then the saved copies are replaced without
 * them and the database file is compacted (persist.requestCompact). Where no secure store is usable
 * (no keychain found), nothing is moved or deleted: values stay as they were and the app says so.
 */
import type { Environment, Variable } from '~/core/variables';
import {
  getSecretStatus, isStoredSecret, pendingSecretNames, secretValues, setSecretStatus, withSecretValues, type SecretHome, type SecureWhere,
} from '~/core/secretValues';
import { engineKeychainRetry, engineLegacy, engineSecrets, hostSecrets, KeychainBlocked, legacyOf, type SecureBackend } from '~/platform/secureStore';
import { onPersistConnected, persistConnected, requestCompact } from '~/platform/persist';
import { localEngineActive, useLocalEngine } from '~/platform/localEngine';

export interface EnvStore {
  getState(): { envs: Environment[] };
  setState(p: { envs: Environment[] }): void;
  subscribe(l: (s: { envs: Environment[] }, prev: { envs: Environment[] }) => void): () => void;
}

export interface SecretsOptions {
  /** The public web app: no secure store. */
  hosted?: boolean;
  /** Inside VS Code: the editor's secret storage can be used. */
  inHost?: boolean;
  engine?: SecureBackend;
  host?: SecureBackend;
  /** Whether the engine is reachable now. */
  engineUp?: () => boolean;
  /** Told when the engine becomes reachable. */
  onEngineUp?: (f: () => void) => () => void;
  /** Ask for the engine's database file to be compacted (old plain values removed). */
  compact?: () => void;
  flushDelayMs?: number;
}

const MEMORY_ONLY = 'devvy:secrets:memory-only';
const ID = /^[A-Za-z0-9_.:-]{1,200}$/;

let cfg: Required<SecretsOptions>;
let backend: SecureBackend | null = null;
let store: EnvStore | null = null;
let unsubscribe: (() => void) | null = null;
let offEngine: (() => void) | null = null;
let migrated = false;
let switching: Promise<boolean> | null = null;
const putQ = new Map<string, string>();
const delQ = new Set<string>();
const knownRev = new Map<string, number>();
const readyListeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
let retry: ReturnType<typeof setTimeout> | null = null;
let reloadTimer: ReturnType<typeof setTimeout> | null = null;
let lastRev = 0;

const errText = (e: unknown) => (e as Error)?.message || String(e);
const isKeychain = (e: unknown) => e instanceof KeychainBlocked;
export const newSid = () => `v.${Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join('')}`;
const newRev = () => (lastRev = Math.max(Date.now(), lastRev + 1));

/**
 * The engine's store can be used: saved data reached it (desktop app, VS Code), or this web page is
 * paired with Devvy on this computer (the web app keeps no saved data in the engine, so persistence
 * never connects there).
 */
export const engineReachable = (): boolean => persistConnected() || localEngineActive();

/** Told when the engine becomes reachable either way. */
export function onEngineReachable(f: () => void): () => void {
  const offPersist = onPersistConnected(f);
  const offPaired = useLocalEngine.subscribe((s, prev) => { if (s.status === 'connected' && prev.status !== 'connected') f(); });
  return () => { offPersist(); offPaired(); };
}

function defaults(): Required<SecretsOptions> {
  return {
    hosted: false, inHost: false, engine: engineSecrets, host: hostSecrets,
    engineUp: engineReachable, onEngineUp: onEngineReachable, compact: requestCompact, flushDelayMs: 300,
  };
}
cfg = defaults();

/** The web app's choice to keep secret values in memory only. */
export function memoryOnly(): boolean {
  try { return localStorage.getItem(MEMORY_ONLY) === '1'; } catch { return false; }
}

/** Where a secret's value goes now: a secure store, memory only, or null (saved with the variable). */
export function secretHome(): SecretHome | null {
  if (backend && getSecretStatus().phase === 'ready') return backend.name === 'engine' ? 'keychain' : 'host';
  if (cfg.hosted && memoryOnly()) return 'memory';
  return null;
}

/** A secure store is in use (values written with putSecret are kept in the system keychain). */
export const secureAvailable = (): boolean => !!backend && getSecretStatus().phase === 'ready';

/** Told when values have been loaded from a secure store (at start, or when it changes). */
export function onSecretsReady(f: () => void): () => void { readyListeners.add(f); return () => readyListeners.delete(f); }

/**
 * Read the secret values into memory. Call once, early (main.tsx): it does not need the app's store.
 * Resolves when they are loaded, or when it is known no secure store can be used now.
 */
export async function startSecrets(opts: SecretsOptions = {}): Promise<void> {
  cfg = { ...defaults(), ...opts };
  if (cfg.hosted) {
    setSecretStatus({ phase: 'ready', where: memoryOnly() ? 'memory-only' : 'browser' });
    return;
  }
  offEngine?.();
  offEngine = cfg.onEngineUp(() => { void useEngine(); });
  if (cfg.engineUp() && await use(cfg.engine)) return;
  if (cfg.inHost && await use(cfg.host)) return;
  if (!backend && getSecretStatus().phase !== 'unavailable') {
    setSecretStatus({ phase: 'unavailable', where: 'none', error: 'Secret values are read from the system keychain once the Devvy engine is running.' });
  }
}

/** The engine became reachable: use its store (moving the editor's values into it). */
function useEngine(): Promise<boolean> {
  if (backend?.name === 'engine') return Promise.resolve(true);
  switching ??= use(cfg.engine).finally(() => { switching = null; });
  return switching;
}

async function use(b: SecureBackend): Promise<boolean> {
  const prev = backend;
  const prevStatus = getSecretStatus();
  if (!prev) setSecretStatus({ phase: 'loading' });
  let r;
  try { r = await b.load(); } catch (e) {
    if (prev) setSecretStatus(prevStatus);
    else setSecretStatus({ phase: 'unavailable', where: 'none', error: errText(e), keychain: isKeychain(e) });
    return false;
  }
  if (!r.persistent) {
    // The engine found no keychain: keep values where they are (never delete the only copy).
    if (prev) { setSecretStatus(prevStatus); return false; }
    setSecretStatus({ phase: 'unavailable', where: 'plain', error: 'No system keychain was found on this computer, so secret values stay saved with your variables, as before.' });
    return false;
  }
  if (prev?.name === 'host' && b.name === 'engine') {
    if (!await moveAll(prev, b)) { setSecretStatus(prevStatus); return false; }
    try { r = await b.load(); } catch { setSecretStatus(prevStatus); return false; }
  }
  backend = b;
  migrated = false;
  for (const [id, v] of Object.entries(r.values)) if (ID.test(id) && !putQ.has(id)) secretValues.set(id, v);
  setSecretStatus({ phase: 'ready', where: r.where, legacy: r.legacy });
  fill();
  await migrate();
  scheduleFlush();
  readyListeners.forEach((f) => { try { f(); } catch { /* the listener's own problem */ } });
  return true;
}

/** Move every value from one store to another (the editor's storage into the engine's), then remove them from the first. */
async function moveAll(from: SecureBackend, to: SecureBackend): Promise<boolean> {
  let values: Record<string, string>;
  try { values = (await from.load()).values; } catch { return false; }
  // Values written here since they were loaded are newer than either store's.
  for (const [id, v] of putQ) values[id] = v;
  const ids = Object.keys(values);
  if (!ids.length) return true;
  try { await to.write(values, [...delQ]); } catch { return false; }
  putQ.clear(); delQ.clear();
  for (const id of ids) secretValues.set(id, values[id]);
  await from.write({}, ids).catch(() => undefined);
  return true;
}

/** Put values from memory into the environments shown (after a load). */
function fill() {
  if (!store) return;
  const envs = store.getState().envs;
  const filled = withSecretValues(envs);
  for (const e of filled) for (const v of e.vars) if (isStoredSecret(v) && v.rev !== undefined) knownRev.set(v.sid!, v.rev);
  if (filled !== envs) store.setState({ envs: filled });
}

/**
 * Move secret values saved with their variables (plain text, by older versions or while no secure
 * store was there) into the secure store, then mark them so the saved copies no longer hold them.
 */
async function migrate(): Promise<void> {
  const home = secretHome();
  if (!store || !backend || (home !== 'keychain' && home !== 'host')) return;
  const put: Record<string, string> = {};
  const target = new Map<string, string>();   // env id + key + old sid -> sid
  let plain = false;
  for (const e of store.getState().envs) {
    for (const v of e.vars) {
      if (!v.secret || v.stored === home || v.stored === 'memory') continue;
      if (v.stored) {
        // Kept by the editor ('host') and read here: it moves with the next save. Unknown here: leave it.
        if (!v.sid || !secretValues.has(v.sid)) continue;
      } else if (!v.value) continue;
      // The same id in every window that migrates at once (VS Code's views), so no copies are left behind.
      const sid = v.sid && ID.test(v.sid) ? v.sid : `v.${e.id}.${v.key}`.replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 200);
      put[sid] = v.stored ? secretValues.get(v.sid!)! : v.value;
      if (!v.stored) plain = true;
      target.set(`${e.id}\u0000${v.key}\u0000${v.sid ?? ''}`, sid);
    }
  }
  if (!target.size) { migrated = true; return; }
  try { await backend.write(put, []); } catch (e) {
    setSecretStatus({ error: `Secret values could not be moved to the system keychain: ${errText(e)}. They stay saved as before.`, keychain: isKeychain(e) });
    return;
  }
  for (const [sid, v] of Object.entries(put)) secretValues.set(sid, v);
  const rev = newRev();
  const cur = store.getState().envs;
  store.setState({
    envs: cur.map((e) => ({
      ...e,
      vars: e.vars.map((v) => {
        const sid = v.secret ? target.get(`${e.id}\u0000${v.key}\u0000${v.sid ?? ''}`) : undefined;
        if (!sid || (!v.stored && v.value !== put[sid])) return v;   // changed meanwhile: the next save takes it
        knownRev.set(sid, rev);
        return { ...v, sid, stored: home, rev, value: put[sid] };
      }),
    })),
  });
  migrated = true;
  if (plain) cfg.compact();
}

/** Called for every change to the environments: save values, mark new secrets, delete removed ones. */
function onEnvs(envs: Environment[], prev: Environment[]) {
  const home = secretHome();
  const ready = getSecretStatus().phase === 'ready';
  const seen = new Set<string>();
  let changed = false;
  let reload = false;
  const next = envs.map((e) => {
    let ec = false;
    const vars = e.vars.map((v): Variable => {
      if (!v.secret) {
        if (!v.sid && !v.stored && v.rev === undefined) return v;
        // No longer secret: the value is saved with the variable again (and the stored one is deleted below).
        const { sid: _s, stored: _st, rev: _r, ...rest } = v;
        ec = true;
        return rest;
      }
      let nv = v;
      if (nv.stored && !nv.sid) {
        // A marker without an id says nothing: the value is the variable's own.
        const { stored: _st, ...rest } = nv;
        nv = rest;
        ec = true;
      }
      if (nv.sid && (seen.has(nv.sid) || !ID.test(nv.sid))) {
        // A copy of a variable gets an id of its own.
        const old = secretValues.get(nv.sid);
        nv = { ...nv, sid: newSid(), value: nv.value || old || '' };
        ec = true;
      }
      if (nv.sid) seen.add(nv.sid);
      if (!nv.stored) {
        // A new secret (or one marked secret just now) goes straight to the secure store, once the
        // plain values from before were moved (migrate). Without one, it is saved as before.
        if (!home || (home !== 'memory' && (!migrated || !ready))) return nv;
        if (!nv.sid) { nv = { ...nv, sid: newSid() }; seen.add(nv.sid!); }
        secretValues.set(nv.sid!, nv.value);
        if (home !== 'memory') { putQ.set(nv.sid!, nv.value); delQ.delete(nv.sid!); }
        const rev = newRev();
        knownRev.set(nv.sid!, rev);
        ec = true;
        return { ...nv, stored: home, rev };
      }
      const known = secretValues.get(nv.sid!);
      if (nv.value !== (known ?? '') && (nv.value !== '' || known !== undefined)) {
        // Typed (or cleared) here: keep it, and save it where values go now.
        secretValues.set(nv.sid!, nv.value);
        if (nv.stored !== 'memory' && home && home !== 'memory') {
          putQ.set(nv.sid!, nv.value);
          delQ.delete(nv.sid!);
        }
        const rev = newRev();
        knownRev.set(nv.sid!, rev);
        ec = true;
        return { ...nv, rev, ...(nv.stored !== 'memory' && home && home !== 'memory' ? { stored: home } : {}) };
      }
      if (nv.rev !== undefined && knownRev.get(nv.sid!) !== nv.rev) {
        // Another window changed this value: read it again.
        knownRev.set(nv.sid!, nv.rev);
        if (nv.stored !== 'memory') reload = true;
      }
      return nv;
    });
    if (!ec) return e;
    changed = true;
    return { ...e, vars };
  });
  // Values of secrets that are gone (the variable, or its whole environment, was deleted).
  const now = new Set(next.flatMap((e) => e.vars.filter((v) => v.secret && v.sid).map((v) => v.sid!)));
  for (const e of prev ?? []) {
    for (const v of e.vars ?? []) {
      if (!v.sid || now.has(v.sid)) continue;
      secretValues.delete(v.sid);
      putQ.delete(v.sid);
      knownRev.delete(v.sid);
      if (v.stored === 'keychain' || v.stored === 'host') delQ.add(v.sid);
    }
  }
  if (changed) store!.setState({ envs: next });
  if (reload) scheduleReload();
  if (putQ.size || delQ.size) scheduleFlush();
}

function scheduleFlush() {
  if (timer) return;
  timer = setTimeout(() => { timer = null; void flushSecrets(); }, cfg.flushDelayMs);
}

/**
 * "Try again" after the system keychain refused or did not answer (macOS asks again after each
 * update of the engine): the engine asks once more, then values are read or saved again.
 */
export async function retryKeychain(): Promise<void> {
  try { await engineKeychainRetry(); } catch { /* the read below says what is wrong */ }
  if (backend?.name === 'engine') {
    setSecretStatus({ error: undefined });
    await flushSecrets();
    return;
  }
  if (cfg.engineUp()) await useEngine();
}

/**
 * macOS: the person chose what to do with values an older version kept in the keychain. Unlock: the
 * engine reads them once (macOS asks for the Mac password), for every store; Start fresh: it leaves
 * them. Then the values are read again. The keychain is never asked otherwise.
 */
export async function resolveLegacySecrets(action: 'unlock' | 'fresh'): Promise<void> {
  let st;
  try { st = await engineLegacy(action); } catch (e) {
    const cur = getSecretStatus().legacy;
    setSecretStatus({ legacy: { state: 'denied', message: errText(e) || cur?.message || '' } });
    return;
  }
  setSecretStatus({ legacy: legacyOf(st) });
  if (backend?.name !== 'engine') { if (cfg.engineUp()) await useEngine(); return; }
  try {
    const r = await backend.load();
    for (const [id, v] of Object.entries(r.values)) if (ID.test(id) && !putQ.has(id)) secretValues.set(id, v);
    setSecretStatus({ legacy: r.legacy });
    fill();
    readyListeners.forEach((f) => { try { f(); } catch { /* the listener's own problem */ } });
  } catch { /* keep what is in memory; the status says the rest */ }
}

/** Write what is waiting to the secure store. On failure it stays queued and is tried again. */
export async function flushSecrets(): Promise<void> {
  if (!backend || getSecretStatus().phase !== 'ready' || (!putQ.size && !delQ.size)) return;
  const put = Object.fromEntries(putQ);
  const del = [...delQ];
  putQ.clear(); delQ.clear();
  try {
    await backend.write(put, del);
    if (getSecretStatus().error) setSecretStatus({ error: undefined });
  } catch (e) {
    for (const [id, v] of Object.entries(put)) if (!putQ.has(id)) putQ.set(id, v);
    for (const id of del) if (!putQ.has(id)) delQ.add(id);
    setSecretStatus({ error: `Secret values could not be saved to the system keychain: ${errText(e)}. They are kept in memory and saved again shortly.`, keychain: isKeychain(e) });
    if (!retry) retry = setTimeout(() => { retry = null; void flushSecrets(); }, 15_000);
  }
}

/** Read values again (another window changed some). Its save may still be on the way, so a value still missing is asked for again. */
function scheduleReload(tries = 3) {
  if (reloadTimer) return;
  reloadTimer = setTimeout(async () => {
    reloadTimer = null;
    if (!backend) return;
    try {
      const r = await backend.load();
      for (const [id, v] of Object.entries(r.values)) if (ID.test(id) && !putQ.has(id)) secretValues.set(id, v);
      fill();
    } catch { /* keep what is in memory */ }
    if (tries > 1 && store && pendingSecretNames(store.getState().envs).length) scheduleReload(tries - 1);
  }, 700);
}

/** Save one value that is not a variable (a connection's secrets: legacy/lib/connections.ts). */
export function putSecret(id: string, value: string): void {
  if (!ID.test(id)) throw new Error('Not a secret id.');
  secretValues.set(id, value);
  putQ.set(id, value);
  delQ.delete(id);
  scheduleFlush();
}
export function deleteSecret(id: string): void {
  if (!ID.test(id)) return;
  secretValues.delete(id);
  putQ.delete(id);
  delQ.add(id);
  scheduleFlush();
}

/**
 * Follow the app's store: fill in loaded values, move plain ones, and save every change. Call once
 * the store exists (app-main.tsx).
 */
export function connectSecretsToStore(s: EnvStore): void {
  unsubscribe?.();
  store = s;
  for (const e of s.getState().envs) for (const v of e.vars) if (isStoredSecret(v) && v.rev !== undefined) knownRev.set(v.sid!, v.rev);
  unsubscribe = s.subscribe((st, prev) => { if (st.envs !== prev.envs) onEnvs(st.envs, prev.envs); });
  fill();
  // Ids and markers for what is already there (secrets marked before this version, copies).
  onEnvs(s.getState().envs, []);
  if (secureAvailable()) void migrate().then(() => onEnvs(s.getState().envs, []));
}

/** The web app: keep secret values in memory only (never in this browser's storage), or not. */
export function setMemoryOnly(on: boolean): void {
  try { if (on) localStorage.setItem(MEMORY_ONLY, '1'); else localStorage.removeItem(MEMORY_ONLY); } catch { /* private mode */ }
  if (!cfg.hosted) return;
  setSecretStatus({ phase: 'ready', where: on ? 'memory-only' : 'browser' });
  if (!store) return;
  const envs = store.getState().envs;
  store.setState({
    envs: envs.map((e) => ({
      ...e,
      vars: e.vars.map((v) => {
        if (!v.secret) return v;
        if (on) { const sid = v.sid ?? newSid(); secretValues.set(sid, v.value); return { ...v, sid, stored: 'memory' as const }; }
        if (v.stored !== 'memory') return v;
        const { stored: _s, ...rest } = v;
        return { ...rest, value: v.value || secretValues.get(v.sid!) || '' };
      }),
    })),
  });
}

/** Where values are kept now, for the UI. */
export const secureWhere = (): SecureWhere => getSecretStatus().where;

/** Tests: forget everything. */
export function resetSecretsForTests(): void {
  unsubscribe?.(); unsubscribe = null; store = null; backend = null; migrated = false; switching = null;
  offEngine?.(); offEngine = null;
  putQ.clear(); delQ.clear(); knownRev.clear(); readyListeners.clear();
  if (timer) clearTimeout(timer); timer = null;
  if (retry) clearTimeout(retry); retry = null;
  if (reloadTimer) clearTimeout(reloadTimer); reloadTimer = null;
  cfg = defaults();
}
