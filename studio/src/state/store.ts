import { create } from 'zustand';
import { persist, createJSONStorage, type StateStorage } from 'zustand/middleware';
import { findEntry, renameOld, type Entry } from '~/core/registry';
import { placeOf } from '~/core/nav';
import type { Mode, OptValues, Tool } from '~/core/types';
import type { Environment } from '~/core/variables';
import { forStorage, withSecretValues } from '~/core/secretValues';
import { cleanFocus, type FunctionId } from '~/core/functions';
import { cleanGroupBy, cleanIndustry, cleanTeam, type GroupBy, type IndustryId, type TeamId } from '~/core/audiences';
import { isThemeChoice, monacoTheme, resolveTheme, themeDef, type ThemeChoice, type ThemeId } from './themes';
import { hostInstance, hostStudio, hostTool, inHost, isSingleToolView } from '~/platform/host';
import { notifyingStorage, panelTabsKey, sharedPart, splitStorage, withShared } from './panelStorage';
import { cleanAccess, defaultAccess, type AccessState } from '~/access/policy';
import { setActiveToolLookup } from '~/platform/files';

export interface ModeValues { input: Record<string, string>; opt: OptValues }
export interface Tab {
  id: string;
  toolId: string;
  modeId?: string;
  /** slug the tab was opened from (mode or alias) */
  entry?: string;
  title?: string;
  /** A company edition's business function it was opened from (its page's breadcrumb; platform/editionFunctions.ts). */
  via?: string;
  /** values per mode id */
  values: Record<string, ModeValues>;
  /**
   * The studio the tab shows (core/nav.ts) and its section. One tab per studio: switching section
   * switches the screen in this tab. Missing on tabs made elsewhere: derived from the entry (tabStudio).
   */
  studio?: string;
  section?: string;
  /** The key the screen on show keeps its own state under (screenState, v1 tab state). Missing: the tab id. */
  key?: string;
  /** The other screens opened in this studio tab, by tool id: where each was and its state key, for coming back. */
  others?: Record<string, { modeId?: string; entry?: string; key: string; section?: string }>;
}

/** The key a tab's screen keeps its own state under. */
export const stateKey = (t: Pick<Tab, 'id' | 'key'>): string => t.key ?? t.id;
/** Every state key a tab holds (the screen on show and the others in its studio). */
export const stateKeys = (t: Tab): string[] => [t.id, ...(t.key ? [t.key] : []), ...Object.values(t.others ?? {}).map((o) => o.key)];
/** The studio a tab shows: its own, or the one its entry opens in. */
export function tabStudio(t: Pick<Tab, 'studio' | 'entry' | 'toolId'>): string | undefined {
  if (t.studio) return t.studio;
  try { return placeOf(t.entry ?? t.toolId)?.studio.id; } catch { return undefined; }
}
export type Pane = 'tools' | 'favorites' | 'recent' | 'collections' | 'variables' | 'my-tools' | 'workflows';
/** Whether the theme on screen is dark or light (see `activeTheme` for which one). */
export type Theme = 'dark' | 'light';

/** The kinds of custom tool. A tool saved before kinds existed is a script. A package is a tool
 * onboarded from a devvy-tool.json (manifest version 2): a folder, zip, Git URL or catalog. */
export type UserToolKind = 'script' | 'http' | 'webapp' | 'package';
/** Where a package tool came from. */
export interface PackageSource { kind: 'folder' | 'zip' | 'git' | 'manifest' | 'catalog'; ref: string; catalog?: string }
/** A tool onboarded from a devvy-tool.json (usertools/pkg). */
export interface PackageToolSpec {
  /** The validated manifest (usertools/pkg/manifest.mjs). */
  manifest: import('~/usertools/pkg/manifest.mjs').Manifest;
  /** Files the app runs itself (the client-side script, the web app's frontend), base64 by path. */
  bundle?: Record<string, string>;
  source: PackageSource;
  /** Installed in the local engine's tool library (command, http and container backends). */
  engine?: boolean;
  /** sha256 of the package (zip or catalog entry) when known. */
  sha256?: string;
}
/** An HTTP tool: the logic lives in the user's own service (usertools/http.ts). */
export interface HttpToolSpec {
  method: string;
  /** May use {{input}}, {{options.id}} and environment {{variables}}. */
  url: string;
  headers: { name: string; value: string }[];
  /** Request body template, for methods that send one. */
  body: string;
  timeoutSeconds: number;
  /** A JSON path into the reply to show (for example data.items[0].name); empty shows it all. */
  responsePath?: string;
  /** Optional JavaScript run in the sandbox on the reply: (response, input, options, vars) → output. */
  transform?: string;
  /** Follow 3xx replies. Missing means on. */
  followRedirects?: boolean;
  /** Check TLS certificates (only the backend can skip this). Missing means on. */
  verifyTls?: boolean;
}
/** A web app tool: a standalone tool with its own frontend and backend, shown in a sandboxed frame. */
export interface WebAppToolSpec {
  /** https, or http://localhost / 127.0.0.1. */
  url: string;
  /** Send devvy:init to the page and take devvy:output back (docs/guide/custom-tools.md). */
  bridge: boolean;
}
export interface UserToolDef {
  id: string; name: string; description: string;
  /** Missing on tools saved before kinds existed: those are scripts. */
  kind?: UserToolKind;
  inputLanguage: string; outputLanguage: string;
  options: { id: string; label: string; kind: 'text' | 'number' | 'toggle'; default?: string }[];
  /** The script's code (kind script). Empty for the other kinds. */
  code: string;
  http?: HttpToolSpec;
  webapp?: WebAppToolSpec;
  pkg?: PackageToolSpec;
  /** Permissions the owner granted on this device. Never exported. */
  allowSecrets?: boolean;
  allowNetwork?: boolean;
  /**
   * Set only on a marketplace plugin's tool (marketplace/tools.ts), never saved with your own tools:
   * the hosts the plugin declared, which are the only ones the tool may reach (`local`: also this computer).
   */
  network?: { hosts: string[]; local: boolean };
}

interface State {
  tabs: Tab[];
  activeTabId: string | null;
  favorites: string[];
  recents: string[];
  envs: Environment[];
  activeEnvId: string | null;
  /** Dark or light, resolved from `appTheme`. Read this for anything that only cares about dark vs light. */
  theme: Theme;
  /** The theme on screen, resolved from `appTheme`. */
  activeTheme: ThemeId;
  /** What the user picked in Settings: a theme, or follow the system. */
  appTheme: ThemeChoice;
  /** The dark and the light theme the user prefers: used by "follow system" and the top-bar sun/moon toggle. */
  darkTheme: ThemeId;
  lightTheme: ThemeId;
  /** Functions (personas) Home focuses on. Empty: all tools. Several: their union. */
  focus: FunctionId[];
  /** The first-run "What do you work on?" card was answered or skipped. */
  focusAsked: boolean;
  /** The side panel's tools tree follows the focus (off by default: it shows every tool). */
  treeFocus: boolean;
  /** How the side panel's tools list is grouped: by category (the default), team or industry. */
  groupBy: GroupBy;
  /** "My team" and "My industry": pinned at the top of the tools list and preselected on Home (core/audiences.ts). */
  myTeam: TeamId | null;
  myIndustry: IndustryId | null;
  /** A company edition with business functions: the function the tools list shows ('' = all of them). Remembered. */
  editionFunction: string;
  /**
   * The first-run "What do you work on?" team card was answered or dismissed. A profile saved by an
   * older version (it has data but not this) counts as answered: the card is for fresh profiles only.
   */
  teamAsked: boolean;
  pane: Pane;
  sidebarOpen: boolean;
  /** Open folders of the tools list: category ids, `team:<id>`, `industry:<id>`, `team:engineering/<group>`; `~mine` marks the pinned section closed. */
  expanded: string[];
  userTools: UserToolDef[];
  /** What clicking a tool in the side panel does: open a new tab (default) or go to its open tab. Ctrl/Cmd-click does the other. */
  toolClick: 'new' | 'reuse';
  /** Tool access by role on this device (access/policy.ts). */
  access: AccessState;
  // not persisted
  /** The admin lock of tool access was opened with its PIN in this window. */
  accessUnlocked: boolean;
  backendUp: boolean | null;
  paletteOpen: boolean;
  settingsOpen: boolean;
  fullscreen: boolean;
  editingUserTool: string | null;

  /** `via`: the edition business function it was picked in (kept on the tab for its breadcrumb). */
  /**
   * Open a screen, mode or alias in its studio (core/nav.ts placeOf). `studio`/`section`: the place
   * asked for (a section picked in a studio); `newTab`: another tab even if the studio has one.
   */
  openEntry(slug: string, opts?: { newTab?: boolean; via?: string; studio?: string; section?: string }): void;
  closeTab(id: string): void;
  closeOthers(id: string): void;
  /**
   * Close the tabs on one side of a tab (in the order shown), or all but it. The active tab stays active
   * when it is still open; otherwise this tab becomes active. Nothing happens for a tab that is not open.
   */
  closeTabs(id: string, which: 'left' | 'right' | 'others'): void;
  closeAll(): void;
  activate(id: string): void;
  renameTab(id: string, title: string): void;
  duplicateTab(id: string): void;
  moveTab(from: number, to: number): void;
  setMode(tabId: string, modeId: string): void;
  patchValues(tabId: string, modeId: string, patch: Partial<ModeValues>): void;
  resetValues(tabId: string, modeId: string): void;
  toggleFavorite(slug: string): void;
  set(patch: Partial<State>): void;
  toggleExpanded(cat: string): void;
  /** Pick a theme (or 'system'). Remembers it as the preferred dark or light theme. */
  pickTheme(choice: ThemeChoice): void;
  /** Flip between the preferred dark and light themes. */
  toggleTheme(): void;
  /** Re-resolve the theme on screen (the system setting changed). */
  applyTheme(): void;
  saveEnvs(envs: Environment[], activeEnvId: string | null): void;
  saveUserTools(list: UserToolDef[]): void;
}

const uid = () => Math.random().toString(36).slice(2, 10);

/** localStorage that never throws: a corrupt or unavailable store falls back to defaults. */
const localStore: StateStorage = {
  getItem: (k) => { try { const v = localStorage.getItem(k); if (v) JSON.parse(v); return v; } catch { return null; } },
  setItem: (k, v) => { try { localStorage.setItem(k, v); } catch { /* quota or private mode */ } },
  removeItem: (k) => { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};
/** One tool in an editor tab keeps its tab apart from the shared state (state/panelStorage.ts). */
const single = isSingleToolView();
export const STORE_NAME = 'devvy-studio-v2';
/** Told when what every window shares changes here (inside an editor only: platform/hostApp.ts sends it to the other tabs). */
export const sharedStateWrites: { send?: (name: string, value: string) => void } = {};
const hostStorage = inHost() ? notifyingStorage(
  single ? splitStorage(localStore, hostTool() ? panelTabsKey(hostStudio() ? `studio:${hostStudio()!.studio}` : toolIdOf(hostTool()!), hostInstance()) : null) : localStore,
  (name, value) => sharedStateWrites.send?.(name, value),
) : undefined;
const safeStorage = createJSONStorage(() => hostStorage?.storage ?? localStore);

/**
 * Above zero while state from another editor tab is being taken in. What changes then came from that
 * tab, so it is not sent on again as a change made here (platform/hostSync.ts).
 */
export const sharedApplying = { depth: 0 };

/** Take what every window shares from another editor tab, keeping this tab's own tabs. */
export async function applySharedState(name: string, value: string): Promise<void> {
  if (!hostStorage || name !== STORE_NAME) return;
  const merged = withShared(hostStorage.storage.getItem(name) as string | null, value);
  if (!merged) return;
  hostStorage.seen(name, merged);
  sharedApplying.depth++;
  try {
    await hostStorage.storage.setItem(name, merged);
    await useStore.persist.rehydrate();
  } finally { sharedApplying.depth--; }
}

/**
 * Two browser tabs (or windows) of the app share one saved state, and each saves the whole of what it holds:
 * without this, a tab opened earlier would save over a tool installed, a variable added or a favourite made in
 * another tab, and the change was gone at the next reload. When another tab saves, this one takes what every
 * window shares (tools, variables, favourites, settings) and keeps its own open tabs. Not inside an editor,
 * which sends changes between its tabs itself (applySharedState).
 */
/** What belongs to one window: which side pane is open, and what is unfolded in it. Never taken from another tab. */
const OWN_VIEW = ['pane', 'sidebarOpen', 'expanded', 'editingUserTool'] as const;
const sorted = (text: string | null): string | null => {
  const walk = (v: unknown): unknown => (Array.isArray(v) ? v.map(walk) : v && typeof v === 'object'
    ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, walk((v as Record<string, unknown>)[k])])) : v);
  try { return text === null ? null : JSON.stringify(walk(JSON.parse(text))); } catch { return text; }
};
export function takeFromOtherTab(incoming: string | null): boolean {
  if (!incoming) return false;
  let theirs: { state?: Record<string, unknown> };
  try { theirs = JSON.parse(incoming); } catch { return false; }
  if (!theirs?.state || typeof theirs.state !== 'object') return false;
  const mine = useStore.persist.getOptions().partialize?.(useStore.getState()) as unknown as Record<string, unknown>;
  for (const k of OWN_VIEW) theirs.state[k] = mine[k];
  const mineText = JSON.stringify({ state: mine });
  const theirsText = JSON.stringify(theirs);
  // Nothing new: the same as here. Compared with the keys in order, as two builds can save the same state in another order.
  if (sorted(sharedPart(theirsText)) === sorted(sharedPart(mineText))) return false;
  const merged = withShared(mineText, theirsText);
  if (!merged) return false;
  try { void localStore.setItem(STORE_NAME, merged); } catch { return false; }
  void useStore.persist.rehydrate();
  return true;
}
/** Start listening for saves made by other tabs of the app (once, from the app's start-up). */
export function startTabSync(): void {
  if (hostStorage || typeof window === 'undefined') return;
  window.addEventListener('storage', (e) => { if (e.key === STORE_NAME && e.newValue) takeFromOtherTab(e.newValue); });
}

/**
 * Where opening a tool goes instead of a tab here. In a tool's editor tab, another tool opens in an
 * editor tab of its own (platform/hostApp.ts). Returns true when it took the tool.
 */
export const entryRouter: { route?: (slug: string, toolId: string) => boolean } = {};

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      tabs: [], activeTabId: null, favorites: [], recents: [],
      envs: [{ id: 'default', name: 'Default', vars: [] }], activeEnvId: 'default',
      theme: 'dark', activeTheme: 'dark', appTheme: 'dark', darkTheme: 'dark', lightTheme: 'light',
      focus: [], focusAsked: false, treeFocus: false,
      groupBy: 'category', myTeam: null, myIndustry: null, teamAsked: false, editionFunction: '',
      pane: 'tools', sidebarOpen: true, expanded: ['developer'], userTools: [], toolClick: 'new', access: defaultAccess(), accessUnlocked: false,
      backendUp: null, paletteOpen: false, settingsOpen: false, fullscreen: false, editingUserTool: null,

      openEntry(slug, opts) {
        const e = findEntry(slug);
        if (!e) return;
        if (entryRouter.route?.(slug, e.tool.id)) return;
        // Visit counting on the hosted web app only (s.js is loaded there alone; see main.tsx).
        (window as unknown as { devvyTrack?: (ev: string, p?: Record<string, string>) => void }).devvyTrack?.('open-tool', { tool: e.tool.id });
        const { tabs, recents } = get();
        // A tool's own editor tab leaves the shared recent list to the full app (the editor keeps its own).
        // Another name for the same screen (an alias such as "CSV studio" for CSV Studio) replaces its older entry too.
        const sameScreen = (r: string) => { const x = findEntry(r); return !!x && x.tool.id === e.tool.id && x.mode?.id === e.mode?.id; };
        const nextRecents = single ? recents : [slug, ...recents.filter((r) => r !== slug && !sameScreen(r))].slice(0, 30);
        const place = placeOf(slug, { studio: opts?.studio, section: opts?.section });
        if (place) {
          const sid = place.studio.id;
          const active = tabs.find((t) => t.id === get().activeTabId);
          const target = !opts?.newTab ? (active && tabStudio(active) === sid ? active : tabs.find((t) => tabStudio(t) === sid)) : undefined;
          if (target) {
            set({ tabs: tabs.map((t) => (t.id === target.id ? switchTo(t, e, slug, sid, place.section.id, opts?.via) : t)), activeTabId: target.id, recents: nextRecents });
            return;
          }
          const tab: Tab = { id: uid(), toolId: e.tool.id, modeId: e.mode?.id ?? e.tool.modes?.[0]?.id, entry: slug, studio: sid, section: place.section.id, ...(opts?.via ? { via: opts.via } : {}), values: withPreset({}, e) };
          set({ tabs: [...tabs, tab], activeTabId: tab.id, recents: nextRecents });
          return;
        }
        const existing = !opts?.newTab && tabs.find((t) => t.toolId === e.tool.id);
        if (existing) {
          set({
            tabs: tabs.map((t) => (t.id === existing.id ? { ...t, modeId: e.mode?.id ?? t.modeId, entry: slug, values: withPreset(t.values, e), ...(opts?.via ? { via: opts.via } : {}) } : t)),
            activeTabId: existing.id, recents: nextRecents,
          });
          return;
        }
        const tab: Tab = { id: uid(), toolId: e.tool.id, modeId: e.mode?.id ?? e.tool.modes?.[0]?.id, entry: slug, ...(opts?.via ? { via: opts.via } : {}), values: withPreset({}, e) };
        set({ tabs: [...tabs, tab], activeTabId: tab.id, recents: nextRecents });
      },
      closeTab(id) {
        const { tabs, activeTabId } = get();
        const i = tabs.findIndex((t) => t.id === id);
        if (i < 0) return;
        const next = tabs.filter((t) => t.id !== id);
        // The next tab takes the place of a closed active tab, or the one before it at the end.
        set({ tabs: next, activeTabId: activeTabId === id ? (next[i] ?? next[i - 1] ?? null)?.id ?? null : activeTabId, ...(next.length ? {} : { fullscreen: false }) });
      },
      closeOthers(id) { get().closeTabs(id, 'others'); },
      closeTabs(id, which) {
        // Read now, not from a component's render: the tabs may have changed since the menu was drawn.
        const { tabs, activeTabId } = get();
        const i = tabs.findIndex((t) => t.id === id);
        if (i < 0) return;
        const next = which === 'left' ? tabs.slice(i) : which === 'right' ? tabs.slice(0, i + 1) : [tabs[i]];
        if (next.length === tabs.length) return;
        set({ tabs: next, activeTabId: next.some((t) => t.id === activeTabId) ? activeTabId : id });
      },
      // No tab is left for full screen to show: the next tool opened must not open full screen.
      closeAll() { set({ tabs: [], activeTabId: null, fullscreen: false }); },
      activate(id) { set({ activeTabId: id }); },
      renameTab(id, title) { set({ tabs: get().tabs.map((t) => (t.id === id ? { ...t, title: title.trim() || undefined } : t)) }); },
      duplicateTab(id) {
        const { tabs } = get();
        const i = tabs.findIndex((t) => t.id === id);
        if (i < 0) return;
        // The copy shows the same screen; the studio's other screens and their state stay with the original.
        const { key: _key, others: _others, ...rest } = structuredClone(tabs[i]);
        const copy: Tab = { ...rest, id: uid() };
        set({ tabs: [...tabs.slice(0, i + 1), copy, ...tabs.slice(i + 1)], activeTabId: copy.id });
      },
      moveTab(from, to) {
        const tabs = [...get().tabs];
        if (from === to || from < 0 || to < 0 || from >= tabs.length || to >= tabs.length) return;
        const [t] = tabs.splice(from, 1);
        tabs.splice(to, 0, t);
        set({ tabs });
      },
      setMode(tabId, modeId) { set({ tabs: get().tabs.map((t) => (t.id === tabId ? { ...t, modeId, entry: modeId } : t)) }); },
      patchValues(tabId, modeId, patch) {
        set({
          tabs: get().tabs.map((t) => {
            if (t.id !== tabId) return t;
            const cur = t.values[modeId] ?? { input: {}, opt: {} };
            return { ...t, values: { ...t.values, [modeId]: { input: { ...cur.input, ...patch.input }, opt: { ...cur.opt, ...patch.opt } } } };
          }),
        });
      },
      resetValues(tabId, modeId) {
        set({ tabs: get().tabs.map((t) => (t.id === tabId ? { ...t, values: { ...t.values, [modeId]: { input: {}, opt: {} } } } : t)) });
      },
      toggleFavorite(slug) {
        const { favorites } = get();
        set({ favorites: favorites.includes(slug) ? favorites.filter((f) => f !== slug) : [...favorites, slug] });
      },
      set(patch) { set(patch as State); },
      toggleExpanded(cat) {
        const { expanded } = get();
        set({ expanded: expanded.includes(cat) ? expanded.filter((c) => c !== cat) : [...expanded, cat] });
      },
      pickTheme(choice) {
        const t = themeDef(choice);
        set({ appTheme: choice, ...(t ? (t.dark ? { darkTheme: t.id } : { lightTheme: t.id }) : {}) });
        get().applyTheme();
      },
      toggleTheme() { const s = get(); s.pickTheme(s.theme === 'dark' ? s.lightTheme : s.darkTheme); },
      applyTheme() { set(resolved(get())); },
      saveEnvs(envs, activeEnvId) { set({ envs, activeEnvId }); },
      saveUserTools(list) { set({ userTools: list }); },
    }),
    {
      name: STORE_NAME,
      version: 1,
      storage: safeStorage,
      partialize: (s) => ({
        tabs: s.tabs.map((t) => ({ ...t, values: trimValues(t.values) })), activeTabId: s.activeTabId,
        // Secret variables are saved without their values when those are kept in a secure store (state/secrets.ts).
        favorites: s.favorites, recents: s.recents, envs: forStorage(s.envs), activeEnvId: s.activeEnvId,
        theme: s.theme, activeTheme: s.activeTheme, appTheme: s.appTheme, darkTheme: s.darkTheme, lightTheme: s.lightTheme,
        focus: s.focus, focusAsked: s.focusAsked, treeFocus: s.treeFocus,
        groupBy: s.groupBy, myTeam: s.myTeam, myIndustry: s.myIndustry, teamAsked: s.teamAsked, editionFunction: s.editionFunction,
        pane: s.pane, sidebarOpen: s.sidebarOpen, expanded: s.expanded, userTools: s.userTools, toolClick: s.toolClick,
        // Kept so a tool's editor tab (VS Code) opens the builder on the tool Settings asked for.
        editingUserTool: s.editingUserTool, access: s.access,
      }) as unknown as State,
      merge: (persisted, current) => {
        const p = (persisted && typeof persisted === 'object' ? persisted : {}) as Partial<State>;
        const tabs = Array.isArray(p.tabs) ? p.tabs.filter((t) => t && typeof t.toolId === 'string' && t.values).map(movedTab).map((t) => keepSecretOptions(t, current.tabs)) : [];
        // Themes: before there were more, `theme` was the choice ('dark' or 'light').
        const appTheme: ThemeChoice = isThemeChoice(p.appTheme) ? p.appTheme : p.theme === 'light' ? 'light' : 'dark';
        const darkTheme = themeDef(p.darkTheme)?.dark ? p.darkTheme! : 'dark';
        const lightTheme = themeDef(p.lightTheme) && !themeDef(p.lightTheme)!.dark ? p.lightTheme! : 'light';
        const picked = themeDef(appTheme);
        const look = { appTheme, darkTheme: picked?.dark ? picked.id : darkTheme, lightTheme: picked && !picked.dark ? picked.id : lightTheme };
        return {
          ...current, ...p, tabs, ...look, ...resolved(look),
          focus: cleanFocus(p.focus), focusAsked: p.focusAsked === true, treeFocus: p.treeFocus === true,
          groupBy: cleanGroupBy(p.groupBy), myTeam: cleanTeam(p.myTeam), myIndustry: cleanIndustry(p.myIndustry),
          // Fresh profile (nothing saved): ask. Saved by an older version (data, no answer): never ask.
          teamAsked: typeof p.teamAsked === 'boolean' ? p.teamAsked || !!cleanTeam(p.myTeam) : Object.keys(p).length > 0,
          editionFunction: typeof p.editionFunction === 'string' ? p.editionFunction : '',
          activeTabId: tabs.some((t) => t.id === p.activeTabId) ? p.activeTabId! : tabs[0]?.id ?? null,
          favorites: Array.isArray(p.favorites) ? p.favorites : [],
          recents: Array.isArray(p.recents) ? p.recents : [],
          envs: Array.isArray(p.envs) && p.envs.length ? withSecretValues(p.envs) : current.envs,
          expanded: Array.isArray(p.expanded) ? p.expanded : current.expanded,
          toolClick: p.toolClick === 'reuse' ? 'reuse' : 'new',
          userTools: Array.isArray(p.userTools) ? p.userTools : [],
          editingUserTool: typeof p.editingUserTool === 'string' ? p.editingUserTool : null,
          access: cleanAccess(p.access),
          // Taking state from another window never opens the lock here.
          accessUnlocked: current.accessUnlocked && JSON.stringify(cleanAccess(p.access).lock) === JSON.stringify(current.access.lock),
        };
      },
    },
  ),
);

/**
 * A tab of a screen that was merged into another one (its id is now an alias, such as the HTTP
 * Client's 'api-client' in the API Client) opens the screen that took it over. A function
 * declaration, hoisted like systemDark: hydration runs while the store is created.
 */
export function movedTab(t: Tab): Tab {
  let e: ReturnType<typeof findEntry>;
  try { e = findEntry(t.toolId); } catch { return t; }
  if (!e) return t;
  if (e.tool.id === t.toolId) return foldedMode(t, e.tool);
  // A screen whose modes moved into another one keeps its mode and what was typed (values are kept per mode id).
  const mode = e.tool.modes?.find((m) => m.id === t.modeId);
  if (mode) return { ...t, toolId: e.tool.id, modeId: mode.id };
  // Its mode was folded into one there (an alias with presets): open that with what was typed.
  const folded = t.modeId ? safeFind(t.modeId) : undefined;
  if (folded?.mode && folded.tool.id === e.tool.id) return foldedMode({ ...t, toolId: e.tool.id }, e.tool);
  if (e.mode) return { ...t, toolId: e.tool.id, modeId: e.mode.id, entry: t.toolId, values: withPreset(moveValues(t.values, t.modeId, e.mode.id, e), e, true) };
  // Otherwise open the screen that took it over, at the mode's alias when the mode has one there.
  const lands = (slug?: string) => !!slug && slug !== t.toolId && safeFind(slug)?.tool.id === e.tool.id;
  const entry = lands(t.entry) ? t.entry : lands(t.modeId) ? t.modeId : t.toolId;
  return { ...t, toolId: e.tool.id, modeId: e.tool.modes?.[0]?.id, entry, values: {} };
}
function safeFind(slug: string) { try { return findEntry(slug); } catch { return undefined; } }

/** A tab on a mode that was folded into another mode of its screen (now an alias with presets) moves onto that mode. */
function foldedMode(t: Tab, tool: Tool): Tab {
  if (!t.modeId || !tool.modes?.length || tool.modes.some((m) => m.id === t.modeId)) return t;
  const e = safeFind(t.modeId);
  if (!e?.mode || e.tool.id !== tool.id) return { ...t, modeId: tool.modes[0].id };
  return { ...t, modeId: e.mode.id, entry: t.modeId, values: withPreset(moveValues(t.values, t.modeId, e.mode.id, e), e, true) };
}

/** What was typed in a mode, kept under the mode that took it over (unless that has its own already). */
function moveValues(values: Record<string, ModeValues>, from: string | undefined, to: string, e: Entry): Record<string, ModeValues> {
  if (!from || from === to || !values?.[from]) return values ?? {};
  const { [from]: was, ...rest } = values;
  return rest[to] ? rest : { ...rest, [to]: { ...was, opt: renameOld(was.opt, e) } };
}

/** The values of a tab opened on an entry with preset options (an alias of a folded mode): the presets go into its mode. */
function withPreset(values: Record<string, ModeValues>, e: Pick<Entry, 'mode' | 'opt'>, keep = false): Record<string, ModeValues> {
  if (!e.opt || !e.mode) return values;
  const cur = values[e.mode.id] ?? { input: {}, opt: {} };
  // Opening the entry sets its presets; a saved tab restored onto it (`keep`) keeps what it had chosen.
  return { ...values, [e.mode.id]: { ...cur, opt: keep ? { ...e.opt, ...cur.opt } : { ...cur.opt, ...e.opt } } };
}

/**
 * A studio tab switched to another place: the same screen changes mode; another screen takes the tab,
 * and the one on show is kept under `others` (its mode, entry, section and state key) for coming back.
 * A function declaration: used by the store as it is created.
 */
function switchTo(t: Tab, e: Entry, slug: string, studio: string, section: string, via?: string): Tab {
  const extra = via ? { via } : {};
  if (t.toolId === e.tool.id) return { ...t, ...extra, studio, section, modeId: e.mode?.id ?? t.modeId, entry: slug, values: withPreset(t.values, e) };
  const others = { ...(t.others ?? {}) };
  others[t.toolId] = { modeId: t.modeId, entry: t.entry, key: t.key ?? t.id, section: t.section };
  const back = others[e.tool.id];
  delete others[e.tool.id];
  return { ...t, ...extra, studio, section, toolId: e.tool.id, modeId: e.mode?.id ?? back?.modeId ?? e.tool.modes?.[0]?.id, entry: slug, values: withPreset(t.values, e),
    key: back?.key ?? `${t.id}~${Math.random().toString(36).slice(2, 8)}`, others };
}

/** The screen a slug belongs to (a function declaration: used while the store is created). */
function toolIdOf(slug: string): string {
  try { return findEntry(slug)?.tool.id ?? slug; } catch { return slug; }
}

/** A function declaration (hoisted): hydration runs while the store is created, before later consts exist. */
function systemDark(): boolean { try { return !window.matchMedia || window.matchMedia('(prefers-color-scheme: dark)').matches; } catch { return true; } }
/** The theme on screen for a choice. */
function resolved(s: Pick<State, 'appTheme' | 'darkTheme' | 'lightTheme'>): Pick<State, 'theme' | 'activeTheme'> {
  const t = resolveTheme(s.appTheme, s, systemDark());
  return { theme: t.dark ? 'dark' : 'light', activeTheme: t.id };
}

/** Monaco theme name for the theme on screen. */
export const useMonacoTheme = () => useStore((s) => monacoTheme(s.activeTheme));

/** Text options whose name says they hold a credential, when the tool did not mark them itself. */
const SECRET_OPTION = /^(?:key|secret|token|password|passphrase|pass|pin|api[-_]?key|private[-_]?key|client[-_]?secret|access[-_]?token|auth[-_]?token)$|(?:secret|password|passphrase|token|api[-_]?key|private[-_]?key)$/i;

/**
 * The text options of a mode that hold keys, passwords or tokens: marked `secret: true`, or named
 * like one. Their values stay in memory with the tab and are not saved (nor mirrored to the engine's
 * database or other windows). A function declaration: used while the store is created.
 */
export function secretOptionIds(modeId: string): Set<string> {
  let mode: Mode | undefined;
  try {
    const e = findEntry(modeId);
    mode = e?.mode ?? e?.tool.modes?.find((m) => m.id === modeId) ?? (e?.tool.modes?.length === 1 ? e.tool.modes[0] : undefined);
  } catch { /* registry not ready */ }
  const out = new Set<string>();
  for (const o of mode?.options ?? []) if (o.kind === 'text' && o.secret !== false && (o.secret || SECRET_OPTION.test(o.id))) out.add(o.id);
  return out;
}

/** Saved tabs have no secret option values: keep the ones this window holds in memory (state from another window). */
function keepSecretOptions(t: Tab, live: Tab[]): Tab {
  const cur = live.find((x) => x.id === t.id);
  if (!cur) return t;
  let values = t.values;
  for (const [modeId, v] of Object.entries(cur.values)) {
    const secret = [...secretOptionIds(modeId)].filter((id) => v.opt?.[id] !== undefined);
    if (!secret.length || !values[modeId]) continue;
    values = { ...values, [modeId]: { ...values[modeId], opt: { ...values[modeId].opt, ...Object.fromEntries(secret.map((id) => [id, v.opt[id]])) } } };
  }
  return values === t.values ? t : { ...t, values };
}

/** Do not persist very large inputs (they would blow the storage quota), nor secret option values. */
function trimValues(values: Record<string, ModeValues>): Record<string, ModeValues> {
  const out: Record<string, ModeValues> = {};
  for (const [k, v] of Object.entries(values)) {
    const input: Record<string, string> = {};
    for (const [ik, iv] of Object.entries(v.input ?? {})) input[ik] = typeof iv === 'string' && iv.length > 200_000 ? '' : iv;
    const secret = secretOptionIds(k);
    const opt = secret.size ? Object.fromEntries(Object.entries(v.opt ?? {}).filter(([ok]) => !secret.has(ok))) : v.opt ?? {};
    out[k] = { input, opt };
  }
  return out;
}

export const activeVars = (s: Pick<State, 'envs' | 'activeEnvId'>) => s.envs.find((e) => e.id === s.activeEnvId)?.vars ?? [];

/** Files chosen in a tab. Kept in memory only. */
const fileBag = new Map<string, Record<string, File[]>>();
const listeners = new Set<() => void>();
export const tabFiles = {
  get: (key: string): Record<string, File[]> => fileBag.get(key) ?? EMPTY,
  set(key: string, inputId: string, files: File[]) {
    fileBag.set(key, { ...(fileBag.get(key) ?? {}), [inputId]: files });
    listeners.forEach((l) => l());
  },
  clear(key: string) { fileBag.delete(key); listeners.forEach((l) => l()); },
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
};
const EMPTY: Record<string, File[]> = {};

// "Open in a full window" opens the tool on screen (platform/files.ts cannot import this store: it is in the first download).
setActiveToolLookup(() => { const { tabs, activeTabId } = useStore.getState(); const t = tabs.find((x) => x.id === activeTabId); return t ? (t.entry ?? t.toolId) : undefined; });
