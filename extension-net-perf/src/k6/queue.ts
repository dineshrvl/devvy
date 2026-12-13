/**
 * The run queue: runs wait their turn, at most `concurrency` at once (1 = one after another). Each item
 * can be cancelled while queued or stopped while running; finished items can be run again (the same or
 * another scenario), and a batch (a folder or collection run) can rerun only what failed.
 */
import { randomBytes } from 'node:crypto';
import type { RunStatus } from './results';

export interface RunTarget {
  /** A collection test, or an ad-hoc script (the builder, a file in the editor). */
  collectionId?: string;
  testId?: string;
  scenario?: string;
  environment?: string;
  /** For ad-hoc runs: the script (path or content is resolved by the executor). */
  scriptPath?: string;
  label: string;
}

export interface QueueItem extends RunTarget {
  id: string;
  batchId?: string;
  status: RunStatus;
  queuedAt: string;
  startedAt?: string;
  finishedAt?: string;
  runId?: string;
  message?: string;
  tags: string[];
  notes: string;
}

export interface Execution { done: Promise<{ status: RunStatus; runId?: string; message?: string }>; stop(): void }
export type Executor = (item: QueueItem) => Execution | Promise<Execution>;

const id = () => randomBytes(6).toString('hex');
const FINISHED: RunStatus[] = ['passed', 'failed', 'stopped', 'error', 'cancelled'];

export class RunQueue {
  items: QueueItem[] = [];
  private running = new Map<string, Execution>();
  private stopRequested = new Set<string>();
  private listeners: ((items: QueueItem[]) => void)[] = [];

  constructor(private exec: Executor, public concurrency = 1, private keepFinished = 50) {}

  onChange(fn: (items: QueueItem[]) => void) { this.listeners.push(fn); return { dispose: () => { this.listeners = this.listeners.filter((l) => l !== fn); } }; }
  private changed() { for (const l of this.listeners) l(this.items); }

  /** Add runs; a list of more than one becomes a batch. Returns the items. */
  enqueue(targets: RunTarget[], o: { tags?: string[]; notes?: string; batchId?: string } = {}): QueueItem[] {
    const batchId = o.batchId ?? (targets.length > 1 ? id() : undefined);
    const now = new Date().toISOString();
    const added = targets.map((t) => ({ ...t, id: id(), batchId, status: 'queued' as RunStatus, queuedAt: now, tags: o.tags ?? [], notes: o.notes ?? '' }));
    this.items.push(...added);
    this.trim();
    this.changed();
    this.pump();
    return added;
  }

  setConcurrency(n: number) { this.concurrency = Math.max(1, Math.min(16, Math.round(n) || 1)); this.pump(); }

  cancel(itemId: string) {
    const it = this.items.find((i) => i.id === itemId);
    if (!it) return;
    if (it.status === 'queued') { it.status = 'cancelled'; it.finishedAt = new Date().toISOString(); this.changed(); }
    else if (it.status === 'running') { this.stopRequested.add(it.id); this.running.get(it.id)?.stop(); }
  }

  /** Cancel everything queued and stop everything running. */
  stopAll() { for (const it of this.items) if (it.status === 'queued' || it.status === 'running') this.cancel(it.id); }

  rerun(itemId: string, scenario?: string): QueueItem | undefined {
    const it = this.items.find((i) => i.id === itemId);
    if (!it) return undefined;
    return this.enqueue([{ collectionId: it.collectionId, testId: it.testId, scenario: scenario ?? it.scenario, environment: it.environment, scriptPath: it.scriptPath, label: it.label }], { tags: it.tags, notes: it.notes })[0];
  }

  /** Run again the items of a batch that did not pass. */
  rerunFailed(batchId: string): QueueItem[] {
    const failed = this.items.filter((i) => i.batchId === batchId && FINISHED.includes(i.status) && i.status !== 'passed');
    if (!failed.length) return [];
    return this.enqueue(failed.map((i) => ({ collectionId: i.collectionId, testId: i.testId, scenario: i.scenario, environment: i.environment, scriptPath: i.scriptPath, label: i.label })), { tags: failed[0].tags, notes: failed[0].notes });
  }

  clearFinished() { this.items = this.items.filter((i) => !FINISHED.includes(i.status)); this.changed(); }

  get active() { return this.items.filter((i) => i.status === 'running').length; }

  private trim() {
    const done = this.items.filter((i) => FINISHED.includes(i.status));
    if (done.length > this.keepFinished) { const drop = new Set(done.slice(0, done.length - this.keepFinished)); this.items = this.items.filter((i) => !drop.has(i)); }
  }

  private pump() {
    while (this.active < this.concurrency) {
      const next = this.items.find((i) => i.status === 'queued');
      if (!next) return;
      next.status = 'running';
      next.startedAt = new Date().toISOString();
      this.changed();
      void this.start(next);
    }
  }

  private async start(it: QueueItem) {
    try {
      const ex = await this.exec(it);
      this.running.set(it.id, ex);
      if (this.stopRequested.has(it.id)) ex.stop();
      const r = await ex.done;
      it.status = r.status; it.runId = r.runId; it.message = r.message;
    } catch (e) {
      it.status = 'error'; it.message = (e as Error).message;
    } finally {
      this.running.delete(it.id);
      this.stopRequested.delete(it.id);
      it.finishedAt = new Date().toISOString();
      this.trim();
      this.changed();
      this.pump();
    }
  }

  /** Resolves when nothing is queued or running. */
  idle(): Promise<void> {
    return new Promise((resolve) => {
      const check = () => { if (!this.items.some((i) => i.status === 'queued' || i.status === 'running')) { sub.dispose(); resolve(); } };
      const sub = this.onChange(check);
      check();
    });
  }
}
