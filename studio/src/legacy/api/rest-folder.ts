/**
 * API Client: keep the collection in a folder of files (rest-files.ts), in step with the app.
 *
 * - Desktop app: the folder is read and written with the file-system plugin (the folder picked in
 *   the Open/Save dialog is added to the app's file scope, and remembered across restarts).
 * - VS Code: the extension reads and writes it (extension/src/restFolder.ts), only inside folders
 *   the user picked or the workspace.
 * - Web app: no folder access; the same files go in and out as a .zip (`exportZip`, `importZip`).
 *
 * How the two stay in step (`FolderSync`): the app's collection is still kept in app storage as
 * before; the link adds the folder. A change in the app (a save, a rename) writes only the files it
 * changed. The folder is read again every few seconds and when the window gets focus; when its
 * files changed (git pull, a branch switch, an edit in another editor) the app loads them. If the
 * files changed while the app has changes not written yet, the user chooses: load the files (the
 * app's changes are dropped) or keep the app's version (written over the files).
 *
 * Environments: those of the app whose names match a file in environments/ (and, when a collection
 * is first saved to a folder, every environment with variables). Secret variables keep their value
 * in the app's secure store; the files hold only their names.
 */
import { useStore } from '~/state/store';
import type { Environment, Variable } from '~/core/variables';
import { inHost, hostConfig, request as hostRequest } from '~/platform/host';
import { isDesktop } from '~/platform/files';
import {
  carryIds, describeProblems, readFiles, writeFiles, MANIFEST, ENV_DIR,
  type FileCollection, type FileMap, type FileProblem, type FileVar, type PathHints,
} from './rest-files';
import { COLLECTION_EVENT, isSecretVarName, loadCollection, loadCollectionVars, saveCollection, saveCollectionVars } from './rest-io';

/* ---------------------------------------- where files live ---------------------------------------- */

export interface FolderIO {
  kind: 'desktop' | 'host';
  /** The folder's path, as shown to the user. */
  root: string;
  /** Every YAML file of the collection, by relative path. */
  read(): Promise<FileMap>;
  /** Write (text) or delete (null) files, by relative path. */
  write(changes: Record<string, string | null>): Promise<void>;
}

/** What this app can do with folders: link one (desktop, VS Code), or only zip files (web, other hosts). */
export function folderSupport(): 'folder' | 'zip' {
  if (inHost()) return hostConfig()?.kind === 'vscode' ? 'folder' : 'zip';
  return isDesktop() ? 'folder' : 'zip';
}

const sep = (root: string) => (root.includes('\\') && !root.includes('/') ? '\\' : '/');
const join = (root: string, rel: string) => `${root.replace(/[\\/]+$/, '')}${sep(root)}${rel.split('/').join(sep(root))}`;
const isYaml = (name: string) => /\.ya?ml$/i.test(name);

function desktopIO(root: string): FolderIO {
  return {
    kind: 'desktop', root,
    async read() {
      const fs = await import('@tauri-apps/plugin-fs');
      const files: FileMap = {};
      const walk = async (rel: string, depth: number) => {
        for (const e of await fs.readDir(rel ? join(root, rel) : root)) {
          if (!e.name || e.name.startsWith('.') || e.name === 'node_modules') continue;
          const r = rel ? `${rel}/${e.name}` : e.name;
          if (e.isDirectory) { if (depth < 2) await walk(r, depth + 1); } else if (e.isFile && isYaml(e.name)) files[r] = await fs.readTextFile(join(root, r));
        }
      };
      await walk('', 0);
      return files;
    },
    async write(changes) {
      const fs = await import('@tauri-apps/plugin-fs');
      for (const [rel, text] of Object.entries(changes)) {
        const abs = join(root, rel);
        if (text === null) { if (await fs.exists(abs)) await fs.remove(abs); continue; }
        const dir = rel.includes('/') ? join(root, rel.slice(0, rel.lastIndexOf('/'))) : root;
        if (!(await fs.exists(dir))) await fs.mkdir(dir, { recursive: true });
        await fs.writeTextFile(abs, text);
      }
    },
  };
}

function hostIO(root: string): FolderIO {
  return {
    kind: 'host', root,
    read: async () => (await hostRequest<{ files: FileMap }>('restFolder', { op: 'read', root })).files,
    write: async (changes) => { await hostRequest('restFolder', { op: 'write', root, changes }); },
  };
}

export const ioFor = (kind: FolderIO['kind'], root: string): FolderIO => (kind === 'desktop' ? desktopIO(root) : hostIO(root));

/** Ask the user for a folder. Null when they cancel. */
export async function pickFolder(purpose: 'open' | 'save'): Promise<FolderIO | null> {
  if (inHost()) {
    const got = await hostRequest<{ root: string } | null>('restFolder', { op: 'pick', purpose });
    return got ? hostIO(got.root) : null;
  }
  const { open } = await import('@tauri-apps/plugin-dialog');
  const path = await open({ directory: true, recursive: true, multiple: false, title: purpose === 'open' ? 'Open a collection folder' : 'Save the collection to a folder' });
  return typeof path === 'string' && path ? desktopIO(path) : null;
}

/* ---------------------------------------- the app's side ---------------------------------------- */

/** A variable for the files: secret ones, and ones whose names say they hold a credential (token, apiKey, password...), without their value. */
const toFileVar = (v: Variable): FileVar => (v.secret || isSecretVarName(v.key) ? { key: v.key, value: '', secret: true } : { key: v.key, value: v.value });

/** The app's collection, collection variables and (some) environments, as a FileCollection. */
export function appCollection(name: string, envNames: string[] | 'all'): FileCollection {
  const envs = useStore.getState().envs.filter((e) => (envNames === 'all' ? e.vars.some((v) => v.key) : envNames.includes(e.name)));
  return {
    name, collection: loadCollection(),
    variables: Object.entries(loadCollectionVars()).map(([key, value]) => (isSecretVarName(key) ? { key, value: '', secret: true } : { key, value })),
    environments: envs.map((e) => ({ name: e.name, vars: e.vars.filter((v) => v.key).map(toFileVar) })),
  };
}

let envSeq = 0;
/** Load a collection read from files into the app: collection, collection variables and environments. Returns the path hints for the app's ids. */
export function applyToApp(fc: FileCollection, paths: Required<PathHints>): PathHints {
  const prev = loadCollection();
  const kept = carryIds(prev, fc.collection);
  // carryIds keeps order and length, so the n-th item read is the n-th kept.
  const hints: Required<PathHints> = { requests: {}, folders: {}, environments: paths.environments };
  fc.collection.requests.forEach((r, i) => { if (paths.requests[r.id]) hints.requests[kept.requests[i].id] = paths.requests[r.id]; });
  fc.collection.folders.forEach((f, i) => { if (paths.folders[f.id]) hints.folders[kept.folders[i].id] = paths.folders[f.id]; });
  saveCollection(kept);

  const current = loadCollectionVars();
  const vars: Record<string, string> = {};
  for (const v of fc.variables) vars[v.key] = v.secret ? current[v.key] ?? '' : v.value;
  saveCollectionVars(vars);

  const st = useStore.getState();
  let envs: Environment[] = st.envs;
  for (const fe of fc.environments) {
    const old = envs.find((e) => e.name === fe.name);
    const nextVars = (oldVars: Variable[]) => fe.vars.map((v) => {
      const was = oldVars.find((x) => x.key === v.key);
      // A secret's value stays the app's (the files have none).
      if (v.secret) return was ?? { key: v.key, value: '', secret: true };
      return was && !was.secret && was.value === v.value ? was : { key: v.key, value: v.value };
    });
    if (old) {
      const updated = { ...old, vars: nextVars(old.vars) };
      if (JSON.stringify(updated) !== JSON.stringify(old)) envs = envs.map((e) => (e === old ? updated : e));
    } else envs = [...envs, { id: `env-${Date.now().toString(36)}-${envSeq++}`, name: fe.name, vars: nextVars([]) }];
  }
  if (envs !== st.envs) st.saveEnvs(envs, st.activeEnvId);
  return hints;
}

/* ---------------------------------------- the link ---------------------------------------- */

const LINK_KEY = 'devvy:rest:folder-link';
export interface FolderLink { kind: FolderIO['kind']; root: string; name: string; envs: string[]; hints: PathHints; diskHash: string; appHash: string }
export const loadLink = (): FolderLink | null => { try { const v = JSON.parse(localStorage.getItem(LINK_KEY) ?? 'null'); return v && typeof v.root === 'string' ? v : null; } catch { return null; } };
const saveLink = (l: FolderLink | null) => { try { if (l) localStorage.setItem(LINK_KEY, JSON.stringify(l)); else localStorage.removeItem(LINK_KEY); } catch { /* storage full */ } };

/** A short fingerprint of a set of files (FNV-1a over sorted paths and texts). */
export function filesHash(files: FileMap): string {
  let h = 0x811c9dc5;
  for (const k of Object.keys(files).sort()) for (const ch of `${k}\0${files[k]}\0`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return `${h.toString(16)}:${Object.keys(files).length}`;
}
export const sameFiles = (a: FileMap, b: FileMap) => { const ka = Object.keys(a); return ka.length === Object.keys(b).length && ka.every((k) => b[k] === a[k]); };

/** The writes that take a folder from `from` to `to`: changed or new files, and deletions. */
export function diffFiles(from: FileMap, to: FileMap): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(to)) if (from[k] !== v) out[k] = v;
  for (const k of Object.keys(from)) if (!(k in to)) out[k] = null;
  return out;
}

export type ConflictChoice = 'disk' | 'mine';
export interface SyncEvents {
  /** The folder changed on disk while the app has changes not written: which wins? */
  conflict: () => Promise<ConflictChoice>;
  /** Something to tell the user (loaded, problems in files, an error). */
  notice: (kind: 'info' | 'warning' | 'error', text: string) => void;
  /** The link changed (made, removed, synced): for the screen's label. */
  changed?: () => void;
}

/**
 * Keeps one linked folder and the app in step. `lastDisk` is the folder as last read or written,
 * `lastApp` the app's collection as files at that moment; comparing against them tells which side
 * changed. Pure logic over a FolderIO and the app's storage, so it is tested without a file system.
 */
export class FolderSync {
  lastDisk: FileMap = {};
  lastApp: FileMap = {};
  private busy: Promise<void> = Promise.resolve();
  private timer: ReturnType<typeof setInterval> | null = null;
  private pushTimer: ReturnType<typeof setTimeout> | null = null;
  private stops: (() => void)[] = [];
  /** While true, app changes come from loading the folder and are not written back. */
  private applying = false;

  constructor(readonly io: FolderIO, public link: FolderLink, private ev: SyncEvents) {}

  private appFiles(): FileMap { return writeFiles(appCollection(this.link.name, this.link.envs), this.link.hints); }
  private remember(disk: FileMap, app: FileMap) {
    this.lastDisk = disk; this.lastApp = app;
    this.link = { ...this.link, diskHash: filesHash(disk), appHash: filesHash(app) };
    saveLink(this.link);
    this.ev.changed?.();
  }
  /** One operation at a time. */
  private queue(fn: () => Promise<void>): Promise<void> {
    this.busy = this.busy.then(fn).catch((e) => this.ev.notice('error', `Collection folder ${this.io.root}: ${(e as Error)?.message ?? e}`));
    return this.busy;
  }

  /** Load the folder's files into the app. */
  private load(disk: FileMap): void {
    const { collection, problems, paths } = readFiles(disk);
    reportProblems(problems, this.ev);
    if (problems.some((p) => p.level === 'error' && p.file === MANIFEST)) throw new Error('the folder is not a collection the app can read.');
    this.applying = true;
    try {
      this.link = { ...this.link, name: collection.name, envs: collection.environments.map((e) => e.name) };
      this.link.hints = applyToApp(collection, paths);
    } finally { this.applying = false; }
    this.remember(disk, this.appFiles());
  }
  /** Write the app's version over the folder (only files that differ from what is there). */
  private async overwrite(disk: FileMap, app: FileMap): Promise<void> {
    const changes = diffFiles(disk, app);
    if (Object.keys(changes).length) await this.io.write(changes);
    this.remember(app, app);
  }

  /** Open: the folder's collection replaces the app's. */
  open(): Promise<void> { return this.queue(async () => { this.load(await this.io.read()); }); }
  /** Save: the app's collection is written to the folder (replacing a collection that was there). */
  save(): Promise<void> { return this.queue(async () => { const disk = await this.io.read(); await this.overwrite(disk, this.appFiles()); }); }

  /** After a restart: find out which side changed while the app was closed. */
  resume(): Promise<void> {
    return this.queue(async () => {
      const disk = await this.io.read();
      const app = this.appFiles();
      const diskChanged = filesHash(disk) !== this.link.diskHash;
      const appChanged = filesHash(app) !== this.link.appHash;
      if (!diskChanged && !appChanged) { this.lastDisk = disk; this.lastApp = app; return; }
      if (diskChanged && appChanged && (await this.ev.conflict()) === 'mine') return this.overwrite(disk, app);
      if (diskChanged) return this.load(disk);
      return this.overwrite(disk, app);
    });
  }

  /** The app's collection changed: write the files it changed. */
  push(): Promise<void> {
    return this.queue(async () => {
      if (this.applying) return;
      const app = this.appFiles();
      if (sameFiles(app, this.lastApp)) return;
      const disk = await this.io.read();
      if (!sameFiles(disk, this.lastDisk)) {
        if ((await this.ev.conflict()) === 'disk') return this.load(disk);
        return this.overwrite(disk, app);
      }
      // Only what the app changed: files edited by hand elsewhere keep their own formatting.
      const changes = diffFiles(this.lastApp, app);
      for (const k of Object.keys(changes)) if (changes[k] === null && !(k in disk)) delete changes[k];
      if (Object.keys(changes).length) await this.io.write(changes);
      const next = { ...disk };
      for (const [k, v] of Object.entries(changes)) { if (v === null) delete next[k]; else next[k] = v; }
      this.remember(next, app);
    });
  }

  /** Look at the folder: load it when it changed on disk. */
  poll(): Promise<void> {
    return this.queue(async () => {
      const disk = await this.io.read();
      if (sameFiles(disk, this.lastDisk)) return;
      const app = this.appFiles();
      if (!sameFiles(app, this.lastApp) && (await this.ev.conflict()) === 'mine') return this.overwrite(disk, app);
      this.load(disk);
      this.ev.notice('info', 'The collection was reloaded from its folder.');
    });
  }

  /** Follow app changes and the folder until `stop()`. */
  start(intervalMs = 3000): void {
    const onApp = () => { if (this.applying) return; if (this.pushTimer) clearTimeout(this.pushTimer); this.pushTimer = setTimeout(() => { void this.push(); }, 300); };
    const onFocus = () => { void this.poll(); };
    window.addEventListener(COLLECTION_EVENT, onApp);
    window.addEventListener('focus', onFocus);
    const unsub = useStore.subscribe((s, p) => { if (s.envs !== p.envs) onApp(); });
    this.timer = setInterval(() => { if (document.visibilityState !== 'hidden') void this.poll(); }, intervalMs);
    this.stops = [() => window.removeEventListener(COLLECTION_EVENT, onApp), () => window.removeEventListener('focus', onFocus), unsub];
  }
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.pushTimer) clearTimeout(this.pushTimer);
    this.stops.forEach((f) => f()); this.stops = [];
  }
}

function reportProblems(problems: FileProblem[], ev: SyncEvents) {
  if (!problems.length) return;
  const lines = describeProblems(problems);
  ev.notice(problems.some((p) => p.level === 'error') ? 'error' : 'warning', `${lines.slice(0, 4).join('\n')}${lines.length > 4 ? `\n...and ${lines.length - 4} more.` : ''}`);
}

/* ---------------------------------------- the one active link ---------------------------------------- */

let active: FolderSync | null = null;
export const activeSync = () => active;

/** Link a folder: 'open' loads its collection into the app, 'save' writes the app's into it. */
export async function linkFolder(io: FolderIO, how: 'open' | 'save', ev: SyncEvents, name = 'API collection'): Promise<FolderSync> {
  unlinkFolder();
  const link: FolderLink = { kind: io.kind, root: io.root, name, envs: how === 'save' ? useStore.getState().envs.filter((e) => e.vars.some((v) => v.key)).map((e) => e.name) : [], hints: {}, diskHash: '', appHash: '' };
  const sync = new FolderSync(io, link, ev);
  if (how === 'open') await sync.open(); else await sync.save();
  active = sync;
  sync.start();
  ev.changed?.();
  return sync;
}
/** Pick up the link kept from last time (when the API Client opens). */
export async function resumeLink(ev: SyncEvents): Promise<FolderSync | null> {
  if (active) return active;
  const link = loadLink();
  if (!link || folderSupport() !== 'folder' || (link.kind === 'host') !== inHost()) return null;
  const sync = new FolderSync(ioFor(link.kind, link.root), link, ev);
  active = sync;
  await sync.resume();
  sync.start();
  return sync;
}
/** Stop following the folder. The collection stays in the app; the files stay where they are. */
export function unlinkFolder(): void { active?.stop(); active = null; saveLink(null); }

/** The folder already holds a collection (a devvy.yaml)? */
export async function holdsCollection(io: FolderIO): Promise<boolean> { return MANIFEST in (await io.read()); }

/* ---------------------------------------- zip, for the web app ---------------------------------------- */

/** The collection folder as a .zip (the same files a linked folder holds, under a top folder). */
export async function exportZip(name = 'API collection'): Promise<Blob> {
  const files = writeFiles(appCollection(name, 'all'));
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const top = name.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'devvy';
  for (const [rel, text] of Object.entries(files)) zip.file(`${top}/${rel}`, text);
  return zip.generateAsync({ type: 'blob', mimeType: 'application/zip' });
}
/** Read a .zip of a collection folder (devvy.yaml at its top, or in one folder inside it). */
export async function readZip(data: Blob | ArrayBuffer | Uint8Array): Promise<{ collection: FileCollection; problems: FileProblem[]; paths: Required<PathHints> }> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(data);
  const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
  const manifest = names.filter((n) => n.split('/').pop() === MANIFEST).sort((a, b) => a.split('/').length - b.split('/').length)[0];
  if (!manifest) return readFiles({});
  const prefix = manifest.slice(0, manifest.length - MANIFEST.length);
  const files: FileMap = {};
  for (const n of names) {
    if (!n.startsWith(prefix) || !isYaml(n)) continue;
    const rel = n.slice(prefix.length);
    if (rel.split('/').length > 2 || rel.split('/').some((p) => p.startsWith('.'))) continue;
    files[rel] = await zip.files[n].async('string');
  }
  return readFiles(files);
}
/** Import a .zip into the app, replacing its collection. */
export async function importZip(data: Blob | ArrayBuffer | Uint8Array): Promise<{ name: string; requests: number; environments: number; problems: FileProblem[] }> {
  const { collection, problems, paths } = await readZip(data);
  if (problems.some((p) => p.level === 'error' && p.file === MANIFEST)) throw new Error(describeProblems(problems)[0]);
  applyToApp(collection, paths);
  return { name: collection.name, requests: collection.collection.requests.length, environments: collection.environments.length, problems };
}

export { ENV_DIR };
