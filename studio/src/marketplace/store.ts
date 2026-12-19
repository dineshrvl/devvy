/**
 * The marketplace in the app: the signed list of plugins, and the plugins installed on this device.
 *
 * What the app trusts, in order:
 * 1. The index (marketplace/index.json on the website) must carry a valid signature by a Devvy key
 *    (verify.ts), and may not be older than the one already seen.
 * 2. A package is installed only when its bytes have exactly the size and SHA-256 the index pins,
 *    it is a valid plugin with the id, version and permissions the index showed, and it is free.
 * 3. A plugin that can use secret variables or talk to this computer needs the person's explicit
 *    agreement; so does an update that may do more than the installed version.
 * 4. A plugin the index lists as removed, or a version it lists as withdrawn, is turned off at the
 *    next check: its tools leave the app until it is updated or uninstalled.
 *
 * Nothing about the person or their installs is sent anywhere: the app only downloads the index and
 * the package files, both static files (docs/privacy.md). Installed packages are kept on this device
 * (localStorage) and checked again on every start. See docs/design/marketplace-security.md.
 */
import { create } from 'zustand';
import type { Tool } from '~/core/types';
import { HOSTED } from '~/platform/hosted';
import { OSS, SERVERS } from '~/platform/servers';
import { can, useLicence } from '~/platform/license';
import { APP_VERSION } from '~/platform/version';
import type { UserToolDef } from '~/state/store';
import { CHECK_EVERY_MS, registerAll, toolSources, usePacks } from '~/toolpacks/store';
import { setExternalDefs } from '~/usertools/external';
import {
  addedPermissions, anyAdded, compareVersions, needsConsent, readPackage, revocationOf, sha256Hex, stableStringify,
  type IndexPlugin, type MarketIndex, type PluginPackage,
} from './plugin.mjs';
import { pluginDefs, pluginTools } from './tools';
import { PluginError, verifyIndex, type IndexFile } from './verify';

export type SourceId = 'public' | 'company';
/** A plugin as the Marketplace lists it. */
export interface MarketPlugin extends IndexPlugin { source: SourceId }
/** Why an installed plugin's tools are not in the app: removed from the marketplace, version withdrawn, or cannot run here. */
export type PluginState = 'active' | 'removed' | 'withdrawn' | 'unavailable';
interface SavedPlugin { id: string; version: string; sha256: string; text: string; source: SourceId; installedAt: string }
export interface InstalledPlugin extends SavedPlugin { pkg: PluginPackage }

const STORAGE_KEY = 'devvy-marketplace';
interface Saved { installed: SavedPlugin[]; files: Partial<Record<SourceId, IndexFile>>; lastCheck: number; companyUrl: string }

/** Where this build runs, read at call time so tests can set it. */
export const runtime = { publicWeb: HOSTED, appVersion: APP_VERSION };

/** '' in the open-source line: it has no marketplace, and never asks for one (MARKETPLACE_HERE). */
export const publicIndexUrl = () => SERVERS.marketplaceIndex;
/** The marketplace is part of the commercial line only. Where it is false nothing here makes a request. */
export const MARKETPLACE_HERE = !OSS;

/** A company marketplace's index address from what was typed: its site, its /marketplace/ folder or the index.json itself. */
export function companyIndexUrl(input: string): string {
  let u: URL;
  try { u = new URL(input.trim()); } catch { throw new PluginError('Type the address of your company\'s marketplace (https://…).'); }
  const local = ['localhost', '127.0.0.1'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw new PluginError('A marketplace must be served over https://.');
  if (u.username || u.password) throw new PluginError('Leave the user name and password out of the address.');
  u.search = ''; u.hash = '';
  const p = u.pathname.replace(/\/+$/, '');
  if (!p.endsWith('.json')) u.pathname = p.endsWith('/marketplace') ? `${p}/index.json` : `${p}/marketplace/index.json`;
  return u.toString();
}

interface MarketStore {
  index: Partial<Record<SourceId, MarketIndex>>;
  installed: InstalledPlugin[];
  lastCheck: number;
  companyUrl: string;
  /** One line for the screen: the last check, or why it failed. */
  status: string;
  busy: boolean;
  loaded: boolean;
}
export const useMarket = create<MarketStore>(() => ({ index: {}, installed: [], lastCheck: 0, companyUrl: '', status: '', busy: false, loaded: false }));

let files: Partial<Record<SourceId, IndexFile>> = {};

function readSaved(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return {
      installed: Array.isArray(v.installed) ? v.installed.filter((p: SavedPlugin) => p && typeof p.id === 'string' && typeof p.text === 'string' && typeof p.sha256 === 'string') : [],
      files: v.files && typeof v.files === 'object' ? v.files : {}, lastCheck: Number(v.lastCheck) || 0, companyUrl: typeof v.companyUrl === 'string' ? v.companyUrl : '',
    };
  } catch { return { installed: [], files: {}, lastCheck: 0, companyUrl: '' }; }
}

function save(): boolean {
  const s = useMarket.getState();
  const data: Saved = { installed: s.installed.map(({ id, version, sha256, text, source, installedAt }) => ({ id, version, sha256, text, source, installedAt })), files, lastCheck: s.lastCheck, companyUrl: s.companyUrl };
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); return true; } catch { return false; }
}

const enterprise = () => can(useLicence.getState().status, 'custom-tools');

/** Every plugin on offer: the public marketplace's, then a company marketplace's own (an id the public one has stays the public one's). */
export function listings(index = useMarket.getState().index): MarketPlugin[] {
  const pub = (index.public?.plugins ?? []).map((p): MarketPlugin => ({ ...p, source: 'public' }));
  const ids = new Set(pub.map((p) => p.id));
  const own = (index.company?.plugins ?? []).filter((p) => !ids.has(p.id)).map((p): MarketPlugin => ({ ...p, source: 'company', firstParty: false }));
  return [...pub, ...own];
}

/** Why a plugin cannot be installed on this device, or null when it can. */
export function blocker(p: Pick<IndexPlugin, 'pricing' | 'minAppVersion' | 'permissions' | 'name'>): string | null {
  if (p.pricing.model !== 'free') return 'This plugin is not free. Paid plugins are not supported by this version of Devvy, so it cannot be installed.';
  if (p.minAppVersion && compareVersions(runtime.appVersion, p.minAppVersion) < 0) return `This plugin needs Devvy ${p.minAppVersion} or newer. You have ${runtime.appVersion}.`;
  if (p.permissions.device && runtime.publicWeb) return 'This plugin talks to a program on your computer, which the web app cannot do. Use the desktop app or the VS Code extension.';
  return null;
}

/** Whether an installed plugin's tools may run, and if not, why. */
export function stateOf(p: InstalledPlugin, index = useMarket.getState().index): { state: PluginState; reason?: string } {
  const idx = index[p.source];
  const r = idx ? revocationOf(idx, p.id, p.version) : null;
  if (r) return { state: r.kind === 'plugin' ? 'removed' : 'withdrawn', reason: r.reason };
  if (p.source === 'company' && !enterprise()) return { state: 'unavailable', reason: 'Company plugins need Devvy Studio Enterprise.' };
  if (p.pkg.permissions.device && runtime.publicWeb) return { state: 'unavailable', reason: 'It talks to a program on your computer, which the web app cannot do.' };
  return { state: 'active' };
}

/** The newer version the marketplace has for an installed plugin, if any. */
export function updateFor(p: InstalledPlugin, list = listings()): MarketPlugin | undefined {
  const l = list.find((x) => x.id === p.id && x.source === p.source);
  return l && compareVersions(l.version, p.version) > 0 ? l : undefined;
}

const active = () => useMarket.getState().installed.filter((p) => stateOf(p).state === 'active');
const sourceTools = (): Tool[] => active().flatMap((p) => pluginTools(p.pkg, p.source === 'company' ? 'Company plugin' : 'Plugin'));
function register() {
  const defs: UserToolDef[] = active().flatMap((p) => pluginDefs(p.pkg));
  setExternalDefs(defs);
  if (!toolSources.includes(sourceTools)) toolSources.push(sourceTools);
  registerAll();
}

async function parseSaved(p: SavedPlugin): Promise<InstalledPlugin | null> {
  if (await sha256Hex(p.text) !== p.sha256) return null;
  const pkg = readPackage(p.text);
  if (pkg.issues.length || !pkg.manifest || pkg.manifest.id !== p.id || pkg.manifest.version !== p.version) return null;
  return { ...p, source: p.source === 'company' ? 'company' : 'public', pkg };
}

const keysFor = (source: SourceId) => (source === 'company' ? usePacks.getState().orgKeys : undefined);

/** Read what is stored and check it again: the saved index's signature, and every package against its hash. */
export async function loadMarket() {
  const saved = readSaved();
  files = {};
  const index: Partial<Record<SourceId, MarketIndex>> = {};
  for (const source of ['public', 'company'] as SourceId[]) {
    const f = saved.files[source];
    if (!f) continue;
    try { index[source] = await verifyIndex(f, keysFor(source)); files[source] = f; } catch { /* altered, or its key is gone: forget it */ }
  }
  const installed: InstalledPlugin[] = [];
  for (const p of saved.installed) {
    const ok = await parseSaved(p).catch(() => null);
    if (ok && !installed.some((x) => x.id === ok.id)) installed.push(ok);
  }
  useMarket.setState({ index, installed, lastCheck: saved.lastCheck, companyUrl: saved.companyUrl, loaded: true });
  if (installed.length !== saved.installed.length) save();
  register();
}

async function fetchChecked(url: string, maxBytes: number): Promise<string> {
  // The one place this module reaches the network: closed in the open-source line.
  if (!MARKETPLACE_HERE || !url) throw new PluginError('This build of Devvy has no marketplace.', 'failed');
  const res = await fetch(url, { cache: 'no-cache', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > maxBytes) throw new Error('too large');
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

const timeText = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const sourceUrl = (source: SourceId) => (source === 'public' ? publicIndexUrl() : useMarket.getState().companyUrl);

async function fetchIndex(source: SourceId): Promise<void> {
  const url = sourceUrl(source);
  if (!url) return;
  const file = JSON.parse(await fetchChecked(url, 8 * 1024 * 1024)) as IndexFile;
  const next = await verifyIndex(file, keysFor(source));
  const have = useMarket.getState().index[source];
  // An older list than the one already seen is refused: it could bring back a removed plugin.
  if (have && next.serial < have.serial) throw new PluginError('The marketplace list is older than the one this device already has.');
  files[source] = file;
  useMarket.setState((s) => ({ index: { ...s.index, [source]: next } }));
}

/**
 * Fetch the marketplace list again. Without `force`, at most once every six hours (the tool packs'
 * cadence). Never throws: a failure ends up in the status line and the saved list stays in use.
 */
export async function refreshMarket({ force = false, now = Date.now() } = {}): Promise<boolean> {
  const st = useMarket.getState();
  if (st.busy || (!force && now - st.lastCheck < CHECK_EVERY_MS)) return false;
  useMarket.setState({ busy: true });
  try {
    let problem = '';
    try { await fetchIndex('public'); }
    catch (e) { problem = e instanceof PluginError ? e.message : `Could not reach the marketplace at ${timeText(now)}.`; }
    if (useMarket.getState().companyUrl && enterprise()) {
      try { await fetchIndex('company'); } catch (e) { problem ||= e instanceof PluginError ? `Company marketplace: ${e.message}` : `Could not reach your company's marketplace at ${timeText(now)}.`; }
    }
    const updates = useMarket.getState().installed.filter((p) => updateFor(p)).length;
    useMarket.setState({
      lastCheck: problem ? st.lastCheck : now,
      status: problem ? `${problem} Installed plugins still work.` : `Checked at ${timeText(now)}.${updates ? ` ${updates} update${updates === 1 ? '' : 's'} available.` : ''}`,
    });
    save();
    register(); // a removed plugin or withdrawn version leaves the app now
    return !problem;
  } finally {
    useMarket.setState({ busy: false });
  }
}

/** Whether installing (or updating to) this listing needs the person's explicit agreement first. */
export function consentNeeded(p: MarketPlugin): boolean {
  const have = useMarket.getState().installed.find((x) => x.id === p.id);
  if (!have) return needsConsent(p.permissions);
  return anyAdded(addedPermissions(have.pkg.permissions, p.permissions));
}

/**
 * Install a plugin, or update it to the version the marketplace lists. `consent`: the person saw
 * what it can do and agreed (needed when consentNeeded). Throws PluginError with a readable message;
 * nothing is installed unless every check passes.
 */
export async function installPlugin(id: string, opts: { consent?: boolean; source?: SourceId } = {}): Promise<InstalledPlugin> {
  const listing = listings().find((p) => p.id === id && (!opts.source || p.source === opts.source));
  if (!listing) throw new PluginError('This plugin is not in the marketplace any more.');
  const idx = useMarket.getState().index[listing.source]!;
  const revoked = revocationOf(idx, listing.id, listing.version);
  if (revoked) throw new PluginError(`This plugin was taken out of the marketplace${revoked.reason ? `: ${revoked.reason}` : '.'}`);
  if (listing.source === 'company' && !enterprise()) throw new PluginError('Company plugins need Devvy Studio Enterprise.');
  const blocked = blocker(listing);
  if (blocked) throw new PluginError(blocked);
  const have = useMarket.getState().installed.find((p) => p.id === id);
  if (have && have.source !== listing.source) throw new PluginError('A plugin with this id is installed from another marketplace. Uninstall it first.');
  if (have && compareVersions(listing.version, have.version) <= 0) throw new PluginError(`${listing.name} ${have.version} is already installed.`);
  if (consentNeeded(listing) && !opts.consent) throw new PluginError('This plugin needs your agreement to what it can do before it is installed.', 'consent');

  const base = sourceUrl(listing.source);
  let url: URL;
  try { url = new URL(listing.package.url, base); } catch { throw new PluginError('The marketplace lists a bad address for this plugin.'); }
  // Packages come only from the marketplace's own address, never from wherever a list entry points.
  if (url.origin !== new URL(base).origin) throw new PluginError('The marketplace lists a bad address for this plugin.');
  let text: string;
  try { text = await fetchChecked(url.href, listing.package.size); }
  catch (e) { throw new PluginError(`Could not download the plugin (${(e as Error).message}).`, 'failed'); }
  const mismatch = 'The downloaded plugin does not match the marketplace\'s record of it, so it was not installed.';
  if (new TextEncoder().encode(text).length !== listing.package.size || await sha256Hex(text) !== listing.package.sha256) throw new PluginError(mismatch);
  const pkg = readPackage(text);
  if (pkg.issues.length || !pkg.manifest) throw new PluginError(`This plugin is not valid: ${pkg.issues[0]}.`);
  if (pkg.manifest.id !== listing.id || pkg.manifest.version !== listing.version) throw new PluginError(mismatch);
  // What the person was shown is what gets installed.
  if (stableStringify(pkg.permissions) !== stableStringify(listing.permissions)) throw new PluginError(mismatch);
  if (pkg.manifest.pricing.model !== 'free') throw new PluginError(blocker({ ...listing, pricing: pkg.manifest.pricing })!);

  const done: InstalledPlugin = { id, version: listing.version, sha256: listing.package.sha256, text, source: listing.source, installedAt: new Date().toISOString(), pkg };
  const before = useMarket.getState().installed;
  useMarket.setState({ installed: [...before.filter((p) => p.id !== id), done] });
  if (!save()) {
    useMarket.setState({ installed: before });
    throw new PluginError('There is no room left in this device\'s storage for the plugin.', 'failed');
  }
  register();
  return done;
}

export function uninstallPlugin(id: string) {
  useMarket.setState((s) => ({ installed: s.installed.filter((p) => p.id !== id) }));
  save();
  register();
}

/** Set (or with '' forget) the company marketplace: its own signed list of plugins, Enterprise only. */
export async function setCompanyMarketplace(input: string): Promise<void> {
  if (!input.trim()) {
    delete files.company;
    useMarket.setState((s) => ({ companyUrl: '', index: { public: s.index.public }, installed: s.installed.filter((p) => p.source !== 'company') }));
    save(); register();
    return;
  }
  if (!enterprise()) throw new PluginError('A company marketplace needs Devvy Studio Enterprise.');
  const url = companyIndexUrl(input);
  const prev = useMarket.getState().companyUrl;
  useMarket.setState({ companyUrl: url });
  try { await fetchIndex('company'); }
  catch (e) {
    useMarket.setState({ companyUrl: prev });
    throw e instanceof PluginError ? e : new PluginError(`Could not read the marketplace at ${url} (${(e as Error).message}).`, 'failed');
  }
  save(); register();
}

let started = false;
/**
 * Load installed plugins at start. The list is fetched then, and every six hours while the app
 * stays open, only when a plugin is installed (so removals and updates are noticed); otherwise only
 * when the Marketplace is opened.
 */
export function startMarketplace() {
  if (!MARKETPLACE_HERE || started || typeof window === 'undefined') return;
  started = true;
  let prev = useLicence.getState().status;
  useLicence.subscribe((s) => { if (s.status !== prev) { prev = s.status; register(); } });
  const check = () => { if (useMarket.getState().installed.length) void refreshMarket(); };
  void loadMarket().then(check).catch(() => { /* never break start-up */ });
  setInterval(check, CHECK_EVERY_MS);
}

/** Tests only: forget everything. */
export function resetMarketForTests() {
  files = {};
  started = false;
  useMarket.setState({ index: {}, installed: [], lastCheck: 0, companyUrl: '', status: '', busy: false, loaded: false });
}
