/**
 * Settings → Engine: what the engine says about itself (GET /api/engine/status, backend/engine_routes.py)
 * and Start / Stop / Restart through whoever can do them:
 * - desktop app: its Tauri commands (src-tauri/src/engine.rs), which started the engine;
 * - VS Code: the extension, through the host bridge (`engine` request, extension/src/appHost.ts);
 * - the web app paired with an engine: the engine's own routes, which say who owns it when they refuse.
 * Free memory is the engine's own route everywhere.
 */
import { backendUrl } from './api';
import { isDesktop } from './files';
import { inHost, request } from './host';
import { localEngineActive } from './localEngine';
import { restartEngine } from './desktopEngine';

export type EngineApp = 'desktop' | 'vscode' | 'web';

export interface EngineStatus {
  version: string;
  pid: number;
  owner: string;
  owner_label?: string;
  watched: boolean;
  remote: boolean;
  uptime_s: number;
  idle_s?: number;
  memory: { engine: number; helpers: number; total: number };
  cpu?: { engine: number; helpers: number; total: number };
  helpers: { name: string; count: number; rss: number }[];
  open: Record<string, number>;
  temp: { path: string; bytes: number; files: number };
}

/** What the VS Code extension says about the engine this window uses. */
export interface HostEngineInfo { source: 'ours' | 'shared' | 'manual' | 'local' | null; owner: string | null; url: string | null; running: boolean; installed: boolean; ok?: boolean; message?: string }

export const engineApp = (): EngineApp => (isDesktop() ? 'desktop' : inHost() ? 'vscode' : 'web');

/** Whether this page has an engine to show: the desktop app, VS Code, or the web app paired with one. */
export const showsEngine = (): boolean => engineApp() !== 'web' || localEngineActive();

const isLocal = (url: string): boolean => { try { return ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname); } catch { return false; } };
export const backendIsLocal = (): boolean => isLocal(backendUrl());

async function engineFetch(path: string, method = 'GET'): Promise<Response> {
  return fetch(`${backendUrl()}/api/engine/${path}`, { method, headers: { 'X-Devvy-App': engineApp() }, signal: AbortSignal.timeout(8000) });
}

/** The engine's status; null when it does not answer, 'old' when it is older than the status API. */
export async function fetchStatus(): Promise<EngineStatus | null | 'old'> {
  try {
    const r = await engineFetch('status');
    if (r.status === 404) return 'old';
    if (!r.ok) return null;
    return await r.json() as EngineStatus;
  } catch { return null; }
}

/** The plain sentence of a refusal: {detail: "…"} or {detail: {code, detail: "…"}}. */
async function refusal(r: Response): Promise<string> {
  try {
    const j = await r.json() as { detail?: string | { detail?: string } };
    const d = j.detail;
    if (typeof d === 'string') return d;
    if (d && typeof d.detail === 'string') return d.detail;
  } catch { /* not json */ }
  return `The engine said ${r.status}.`;
}

export interface ActionResult { ok: boolean; message: string }

export async function hostInfo(): Promise<HostEngineInfo | null> {
  if (engineApp() !== 'vscode') return null;
  try { return await request<HostEngineInfo>('engine', { op: 'info' }); } catch { return null; }
}

async function desktopInvoke<T>(cmd: string): Promise<T> {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(cmd);
}

export async function stopEngine(): Promise<ActionResult> {
  const app = engineApp();
  if (app === 'vscode') {
    const r = await request<HostEngineInfo>('engine', { op: 'stop' });
    return { ok: !!r.ok, message: r.message ?? (r.ok ? 'The engine is stopped.' : 'The engine was not stopped.') };
  }
  if (app === 'desktop') {
    const st = await desktopInvoke<{ state: string; message?: string }>('engine_stop');
    return st.state === 'stopped' ? { ok: true, message: 'The engine is stopped. Start it here, or it starts with the app next time.' } : { ok: false, message: st.message ?? 'The engine was not stopped.' };
  }
  try {
    const r = await engineFetch('stop', 'POST');
    return r.ok ? { ok: true, message: 'The engine is stopping.' } : { ok: false, message: await refusal(r) };
  } catch { return { ok: false, message: 'The engine did not answer.' }; }
}

export async function restartEngineAnywhere(): Promise<ActionResult> {
  const app = engineApp();
  if (app === 'vscode') {
    const r = await request<HostEngineInfo>('engine', { op: 'restart' });
    return { ok: !!r.ok, message: r.ok ? 'The engine was restarted.' : 'The engine was not restarted.' };
  }
  if (app === 'desktop') {
    const st = await restartEngine();
    return st.state === 'running' || st.state === 'starting' ? { ok: true, message: 'The engine was restarted.' } : { ok: false, message: 'The engine could not be started. Details are in logs/engine.log in the app\'s data folder.' };
  }
  try {
    const r = await engineFetch('restart', 'POST');
    return r.ok ? { ok: true, message: 'The engine is restarting.' } : { ok: false, message: await refusal(r) };
  } catch { return { ok: false, message: 'The engine did not answer.' }; }
}

/** Start the engine where the host can (desktop app, VS Code). */
export async function startEngine(): Promise<ActionResult> {
  const app = engineApp();
  if (app === 'vscode') {
    const r = await request<HostEngineInfo>('engine', { op: 'start' });
    return { ok: !!r.ok, message: r.ok ? 'The engine is running.' : 'The engine was not started.' };
  }
  if (app === 'desktop') return restartEngineAnywhere();
  return { ok: false, message: 'A web page cannot start the engine. Open the Devvy desktop app or VS Code with the Devvy extension.' };
}

export async function freeMemory(): Promise<ActionResult & { freed?: number }> {
  try {
    const r = await engineFetch('free-memory', 'POST');
    if (!r.ok) return { ok: false, message: await refusal(r) };
    const j = await r.json() as { freed: string[]; before: number; after: number };
    const saved = Math.max(0, j.before - j.after);
    return { ok: true, freed: saved, message: j.freed.length ? `Released ${j.freed.join(', ')}.` : 'Nothing was held only for speed; the engine handed unused memory back.' };
  } catch { return { ok: false, message: 'The engine did not answer.' }; }
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '?';
  if (n < 1024 * 1024) return `${n > 0 ? Math.max(1, Math.round(n / 1024)) : 0} KB`;
  if (n < 1024 ** 3) return `${Math.round(n / (1024 * 1024))} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

export function formatUptime(s: number): string {
  if (s < 60) return `${Math.max(0, Math.floor(s))} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h} h ${m % 60} min` : `${Math.floor(h / 24)} d ${h % 24} h`;
}

const APP_NAME: Record<string, string> = { desktop: 'the Devvy desktop app', vscode: 'VS Code', web: 'the web app', manual: 'hand (devvy-engine)', remote: 'a server' };

/**
 * Who runs the engine, in a sentence, and what this page may do with it.
 * `mine`: this app started it (Stop and Restart go through the app). `shared`: another app did.
 */
export function ownership(st: EngineStatus, app: EngineApp, host: HostEngineInfo | null, local: boolean):
  { mine: boolean; shared: boolean; remote: boolean; text: string; canStop: boolean; canRestart: boolean } {
  if (!local || st.remote) {
    return { mine: false, shared: false, remote: true, canStop: false, canRestart: false,
      text: 'A backend on another computer. Start, stop and restart it where it runs.' };
  }
  const mine = app === 'vscode' ? host?.source === 'ours' : app === 'desktop' ? st.owner === 'desktop' : false;
  if (mine) {
    return { mine, shared: false, remote: false, canStop: true, canRestart: true,
      text: app === 'vscode' ? 'Started by this VS Code window. It stops when VS Code closes, or after a while with no Devvy tab open.' : 'Started by this app. It stops when the app quits.' };
  }
  const by = APP_NAME[st.owner] ?? 'another app';
  if (st.watched) {
    return { mine: false, shared: true, remote: false, canStop: false, canRestart: false,
      text: `Shared: started by ${by}. It stops when ${st.owner === 'vscode' ? 'that VS Code window closes' : 'that app quits'}; stop or restart it from there.` };
  }
  return { mine: false, shared: true, remote: false, canStop: true, canRestart: false,
    text: st.owner === 'manual' ? 'Started by hand (devvy-engine). Stop it here or where it was started.' : `Started by ${by}, which has closed. Stop it here; it starts again when a tool needs it.` };
}

/** Text for "Copy diagnostics" (desktop and web; VS Code has its own Diagnostics command). */
export function diagnosticsText(st: EngineStatus | null, appVersion: string): string {
  const lines = [`Devvy ${appVersion} (${engineApp()})`, `Backend: ${backendUrl()}`];
  if (!st) lines.push('Engine: not answering');
  else {
    lines.push(`Engine ${st.version}, pid ${st.pid}, started by ${st.owner}, up ${formatUptime(st.uptime_s)}`,
      `Memory: ${formatBytes(st.memory.total)} (engine ${formatBytes(st.memory.engine)}, helpers ${formatBytes(st.memory.helpers)})`);
    if (st.cpu) lines.push(`CPU: ${st.cpu.total}% (engine ${st.cpu.engine}%, helpers ${st.cpu.helpers}%)`);
    for (const h of st.helpers) lines.push(`  ${h.name} ×${h.count}: ${formatBytes(h.rss)}`);
    lines.push(`Open: ${Object.entries(st.open).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(', ') || 'nothing'}`,
      `Temp: ${formatBytes(st.temp.bytes)} in ${st.temp.files} files`);
  }
  return lines.join('\n');
}

/** VS Code's "Devvy: Diagnostics" (memory per process, workers, WebAssembly). */
export async function openHostDiagnostics(): Promise<void> {
  await request('engine', { op: 'diagnostics' });
}
