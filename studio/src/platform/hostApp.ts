/**
 * What the app does when the editor extension asks: open a tool (optionally with a file or text),
 * run a tool and return its result, and follow the editor theme. See platform/host.ts.
 */
import { create } from 'zustand';
import { setBulkOn } from '~/state/bulkTab';
import { applySharedState, entryRouter, secretOptionIds, sharedStateWrites, stateKey, useStore, type Tab } from '~/state/store';
import { allTools, catalogueVersion, findEntry, isBuiltInTool } from '~/core/registry';
import { studioById, type Studio } from '~/core/nav';
import type { Tool } from '~/core/types';
import { runMode, withDefaults } from '~/core/runner';
import { toPlain } from '~/core/plain';
import { api } from './api';
import { blockedReason } from '~/access/runtime';
import { hostConfig, hostStudio, hostTool, inHost, inJetBrains, isDocumentView, isToolView, post, request, setLaunchFile, startHost, type OpenMessage, type RunMessage } from './host';
import { openSavedItem, startHostSync, syncIncoming } from './hostSync';
import { applyTeam, startTeamSync } from './hostTeam';
import { currentLegacyTab, seedLegacyTab, type LegacyTab } from '~/legacy/tabState';
import { saveBlock, savedItemOf, shortcutNote, tabFromItem, tabSaveData } from '~/collections/tabs';
import { currentScreenState, seedScreenState, type ScreenState } from '~/state/screenState';
import { collectionsChanged, type SavedItem } from '~/collections/store';
import { useWorkflows } from '~/workflows/store';
import { pullEditor } from './persist';
import { onPendingPick, setPaletteQuery, setPendingInput } from './pendingPick';

/** What a duplicated tool tab starts from: a copy of the tab it was made from, under a new id. */
export interface TabSeed { tab: Tab; legacy: LegacyTab | null; screen?: ScreenState }

/**
 * A copy of `tab` for another editor tab, under `id`: the same mode and values, without secret option
 * values (they stay in memory with the tab they were typed in), and the legacy screen's state without
 * its secrets (legacy/tabState.ts), as is the state a screen of its own published (state/screenState.ts).
 */
export function tabSeed(tab: Tab, legacy: LegacyTab | null, id: string, screen?: ScreenState): TabSeed {
  const values: Tab['values'] = {};
  for (const [modeId, v] of Object.entries(tab.values ?? {})) {
    const secret = secretOptionIds(modeId);
    values[modeId] = { input: { ...(v.input ?? {}) }, opt: Object.fromEntries(Object.entries(v.opt ?? {}).filter(([k]) => !secret.has(k))) };
  }
  return { tab: { ...structuredClone({ ...tab, values: {}, key: undefined, others: undefined }), id, values: structuredClone(values) }, legacy: legacy ? { ...structuredClone(legacy), tabId: id } : null, ...(screen ? { screen: structuredClone(screen) } : {}) };
}

/** The seed in this page's config, if it is a tab of `toolId`. */
export function readSeed(seed: unknown, toolId: string): TabSeed | undefined {
  const s = seed as Partial<TabSeed> | null | undefined;
  const t = s?.tab;
  if (!t || typeof t !== 'object' || typeof t.id !== 'string' || t.toolId !== toolId || !t.values || typeof t.values !== 'object') return undefined;
  const legacy = s!.legacy && typeof s!.legacy === 'object' && s!.legacy.tabId === t.id ? s!.legacy : null;
  const screen = s!.screen && typeof s!.screen === 'object' && !Array.isArray(s!.screen) ? s!.screen : undefined;
  return { tab: t as Tab, legacy, ...(screen ? { screen } : {}) };
}

const newTabId = () => Math.random().toString(36).slice(2, 10);

/**
 * A saved item of the app's Collections that this tool tab was opened for (the editor's Collections
 * view, extension/src/toolPanel.ts openSaved): the tab it opens as, if it is a tab of `toolId`.
 */
export function readSavedItemSeed(seed: unknown, toolId: string): TabSeed | undefined {
  const item = (seed as { savedItem?: Partial<SavedItem> } | null | undefined)?.savedItem;
  if (!item || typeof item !== 'object' || typeof item.id !== 'string' || typeof item.tool_id !== 'string') return undefined;
  const made = tabFromItem({
    id: item.id, name: typeof item.name === 'string' ? item.name : '', tool_id: item.tool_id, tool_data: item.tool_data ?? {},
    collection_id: typeof item.collection_id === 'string' ? item.collection_id : '', folder_id: typeof item.folder_id === 'string' ? item.folder_id : null,
  }, newTabId());
  return made && made.tab.toolId === toolId ? made : undefined;
}

/** What the tab in front would save to a collection, for the editor (or why it cannot be saved). */
export function activeTabData(): { tool_id?: string; tool_data?: Record<string, unknown>; name?: string; savedItemId?: string; reason?: string; note?: string } {
  const st = useStore.getState();
  const tab = st.tabs.find((t) => t.id === st.activeTabId) ?? (isToolView() ? st.tabs[0] : undefined);
  if (!tab) return { reason: 'Open a tool first.' };
  const data = tabSaveData(tab);
  if (!data) return { reason: saveBlock(tab.toolId) ?? 'This tab cannot be saved to a collection.' };
  const note = shortcutNote(tab.toolId);
  return { ...data, name: tab.title ?? findEntry(tab.entry ?? tab.toolId)?.name ?? findEntry(tab.toolId)?.tool.name ?? '', savedItemId: savedItemOf(tab.id), ...(note ? { note } : {}) };
}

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

/** The studio a studio's editor tab is for (JetBrains), if it still exists. */
function ownStudio(): Studio | undefined {
  const s = hostStudio();
  return s ? studioById(s.studio) : undefined;
}

/** Every screen a studio lists in its sections: they all open in the studio's tab. */
export function studioScreens(studio: Studio): Set<string> {
  const out = new Set<string>();
  for (const sec of studio.sections) for (const item of sec.items) { const e = findEntry(item.slug); if (e) out.add(e.tool.id); }
  return out;
}

/**
 * Open `slug` once the catalogue has it: a tool added at run time (a package, a tool pack) is
 * registered a moment after the page starts. Gives up after a while.
 */
function openWhenKnown(slug: string, open: () => void, waitMs = 15_000) {
  if (findEntry(slug)) { open(); return; }
  const started = Date.now();
  const off = useStore.subscribe(() => {
    if (findEntry(slug)) { off(); open(); } else if (Date.now() - started > waitMs) off();
  });
}

/**
 * A tool tab (one tool in its own editor tab): keep exactly one tab, for its tool, restoring the one
 * it had; and send any other tool the app opens (a link from one tool to another) to the editor,
 * which opens it in a tab of its own. Call before the app renders. Does nothing elsewhere.
 *
 * A studio's tab (the JetBrains plugin opens a search result or a tree row where it lives): one tab
 * for the studio, showing its sections; every screen the studio lists opens in it, any other in a
 * tab of its own.
 */
export function initToolView() {
  if (!isToolView()) return;
  const studio = ownStudio();
  if (studio) {
    const st = useStore.getState();
    const mine = st.tabs.filter((t) => t.studio === studio.id).slice(0, 1);
    useStore.setState({ tabs: mine, activeTabId: mine[0]?.id ?? null, fullscreen: false, paletteOpen: false });
    entryRouter.route = (slug, toolId) => {
      if (studioScreens(studio).has(toolId)) return false;
      void request('openTool', { slug }).catch(() => undefined);
      return true;
    };
    // The item asked for, in its section (the restored tab switches to it in place).
    const slug = hostTool();
    if (slug) openWhenKnown(slug, () => useStore.getState().openEntry(slug, { studio: studio.id, section: hostStudio()?.section }));
    return;
  }
  const own = ownToolId();
  const st = useStore.getState();
  let mine = own ? st.tabs.filter((t) => t.toolId === own).slice(0, 1) : [];
  // A tab opened for a saved item of a collection starts from that item, whatever the tab had before.
  const saved = own ? readSavedItemSeed(hostConfig()?.seed, own) : undefined;
  if (saved) mine = [];
  // A duplicated tab starts as a copy of the one it was made from (Duplicate Tab in the editor).
  const seed = saved ?? (own && !mine.length ? readSeed(hostConfig()?.seed, own) : undefined);
  if (seed) {
    mine.push(seed.tab);
    if (seed.legacy) seedLegacyTab(seed.legacy);
    if (seed.screen) seedScreenState(seed.tab.id, seed.screen);
  }
  useStore.setState({ tabs: mine, activeTabId: mine[0]?.id ?? null, fullscreen: false, paletteOpen: false });
  if (own && !mine.length) st.openEntry(hostTool()!, { newTab: true });
  entryRouter.route = (slug, toolId) => {
    if (toolId === ownToolId()) return false;
    void request('openTool', { slug }).catch(() => undefined);
    return true;
  };
  // A tool added at run time (your own, a package, a tool pack) may not be registered yet: open it once it is.
  const slug = hostTool();
  if (!own && slug && !hostPage()) openWhenKnown(slug, () => { if (!useStore.getState().tabs.length) useStore.getState().openEntry(slug, { newTab: true }); });
}

function open(msg: OpenMessage) {
  // A tab that is still starting takes the values once its saved state is read (else they would be replaced).
  const p = useStore.persist;
  if (p && !p.hasHydrated()) { const off = p.onFinishHydration(() => { off(); open(msg); }); return; }
  const section = settingsSectionOf(msg.slug);
  if (section) { useSettingsSection.getState().set(section); return; }
  const st = useStore.getState();
  const entry = findEntry(msg.slug);
  if (!entry) { console.warn(`[devvy] no tool called ${msg.slug}`); return; }
  if (isToolView()) {
    // This tab's tool, perhaps another of its modes: switch to it in the one tab (another tool is
    // routed back to the editor by entryRouter). A studio's tab switches to the section asked for.
    const studio = msg.studio ?? hostStudio()?.studio;
    st.openEntry(msg.slug, studio ? { studio, ...(msg.section ? { section: msg.section } : {}) } : undefined);
  } else if (isDocumentView()) {
    // One document per editor tab: no other tabs, no app chrome.
    useStore.setState({ tabs: [], activeTabId: null });
    st.openEntry(msg.slug, { newTab: true });
    useStore.setState({ fullscreen: true });
  } else {
    st.openEntry(msg.slug, { newTab: !!msg.file, ...(msg.studio ? { studio: msg.studio, ...(msg.section ? { section: msg.section } : {}) } : {}) });
  }
  const tabId = useStore.getState().activeTabId;
  if (!tabId) return;
  if (msg.file) setLaunchFile(tabId, msg.file);
  const tab = useStore.getState().tabs.find((t) => t.id === tabId);
  const mode = entry.tool.modes?.find((m) => m.id === (tab?.modeId ?? entry.mode?.id));
  if (mode && (msg.input !== undefined || msg.inputs || msg.opt)) {
    const input: Record<string, string> = {};
    const first = mode.inputs?.find((i) => i.kind === 'code');
    if (msg.input !== undefined && first) input[first.id] = msg.input;
    // Only the mode's own inputs and options (an AI tool asked: extension/src/aiHost.ts).
    for (const [k, v] of Object.entries(msg.inputs ?? {})) if (typeof v === 'string' && mode.inputs?.some((i) => i.id === k)) input[k] = v;
    const optIds = new Set((mode.options ?? []).map((o) => o.id));
    const opt = Object.fromEntries(Object.entries(msg.opt ?? {}).filter(([k]) => optIds.has(k)));
    useStore.getState().patchValues(tabId, mode.id, { input, opt });
  }
  if (msg.workflow) useWorkflows.getState().requestOpen(msg.workflow);
  if (msg.bulk) setBulkOn(tabId, msg.slug);
}

/** The editor's saved data changed under the app (an AI tool changed workflows): take it in. */
async function storeChanged() {
  const items = await pullEditor().catch(() => []);
  if (items.some((i) => i.ns.startsWith('wf.'))) { useWorkflows.setState({ loaded: false }); await useWorkflows.getState().load(); }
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

/**
 * A tool added at run time, for the IDE's native views (the JetBrains tool tree, Search Everywhere,
 * Run Tool on Selection): your own tools, packages, tool packs and an edition's own tools are not in
 * the catalogue the plugin was built with. `modes`: the ones that take text (for the selection).
 */
export interface HostToolInfo {
  id: string; name: string; category: string; description: string; icon?: string;
  modes: { id: string; name: string; language?: string }[];
}

const textOnly = (m: NonNullable<Tool['modes']>[number]): boolean => !!m.inputs?.length && m.inputs.every((i) => i.kind === 'code');

/** The tools of the catalogue that are not built in (they came after the plugin was built). */
export function runtimeTools(tools: Tool[] = allTools()): HostToolInfo[] {
  return tools.filter((t) => !isBuiltInTool(t.id)).map((t) => ({
    id: t.id, name: t.name, category: t.category, description: (t.description ?? '').slice(0, 300),
    ...(t.icon ? { icon: t.icon } : {}),
    modes: (t.modes ?? []).filter(textOnly).map((m) => {
      const first = m.inputs?.[0];
      const language = first && first.kind === 'code' ? first.language : undefined;
      return { id: m.id, name: m.name, ...(language ? { language } : {}) };
    }),
  }));
}

/**
 * Tell the JetBrains plugin which tools were added at run time: now, and whenever they change (your
 * own tools, a package added from a folder, a tool pack). The plugin keeps the last list, so its tool
 * tree and search show them from the next start on, before any page has loaded. Returns a stop function.
 */
export function startToolSync(send: (tools: HostToolInfo[]) => void = (tools) => post({ type: 'tools', tools }), delayMs = 300): () => void {
  let last = '';
  let version = -1;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const push = () => {
    timer = undefined;
    const tools = runtimeTools();
    const json = JSON.stringify(tools);
    if (json === last) return;
    last = json;
    try { send(tools); } catch { /* not in the IDE */ }
  };
  const check = () => {
    const v = catalogueVersion();
    if (v === version) return;
    version = v;
    // The registry changes a moment before the store is nudged: let both settle, then send once.
    clearTimeout(timer);
    timer = setTimeout(push, delayMs);
  };
  check();
  const off = useStore.subscribe(check);
  return () => { off(); clearTimeout(timer); };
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
    myTeam: applyTeam,
    openSaved: (id) => { openSavedItem(id); },
    snapshot: () => {
      const st = useStore.getState();
      const tab = st.tabs.find((t) => t.id === st.activeTabId) ?? st.tabs[0];
      return tab ? tabSeed(tab, currentLegacyTab(stateKey(tab)), newTabId(), currentScreenState(stateKey(tab))) : null;
    },
    appCollections: () => { collectionsChanged(); },
    tabData: () => activeTabData(),
    storeChanged: () => { void storeChanged(); },
    pick: ({ input, query }) => {
      // JetBrains' "Run Tool on Selection…" / "Open Tool…": the app's search; the tool picked gets the text.
      setPendingInput(input ?? null);
      onPendingPick((slug, text) => open({ type: 'open', slug, input: text }));
      setPaletteQuery(query ?? '');
      useStore.getState().set({ paletteOpen: true, fullscreen: false });
    },
    theme: (theme) => { const st = useStore.getState(); if (st.theme !== theme) st.pickTheme(theme === 'light' ? st.lightTheme : st.darkTheme); },
  });
  // Favourites and the API Client's collection, shown in the editor's sidebar (platform/hostSync.ts).
  if (inHost() && !isDocumentView()) startHostSync({ request });
  // My team and My industry, the same as the editor's devvy.myTeam / devvy.myIndustry (platform/hostTeam.ts).
  if (inHost() && !isDocumentView()) startTeamSync({ request });
  // The tools added at run time, for the IDE's tool tree and search (JetBrains).
  if (inJetBrains() && !isDocumentView()) startToolSync();
}
