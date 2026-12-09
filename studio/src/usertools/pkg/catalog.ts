/**
 * Subscribing to an organisation's tool catalog: the signed list of tools a company publishes, most
 * often from its own hosted Devvy instance (https://devvy.acme.internal/api/catalog/catalog.json,
 * served by backend/catalog_server.py; `devvy-tool publish --to` adds to it from CI). Every app that
 * subscribes gets new tools and new versions in "My tools", checked at start-up at most every six hours.
 *
 * catalog.json: { format: "devvy-tool-catalog", version: 1, token: base64url(body) "." base64url(sig) },
 * Ed25519 over CATALOG_CONTEXT + body, with the company key added in Settings > Tool packs (the same
 * key as company tool packs). Each tool's zip is checked against the sha256 in the signed body before
 * it is installed, so the server that hosts the zips cannot change them. Enterprise ('custom-tools').
 */
import { create } from 'zustand';
import { useStore } from '~/state/store';
import { can, useLicence } from '~/platform/license';
import { compareVersions, unb64u, verifySigned, type KeySet } from '~/toolpacks/verify';
import { usePacks } from '~/toolpacks/store';
import { parseOrgKey } from '~/toolpacks/verify';
import { editionCatalog } from '~/platform/edition';
import { addFromZip } from './install';

export const CATALOG_CONTEXT = 'devvy-studio-toolcatalog-v1.';
export const CATALOG_FORMAT = 'devvy-tool-catalog';
const KEY = 'devvy-tool-catalogs';
const EVERY_MS = 6 * 3600_000;

export interface CatalogTool { id: string; name: string; version: string; description?: string; category?: string; icon?: string; frontend?: string; backend?: string; owner?: string; url: string; sha256: string; size?: number; released?: string }
export interface CatalogBody { typ: 'toolcatalog'; kid: string; id: string; name: string; org?: string; updated?: string; tools: CatalogTool[] }
export interface Subscription { url: string; name?: string; auto: boolean; lastCheck?: number; error?: string; tools?: CatalogTool[]; /** The edition's own catalog: always subscribed. */ managed?: boolean }

export class CatalogError extends Error {}

/** The catalog.json address from what was typed: a hosted Devvy address, its /api/catalog, or catalog.json itself. */
export function catalogUrl(input: string): string {
  let u: URL;
  try { u = new URL(input.trim()); } catch { throw new CatalogError('Type the address of your company\'s Devvy (https://…) or of its catalog.json.'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw new CatalogError('A catalog must be served over https:// (http:// only on this computer).');
  if (u.username || u.password) throw new CatalogError('Leave the user name and password out of the address.');
  const path = u.pathname.replace(/\/+$/, '');
  if (path.endsWith('.json')) return u.toString();
  u.pathname = path.endsWith('/api/catalog') ? `${path}/catalog.json` : `${path}/api/catalog/catalog.json`;
  u.search = ''; u.hash = '';
  return u.toString();
}

const SAFE_ID = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;

/** Verify a catalog file against the company keys and return its checked body. */
export async function verifyCatalog(file: unknown, keys: KeySet): Promise<CatalogBody> {
  const f = file as { format?: string; version?: number; token?: unknown };
  if (!f || f.format !== CATALOG_FORMAT || typeof f.token !== 'string') throw new CatalogError('This is not a Devvy tool catalog.');
  if (f.version !== 1) throw new CatalogError('This catalog was made by a newer Devvy. Update the app.');
  const parts = f.token.split('.');
  if (parts.length !== 2) throw new CatalogError('This is not a valid tool catalog.');
  const body = unb64u(parts[0]);
  let data: CatalogBody;
  try { data = JSON.parse(new TextDecoder().decode(body)); } catch { throw new CatalogError('This is not a valid tool catalog.'); }
  const pub = Object.prototype.hasOwnProperty.call(keys, String(data?.kid)) ? keys[String(data.kid)] : undefined;
  if (!pub) throw new CatalogError(`The catalog is signed with the key "${data?.kid}", which you have not added. Add your company's key in Settings > Tool packs first.`);
  if (!await verifySigned(pub, CATALOG_CONTEXT, body, unb64u(parts[1]))) throw new CatalogError('The catalog has been altered or is not genuine.');
  if (data.typ !== 'toolcatalog' || !Array.isArray(data.tools)) throw new CatalogError('This is not a tool catalog.');
  for (const t of data.tools) {
    if (!t || !SAFE_ID.test(String(t.id)) || typeof t.url !== 'string' || !/^[0-9a-f]{64}$/.test(String(t.sha256)) || typeof t.version !== 'string') throw new CatalogError(`The catalog has an invalid entry${t?.id ? ` (${t.id})` : ''}.`);
  }
  return data;
}

/** A tool's zip address: absolute, or relative to catalog.json, and on https (or this computer). */
export function toolZipUrl(catalog: string, entry: Pick<CatalogTool, 'url'>): string {
  const u = new URL(entry.url, catalog);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw new CatalogError(`The catalog points to ${u.protocol}// for ${entry.url}: only https:// is allowed.`);
  return u.toString();
}

/** What a check would do: tools to install (new) and to update (newer version), by the installed ones. */
export function plan(sub: Pick<Subscription, 'url'>, body: Pick<CatalogBody, 'tools'>, installed = useStore.getState().userTools) {
  const mine = new Map(installed.filter((t) => t.pkg).map((t) => [t.pkg!.manifest.id, t]));
  const install: CatalogTool[] = [];
  const update: CatalogTool[] = [];
  const current: CatalogTool[] = [];
  for (const t of body.tools) {
    const have = mine.get(t.id);
    if (!have) install.push(t);
    // Only a tool from this catalog is updated from it: a tool you added yourself stays yours.
    else if (have.pkg!.source.kind === 'catalog' && have.pkg!.source.catalog === sub.url && compareVersions(t.version, have.pkg!.manifest.version) > 0) update.push(t);
    else current.push(t);
  }
  return { install, update, current };
}

/**
 * The keys catalogs are checked with: the company keys added in Settings > Tool packs, and a company
 * edition's own catalog key (edition.json catalogKey), so its apps need no set-up.
 */
export function catalogKeys(): KeySet {
  const keys: KeySet = { ...usePacks.getState().orgKeys };
  const ed = editionCatalog();
  if (ed?.key) { try { const { kid, key } = parseOrgKey(ed.key); if (!Object.prototype.hasOwnProperty.call(keys, kid)) keys[kid] = key; } catch { /* a placeholder key: the check says so */ } }
  return keys;
}

/** A company edition's catalog (edition.json catalogUrl), subscribed in every app of the edition. */
export function managedSubscription(): Subscription | null {
  const ed = editionCatalog();
  if (!ed) return null;
  try { return { url: catalogUrl(ed.url), name: ed.name, auto: true, managed: true }; } catch { return null; }
}

interface CatalogState { subs: Subscription[]; busy: boolean; status: string }
const load = (): Subscription[] => {
  let subs: Subscription[] = [];
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); subs = Array.isArray(v) ? v.filter((s) => s && typeof s.url === 'string') : []; } catch { /* storage blocked */ }
  const managed = managedSubscription();
  if (managed) {
    const have = subs.find((s) => s.url === managed.url);
    subs = have ? subs.map((s) => (s.url === managed.url ? { ...s, managed: true } : s)) : [managed, ...subs];
  }
  return subs;
};
export const useCatalogs = create<CatalogState>(() => ({ subs: load(), busy: false, status: '' }));
const save = (subs: Subscription[]) => {
  useCatalogs.setState({ subs });
  try { localStorage.setItem(KEY, JSON.stringify(subs.map(({ url, name, auto, lastCheck }) => ({ url, name, auto, lastCheck })))); } catch { /* storage blocked */ }
};

export const catalogsAllowed = () => can(useLicence.getState().status, 'custom-tools');

async function fetchJson(url: string, fetcher: typeof fetch): Promise<unknown> {
  const r = await fetcher(url, { cache: 'no-store', credentials: 'omit', redirect: 'error' });
  if (!r.ok) throw new CatalogError(`The catalog answered HTTP ${r.status}.`);
  return r.json();
}

/** Install one tool from a catalog: download, check its sha256 against the signed catalog, add it. */
export async function installFromCatalog(sub: Pick<Subscription, 'url'>, t: CatalogTool, fetcher: typeof fetch = fetch) {
  const r = await fetcher(toolZipUrl(sub.url, t), { cache: 'no-store', credentials: 'omit', redirect: 'error' });
  if (!r.ok) throw new CatalogError(`${t.name}: the download answered HTTP ${r.status}.`);
  return addFromZip(new Uint8Array(await r.arrayBuffer()), `${t.id}-${t.version}.zip`, { expected: t.sha256, catalog: sub.url });
}

/** Check one subscription now; with `apply`, install new tools (when auto is on) and update changed ones. */
export async function checkCatalog(sub: Subscription, opts: { apply?: boolean; fetcher?: typeof fetch } = {}): Promise<{ sub: Subscription; installed: string[]; updated: string[]; failed: string[] }> {
  const fetcher = opts.fetcher ?? fetch;
  const result = { installed: [] as string[], updated: [] as string[], failed: [] as string[] };
  let next: Subscription;
  try {
    const body = await verifyCatalog(await fetchJson(sub.url, fetcher), catalogKeys());
    next = { ...sub, name: body.name, tools: body.tools, lastCheck: Date.now(), error: undefined };
    if (opts.apply) {
      const p = plan(sub, body);
      for (const t of [...(sub.auto ? p.install : []), ...p.update]) {
        try { await installFromCatalog(sub, t, fetcher); (p.update.includes(t) ? result.updated : result.installed).push(`${t.name} ${t.version}`); }
        catch (e) { result.failed.push(`${t.name}: ${(e as Error).message}`); }
      }
    }
  } catch (e) {
    next = { ...sub, lastCheck: Date.now(), error: (e as Error).message };
  }
  save(useCatalogs.getState().subs.map((s) => (s.url === sub.url ? next : s)));
  return { sub: next, ...result };
}

export async function subscribe(input: string, auto = true, fetcher: typeof fetch = fetch): Promise<Subscription> {
  if (!catalogsAllowed()) throw new CatalogError('Company tool catalogs are part of Enterprise.');
  const url = catalogUrl(input);
  const body = await verifyCatalog(await fetchJson(url, fetcher), catalogKeys());
  const sub: Subscription = { url, name: body.name, auto, lastCheck: 0, tools: body.tools };
  save([...useCatalogs.getState().subs.filter((s) => s.url !== url), sub]);
  return sub;
}

export function unsubscribe(url: string) { save(useCatalogs.getState().subs.filter((s) => s.url !== url || s.managed)); }
export function setAuto(url: string, auto: boolean) { save(useCatalogs.getState().subs.map((s) => (s.url === url ? { ...s, auto } : s))); }

/** Check every subscription now and apply what changed. Returns a one-line summary. */
export async function checkAll(opts: { fetcher?: typeof fetch } = {}): Promise<string> {
  if (!catalogsAllowed()) return '';
  useCatalogs.setState({ busy: true });
  const lines: string[] = [];
  try {
    for (const s of useCatalogs.getState().subs) {
      const r = await checkCatalog(s, { apply: true, fetcher: opts.fetcher });
      if (r.sub.error) lines.push(`${s.name ?? s.url}: ${r.sub.error}`);
      if (r.installed.length) lines.push(`Added ${r.installed.join(', ')}`);
      if (r.updated.length) lines.push(`Updated ${r.updated.join(', ')}`);
      lines.push(...r.failed);
    }
  } finally {
    const status = lines.join('\n') || 'Up to date.';
    useCatalogs.setState({ busy: false, status });
  }
  return useCatalogs.getState().status;
}

let started = false;
/** At start-up (loaded only when there are subscriptions): check if the last check is over six hours old. */
export function startCatalogs() {
  if (started || typeof window === 'undefined') return;
  started = true;
  const due = useCatalogs.getState().subs.some((s) => !s.lastCheck || Date.now() - s.lastCheck > EVERY_MS);
  if (due) void checkAll().catch(() => { /* never break start-up */ });
}

export const hasSubscriptions = () => { if (editionCatalog()) return true; try { return !!localStorage.getItem(KEY) && localStorage.getItem(KEY) !== '[]'; } catch { return false; } };
