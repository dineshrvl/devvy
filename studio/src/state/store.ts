import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { findEntry } from '~/core/registry';
import type { OptValues } from '~/core/types';
import type { Environment } from '~/core/variables';

export interface ModeValues { input: Record<string, string>; opt: OptValues }
export interface Tab {
  id: string;
  toolId: string;
  modeId?: string;
  /** slug the tab was opened from (mode or alias) */
  entry?: string;
  title?: string;
  /** values per mode id */
  values: Record<string, ModeValues>;
}
export type Pane = 'tools' | 'favorites' | 'recent' | 'collections' | 'variables' | 'my-tools' | 'workflows';
export type Theme = 'dark' | 'light';

export interface UserToolDef {
  id: string; name: string; description: string;
  inputLanguage: string; outputLanguage: string;
  options: { id: string; label: string; kind: 'text' | 'number' | 'toggle'; default?: string }[];
  code: string;
  /** Permissions the owner granted on this device. Never exported. */
  allowSecrets?: boolean;
  allowNetwork?: boolean;
}

interface State {
  tabs: Tab[];
  activeTabId: string | null;
  favorites: string[];
  recents: string[];
  envs: Environment[];
  activeEnvId: string | null;
  theme: Theme;
  pane: Pane;
  sidebarOpen: boolean;
  expanded: string[];
  userTools: UserToolDef[];
  /** What clicking a tool in the side panel does: open a new tab (default) or go to its open tab. Ctrl/Cmd-click does the other. */
  toolClick: 'new' | 'reuse';
  // not persisted
  backendUp: boolean | null;
  paletteOpen: boolean;
  settingsOpen: boolean;
  fullscreen: boolean;
  editingUserTool: string | null;

  openEntry(slug: string, opts?: { newTab?: boolean }): void;
  closeTab(id: string): void;
  closeOthers(id: string): void;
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
  saveEnvs(envs: Environment[], activeEnvId: string | null): void;
  saveUserTools(list: UserToolDef[]): void;
}

const uid = () => Math.random().toString(36).slice(2, 10);

/** localStorage that never throws: a corrupt or unavailable store falls back to defaults. */
const safeStorage = createJSONStorage(() => ({
  getItem: (k) => { try { const v = localStorage.getItem(k); if (v) JSON.parse(v); return v; } catch { return null; } },
  setItem: (k, v) => { try { localStorage.setItem(k, v); } catch { /* quota or private mode */ } },
  removeItem: (k) => { try { localStorage.removeItem(k); } catch { /* ignore */ } },
}));

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      tabs: [], activeTabId: null, favorites: [], recents: [],
      envs: [{ id: 'default', name: 'Default', vars: [] }], activeEnvId: 'default',
      theme: 'dark', pane: 'tools', sidebarOpen: true, expanded: ['developer'], userTools: [], toolClick: 'new',
      backendUp: null, paletteOpen: false, settingsOpen: false, fullscreen: false, editingUserTool: null,

      openEntry(slug, opts) {
        const e = findEntry(slug);
        if (!e) return;
        // Visit counting on the hosted web app only (s.js is loaded there alone; see main.tsx).
        (window as unknown as { devvyTrack?: (ev: string, p?: Record<string, string>) => void }).devvyTrack?.('open-tool', { tool: e.tool.id });
        const { tabs, recents } = get();
        const nextRecents = [slug, ...recents.filter((r) => r !== slug)].slice(0, 30);
        const existing = !opts?.newTab && tabs.find((t) => t.toolId === e.tool.id);
        if (existing) {
          set({
            tabs: tabs.map((t) => (t.id === existing.id ? { ...t, modeId: e.mode?.id ?? t.modeId, entry: slug } : t)),
            activeTabId: existing.id, recents: nextRecents,
          });
          return;
        }
        const tab: Tab = { id: uid(), toolId: e.tool.id, modeId: e.mode?.id ?? e.tool.modes?.[0]?.id, entry: slug, values: {} };
        set({ tabs: [...tabs, tab], activeTabId: tab.id, recents: nextRecents });
      },
      closeTab(id) {
        const { tabs, activeTabId } = get();
        const i = tabs.findIndex((t) => t.id === id);
        const next = tabs.filter((t) => t.id !== id);
        set({ tabs: next, activeTabId: activeTabId === id ? (next[i] ?? next[i - 1] ?? null)?.id ?? null : activeTabId });
      },
      closeOthers(id) { set({ tabs: get().tabs.filter((t) => t.id === id), activeTabId: id }); },
      activate(id) { set({ activeTabId: id }); },
      renameTab(id, title) { set({ tabs: get().tabs.map((t) => (t.id === id ? { ...t, title: title.trim() || undefined } : t)) }); },
      duplicateTab(id) {
        const { tabs } = get();
        const i = tabs.findIndex((t) => t.id === id);
        if (i < 0) return;
        const copy: Tab = { ...structuredClone(tabs[i]), id: uid() };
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
      saveEnvs(envs, activeEnvId) { set({ envs, activeEnvId }); },
      saveUserTools(list) { set({ userTools: list }); },
    }),
    {
      name: 'devvy-studio-v2',
      version: 1,
      storage: safeStorage,
      partialize: (s) => ({
        tabs: s.tabs.map((t) => ({ ...t, values: trimValues(t.values) })), activeTabId: s.activeTabId,
        favorites: s.favorites, recents: s.recents, envs: s.envs, activeEnvId: s.activeEnvId,
        theme: s.theme, pane: s.pane, sidebarOpen: s.sidebarOpen, expanded: s.expanded, userTools: s.userTools, toolClick: s.toolClick,
      }) as unknown as State,
      merge: (persisted, current) => {
        const p = (persisted && typeof persisted === 'object' ? persisted : {}) as Partial<State>;
        const tabs = Array.isArray(p.tabs) ? p.tabs.filter((t) => t && typeof t.toolId === 'string' && t.values) : [];
        return {
          ...current, ...p, tabs,
          activeTabId: tabs.some((t) => t.id === p.activeTabId) ? p.activeTabId! : tabs[0]?.id ?? null,
          favorites: Array.isArray(p.favorites) ? p.favorites : [],
          recents: Array.isArray(p.recents) ? p.recents : [],
          envs: Array.isArray(p.envs) && p.envs.length ? p.envs : current.envs,
          expanded: Array.isArray(p.expanded) ? p.expanded : current.expanded,
          toolClick: p.toolClick === 'reuse' ? 'reuse' : 'new',
          userTools: Array.isArray(p.userTools) ? p.userTools : [],
        };
      },
    },
  ),
);

/** Do not persist very large inputs: they would blow the storage quota. */
function trimValues(values: Record<string, ModeValues>): Record<string, ModeValues> {
  const out: Record<string, ModeValues> = {};
  for (const [k, v] of Object.entries(values)) {
    const input: Record<string, string> = {};
    for (const [ik, iv] of Object.entries(v.input ?? {})) input[ik] = typeof iv === 'string' && iv.length > 200_000 ? '' : iv;
    out[k] = { input, opt: v.opt ?? {} };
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
