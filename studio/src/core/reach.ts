/**
 * Where a tool can run, in words people see (hosted app, status bar, website).
 *
 * Tools that need the backend are of two kinds, and both are free:
 *  - Heavy tools: heavy work (media, OCR, Office conversion, PDF compression, background removal).
 *    They run free on the user's own machine, in the desktop app or VS Code. The hosted web app
 *    cannot run them for free, so there it points to the desktop app.
 *  - Desktop-only tools: they work with things on the user's computer or the user's own accounts
 *    (Docker, a shell, local cloud credentials). They are free in the desktop app and VS Code and
 *    can never run on a public web page or a shared server.
 */
import type { Mode, Tool } from './types';

export const DESKTOP_ONLY: ReadonlySet<string> = new Set(['cloud-files', 'google-sheets', 'docker-ui', 's3-visualizer', 'shell-executor', 'network-diagnostics']);

/** True when this tool, or this mode of it, needs the backend. */
export function needsBackend(tool: Tool, mode?: Mode): boolean {
  return !!tool.needsBackend || mode?.runsOn === 'backend';
}

/** True for tools that only make sense next to the user's own computer. */
export const desktopOnly = (tool: Pick<Tool, 'id'>): boolean => DESKTOP_ONLY.has(tool.id);

export type Reach = 'browser' | 'heavy' | 'desktop';
export function reachOf(tool: Tool, mode?: Mode): Reach {
  if (!needsBackend(tool, mode)) return 'browser';
  return desktopOnly(tool) ? 'desktop' : 'heavy';
}
