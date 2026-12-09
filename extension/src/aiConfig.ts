/**
 * Connecting AI assistants in other editors to Devvy's tools (backend/mcp_server.py), without VS Code
 * APIs so it can be tested on its own. The command that uses it is in aiTools.ts.
 *
 * Each editor gets one entry, "devvy", in its MCP settings file. The entry starts a small launcher
 * in Devvy's data folder (`<data dir>/mcp/devvy-mcp`, `devvy-mcp.cmd` on Windows) that runs the
 * installed engine as `devvy-engine --mcp-stdio`. The launcher is rewritten when the engine is
 * updated, so the editors' settings never change; and the engine key is read from engine.json at
 * run time, so it is never written into another program's settings.
 *
 * Writing a settings file: only the "devvy" entry is added or replaced, every other setting is
 * kept; a file that is not plain JSON (comments, trailing commas) is never touched; an unchanged
 * entry is not written again; and each change is recorded so it can be undone, restoring only that
 * entry (the user's later edits to the rest of the file stay).
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export const ENTRY = 'devvy';
/** Tools that reach the network or run code: off until the user allows them (backend OPT_IN). */
export const OPT_IN_TOOLS = ['devvy_http_request', 'devvy_run_workflow', 'devvy_run_request', 'devvy_run_my_tool'] as const;
/** Parts of the user's data AI tools may change, each off until allowed (backend WRITE_AREAS, devvy.ai.write). */
export const WRITE_AREAS = ['collections', 'requests', 'variables', 'workflows', 'mocks', 'my_tools'] as const;
export type WriteArea = (typeof WRITE_AREAS)[number];

export type TargetId = 'cursor' | 'windsurf' | 'antigravity' | 'claude-desktop' | 'claude-code';

export interface Target {
  id: TargetId;
  label: string;
  /** The settings file to edit. */
  file: string;
  /** Whether the editor seems installed (its folder exists). */
  found: boolean;
  /** The key under which servers are listed. */
  key: 'mcpServers';
  /** Claude Code wants "type": "stdio" on the entry. */
  typed?: boolean;
}

export interface Env { home: string; platform: NodeJS.Platform; appData?: string; exists(p: string): boolean }

export const realEnv = (): Env => ({ home: os.homedir(), platform: process.platform, appData: process.env.APPDATA, exists: (p) => fs.existsSync(p) });

/** The editors Devvy knows how to connect, with where their MCP settings live. */
export function targets(env: Env = realEnv()): Target[] {
  const h = env.home;
  const j = (...p: string[]) => path.join(h, ...p);
  const claudeDir = env.platform === 'darwin' ? j('Library', 'Application Support', 'Claude')
    : env.platform === 'win32' ? path.join(env.appData || j('AppData', 'Roaming'), 'Claude')
      : j('.config', 'Claude');
  // Antigravity reads ~/.gemini/config/mcp_config.json; earlier releases ~/.gemini/antigravity/mcp_config.json.
  const agNew = j('.gemini', 'config', 'mcp_config.json');
  const agOld = j('.gemini', 'antigravity', 'mcp_config.json');
  const antigravity = env.exists(agOld) && !env.exists(agNew) ? agOld : agNew;
  return [
    { id: 'cursor', label: 'Cursor', file: j('.cursor', 'mcp.json'), found: env.exists(j('.cursor')), key: 'mcpServers' },
    { id: 'windsurf', label: 'Windsurf', file: j('.codeium', 'windsurf', 'mcp_config.json'), found: env.exists(j('.codeium', 'windsurf')), key: 'mcpServers' },
    { id: 'antigravity', label: 'Antigravity', file: antigravity, found: env.exists(j('.gemini', 'antigravity')) || env.exists(agNew), key: 'mcpServers' },
    { id: 'claude-desktop', label: 'Claude Desktop', file: path.join(claudeDir, 'claude_desktop_config.json'), found: env.exists(claudeDir), key: 'mcpServers' },
    { id: 'claude-code', label: 'Claude Code', file: j('.claude.json'), found: env.exists(j('.claude.json')) || env.exists(j('.claude')), key: 'mcpServers', typed: true },
  ];
}

// ---------------------------------------------------------------- the launcher

export const launcherPath = (dataDir: string, platform: NodeJS.Platform = process.platform): string =>
  path.join(dataDir, 'mcp', platform === 'win32' ? 'devvy-mcp.cmd' : 'devvy-mcp');

/** The launcher's text: run the engine binary as an MCP stdio server. */
export function launcherScript(bin: string, platform: NodeJS.Platform = process.platform): string {
  if (platform === 'win32') return `@echo off\r\nrem Devvy's tools for AI assistants: written by Devvy, rewritten when the engine is updated.\r\n"${bin}" --mcp-stdio %*\r\n`;
  return `#!/bin/sh\n# Devvy's tools for AI assistants: written by Devvy, rewritten when the engine is updated.\nexec '${bin.replace(/'/g, `'\\''`)}' --mcp-stdio "$@"\n`;
}

/** Write the launcher if it is missing or names another engine. True when it was (re)written. */
export function writeLauncher(dataDir: string, bin: string, platform: NodeJS.Platform = process.platform): boolean {
  const p = launcherPath(dataDir, platform);
  const text = launcherScript(bin, platform);
  try { if (fs.readFileSync(p, 'utf8') === text) return false; } catch { /* not there yet */ }
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = `${p}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode: 0o755 });
  fs.renameSync(tmp, p);
  return true;
}

/** The entry an editor gets. On Windows a .cmd file is started through cmd, which every editor can spawn. */
export function entryFor(target: Pick<Target, 'typed'>, launcher: string, platform: NodeJS.Platform = process.platform): Record<string, unknown> {
  const run = platform === 'win32' ? { command: 'cmd', args: ['/c', launcher] } : { command: launcher, args: [] as string[] };
  return target.typed ? { type: 'stdio', ...run } : run;
}

// ---------------------------------------------------------------- the user's choices for the engine

export interface AiSettings { enabled: boolean; allow: string[]; write?: string[]; inlineLimitKB?: number }

/** The longest tool result handed to the AI inline, in KB; longer ones are saved to a file (backend/ai_output.py). */
export const INLINE_LIMIT_KB = { default: 8, min: 1, max: 200 } as const;
export const clampInlineKB = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(INLINE_LIMIT_KB.max, Math.max(INLINE_LIMIT_KB.min, v))) : INLINE_LIMIT_KB.default;

/** <data dir>/ai-tools.json, read by the engine on every call. */
export const settingsFile = (dataDir: string) => path.join(dataDir, 'ai-tools.json');

export function writeAiSettings(dataDir: string, s: AiSettings): boolean {
  const allow = [...new Set(s.allow.filter((t) => (OPT_IN_TOOLS as readonly string[]).includes(t)))].sort();
  const write = [...new Set((s.write ?? []).filter((t) => (WRITE_AREAS as readonly string[]).includes(t)))].sort();
  const limit = s.inlineLimitKB === undefined ? {} : { inlineLimitKB: clampInlineKB(s.inlineLimitKB) };
  const body = `${JSON.stringify({ enabled: s.enabled, allow, write, ...limit }, null, 2)}\n`;
  const file = settingsFile(dataDir);
  try { if (fs.readFileSync(file, 'utf8') === body) return false; } catch { /* first time */ }
  fs.mkdirSync(dataDir, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, body, { mode: 0o600 });
  fs.renameSync(tmp, file);
  return true;
}

// ---------------------------------------------------------------- tokens kept out of the AI's context

/** <data dir>/ai-usage.json, written by the engine (backend/ai_output.py): a running total per day. Local only. */
export const usageFile = (dataDir: string) => path.join(dataDir, 'ai-usage.json');

export interface AiUsageDay { tokens_saved: number; calls: number; files: number }

/** The local date as the engine writes it (YYYY-MM-DD). */
export const localDay = (d: Date = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Today's entry in ai-usage.json, or undefined when there is none (or the file is unreadable). */
export function readAiUsage(dataDir: string, day: string = localDay()): AiUsageDay | undefined {
  try {
    const u = JSON.parse(fs.readFileSync(usageFile(dataDir), 'utf8'));
    const d = u?.days?.[day];
    if (!d || typeof d !== 'object') return undefined;
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
    return { tokens_saved: n(d.tokens_saved), calls: n(d.calls), files: n(d.files) };
  } catch { return undefined; }
}

/** "Devvy kept ~12,400 tokens out of your AI's context today", for Engine status and Diagnostics. */
export function aiUsageLine(u: AiUsageDay | undefined): string {
  const n = u?.tokens_saved ?? 0;
  return `Devvy kept ~${n.toLocaleString('en-US')} tokens out of your AI's context today${u?.calls ? ` (${u.calls} tool call${u.calls === 1 ? '' : 's'}${u.files ? `, ${u.files} result${u.files === 1 ? '' : 's'} saved to files` : ''})` : ''}`;
}

// ---------------------------------------------------------------- merging into a settings file

export class NotPlainJson extends Error {}

export interface Plan {
  file: string;
  /** What happens: add the entry, replace a different "devvy" entry, or nothing (already there). */
  action: 'add' | 'replace' | 'none';
  /** The file's text after the change. */
  text: string;
  /** The "devvy" entry before, if any (for undo). */
  previous?: unknown;
  /** Whether the file existed before. */
  existed: boolean;
}

const indentOf = (text: string): string | number => {
  const m = /\n([ \t]+)\S/.exec(text);
  return m ? m[1] : 2;
};

function parse(text: string, file: string): Record<string, unknown> {
  if (!text.trim()) return {};
  let v: unknown;
  try { v = JSON.parse(text); } catch {
    throw new NotPlainJson(`${file} is not plain JSON (it may have comments). Devvy leaves it alone: add the entry yourself.`);
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new NotPlainJson(`${file} does not hold a JSON object. Devvy leaves it alone.`);
  return v as Record<string, unknown>;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What adding `entry` under `key.devvy` to `text` (the file's contents, or undefined if none) would do. */
export function plan(file: string, text: string | undefined, key: string, entry: unknown): Plan {
  const existed = text !== undefined;
  const obj = parse(text ?? '', file);
  const servers = obj[key];
  if (servers !== undefined && (!servers || typeof servers !== 'object' || Array.isArray(servers))) {
    throw new NotPlainJson(`"${key}" in ${file} is not an object. Devvy leaves the file alone.`);
  }
  const list = (servers ?? {}) as Record<string, unknown>;
  const previous = list[ENTRY];
  if (previous !== undefined && same(previous, entry)) return { file, action: 'none', text: text ?? '', previous, existed };
  const next = { ...obj, [key]: { ...list, [ENTRY]: entry } };
  const out = `${JSON.stringify(next, null, indentOf(text ?? ''))}\n`;
  return { file, action: previous === undefined ? 'add' : 'replace', text: out, previous, existed };
}

export interface UndoRecord { file: string; key: string; entry: unknown; previous?: unknown; existed: boolean; at: number }

/** Write a plan; returns what undo needs, or undefined when nothing changed. */
export function apply(p: Plan, key: string, entry: unknown): UndoRecord | undefined {
  if (p.action === 'none') return undefined;
  fs.mkdirSync(path.dirname(p.file), { recursive: true });
  // Same permissions as before; a new file readable only by the user.
  let mode = 0o600;
  try { mode = fs.statSync(p.file).mode & 0o777; } catch { /* new file */ }
  const tmp = `${p.file}.devvy-${process.pid}.tmp`;
  fs.writeFileSync(tmp, p.text, { mode });
  fs.renameSync(tmp, p.file);
  return { file: p.file, key, entry, previous: p.previous, existed: p.existed, at: Date.now() };
}

/**
 * Undo one change: put back the previous "devvy" entry, or remove ours. Only when the entry is still
 * the one Devvy wrote; any other edit to the file is kept. Returns a message for the user.
 */
export function undo(r: UndoRecord): string {
  let text: string;
  try { text = fs.readFileSync(r.file, 'utf8'); } catch { return `${r.file} is gone; nothing to undo.`; }
  const obj = parse(text, r.file);
  const list = obj[r.key] as Record<string, unknown> | undefined;
  if (!list || typeof list !== 'object' || !same(list[ENTRY], r.entry)) return `${r.file}: the Devvy entry was changed since, so it was left as it is.`;
  const nextList = { ...list };
  if (r.previous === undefined) delete nextList[ENTRY];
  else nextList[ENTRY] = r.previous;
  const next: Record<string, unknown> = { ...obj, [r.key]: nextList };
  if (r.previous === undefined && !Object.keys(nextList).length) delete next[r.key];
  if (!r.existed && !Object.keys(next).length) {
    fs.rmSync(r.file, { force: true });
    return `${r.file}: removed (Devvy had created it).`;
  }
  const tmp = `${r.file}.devvy-${process.pid}.tmp`;
  let mode = 0o600;
  try { mode = fs.statSync(r.file).mode & 0o777; } catch { /* gone */ }
  fs.writeFileSync(tmp, `${JSON.stringify(next, null, indentOf(text))}\n`, { mode });
  fs.renameSync(tmp, r.file);
  return `${r.file}: ${r.previous === undefined ? 'Devvy entry removed' : 'previous "devvy" entry put back'}.`;
}

/** The JSON shown to the user before writing: exactly what goes under the editor's server list. */
export function preview(key: string, entry: unknown): string {
  return JSON.stringify({ [key]: { [ENTRY]: entry } }, null, 2);
}
