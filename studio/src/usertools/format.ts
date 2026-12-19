/**
 * The devvy-tool file format, version 1: how custom tools are exported, shared and imported.
 *
 * Two shapes, both JSON:
 * - one tool:  { "$schema": SCHEMA_URL, "format": "devvy-tool",  "version": 1, "kind": "script", "name": …, … }
 * - a bundle:  { "$schema": BUNDLE_SCHEMA_URL, "format": "devvy-tools", "version": 1, "tools": [ { "kind": …, "name": …, … } ] }
 *
 * The published JSON Schema is website/public/schemas/devvy-tool-v1.json (served at SCHEMA_URL) and
 * the guide is docs/guide/custom-tools.md; keep the three in step (a test checks the schema against
 * the examples). Files made before the format had a name ({ "kind": "devvy-studio-tools", … }) are
 * still read: every tool in them is a script.
 *
 * Permissions (network, secret variables) are never written, and are dropped if a file has them.
 * Ids are not part of the format: an imported tool always gets a new one.
 */
import type { HttpToolSpec, UserToolDef, UserToolKind, WebAppToolSpec } from '~/state/store';
import { SERVERS } from '~/platform/servers';

/** Where the format's JSON Schema is published: the website, or this repository's GitHub Pages in the open-source line. An editor hint; a file is read whatever it says. */
export const SCHEMA_URL = `${SERVERS.schemas}/devvy-tool-v1.json`;
export const FORMAT_DOCS_URL = 'https://github.com/dineshrvl/devvy/blob/main/docs/guide/custom-tools.md';
export const FORMAT_ONE = 'devvy-tool';
export const FORMAT_BUNDLE = 'devvy-tools';
export const FORMAT_VERSION = 1;
/** What files from before format 1 say they are. */
const LEGACY_KIND = 'devvy-studio-tools';

export const KINDS: UserToolKind[] = ['script', 'http', 'webapp'];
export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
export const MAX_CODE = 200_000;
export const MAX_TOOLS = 500;

/** A tool as it appears in a file. */
export type PortableTool = Omit<UserToolDef, 'id' | 'allowSecrets' | 'allowNetwork' | 'code'> & { kind: UserToolKind; script?: { code: string } };

/** A file that is not a valid tools file. `issues` lists each problem as "path: what is wrong". */
export class ToolFileError extends Error {
  constructor(readonly issues: string[], lead = 'This is not a valid Devvy tool file') {
    super(issues.length ? `${lead}:\n${issues.slice(0, 12).map((i) => `• ${i}`).join('\n')}${issues.length > 12 ? `\n• and ${issues.length - 12} more` : ''}` : `${lead}.`);
  }
}

const LANG = /^[a-z0-9+#-]{1,24}$/i;
const OPTION_ID = /^[\w-]{1,40}$/;
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,100}$/;

/** Whether a web app address may be shown: https anywhere, http only on this computer. */
export function webAppUrlOk(url: string): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (u.username || u.password) return false;
  if (u.protocol === 'https:') return true;
  return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
}

/** The portable form of a tool: no id, no permissions, only the part for its kind. */
export function toPortable(def: UserToolDef): PortableTool {
  const kind = def.kind ?? 'script';
  const out: PortableTool = {
    kind, name: def.name, description: def.description,
    inputLanguage: def.inputLanguage, outputLanguage: def.outputLanguage,
    options: def.options.map((o) => ({ id: o.id, label: o.label, kind: o.kind, ...(o.default !== undefined ? { default: o.default } : {}) })),
  };
  if (kind === 'script') out.script = { code: def.code };
  if (kind === 'http' && def.http) {
    const h = def.http;
    out.http = { method: h.method, url: h.url, headers: h.headers, body: h.body, timeoutSeconds: h.timeoutSeconds,
      ...(h.responsePath ? { responsePath: h.responsePath } : {}), ...(h.transform ? { transform: h.transform } : {}) };
  }
  if (kind === 'webapp' && def.webapp) out.webapp = { url: def.webapp.url, bridge: def.webapp.bridge };
  return out;
}

/** Whether a file is a devvy-tool.json of manifest version 2 (an onboarded tool: usertools/pkg), not format 1. */
export function isManifestV2(json: string): boolean {
  try { const d = JSON.parse(json); return isObj(d) && d.manifestVersion !== undefined; } catch { return false; }
}

/**
 * One tool as a file, or several as a bundle. Permissions are never written. An onboarded tool
 * (kind package) exports as its devvy-tool.json; a bundle leaves onboarded tools out (each has its
 * own manifest and files: share its folder, zip or Git repository instead).
 */
export function exportTools(defs: UserToolDef[]): string {
  if (defs.length === 1 && defs[0].kind === 'package' && defs[0].pkg) return JSON.stringify(defs[0].pkg.manifest, null, 2);
  const many = defs.length > 1;
  defs = defs.filter((d) => d.kind !== 'package');
  if (!many && defs.length === 1) return JSON.stringify({ $schema: SCHEMA_URL, format: FORMAT_ONE, version: FORMAT_VERSION, ...toPortable(defs[0]) }, null, 2);
  return JSON.stringify({ $schema: SCHEMA_URL, format: FORMAT_BUNDLE, version: FORMAT_VERSION, tools: defs.map(toPortable) }, null, 2);
}

type Draft = Omit<UserToolDef, 'id'>;
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Check one tool object of a format-1 file. Adds "path: problem" lines to `issues`. */
function readTool(t: unknown, at: string, issues: string[]): Draft | null {
  const p = (k: string) => (at ? `${at}.${k}` : k);
  const bad = (path: string, why: string) => { issues.push(`${path}: ${why}`); };
  if (!isObj(t)) { bad(at || 'file', 'must be an object'); return null; }
  const known = new Set(['kind', 'name', 'description', 'inputLanguage', 'outputLanguage', 'options', 'script', 'http', 'webapp', 'id', 'allowNetwork', 'allowSecrets', '$schema', 'format', 'version', '$comment']);
  for (const k of Object.keys(t)) if (!known.has(k)) bad(p(k), 'is not a field of a devvy-tool (check the spelling)');
  const before = issues.length;
  const kind = t.kind as UserToolKind;
  if (!KINDS.includes(kind)) bad(p('kind'), `must be one of ${KINDS.map((k) => `"${k}"`).join(', ')}`);
  if (typeof t.name !== 'string' || !t.name.trim()) bad(p('name'), 'is required: a non-empty string');
  else if (t.name.length > 80) bad(p('name'), 'is longer than 80 characters');
  if (t.description !== undefined && typeof t.description !== 'string') bad(p('description'), 'must be a string');
  else if ((t.description ?? '').length > 300) bad(p('description'), 'is longer than 300 characters');
  for (const k of ['inputLanguage', 'outputLanguage']) if (t[k] !== undefined && (typeof t[k] !== 'string' || !LANG.test(t[k]))) bad(p(k), 'must be a language name such as json, yaml or plaintext');
  const options: Draft['options'] = [];
  if (t.options !== undefined) {
    if (!Array.isArray(t.options)) bad(p('options'), 'must be a list');
    else {
      if (t.options.length > 50) bad(p('options'), 'has more than 50 options');
      const seen = new Set<string>();
      t.options.forEach((o: unknown, i: number) => {
        const op = `${p('options')}[${i}]`;
        if (!isObj(o)) { bad(op, 'must be an object'); return; }
        if (typeof o.id !== 'string' || !OPTION_ID.test(o.id)) { bad(`${op}.id`, 'must be 1 to 40 letters, digits, - or _'); return; }
        if (seen.has(o.id)) bad(`${op}.id`, `"${o.id}" is used twice`);
        seen.add(o.id);
        if (o.label !== undefined && typeof o.label !== 'string') bad(`${op}.label`, 'must be a string');
        const okind = o.kind ?? 'text';
        if (!['text', 'number', 'toggle'].includes(okind)) bad(`${op}.kind`, 'must be "text", "number" or "toggle"');
        if (o.default !== undefined && !['string', 'number', 'boolean'].includes(typeof o.default)) bad(`${op}.default`, 'must be a string, number or true/false');
        if (okind === 'number' && o.default !== undefined && !Number.isFinite(Number(o.default))) bad(`${op}.default`, 'must be a number');
        if (okind === 'toggle' && o.default !== undefined && !['true', 'false'].includes(String(o.default))) bad(`${op}.default`, 'must be true or false');
        options.push({ id: o.id, label: String(o.label ?? o.id).slice(0, 60), kind: okind, default: o.default === undefined ? undefined : String(o.default).slice(0, 2000) });
      });
    }
  }
  let code = '';
  let http: HttpToolSpec | undefined;
  let webapp: WebAppToolSpec | undefined;
  if (kind === 'script') {
    if (!isObj(t.script)) bad(p('script'), 'is required for a script tool: { "code": "…" }');
    else if (typeof t.script.code !== 'string') bad(p('script.code'), 'is required: the JavaScript, as a string');
    else if (t.script.code.length > MAX_CODE) bad(p('script.code'), `is longer than ${MAX_CODE.toLocaleString('en')} characters`);
    else code = t.script.code;
  }
  if (kind === 'http') {
    const h = t.http;
    if (!isObj(h)) bad(p('http'), 'is required for an http tool: { "method": "POST", "url": "https://…" }');
    else {
      const hp = (k: string) => `${p('http')}.${k}`;
      const method = String(h.method ?? 'GET').toUpperCase();
      if (!HTTP_METHODS.includes(method)) bad(hp('method'), `must be one of ${HTTP_METHODS.join(', ')}`);
      if (typeof h.url !== 'string' || !h.url.trim()) bad(hp('url'), 'is required');
      else if (!/^(https?:\/\/|\{\{)/i.test(h.url.trim())) bad(hp('url'), 'must start with https:// or http:// (or a {{variable}} that holds the address)');
      else if (h.url.length > 4000) bad(hp('url'), 'is longer than 4000 characters');
      const headers: HttpToolSpec['headers'] = [];
      if (h.headers !== undefined) {
        if (!Array.isArray(h.headers)) bad(hp('headers'), 'must be a list of { "name": …, "value": … }');
        else h.headers.forEach((x: unknown, i: number) => {
          if (!isObj(x) || typeof x.name !== 'string' || !HEADER_NAME.test(x.name)) bad(`${hp('headers')}[${i}].name`, 'must be a header name such as Authorization');
          else if (typeof x.value !== 'string') bad(`${hp('headers')}[${i}].value`, 'must be a string');
          else headers.push({ name: x.name, value: x.value.slice(0, 8000) });
        });
      }
      if (h.body !== undefined && typeof h.body !== 'string') bad(hp('body'), 'must be a string (the body template)');
      else if ((h.body ?? '').length > MAX_CODE) bad(hp('body'), 'is too long');
      const timeout = h.timeoutSeconds ?? 30;
      if (typeof timeout !== 'number' || !(timeout >= 1 && timeout <= 300)) bad(hp('timeoutSeconds'), 'must be a number of seconds from 1 to 300');
      if (h.responsePath !== undefined && (typeof h.responsePath !== 'string' || h.responsePath.length > 500)) bad(hp('responsePath'), 'must be a short string such as data.items[0]');
      if (h.transform !== undefined && (typeof h.transform !== 'string' || h.transform.length > MAX_CODE)) bad(hp('transform'), 'must be JavaScript, as a string');
      const known2 = new Set(['method', 'url', 'headers', 'body', 'timeoutSeconds', 'responsePath', 'transform']);
      for (const k of Object.keys(h)) if (!known2.has(k)) bad(hp(k), 'is not a field of an http tool');
      http = { method, url: String(h.url ?? '').trim(), headers, body: String(h.body ?? ''), timeoutSeconds: typeof timeout === 'number' ? timeout : 30,
        ...(h.responsePath ? { responsePath: String(h.responsePath) } : {}), ...(h.transform ? { transform: String(h.transform) } : {}) };
    }
  }
  if (kind === 'webapp') {
    const w = t.webapp;
    if (!isObj(w)) bad(p('webapp'), 'is required for a web app tool: { "url": "https://…" }');
    else {
      if (typeof w.url !== 'string' || !webAppUrlOk(w.url)) bad(`${p('webapp')}.url`, 'must be an https:// address, or http://localhost or http://127.0.0.1 for an app on this computer');
      if (w.bridge !== undefined && typeof w.bridge !== 'boolean') bad(`${p('webapp')}.bridge`, 'must be true or false');
      for (const k of Object.keys(w)) if (!['url', 'bridge'].includes(k)) bad(`${p('webapp')}.${k}`, 'is not a field of a web app tool');
      webapp = { url: String(w.url ?? ''), bridge: w.bridge === true };
    }
  }
  if (issues.length > before) return null;
  return {
    kind, name: t.name.trim(), description: String(t.description ?? ''),
    inputLanguage: t.inputLanguage ?? 'plaintext', outputLanguage: t.outputLanguage ?? (kind === 'http' ? 'json' : 'plaintext'),
    options, code, ...(http ? { http } : {}), ...(webapp ? { webapp } : {}),
  };
}

/** Tools from a file made before format 1: all scripts, read leniently as before. */
function readLegacy(data: any): Draft[] {
  return data.tools.map((t: any, i: number) => {
    if (!t || typeof t.code !== 'string' || typeof t.name !== 'string') throw new ToolFileError([`tools[${i}]: is incomplete (an older tools file needs name and code)`]);
    if (t.code.length > MAX_CODE) throw new ToolFileError([`tools[${i}].code: tool "${t.name}" is too large to import`]);
    const options = (Array.isArray(t.options) ? t.options : []).filter((o: any) => o && typeof o.id === 'string' && OPTION_ID.test(o.id))
      .map((o: any) => ({ id: o.id, label: String(o.label ?? o.id).slice(0, 60), kind: ['text', 'number', 'toggle'].includes(o.kind) ? o.kind : 'text', default: o.default === undefined ? undefined : String(o.default).slice(0, 2000) }));
    return {
      kind: 'script', name: t.name.slice(0, 80), description: String(t.description ?? '').slice(0, 300),
      inputLanguage: LANG.test(t.inputLanguage) ? t.inputLanguage : 'plaintext',
      outputLanguage: LANG.test(t.outputLanguage) ? t.outputLanguage : 'plaintext',
      options, code: t.code,
    } satisfies Draft;
  });
}

export interface ParsedFile {
  tools: Draft[];
  /** The file was made before format 1 and was converted. */
  migrated: boolean;
}

/** Read a tools file (format 1, either shape, or an older export). Throws ToolFileError with every problem found. */
export function parseToolFile(json: string): ParsedFile {
  let data: any;
  try { data = JSON.parse(json); } catch { throw new ToolFileError([], 'This file is not valid JSON'); }
  if (!isObj(data)) throw new ToolFileError([], 'This is not a Devvy tool file');
  if (data.manifestVersion !== undefined) throw new ToolFileError(['manifestVersion: this is a devvy-tool.json for an onboarded tool. Add it with Tool Builder > New tool > Add a tool'], 'This is a tool manifest, not a tools export');
  if (data.kind === LEGACY_KIND && Array.isArray(data.tools)) return { tools: readLegacy(data), migrated: true };
  if (data.format !== FORMAT_ONE && data.format !== FORMAT_BUNDLE) {
    throw new ToolFileError([`format: must be "${FORMAT_ONE}" (one tool) or "${FORMAT_BUNDLE}" (several); see ${SCHEMA_URL}`], 'This is not a Devvy tool file');
  }
  if (typeof data.version !== 'number' || !Number.isInteger(data.version) || data.version < 1) throw new ToolFileError(['version: must be 1']);
  if (data.version > FORMAT_VERSION) throw new ToolFileError([`version: this file uses format version ${data.version}, made by a newer Devvy. Update the app to import it`], 'This tool file is too new');
  const issues: string[] = [];
  if (data.format === FORMAT_ONE) {
    const t = readTool(data, '', issues);
    if (!t) throw new ToolFileError(issues);
    return { tools: [t], migrated: false };
  }
  for (const k of Object.keys(data)) if (!['$schema', 'format', 'version', 'tools', '$comment'].includes(k)) issues.push(`${k}: is not a field of a devvy-tools bundle`);
  if (!Array.isArray(data.tools)) throw new ToolFileError([...issues, 'tools: must be a list of tools']);
  if (data.tools.length > MAX_TOOLS) throw new ToolFileError([`tools: a file may hold at most ${MAX_TOOLS} tools`]);
  const tools = data.tools.map((t: unknown, i: number) => readTool(t, `tools[${i}]`, issues));
  if (issues.length) throw new ToolFileError(issues);
  return { tools: tools as Draft[], migrated: false };
}

/** A fresh id for a custom tool, not in `taken`. */
export function newToolId(taken: Set<string>): string {
  let id = `my-${Math.random().toString(36).slice(2, 8)}`;
  while (taken.has(id)) id = `my-${Math.random().toString(36).slice(2, 8)}`;
  taken.add(id);
  return id;
}

/** Parse a shared file into tools ready to save: new ids and no permissions. Throws a readable ToolFileError. */
export function importTools(json: string, existingIds: string[] = []): UserToolDef[] {
  const taken = new Set(existingIds);
  return parseToolFile(json).tools.map((t) => ({ ...t, id: newToolId(taken), allowSecrets: false, allowNetwork: false }));
}
