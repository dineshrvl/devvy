/**
 * Adding an onboarded tool (devvy-tool.json version 2) to "My tools": from a folder on this
 * computer, a zip, a Git URL, a pasted manifest or an organisation's catalog. Loaded only by the
 * Tool Builder, My tools and Settings.
 *
 * Tools that start something on the computer (command, container, http with start or on localhost)
 * are installed in the local engine's tool library (backend/studio/toolhost.py); the app keeps the
 * validated manifest and the files it runs itself (the web app and a client-side script). Client-side
 * tools need no engine: a zip is read in the browser.
 */
import { unzipSync } from 'fflate';
import type { UserToolDef, PackageSource } from '~/state/store';
import { useStore } from '~/state/store';
import { api, BackendDown } from '~/platform/api';
import { HOSTED } from '~/platform/hosted';
import { LIMITS, MANIFEST_FILE, needsTrust, safeRelPath, validateManifest, type Manifest } from './manifest.mjs';
import { engineOnly } from './tool';
import { engineError, viaSandbox, type Reply } from './run';

export interface EngineTool { id: string; manifest: Manifest; fingerprint: string; trusted: boolean; linked?: boolean; problem?: string | null; source?: { kind: string; ref?: string }; runtimes?: { requirement: string; ok: boolean; message: string }[] }
export interface AddResult { def: UserToolDef; engine?: EngineTool; replaced: boolean }
export interface Check { name: string; ok: boolean; detail?: string; skipped?: boolean }

export class InvalidTool extends Error {
  constructor(readonly issues: string[], lead = 'The devvy-tool.json is not valid') {
    super(`${lead}:\n${issues.slice(0, 15).map((i) => `• ${i}`).join('\n')}${issues.length > 15 ? `\n• and ${issues.length - 15} more` : ''}`);
  }
}

const MAX_ZIP_FILES = 2000;
const MAX_ZIP_BYTES = 50_000_000;

const toB64 = (bytes: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** A tool package's files by path: safe paths only, a single top folder and a tool/ folder are looked through. */
export function readPackage(zip: Uint8Array): { files: Record<string, Uint8Array>; root: string } {
  let raw: Record<string, Uint8Array>;
  try { raw = unzipSync(zip); } catch { throw new Error('This is not a zip file, or it is damaged.'); }
  const names = Object.keys(raw).filter((n) => !n.endsWith('/'));
  if (names.length > MAX_ZIP_FILES) throw new Error(`The package has more than ${MAX_ZIP_FILES} files.`);
  let total = 0;
  for (const n of names) {
    if (!safeRelPath(n)) throw new Error(`The package has an unsafe path: ${n}`);
    total += raw[n].length;
  }
  if (total > MAX_ZIP_BYTES) throw new Error('The package is larger than 50 MB unpacked.');
  const files: Record<string, Uint8Array> = {};
  for (const n of names) files[n] = raw[n];
  const tops = new Set(names.map((n) => n.split('/')[0]));
  let root = '';
  if (!files[MANIFEST_FILE] && tops.size === 1 && names.every((n) => n.includes('/'))) root = `${[...tops][0]}/`;
  if (!files[`${root}${MANIFEST_FILE}`] && files[`${root}tool/${MANIFEST_FILE}`]) root = `${root}tool/`;
  if (!files[`${root}${MANIFEST_FILE}`]) throw new Error(`There is no ${MANIFEST_FILE} in the package (at its top, or in tool/).`);
  const out: Record<string, Uint8Array> = {};
  for (const [n, d] of Object.entries(files)) if (n.startsWith(root)) out[n.slice(root.length)] = d;
  return { files: out, root };
}

/** The files the app keeps for a tool (its web app folder, its client-side script and tests), base64. */
export function bundleOf(m: Manifest, files: Record<string, Uint8Array>): Record<string, string> {
  const want = new Set<string>();
  if (m.frontend.type === 'webapp' && m.frontend.entry) {
    const dir = m.frontend.entry.includes('/') ? m.frontend.entry.slice(0, m.frontend.entry.lastIndexOf('/') + 1) : '';
    for (const n of Object.keys(files)) if (!dir || n.startsWith(dir)) want.add(n);
  }
  if (m.backend.script) { want.add(m.backend.script); if (files[m.tests]) want.add(m.tests); }
  const out: Record<string, string> = {};
  let size = 0;
  for (const n of [...want].sort()) {
    if (!files[n]) continue;
    size += files[n].length;
    if (size > LIMITS.bundleBytes) throw new Error(`The tool's frontend and script are larger than ${LIMITS.bundleBytes / 1_000_000} MB. Keep the web app's folder small (no source maps or node_modules).`);
    out[n] = toB64(files[n]);
  }
  return out;
}

/** Whether the local engine is needed to add or run this tool. */
export const needsEngine = (m: Manifest) => engineOnly({ pkg: { manifest: m, source: { kind: 'manifest', ref: '' } } });

const engineUnavailable = (what: string) => new Error(HOSTED
  ? `${what} needs the Devvy engine on your computer: use the desktop app or the editor extension. The web app adds only client-side tools and remote services.`
  : `${what} needs the Devvy engine on your computer, and it is not running. Start the desktop app (or the engine) and try again.`);

async function engineCall<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (HOSTED) throw engineUnavailable('This');
  try { return await api.json<T>(method, path, body); }
  catch (e) {
    if (e instanceof BackendDown) throw engineUnavailable('This');
    const err = engineError(e);
    if (err.code === 'invalid_manifest') throw new InvalidTool(err.message.split('\n').slice(1).map((l) => l.replace(/^•\s*/, '')).filter(Boolean));
    throw new Error(err.message);
  }
}

/** The app's record of a tool: one per manifest id. Adding the same id again updates it (and keeps its place). */
export function draftFor(m: Manifest, source: PackageSource, extra: { bundle?: Record<string, string>; engine?: boolean; sha256?: string } = {}): UserToolDef {
  return {
    id: `pkg-${m.id}`, kind: 'package', name: m.name, description: m.description,
    inputLanguage: 'plaintext', outputLanguage: 'plaintext', options: [], code: '',
    pkg: { manifest: m, source, ...extra },
  };
}

/** Save it in My tools: replaces the tool with the same manifest id, or adds it. */
export function saveTool(def: UserToolDef): { replaced: boolean } {
  const s = useStore.getState();
  const at = s.userTools.findIndex((t) => t.pkg?.manifest.id === def.pkg!.manifest.id || t.id === def.id);
  if (at >= 0) {
    const list = s.userTools.slice();
    list[at] = { ...def, id: s.userTools[at].id };
    s.saveUserTools(list);
    return { replaced: true };
  }
  s.saveUserTools([...s.userTools, def]);
  return { replaced: false };
}

/** A tool already in the engine's library (added by `devvy-tool dev`, a folder, Git or a zip), into My tools. */
export async function fromEngine(t: EngineTool, source?: PackageSource): Promise<AddResult> {
  if (t.problem) throw new Error(t.problem);
  const m = t.manifest;
  const v = validateManifest(m);
  if (!v.ok || !v.manifest) throw new InvalidTool(v.issues);
  let bundle: Record<string, string> | undefined;
  if (m.frontend.type === 'webapp' || m.backend.script) bundle = (await engineCall<{ files: Record<string, string> }>('GET', `/studio/toolhost/tools/${encodeURIComponent(m.id)}/bundle`)).files;
  const src: PackageSource = source ?? { kind: (t.source?.kind as PackageSource['kind']) ?? 'folder', ref: t.source?.ref ?? '' };
  const def = draftFor(v.manifest, src, { bundle, engine: true });
  return { def, engine: t, replaced: saveTool(def).replaced };
}

export async function engineTools(): Promise<EngineTool[]> {
  return (await engineCall<{ tools: EngineTool[] }>('GET', '/studio/toolhost/tools')).tools;
}

export async function addFromFolder(path: string): Promise<AddResult> {
  if (!path.trim()) throw new Error('Type the folder\'s path on this computer.');
  const { tool } = await engineCall<{ tool: EngineTool }>('POST', '/studio/toolhost/install', { source: { kind: 'folder', path: path.trim(), dev: true } });
  return fromEngine(tool, { kind: 'folder', ref: path.trim() });
}

export async function addFromGit(url: string, ref = ''): Promise<AddResult> {
  const { tool } = await engineCall<{ tool: EngineTool }>('POST', '/studio/toolhost/install', { source: { kind: 'git', url: url.trim(), ref: ref.trim() } });
  return fromEngine(tool, { kind: 'git', ref: ref.trim() ? `${url.trim()}#${ref.trim()}` : url.trim() });
}

/** A zip (a `devvy-tool pack` package, or a zip of the tool's folder). `expected` is a catalog's sha256. */
export async function addFromZip(zip: Uint8Array, name: string, opts: { expected?: string; catalog?: string } = {}): Promise<AddResult> {
  const sha = await sha256Hex(zip);
  if (opts.expected && sha !== opts.expected.toLowerCase()) throw new Error(`The package's checksum does not match ${opts.catalog ? 'the catalog' : 'the one expected'}. It was changed after it was published: not installed.`);
  const { files } = readPackage(zip);
  const v = validateManifest(JSON.parse(new TextDecoder().decode(files[MANIFEST_FILE])), { files: new Set(Object.keys(files)) });
  if (!v.ok || !v.manifest) throw new InvalidTool(v.issues);
  const m = v.manifest;
  const source: PackageSource = opts.catalog ? { kind: 'catalog', ref: name, catalog: opts.catalog } : { kind: 'zip', ref: name };
  if (needsEngine(m)) {
    const { tool } = await engineCall<{ tool: EngineTool }>('POST', '/studio/toolhost/install', { source: { kind: 'zip', base64: toB64(zip), name, ...(opts.expected ? { sha256: sha } : {}), ...(opts.catalog ? { catalog: opts.catalog } : {}) } });
    const r = await fromEngine(tool, source);
    if (r.def.pkg) { r.def.pkg.sha256 = sha; saveTool(r.def); }
    return r;
  }
  const def = draftFor(m, source, { bundle: bundleOf(m, files), sha256: sha });
  return { def, replaced: saveTool(def).replaced };
}

/** A manifest on its own: a remote HTTP service, or a local one started by a command already on the computer. */
export async function addFromManifest(text: string): Promise<AddResult> {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new InvalidTool(['file: is not valid JSON'], 'This is not a devvy-tool.json'); }
  const v = validateManifest(data, { files: new Set([MANIFEST_FILE]) });
  if (!v.ok || !v.manifest) throw new InvalidTool(v.issues);
  const m = v.manifest;
  if (m.frontend.type === 'webapp' || m.backend.script) throw new Error('This tool has files of its own (a web app or a script). Add its folder, a zip or its Git URL instead of the manifest alone.');
  if (needsEngine(m)) {
    const { tool } = await engineCall<{ tool: EngineTool }>('POST', '/studio/toolhost/install', { source: { kind: 'manifest', manifest: data } });
    return fromEngine(tool, { kind: 'manifest', ref: m.id });
  }
  const def = draftFor(m, { kind: 'manifest', ref: m.id });
  return { def, replaced: saveTool(def).replaced };
}

const subsetEqual = (want: unknown, got: unknown): boolean => {
  if (want && typeof want === 'object' && !Array.isArray(want)) return !!got && typeof got === 'object' && Object.entries(want).every(([k, v]) => subsetEqual(v, (got as Record<string, unknown>)[k]));
  if (Array.isArray(want)) return Array.isArray(got) && want.length === got.length && want.every((v, i) => subsetEqual(v, got[i]));
  return want === got;
};

/** Run a client-side tool's contract tests (tests/contract.json) in the sandbox. */
export async function testInSandbox(def: UserToolDef): Promise<Check[]> {
  const m = def.pkg!.manifest;
  const checks: Check[] = [{ name: 'devvy-tool.json is valid', ok: true, detail: `${m.id} ${m.version}` }];
  const src = def.pkg!.bundle?.[m.tests];
  if (!src) { checks.push({ name: 'contract tests file', ok: true, detail: `no ${m.tests}: nothing more to check`, skipped: true }); return checks; }
  let cases: { name?: string; inputs?: Record<string, unknown>; options?: Record<string, unknown>; files?: unknown; expect?: { outputs?: unknown; error?: unknown } }[] = [];
  try { cases = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(src), (c) => c.charCodeAt(0)))).cases ?? []; }
  catch { checks.push({ name: 'contract tests file', ok: false, detail: `${m.tests} is not valid JSON` }); return checks; }
  for (const c of cases) {
    const name = c.name ?? 'case';
    if (c.files) { checks.push({ name, ok: true, detail: 'uses files: run it with devvy-tool test', skipped: true }); continue; }
    let reply: Reply;
    try { reply = await viaSandbox(def, { inputs: c.inputs ?? {}, options: { ...Object.fromEntries(m.options.map((o) => [o.id, o.default])), ...(c.options ?? {}) } }, {}); }
    catch (e) { checks.push({ name, ok: false, detail: (e as Error).message }); continue; }
    if (c.expect?.error) { checks.push({ name, ok: typeof reply.error === 'string', detail: typeof reply.error === 'string' ? `error: ${reply.error}` : 'expected an error' }); continue; }
    if (typeof reply.error === 'string') { checks.push({ name, ok: false, detail: `error: ${reply.error}` }); continue; }
    const ok = !c.expect?.outputs || subsetEqual(c.expect.outputs, reply.outputs);
    checks.push({ name, ok, detail: ok ? '' : `outputs ${JSON.stringify(reply.outputs)} do not match ${JSON.stringify(c.expect?.outputs)}` });
  }
  return checks;
}

/** The live test panel: the engine's checks (health, manifest, token, contract cases), or the sandbox's. */
export async function testTool(def: UserToolDef, secrets: Record<string, string> = {}): Promise<Check[]> {
  const m = def.pkg!.manifest;
  if (m.backend.type === 'none') return testInSandbox(def);
  if (!def.pkg!.engine) return [{ name: 'engine', ok: true, detail: 'A remote service added without the engine: run the tool to try it, or test it with devvy-tool test.', skipped: true }];
  return (await engineCall<{ checks: Check[] }>('POST', `/studio/toolhost/tools/${encodeURIComponent(m.id)}/test`, { secrets })).checks;
}

/** Remove it from My tools and, when the engine has it, from the engine's library. */
export async function removeTool(def: UserToolDef): Promise<void> {
  const s = useStore.getState();
  s.saveUserTools(s.userTools.filter((t) => t.id !== def.id));
  if (def.pkg?.engine && !HOSTED) await api.json('DELETE', `/studio/toolhost/tools/${encodeURIComponent(def.pkg.manifest.id)}`).catch(() => { /* already gone, or engine off */ });
}

export const requiresTrust = needsTrust;
