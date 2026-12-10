/**
 * The Devvy tool registry and runner, without the app: studio/src/headless, built to
 * dist/core/devvy-core.cjs. Loaded on first use, not at activation, since it is several megabytes.
 */
import * as path from 'node:path';
import type { PlainOutput } from './protocol';

export interface TextMode {
  id: string; name: string; tool: string; toolName: string; category: string; description: string;
  inputs: { id: string; label?: string; language?: string }[];
  needsBackend: boolean;
}
export interface EntryInfo {
  slug: string; name: string; tool: string; toolName: string; category: string; description: string;
  /** The screen's lucide icon name and its category's hue (older cores have neither). */
  icon?: string; hue?: number;
  /** Runs in bulk (studio/src/core/bulk.ts): Run a Tool in Bulk… lists these. Older cores have none. */
  bulk?: boolean;
  /** False for entries kept out of lists (a Settings page kept for old links, a mobile-only screen); their slug still opens them. Older cores have none. */
  listed?: boolean;
}
export interface CategoryInfo { id: string; name: string; icon: string; hue: number }
/** A team or industry (studio/src/core/audiences.ts) and the screens in it. Engineering has sub-groups. */
export interface AudienceInfo {
  kind: 'team' | 'industry'; id: string; name: string; icon: string; tools: string[];
  /** Its starter set (tool or mode slugs), pinned on top when it is "My team" (myTeam.ts). Older cores have none. */
  starter?: string[];
  groups?: { id: string; name: string; tools: string[] }[];
}
/**
 * A company edition's business function (edition.json `functions`) with its categories and the
 * screen ids in each: the Tools view's first level. `more` marks the tools mapped to no function.
 */
export interface FunctionInfo {
  id: string; name: string; icon: string; more?: boolean;
  categories: { id: string; name: string; icon: string; hue: number; tools: string[] }[];
}
/**
 * A studio (studio/src/core/nav.ts): the Tools view lists studios instead of every screen, with
 * their sections as children. `categories`: where it is listed; `tools`: the screens it owns;
 * `single`: the one slug to show instead of a studio of one screen.
 */
export interface NavStudioInfo {
  id: string; name: string; icon: string; description: string; categories: string[]; tools: string[]; single?: string;
  sections: { id: string; name: string; items: { slug: string; name: string; tool: string }[] }[];
}
export type CoreReply = { ok: true; output: PlainOutput; ms: number } | { ok: false; error: string; idle?: boolean };

export interface Core {
  textModes(): TextMode[];
  entries(): EntryInfo[];
  categories?(): CategoryInfo[];
  /** Teams and industries (older cores have none: the tree then groups by category). */
  audiences?(): AudienceInfo[];
  /** Business functions of a company edition (empty in the public app; older cores have none). */
  functions?(): FunctionInfo[];
  /** The studios (older cores have none: the tree then lists every screen). */
  nav?(): NavStudioInfo[];
  run(req: { slug: string; text: string; opt?: Record<string, unknown>; timeoutMs?: number }): Promise<CoreReply>;
  /** The backend for backend tools, with the local engine's key when it has one. */
  setBackendUrl(url: string, key?: string): void;
}

let core: Core | undefined;
let root = '';

export function setCoreRoot(extensionPath: string) { root = extensionPath; }

export function loadCore(): Core {
  if (!core) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    core = require(path.join(root, 'dist', 'core', 'devvy-core.cjs')) as Core;
  }
  return core;
}

/**
 * Errors that mean the tool needs a browser (a DOM, canvas or DOMPurify) rather than that the
 * input is wrong. Those tools are run again in the Devvy panel.
 */
export function needsBrowser(error: string): boolean {
  return /\b(DOMParser|document|window|HTMLCanvasElement|OffscreenCanvas|Image|XMLSerializer|navigator|localStorage) is not defined\b/.test(error)
    || /\.sanitize is not a function/.test(error)
    || /createElement is not a function/.test(error)
    // A tool that says outright it needs a page (studio/src/platform/page.ts, NeedsAppError).
    || /needs the Devvy app/.test(error);
}
