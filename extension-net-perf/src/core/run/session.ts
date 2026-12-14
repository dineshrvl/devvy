/**
 * A Test Plan run as the UI sees it, whether k6 runs here or on several nodes: its state, live statistics,
 * the bounded View Results Tree samples and the log tail. A session belongs to the host process (the
 * extension host or the CLI), not to a page: a page that closes and opens again reattaches to it.
 * Pages get one aggregated tick per second, never per-request data; a recorded sample's full request and
 * response are sent only when the page asks for that one sample.
 */
import { PlanStats, type PlanTick } from './planStats';

export interface RecordedSample {
  id: number; source: string; t: number; label: string; kind: string; ok: boolean; code: string; message: string;
  time: number; latency?: number; connect?: number; url?: string; method?: string; vu?: number; iter?: number; bytes?: number; sentBytes?: number;
  reqHeaders?: Record<string, unknown>; reqBody?: string; resHeaders?: Record<string, unknown>; body?: string;
  assertions?: { name: string; failure: boolean; message: string }[]; vars?: Record<string, string>;
}
export type SampleHead = Pick<RecordedSample, 'id' | 'source' | 't' | 'label' | 'kind' | 'ok' | 'code' | 'time'>;

export type RunState = 'starting' | 'running' | 'stopping' | 'passed' | 'failed' | 'stopped' | 'error' | 'interrupted';
export const FINAL_STATES: RunState[] = ['passed', 'failed', 'stopped', 'error', 'interrupted'];

/** View Results Tree bounds: samples kept, bytes per body, bytes in all. */
export interface SampleLimits { max: number; bodyBytes: number; totalBytes: number }
export const DEFAULT_SAMPLE_LIMITS: SampleLimits = { max: 200, bodyBytes: 64 * 1024, totalBytes: 8 * 1024 * 1024 };
const cut = (s: unknown, n: number) => { const t = typeof s === 'string' ? s : s === undefined ? undefined : JSON.stringify(s); return t !== undefined && t.length > n ? `${t.slice(0, n)}\n… (cut at ${Math.round(n / 1024)} KB)` : t; };

export interface ThresholdOutcome { metric: string; expr: string; ok: boolean | null }

export interface SessionTick {
  id: string; name: string; state: RunState; startedAt: string; finishedAt?: string; mode: 'local' | 'distributed';
  stats: PlanTick; samples: SampleHead[]; samplesTotal: number; samplesDropped?: string; log: string[]; message?: string; thresholds: ThresholdOutcome[];
  nodes?: { name: string; state: string; vus: number; segment: string; message?: string }[]; workDir?: string; reportPath?: string;
}

export class RunSession {
  stats = new PlanStats();
  samples: RecordedSample[] = [];
  private logLines: string[] = [];
  private seq = 0;
  state: RunState = 'starting';
  finishedAt?: string;
  message?: string;
  thresholds: ThresholdOutcome[] = [];
  nodes?: SessionTick['nodes'];
  reportPath?: string;
  readonly startedAt = new Date().toISOString();
  private listeners = new Set<(final?: boolean) => void>();
  /** Set by the executor. */
  stopFn: (hard: boolean) => void = () => undefined;
  /** Set by the executor: end everything now (the editor is closing); resolves when nothing is left. */
  abortFn: () => Promise<void> = async () => undefined;
  limits: SampleLimits;
  private sampleBytes = 0;
  /** Why the View Results Tree stopped recording (full, memory). */
  samplesDropped?: string;
  /** Resolves when the run has finished (any final state). */
  readonly done: Promise<void>;
  private resolveDone!: () => void;
  /** Extra data for a plan run kept by the host (plan key for one-run-per-plan). */
  planKey?: string;

  constructor(public id: string, public name: string, public mode: 'local' | 'distributed', limits: Partial<SampleLimits> | number = {}, public workDir?: string) {
    this.limits = { ...DEFAULT_SAMPLE_LIMITS, ...(typeof limits === 'number' ? { max: limits } : limits) };
    this.done = new Promise((r) => { this.resolveDone = r; });
  }

  /** A k6 log line (JSON with --log-format json, or text). Results-tree samples arrive this way. */
  logLine(line: string, source = 'local') {
    const s = line.trim();
    if (!s) return;
    let msg = s, level = 'info';
    if (s[0] === '{') {
      try { const o = JSON.parse(s) as { msg?: string; level?: string }; msg = String(o.msg ?? ''); level = String(o.level ?? 'info'); } catch { /* text */ }
    }
    const i = msg.indexOf('DMETER_RT ');
    if (i >= 0) { this.addSample(msg.slice(i + 10), source); return; }
    this.log(`${source === 'local' ? '' : `[${source}] `}${level === 'info' ? '' : `${level}: `}${msg}`);
  }

  log(text: string) {
    for (const l of text.split('\n')) if (l.trim()) this.logLines.push(l.slice(0, 2000));
    if (this.logLines.length > 400) this.logLines.splice(0, this.logLines.length - 400);
  }
  get logTail() { return this.logLines.slice(-200); }

  addSample(json: string, source: string) {
    if (this.samplesDropped || this.samples.length >= this.limits.max) return;
    if (json.length > this.limits.bodyBytes * 4 + 16384) json = json.slice(0, 0); // far too big to even parse: skip
    if (!json) return;
    try {
      const o = JSON.parse(json) as Omit<RecordedSample, 'id' | 'source'>;
      const b = this.limits.bodyBytes;
      const s: RecordedSample = { ...o, id: ++this.seq, source, ok: !!o.ok, code: String(o.code ?? ''), message: String(o.message ?? '').slice(0, 2000), label: String(o.label ?? '').slice(0, 500), kind: String(o.kind ?? ''),
        body: cut(o.body, b), reqBody: cut(o.reqBody, b) };
      const size = (s.body?.length ?? 0) + (s.reqBody?.length ?? 0) + JSON.stringify(s.reqHeaders ?? {}).length + JSON.stringify(s.resHeaders ?? {}).length + 512;
      if (this.sampleBytes + size > this.limits.totalBytes) { this.samplesDropped = 'full'; return; }
      this.sampleBytes += size;
      this.samples.push(s);
    } catch { /* a cut line */ }
  }

  /** Free the View Results Tree (memory watchdog). */
  dropSamples(why: string) {
    this.samples = []; this.sampleBytes = 0; this.samplesDropped = why;
    this.log(`View Results Tree: recording stopped (${why}).`);
  }

  sample(id: number) { return this.samples.find((s) => s.id === id); }

  get final() { return FINAL_STATES.includes(this.state); }

  tick(): SessionTick {
    return {
      id: this.id, name: this.name, state: this.state, startedAt: this.startedAt, finishedAt: this.finishedAt, mode: this.mode, stats: this.stats.tick(),
      samples: this.samples.map(({ id, source, t, label, kind, ok, code, time }) => ({ id, source, t, label, kind, ok, code, time })), samplesTotal: this.samples.length, samplesDropped: this.samplesDropped,
      log: this.logTail, message: this.message, thresholds: this.thresholds, nodes: this.nodes, workDir: this.workDir, reportPath: this.reportPath,
    };
  }

  /**
   * Ticks at most once per `everyMs` while running, and one at the end. State changes (emit) are
   * coalesced into the next tick, never queued.
   */
  subscribe(fn: (t: SessionTick) => void, everyMs = 1000): () => void {
    const pump = this.attach(fn, everyMs);
    return () => pump.dispose();
  }
  /** Like subscribe, giving the pump (setVisible for pages that hide). */
  attach(fn: (t: SessionTick) => void, everyMs = 1000, visible = true): TickPump {
    const pump = new TickPump(() => this.tick(), fn, everyMs);
    pump.setVisible(visible);
    this.listeners.add(pump.poke);
    pump.onDispose = () => this.listeners.delete(pump.poke);
    pump.start(!this.final);
    return pump;
  }
  get listenerCount() { return this.listeners.size; }
  /** Something changed: listeners send a tick soon (rate-capped). */
  emit() { for (const l of this.listeners) l(); }

  finish(state: RunState, message?: string) {
    if (this.final) return;
    this.state = state;
    this.finishedAt = new Date().toISOString();
    if (message) this.message = message;
    for (const l of this.listeners) l(true);
    this.resolveDone();
  }

  stop() { if (!this.final) { this.state = 'stopping'; this.stopFn(true); this.emit(); } }
  shutdown() { if (!this.final) { this.state = 'stopping'; this.stopFn(false); this.emit(); } }
}

/**
 * Sends a page at most one tick per interval, and never a backlog: changes only mark the next tick due.
 * Hidden pages get nothing; showing the page again sends one fresh snapshot (still within the cap).
 */
export class TickPump<T = SessionTick> {
  private timer?: ReturnType<typeof setInterval>;
  private pending?: ReturnType<typeof setTimeout>;
  private last = 0;
  private visible = true;
  private disposed = false;
  sent = 0;
  onDispose?: () => void;
  constructor(private make: () => T, private send: (t: T) => void, private everyMs = 1000, private now = () => Date.now()) {}
  /** Send now (if allowed) and, while `live`, once per interval. */
  start(live: boolean) {
    this.flush();
    if (live && !this.timer) this.timer = setInterval(() => this.flush(), this.everyMs);
  }
  /** A change, or the end of the run (final = true: send it and stop the timer). */
  poke = (final?: boolean) => {
    if (final === true) {
      // The last tick of a run is always sent at once (hidden pages get it as their snapshot later).
      if (this.timer) clearInterval(this.timer);
      if (this.pending) clearTimeout(this.pending);
      this.timer = this.pending = undefined;
      this.flush(true);
      return;
    }
    this.soon();
  };
  setVisible(v: boolean) { const was = this.visible; this.visible = v; if (v && !was) this.soon(); }
  private soon() {
    if (this.disposed || !this.visible || this.pending) return;
    const wait = Math.max(0, this.last + this.everyMs - this.now());
    if (!wait) { this.flush(); return; }
    this.pending = setTimeout(() => { this.pending = undefined; this.flush(); }, wait);
  }
  flush(force = false) {
    if (this.disposed || !this.visible) return;
    if (!force && this.now() - this.last < this.everyMs) { this.soon(); return; }
    this.last = this.now();
    this.sent++;
    this.send(this.make());
  }
  dispose() { if (this.disposed) return; this.onDispose?.(); this.disposed = true; if (this.timer) clearInterval(this.timer); if (this.pending) clearTimeout(this.pending); this.timer = this.pending = undefined; }
}

/** The runs of this process: the one running and the last few finished (pages reattach by id). */
export class SessionRegistry {
  private list: RunSession[] = [];
  constructor(private keep = 10) {}
  add(s: RunSession) { this.list.push(s); const done = this.list.filter((x) => x.final); if (done.length > this.keep) this.list = this.list.filter((x) => !x.final || done.slice(-this.keep).includes(x)); return s; }
  get(id: string) { return this.list.find((s) => s.id === id); }
  get active() { return this.list.filter((s) => !s.final); }
  /** The running session of a plan, if any (one run per plan unless the user asks for more). */
  activeFor(planKey: string) { return this.list.find((s) => !s.final && s.planKey === planKey); }
  /** End every run now; resolves when all have finished or after `budgetMs`. */
  async abortAll(budgetMs = 4000) {
    const act = this.active;
    if (!act.length) return;
    await Promise.race([Promise.all(act.map((s) => s.abortFn().catch(() => undefined))), new Promise((r) => setTimeout(r, budgetMs))]);
  }
  get latest() { return this.list[this.list.length - 1]; }
  all() { return [...this.list]; }
}
