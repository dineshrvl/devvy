/**
 * Saved state for an app that shows one tool in an editor tab (the VS Code extension's tool tabs and
 * document editors, platform/host.ts).
 *
 * The app keeps everything in one saved object (state/store.ts): favourites, environments, theme and
 * so on, which every Devvy window shares through the engine's database (platform/persist.ts), and the
 * open tabs. A tool tab has a single tab of its own: if it saved that over the shared object, each
 * tool tab would replace the full app's tabs (and the desktop app's) with its one tool. So its tab
 * goes in a key of its own, which is not shared (`devvy:panel:`), or only in memory for a document
 * editor, and the shared object keeps the tabs it had.
 */
import type { StateStorage } from 'zustand/middleware';

/** The key a tool tab keeps its own tab under; a second tab of the same tool (`instance`) has its own. */
export const panelTabsKey = (tool: string, instance = '') => `devvy:panel:tabs:${tool}${instance ? `~${instance}` : ''}`;

interface Persisted { state?: Record<string, unknown>; version?: number }
const parse = (v: string | null): Persisted | null => {
  if (!v) return null;
  try { const p = JSON.parse(v); return p && typeof p === 'object' ? p : null; } catch { return null; }
};

/**
 * Storage for the store in a single-tool view. `ownKey`: where this tab's tabs are kept, or null to
 * keep them in memory only.
 */
export function splitStorage(base: StateStorage, ownKey: string | null): StateStorage {
  let memory: string | null = null;
  const readOwn = () => (ownKey ? (base.getItem(ownKey) as string | null) : memory);
  const writeOwn = (v: string) => { if (ownKey) void base.setItem(ownKey, v); else memory = v; };
  return {
    getItem(name) {
      const shared = parse(base.getItem(name) as string | null);
      const own = parse(readOwn()) as { tabs?: unknown; activeTabId?: unknown } | null;
      if (!shared && !own) return null;
      const out: Persisted = shared ?? { state: {}, version: 1 };
      out.state = { ...(out.state ?? {}), tabs: Array.isArray(own?.tabs) ? own!.tabs : [], activeTabId: own?.activeTabId ?? null };
      return JSON.stringify(out);
    },
    setItem(name, value) {
      const next = parse(value);
      if (!next?.state) return;
      writeOwn(JSON.stringify({ tabs: next.state.tabs ?? [], activeTabId: next.state.activeTabId ?? null }));
      // The shared object with its own tabs kept. Written only when something else changed, so
      // typing in this tool does not send the shared object to the database on every key.
      const before = base.getItem(name) as string | null;
      const shared = parse(before);
      const merged = JSON.stringify({ ...next, state: { ...next.state, tabs: shared?.state?.tabs ?? [], activeTabId: shared?.state?.activeTabId ?? null } });
      if (merged !== before) void base.setItem(name, merged);
    },
    removeItem() {
      if (ownKey) void base.removeItem(ownKey); else memory = null;
    },
  };
}

// ---- keeping open editor tabs in step ----
//
// Each editor tab is a page of its own with its own copy of the saved state. When one changes what
// they all share (an environment's variables, favourites, the theme), the extension passes the new
// state to the others (platform/hostApp.ts), which take everything but their own tabs.

/** What every window shares: the saved state without its tabs. */
export function sharedPart(value: string | null): string | null {
  const p = parse(value);
  if (!p?.state) return null;
  const { tabs: _tabs, activeTabId: _active, ...rest } = p.state;
  return JSON.stringify(rest);
}

/**
 * Storage that calls `onShared` when the shared part of what it writes changes. `seen` notes a value
 * that came from another tab, so it is not sent back.
 */
export function notifyingStorage(base: StateStorage, onShared: (name: string, value: string) => void) {
  const last = new Map<string, string | null>();
  const storage: StateStorage = {
    getItem(name) {
      const v = base.getItem(name) as string | null;
      if (!last.has(name)) last.set(name, sharedPart(v));
      return v;
    },
    setItem(name, value) {
      void base.setItem(name, value);
      const part = sharedPart(value);
      if (part === null || part === last.get(name)) return;
      last.set(name, part);
      onShared(name, value);
    },
    removeItem: (name) => base.removeItem(name),
  };
  return { storage, seen: (name: string, value: string) => { last.set(name, sharedPart(value)); } };
}

/** The saved state with the shared part from another tab and this tab's own tabs (null: not a saved state). */
export function withShared(local: string | null, incoming: string): string | null {
  const inc = parse(incoming);
  if (!inc?.state) return null;
  const mine = parse(local);
  return JSON.stringify({ ...inc, state: { ...inc.state, tabs: mine?.state?.tabs ?? [], activeTabId: mine?.state?.activeTabId ?? null } });
}
