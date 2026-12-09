/**
 * The app's saved data, kept by the extension in the Devvy data folder (the one the engine and the
 * desktop app use), so it needs no engine and outlives the extension: uninstalling, reinstalling or
 * VS Code clearing its own storage loses nothing. Only deleting the folder removes it.
 *
 * The page keeps its working copy in the webview's storage and swaps items with this file the way it
 * does with the engine's database (studio/src/platform/persist.ts): each item carries the time it
 * was last changed, and the newer one wins. A deletion is kept as an item with no value, so it
 * reaches the other copies too.
 *
 * Favourites and recent tools, which the extension itself keeps in VS Code's state, are copied here
 * as well and put back if VS Code's state comes back empty.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { dataDir } from './engineUtil';

export interface StoreItem { ns: string; key: string; value: unknown; updated: number }
interface FileShape { version: 1; items: Record<string, StoreItem> }

export const STORE_FILE = 'vscode-saved-data.json';
const id = (it: { ns: string; key: string }) => `${it.ns}/${it.key}`;

export class UserStore {
  private items: Record<string, StoreItem> | undefined;
  private writing: Promise<void> = Promise.resolve();

  constructor(readonly dir: string = dataDir()) {}

  get file() { return path.join(this.dir, STORE_FILE); }

  private load(): Record<string, StoreItem> {
    if (this.items) return this.items;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as FileShape;
      this.items = raw && typeof raw.items === 'object' && raw.items ? raw.items : {};
    } catch (e) {
      // A damaged file is kept aside, never overwritten silently.
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT' && fs.existsSync(this.file)) {
        try { fs.renameSync(this.file, `${this.file}.damaged-${Date.now()}`); } catch { /* left as it is */ }
      }
      this.items = {};
    }
    return this.items;
  }

  list(): StoreItem[] { return Object.values(this.load()); }

  /** Take the newer of each item; returns how many changed. Written to disk before it resolves. */
  async put(items: StoreItem[]): Promise<number> {
    const all = this.load();
    let n = 0;
    for (const it of items) {
      if (!it || typeof it.ns !== 'string' || typeof it.key !== 'string' || typeof it.updated !== 'number') continue;
      const have = all[id(it)];
      if (have && have.updated >= it.updated) continue;
      all[id(it)] = { ns: it.ns, key: it.key, value: it.value ?? null, updated: it.updated };
      n++;
    }
    if (n) await this.save();
    return n;
  }

  /** One write at a time; each one whole, to a temporary file first, so a crash never leaves half a file. */
  private save(): Promise<void> {
    this.writing = this.writing.catch(() => undefined).then(async () => {
      await fs.promises.mkdir(this.dir, { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      await fs.promises.writeFile(tmp, JSON.stringify({ version: 1, items: this.items ?? {} } satisfies FileShape), { mode: 0o600 });
      await fs.promises.rename(tmp, this.file);
    });
    return this.writing;
  }

  /** The page's requests: {op: 'get'} or {op: 'put', items}. */
  async handle(params: Record<string, unknown>): Promise<unknown> {
    if (params.op === 'get') return { items: this.list() };
    if (params.op === 'put') return { saved: await this.put(Array.isArray(params.items) ? params.items as StoreItem[] : []) };
    throw new Error('Unknown store request');
  }
}

let instance: UserStore | undefined;
export const userStore = (): UserStore => (instance ??= new UserStore());

/** VS Code state keys the extension keeps (favourites, recent tools, the last tool run). */
const STATE_NS = 'vscode-state';

/**
 * Put VS Code's own state back from the file when it is empty (after a reinstall), then keep the file
 * in step with it.
 */
export async function keepExtensionState(context: vscode.ExtensionContext, keys: string[], store = userStore()): Promise<void> {
  const saved = new Map(store.list().filter((i) => i.ns === STATE_NS).map((i) => [i.key, i]));
  for (const k of keys) {
    const s = saved.get(k);
    // Not awaited: VS Code sets the value at once (saving it follows), so views built next see it.
    if (context.globalState.get(k) === undefined && s && s.value !== null) void context.globalState.update(k, s.value);
  }
  let last = JSON.stringify(keys.map((k) => context.globalState.get(k) ?? null));
  const copy = async () => {
    const now = JSON.stringify(keys.map((k) => context.globalState.get(k) ?? null));
    if (now === last) return;
    last = now;
    const t = Date.now();
    await store.put(keys.filter((k) => context.globalState.get(k) !== undefined).map((k) => ({ ns: STATE_NS, key: k, value: context.globalState.get(k), updated: t })));
  };
  await store.put(keys.filter((k) => context.globalState.get(k) !== undefined && !saved.has(k)).map((k) => ({ ns: STATE_NS, key: k, value: context.globalState.get(k), updated: Date.now() })));
  // Often, and cheap when nothing changed: VS Code may not get to save its own copy if it is closed hard.
  const timer = setInterval(() => { void copy().catch(() => undefined); }, 2_000);
  context.subscriptions.push({ dispose: () => { clearInterval(timer); void copy().catch(() => undefined); } });
}
