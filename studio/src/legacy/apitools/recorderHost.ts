/**
 * Where the UI Recorder runs, and how it opens pages it cannot watch in its frame:
 *  - desktop app: a recorder window of the app's own (src-tauri/src/recorder.rs) that runs the
 *    recorder on every page load and sends the steps back through one command;
 *  - VS Code and JetBrains: the editor opens the page in the user's browser (their webviews open no windows);
 *  - web app: a browser window (window.open), with the snippet pasted into its console.
 * And Playwright's own recorder, started by the local engine (backend/studio/codegen_routes.py).
 */
import { hostConfig, openExternal } from '~/platform/host';
import { isMobile } from '~/platform/surface';
import { api } from '~/platform/api';
import { recorderWindowScript, STEP_TYPES, type Step } from './recorder';

export type RecorderHost = 'desktop' | 'vscode' | 'jetbrains' | 'web';

export function recorderHost(): RecorderHost {
  const h = hostConfig();
  if (h) return h.kind === 'jetbrains' ? 'jetbrains' : 'vscode';
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window && !isMobile()) return 'desktop';
  return 'web';
}

/** The address as an http or https URL, or an error saying why not. */
export function checkRecordUrl(raw: string): { url: string } | { error: string } {
  const s = String(raw ?? '').trim();
  if (!s) return { error: 'Give the address of the page to record.' };
  let u: URL;
  try { u = new URL(s); } catch { return { error: `${s} is not a web address.` }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { error: 'Only http and https pages can be recorded.' };
  if (!u.hostname) return { error: `${s} has no host.` };
  if (u.username || u.password) return { error: 'Leave the user name and password out of the address; sign in on the page instead.' };
  return { url: u.href };
}

/* ------------------------------------- desktop app ------------------------------------- */

async function invoke<T>(cmd: string, args: Record<string, unknown>): Promise<T> {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(cmd, args);
}

/** Open the page in a recorder window. Answers the window's label. */
export async function openRecorderWindow(url: string): Promise<string> {
  return invoke<string>('recorder_open', { url, script: recorderWindowScript() });
}
export async function closeRecorderWindow(label: string): Promise<void> {
  await invoke('recorder_close', { label });
}

export type RecorderMessage =
  | { label: string; kind: 'step'; step: Step }
  | { label: string; kind: 'pause'; paused: boolean }
  | { label: string; kind: 'stop' }
  | { label: string; kind: 'closed' };

/** A step as a recorded page sent it, checked: the page is someone else's, so nothing else is let through. */
export function cleanStep(raw: unknown): Step | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!STEP_TYPES.includes(r.type as Step['type'])) return null;
  const str = (v: unknown, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : undefined);
  const step: Step = { type: r.type as Step['type'], at: typeof r.at === 'number' && Number.isFinite(r.at) ? r.at : Date.now() };
  const url = str(r.url, 4000); if (url !== undefined) step.url = url;
  const value = str(r.value, 10000); if (value !== undefined) step.value = value;
  const key = str(r.key, 40); if (key !== undefined) step.key = key;
  if (r.locator && typeof r.locator === 'object') {
    const l = r.locator as Record<string, unknown>;
    const loc: Record<string, string> = { tag: str(l.tag, 40) ?? '', css: str(l.css, 1000) ?? '' };
    for (const k of ['testId', 'testIdAttr', 'id', 'role', 'name', 'label', 'placeholder', 'text']) { const v = str(l[k], 500); if (v) loc[k] = v; }
    step.locator = loc as unknown as Step['locator'];
  }
  if (step.type !== 'navigate' && step.type !== 'url' && !step.locator) return null;
  return step;
}

/** Listen to every recorder window. Answers a function that stops listening. */
export async function listenRecorderWindows(on: (m: RecorderMessage) => void): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event');
  const offEvent = await listen<{ label: string; event: Record<string, unknown> }>('recorder://event', (e) => {
    const { label, event } = e.payload ?? ({} as never);
    if (typeof label !== 'string' || !event) return;
    if (event.kind === 'step') { const step = cleanStep(event.step); if (step) on({ label, kind: 'step', step }); }
    else if (event.kind === 'pause') on({ label, kind: 'pause', paused: !!event.paused });
    else if (event.kind === 'stop') on({ label, kind: 'stop' });
  });
  const offClosed = await listen<string>('recorder://closed', (e) => { if (typeof e.payload === 'string') on({ label: e.payload, kind: 'closed' }); });
  return () => { offEvent(); offClosed(); };
}

/* ----------------------------------- editors and web ----------------------------------- */

/**
 * Open the page outside the app: the user's browser from an editor, a browser window on the web.
 * Answers the window on the web (steps come from it by postMessage), null elsewhere, or throws when
 * the browser blocked the window.
 */
export async function openPageOutside(url: string): Promise<Window | null> {
  const host = recorderHost();
  if (host === 'vscode' || host === 'jetbrains') { await openExternal(url); return null; }
  const w = window.open(url, 'devvy-recorder', 'width=1200,height=800');
  if (!w) throw new Error('The browser blocked the new window. Allow pop-ups for this app, then try again.');
  return w;
}

/** Steps pasted back from a page's console (copy(JSON.stringify(__devvySteps))). */
export function parsePastedSteps(text: string): Step[] {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Error('That is not the JSON the snippet copies.'); }
  if (!Array.isArray(data)) throw new Error('Expected a list of steps.');
  return data.map(cleanStep).filter((s): s is Step => !!s);
}

/* ----------------------------------- Playwright codegen ----------------------------------- */

export interface CodegenStatus { state: 'running' | 'done' | 'failed'; script: string; error: string; hint: string }

/** Whether the engine can start Playwright's recorder: null when there is no engine (or it is too old). */
export async function codegenCheck(signal?: AbortSignal): Promise<{ node: boolean; hint: string } | null> {
  try { return await api.json('GET', '/studio/exec/codegen/check', undefined, signal); } catch { return null; }
}
export async function codegenStart(url: string): Promise<string> {
  const r = await api.json<{ id: string }>('POST', '/studio/exec/codegen', { url });
  return r.id;
}
export const codegenStatus = (id: string) => api.json<CodegenStatus>('GET', `/studio/exec/codegen/${encodeURIComponent(id)}`);
export const codegenStop = (id: string) => api.json<CodegenStatus>('POST', `/studio/exec/codegen/${encodeURIComponent(id)}/stop`);
