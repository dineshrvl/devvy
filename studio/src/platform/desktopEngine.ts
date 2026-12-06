/**
 * The engine the desktop app starts for the user (src-tauri/src/engine.rs). The app hands the page
 * `window.__DEVVY_ENGINE__` before it loads; this module follows the engine after that (a new
 * address, or "ready now") and offers a restart. Outside the desktop app it does nothing.
 */
import { isDesktop } from './files';
import { setEngine } from './engine';
import { api } from './api';
import { useStore } from '~/state/store';

export interface EngineStatus {
  state: 'running' | 'starting' | 'stopped' | 'missing';
  url: string | null;
  version?: string;
  owner: string | null;
  restarts: number;
}

/** Sent by the desktop app when the engine moves or becomes ready. */
export const ENGINE_EVENT = 'devvy:engine';

async function invoke<T>(cmd: string): Promise<T> {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(cmd);
}

export async function engineStatus(): Promise<EngineStatus | null> {
  return isDesktop() ? invoke<EngineStatus>('engine_status') : null;
}

async function recheck(): Promise<boolean> {
  const up = await api.health();
  useStore.getState().set({ backendUp: up });
  return up;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Restart the engine and wait (up to 30 s) for it to answer. The status bar shows "checking" meanwhile. */
export async function restartEngine(): Promise<EngineStatus> {
  useStore.getState().set({ backendUp: null });
  let st: EngineStatus;
  try { st = await invoke<EngineStatus>('engine_restart'); } catch (e) { useStore.getState().set({ backendUp: false }); throw e; }
  if (st.state === 'running' || st.state === 'starting') {
    for (let i = 0; i < 30; i++) {
      if (await api.health()) break;
      await sleep(1000);
    }
  }
  await recheck();
  return st;
}

/** Follow the engine for the life of the page: a new address and key, or "it is ready now". */
export function followEngine(): void {
  if (!isDesktop()) return;
  // After a reload the initialization script may hold an engine that has since moved.
  void invoke<{ url: string; key: string } | null>('engine_connection').then((c) => {
    const now = (globalThis as { __DEVVY_ENGINE__?: { url?: string; key?: string } }).__DEVVY_ENGINE__;
    if (c?.url && (c.url !== now?.url || c.key !== now?.key)) { setEngine(c.url, c.key); void recheck(); }
  }).catch(() => undefined);
  void import('@tauri-apps/api/event')
    .then(({ listen }) => listen<{ url: string; key: string }>(ENGINE_EVENT, (e) => {
      if (e.payload?.url) setEngine(e.payload.url, e.payload.key);
      void recheck();
    }))
    .catch(() => { /* no event bridge: the regular health check still runs */ });
}
