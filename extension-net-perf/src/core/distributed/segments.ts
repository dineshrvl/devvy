/**
 * Splitting the load over nodes with k6 execution segments: node i runs `--execution-segment a:b` of the
 * `--execution-segment-sequence 0,…,1`, and k6 gives it that share of every scenario's VUs, iterations and
 * arrival rate. Shares follow the nodes' weights (their max VUs, or equal). Fractions are exact rationals.
 */

export interface Frac { n: number; d: number }
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : Math.abs(a));
export const frac = (n: number, d: number): Frac => { const g = gcd(n, d) || 1; return { n: n / g, d: d / g }; };
export const fracText = (f: Frac) => (f.n === 0 ? '0' : f.d === 1 ? String(f.n) : `${f.n}/${f.d}`);

export interface Segment { index: number; from: string; to: string; segment: string; sequence: string; share: number }

/** Segments for nodes with these weights (positive integers; others count as 1). */
export function splitSegments(weights: number[]): Segment[] {
  if (!weights.length) return [];
  const w = weights.map((x) => (Number.isFinite(x) && x >= 1 ? Math.round(x) : 1));
  const g = w.reduce((a, b) => gcd(a, b));
  const ws = w.map((x) => x / g);
  const total = ws.reduce((a, b) => a + b, 0);
  const cuts: Frac[] = [frac(0, 1)];
  let acc = 0;
  for (const x of ws) { acc += x; cuts.push(frac(acc, total)); }
  const sequence = cuts.map(fracText).join(',');
  return ws.map((x, i) => ({ index: i, from: fracText(cuts[i]), to: fracText(cuts[i + 1]), segment: `${fracText(cuts[i])}:${fracText(cuts[i + 1])}`, sequence, share: x / total }));
}

/** VUs a node gets of `vus` (k6 rounds segment by segment; this is the expected value, for planning). */
export function shareOf(vus: number, s: Segment): number { return Math.round(vus * s.share * 1000) / 1000; }

/** Weights from the nodes' max VUs: nodes that set none get the average of the others (or 1). */
export function weightsFor(maxVUs: (number | undefined)[]): number[] {
  const set = maxVUs.filter((x): x is number => !!x && x > 0);
  const avg = set.length ? Math.round(set.reduce((a, b) => a + b, 0) / set.length) : 1;
  return maxVUs.map((x) => (x && x > 0 ? x : avg));
}

export const SEGMENT_RE = /^(0|[1-9]\d*(\/[1-9]\d*)?):(0|1|[1-9]\d*(\/[1-9]\d*)?)$/;
export const SEQUENCE_RE = /^(0|1|[1-9]\d*(\/[1-9]\d*)?)(,(0|1|[1-9]\d*(\/[1-9]\d*)?))*$/;
