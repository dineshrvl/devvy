/**
 * The state of a tool screen of its own (`Tool.view`), as its tab can save it to a collection or hand
 * it to a copy of the tab. Such a screen keeps its state in its own components, out of reach of the
 * shell, so it publishes what is worth keeping here and starts from what it is given here, the way the
 * v1 screens do through legacy/tabState.
 *
 * A screen takes part by setting `savesState: true` on its tool (core/types.ts) and calling:
 * - `useScreenState(tabId, state)` on every render with the state to save (plain JSON);
 * - `screenStart(tabId)` when it mounts, to start from a saved item (or a duplicated tab) instead of
 *   its usual start. The screen checks the shape itself: a saved item may come from an older version.
 *
 * Secrets (passwords, tokens, keys) go under `__secret` in the state. They stay in memory with the tab
 * and are left out of everything that leaves it, as with v1 screens and secret options of the workbench.
 */
import { useEffect } from 'react';
import { stateKeys, useStore } from './store';

export type ScreenState = Record<string, unknown>;
export const SCREEN_SECRET_KEY = '__secret';

const isObj = (v: unknown): v is ScreenState => !!v && typeof v === 'object' && !Array.isArray(v);

/** The state without its secrets: what may be saved or copied. */
export function withoutScreenSecrets(state: ScreenState): ScreenState {
  if (!(SCREEN_SECRET_KEY in state)) return structuredClone(state);
  const { [SCREEN_SECRET_KEY]: _dropped, ...rest } = state;
  return structuredClone(rest);
}

/** What each open tab's screen published last, secrets included (memory only). */
const live = new Map<string, ScreenState>();
/** The state a tab's screen starts from (a saved item it was opened for, or the tab it is a copy of). */
const seeds = new Map<string, ScreenState>();

let sweeping = false;
/** Forget the state of tabs that were closed. */
function sweep() {
  if (sweeping) return;
  sweeping = true;
  useStore.subscribe((s, prev) => {
    if (s.tabs === prev.tabs) return;
    const open = new Set(s.tabs.flatMap(stateKeys));
    for (const m of [live, seeds]) for (const id of [...m.keys()]) if (!open.has(id)) m.delete(id);
  });
}

export function publishScreenState(tabId: string, state: ScreenState): void {
  sweep();
  live.set(tabId, state);
}

/** What the tab's screen holds now, without secrets: what saving the tab stores. Undefined when it published nothing. */
export function currentScreenState(tabId: string): ScreenState | undefined {
  const s = live.get(tabId) ?? seeds.get(tabId);
  return s ? withoutScreenSecrets(s) : undefined;
}

/** Give a tab's screen its starting state before it mounts. */
export function seedScreenState(tabId: string, state: unknown): void {
  if (!isObj(state)) return;
  sweep();
  seeds.set(tabId, structuredClone(state));
}

/** The state a screen mounting in this tab starts from: what the tab was seeded with. Undefined: start as usual. */
export function screenStart(tabId: string): ScreenState | undefined {
  return live.get(tabId) ?? seeds.get(tabId);
}

/** Publish the screen's state for its tab whenever it changes. */
export function useScreenState(tabId: string, state: ScreenState): void {
  useEffect(() => { publishScreenState(tabId, state); });
  // A screen that goes away takes its state with it (the state it started from was used).
  useEffect(() => () => { live.delete(tabId); seeds.delete(tabId); }, [tabId]);
}

/** For tests. */
export function resetScreenStates() { live.clear(); seeds.clear(); }
