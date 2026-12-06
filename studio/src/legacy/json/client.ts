/**
 * Page side of the JSON worker. Calls are promises; a call made with a `latest` key replaces
 * an older call with the same key that has not been answered yet, so typing never queues up
 * work. A run that has been busy for a while is stopped by restarting the worker and loading
 * the documents again.
 */
import { JsonEngine } from './engine';

export class Superseded extends Error { constructor() { super('superseded'); this.name = 'Superseded'; } }
export const isSuperseded = (e: unknown) => (e as Error)?.name === 'Superseded';

interface Pending { id: number; op: string; args: any; latest?: string; resolve: (v: any) => void; reject: (e: Error) => void; sentAt: number }
const STUCK_MS = 2500;

export class JsonClient {
  private worker: Worker | null = null;
  private local: JsonEngine | null = null;
  private seq = 0;
  private inFlight: Pending | null = null;
  private queue: Pending[] = [];
  private loads = new Map<string, any>();
  private dead = false;

  constructor() { this.start(); }

  private start() {
    try {
      this.worker = new Worker(new URL('./json.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent) => this.settle(e.data);
      this.worker.onerror = (e) => { const p = this.inFlight; this.inFlight = null; p?.reject(new Error(e.message || 'The JSON worker stopped.')); this.pump(); };
    } catch { this.worker = null; this.local = new JsonEngine(); }
  }

  private settle(msg: { id: number; ok: boolean; result?: any; error?: string }) {
    const p = this.inFlight;
    if (!p || p.id !== msg.id) return;
    this.inFlight = null;
    if (msg.ok) p.resolve(msg.result); else p.reject(new Error(msg.error));
    this.pump();
  }

  private pump() {
    if (this.inFlight || this.dead) return;
    const p = this.queue.shift();
    if (!p) return;
    this.inFlight = p; p.sentAt = Date.now();
    if (this.worker) this.worker.postMessage({ id: p.id, op: p.op, args: p.args });
    else this.local!.call(p.op, p.args).then((result) => this.settle({ id: p.id, ok: true, result }), (e) => this.settle({ id: p.id, ok: false, error: String(e?.message ?? e) }));
  }

  /** Stop whatever the worker is doing and bring the loaded documents back. */
  private restart() {
    if (!this.worker) return;
    this.worker.terminate();
    const stuck = this.inFlight; this.inFlight = null;
    stuck?.reject(new Superseded());
    this.start();
    const reload: Pending[] = [...this.loads.values()].map((args) => ({ id: ++this.seq, op: 'load', args, resolve: () => {}, reject: () => {}, sentAt: 0 }));
    this.queue = [...reload, ...this.queue.filter((q) => q.op !== 'load')];
  }

  call<T = any>(op: string, args: any = {}, latest?: string): Promise<T> {
    if (this.dead) return Promise.reject(new Superseded());
    if (op === 'load') this.loads.set(args.slot, args);
    if (op === 'drop') this.loads.delete(args.slot);
    return new Promise<T>((resolve, reject) => {
      const p: Pending = { id: ++this.seq, op, args, latest, resolve, reject, sentAt: 0 };
      if (latest) {
        this.queue = this.queue.filter((q) => { if (q.latest === latest) { q.reject(new Superseded()); return false; } return true; });
        const cur = this.inFlight;
        if (cur && cur.latest === latest) {
          if (this.worker && Date.now() - cur.sentAt > STUCK_MS) { this.queue.push(p); this.restart(); this.pump(); return; }
          // let it finish, but nobody is waiting for the answer any more
          const stale = cur.reject; cur.resolve = () => {}; cur.reject = () => {}; stale(new Superseded());
        }
      }
      this.queue.push(p);
      this.pump();
    });
  }

  dispose() {
    this.dead = true;
    this.worker?.terminate();
    this.inFlight?.reject(new Superseded());
    this.queue.forEach((q) => q.reject(new Superseded()));
    this.queue = []; this.inFlight = null; this.loads.clear();
  }
}
