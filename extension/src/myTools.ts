/**
 * The user's own tools (My Tools in Devvy Studio), so the sidebar can name a saved item of one and
 * open it in a tool tab like any other tool.
 *
 * The extension does not keep My Tools itself: the app does, in its saved state (studio/src/state/store.ts,
 * `userTools`). That state reaches the extension two ways, and both are read here:
 * - the app's saved data file (userStore.ts), item `ls` / `devvy-studio-v2`, which every Devvy view keeps
 *   in step, so the list is known before any view opens;
 * - the `shared` message a view sends when what every view shares changes (appHost.ts), which is newer.
 */
import * as vscode from 'vscode';
import type { TabTarget } from './browse';
import type { StoreItem } from './userStore';

/** Where the app keeps its saved state (studio/src/state/store.ts STORE_NAME, in localStorage). */
export const APP_STATE_KEY = 'devvy-studio-v2';
const LS_NS = 'ls';

export interface MyTool { id: string; name: string; kind: 'script' | 'http' | 'webapp' }

/** The icon the app gives each kind (studio/src/usertools/convert.ts). */
const ICON: Record<MyTool['kind'], string> = { script: 'Wrench', http: 'Send', webapp: 'AppWindow' };
const HUE = 160;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * The user's tools in the app's saved state: the JSON as saved (`{state: {...}}`) or the state itself.
 * Undefined when it is not a saved state with a list of tools.
 */
export function myToolsIn(value: unknown): MyTool[] | undefined {
  let v = value;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return undefined; } }
  if (!isObj(v)) return undefined;
  const state = isObj(v.state) ? v.state : v;
  if (!Array.isArray(state.userTools)) return undefined;
  return state.userTools
    .filter((t): t is Record<string, unknown> => isObj(t) && typeof t.id === 'string' && /^[\w.-]{1,120}$/.test(t.id))
    .map((t) => ({
      id: t.id as string,
      name: typeof t.name === 'string' && t.name.trim() ? t.name.trim() : 'Untitled tool',
      kind: t.kind === 'http' || t.kind === 'webapp' ? t.kind : 'script',
    }));
}

export class MyTools {
  private fromViews: MyTool[] | undefined;
  private last = '';
  private readonly changed = new vscode.EventEmitter<void>();
  /** The list changed (a tool was added, renamed or deleted). */
  readonly onDidChange = this.changed.event;

  constructor(private readonly store: () => { list(): StoreItem[] }) {}

  list(): MyTool[] {
    if (this.fromViews) return this.fromViews;
    try {
      const it = this.store().list().find((i) => i.ns === LS_NS && i.key === APP_STATE_KEY);
      return (it && myToolsIn(it.value)) ?? [];
    } catch { return []; }
  }

  find(id: string): MyTool | undefined { return this.list().find((t) => t.id === id); }

  /** The tool tab one of the user's tools opens in. */
  target(slug: string): TabTarget | undefined {
    const t = this.find(slug);
    return t ? { key: t.id, title: t.name, icon: ICON[t.kind], hue: HUE } : undefined;
  }

  /** A Devvy view's shared state changed (the `shared` message). */
  noteShared(name: string, value: string) {
    if (name !== APP_STATE_KEY) return;
    const list = myToolsIn(value);
    if (!list) return;
    this.fromViews = list;
    this.check();
  }

  /** The saved data file may have changed. */
  check() {
    const now = JSON.stringify(this.list());
    if (now === this.last) return;
    this.last = now;
    this.changed.fire();
  }
}

let instance: MyTools | undefined;
/** The one list, read from the app's saved data file. Set up by extension.ts. */
export const myTools = (): MyTools | undefined => instance;
export function setMyTools(m: MyTools) { instance = m; m.check(); }
