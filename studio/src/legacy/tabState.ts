/**
 * Per-tab state of carried-over devvy v1 tools. Kept apart from the Adapter so the shell
 * (Collections pane) can read and seed it without loading the legacy tool code.
 */
import { stateKeys, useStore } from '~/state/store';

/** The tab object a devvy v1 tool works with. */
export interface LegacyTab {
  tabId: string;
  /** v1 tool id */
  id: string;
  name: string;
  data: Record<string, any>;
  customName?: string | null;
  savedItemId?: string;
  collectionId?: string;
  folderId?: string | null;
  [key: string]: any;
}

const PREFIX = 'devvy:legacy:';

/**
 * Secrets (passwords, tokens, keys) live under `data.__secret`. They stay in memory for as
 * long as the tab is open and are left out of everything that leaves it: localStorage and
 * items saved to a collection. The user can opt in per tab with `data.__keepSecrets`, which
 * stores them on this device in plain text (the screen says so next to the switch).
 */
export const SECRET_KEY = '__secret';
export const KEEP_SECRETS_KEY = '__keepSecrets';

/** The tab as it may be stored or shared: without secrets, unless the user opted in. */
export function withoutSecrets(tab: LegacyTab): LegacyTab {
  const data = tab.data;
  if (!data || typeof data !== 'object' || !(SECRET_KEY in data) || data[KEEP_SECRETS_KEY] === true) return tab;
  const { [SECRET_KEY]: _dropped, ...rest } = data;
  return { ...tab, data: rest };
}
/** Larger states are kept in memory only: they would not fit in localStorage with everything else. */
const MAX_STORED_CHARS = 3_000_000;
export const legacyKey = (tabId: string) => `${PREFIX}${tabId}`;

export function readLegacyTab(tabId: string): LegacyTab | null {
  try {
    const raw = localStorage.getItem(legacyKey(tabId));
    if (!raw) return null;
    const t = JSON.parse(raw);
    return t && typeof t === 'object' && !Array.isArray(t) ? (t as LegacyTab) : null;
  } catch { return null; }
}

/** Returns false when the state could not be stored (too large, quota, private mode). */
export function writeLegacyTab(tab: LegacyTab): boolean {
  try {
    const raw = JSON.stringify(withoutSecrets(tab));
    if (raw.length > MAX_STORED_CHARS) { localStorage.removeItem(legacyKey(tab.tabId)); return false; }
    localStorage.setItem(legacyKey(tab.tabId), raw);
    return true;
  } catch {
    try { localStorage.removeItem(legacyKey(tab.tabId)); } catch { /* ignore */ }
    return false;
  }
}

/** Latest in-memory state per open tab. */
const live = new Map<string, LegacyTab>();
export const setLiveLegacyTab = (tab: LegacyTab) => { live.set(tab.tabId, tab); };
/** What a tab's tool holds right now, secrets included. Only the Adapter may use this. */
export const liveLegacyTab = (tabId: string): LegacyTab | null => live.get(tabId) ?? readLegacyTab(tabId);
/**
 * What a tab's tool holds right now (falls back to what was last stored), without secrets.
 * This is what the shell saves to collections, so secrets never reach the backend.
 */
export const currentLegacyTab = (tabId: string): LegacyTab | null => {
  const t = liveLegacyTab(tabId);
  return t ? withoutSecrets(t) : null;
};

/** Give a tab its starting state before its tool mounts (used when opening a saved item). */
export function seedLegacyTab(tab: LegacyTab) {
  live.set(tab.tabId, tab);
  writeLegacyTab(tab);
}

// Forget the state of tabs that were closed.
let sweeping = false;
export function startLegacySweep() {
  if (sweeping) return;
  sweeping = true;
  const sweep = (open: Set<string>) => {
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.startsWith(PREFIX) && !open.has(k.slice(PREFIX.length))) localStorage.removeItem(k);
      }
    } catch { /* storage unavailable */ }
    for (const id of [...live.keys()]) if (!open.has(id)) live.delete(id);
  };
  sweep(new Set(useStore.getState().tabs.flatMap(stateKeys)));
  useStore.subscribe((s, prev) => { if (s.tabs !== prev.tabs) sweep(new Set(s.tabs.flatMap(stateKeys))); });
}
