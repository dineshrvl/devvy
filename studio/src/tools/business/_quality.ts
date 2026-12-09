/**
 * Quality engineering maths: AQL sampling plans, process capability, Pareto, OEE and SPC control charts, plus
 * small SVG charts for them. Pure functions, no UI.
 */

// ---- AQL sampling (single sampling, general and special inspection levels) ----------------------------------
//
// Tables reproduced from MIL-STD-105D (public domain, law.resource.org): Table I (sample size code letters),
// Table II-A (normal) and Table II-B (tightened). ANSI/ASQ Z1.4 and ISO 2859-1 carry the same code letters and
// single sampling plans for normal and tightened inspection. Reduced inspection is left out: the reduced
// table was changed in later editions and the current one could not be checked against a public copy.

export const AQL_SOURCE = { label: 'MIL-STD-105D, Tables I, II-A and II-B (public domain)', url: 'https://law.resource.org/pub/us/cfr/ibr/003/fedspec/MIL-STD-105D.PDF' };

export const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L', 'M', 'N', 'P', 'Q', 'R', 'S'] as const;
export const SAMPLE_SIZES = [2, 3, 5, 8, 13, 20, 32, 50, 80, 125, 200, 315, 500, 800, 1250, 2000, 3150];
export const AQLS = [0.010, 0.015, 0.025, 0.040, 0.065, 0.10, 0.15, 0.25, 0.40, 0.65, 1.0, 1.5, 2.5, 4.0, 6.5, 10, 15, 25, 40, 65, 100, 150, 250, 400, 650, 1000];
export type Level = 'S-1' | 'S-2' | 'S-3' | 'S-4' | 'I' | 'II' | 'III';
export const LEVELS: Level[] = ['S-1', 'S-2', 'S-3', 'S-4', 'I', 'II', 'III'];

/** Table I: [largest lot size, code letters for S-1, S-2, S-3, S-4, I, II, III]. */
const TABLE_I: [number, string][] = [
  [8, 'AAAAAAB'], [15, 'AAAAABC'], [25, 'AABBBCD'], [50, 'ABBCCDE'], [90, 'BBCCCEF'], [150, 'BBCDDFG'], [280, 'BCDEEGH'],
  [500, 'BCDEFHJ'], [1200, 'CCEFGJK'], [3200, 'CDEGHKL'], [10000, 'CDFGJLM'], [35000, 'CDFHKMN'], [150000, 'DEGJLNP'],
  [500000, 'DEGJMPQ'], [Infinity, 'DEHKNQR'],
];

export function codeLetter(lot: number, level: Level): string {
  if (!(lot >= 2)) throw new Error('The lot size must be at least 2.');
  const row = TABLE_I.find(([max]) => lot <= max)!;
  return row[1][LEVELS.indexOf(level)];
}

type Cell = { ac: number; re: number } | 'up' | 'down' | null;
/** Ac along each diagonal (code letter index + AQL index) from 17 to 26. */
const NORMAL_AC = [1, 2, 3, 5, 7, 10, 14, 21, 30, 44];
const TIGHT_AC = [1, 2, 3, 5, 8, 12, 18, 27, 41];

/**
 * One cell of Table II-A or II-B. In both tables the plans run along diagonals: moving one code letter down
 * (a larger sample) and one AQL column left keeps the same plan. `d` is letter index + AQL index.
 */
export function tableCell(letter: number, aql: number, severity: 'normal' | 'tightened'): Cell {
  const d = letter + aql;
  if (severity === 'normal') {
    if (letter > 15) return null;
    if (d < 14) return 'down';
    if (d === 14) return { ac: 0, re: 1 };
    if (d === 15) return letter === 0 ? 'down' : 'up';
    if (d === 16) return letter === 15 ? 'up' : 'down';
    if (d >= 25 && letter > 4) return 'up';
    const ac = NORMAL_AC[d - 17];
    return ac === undefined ? 'up' : { ac, re: ac + 1 };
  }
  if (letter === 16) return aql === 2 ? { ac: 1, re: 2 } : null; // code letter S appears only under AQL 0.025
  if (d < 15) return 'down';
  if (d === 15) return letter === 0 ? 'down' : { ac: 0, re: 1 };
  if (d === 16) return letter === 15 ? 'up' : 'down';
  if (d === 17) return 'down';
  if (d >= 25 && letter > 4) return 'up';
  const ac = TIGHT_AC[d - 18];
  return ac === undefined ? 'up' : { ac, re: ac + 1 };
}

export interface SamplingPlan { letter: string; planLetter: string; n: number; ac: number; re: number; moved: number; hundredPercent: boolean }
/** The plan for a lot: code letter from Table I, then the master table, following arrows to the first plan. */
export function samplingPlan(lot: number, level: Level, aql: number, severity: 'normal' | 'tightened' = 'normal'): SamplingPlan {
  const letter = codeLetter(lot, level);
  const a = AQLS.findIndex((x) => Math.abs(x - aql) < 1e-9);
  if (a < 0) throw new Error(`${aql} is not one of the standard AQL values.`);
  let r = LETTERS.indexOf(letter as typeof LETTERS[number]);
  const start = r;
  for (let guard = 0; guard < 40; guard++) {
    const c = tableCell(r, a, severity);
    if (c === 'down') { r++; continue; }
    if (c === 'up') { r--; continue; }
    if (!c) throw new Error('No plan for this combination.');
    const n = SAMPLE_SIZES[r];
    return { letter, planLetter: LETTERS[r], n: Math.min(n, lot), ac: c.ac, re: c.re, moved: r - start, hundredPercent: n >= lot };
  }
  throw new Error('No plan for this combination.');
}

// ---- Descriptive helpers --------------------------------------------------------------------------------------

export const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
export function stdev(xs: number[]): number {
  if (xs.length < 2) return NaN;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}
/** Standard normal cumulative distribution (Abramowitz and Stegun 7.1.26, error below 1.5e-7). */
export function normCdf(z: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

// ---- SPC constants for subgroup sizes 2 to 10 (ASTM E2587 / Montgomery, Appendix VI) ------------------------
export const SPC: Record<number, { A2: number; d2: number; D3: number; D4: number; A3: number; c4: number; B3: number; B4: number }> = {
  2: { A2: 1.880, d2: 1.128, D3: 0, D4: 3.267, A3: 2.659, c4: 0.7979, B3: 0, B4: 3.267 },
  3: { A2: 1.023, d2: 1.693, D3: 0, D4: 2.574, A3: 1.954, c4: 0.8862, B3: 0, B4: 2.568 },
  4: { A2: 0.729, d2: 2.059, D3: 0, D4: 2.282, A3: 1.628, c4: 0.9213, B3: 0, B4: 2.266 },
  5: { A2: 0.577, d2: 2.326, D3: 0, D4: 2.114, A3: 1.427, c4: 0.9400, B3: 0, B4: 2.089 },
  6: { A2: 0.483, d2: 2.534, D3: 0, D4: 2.004, A3: 1.287, c4: 0.9515, B3: 0.030, B4: 1.970 },
  7: { A2: 0.419, d2: 2.704, D3: 0.076, D4: 1.924, A3: 1.182, c4: 0.9594, B3: 0.118, B4: 1.882 },
  8: { A2: 0.373, d2: 2.847, D3: 0.136, D4: 1.864, A3: 1.099, c4: 0.9650, B3: 0.185, B4: 1.815 },
  9: { A2: 0.337, d2: 2.970, D3: 0.184, D4: 1.816, A3: 1.032, c4: 0.9693, B3: 0.239, B4: 1.761 },
  10: { A2: 0.308, d2: 3.078, D3: 0.223, D4: 1.777, A3: 0.975, c4: 0.9727, B3: 0.284, B4: 1.716 },
};

// ---- Process capability -------------------------------------------------------------------------------------

export interface Capability { n: number; mean: number; sigmaWithin: number; sigmaOverall: number; method: string;
  cp: number; cpk: number; cpu: number; cpl: number; pp: number; ppk: number; cpm?: number; ppmBelow: number; ppmAbove: number; observedOut: number }

/**
 * Cp and Cpk use the within-subgroup sigma: R-bar / d2 for subgroups of 2 to 10 in the order given, or the
 * average moving range / 1.128 for individual values. Pp and Ppk use the overall sample standard deviation.
 */
export function capability(values: number[], lsl: number | undefined, usl: number | undefined, subgroup = 1, target?: number): Capability {
  if (values.length < 2) throw new Error('Enter at least two measurements.');
  if (lsl === undefined && usl === undefined) throw new Error('Enter at least one specification limit.');
  if (lsl !== undefined && usl !== undefined && !(usl > lsl)) throw new Error('The upper limit must be above the lower limit.');
  const m = mean(values), so = stdev(values);
  let sw: number, method: string;
  if (subgroup >= 2) {
    const k = Math.floor(values.length / subgroup);
    if (k < 1 || !SPC[subgroup]) throw new Error('Subgroups must have 2 to 10 values, and there must be at least one full subgroup.');
    const ranges: number[] = [];
    for (let g = 0; g < k; g++) { const s = values.slice(g * subgroup, (g + 1) * subgroup); ranges.push(Math.max(...s) - Math.min(...s)); }
    sw = mean(ranges) / SPC[subgroup].d2;
    method = `R-bar / d2 (${k} subgroups of ${subgroup})`;
  } else {
    const mr = values.slice(1).map((x, i) => Math.abs(x - values[i]));
    sw = mean(mr) / 1.128;
    method = 'Average moving range / 1.128';
  }
  const cpu = usl !== undefined ? (usl - m) / (3 * sw) : NaN, cpl = lsl !== undefined ? (m - lsl) / (3 * sw) : NaN;
  const ppu = usl !== undefined ? (usl - m) / (3 * so) : NaN, ppl = lsl !== undefined ? (m - lsl) / (3 * so) : NaN;
  const both = lsl !== undefined && usl !== undefined;
  const min = (a: number, b: number) => (isNaN(a) ? b : isNaN(b) ? a : Math.min(a, b));
  const cpm = both && target !== undefined ? (usl! - lsl!) / (6 * Math.sqrt(so ** 2 + (m - target) ** 2)) : undefined;
  return {
    n: values.length, mean: m, sigmaWithin: sw, sigmaOverall: so, method,
    cp: both ? (usl! - lsl!) / (6 * sw) : NaN, cpk: min(cpu, cpl), cpu, cpl,
    pp: both ? (usl! - lsl!) / (6 * so) : NaN, ppk: min(ppu, ppl), cpm,
    ppmBelow: lsl !== undefined ? normCdf((lsl - m) / so) * 1e6 : 0,
    ppmAbove: usl !== undefined ? (1 - normCdf((usl - m) / so)) * 1e6 : 0,
    observedOut: values.filter((v) => (lsl !== undefined && v < lsl) || (usl !== undefined && v > usl)).length,
  };
}

// ---- Pareto -----------------------------------------------------------------------------------------------------

export interface ParetoRow { category: string; value: number; pct: number; cumPct: number }
export function pareto(items: { category: string; value: number }[]): ParetoRow[] {
  const by = new Map<string, number>();
  for (const it of items) by.set(it.category, (by.get(it.category) ?? 0) + it.value);
  const sorted = [...by].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const total = sorted.reduce((s, [, v]) => s + v, 0);
  let cum = 0;
  return sorted.map(([category, value]) => { cum += value; return { category, value, pct: total ? (value / total) * 100 : 0, cumPct: total ? (cum / total) * 100 : 0 }; });
}

// ---- OEE --------------------------------------------------------------------------------------------------------

export interface OeeInput { plannedMin: number; downtimeMin: number; idealCycleSec: number; total: number; good: number }
export function oee(i: OeeInput) {
  const runMin = i.plannedMin - i.downtimeMin;
  if (!(i.plannedMin > 0)) throw new Error('Planned production time must be greater than zero.');
  if (runMin < 0) throw new Error('Downtime cannot be longer than the planned production time.');
  if (i.good > i.total) throw new Error('Good count cannot be more than the total count.');
  const availability = runMin / i.plannedMin;
  const performance = runMin > 0 ? (i.idealCycleSec * i.total) / (runMin * 60) : 0;
  const quality = i.total > 0 ? i.good / i.total : 0;
  const fullyProductiveMin = (i.good * i.idealCycleSec) / 60;
  return {
    runMin, availability, performance, quality, oee: availability * performance * quality, fullyProductiveMin,
    availabilityLossMin: i.downtimeMin,
    performanceLossMin: runMin - (i.idealCycleSec * i.total) / 60,
    qualityLossMin: ((i.total - i.good) * i.idealCycleSec) / 60,
  };
}

// ---- Control charts -----------------------------------------------------------------------------------------

export type ChartKind = 'xbar-r' | 'xbar-s' | 'i-mr' | 'p' | 'np' | 'c' | 'u';
export interface Limits { cl: number; ucl: number; lcl: number }
export interface ChartSeries { name: string; points: number[]; limits: Limits[]; /** Rule checks are run on the first series of each chart only. */ zones: boolean }

/** Subgroups: each inner array is one subgroup of measurements. */
export function xbarR(groups: number[][]): ChartSeries[] {
  const n = groups[0]?.length ?? 0;
  if (groups.length < 2) throw new Error('Enter at least two subgroups.');
  if (!SPC[n] || groups.some((g) => g.length !== n)) throw new Error('Every subgroup must have the same size, from 2 to 10 values.');
  const k = SPC[n];
  const means = groups.map(mean), ranges = groups.map((g) => Math.max(...g) - Math.min(...g));
  const xbb = mean(means), rb = mean(ranges);
  return [
    { name: 'X-bar', points: means, limits: means.map(() => ({ cl: xbb, ucl: xbb + k.A2 * rb, lcl: xbb - k.A2 * rb })), zones: true },
    { name: 'Range', points: ranges, limits: ranges.map(() => ({ cl: rb, ucl: k.D4 * rb, lcl: k.D3 * rb })), zones: false },
  ];
}
export function xbarS(groups: number[][]): ChartSeries[] {
  const n = groups[0]?.length ?? 0;
  if (groups.length < 2) throw new Error('Enter at least two subgroups.');
  if (!SPC[n] || groups.some((g) => g.length !== n)) throw new Error('Every subgroup must have the same size, from 2 to 10 values.');
  const k = SPC[n];
  const means = groups.map(mean), sds = groups.map(stdev);
  const xbb = mean(means), sb = mean(sds);
  return [
    { name: 'X-bar', points: means, limits: means.map(() => ({ cl: xbb, ucl: xbb + k.A3 * sb, lcl: xbb - k.A3 * sb })), zones: true },
    { name: 'Standard deviation', points: sds, limits: sds.map(() => ({ cl: sb, ucl: k.B4 * sb, lcl: k.B3 * sb })), zones: false },
  ];
}
export function iMr(xs: number[]): ChartSeries[] {
  if (xs.length < 3) throw new Error('Enter at least three values.');
  const mr = xs.slice(1).map((x, i) => Math.abs(x - xs[i]));
  const xb = mean(xs), mrb = mean(mr);
  return [
    { name: 'Individuals', points: xs, limits: xs.map(() => ({ cl: xb, ucl: xb + 2.66 * mrb, lcl: xb - 2.66 * mrb })), zones: true },
    { name: 'Moving range', points: mr, limits: mr.map(() => ({ cl: mrb, ucl: 3.267 * mrb, lcl: 0 })), zones: false },
  ];
}
/** p chart: defectives and sample size per sample; limits vary with the sample size. */
export function pChart(rows: { count: number; n: number }[]): ChartSeries[] {
  if (rows.length < 2) throw new Error('Enter at least two samples.');
  if (rows.some((r) => !(r.n > 0) || r.count < 0 || r.count > r.n)) throw new Error('Each sample needs a size above zero and a count between 0 and the size.');
  const pb = rows.reduce((s, r) => s + r.count, 0) / rows.reduce((s, r) => s + r.n, 0);
  const points = rows.map((r) => r.count / r.n);
  return [{ name: 'Proportion defective', points, zones: true, limits: rows.map((r) => {
    const s = Math.sqrt((pb * (1 - pb)) / r.n);
    return { cl: pb, ucl: Math.min(1, pb + 3 * s), lcl: Math.max(0, pb - 3 * s) };
  }) }];
}
export function npChart(counts: number[], n: number): ChartSeries[] {
  if (counts.length < 2) throw new Error('Enter at least two samples.');
  if (!(n > 0) || counts.some((c) => c < 0 || c > n)) throw new Error('Counts must be between 0 and the sample size.');
  const pb = mean(counts) / n, s = Math.sqrt(n * pb * (1 - pb));
  return [{ name: 'Number defective', points: counts, zones: true, limits: counts.map(() => ({ cl: n * pb, ucl: n * pb + 3 * s, lcl: Math.max(0, n * pb - 3 * s) })) }];
}
export function cChart(counts: number[]): ChartSeries[] {
  if (counts.length < 2) throw new Error('Enter at least two counts.');
  const cb = mean(counts), s = Math.sqrt(cb);
  return [{ name: 'Defects', points: counts, zones: true, limits: counts.map(() => ({ cl: cb, ucl: cb + 3 * s, lcl: Math.max(0, cb - 3 * s) })) }];
}
export function uChart(rows: { count: number; n: number }[]): ChartSeries[] {
  if (rows.length < 2) throw new Error('Enter at least two samples.');
  if (rows.some((r) => !(r.n > 0) || r.count < 0)) throw new Error('Each sample needs a number of units above zero.');
  const ub = rows.reduce((s, r) => s + r.count, 0) / rows.reduce((s, r) => s + r.n, 0);
  return [{ name: 'Defects per unit', points: rows.map((r) => r.count / r.n), zones: true, limits: rows.map((r) => {
    const s = Math.sqrt(ub / r.n);
    return { cl: ub, ucl: ub + 3 * s, lcl: Math.max(0, ub - 3 * s) };
  }) }];
}

// ---- Run rules ----------------------------------------------------------------------------------------------

export type RuleSet = 'western-electric' | 'nelson';
export interface RuleHit { rule: number; name: string; index: number }

export const WE_RULES = ['One point beyond 3 sigma', 'Two of three points beyond 2 sigma on the same side', 'Four of five points beyond 1 sigma on the same side', 'Eight points in a row on the same side of the centre line'];
export const NELSON_RULES = ['One point beyond 3 sigma', 'Nine points in a row on the same side of the centre line', 'Six points in a row steadily increasing or decreasing',
  'Fourteen points in a row alternating up and down', 'Two of three points beyond 2 sigma on the same side', 'Four of five points beyond 1 sigma on the same side',
  'Fifteen points in a row within 1 sigma of the centre line', 'Eight points in a row beyond 1 sigma on either side'];

/**
 * Points that break a run rule. Each point is scored in sigma units from its own centre line, so charts with
 * limits that change with the sample size (p, u) are handled. The point that completes a pattern is flagged.
 */
export function runRules(points: number[], limits: Limits[], set: RuleSet): RuleHit[] {
  const z = points.map((x, i) => { const l = limits[i]; const s = (l.ucl - l.cl) / 3; return s > 0 ? (x - l.cl) / s : 0; });
  const beyondLimit = points.map((x, i) => x > limits[i].ucl || x < limits[i].lcl);
  const hits: RuleHit[] = [];
  const names = set === 'nelson' ? NELSON_RULES : WE_RULES;
  const hit = (rule: number, index: number) => hits.push({ rule, name: names[rule - 1], index });
  const sign = (v: number) => (v > 0 ? 1 : v < 0 ? -1 : 0);
  const kOfM = (i: number, k: number, m: number, beyond: number) => {
    if (i < m - 1) return false;
    for (const side of [1, -1]) {
      let c = 0;
      for (let j = i - m + 1; j <= i; j++) if (z[j] * side > beyond) c++;
      if (c >= k && z[i] * side > beyond) return true;
    }
    return false;
  };
  const sameSide = (i: number, len: number) => {
    if (i < len - 1) return false;
    const s = sign(z[i]);
    if (!s) return false;
    for (let j = i - len + 1; j <= i; j++) if (sign(z[j]) !== s) return false;
    return true;
  };
  for (let i = 0; i < z.length; i++) {
    if (beyondLimit[i]) hit(1, i);
    if (set === 'western-electric') {
      if (kOfM(i, 2, 3, 2)) hit(2, i);
      if (kOfM(i, 4, 5, 1)) hit(3, i);
      if (sameSide(i, 8)) hit(4, i);
    } else {
      if (sameSide(i, 9)) hit(2, i);
      if (i >= 5) {
        let up = true, down = true;
        for (let j = i - 4; j <= i; j++) { if (!(points[j] > points[j - 1])) up = false; if (!(points[j] < points[j - 1])) down = false; }
        if (up || down) hit(3, i);
      }
      if (i >= 13) {
        let alt = true;
        for (let j = i - 12; j <= i - 1; j++) { const a = points[j] - points[j - 1], b = points[j + 1] - points[j]; if (!(a * b < 0)) { alt = false; break; } }
        if (alt) hit(4, i);
      }
      if (kOfM(i, 2, 3, 2)) hit(5, i);
      if (kOfM(i, 4, 5, 1)) hit(6, i);
      if (i >= 14) { let inside = true; for (let j = i - 14; j <= i; j++) if (Math.abs(z[j]) >= 1) { inside = false; break; } if (inside) hit(7, i); }
      if (i >= 7) { let outside = true; for (let j = i - 7; j <= i; j++) if (Math.abs(z[j]) <= 1) { outside = false; break; } if (outside) hit(8, i); }
    }
  }
  return hits;
}

// ---- SVG charts ---------------------------------------------------------------------------------------------

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const num = (n: number) => (Math.abs(n) >= 1000 || Number.isInteger(n) ? String(Math.round(n * 100) / 100) : String(Number(n.toPrecision(4))));
const head = (W: number, H: number, title: string) => [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="11">`,
  `<rect width="${W}" height="${H}" fill="#fff"/>`, `<text x="16" y="20" font-size="13" font-weight="600" fill="#111827">${esc(title)}</text>`];

/** A control chart: the points joined by a line, centre line, limits (stepped when they vary) and flagged points in red. */
export function controlChartSvg(title: string, s: ChartSeries, flagged: Set<number>): string {
  const W = 760, H = 320, L = 64, R = 70, T = 36, B = 36;
  const vals = [...s.points, ...s.limits.flatMap((l) => [l.ucl, l.lcl, l.cl])].filter(isFinite);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi === lo) { hi += 1; lo -= 1; }
  const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
  const n = s.points.length;
  const px = (i: number) => L + (n === 1 ? 0.5 : i / (n - 1)) * (W - L - R);
  const py = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const out = head(W, H, title);
  for (let k = 0; k <= 4; k++) { const v = lo + ((hi - lo) * k) / 4; out.push(`<line x1="${L}" x2="${W - R}" y1="${py(v).toFixed(1)}" y2="${py(v).toFixed(1)}" stroke="#f3f4f6"/><text x="${L - 6}" y="${(py(v) + 4).toFixed(1)}" text-anchor="end" fill="#6b7280">${esc(num(v))}</text>`); }
  const step = (key: keyof Limits) => s.limits.map((l, i) => {
    const x0 = i === 0 ? px(0) : (px(i - 1) + px(i)) / 2, x1 = i === n - 1 ? px(i) : (px(i) + px(i + 1)) / 2;
    return `${i ? 'L' : 'M'}${x0.toFixed(1)} ${py(l[key]).toFixed(1)}L${x1.toFixed(1)} ${py(l[key]).toFixed(1)}`;
  }).join('');
  out.push(`<path d="${step('ucl')}" fill="none" stroke="#dc2626" stroke-dasharray="6 4"/>`, `<path d="${step('lcl')}" fill="none" stroke="#dc2626" stroke-dasharray="6 4"/>`, `<path d="${step('cl')}" fill="none" stroke="#059669"/>`);
  const last = s.limits[n - 1];
  out.push(`<text x="${W - R + 4}" y="${(py(last.ucl) + 4).toFixed(1)}" fill="#dc2626">UCL ${esc(num(last.ucl))}</text>`, `<text x="${W - R + 4}" y="${(py(last.cl) + 4).toFixed(1)}" fill="#059669">CL ${esc(num(last.cl))}</text>`, `<text x="${W - R + 4}" y="${(py(last.lcl) + 4).toFixed(1)}" fill="#dc2626">LCL ${esc(num(last.lcl))}</text>`);
  out.push(`<path d="${s.points.map((v, i) => `${i ? 'L' : 'M'}${px(i).toFixed(1)} ${py(v).toFixed(1)}`).join('')}" fill="none" stroke="#2563eb" stroke-width="1.5"/>`);
  s.points.forEach((v, i) => out.push(`<circle cx="${px(i).toFixed(1)}" cy="${py(v).toFixed(1)}" r="${flagged.has(i) ? 4.5 : 3}" fill="${flagged.has(i) ? '#dc2626' : '#2563eb'}"><title>${i + 1}: ${esc(num(v))}</title></circle>`));
  const every = Math.max(1, Math.ceil(n / 20));
  for (let i = 0; i < n; i += every) out.push(`<text x="${px(i).toFixed(1)}" y="${H - B + 16}" text-anchor="middle" fill="#6b7280">${i + 1}</text>`);
  out.push('</svg>');
  return out.join('');
}

/** Bars sorted high to low with the cumulative percentage as a line on a right-hand 0 to 100% axis. */
export function paretoSvg(title: string, rows: ParetoRow[], valueLabel: string): string {
  const W = 760, H = 380, L = 56, R = 48, T = 36, B = 90;
  const shown = rows.slice(0, 30);
  const max = Math.max(...shown.map((r) => r.value), 1);
  const bw = (W - L - R) / Math.max(1, shown.length);
  const py = (v: number) => T + (1 - v / max) * (H - T - B), pc = (p: number) => T + (1 - p / 100) * (H - T - B);
  const out = head(W, H, title);
  for (let k = 0; k <= 4; k++) {
    out.push(`<line x1="${L}" x2="${W - R}" y1="${pc(k * 25).toFixed(1)}" y2="${pc(k * 25).toFixed(1)}" stroke="#f3f4f6"/>`,
      `<text x="${L - 6}" y="${(pc(k * 25) + 4).toFixed(1)}" text-anchor="end" fill="#6b7280">${esc(num((max * k) / 4))}</text>`,
      `<text x="${W - R + 6}" y="${(pc(k * 25) + 4).toFixed(1)}" fill="#6b7280">${k * 25}%</text>`);
  }
  out.push(`<line x1="${L}" x2="${W - R}" y1="${pc(80).toFixed(1)}" y2="${pc(80).toFixed(1)}" stroke="#d97706" stroke-dasharray="4 4"/><text x="${W - R - 4}" y="${(pc(80) - 4).toFixed(1)}" text-anchor="end" fill="#d97706">80%</text>`);
  shown.forEach((r, i) => {
    const x = L + i * bw;
    out.push(`<rect x="${(x + bw * 0.1).toFixed(1)}" y="${py(r.value).toFixed(1)}" width="${(bw * 0.8).toFixed(1)}" height="${(H - B - py(r.value)).toFixed(1)}" fill="#2563eb"><title>${esc(r.category)}: ${esc(num(r.value))} ${esc(valueLabel)} (${r.pct.toFixed(1)}%)</title></rect>`);
    const label = r.category.length > 14 ? `${r.category.slice(0, 13)}…` : r.category;
    out.push(`<text transform="translate(${(x + bw / 2).toFixed(1)} ${H - B + 10}) rotate(40)" fill="#374151">${esc(label)}</text>`);
  });
  out.push(`<path d="${shown.map((r, i) => `${i ? 'L' : 'M'}${(L + i * bw + bw / 2).toFixed(1)} ${pc(r.cumPct).toFixed(1)}`).join('')}" fill="none" stroke="#dc2626" stroke-width="2"/>`);
  shown.forEach((r, i) => out.push(`<circle cx="${(L + i * bw + bw / 2).toFixed(1)}" cy="${pc(r.cumPct).toFixed(1)}" r="3" fill="#dc2626"><title>Cumulative ${r.cumPct.toFixed(1)}%</title></circle>`));
  out.push('</svg>');
  return out.join('');
}

/** Histogram with the fitted normal curve and the specification limits. */
export function histogramSvg(title: string, values: number[], m: number, sd: number, lsl?: number, usl?: number, target?: number): string {
  const W = 760, H = 340, L = 48, R = 20, T = 36, B = 40;
  const lo0 = Math.min(...values, ...(lsl !== undefined ? [lsl] : []), m - 3 * sd), hi0 = Math.max(...values, ...(usl !== undefined ? [usl] : []), m + 3 * sd);
  const span = hi0 - lo0 || 1, lo = lo0 - span * 0.05, hi = hi0 + span * 0.05;
  const bins = Math.max(5, Math.min(30, Math.ceil(Math.sqrt(values.length))));
  const dmin = Math.min(...values), dmax = Math.max(...values), width = (dmax - dmin || 1) / bins;
  const counts = new Array(bins).fill(0);
  for (const v of values) counts[Math.min(bins - 1, Math.floor((v - dmin) / width))]++;
  const pdf = (x: number) => (values.length * width * Math.exp(-0.5 * ((x - m) / sd) ** 2)) / (sd * Math.sqrt(2 * Math.PI));
  const top = Math.max(...counts, sd > 0 ? pdf(m) : 0) * 1.1;
  const px = (x: number) => L + ((x - lo) / (hi - lo)) * (W - L - R), py = (y: number) => T + (1 - y / top) * (H - T - B);
  const out = head(W, H, title);
  counts.forEach((c, i) => { const x0 = px(dmin + i * width), x1 = px(dmin + (i + 1) * width); out.push(`<rect x="${x0.toFixed(1)}" y="${py(c).toFixed(1)}" width="${Math.max(0.5, x1 - x0 - 1).toFixed(1)}" height="${(H - B - py(c)).toFixed(1)}" fill="#93c5fd"><title>${esc(num(dmin + i * width))} to ${esc(num(dmin + (i + 1) * width))}: ${c}</title></rect>`); });
  if (sd > 0) { const pts: string[] = []; for (let k = 0; k <= 120; k++) { const x = lo + ((hi - lo) * k) / 120; pts.push(`${k ? 'L' : 'M'}${px(x).toFixed(1)} ${py(pdf(x)).toFixed(1)}`); } out.push(`<path d="${pts.join('')}" fill="none" stroke="#1d4ed8" stroke-width="2"/>`); }
  const vline = (x: number, color: string, label: string) => out.push(`<line x1="${px(x).toFixed(1)}" x2="${px(x).toFixed(1)}" y1="${T}" y2="${H - B}" stroke="${color}" stroke-width="2" stroke-dasharray="6 4"/><text x="${px(x).toFixed(1)}" y="${T - 4}" text-anchor="middle" fill="${color}">${esc(label)}</text>`);
  if (lsl !== undefined) vline(lsl, '#dc2626', `LSL ${num(lsl)}`);
  if (usl !== undefined) vline(usl, '#dc2626', `USL ${num(usl)}`);
  if (target !== undefined) vline(target, '#059669', `Target ${num(target)}`);
  for (let k = 0; k <= 5; k++) { const x = lo + ((hi - lo) * k) / 5; out.push(`<text x="${px(x).toFixed(1)}" y="${H - B + 16}" text-anchor="middle" fill="#6b7280">${esc(num(x))}</text>`); }
  out.push(`<line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="#9ca3af"/>`, '</svg>');
  return out.join('');
}

/** An SVG as an `html` output: the picture in the preview, the SVG itself for Copy and Download. */
export const svgOutput = (svg: string, filename: string) => ({ kind: 'html' as const, html: `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#fff}svg{width:100%;height:auto;display:block}</style>${svg}`, source: svg, filename });
