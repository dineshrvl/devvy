/**
 * Load profiles: the presets (smoke, average load, stress, spike, soak, breakpoint, constant RPS,
 * iterations), turning a profile into a k6 scenario, and how big a profile is (for the safety prompt).
 */
import type { LoadProfile, Preset, Stage, Threshold } from './model';

export const PRESETS: { id: Preset; name: string; hint: string }[] = [
  { id: 'smoke', name: 'Smoke', hint: '1 VU for 30 s: does the script work and how fast is it with no load?' },
  { id: 'average', name: 'Average load', hint: 'Ramp up to the usual number of users, hold, ramp down.' },
  { id: 'stress', name: 'Stress', hint: 'Above the usual load: how does it behave when busy?' },
  { id: 'spike', name: 'Spike', hint: 'A sudden, short surge of users, then back down.' },
  { id: 'soak', name: 'Soak', hint: 'Average load held for a long time: leaks, slow drift.' },
  { id: 'breakpoint', name: 'Breakpoint', hint: 'Arrival rate that keeps rising until it breaks (stops when a threshold fails).' },
  { id: 'constant-rps', name: 'Constant RPS', hint: 'A fixed number of iterations per second, whatever the response time.' },
  { id: 'per-vu-iterations', name: 'Per-VU iterations', hint: 'Each VU runs a fixed number of iterations.' },
  { id: 'shared-iterations', name: 'Total iterations', hint: 'A fixed number of iterations shared among the VUs.' },
  { id: 'custom', name: 'Custom stages', hint: 'Your own ramping stages (VUs over time).' },
];

const base: LoadProfile = { preset: 'smoke', vus: 1, duration: '30s', iterations: 10, rate: 10, timeUnit: '1s', preAllocatedVUs: 10, maxVUs: 50, stages: [], gracefulStop: '30s' };

/** A preset's starting values. Modest on purpose: raise them when you know the target can take it. */
export function presetProfile(p: Preset): LoadProfile {
  switch (p) {
    case 'smoke': return { ...base, preset: p, vus: 1, duration: '30s' };
    case 'average': return { ...base, preset: p, vus: 20, stages: [{ duration: '1m', target: 20 }, { duration: '3m', target: 20 }, { duration: '1m', target: 0 }] };
    case 'stress': return { ...base, preset: p, vus: 50, stages: [{ duration: '2m', target: 50 }, { duration: '5m', target: 50 }, { duration: '2m', target: 0 }] };
    case 'spike': return { ...base, preset: p, vus: 100, stages: [{ duration: '30s', target: 5 }, { duration: '20s', target: 100 }, { duration: '1m', target: 100 }, { duration: '20s', target: 5 }, { duration: '30s', target: 0 }] };
    case 'soak': return { ...base, preset: p, vus: 20, stages: [{ duration: '2m', target: 20 }, { duration: '1h', target: 20 }, { duration: '2m', target: 0 }] };
    case 'breakpoint': return { ...base, preset: p, rate: 1, timeUnit: '1s', preAllocatedVUs: 20, maxVUs: 200, stages: [{ duration: '10m', target: 200 }] };
    case 'constant-rps': return { ...base, preset: p, rate: 20, timeUnit: '1s', duration: '1m', preAllocatedVUs: 20, maxVUs: 100 };
    case 'per-vu-iterations': return { ...base, preset: p, vus: 5, iterations: 20, duration: '10m' };
    case 'shared-iterations': return { ...base, preset: p, vus: 5, iterations: 100, duration: '10m' };
    case 'custom': return { ...base, preset: p, stages: [{ duration: '30s', target: 10 }, { duration: '1m', target: 10 }, { duration: '30s', target: 0 }] };
  }
}

/** Thresholds a preset starts with. */
export function presetThresholds(p: Preset, metric = 'http_req_duration', failedMetric = 'http_req_failed'): Threshold[] {
  const lat: Threshold = { metric, expr: p === 'stress' || p === 'spike' ? 'p(95)<1500' : 'p(95)<800' };
  const err: Threshold = { metric: failedMetric, expr: p === 'spike' || p === 'stress' ? 'rate<0.05' : 'rate<0.01' };
  const out = [lat, err, { metric: 'checks', expr: 'rate>0.99' }];
  if (p === 'breakpoint') return [{ ...lat, abortOnFail: true }, { ...err, abortOnFail: true }];
  if (!failedMetric) return [lat, { metric: 'checks', expr: 'rate>0.99' }];
  return out;
}

/** "1h30m", "90s", "2m", "500ms" → seconds (0 when unreadable). */
export function durationSeconds(d: string): number {
  const re = /(\d+(?:\.\d+)?)(ms|h|m|s)/g;
  let total = 0, any = false, m: RegExpExecArray | null;
  const s = String(d).trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  while ((m = re.exec(s))) { any = true; const v = Number(m[1]); total += m[2] === 'h' ? v * 3600 : m[2] === 'm' ? v * 60 : m[2] === 's' ? v : v / 1000; }
  return any ? total : 0;
}

export const validDuration = (d: string) => /^(\d+(\.\d+)?(ms|h|m|s))+$/.test(String(d).trim());

/** k6's scenario object for a profile, with VUs and rates capped at maxVUs. */
export function scenarioOf(l: LoadProfile, cap = 1000): Record<string, unknown> {
  const c = (n: number) => Math.max(0, Math.min(cap, Math.round(Number(n) || 0)));
  const stages = (st: Stage[]) => st.map((s) => ({ duration: s.duration, target: c(s.target) }));
  switch (l.preset) {
    case 'smoke': return { executor: 'constant-vus', vus: Math.max(1, c(l.vus)), duration: l.duration };
    case 'constant-rps': return { executor: 'constant-arrival-rate', rate: Math.max(1, Math.round(l.rate)), timeUnit: l.timeUnit, duration: l.duration, preAllocatedVUs: Math.max(1, c(l.preAllocatedVUs)), maxVUs: Math.max(1, c(l.maxVUs)) };
    case 'breakpoint': return { executor: 'ramping-arrival-rate', startRate: Math.max(0, Math.round(l.rate)), timeUnit: l.timeUnit, preAllocatedVUs: Math.max(1, c(l.preAllocatedVUs)), maxVUs: Math.max(1, c(l.maxVUs)), stages: l.stages.map((s) => ({ duration: s.duration, target: Math.max(0, Math.round(s.target)) })) };
    case 'per-vu-iterations': return { executor: 'per-vu-iterations', vus: Math.max(1, c(l.vus)), iterations: Math.max(1, Math.round(l.iterations)), maxDuration: l.duration };
    case 'shared-iterations': return { executor: 'shared-iterations', vus: Math.max(1, c(l.vus)), iterations: Math.max(1, Math.round(l.iterations)), maxDuration: l.duration };
    default: return { executor: 'ramping-vus', startVUs: 0, stages: stages(l.stages.length ? l.stages : [{ duration: l.duration, target: l.vus }]), gracefulRampDown: l.gracefulStop || '30s' };
  }
}

export interface Size { peakVUs: number; peakRps: number; seconds: number }

/** How big a run is: the most VUs, the highest arrival rate per second, and how long. */
export function profileSize(l: LoadProfile): Size {
  const tu = Math.max(0.001, durationSeconds(l.timeUnit) || 1);
  const sumStages = l.stages.reduce((a, s) => a + durationSeconds(s.duration), 0);
  switch (l.preset) {
    case 'smoke': return { peakVUs: l.vus, peakRps: 0, seconds: durationSeconds(l.duration) };
    case 'constant-rps': return { peakVUs: l.maxVUs, peakRps: l.rate / tu, seconds: durationSeconds(l.duration) };
    case 'breakpoint': return { peakVUs: l.maxVUs, peakRps: Math.max(l.rate, ...l.stages.map((s) => s.target)) / tu, seconds: sumStages };
    case 'per-vu-iterations': return { peakVUs: l.vus, peakRps: 0, seconds: Math.min(durationSeconds(l.duration), l.iterations * 2) };
    case 'shared-iterations': return { peakVUs: l.vus, peakRps: 0, seconds: Math.min(durationSeconds(l.duration), (l.iterations / Math.max(1, l.vus)) * 2) };
    default: return { peakVUs: Math.max(0, ...l.stages.map((s) => s.target), l.stages.length ? 0 : l.vus), peakRps: 0, seconds: sumStages || durationSeconds(l.duration) };
  }
}

/** A run no bigger than a smoke test: at most 2 VUs (or 5 iterations a second) for at most a minute. */
export function isSmokeSized(l: LoadProfile): boolean {
  const s = profileSize(l);
  return s.peakVUs <= 2 && s.peakRps <= 5 && s.seconds <= 60;
}
