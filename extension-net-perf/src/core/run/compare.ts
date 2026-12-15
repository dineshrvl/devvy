/**
 * Comparing two runs: every row (journey, step, request, returned value) of the current run beside the same
 * row of a baseline, with the change in percentiles, errors and throughput and a plain verdict. A change
 * counts only when it is both relative (±10 %) and absolute (5 ms, or 0.5 error points), so noise on fast
 * endpoints does not read as a regression.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { LabelRow, PlanTick } from './planStats';
import type { SessionTick } from './session';

export type Verdict = 'slower' | 'faster' | 'same' | 'new' | 'gone' | 'more errors' | 'fewer errors';
export interface Figures { count: number; avg: number; p95: number; p99: number; errPct: number; rps: number }
export interface CompareRow { label: string; kind: string; cur?: Figures; base?: Figures; p95Pct: number; avgPct: number; errPts: number; rpsPct: number; verdict: Verdict }
export interface Comparison { baseId: string; baseName: string; baseStartedAt: string; total: CompareRow; rows: CompareRow[]; slower: number; faster: number }

const fig = (r: LabelRow): Figures => ({ count: r.count, avg: r.avg, p95: r.p95, p99: r.p99, errPct: r.errPct, rps: r.rps });
const pct = (a: number, b: number) => (Number.isFinite(a) && Number.isFinite(b) && b > 0 ? ((a - b) / b) * 100 : NaN);

export const REL = 10, ABS_MS = 5, ERR_PTS = 0.5;

export function compareRow(label: string, kind: string, cur?: LabelRow, base?: LabelRow): CompareRow {
  if (!base || !base.count) return { label, kind, cur: cur && fig(cur), p95Pct: NaN, avgPct: NaN, errPts: NaN, rpsPct: NaN, verdict: 'new' };
  if (!cur || !cur.count) return { label, kind, base: fig(base), p95Pct: NaN, avgPct: NaN, errPts: NaN, rpsPct: NaN, verdict: 'gone' };
  const p95Pct = pct(cur.p95, base.p95), avgPct = pct(cur.avg, base.avg), errPts = cur.errPct - base.errPct, rpsPct = pct(cur.rps, base.rps);
  let verdict: Verdict = 'same';
  if (errPts > ERR_PTS && cur.errPct > base.errPct * 1.1) verdict = 'more errors';
  else if (p95Pct > REL && cur.p95 - base.p95 > ABS_MS) verdict = 'slower';
  else if (errPts < -ERR_PTS) verdict = 'fewer errors';
  else if (p95Pct < -REL && base.p95 - cur.p95 > ABS_MS) verdict = 'faster';
  return { label, kind, cur: fig(cur), base: fig(base), p95Pct, avgPct, errPts, rpsPct, verdict };
}

export function compareTicks(cur: PlanTick, base: PlanTick, meta: { id: string; name: string; startedAt: string }): Comparison {
  const b = new Map(base.rows.map((r) => [r.label, r]));
  const rows: CompareRow[] = cur.rows.map((r) => compareRow(r.label, r.kind, r, b.get(r.label)));
  for (const r of base.rows) if (!cur.rows.some((x) => x.label === r.label)) rows.push(compareRow(r.label, r.kind, undefined, r));
  const total = compareRow('TOTAL', 'all', cur.total, base.total);
  return { baseId: meta.id, baseName: meta.name, baseStartedAt: meta.startedAt, total, rows, slower: rows.filter((r) => r.verdict === 'slower' || r.verdict === 'more errors').length, faster: rows.filter((r) => r.verdict === 'faster' || r.verdict === 'fewer errors').length };
}

/* ---------- history on disk ---------- */

export interface HistoryItem { id: string; name: string; state: string; startedAt: string; kind?: string; file?: string; dir: string; count: number; p95: number }

/** Finished runs under `runsDir` (one folder per run with summary.json), newest first. */
export function listHistory(runsDir: string, limit = 100): HistoryItem[] {
  let dirs: string[] = [];
  try { dirs = fs.readdirSync(runsDir); } catch { return []; }
  const out: HistoryItem[] = [];
  for (const d of dirs) {
    const dir = path.join(runsDir, d);
    try {
      const t = JSON.parse(fs.readFileSync(path.join(dir, 'summary.json'), 'utf8')) as SessionTick;
      let meta: { kind?: string; file?: string } = {};
      try { meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')); } catch { /* older run */ }
      out.push({ id: t.id ?? d, name: t.name, state: t.state, startedAt: t.startedAt, kind: meta.kind, file: meta.file, dir, count: t.stats?.total?.count ?? 0, p95: t.stats?.total?.p95 ?? NaN });
    } catch { /* not a finished run */ }
  }
  return out.sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, limit);
}

export function readSummary(dir: string): SessionTick | null {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'summary.json'), 'utf8')) as SessionTick; } catch { return null; }
}

/** The run to compare with by default: the newest earlier run of the same test (same file, else same name), passed first. */
export function defaultBaseline(history: HistoryItem[], cur: { id: string; name: string; startedAt: string; file?: string }): HistoryItem | undefined {
  const same = history.filter((h) => h.id !== cur.id && h.startedAt < cur.startedAt && (cur.file && h.file ? h.file === cur.file : h.name === cur.name) && h.count > 0);
  return same.find((h) => h.state === 'passed') ?? same[0];
}
