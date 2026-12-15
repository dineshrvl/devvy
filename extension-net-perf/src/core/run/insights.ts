/**
 * Insights: what a performance engineer would say first about a run, from its numbers alone (no AI):
 * the verdict, the slowest step and its share of the journey, error hot spots, long tails, saturation
 * (slower while throughput stays flat as users grow), a node that behaves differently, failing checks,
 * and changes since the baseline. Each finding has a level, a one-line title and the numbers behind it.
 * The AI explanation, when turned on, starts from these.
 */
import type { Comparison } from './compare';
import type { LabelRow } from './planStats';
import type { SessionTick } from './session';

export interface Insight { level: 'bad' | 'warn' | 'good' | 'info'; title: string; detail: string }

const ms = (v: number) => (!Number.isFinite(v) ? '–' : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`);
const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
const isStep = (r: LabelRow) => r.label.startsWith('step: ') || r.kind === 'group' || r.kind === 'tx';
const isJourney = (r: LabelRow) => r.label.startsWith('journey: ');
const isRequest = (r: LabelRow) => !['step', 'group', 'tx', 'vital'].includes(r.kind) && !r.label.startsWith('result: ') && !isJourney(r) && !r.label.startsWith('step: ');
const clean = (l: string) => l.replace(/^(step|journey): /, '').replace(/^group ::?/, '');

function third(a: (number | null)[], which: 0 | 2): number {
  const xs = a.map(n).filter(Number.isFinite);
  if (xs.length < 6) return NaN;
  const k = Math.floor(xs.length / 3);
  const part = which === 0 ? xs.slice(0, k) : xs.slice(-k);
  return part.reduce((s, x) => s + x, 0) / part.length;
}

export function insightsOf(t: SessionTick, cmp?: Comparison | null): Insight[] {
  const out: Insight[] = [];
  const st = t.stats;
  const rows = st.rows.filter((r) => n(r.count) > 0);
  // Verdict and criteria.
  const failedTh = t.thresholds.filter((x) => x.ok === false);
  if (failedTh.length) out.push({ level: 'bad', title: `${failedTh.length} pass/fail criteria not met`, detail: failedTh.map((x) => `${x.metric} ${x.expr}`).join('; ') });
  else if (t.thresholds.length && t.state === 'passed') out.push({ level: 'good', title: 'All pass/fail criteria met', detail: t.thresholds.map((x) => `${x.metric} ${x.expr}`).join('; ') });
  if (t.state === 'error') out.push({ level: 'bad', title: 'The run did not complete', detail: t.message ?? 'An error stopped it.' });
  // Slowest step and its share of the journey.
  const steps = rows.filter(isStep).sort((a, b) => n(b.p95) - n(a.p95));
  const journeys = rows.filter(isJourney);
  if (steps.length) {
    const s = steps[0];
    const j = journeys.length === 1 ? journeys[0] : undefined;
    const share = j && n(j.avg) > 0 ? Math.round((100 * n(s.avg)) / n(j.avg)) : NaN;
    out.push({ level: Number.isFinite(share) && share >= 50 ? 'warn' : 'info', title: `Slowest step: ${clean(s.label)} (p95 ${ms(n(s.p95))})`, detail: `${Number.isFinite(share) ? `${share} % of the average journey (${ms(n(j!.avg))}). ` : ''}Average ${ms(n(s.avg))}, p99 ${ms(n(s.p99))}, ${s.count} times.` });
  } else {
    const req = rows.filter(isRequest).sort((a, b) => n(b.p95) - n(a.p95))[0];
    if (req) out.push({ level: 'info', title: `Slowest request: ${req.label} (p95 ${ms(n(req.p95))})`, detail: `Average ${ms(n(req.avg))}, p99 ${ms(n(req.p99))}, ${req.count} requests.` });
  }
  // Errors.
  const errRows = rows.filter((r) => isRequest(r) && n(r.errors) > 0).sort((a, b) => n(b.errors) - n(a.errors));
  if (errRows.length) {
    const codes = st.errorRows.slice(0, 3).map((e) => `${e.label}: ${e.code} ×${e.count}`).join('; ');
    out.push({ level: n(st.errPct) >= 1 ? 'bad' : 'warn', title: `${n(st.errPct).toFixed(2)} % errors, most in ${errRows[0].label}`, detail: `${errRows.slice(0, 3).map((r) => `${r.label} ${n(r.errPct).toFixed(1)} %`).join(', ')}. ${codes}` });
  }
  // Steps that failed (a failed workflow, a Python step returning an error) even where every request worked.
  const failedSteps = rows.filter((r) => isStep(r) && n(r.errors) > 0 && !r.label.includes('schedule-to-start')).sort((a, b) => n(b.errPct) - n(a.errPct));
  const seenStep = new Set<string>();
  const stepList = failedSteps.filter((r) => { const k = clean(r.label).replace(/ · end to end$/, ''); if (seenStep.has(k)) return false; seenStep.add(k); return true; });
  if (stepList.length) out.push({ level: n(stepList[0].errPct) >= 5 ? 'bad' : 'warn', title: `${stepList.length === 1 ? `${clean(stepList[0].label).replace(/ · end to end$/, '')} failed` : `${stepList.length} steps failed`} in ${n(stepList[0].errPct).toFixed(0)} % of runs`, detail: stepList.slice(0, 4).map((r) => `${clean(r.label)}: ${r.errors} of ${r.count}`).join('; ') });
  if (!errRows.length && !stepList.length && n(st.total.count) > 0) out.push({ level: 'good', title: 'No errors', detail: `${st.total.count} requests, every step succeeded.` });
  // Long tails.
  const tailSeen = new Set<string>();
  for (const r of rows.filter((x) => (isRequest(x) || isStep(x)) && n(x.count) >= 20 && n(x.med) > 1 && n(x.p99) > 3 * n(x.med)).sort((a, b) => n(b.p99) / n(b.med) - n(a.p99) / n(a.med)).filter((x) => { const k = clean(x.label); if (tailSeen.has(k)) return false; tailSeen.add(k); return true; }).slice(0, 2)) {
    out.push({ level: 'warn', title: `Long tail in ${clean(r.label)}`, detail: `p99 ${ms(n(r.p99))} is ${(n(r.p99) / n(r.med)).toFixed(1)}× the median (${ms(n(r.med))}): some calls wait (queues, locks, cold caches or garbage collection).` });
  }
  // Saturation: users grew, throughput did not, latency did.
  const s = st.series;
  const v0 = third(s.vus, 0), v2 = third(s.vus, 2), r0 = third(s.rps, 0), r2 = third(s.rps, 2), a0 = third(s.avg, 0), a2 = third(s.avg, 2);
  if (v2 > v0 * 1.5 && r2 < r0 * 1.2 && a2 > a0 * 1.5) out.push({ level: 'bad', title: 'The system saturated', detail: `Users went from about ${Math.round(v0)} to ${Math.round(v2)}, throughput stayed near ${r0.toFixed(1)}/s → ${r2.toFixed(1)}/s, and the average response time rose from ${ms(a0)} to ${ms(a2)}. Its capacity is near ${r0.toFixed(0)}–${r2.toFixed(0)} requests per second.` });
  else if (a2 > a0 * 1.5 && a2 - a0 > 20) out.push({ level: 'warn', title: 'It got slower as the run went on', detail: `Average response time ${ms(a0)} in the first third, ${ms(a2)} in the last (memory, connections or data growing?).` });
  // Nodes.
  const nodes = st.nodes.filter((x) => n(x.count) > 0 && !x.source.startsWith('this machine'));
  if (nodes.length > 1) {
    const sorted = [...nodes].sort((a, b) => n(b.p95) - n(a.p95));
    if (n(sorted[0].p95) > 1.5 * n(sorted[sorted.length - 1].p95) && n(sorted[0].p95) - n(sorted[sorted.length - 1].p95) > 20) out.push({ level: 'warn', title: `${sorted[0].source} sees slower responses`, detail: `p95 ${ms(n(sorted[0].p95))} there against ${ms(n(sorted[sorted.length - 1].p95))} on ${sorted[sorted.length - 1].source}: distance to the target, or that node is the bottleneck (check its CPU).` });
    const errNodes = nodes.filter((x) => n(x.errors) > 0);
    if (errNodes.length === 1) out.push({ level: 'warn', title: `Errors only from ${errNodes[0].source}`, detail: `${errNodes[0].errors} errors there and none elsewhere: a network or setup problem on that node rather than in the system under test.` });
  }
  // Checks.
  const c = st.checks;
  if (c && c.fails > 0) out.push({ level: 'warn', title: `${c.fails} checks failed`, detail: `${((100 * c.passes) / (c.passes + c.fails)).toFixed(1)} % of checks passed.` });
  // Baseline.
  if (cmp) {
    // Journeys and steps first; a request with the same name as a listed step says nothing new.
    const rank = (l: string) => (l.startsWith('journey: ') ? 0 : l.startsWith('step: ') ? 1 : 2);
    const seen = new Set<string>();
    const worse = cmp.rows.filter((r) => r.verdict === 'slower' || r.verdict === 'more errors').sort((a, b) => rank(a.label) - rank(b.label) || n(b.p95Pct) - n(a.p95Pct))
      .filter((r) => { const k = clean(r.label); if (seen.has(k)) return false; seen.add(k); return true; });
    const better = cmp.rows.filter((r) => r.verdict === 'faster' || r.verdict === 'fewer errors');
    const when = new Date(cmp.baseStartedAt).toLocaleString();
    if (worse.length) out.push({ level: 'bad', title: `${worse.length} slower or failing more than the run of ${when}`, detail: worse.slice(0, 4).map((r) => `${clean(r.label)}: p95 ${ms(n(r.base?.p95))} → ${ms(n(r.cur?.p95))}${Number.isFinite(r.p95Pct) ? ` (${r.p95Pct > 0 ? '+' : ''}${r.p95Pct.toFixed(0)} %)` : ''}${r.verdict === 'more errors' ? `, errors ${n(r.base?.errPct).toFixed(1)} → ${n(r.cur?.errPct).toFixed(1)} %` : ''}`).join('; ') });
    else out.push({ level: 'good', title: `No regression against the run of ${when}`, detail: better.length ? `${better.length} rows got faster or fail less.` : 'Every row is within ±10 %.' });
  }
  return out;
}
