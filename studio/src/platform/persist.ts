/**
 * Saved data on this computer, the way Postman and Insomnia keep it: in a database in the app's data
 * folder (the engine's SQLite file, backend/studio/store_routes.py), shared by the desktop app and the
 * VS Code extension on the same computer, and safe from clearing the window's storage.
 *
 * The window keeps its fast copy (localStorage for collections, environments, history, settings and
 * tool state; IndexedDB for workflows) and every change is written through to the database. At start,
 * before the app reads anything, the newer side wins for each item: what the database has newer is
 * copied in, and what this window has newer (or the database lacks) is sent. Deleting an item sends a
 * deletion too, so it reaches the other copy.
 *
 * The first time a window meets the database, the database wins wherever both have an item, so a fresh
 * install (VS Code after the desktop app, say) picks up what is saved instead of overwriting it with
 * its defaults. Items only this window has are sent.
 *
 * Not used on the public web app (it keeps nothing on the server) or when there is no engine: then the
 * window's own storage is all there is, as before. Credentials typed into a request stay in memory
 * (legacy/tabState). Environment variables are saved like the rest, except the values of secret ones:
 * those go to the system keychain (state/secrets.ts, backend/studio/secrets_routes.py), and only the
 * variable's name and a marker are saved here. Older versions saved secret values here in plain text;
 * once they are moved out, `requestCompact` has the database file rewritten so no copy is left in it.
 */
import { backendUrl } from './api';
import { HOSTED } from './hosted';

export interface StoreItem { ns: string; key: string; value: unknown; updated: number }
/** Another store (IndexedDB for workflows) that takes part, for the namespaces it owns. */
export interface Adapter {
  /** Everything it holds now, for the first push. */
  list(): Promise<{ ns: string; key: string; value: unknown }[]>;
  /** Put the database's newer copy in (value null: delete it). */
  apply(ns: string, key: string, value: unknown): Promise<void>;
}

const META = 'devvy:persist:meta';
const SYNCED = 'devvy:persist:synced';
/** Set when values that must leave no trace were replaced: the database file is compacted after the next send. */
const COMPACT = 'devvy:persist:compact';
const LS = 'ls';
/**
 * Window-only keys: this computer's camera and recorder choices, running jobs, the runner's location,
 * an editor tab's own tool state, and the web app's pairing token for the engine (a credential for this
 * origin only: it is never copied into the engine's database).
 */
const SKIP = /^devvy:(persist:|panel:|reloadedForDeploy|workflows:runner|video-studio:engine|qr-scanner:source|recorders:prefs)|^devvy-media-(device|job)-|^devvy-local-engine$/;
export const tracked = (key: string) => /^devvy(-|:|\.|_)/.test(key) && !SKIP.test(key);

const g = globalThis as { localStorage?: Storage };
let original: { set: Storage['setItem']; remove: Storage['removeItem'] } | null = null;
let patched: Storage | null = null;
let meta: Record<string, number> = {};
let started = false;
let connected = false;
const queue = new Map<string, StoreItem>();
let timer: ReturnType<typeof setTimeout> | null = null;
const adapters = new Map<string, Adapter>();
const listeners = new Set<(changed: StoreItem[]) => void>();
const connectedListeners = new Set<() => void>();
let readyResolve: () => void = () => {};
/** Settles once the first exchange with the database is done, or it was given up for now. */
export const persistReady: Promise<void> = new Promise((r) => { readyResolve = r; });

const id = (ns: string, key: string) => `${ns}/${key}`;
const now = () => Date.now();
function loadMeta() { try { meta = JSON.parse(g.localStorage?.getItem(META) || '{}') || {}; } catch { meta = {}; } }
function saveMeta() { try { (original?.set ?? g.localStorage!.setItem).call(g.localStorage!, META, JSON.stringify(meta)); } catch { /* full */ } }

/** Note a change and send it soon (if the database is there). */
export function changed(ns: string, key: string, value: unknown): void {
  if (!started) return;
  const t = Math.max(now(), (meta[id(ns, key)] ?? 0) + 1);
  meta[id(ns, key)] = t;
  saveMeta();
  if (!connected) return;  // the first exchange sends whatever is newer
  queue.set(id(ns, key), { ns, key, value, updated: t });
  if (!timer) timer = setTimeout(() => { timer = null; void flush(); }, 400);
}

async function call(method: 'GET' | 'POST', body?: unknown, timeoutMs = 8000, path = ''): Promise<any> {
  const r = await fetch(`${backendUrl()}/api/studio/store${path}`, {
    method, signal: AbortSignal.timeout(timeoutMs),
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(`store ${r.status}`);
  return r.json();
}

/**
 * Old copies of replaced values can stay in the database file (SQLite keeps freed pages and its
 * write-ahead log until they are reused). After secret values were taken out of the saved data, ask
 * for the file to be compacted once the change has been sent.
 */
export function requestCompact(): void {
  try { (original?.set ?? g.localStorage!.setItem).call(g.localStorage!, COMPACT, '1'); } catch { /* full */ }
  if (connected && !queue.size) void compactIfAsked();
}

async function compactIfAsked(): Promise<void> {
  if (g.localStorage?.getItem(COMPACT) !== '1') return;
  try {
    await call('POST', {}, 60_000, '/compact');
    (original?.remove ?? g.localStorage!.removeItem).call(g.localStorage!, COMPACT);
  } catch { /* tried again after the next send */ }
}

/** Whether the database is reachable now (the first exchange is done and nothing has failed since). */
export const persistConnected = (): boolean => connected;
/** Told each time the database becomes reachable (the first exchange, and again after it was away). */
export function onPersistConnected(f: () => void): () => void { connectedListeners.add(f); return () => connectedListeners.delete(f); }

/** Send what is waiting. On failure it stays queued and goes with the next change or exchange. */
export async function flush(): Promise<void> {
  if (!queue.size) return;
  const items = [...queue.values()];
  queue.clear();
  try {
    for (let i = 0; i < items.length; i += 500) await call('POST', { items: items.slice(i, i + 500) });
    if (!queue.size) await compactIfAsked();
  } catch {
    for (const it of items) if (!queue.has(id(it.ns, it.key))) queue.set(id(it.ns, it.key), it);
    connected = false;
    scheduleRetry();
  }
}

/** Patch localStorage so every write to a tracked key is noted and sent. */
function watchLocalStorage() {
  if (original || !g.localStorage) return;
  // The browser's Storage (shared with sessionStorage, hence the check on `this`); tests use their own.
  const ls = g.localStorage;
  const proto = Object.getPrototypeOf(ls) as Storage;
  patched = proto;
  original = { set: proto.setItem, remove: proto.removeItem };
  proto.setItem = function (this: Storage, key: string, value: string) {
    original!.set.call(this, key, value);
    if (this === ls && tracked(key)) changed(LS, key, value);
  };
  proto.removeItem = function (this: Storage, key: string) {
    const had = this === ls && tracked(key) && this.getItem(key) !== null;
    original!.remove.call(this, key);
    if (had) changed(LS, key, null);
  };
}

function lsList(): { ns: string; key: string; value: unknown }[] {
  const ls = g.localStorage!;
  const out = [];
  for (let i = 0; i < ls.length; i++) {
    const k = ls.key(i);
    if (k && tracked(k)) out.push({ ns: LS, key: k, value: ls.getItem(k) });
  }
  return out;
}

/** One exchange: take the database's newer items, send ours. Returns what changed here. */
async function exchange(): Promise<StoreItem[]> {
  const server: StoreItem[] = (await call('GET', undefined, 5000)).items ?? [];
  const first = g.localStorage?.getItem(SYNCED) !== '1';
  const onServer = new Map(server.map((s) => [id(s.ns, s.key), s]));
  const applied: StoreItem[] = [];
  for (const s of server) {
    const mine = meta[id(s.ns, s.key)] ?? 0;
    if (!(first || s.updated > mine) || mine === s.updated) continue;
    if (s.ns === LS) {
      if (s.value === null) original!.remove.call(g.localStorage!, s.key);
      else original!.set.call(g.localStorage!, s.key, String(s.value));
    } else {
      const a = [...adapters].find(([p]) => s.ns.startsWith(p))?.[1];
      if (!a) continue;
      await a.apply(s.ns, s.key, s.value);
    }
    meta[id(s.ns, s.key)] = s.updated;
    applied.push(s);
  }
  // Ours that are newer, or that the database does not have.
  const local = [...lsList(), ...(await Promise.all([...adapters.values()].map((a) => a.list().catch(() => [])))).flat()];
  const send: StoreItem[] = [];
  for (const l of local) {
    const k = id(l.ns, l.key);
    const s = onServer.get(k);
    const mine = meta[k] ?? 1;
    if (!s || (!first && mine > s.updated)) { meta[k] = mine; send.push({ ...l, updated: mine }); }
  }
  // Deletions made here while the database was away (no local item, newer than the database's).
  for (const [k, t] of Object.entries(meta)) {
    const [ns, ...rest] = k.split('/');
    const key = rest.join('/');
    const s = onServer.get(k);
    if (s && s.value !== null && t > s.updated && !local.some((l) => l.ns === ns && l.key === key)) send.push({ ns, key, value: null, updated: t });
  }
  for (const it of send) queue.set(id(it.ns, it.key), it);
  saveMeta();
  try { original!.set.call(g.localStorage!, SYNCED, '1'); } catch { /* full */ }
  const was = connected;
  connected = true;
  await flush();
  await compactIfAsked();
  if (!was) connectedListeners.forEach((f) => { try { f(); } catch { /* a listener's own problem */ } });
  return applied;
}

let retry: ReturnType<typeof setTimeout> | null = null;
function scheduleRetry() {
  if (retry) return;
  retry = setTimeout(async () => {
    retry = null;
    try {
      const applied = await exchange();
      if (applied.length) listeners.forEach((f) => f(applied));
    } catch { scheduleRetry(); }
  }, 15_000);
}

/** Told when a later exchange (the engine came up after the app) brought in newer data. */
export function onRemoteChange(f: (changed: StoreItem[]) => void): () => void { listeners.add(f); return () => listeners.delete(f); }

/** Let another store take part (workflows). Call before startPersistence settles. */
export function registerAdapter(nsPrefix: string, a: Adapter): void { adapters.set(nsPrefix, a); }

/**
 * Start: watch writes, then do the first exchange, waiting up to `waitMs` for the engine. If it is not
 * there yet the app starts from the window's copy and the exchange is tried again every 15 seconds.
 */
export async function startPersistence(opts: { waitMs?: number; enabled?: boolean } = {}): Promise<void> {
  if (opts.enabled === false || HOSTED || !g.localStorage) { readyResolve(); return; }
  started = true;
  loadMeta();
  watchLocalStorage();
  const deadline = now() + (opts.waitMs ?? 1500);
  try {
    for (;;) {
      try { await exchange(); break; }
      catch { if (now() + 300 > deadline) throw new Error('no engine'); await new Promise((r) => setTimeout(r, 300)); }
    }
  } catch { scheduleRetry(); }
  readyResolve();
}

/** Tests: forget everything and undo the patch. */
export function resetPersistenceForTests(): void {
  if (original && patched) { patched.setItem = original.set; patched.removeItem = original.remove; }
  original = null; meta = {}; started = false; connected = false; queue.clear(); adapters.clear(); listeners.clear(); connectedListeners.clear();
  if (timer) clearTimeout(timer); timer = null;
  if (retry) clearTimeout(retry); retry = null;
}
