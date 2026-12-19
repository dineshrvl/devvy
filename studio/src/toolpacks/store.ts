/**
 * Installed tool packs: delivery, storage, plan rules and registration.
 *
 * Packs are stored as their signed tokens (small, so localStorage) and verified again on every
 * start, so a stored pack that was altered, or whose org key was removed, is dropped. Only packs
 * whose state is 'active' have their tools registered.
 */
import { create } from 'zustand';
import { registerTools } from '~/core/registry';
import type { Tool } from '~/core/types';
import { SERVERS } from '~/platform/servers';
import { can, useLicence } from '~/platform/license';
import { useStore } from '~/state/store';
import { toTool } from '~/usertools/convert';
import { packState, type PackState } from './rules';
import { packTools } from './tools';
import { compareVersions, parseOrgKey, PackError, verifyPack, type KeySet, type ToolPack } from './verify';

export interface InstalledPack { token: string; pack: ToolPack }
export interface IndexEntry { id: string; name: string; version: string; url: string; summary?: string; minPlan?: string; freeFrom?: string; channel?: string }

const STORAGE_KEY = 'devvy-toolpacks';
export const CHECK_EVERY_MS = 6 * 3600 * 1000;
/** The signed public packs: the website's in the commercial line, this repository's GitHub Pages in the open-source line. */
export const indexUrl = () => SERVERS.packsIndex;

interface Saved { tokens: string[]; orgKeys: KeySet; lastCheck: number }
function readSaved(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return { tokens: Array.isArray(v.tokens) ? v.tokens.filter((t: unknown) => typeof t === 'string') : [], orgKeys: v.orgKeys && typeof v.orgKeys === 'object' ? v.orgKeys : {}, lastCheck: Number(v.lastCheck) || 0 };
  } catch { return { tokens: [], orgKeys: {}, lastCheck: 0 }; }
}

interface PackStore {
  installed: InstalledPack[];
  orgKeys: KeySet;
  lastCheck: number;
  /** One line for Settings: last check, or why it failed. Network failures are only shown here. */
  status: string;
  busy: boolean;
}

export const usePacks = create<PackStore>(() => ({ installed: [], orgKeys: {}, lastCheck: 0, status: '', busy: false }));

function save() {
  const { installed, orgKeys, lastCheck } = usePacks.getState();
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ tokens: installed.map((p) => p.token), orgKeys, lastCheck } satisfies Saved)); } catch { /* storage full or blocked */ }
}

export const stateOf = (pack: ToolPack): PackState => packState(pack, useLicence.getState().status);

/** More tools that join the registry with every registerAll: the marketplace's installed plugins (marketplace/store.ts). */
export const toolSources: (() => Tool[])[] = [];

/** Put user tools, every active pack's tools and installed plugins' tools in the registry. */
export function registerAll() {
  const packs = usePacks.getState().installed.filter((p) => stateOf(p.pack) === 'active').flatMap((p) => packTools(p.pack));
  registerTools([...useStore.getState().userTools.map(toTool), ...packs, ...toolSources.flatMap((f) => f())]);
  // The registry is not reactive: nudge the app store so the sidebar, palette and open tabs re-read it.
  useStore.setState({});
}

/** Read and re-verify stored packs. */
export async function loadInstalled() {
  const saved = readSaved();
  const installed: InstalledPack[] = [];
  for (const token of saved.tokens) {
    try {
      const pack = await verifyPack(token, { org: saved.orgKeys });
      if (!installed.some((p) => p.pack.id === pack.id)) installed.push({ token, pack });
    } catch { /* altered, or its key is gone: drop it */ }
  }
  usePacks.setState({ installed, orgKeys: saved.orgKeys, lastCheck: saved.lastCheck });
  if (installed.length !== saved.tokens.length) save();
  registerAll();
}

/**
 * Verify and install (or update) one pack token. An update must be a newer version; an org pack
 * needs Enterprise. Throws PackError with a readable message.
 */
export async function installToken(token: string): Promise<ToolPack> {
  const { installed, orgKeys } = usePacks.getState();
  const pack = await verifyPack(token, { org: orgKeys });
  if (pack.channel === 'org' && !can(useLicence.getState().status, 'custom-tools')) throw new PackError('Company packs need Devvy Studio Enterprise.');
  const current = installed.find((p) => p.pack.id === pack.id);
  if (current) {
    if (current.pack.channel !== pack.channel) throw new PackError(`A different pack called "${current.pack.name}" already uses this id.`);
    if (compareVersions(pack.version, current.pack.version) <= 0) throw new PackError(`${pack.name} ${current.pack.version} is installed; this file is not newer (${pack.version}).`);
  }
  usePacks.setState({ installed: [...installed.filter((p) => p.pack.id !== pack.id), { token: token.trim(), pack }] });
  save();
  registerAll();
  return pack;
}

export function removePack(id: string) {
  usePacks.setState((s) => ({ installed: s.installed.filter((p) => p.pack.id !== id) }));
  save();
  registerAll();
}

/** Add a company pack signing key (Enterprise). Accepts "kid:publicKey". */
export async function addOrgKey(text: string) {
  const { kid, key } = parseOrgKey(text);
  if (Object.prototype.hasOwnProperty.call(usePacks.getState().orgKeys, kid) || kid === '__proto__') throw new PackError(`A key called "${kid}" is already added.`);
  usePacks.setState((s) => ({ orgKeys: { ...s.orgKeys, [kid]: key } }));
  save();
}

export async function removeOrgKey(kid: string) {
  usePacks.setState((s) => { const k = { ...s.orgKeys }; delete k[kid]; return { orgKeys: k }; });
  save();
  await loadInstalled(); // packs signed with it no longer verify
}

const timeText = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

/**
 * Look for new or updated public packs. Without `force`, at most once every six hours.
 * Never throws: failures end up in the status line.
 */
export async function checkForPacks({ force = false, now = Date.now() } = {}): Promise<{ added: string[]; failed: number }> {
  const st = usePacks.getState();
  if (st.busy || (!force && now - st.lastCheck < CHECK_EVERY_MS)) return { added: [], failed: 0 };
  usePacks.setState({ busy: true });
  const added: string[] = [];
  let failed = 0;
  try {
    const url = indexUrl();
    if (!url) return { added, failed };
    let index: { packs?: IndexEntry[] };
    try { index = JSON.parse(await fetchText(url)); }
    catch { usePacks.setState({ status: `Could not reach the tool pack server at ${timeText(now)}. Installed packs still work.` }); return { added, failed: 1 }; }
    for (const e of Array.isArray(index.packs) ? index.packs : []) {
      if (!e || typeof e.url !== 'string' || (e.channel && e.channel !== 'public')) continue;
      const have = usePacks.getState().installed.find((p) => p.pack.id === e.id);
      if (have && typeof e.version === 'string' && compareVersions(e.version, have.pack.version) <= 0) continue;
      try {
        const packUrl = new URL(e.url, url);
        if (!/^https?:$/.test(packUrl.protocol)) throw new Error('bad url');
        const pack = await installToken(await fetchText(packUrl.href));
        added.push(pack.name);
      } catch { failed++; }
    }
    usePacks.setState({
      lastCheck: now,
      status: `Checked at ${timeText(now)}. ${added.length ? `New: ${added.join(', ')}.` : 'You have every pack.'}${failed ? ` ${failed} could not be installed.` : ''}`,
    });
    save();
    return { added, failed };
  } finally {
    usePacks.setState({ busy: false });
  }
}

/** Fetch a pack token from a URL (company packs). */
export async function importFromUrl(url: string): Promise<ToolPack> {
  let u: URL;
  try { u = new URL(url.trim()); } catch { throw new PackError('That is not a web address.'); }
  if (!/^https?:$/.test(u.protocol)) throw new PackError('Use an https address.');
  let text: string;
  try { text = await fetchText(u.href); } catch (e) { throw new PackError(`Could not download the pack (${(e as Error).message}).`); }
  return installToken(text);
}

let started = false;
/** Load installed packs, keep the registry in step, and check for new ones (at most every 6 hours). */
export function startToolPacks() {
  if (started || typeof window === 'undefined') return;
  started = true;
  let prevTools = useStore.getState().userTools;
  // Subscribed after syncUserTools (main.tsx), so this runs last and the registry keeps both.
  useStore.subscribe((s) => { if (s.userTools !== prevTools) { prevTools = s.userTools; registerAll(); } });
  let prevStatus = useLicence.getState().status;
  useLicence.subscribe((s) => { if (s.status !== prevStatus) { prevStatus = s.status; registerAll(); } });
  void loadInstalled().then(() => checkForPacks()).catch(() => { /* never break start-up */ });
}
