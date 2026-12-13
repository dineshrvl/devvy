/**
 * Run history: a small index (headline numbers of every run, for lists, sparklines and regressions) kept
 * in VS Code's global state, and one compact JSON file per run (summary, endpoints, errors, a downsampled
 * time series; never the raw NDJSON). Retention by count and age; baselines are never dropped.
 * Baselines per test + scenario, and regression detection against the baseline or recent runs.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { indexEntry, type RunIndexEntry, type RunRecord } from './results';

export interface KeyValueState { get<T>(key: string, d: T): T; update(key: string, v: unknown): Thenable<void> | Promise<void> }

export const INDEX_KEY = 'netPerf.runs';
export const BASELINE_KEY = 'netPerf.baselines';

export interface Retention { keepRuns: number; keepDays: number }

/** Which runs to keep: newest first, at most keepRuns, none older than keepDays (0 = no limit); baselines always. */
export function retain(index: RunIndexEntry[], r: Retention, protectedIds: Set<string>, now = Date.now()): { keep: RunIndexEntry[]; drop: RunIndexEntry[] } {
  const sorted = [...index].sort((a, b) => b.at.localeCompare(a.at));
  const keep: RunIndexEntry[] = [], drop: RunIndexEntry[] = [];
  const minAt = r.keepDays > 0 ? now - r.keepDays * 86_400_000 : -Infinity;
  for (const e of sorted) {
    const live = e.status === 'running' || e.status === 'queued';
    const fits = (r.keepRuns <= 0 || keep.length < r.keepRuns) && Date.parse(e.at) >= minAt;
    if (protectedIds.has(e.id) || live || fits) keep.push(e); else drop.push(e);
  }
  return { keep, drop };
}

export const baselineKey = (testId: string | undefined, scenario: string | undefined) => `${testId ?? 'adhoc'}|${scenario ?? ''}`;

export interface RegressionConfig { p95Pct: number; errRateAbs: number; rpsDropPct: number }
export const DEFAULT_REGRESSION: RegressionConfig = { p95Pct: 20, errRateAbs: 0.01, rpsDropPct: 20 };

export interface Regression { metric: string; message: string; before: number; after: number }

/**
 * What got worse in `run` compared with `ref` (the baseline, or the median of recent comparable runs):
 * p95 latency up by more than p95Pct %, error rate up by more than errRateAbs, throughput down by more
 * than rpsDropPct % (only when the run's load is fixed-rate or the same profile), thresholds that newly fail.
 */
export function regressions(run: RunIndexEntry, ref: Pick<RunIndexEntry, 'p95' | 'errRate' | 'rps' | 'thresholdsFailed'> | null, cfg: RegressionConfig = DEFAULT_REGRESSION): Regression[] {
  if (!ref) return [];
  const out: Regression[] = [];
  if (isFinite(run.p95) && isFinite(ref.p95) && ref.p95 > 0 && run.p95 > ref.p95 * (1 + cfg.p95Pct / 100)) out.push({ metric: 'p95', before: ref.p95, after: run.p95, message: `p95 latency ${fmt(ref.p95)} → ${fmt(run.p95)} ms (+${Math.round((run.p95 / ref.p95 - 1) * 100)} %)` });
  if (isFinite(run.errRate) && isFinite(ref.errRate) && run.errRate - ref.errRate > cfg.errRateAbs) out.push({ metric: 'errRate', before: ref.errRate, after: run.errRate, message: `error rate ${(ref.errRate * 100).toFixed(2)} % → ${(run.errRate * 100).toFixed(2)} %` });
  if (isFinite(run.rps) && isFinite(ref.rps) && ref.rps > 0 && run.rps < ref.rps * (1 - cfg.rpsDropPct / 100)) out.push({ metric: 'rps', before: ref.rps, after: run.rps, message: `throughput ${fmt(ref.rps)} → ${fmt(run.rps)} req/s (−${Math.round((1 - run.rps / ref.rps) * 100)} %)` });
  if (run.thresholdsFailed > 0 && !ref.thresholdsFailed) out.push({ metric: 'thresholds', before: 0, after: run.thresholdsFailed, message: `${run.thresholdsFailed} threshold(s) failed (passed before)` });
  return out;
}
const fmt = (v: number) => (v >= 100 ? v.toFixed(0) : v.toFixed(1));

/** The reference for a run: its baseline, else the median of up to 5 earlier finished runs of the same test and scenario. */
export function referenceFor(run: RunIndexEntry, index: RunIndexEntry[], baselines: Record<string, string>): { ref: Pick<RunIndexEntry, 'p95' | 'errRate' | 'rps' | 'thresholdsFailed'>; kind: 'baseline' | 'recent'; id?: string } | null {
  const key = baselineKey(run.testId, run.scenario);
  const bid = baselines[key];
  const b = bid && bid !== run.id ? index.find((e) => e.id === bid) : undefined;
  if (b) return { ref: b, kind: 'baseline', id: b.id };
  const prev = index.filter((e) => e.id !== run.id && e.testId === run.testId && e.scenario === run.scenario && e.at < run.at && (e.status === 'passed' || e.status === 'failed')).sort((a, z) => z.at.localeCompare(a.at)).slice(0, 5);
  if (!prev.length || !run.testId) return null;
  const med = (f: (e: RunIndexEntry) => number) => { const v = prev.map(f).filter(isFinite).sort((a, z) => a - z); return v.length ? v[Math.floor(v.length / 2)] : NaN; };
  return { ref: { p95: med((e) => e.p95), errRate: med((e) => e.errRate), rps: med((e) => e.rps), thresholdsFailed: Math.min(...prev.map((e) => e.thresholdsFailed)) }, kind: 'recent' };
}

export class RunStore {
  constructor(private state: KeyValueState, public dir: string) {}

  index(): RunIndexEntry[] { return this.state.get<RunIndexEntry[]>(INDEX_KEY, []); }
  baselines(): Record<string, string> { return this.state.get<Record<string, string>>(BASELINE_KEY, {}); }
  file(id: string) { return path.join(this.dir, `${id.replace(/[^\w-]/g, '')}.json`); }

  get(id: string): RunRecord | undefined {
    try { return JSON.parse(fs.readFileSync(this.file(id), 'utf8')); } catch { return undefined; }
  }

  async put(r: RunRecord, retention?: Retention): Promise<RunIndexEntry[]> {
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.file(r.id), JSON.stringify(r));
    const entry = indexEntry(r);
    let list = [entry, ...this.index().filter((e) => e.id !== r.id)];
    if (retention) list = await this.applyRetention(retention, list);
    else await this.state.update(INDEX_KEY, list);
    return list;
  }

  async update(id: string, patch: Partial<Pick<RunRecord, 'tags' | 'notes' | 'name'>>) {
    const r = this.get(id);
    if (!r) return;
    Object.assign(r, patch);
    await this.put(r);
  }

  async remove(ids: string[]) {
    for (const id of ids) fs.rmSync(this.file(id), { force: true });
    const set = new Set(ids);
    await this.state.update(INDEX_KEY, this.index().filter((e) => !set.has(e.id)));
    const b = this.baselines();
    for (const [k, v] of Object.entries(b)) if (set.has(v)) delete b[k];
    await this.state.update(BASELINE_KEY, b);
  }

  async applyRetention(r: Retention, list = this.index()): Promise<RunIndexEntry[]> {
    const { keep, drop } = retain(list, r, new Set(Object.values(this.baselines())));
    for (const d of drop) fs.rmSync(this.file(d.id), { force: true });
    await this.state.update(INDEX_KEY, keep);
    return keep;
  }

  async setBaseline(run: RunIndexEntry | undefined, key: string) {
    const b = { ...this.baselines() };
    if (run) b[key] = run.id; else delete b[key];
    await this.state.update(BASELINE_KEY, b);
  }
}
