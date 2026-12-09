/**
 * The user's Devvy data as the editor's AI tools change it (backend/ai_author.py), through the same
 * owners the views use, so every open Devvy view and the sidebar update at once:
 *
 * - collections: the app's Collections (appCollections.ts), each collection, folder and item a record.
 * - requests: the API Client's collection (sync.ts SyncHub), each folder and saved request a record.
 * - variables, my_tools: the app's saved state (`devvy-studio-v2`: environments and My tools). Written to
 *   the saved data file (userStore.ts) and sent to every open view as a `shared` change, which they
 *   take as if another tab had made it (studio/src/state/store.ts applySharedState).
 * - workflows: the saved data file (`wf.workflows`), then every open view is asked to read it again
 *   (`storeChanged`, studio/src/platform/hostApp.ts).
 *
 * Records are {kind, id, value}; a value of null removes one. The engine checks every change against
 * the app's shapes and keeps the undo journal; this side checks again what must never happen:
 * - no secret value leaves: a secret variable's value is replaced by HIDDEN (when it has one), and a
 *   secret that holds a value is never changed or removed;
 * - device permissions (a tool's or workflow's access to secrets or the network) are never shown or set:
 *   they are left out of what is read and kept as they are on every write.
 *
 * Kept free of the `vscode` module so it can be tested on its own.
 */
import type { StoreItem } from './userStore';

export const APP_STATE_KEY = 'devvy-studio-v2';
export const WORKFLOWS_NS = 'wf.workflows';
export const HIDDEN = '[hidden by Devvy]';
export const AREAS = ['collections', 'requests', 'variables', 'workflows', 'my_tools'] as const;
export type Area = (typeof AREAS)[number];

export interface Rec { kind: string; id: string; value: unknown }
type Obj = Record<string, any>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const PERMISSIONS = ['allowSecrets', 'allowNetwork'];
const without = (v: Obj, keys: string[]) => Object.fromEntries(Object.entries(v).filter(([k]) => !keys.includes(k)));

export interface EntryStore {
  list(): StoreItem[];
  put(items: StoreItem[]): Promise<number>;
}

/** The app's saved state: the newest of what a view last shared and what the saved data file holds. */
export class AppState {
  private latest: { value: string; at: number } | undefined;

  constructor(
    private readonly store: () => EntryStore,
    /** Send a `shared` change to every open Devvy view (appHost.ts). */
    private readonly share: (name: string, value: string) => void,
  ) {}

  /** A view shared its state (the `shared` message). */
  noteShared(name: string, value: string) { if (name === APP_STATE_KEY) this.latest = { value, at: Date.now() }; }

  private item(): StoreItem | undefined { return this.store().list().find((i) => i.ns === 'ls' && i.key === APP_STATE_KEY); }

  /** The saved state object ({state, version}). */
  read(): Obj {
    const it = this.item();
    const raw = this.latest && (!it || this.latest.at >= it.updated) ? this.latest.value : it?.value;
    try {
      const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (isObj(v) && isObj(v.state)) return v;
    } catch { /* damaged: start from an empty state */ }
    return { state: {}, version: 1 };
  }

  get state(): Obj { return this.read().state; }

  /** Change the state; written to the file, then sent to every open view. */
  async update(fn: (state: Obj) => Obj): Promise<number> {
    const whole = this.read();
    const next = { ...whole, state: fn(structuredClone(whole.state)) };
    const value = JSON.stringify(next);
    const t = Math.max(Date.now(), (this.item()?.updated ?? 0) + 1);
    await this.store().put([{ ns: 'ls', key: APP_STATE_KEY, value, updated: t }]);
    this.latest = { value, at: t };
    this.share(APP_STATE_KEY, value);
    return t;
  }
}

/* ------------------------------------------------ variables ------------------------------------------------ */

const envList = (s: Obj): Obj[] => (Array.isArray(s.envs) ? s.envs.filter((e: unknown) => isObj(e) && typeof e.id === 'string') : []);
const filledSecret = (v: Obj | undefined) => !!(v && v.secret && (v.sid || v.stored || v.value));

/** The environment the app starts with (studio/src/state/store.ts): what it shows while there are none saved. */
const DEFAULT_ENV = { id: 'default', name: 'Default', vars: [] as Obj[] };

/** A variable as the AI may see it: a secret's value never. */
export function varView(v: Obj): Obj {
  if (!v.secret) return { ...v };
  const out: Obj = { key: v.key, value: filledSecret(v) ? HIDDEN : '', secret: true };
  for (const k of ['sid', 'stored']) if (v[k]) out[k] = v[k];
  return out;
}

export function variableRecords(s: Obj): Rec[] {
  const out: Rec[] = [];
  const envs = envList(s);
  for (const e of envs.length ? envs : [DEFAULT_ENV]) {
    out.push({ kind: 'env', id: e.id, value: { id: e.id, name: String(e.name ?? ''), active: e.id === s.activeEnvId } });
    for (const v of Array.isArray(e.vars) ? e.vars : []) if (isObj(v) && typeof v.key === 'string') out.push({ kind: 'var', id: `${e.id}/${v.key}`, value: varView(v) });
  }
  return out;
}

export function putVariables(s: Obj, ops: Rec[]): Obj {
  // A state that never had environments shows the app's default one: kept, as the app would.
  const have = envList(s);
  const envs: Obj[] = (have.length ? have : [DEFAULT_ENV]).map((e) => ({ ...e, vars: Array.isArray(e.vars) ? [...e.vars] : [] }));
  for (const op of ops) {
    if (op.kind === 'env') {
      const i = envs.findIndex((e) => e.id === op.id);
      if (op.value === null) {
        if (i < 0) continue;
        if (envs[i].vars.some((v: Obj) => filledSecret(v))) throw new Error('This environment holds secrets: delete it in Devvy.');
        envs.splice(i, 1);
      } else {
        const name = isObj(op.value) && typeof op.value.name === 'string' && op.value.name.trim() ? op.value.name.trim().slice(0, 100) : undefined;
        if (!name) throw new Error('An environment needs a name.');
        if (i >= 0) envs[i] = { ...envs[i], name }; else envs.push({ id: op.id, name, vars: [] });
      }
    } else if (op.kind === 'var') {
      const cut = op.id.indexOf('/');
      const env = envs.find((e) => e.id === op.id.slice(0, cut));
      const key = op.id.slice(cut + 1);
      if (!env || cut < 0) throw new Error('No such environment.');
      const i = env.vars.findIndex((v: Obj) => v.key === key);
      const cur = i >= 0 ? env.vars[i] : undefined;
      if (filledSecret(cur)) throw new Error(`${key} is a secret: the user changes it in Devvy.`);
      if (op.value === null) { if (i >= 0) env.vars.splice(i, 1); continue; }
      if (!isObj(op.value) || op.value.key !== key) throw new Error('Not a variable.');
      const v = op.value;
      if (v.secret && (v.value || v.sid || v.stored)) throw new Error('A secret is only added empty, for the user to fill in.');
      const next: Obj = v.secret ? { key, value: '', secret: true } : { ...(cur && !cur.secret ? cur : {}), key, value: String(v.value ?? '') };
      if (!v.secret) delete next.secret;
      if (i >= 0) env.vars[i] = next; else env.vars.push(next);
    } else throw new Error('Not a variable record.');
  }
  // The app keeps its own copy when it is given no environments, so the last one removed becomes the default again.
  if (!envs.length) envs.push({ ...DEFAULT_ENV, vars: [] });
  const active = envs.some((e) => e.id === s.activeEnvId) ? s.activeEnvId : envs[0].id;
  return { ...s, envs, activeEnvId: active };
}

/* ------------------------------------------------ My tools ------------------------------------------------ */

const toolList = (s: Obj): Obj[] => (Array.isArray(s.userTools) ? s.userTools.filter((t: unknown) => isObj(t) && typeof t.id === 'string') : []);

export const toolRecords = (s: Obj): Rec[] => toolList(s).map((t) => ({ kind: 'tool', id: t.id, value: without(t, PERMISSIONS) }));

export function putTools(s: Obj, ops: Rec[]): Obj {
  const tools = [...toolList(s)];
  for (const op of ops) {
    if (op.kind !== 'tool' || !/^[\w.-]{1,120}$/.test(op.id)) throw new Error('Not a tool record.');
    const i = tools.findIndex((t) => t.id === op.id);
    if (op.value === null) { if (i >= 0) tools.splice(i, 1); continue; }
    if (!isObj(op.value) || op.value.id !== op.id || typeof op.value.name !== 'string') throw new Error('Not a tool.');
    // The user's own grants stay as they are; the AI never gives any.
    const keep = i >= 0 ? Object.fromEntries(PERMISSIONS.filter((k) => k in tools[i]).map((k) => [k, tools[i][k]])) : {};
    const next = { ...without(op.value, PERMISSIONS), ...keep };
    if (i >= 0) tools[i] = next; else tools.push(next);
  }
  return { ...s, userTools: tools };
}

/* ------------------------------------------------ workflows ------------------------------------------------ */

export const workflowRecords = (store: EntryStore): Rec[] => store.list()
  .filter((i) => i.ns === WORKFLOWS_NS && isObj(i.value))
  .map((i) => ({ kind: 'workflow', id: i.key, value: without(i.value as Obj, ['allowSecrets']) }));

/** Workflows written to the saved data file, newer than what it has; returns the time used. */
export async function putWorkflows(store: EntryStore, ops: Rec[]): Promise<number> {
  const have = new Map(store.list().filter((i) => i.ns === WORKFLOWS_NS).map((i) => [i.key, i]));
  const t = Math.max(Date.now(), ...[...have.values()].map((i) => i.updated + 1));
  const items: StoreItem[] = ops.map((op) => {
    if (op.kind !== 'workflow' || !/^[\w-]{1,100}$/.test(op.id)) throw new Error('Not a workflow record.');
    if (op.value === null) return { ns: WORKFLOWS_NS, key: op.id, value: null, updated: t };
    if (!isObj(op.value) || op.value.id !== op.id || !Array.isArray(op.value.steps)) throw new Error('Not a workflow.');
    const old = have.get(op.id)?.value;
    const keep = isObj(old) && old.allowSecrets === true ? { allowSecrets: true } : {};
    return { ns: WORKFLOWS_NS, key: op.id, value: { ...without(op.value, ['allowSecrets']), ...keep }, updated: t };
  });
  await store.put(items);
  return t;
}

/* ------------------------------------------------ all areas ------------------------------------------------ */

export interface Owners {
  collections: { records(): Rec[]; putRecords(ops: Rec[]): Promise<void> };
  requests: { collection: { folders: unknown[]; requests: unknown[] }; putRecords(ops: Rec[]): Promise<unknown> };
  state: AppState;
  store: () => EntryStore;
  /** Ask every open view to read the saved data file again (workflows). */
  storeChanged(): void;
}

export function list(o: Owners, area: string): Rec[] {
  switch (area) {
    case 'collections': return o.collections.records();
    case 'requests': {
      const c = o.requests.collection;
      return [
        ...(c.folders as Obj[]).map((f) => ({ kind: 'folder', id: f.id, value: f })),
        ...(c.requests as Obj[]).map((r) => ({ kind: 'request', id: r.id, value: r })),
      ];
    }
    case 'variables': return variableRecords(o.state.state);
    case 'my_tools': return toolRecords(o.state.state);
    case 'workflows': return workflowRecords(o.store());
    default: throw new Error(`Unknown area ${area}`);
  }
}

export function get(o: Owners, area: string, kind: string, id: string): unknown {
  const r = list(o, area).find((x) => x.kind === kind && x.id === id);
  if (!r) return null;
  // `active` is how the user left the environments, not part of one: not compared by undo.
  if (area === 'variables' && kind === 'env') { const { active: _a, ...rest } = r.value as Obj; return rest; }
  return r.value;
}

export async function put(o: Owners, area: string, raw: unknown): Promise<{ updated?: number }> {
  if (!Array.isArray(raw) || raw.length > 2000) throw new Error('Bad changes.');
  const ops: Rec[] = raw.map((x) => {
    if (!isObj(x) || typeof x.kind !== 'string' || typeof x.id !== 'string' || !x.id || x.id.length > 220) throw new Error('Bad change.');
    return { kind: x.kind, id: x.id, value: x.value ?? null };
  });
  switch (area) {
    case 'collections': await o.collections.putRecords(ops); return {};
    case 'requests':
      for (const op of ops) if (op.kind !== 'folder' && op.kind !== 'request') throw new Error('Not a request record.');
      await o.requests.putRecords(ops as never);
      return {};
    case 'variables': return { updated: await o.state.update((s) => putVariables(s, ops)) };
    case 'my_tools': return { updated: await o.state.update((s) => putTools(s, ops)) };
    case 'workflows': {
      const t = await putWorkflows(o.store(), ops);
      o.storeChanged();
      return { updated: t };
    }
    default: throw new Error(`Unknown area ${area}`);
  }
}
