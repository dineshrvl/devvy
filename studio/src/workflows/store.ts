/** The list of saved workflows, shared by the Workflows screen and the sidebar pane. */
import { create } from 'zustand';
import type { Workflow } from './model';
import { deleteWorkflow, listWorkflows, saveWorkflow } from './storage';

interface WfState {
  list: Workflow[];
  loaded: boolean;
  /** A workflow the sidebar asked the screen to open. */
  openRequest: { id: string; at: number } | null;
  /** The workflow the Workflows screen in front shows: the sidebar's list marks it. */
  shown: string | null;
  load(): Promise<void>;
  upsert(wf: Workflow, opts?: { version?: boolean; now?: boolean }): void;
  remove(id: string): Promise<void>;
  requestOpen(id: string): void;
  setShown(id: string | null): void;
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();

export const useWorkflows = create<WfState>()((set, get) => ({
  list: [], loaded: false, openRequest: null, shown: null,
  async load() {
    if (get().loaded) return;
    const list = await listWorkflows();
    // Keep anything created before loading finished.
    const mine = get().list.filter((w) => !list.some((x) => x.id === w.id));
    set({ list: [...mine, ...list], loaded: true });
  },
  upsert(wf, opts = {}) {
    const next = { ...wf, updatedAt: Date.now() };
    const list = get().list;
    set({ list: list.some((w) => w.id === wf.id) ? list.map((w) => (w.id === wf.id ? next : w)) : [next, ...list] });
    clearTimeout(timers.get(wf.id));
    const write = () => { timers.delete(wf.id); saveWorkflow(get().list.find((w) => w.id === wf.id) ?? next, { version: opts.version }).catch(() => undefined); };
    if (opts.now) write(); else timers.set(wf.id, setTimeout(write, 400));
  },
  async remove(id) {
    clearTimeout(timers.get(id));
    set({ list: get().list.filter((w) => w.id !== id) });
    await deleteWorkflow(id).catch(() => undefined);
  },
  requestOpen(id) { set({ openRequest: { id, at: Date.now() } }); },
  setShown(id) { if (get().shown !== id) set({ shown: id }); },
}));
