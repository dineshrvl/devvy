/**
 * The last errors each tool showed, for "Report an issue" (components/ReportIssueDialog.tsx).
 *
 * Kept in memory only, in a small ring (never saved, never sent), and redacted as they come in
 * (platform/report.ts redactForReport): paths, addresses, emails and tokens are already gone.
 *
 * What is noted: an error a tool shows with "Report this" (a failed run, the engine not running),
 * a tool that crashed while drawing, a toast error, and an uncaught error or rejected promise while
 * the tool is on screen.
 */
import { redactForReport } from './report';

export interface ToolErrorEntry { toolId: string; message: string; at: number }

/** How many errors are kept, across all tools. */
export const MAX_TOOL_ERRORS = 20;
const ring: ToolErrorEntry[] = [];
let onScreen: string | undefined;
const listeners = new Set<() => void>();

/** The tool the user looks at now (ToolFrame sets it for the active tab). */
export function setToolOnScreen(toolId: string | undefined): void { onScreen = toolId; }
export const toolOnScreen = (): string | undefined => onScreen;

const text = (e: unknown): string => {
  if (typeof e === 'string') return e;
  if (e instanceof Error) return e.message || e.name;
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message);
  try { return e === undefined || e === null ? '' : String(e); } catch { return ''; }
};

/** Note an error `toolId` (or the tool on screen) showed. The same error twice in a row is kept once. */
export function noteToolError(toolId: string | undefined, error: unknown): void {
  const id = toolId || onScreen;
  if (!id) return;
  const message = redactForReport(text(error));
  if (!message) return;
  const last = [...ring].reverse().find((x) => x.toolId === id);
  if (last?.message === message) { last.at = Date.now(); return; }
  ring.push({ toolId: id, message, at: Date.now() });
  while (ring.length > MAX_TOOL_ERRORS) ring.shift();
  listeners.forEach((l) => l());
}

/** The last error `toolId` showed, redacted, or undefined. */
export function lastToolError(toolId: string): ToolErrorEntry | undefined {
  for (let i = ring.length - 1; i >= 0; i--) if (ring[i].toolId === toolId) return ring[i];
  return undefined;
}

export function onToolErrors(l: () => void): () => void { listeners.add(l); return () => { listeners.delete(l); }; }

/** For tests. */
export function clearToolErrors(): void { ring.length = 0; onScreen = undefined; }

let installed = false;
/**
 * Note uncaught errors and toast errors for the tool on screen. Once per page. `toast` is sonner's
 * toast: its `error` is wrapped, so a tool that reports a failure with a toast is noted too.
 */
export function captureToolErrors(toast?: { error: (...a: any[]) => unknown }): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (e) => { if (e.error || e.message) noteToolError(undefined, e.error ?? e.message); });
  window.addEventListener('unhandledrejection', (e) => { if ((e.reason as Error)?.name !== 'AbortError') noteToolError(undefined, e.reason); });
  if (toast && typeof toast.error === 'function') {
    const orig = toast.error.bind(toast);
    toast.error = (msg: unknown, ...rest: unknown[]) => { if (typeof msg === 'string' || msg instanceof Error) noteToolError(undefined, msg); return orig(msg, ...rest); };
  }
}
