/**
 * Pass/fail criteria evaluated on Dmeter's own merged statistics. Used for distributed runs, where each
 * node only sees its share and k6's thresholds are turned off on the nodes.
 * Metrics: dmeter_sample / http_req_duration (response times), dmeter_errors / http_req_failed (error rate),
 * optionally {name:Label}; checks (rate of passed checks); group_duration{group:::name}; and any custom Trend
 * metric of a k6 script (a step timing), optionally {name:Label}.
 * Expressions: p(N), avg, med, min, max, count, rate with <, <=, >, >=, ==, !=.
 */
import type { PlanStats } from './planStats';
import type { ThresholdOutcome } from './session';

export interface ThresholdSpec { metric: string; expr: string }

export function evaluateThresholds(stats: PlanStats, specs: ThresholdSpec[]): ThresholdOutcome[] {
  const t = stats.tick();
  return specs.map(({ metric, expr }) => {
    const m = /^\s*([\w]+)\s*(?:\{\s*(name|group)\s*:\s*([^}]+?)\s*\})?\s*$/.exec(metric);
    const e = /^\s*(p\((\d+(?:\.\d+)?)\)|avg|med|min|max|count|rate)\s*(<=|>=|==|!=|<|>)\s*(-?\d+(?:\.\d+)?)\s*$/.exec(expr);
    if (!m || !e) return { metric, expr, ok: null };
    const what = e[1];
    const tagValue = m[3]?.replace(/^['"]|['"]$/g, '');
    if (m[1] === 'checks') {
      const c = t.checks;
      if (!c || !(c.passes + c.fails) || what !== 'rate' && what !== 'count') return { metric, expr, ok: null };
      return compare(metric, expr, what === 'rate' ? c.passes / (c.passes + c.fails) : c.passes, e[3], Number(e[4]));
    }
    const base = m[1] === 'dmeter_errors' || m[1] === 'http_req_failed' || m[1] === 'dmeter_sample' || m[1] === 'http_req_duration';
    const label = base ? tagValue : m[1] === 'group_duration' ? `group ${tagValue ?? ''}`.trim() : tagValue ? `${m[1]}: ${tagValue}` : m[1];
    const row = label ? t.rows.find((r) => r.label === label) : t.total;
    if (!row || !row.count) return { metric, expr, ok: null };
    let v: number;
    if (m[1] === 'dmeter_errors' || m[1] === 'http_req_failed') v = what === 'count' ? row.errors : row.errors / row.count;
    else if (base || m[1] === 'group_duration' || row.kind === 'step') {
      if (what.startsWith('p(')) { const p = Number(e[2]); v = p === 90 ? row.p90 : p === 95 ? row.p95 : p === 99 ? row.p99 : p === 50 ? row.med : NaN; if (Number.isNaN(v)) return { metric, expr, ok: null }; }
      else v = ({ avg: row.avg, med: row.med, min: row.min, max: row.max, count: row.count, rate: row.rps } as Record<string, number>)[what];
    } else return { metric, expr, ok: null };
    return compare(metric, expr, v, e[3], Number(e[4]));
  });
}

function compare(metric: string, expr: string, v: number, op: string, x: number): ThresholdOutcome {
  if (!Number.isFinite(v)) return { metric, expr, ok: null };
  const ok = { '<': v < x, '<=': v <= x, '>': v > x, '>=': v >= x, '==': v === x, '!=': v !== x }[op]!;
  return { metric, expr, ok };
}

/** k6's `options.thresholds` ({ metric: ['p(95)<500', { threshold: 'rate<0.01' }] }) as specs. */
export function thresholdsFromOptions(th: unknown): ThresholdSpec[] {
  if (!th || typeof th !== 'object') return [];
  const out: ThresholdSpec[] = [];
  for (const [metric, list] of Object.entries(th as Record<string, unknown>)) {
    for (const x of Array.isArray(list) ? list : [list]) {
      const expr = typeof x === 'string' ? x : x && typeof x === 'object' && typeof (x as { threshold?: unknown }).threshold === 'string' ? (x as { threshold: string }).threshold : '';
      if (expr) out.push({ metric, expr });
    }
  }
  return out;
}
