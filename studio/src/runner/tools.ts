/**
 * Single tools for AI assistants (the engine's MCP server, backend/mcp_server.py):
 *
 *   node runner.mjs tools                         the catalogue of runnable modes, as JSON
 *   node runner.mjs tool <request.json> --out <dir>  run one mode, print the result as JSON
 *
 * A request is {tool, inputs?: {id: text}, files?: {id: [path]}, options?: {id: value}}. Text
 * results come back as text (shortened past MAX_TEXT); images, media and files are written into
 * the output folder and come back as their paths. A text result cut short is saved whole too, and
 * its part names the file (`path`), so the engine can hand the AI the path instead of the text.
 *
 * `noFiles` (the hosted connector, backend/mcp_public.py, which runs this with no right to write
 * files): nothing is written; long text is only cut, and a file a tool makes is named in
 * `skipped` instead of saved.
 *
 * Safe by construction, whatever a tool's code does (guardNetwork): no network, no WebSocket, and
 * of the engine only the file-processing areas the public server may serve too
 * (backend/public_guard.py DEFAULT_ALLOW). Code, shell, SSH, HTTP proxy, saved data and secrets
 * are out of reach. The engine also runs this with Node's permission model where it can (no
 * child processes, files written only into the output folder).
 */
import fs from 'node:fs';
import path from 'node:path';
import { allTools } from '~/core/registry';
import { runMode, withDefaults } from '~/core/runner';
import { toPlain, type PlainOutput } from '~/core/plain';
import { DESKTOP_ONLY } from '~/core/reach';
import type { Mode, OptionSpec, Tool } from '~/core/types';
import { findMode } from '~/workflows/findMode';
import { api } from '~/platform/api';

/** Engine areas a tool run for an AI may use: the file tools, as on the public server. */
export const SAFE_AREAS = ['media', 'pdf', 'office', 'ocr', 'image'];
export const MAX_TEXT = 200_000;
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_FILES = 20;

export interface CatalogMode {
  id: string; name: string; tool: string; toolName: string; category: string; description: string;
  keywords: string[];
  inputs: { id: string; kind: 'text' | 'file'; label?: string; language?: string; accept?: string; multiple?: boolean }[];
  options: { id: string; kind: string; label: string; help?: string; default?: unknown; choices?: string[]; min?: number; max?: number }[];
  /** Runs in the engine (Office, PDF, media, OCR...) rather than in Node. */
  engine: boolean;
}

const optionOf = (o: OptionSpec): CatalogMode['options'][number] => {
  const out: CatalogMode['options'][number] = { id: o.id, kind: o.kind, label: o.label };
  if (o.help) out.help = o.help;
  if ('default' in o && o.default !== undefined) out.default = o.default;
  if (o.kind === 'select') out.choices = o.choices.map((c) => c.value);
  if ((o.kind === 'number' || o.kind === 'range') && o.min !== undefined) out.min = o.min;
  if ((o.kind === 'number' || o.kind === 'range') && o.max !== undefined) out.max = o.max;
  // A secret option (a key or password) never shows its default.
  if (o.kind === 'text' && o.secret) delete out.default;
  return out;
};

/**
 * Picture, video and design modes that take a file work with the browser's canvas and decoders,
 * which Node does not have: they are left out (the engine's own image tool covers pictures).
 */
export const BROWSER_ONLY_CATEGORIES = new Set(['images', 'media', 'design']);
export function headless(tool: Tool, mode: Mode): boolean {
  const engine = mode.runsOn === 'backend' || !!tool.needsBackend;
  return engine || !BROWSER_ONLY_CATEGORIES.has(tool.category) || !(mode.inputs ?? []).some((i) => i.kind === 'file');
}

const runnable = (tool: Tool): boolean => !DESKTOP_ONLY.has(tool.id) && tool.category !== 'workflows' && tool.category !== 'my-tools';

/** Modes an AI could run: not the desktop-only screens, not custom screens without modes, not browser-only file modes. */
export function catalog(): CatalogMode[] {
  const out: CatalogMode[] = [];
  const seen = new Set<string>();
  for (const tool of allTools()) {
    if (!runnable(tool)) continue;
    for (const mode of tool.modes ?? []) {
      if (seen.has(mode.id) || !mode.inputs?.length || !headless(tool, mode)) continue;
      seen.add(mode.id);
      out.push(describeMode(tool, mode));
    }
  }
  return out;
}

export function describeMode(tool: Tool, mode: Mode): CatalogMode {
  return {
    id: mode.id, name: mode.name, tool: tool.id, toolName: tool.name, category: tool.category,
    description: mode.help?.summary ?? mode.description ?? tool.description,
    keywords: [...(mode.keywords ?? []), ...(tool.keywords ?? [])].slice(0, 20),
    inputs: (mode.inputs ?? []).map((i) => i.kind === 'code'
      ? { id: i.id, kind: 'text' as const, label: i.label, language: i.language }
      : { id: i.id, kind: 'file' as const, label: i.label, accept: i.accept, multiple: i.multiple }),
    options: (mode.options ?? []).map(optionOf),
    engine: mode.runsOn === 'backend' || !!tool.needsBackend,
  };
}

export class Refused extends Error {}

/** Is this request one a tool run may make? data: and blob: URLs, and the engine's file-tool areas. */
export function allowedUrl(url: string, engine: string | undefined): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol === 'data:' || u.protocol === 'blob:') return true;
  if (!engine) return false;
  let e: URL;
  try { e = new URL(engine); } catch { return false; }
  if (u.origin !== e.origin) return false;
  const p = u.pathname.replace(/\/{2,}/g, '/');
  if (p.split('/').some((s) => s === '..' || s === '.' || /%2e|%2f|%5c/i.test(s))) return false;
  if (p === '/api' || p === '/api/') return true;
  return SAFE_AREAS.some((a) => p === `/api/studio/${a}` || p.startsWith(`/api/studio/${a}/`));
}

/** Replace fetch, WebSocket and EventSource so a tool can reach nothing but the engine's file tools. */
export function guardNetwork(engine: string | undefined): void {
  const g = globalThis as any;
  const base = g.fetch?.bind(globalThis);
  g.fetch = async (input: any, init?: any) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
    if (!allowedUrl(String(url ?? ''), engine)) {
      throw new Refused('This tool needs the network or a part of Devvy that AI assistants may not use from here. Use devvy_http_request for web requests, or open the tool in Devvy.');
    }
    return base(input, init);
  };
  const blocked = class { constructor() { throw new Refused('Network connections are not available to tools run by an AI assistant.'); } };
  for (const k of ['WebSocket', 'EventSource', 'XMLHttpRequest']) if (k in g) g[k] = blocked;
}

export interface ToolRequest { tool: string; inputs?: Record<string, unknown>; files?: Record<string, unknown>; options?: Record<string, unknown> }
export interface ToolReply {
  ok: boolean; error?: string; idle?: boolean; ms?: number; tool?: string; mode?: string;
  /** Text results, in order (a multi-part result has one per part, titled). */
  text?: { title?: string; value: string; language?: string; truncated?: boolean; chars?: number; path?: string }[];
  /** Files written to the output folder. */
  files?: { path: string; filename: string; mime: string; bytes: number }[];
  /** With noFiles: files the tool made, not saved. */
  skipped?: { filename: string; mime: string; bytes: number }[];
}

export interface RunOptions {
  /** Write nothing (no output folder): long text is cut, files are only named in `skipped`. */
  noFiles?: boolean;
  /** Longest text returned in a part (default MAX_TEXT). */
  maxText?: number;
}

const safeName = (name: string) => path.basename(String(name || 'output').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')) || 'output';

function uniquePath(dir: string, name: string): string {
  const base = safeName(name);
  let p = path.join(dir, base);
  const ext = path.extname(base);
  for (let i = 2; fs.existsSync(p); i++) p = path.join(dir, `${base.slice(0, base.length - ext.length)} (${i})${ext}`);
  return p;
}

/** Check a request against the mode's inputs and options; throws Refused with a message for the AI. */
export function validate(mode: Mode, req: ToolRequest): { input: Record<string, string>; files: Record<string, string[]>; opt: Record<string, unknown> } {
  const specs = mode.inputs ?? [];
  const input: Record<string, string> = {};
  const files: Record<string, string[]> = {};
  const textIds = specs.filter((s) => s.kind === 'code').map((s) => s.id);
  const fileIds = specs.filter((s) => s.kind === 'file').map((s) => s.id);
  for (const [k, v] of Object.entries(req.inputs ?? {})) {
    if (!textIds.includes(k)) throw new Refused(`"${mode.id}" has no text input "${k}". Text inputs: ${textIds.join(', ') || 'none'}${fileIds.length ? `; file inputs (give paths in "files"): ${fileIds.join(', ')}` : ''}.`);
    input[k] = typeof v === 'string' ? v : JSON.stringify(v);
  }
  for (const [k, v] of Object.entries(req.files ?? {})) {
    if (!fileIds.includes(k)) throw new Refused(`"${mode.id}" has no file input "${k}". File inputs: ${fileIds.join(', ') || 'none'}.`);
    const list = Array.isArray(v) ? v : [v];
    if (!list.every((p) => typeof p === 'string' && p)) throw new Refused(`files.${k} must be a list of file paths.`);
    if (list.length > MAX_FILES) throw new Refused(`At most ${MAX_FILES} files per input.`);
    files[k] = list as string[];
  }
  const opts = mode.options ?? [];
  const opt: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(req.options ?? {})) {
    const o = opts.find((x) => x.id === k);
    if (!o) throw new Refused(`"${mode.id}" has no option "${k}". Options: ${opts.map((x) => x.id).join(', ') || 'none'}.`);
    if (o.kind === 'select' && !o.choices.some((c) => c.value === v)) throw new Refused(`Option "${k}" must be one of: ${o.choices.map((c) => c.value).join(', ')}.`);
    if ((o.kind === 'number' || o.kind === 'range') && (typeof v !== 'number' || !Number.isFinite(v))) throw new Refused(`Option "${k}" must be a number.`);
    if (o.kind === 'toggle' && typeof v !== 'boolean') throw new Refused(`Option "${k}" must be true or false.`);
    opt[k] = v;
  }
  return { input, files, opt };
}

async function readFiles(paths: Record<string, string[]>): Promise<Record<string, File[]>> {
  const out: Record<string, File[]> = {};
  for (const [k, list] of Object.entries(paths)) {
    out[k] = [];
    for (const p of list) {
      let st: fs.Stats;
      try { st = fs.statSync(p); } catch { throw new Refused(`Cannot read ${p}: no such file.`); }
      if (!st.isFile()) throw new Refused(`${p} is not a file.`);
      if (st.size > MAX_FILE_BYTES) throw new Refused(`${p} is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
      out[k].push(new File([new Uint8Array(fs.readFileSync(p))], path.basename(p)));
    }
  }
  return out;
}

function collect(o: PlainOutput, outDir: string, reply: ToolReply, title?: string, opts: RunOptions = {}): void {
  const save = (base64: string, filename: string, mime: string): string | undefined => {
    const buf = Buffer.from(base64, 'base64');
    if (opts.noFiles) {
      (reply.skipped ??= []).push({ filename: safeName(filename), mime, bytes: buf.length });
      return undefined;
    }
    fs.mkdirSync(outDir, { recursive: true });
    const p = uniquePath(outDir, filename);
    fs.writeFileSync(p, buf);
    reply.files!.push({ path: p, filename: path.basename(p), mime, bytes: buf.length });
    return p;
  };
  const max = opts.maxText ?? MAX_TEXT;
  if (o.kind === 'text') {
    const truncated = o.value.length > max;
    const part: NonNullable<ToolReply['text']>[number] = { ...(title ? { title } : {}), value: truncated ? o.value.slice(0, max) : o.value, ...(o.language ? { language: o.language } : {}) };
    if (truncated) {
      part.truncated = true;
      part.chars = o.value.length;
      // Long text is also saved whole, so nothing is lost (not with noFiles).
      if (!opts.noFiles) part.path = save(Buffer.from(o.value).toString('base64'), o.filename ?? 'output.txt', 'text/plain');
    }
    reply.text!.push(part);
  } else if (o.kind === 'binary') save(o.base64, o.filename, o.mime);
  else if (o.kind === 'files') for (const f of o.files) save(f.base64, f.filename, f.mime);
  else for (const p of o.parts) collect(p.output, outDir, reply, p.title, opts);
}

export async function runTool(req: ToolRequest, outDir: string, timeoutMs = 120_000, opts: RunOptions = {}): Promise<ToolReply> {
  if (!req || typeof req.tool !== 'string' || !req.tool) return { ok: false, error: 'Name the tool to run ("tool": a mode id from devvy_list_tools).' };
  const found = findMode(req.tool);
  if (!found || !runnable(found.tool) || !headless(found.tool, found.mode)) {
    return { ok: false, error: `No tool "${req.tool}" that an AI assistant can run. Search with devvy_list_tools.` };
  }
  const { mode, tool } = found;
  if (!mode.inputs?.length) return { ok: false, error: `${mode.name} has no inputs to give it.` };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const v = validate(mode, found.rename ? { ...req, options: found.rename(req.options ?? {}) } : req);
    if (opts.noFiles && Object.keys(v.files).length) throw new Refused(`${mode.name} takes files, which cannot be given here.`);
    const files = await readFiles(v.files);
    const r = await runMode(mode, { input: v.input, opt: { ...withDefaults(mode), ...found.opt, ...v.opt }, files }, [], api, ctl.signal);
    if (ctl.signal.aborted) return { ok: false, error: `${mode.name} took longer than ${Math.round(timeoutMs / 1000)} s and was stopped.` };
    if (r.error) return { ok: false, error: r.error, tool: tool.id, mode: mode.id };
    if (!r.output) return { ok: false, idle: true, error: r.idle || 'Nothing to do: give the tool some input.', tool: tool.id, mode: mode.id };
    const reply: ToolReply = { ok: true, ms: Math.round(r.ms), tool: tool.id, mode: mode.id, text: [], files: [] };
    collect(await toPlain(r.output), outDir, reply, undefined, opts);
    return reply;
  } catch (e) {
    return { ok: false, error: (e as Error)?.message || String(e), tool: tool.id, mode: mode.id };
  } finally { clearTimeout(timer); }
}
