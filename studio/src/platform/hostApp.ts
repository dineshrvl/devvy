/**
 * What the app does when the editor extension asks: open a tool (optionally with a file or text),
 * run a tool and return its result, and follow the editor theme. See platform/host.ts.
 */
import { create } from 'zustand';
import { applySharedState, entryRouter, secretOptionIds, sharedStateWrites, useStore, type Tab } from '~/state/store';
import { findEntry } from '~/core/registry';
import { runMode, withDefaults } from '~/core/runner';
import { toPlain } from '~/core/plain';
import { api } from './api';
import { blockedReason } from '~/access/runtime';
import { hostConfig, hostTool, inHost, isDocumentView, isToolView, post, request, setLaunchFile, startHost, type OpenMessage, type RunMessage } from './host';
import { openSavedItem, startHostSync, syncIncoming } from './hostSync';
import { currentLegacyTab, seedLegacyTab, type LegacyTab } from '~/legacy/tabState';

/** What a duplicated tool tab starts from: a copy of the tab it was made from, under a new id. */
export interface TabSeed { tab: Tab; legacy: LegacyTab | null }

/**
 * A copy of `tab` for another editor tab, under `id`: the same mode and values, without secret option
 * values (they stay in memory with the tab they were typed in), and the legacy screen's state without
 * its secrets (legacy/tabState.ts).
 */
export function tabSeed(tab: Tab, legacy: LegacyTab | null, id: string): TabSeed {
  const values: Tab['values'] = {};
  for (const [modeId, v] of Object.entries(tab.values ?? {})) {
    const secret = secretOptionIds(modeId);
    values[modeId] = { input: { ...(v.input ?? {}) }, opt: Object.fromEntries(Object.entries(v.opt ?? {}).filter(([k]) => !secret.has(k))) };
  }
  return { tab: { ...structuredClone({ ...tab, values: {} }), id, values: structuredClone(values) }, legacy: legacy ? { ...structuredClone(legacy), tabId: id } : null };
}

/** The seed in this page's config, if it is a tab of `toolId`. */
export function readSeed(seed: unknown, toolId: string): TabSeed | undefined {
  const s = seed as Partial<TabSeed> | null | undefined;
  const t = s?.tab;
  if (!t || typeof t !== 'object' || typeof t.id !== 'string' || t.toolId !== toolId || !t.values || typeof t.values !== 'object') return undefined;
  const legacy = s!.legacy && typeof s!.legacy === 'object' && s!.legacy.tabId === t.id ? s!.legacy : null;
  return { tab: t as Tab, legacy };
}

const newTabId = () => Math.random().toString(36).slice(2, 10);

export type SettingsSection = 'general' | 'variables' | 'connections' | 'cloud' | 'tools' | 'access';
const SECTIONS: SettingsSection[] = ['general', 'variables', 'connections', 'cloud', 'tools', 'access'];

/** The section of Settings a slug opens: '@settings', '@settings/variables' and so on ('@variables' from older tabs). */
export function settingsSectionOf(slug: string | undefined): SettingsSection | undefined {
  if (slug === '@variables') return 'variables';
  if (!slug?.startsWith('@settings')) return undefined;
  const s = slug.split('/')[1] as SettingsSection | undefined;
  return s && SECTIONS.includes(s) ? s : 'general';
}

/** The section Settings shows in this tab; the editor switches it when another section is asked for. */
export const useSettingsSection = create<{ section: SettingsSection; set: (s: SettingsSection) => void }>((set) => ({
  section: settingsSectionOf(hostTool()) ?? 'general',
  set: (section) => set({ section }),
}));

/** The page a tool tab shows instead of a tool: Settings, with variables, connections and cloud accounts as its sections. */
export function hostPage(): 'settings' | undefined {
  return settingsSectionOf(hostTool()) ? 'settings' : undefined;
}

/** The screen this tool tab is for. */
function ownToolId(): string | undefined {
  const t = hostTool();
  return t && !hostPage() ? findEntry(t)?.tool.id : undefined;
}

/**
 * A tool tab (one tool in its own editor tab): keep exactly one tab, for its tool, restoring the one
 * it had; and send any other tool the app opens (a link from one tool to another) to the editor,
 * which opens it in a tab of its own. Call before the app renders. Does nothing elsewhere.
 */
export function initToolView() {
  if (!isToolView()) return;
  const own = ownToolId();
  const st = useStore.getState();
  const mine = own ? st.tabs.filter((t) => t.toolId === own).slice(0, 1) : [];
  // A duplicated tab starts as a copy of the one it was made from (Duplicate Tab in the editor).
  const seed = own && !mine.length ? readSeed(hostConfig()?.seed, own) : undefined;
  if (seed) {
    mine.push(seed.tab);
    if (seed.legacy) seedLegacyTab(seed.legacy);
  }
  useStore.setState({ tabs: mine, activeTabId: mine[0]?.id ?? null, fullscreen: false, paletteOpen: false });
  if (own && !mine.length) st.openEntry(hostTool()!, { newTab: true });
  entryRouter.route = (slug, toolId) => {
    if (toolId === ownToolId()) return false;
    void request('openTool', { slug }).catch(() => undefined);
    return true;
  };
}

function open(msg: OpenMessage) {
  const section = settingsSectionOf(msg.slug);
  if (section) { useSettingsSection.getState().set(section); return; }
  const st = useStore.getState();
  const entry = findEntry(msg.slug);
  if (!entry) { console.warn(`[devvy] no tool called ${msg.slug}`); return; }
  if (isToolView()) {
    // This tab's tool, perhaps another of its modes: switch to it in the one tab (another tool is
    // routed back to the editor by entryRouter).
    st.openEntry(msg.slug);
  } else if (isDocumentView()) {
    // One document per editor tab: no other tabs, no app chrome.
    useStore.setState({ tabs: [], activeTabId: null });
    st.openEntry(msg.slug, { newTab: true });
    useStore.setState({ fullscreen: true });
  } else {
    st.openEntry(msg.slug, { newTab: !!msg.file });
  }
  const tabId = useStore.getState().activeTabId;
  if (!tabId) return;
  if (msg.file) setLaunchFile(tabId, msg.file);
  if (msg.input !== undefined) {
    const tab = useStore.getState().tabs.find((t) => t.id === tabId);
    const mode = entry.tool.modes?.find((m) => m.id === (tab?.modeId ?? entry.mode?.id));
    const first = mode?.inputs?.find((i) => i.kind === 'code');
    if (mode && first) useStore.getState().patchValues(tabId, mode.id, { input: { [first.id]: msg.input } });
  }
}

async function run(msg: RunMessage) {
  const entry = findEntry(msg.slug);
  const mode = entry?.mode ?? entry?.tool.modes?.find((m) => m.id === msg.slug) ?? (entry?.tool.modes?.length === 1 ? entry.tool.modes[0] : undefined);
  if (!mode) throw new Error(`No tool called "${msg.slug}".`);
  const off = blockedReason(entry!.tool);
  if (off) throw new Error(off);
  const first = mode.inputs?.find((i) => i.kind === 'code');
  if (!first) throw new Error(`${mode.name} does not take text.`);
  const r = await runMode(mode, { input: { [first.id]: msg.text }, opt: { ...withDefaults(mode), ...(msg.opt ?? {}) }, files: {} }, [], api, new AbortController().signal);
  if (r.error) throw new Error(r.error);
  if (!r.output) return { idle: r.idle || 'Nothing to do with this input.' };
  return { output: await toPlain(r.output), ms: r.ms };
}

export function connectHost() {
  // Changes to what every window shares go to the other editor tabs, through the extension.
  if (inHost()) sharedStateWrites.send = (name, value) => { try { post({ type: 'shared', name, value }); } catch { /* not in an editor */ } };
  startHost({
    open,
    run,
    shared: (name, value) => { void applySharedState(name, value); },
    favorites: syncIncoming.favorites,
    collection: syncIncoming.collection,
    openSaved: (id) => { openSavedItem(id); },
    snapshot: () => {
      const st = useStore.getState();
      const tab = st.tabs.find((t) => t.id === st.activeTabId) ?? st.tabs[0];
      return tab ? tabSeed(tab, currentLegacyTab(tab.id), newTabId()) : null;
    },
    theme: (theme) => { const st = useStore.getState(); if (st.theme !== theme) st.pickTheme(theme === 'light' ? st.lightTheme : st.darkTheme); },
  });
  // Favourites and the API Client's collection, shown in the editor's sidebar (platform/hostSync.ts).
  if (inHost() && !isDocumentView()) startHostSync({ request });
}
