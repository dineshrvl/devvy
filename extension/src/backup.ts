/**
 * Export and import of everything Devvy keeps for the user in VS Code, as one JSON file: the app's saved
 * data (variables, settings, My Tools, workflows, each tool's state, the API Client's requests and
 * history: userStore.ts), the app's Collections (appCollections.ts), favourites and recent tools, the
 * API Collections view's requests and the tool access rule (VS Code's global state), Devvy's own
 * VS Code settings, and, only when asked for, the values of secret variables: those VS Code keeps and
 * those in the engine's keychain.
 *
 * Import adds to what is there: an item in the file replaces the item of the same name here (it is
 * stamped as changed now, so the open Devvy views and the engine's copy take it), and nothing that is
 * only here is deleted. Favourites and recent tools are merged, the file's first.
 *
 * Kept free of the `vscode` module so it can be tested on its own.
 */
import type { StoreItem } from './userStore';

export const EXPORT_FORMAT = 'devvy-vscode-export';
export const EXPORT_VERSION = 1;

/** Devvy's VS Code settings that travel with an export (package.json, contributes.configuration). */
export const EXPORTED_SETTINGS = ['selectionResult', 'backendUrl', 'checkBackend', 'showWhatsNew', 'askForRating', 'theme', 'tools.groupBy', 'myTeam', 'myIndustry'] as const;

export interface DevvyExport {
  format: typeof EXPORT_FORMAT;
  version: number;
  exported: string;
  /** The extension and editor that wrote it, for the reader. */
  from?: { extension?: string; editor?: string };
  /** The app's saved data (vscode-saved-data.json). */
  store: StoreItem[];
  /** The app's Collections (vscode-collections/vscode-saved-data.json). */
  collections: StoreItem[];
  /** VS Code global state keys (favourites, recent tools, the API collection, tool access). */
  state: Record<string, unknown>;
  /** devvy.* settings set by the user, without the `devvy.` prefix. */
  settings: Record<string, unknown>;
  /** Secret variable values by id, only when the user chose to include them. */
  secrets?: Record<string, string>;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const items = (v: unknown): StoreItem[] => (Array.isArray(v) ? v : [])
  .filter((i): i is StoreItem => isObj(i) && typeof i.ns === 'string' && typeof i.key === 'string' && typeof i.updated === 'number');
/** Deleted items (no value) are not worth carrying to another computer. */
const live = (list: StoreItem[]) => list.filter((i) => i.value !== null && i.value !== undefined);

export function buildExport(o: Omit<DevvyExport, 'format' | 'version' | 'exported'> & { exported?: Date }): DevvyExport {
  return {
    format: EXPORT_FORMAT, version: EXPORT_VERSION, exported: (o.exported ?? new Date()).toISOString(),
    ...(o.from ? { from: o.from } : {}),
    store: live(o.store), collections: live(o.collections), state: o.state, settings: o.settings,
    ...(o.secrets && Object.keys(o.secrets).length ? { secrets: o.secrets } : {}),
  };
}

/** The export in a file's text; throws with a sentence a person can act on. */
export function parseExport(text: string): DevvyExport {
  let raw: unknown;
  try { raw = JSON.parse(text.replace(/^﻿/, '')); } catch { throw new Error('This file is not a Devvy export (it is not JSON).'); }
  if (!isObj(raw) || raw.format !== EXPORT_FORMAT) throw new Error('This file is not a Devvy export.');
  if (typeof raw.version !== 'number' || raw.version > EXPORT_VERSION) throw new Error('This export was made by a newer Devvy. Update the extension, then import it again.');
  const secrets = isObj(raw.secrets) ? Object.fromEntries(Object.entries(raw.secrets).filter(([, v]) => typeof v === 'string')) as Record<string, string> : undefined;
  return {
    format: EXPORT_FORMAT, version: raw.version, exported: typeof raw.exported === 'string' ? raw.exported : '',
    from: isObj(raw.from) ? raw.from as DevvyExport['from'] : undefined,
    store: live(items(raw.store)), collections: live(items(raw.collections)),
    state: isObj(raw.state) ? raw.state : {},
    settings: isObj(raw.settings) ? Object.fromEntries(Object.entries(raw.settings).filter(([k]) => (EXPORTED_SETTINGS as readonly string[]).includes(k))) : {},
    ...(secrets && Object.keys(secrets).length ? { secrets } : {}),
  };
}

/**
 * The secret values the engine keeps in the operating system's keychain (POST /api/studio/secrets/export,
 * backend/studio/secrets_routes.py), for an export the person asked to include secret values in (#37).
 * Undefined when there is no engine or it cannot give them (an older engine, a remote runner).
 */
export async function engineSecrets(
  engine: { url: string; key?: string } | undefined,
  f: (url: string, key: string | undefined, init: RequestInit) => Promise<Response>,
): Promise<Record<string, string> | undefined> {
  if (!engine) return undefined;
  try {
    const r = await f(`${engine.url}/api/studio/secrets/export`, engine.key, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ include_values: true }), signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) return undefined;
    const body = await r.json() as { values?: unknown };
    if (!isObj(body.values)) return undefined;
    return Object.fromEntries(Object.entries(body.values).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
  } catch { return undefined; }
}

/**
 * The secret values of an export: those VS Code holds (while no engine ran) and those in the engine's
 * keychain. The app moves values into the engine once it runs, so the engine's copy is the newer one.
 */
export function mergeSecrets(vscodeValues: Record<string, string> | undefined, engineValues: Record<string, string> | undefined): Record<string, string> {
  return { ...(vscodeValues ?? {}), ...(engineValues ?? {}) };
}

/** Items to put in a store on import: stamped as changed now, so they win over the copies here. */
export function stamped(list: StoreItem[], now = Date.now()): StoreItem[] {
  return list.map((i) => ({ ns: i.ns, key: i.key, value: i.value, updated: now }));
}

/** `first`, then what only `second` has: favourites and recent tools after an import. */
export const mergeIds = (first: unknown, second: unknown): string[] =>
  [...new Set([...(Array.isArray(first) ? first : []), ...(Array.isArray(second) ? second : [])].filter((x): x is string => typeof x === 'string'))];

/** One line for the import question: what the file holds. */
export function describeExport(e: DevvyExport): string {
  const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
  const count = (ns: string) => e.collections.filter((i) => i.ns === ns).length;
  const fav = Array.isArray(e.state['devvy.favoriteTools']) ? (e.state['devvy.favoriteTools'] as unknown[]).length : 0;
  return [
    n(e.store.length, 'item') + ' of app data (variables, settings, My Tools, tool state)',
    `${n(count('collection'), 'collection')} with ${n(count('item'), 'saved tab')}`,
    n(fav, 'favourite'),
    n(Object.keys(e.settings).length, 'setting'),
    ...(e.secrets ? [n(Object.keys(e.secrets).length, 'secret value')] : []),
  ].join(', ');
}
