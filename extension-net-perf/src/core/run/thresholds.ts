/**
 * Pass/fail criteria evaluated on Dmeter's own merged statistics. Used for distributed runs, where each
 * node only sees its share and k6's thresholds are turned off on the nodes.
 * Metrics: dmeter_sample (response times), dmeter_errors (error rate), optionally {name:Label}.
 * Expressions: p(N), avg, med, min, max, count, rate with <, <=, >, >=, ==, !=.
 */
import type { PlanStats } from './planStats';
import type { ThresholdOutcome } from './session';

export interface ThresholdSpec { metric: string; expr: string }

export function evaluateThresholds(stats: PlanStats, specs: ThresholdSpec[]): ThresholdOutcome[] {
  const t = stats.tick();
  return specs.map(({ metric, expr }) => {
    const m = /^\s*([\w]+)\s*(?:\{\s*name\s*:\s*([^}]+?)\s*\})?\s*$/.exec(metric);
    const e = /^\s*(p\((\d+(?:\.\d+)?)\)|avg|med|min|max|count|rate)\s*(<=|>=|==|!=|<|>)\s*(-?\d+(?:\.\d+)?)\s*$/.exec(expr);
    if (!m || !e) return { metric, expr, ok: null };
    const row = m[2] ? t.rows.find((r) => r.label === m[2].replace(/^['"]|['"]$/g, '')) : t.total;
    if (!row || !row.count) return { metric, expr, ok: null };
    let v: number;
    const what = e[1];
    if (m[1] === 'dmeter_errors' || m[1] === 'http_req_failed') v = what === 'count' ? row.errors : row.errors / row.count;
    else if (m[1] === 'dmeter_sample' || m[1] === 'http_req_duration') {
      if (what.startsWith('p(')) { const p = Number(e[2]); v = p === 90 ? row.p90 : p === 95 ? row.p95 : p === 99 ? row.p99 : p === 50 ? row.med : NaN; if (Number.isNaN(v)) return { metric, expr, ok: null }; }
      else v = ({ avg: row.avg, med: row.med, min: row.min, max: row.max, count: row.count, rate: row.rps } as Record<string, number>)[what];
    } else return { metric, expr, ok: null };
    const x = Number(e[4]);
    const ok = { '<': v < x, '<=': v <= x, '>': v > x, '>=': v >= x, '==': v === x, '!=': v !== x }[e[3]]!;
    return { metric, expr, ok };
  });
}
