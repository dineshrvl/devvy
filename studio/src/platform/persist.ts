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
 * In VS Code there is a second copy that needs no engine: the extension keeps the same items in a file in
 * the same data folder (extension/src/userStore.ts), so uninstalling or reinstalling the extension, or
 * VS Code clearing its own storage, loses nothing. The same rules apply to it (newer wins per item,
 * on first meeting the file wins), and an item that arrives from one copy is passed on to the other.
 *
 * Company server (platform/companyServer.ts): when the person is signed in to their company's Devvy
 * server and lets it keep their data, the server is a third copy with the same rules (newer wins per
 * item, deletions as tombstones): backend/studio/store_routes.py answers there with that person's own
 * items (backend/company/store.py). It works in the web app on the company's server too, and the
 * first meeting is only started once the person has agreed to send this device's data
 * (shell/CompanyServer.tsx asks). `connectCompany` / `disconnectCompany`.
 *
 * Not used on the public web app (it keeps nothing on the server). With no engine and no editor, the
 * window's own storage is all there is, as before. Credentials typed into a request stay in memory
 * (legacy/tabState). Environment variables are saved like the rest, except the values of secret ones:
 * those go to the system keychain (state/secrets.ts, backend/studio/secrets_routes.py), and only the
 * variable's name and a marker are saved here. Older versions saved secret values here in plain text;
 * once they are moved out, `requestCompact` has the database file rewritten so no copy is left in it.
 */
import { backendUrl } from './api';
import { HOSTED } from './hosted';
import { inHost, request } from './host';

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
 * an editor tab's sync marks, and the web app's pairing token for the engine (a credential for this
 * origin only: it is never copied into the engine's database).
 */
const SKIP = /^devvy:(persist:|panel:(?!tabs:)|reloadedForDeploy|workflows:runner|video-studio:engine|qr-scanner:source|recorders:prefs)|^devvy-media-(device|job)-|^devvy-local-engine$|^devvy-company$/;
/**
 * A VS Code tool tab's own tool state (state/panelStorage.ts): kept in the editor's file in the data
 * folder, so it outlives the webview's storage and goes with Export / Import, but not in the engine's
 * database, which the desktop app shares and which has no use for it.
 */
const EDITOR_ONLY = /^devvy:panel:tabs:/;
export const tracked = (key: string) => /^devvy(-|:|\.|_)/.test(key) && !SKIP.test(key);
/** Whether a copy keeps this item. */
const keeps = (r: { name: Remote['name'] }, ns: string, key: string) => r.name === 'editor' || ns !== LS || !EDITOR_ONLY.test(key);

const g = globalThis as { localStorage?: Storage };
let original: { set: Storage['setItem']; remove: Storage['removeItem'] } | null = null;
let patched: Storage | null = null;
let meta: Record<string, number> = {};
let started = false;
const adapters = new Map<string, Adapter>();
const listeners = new Set<(changed: StoreItem[], from: Remote['name']) => void>();
const connectedListeners = new Set<() => void>();
let readyResolve: () => void = () => {};
/** Settles once the first exchange with the database is done, or it was given up for now. */
export const persistReady: Promise<void> = new Promise((r) => { readyResolve = r; });

const id = (ns: string, key: string) => `${ns}/${key}`;
const now = () => Date.now();
function loadMeta() { try { meta = JSON.parse(g.localStorage?.getItem(META) || '{}') || {}; } catch { meta = {}; } }
function saveMeta() { try { (original?.set ?? g.localStorage!.setItem).call(g.localStorage!, META, JSON.stringify(meta)); } catch { /* full */ } }

/** A copy the window keeps in step with: the engine's database, or the editor's file. */
interface Remote {
  name: 'engine' | 'editor' | 'company';
  get(): Promise<StoreItem[]>;
  put(items: StoreItem[]): Promise<void>;
  /** Marks that the first meeting is done (the remote wins where both have an item until then). */
  syncedKey: string;
  connected: boolean;
  started: boolean;
  queue: Map<string, StoreItem>;
  timer: ReturnType<typeof setTimeout> | null;
  retry: ReturnType<typeof setTimeout> | null;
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

const fresh = (name: Remote['name'], syncedKey: string, get: Remote['get'], put: Remote['put']): Remote =>
  ({ name, get, put, syncedKey, connected: false, started: false, queue: new Map(), timer: null, retry: null });

const engine: Remote = fresh('engine', SYNCED,
  async () => (await call('GET', undefined, 5000)).items ?? [],
  async (items) => { for (let i = 0; i < items.length; i += 500) await call('POST', { items: items.slice(i, i + 500) }); });
const editor: Remote = fresh('editor', `${SYNCED}:editor`,
  async () => (await request<{ items?: StoreItem[] }>('store', { op: 'get' })).items ?? [],
  async (items) => { await request('store', { op: 'put', items }); });
/** The company server (platform/companyServer.ts sets how to reach it); not connected until connectCompany. */
let companyIo: { get(): Promise<StoreItem[]>; put(items: StoreItem[]): Promise<void> } | null = null;
const company: Remote = fresh('company', `${SYNCED}:company`,
  async () => { if (!companyIo) throw new Error('no company server'); return companyIo.get(); },
  async (items) => { if (!companyIo) throw new Error('no company server'); for (let i = 0; i < items.length; i += 500) await companyIo.put(items.slice(i, i + 500)); });
const remotes = [engine, editor, company];

/** Note a change and send it soon (to each copy that is there). */
export function changed(ns: string, key: string, value: unknown): void {
  if (!started) return;
  const t = Math.max(now(), (meta[id(ns, key)] ?? 0) + 1);
  meta[id(ns, key)] = t;
  saveMeta();
  for (const r of remotes) if (r.connected && keeps(r, ns, key)) enqueue(r, { ns, key, value, updated: t }); // else the first exchange sends whatever is newer
}

function enqueue(r: Remote, it: StoreItem) {
  r.queue.set(id(it.ns, it.key), it);
  if (!r.timer) r.timer = setTimeout(() => { r.timer = null; void flushRemote(r); }, 400);
}

/**
 * Old copies of replaced values can stay in the database file (SQLite keeps freed pages and its
 * write-ahead log until they are reused). After secret values were taken out of the saved data, ask
 * for the file to be compacted once the change has been sent. (The editor's file is rewritten whole
 * on every change, so it keeps no old copies.)
 */
export function requestCompact(): void {
  try { (original?.set ?? g.localStorage!.setItem).call(g.localStorage!, COMPACT, '1'); } catch { /* full */ }
  if (engine.connected && !engine.queue.size) void compactIfAsked();
}

async function compactIfAsked(): Promise<void> {
  if (g.localStorage?.getItem(COMPACT) !== '1') return;
  try {
    await call('POST', {}, 60_000, '/compact');
    (original?.remove ?? g.localStorage!.removeItem).call(g.localStorage!, COMPACT);
  } catch { /* tried again after the next send */ }
}

/** Whether the engine's database is reachable now (the first exchange is done and nothing has failed since). */
export const persistConnected = (): boolean => engine.connected;
/** Told each time the engine's database becomes reachable (the first exchange, and again after it was away). */
export function onPersistConnected(f: () => void): () => void { connectedListeners.add(f); return () => connectedListeners.delete(f); }

/** Send what is waiting, to every copy. On failure it stays queued and goes with the next change or exchange. */
export async function flush(): Promise<void> {
  await Promise.all(remotes.filter((r) => r.queue.size).map(flushRemote));
}

async function flushRemote(r: Remote): Promise<void> {
  if (!r.queue.size) return;
  const items = [...r.queue.values()];
  r.queue.clear();
  try {
    await r.put(items);
    if (r === engine && !r.queue.size) await compactIfAsked();
  } catch {
    for (const it of items) if (!r.queue.has(id(it.ns, it.key))) r.queue.set(id(it.ns, it.key), it);
    r.connected = false;
    scheduleRetry(r);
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

/** One exchange with a copy: take its newer items, send ours. Returns what changed here. */
async function exchange(r: Remote): Promise<StoreItem[]> {
  const server: StoreItem[] = await r.get();
  const first = g.localStorage?.getItem(r.syncedKey) !== '1';
  const onServer = new Map(server.map((s) => [id(s.ns, s.key), s]));
  const applied: StoreItem[] = [];
  for (const s of server) {
    if (!keeps(r, s.ns, s.key)) continue;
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
  // Ours that are newer, or that this copy does not have.
  const local = [...lsList(), ...(await Promise.all([...adapters.values()].map((a) => a.list().catch(() => [])))).flat()];
  const send: StoreItem[] = [];
  for (const l of local) {
    if (!keeps(r, l.ns, l.key)) continue;
    const k = id(l.ns, l.key);
    const s = onServer.get(k);
    const mine = meta[k] ?? 1;
    if (!s || (!first && mine > s.updated)) { meta[k] = mine; send.push({ ...l, updated: mine }); }
  }
  // Deletions made here while this copy was away (no local item, newer than its own).
  for (const [k, t] of Object.entries(meta)) {
    const [ns, ...rest] = k.split('/');
    const key = rest.join('/');
    const s = onServer.get(k);
    if (!keeps(r, ns, key)) continue;
    if (s && s.value !== null && t > s.updated && !local.some((l) => l.ns === ns && l.key === key)) send.push({ ns, key, value: null, updated: t });
  }
  for (const it of send) r.queue.set(id(it.ns, it.key), it);
  saveMeta();
  try { original!.set.call(g.localStorage!, r.syncedKey, '1'); } catch { /* full */ }
  const was = r.connected;
  r.connected = true;
  // What came from this copy goes on to the other one, so both stay whole.
  for (const o of remotes) if (o !== r && o.connected) for (const it of applied) if (keeps(o, it.ns, it.key)) enqueue(o, it);
  await flushRemote(r);
  if (r === engine) {
    await compactIfAsked();
    if (!was) connectedListeners.forEach((f) => { try { f(); } catch { /* a listener's own problem */ } });
  }
  return applied;
}

/**
 * Take the editor's newer items now: it says its file changed (an AI tool wrote workflows there,
 * extension/src/aiRecords.ts). Returns what changed here; nothing when the editor is not connected.
 */
export async function pullEditor(): Promise<StoreItem[]> {
  return editor.connected ? exchange(editor) : [];
}

function scheduleRetry(r: Remote) {
  if (r.retry || !r.started) return;
  r.retry = setTimeout(async () => {
    r.retry = null;
    try {
      const applied = await exchange(r);
      if (applied.length) listeners.forEach((f) => f(applied, r.name));
    } catch { scheduleRetry(r); }
  }, 15_000);
}

/** Told when a later exchange (the engine came up after the app) brought in newer data. */
export function onRemoteChange(f: (changed: StoreItem[], from: Remote['name']) => void): () => void { listeners.add(f); return () => listeners.delete(f); }

/** Let another store take part (workflows). Call before startPersistence settles. */
export function registerAdapter(nsPrefix: string, a: Adapter): void { adapters.set(nsPrefix, a); }

/** The first exchange with a copy, trying for up to `waitMs`; if it is not there, again every 15 seconds. */
async function connect(r: Remote, waitMs: number): Promise<void> {
  r.started = true;
  const deadline = now() + waitMs;
  try {
    for (;;) {
      try { await exchange(r); return; }
      catch { if (now() + 300 > deadline) throw new Error(`no ${r.name}`); await new Promise((res) => setTimeout(res, 300)); }
    }
  } catch { scheduleRetry(r); }
}

/**
 * Start: watch writes, then do the first exchange: with the editor's file first (in VS Code; it is
 * always there), then with the engine, waiting up to `waitMs` for it. If the engine is not there yet
 * the app starts from what it has and the exchange is tried again every 15 seconds.
 */
export async function startPersistence(opts: { waitMs?: number; enabled?: boolean; editor?: boolean; engine?: boolean } = {}): Promise<void> {
  if (opts.enabled === false || HOSTED || !g.localStorage) { readyResolve(); return; }
  started = true;
  loadMeta();
  watchLocalStorage();
  if (opts.editor ?? inHost()) await connect(editor, 3000);
  if (opts.engine !== false) await connect(engine, opts.waitMs ?? 1500); // the mobile edition has no engine
  readyResolve();
}

/**
 * Keep this device in step with the person's data on the company server. `key` names the server and
 * the person (a first meeting for each). Starts the watching of saved data if the app did not (the
 * web app). Resolves after the first exchange with what it brought in (also told to onRemoteChange
 * listeners), or [] when the server is not reachable now (tried again every 15 seconds).
 */
export async function connectCompany(io: NonNullable<typeof companyIo>, key: string): Promise<StoreItem[]> {
  if (!g.localStorage) return [];
  if (!started) { started = true; loadMeta(); watchLocalStorage(); }
  disconnectCompany();
  companyIo = io;
  company.syncedKey = `${SYNCED}:company:${key}`;
  company.started = true;
  try {
    const applied = await exchange(company);
    if (applied.length) listeners.forEach((f) => f(applied, 'company'));
    return applied;
  } catch { scheduleRetry(company); return []; }
}

/** Stop sending to the company server (sign-out, or sync turned off). What is on this device stays. */
export function disconnectCompany(): void {
  if (company.timer) clearTimeout(company.timer);
  if (company.retry) clearTimeout(company.retry);
  Object.assign(company, { connected: false, started: false, timer: null, retry: null });
  company.queue.clear();
  companyIo = null;
}

/** Whether this device has met the person's data on the company server before (`key` as for connectCompany). */
export function companyMetBefore(key: string): boolean {
  try { return g.localStorage?.getItem(`${SYNCED}:company:${key}`) === '1'; } catch { return false; }
}

/** Whether the company server's copy is connected now. */
export const companyConnected = (): boolean => company.connected;

/** Tests: forget everything and undo the patch. */
export function resetPersistenceForTests(): void {
  if (original && patched) { patched.setItem = original.set; patched.removeItem = original.remove; }
  original = null; meta = {}; started = false; adapters.clear(); listeners.clear(); connectedListeners.clear(); companyIo = null;
  for (const r of remotes) {
    if (r.timer) clearTimeout(r.timer);
    if (r.retry) clearTimeout(r.retry);
    Object.assign(r, { connected: false, started: false, timer: null, retry: null });
    r.queue.clear();
  }
}
