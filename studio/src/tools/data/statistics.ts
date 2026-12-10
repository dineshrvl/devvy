import { withMerged } from '~/tools/_shared/fold';
import { defineTool, Idle, type Output, type Mode } from '~/core/types';
import { fmt } from '~/tools/_shared/files';

const SAMPLE = '12, 15, 11, 18, 22, 15, 19, 25, 15, 30, 14, 17';

/**
 * Numbers from free text: separated by commas, spaces, semicolons or new lines. Currency signs, percent signs and a
 * Unicode minus are accepted. With `thousands`, commas inside a number (1,234,567) are grouping marks, not separators.
 */
export function parseNumbers(s: string, thousands = false): { values: number[]; skipped: string[] } {
  const values: number[] = [], skipped: string[] = [];
  const text = thousands ? s.replace(/(\d),(?=\d{3}(\D|$))/g, '$1') : s;
  for (const raw of text.split(/[\s,;|]+/).filter(Boolean)) {
    const tok = raw.replace(/\u2212/g, '-');
    const n = Number(tok.replace(/^([+-]?)[$€£¥₹]/, '$1').replace(/%$/, ''));
    if (isFinite(n)) values.push(n); else skipped.push(raw);
  }
  return { values, skipped };
}

export const sum = (v: number[]) => { let s = 0, c = 0; for (const x of v) { const y = x - c; const t = s + y; c = t - s - y; s = t; } return s; };
export const mean = (v: number[]) => sum(v) / v.length;
export const sorted = (v: number[]) => [...v].sort((a, b) => a - b);

export function variance(v: number[], sample = true): number {
  const n = v.length;
  if (n < (sample ? 2 : 1)) return NaN;
  const m = mean(v);
  return sum(v.map((x) => (x - m) ** 2)) / (sample ? n - 1 : n);
}
export const stdev = (v: number[], sample = true) => Math.sqrt(variance(v, sample));

export type PercentileMethod = 'inclusive' | 'exclusive' | 'nearest';
/**
 * The value below which `p` percent of the data falls.
 * inclusive: linear interpolation, as PERCENTILE.INC in spreadsheets and the default in NumPy.
 * exclusive: as PERCENTILE.EXC; undefined near the ends of small data sets.
 * nearest: the nearest-rank method, which always returns one of the data values.
 */
export function percentile(values: number[], p: number, method: PercentileMethod = 'inclusive'): number {
  const s = sorted(values), n = s.length;
  if (!n || p < 0 || p > 100) return NaN;
  if (method === 'nearest') return s[Math.max(0, Math.ceil((p / 100) * n) - 1)];
  const rank = method === 'exclusive' ? (p / 100) * (n + 1) - 1 : (p / 100) * (n - 1);
  if (rank < 0 || rank > n - 1) return NaN;
  const lo = Math.floor(rank), hi = Math.ceil(rank);
  return s[lo] + (s[hi] - s[lo]) * (rank - lo);
}
/** Percent of values at or below `x` (the "weak" percentile rank). */
export function percentileRank(values: number[], x: number): number {
  return values.length ? (values.filter((v) => v <= x).length / values.length) * 100 : NaN;
}

export function modes(v: number[]): number[] {
  const m = new Map<number, number>();
  for (const x of v) m.set(x, (m.get(x) ?? 0) + 1);
  const top = Math.max(...m.values());
  return top < 2 ? [] : [...m.entries()].filter(([, n]) => n === top).map(([x]) => x).sort((a, b) => a - b);
}

function lgamma(x: number): number {
  const g = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x, ser = 1.000000000190015;
  const tmp = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  for (const c of g) ser += c / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}
/** Regularised incomplete beta function, by continued fraction. */
function betaInc(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x > (a + 1) / (a + b + 2)) return 1 - betaInc(1 - x, b, a);
  const tiny = 1e-300;
  let c = 1, d = 1 - ((a + b) * x) / (a + 1);
  d = Math.abs(d) < tiny ? 1 / tiny : 1 / d;
  let h = d;
  for (let m = 1; m <= 300; m++) {
    let num = (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m));
    d = 1 + num * d; d = Math.abs(d) < tiny ? 1 / tiny : 1 / d;
    c = 1 + num / c; if (Math.abs(c) < tiny) c = tiny;
    h *= d * c;
    num = (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1));
    d = 1 + num * d; d = Math.abs(d) < tiny ? 1 / tiny : 1 / d;
    c = 1 + num / c; if (Math.abs(c) < tiny) c = tiny;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 1e-14) break;
  }
  return (front * h) / a;
}
/** Probability that Student's t with `df` degrees of freedom is at most `t`. */
export function tCdf(t: number, df: number): number {
  const tail = 0.5 * betaInc(df / (df + t * t), df / 2, 0.5);
  return t >= 0 ? 1 - tail : tail;
}
/** The t value with probability `p` below it (as T.INV in spreadsheets). */
export function tQuantile(p: number, df: number): number {
  if (!(p > 0 && p < 1) || !(df > 0)) return NaN;
  if (p < 0.5) return -tQuantile(1 - p, df);
  let lo = 0, hi = 1;
  while (tCdf(hi, df) < p && hi < 1e12) hi *= 2;
  for (let i = 0; i < 200 && hi - lo > 1e-13 * Math.max(1, hi); i++) { const mid = (lo + hi) / 2; if (tCdf(mid, df) < p) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
/** Half-width of the confidence interval for the mean, from the sample standard deviation and Student's t. */
export function meanMargin(v: number[], confidence = 0.95): number {
  const n = v.length;
  return n < 2 ? NaN : (tQuantile(1 - (1 - confidence) / 2, n - 1) * stdev(v, true)) / Math.sqrt(n);
}
/** Median absolute deviation: the median distance from the median. Not thrown off by outliers. */
export function mad(v: number[]): number {
  const m = percentile(v, 50);
  return percentile(v.map((x) => Math.abs(x - m)), 50);
}
/** Mean after dropping a share of the values from each end. */
export function trimmedMean(v: number[], share = 0.1): number {
  const s = sorted(v), k = Math.floor(s.length * share);
  return mean(s.slice(k, s.length - k));
}
/** Equal-width classes for a frequency table. The number of classes follows Sturges' rule unless given. */
export function frequency(v: number[], classes = 0): { from: number; to: number; count: number }[] {
  const s = sorted(v), n = s.length;
  if (!n) return [];
  const lo = s[0], hi = s[n - 1];
  if (lo === hi) return [{ from: lo, to: hi, count: n }];
  const k = classes > 0 ? Math.floor(classes) : Math.min(30, Math.max(3, Math.ceil(Math.log2(n) + 1)));
  const width = (hi - lo) / k;
  const out = Array.from({ length: k }, (_, i) => ({ from: lo + i * width, to: i === k - 1 ? hi : lo + (i + 1) * width, count: 0 }));
  for (const x of s) out[Math.min(k - 1, Math.floor((x - lo) / width))].count++;
  return out;
}

export interface Summary {
  count: number; sum: number; mean: number; median: number; modes: number[]; min: number; max: number; range: number;
  q1: number; q3: number; iqr: number; variance: number; stdev: number; popVariance: number; popStdev: number;
  sem: number; cv: number; skewness: number; kurtosis: number; geometricMean: number; harmonicMean: number; outliers: number[];
}
export function summarize(v: number[]): Summary {
  const n = v.length, m = mean(v), s = sorted(v);
  const sd = stdev(v, true), psd = stdev(v, false);
  const q1 = percentile(v, 25), q3 = percentile(v, 75), iqr = q3 - q1;
  const m3 = sum(v.map((x) => (x - m) ** 3)) / n, m4 = sum(v.map((x) => (x - m) ** 4)) / n;
  const positive = v.every((x) => x > 0);
  return {
    count: n, sum: sum(v), mean: m, median: percentile(v, 50), modes: modes(v), min: s[0], max: s[n - 1], range: s[n - 1] - s[0],
    q1, q3, iqr, variance: variance(v, true), stdev: sd, popVariance: variance(v, false), popStdev: psd,
    sem: sd / Math.sqrt(n), cv: m !== 0 ? (sd / Math.abs(m)) * 100 : NaN,
    // Adjusted Fisher-Pearson skewness and sample excess kurtosis, as in spreadsheets (SKEW, KURT).
    skewness: n > 2 && psd > 0 ? (Math.sqrt(n * (n - 1)) / (n - 2)) * (m3 / psd ** 3) : NaN,
    kurtosis: n > 3 && psd > 0 ? ((n - 1) / ((n - 2) * (n - 3))) * ((n + 1) * (m4 / psd ** 4 - 3) + 6) : NaN,
    geometricMean: positive ? Math.exp(sum(v.map(Math.log)) / n) : NaN,
    harmonicMean: positive ? n / sum(v.map((x) => 1 / x)) : NaN,
    outliers: s.filter((x) => x < q1 - 1.5 * iqr || x > q3 + 1.5 * iqr),
  };
}

const f = (n: number, d = 4) => (isFinite(n) ? fmt(n, d) : 'not defined');
const src = [{ id: 'src', kind: 'code' as const, label: 'Numbers', sample: SAMPLE, placeholder: 'Type or paste numbers, separated by commas, spaces or new lines' }];
const digits = { id: 'digits', label: 'Decimal places', kind: 'range' as const, default: 4, min: 0, max: 10, help: 'The most decimal places shown in results. Trailing zeros are not shown.' };
const thousandsOpt = { id: 'thousands', label: 'Commas inside numbers are thousands separators', kind: 'toggle' as const, default: false, help: 'Turn on for values such as 1,234,567. Separate the numbers with spaces or new lines.' };
function numbers(input: string, thousands = false): number[] {
  if (!input.trim()) throw new Idle();
  const { values, skipped } = parseNumbers(input, thousands);
  if (!values.length) throw new Error(`No numbers found. ${skipped.length ? `These could not be read: ${skipped.slice(0, 5).join(', ')}` : ''}`);
  return values;
}
const skippedRow = (input: string, thousands = false) => { const { skipped } = parseNumbers(input, thousands); return skipped.length ? [{ label: 'Skipped (not numbers)', value: skipped.slice(0, 20).join(', ') }] : []; };

const ALL_MODES: Mode[] = [
    { id: 'statistics-calculator', name: 'Summary statistics', inputs: src,
      help: {
        summary: 'Describes a list of numbers: the average, the middle value, how spread out the values are and which ones are unusually far from the rest. Use it for test scores, measurements, prices or any column of figures.',
        steps: [
          'Type or paste the numbers.',
          'Read the Summary tab. Mean is the ordinary average and median is the middle value when the numbers are sorted.',
          'Open Sorted values to see how far each number is from the mean, and Frequency to see how many fall into each range.',
        ],
        example: { input: '12, 15, 11, 18, 22, 15, 19, 25, 15, 30, 14, 17', output: 'Mean 17.75 · Median 16 · Mode 15 · Smallest 11 · Largest 30 · Standard deviation 5.5453 (sample) · Outliers 30' },
        notes: [
          'Separate the numbers with commas, spaces, semicolons or new lines. A leading currency sign and a trailing % are ignored, so 15% is read as 15.',
          'Standard deviation and variance are given twice. Use "sample" when the numbers are a selection from a larger group, and "population" when they are the whole group.',
          'The confidence interval is the range that probably contains the true average of the larger group the numbers were drawn from. It assumes a random sample and roughly bell-shaped data.',
          'Quartiles use the same method as QUARTILE.INC in spreadsheets. Other programs can give slightly different quartiles for small lists.',
          'Outliers are values more than 1.5 times the interquartile range below Q1 or above Q3. It is a rule of thumb, not proof of an error.',
          'A z-score says how many standard deviations a value is from the mean. Skewness measures lopsidedness and excess kurtosis how heavy the tails are; both are 0 for a perfect bell curve.',
          'Geometric and harmonic means are "not defined" when any number is zero or negative.',
          'Anything that cannot be read as a number is skipped and listed at the bottom of the summary.',
        ] },
      options: [digits, thousandsOpt, { id: 'confidence', label: 'Confidence level', kind: 'select', default: '95', help: 'How sure the interval for the mean should be. A higher level gives a wider interval.', choices: [{ value: '90', label: '90%' }, { value: '95', label: '95%' }, { value: '99', label: '99%' }] }], keywords: ['mean', 'median', 'mode', 'average', 'range', 'quartiles'],
      run: (ctx) => {
        const v = numbers(ctx.input.src ?? '', !!ctx.opt.thousands), s = summarize(v), d = Number(ctx.opt.digits ?? 4);
        const conf = Math.min(99.9, Math.max(50, Number(ctx.opt.confidence ?? 95) || 95)), margin = meanMargin(v, conf / 100);
        const classes = frequency(v);
        return { kind: 'multi', parts: [
          { title: 'Summary', output: { kind: 'kv', hero: true, rows: [
            { label: 'Mean', value: f(s.mean, d), hint: 'the average' }, { label: 'Count', value: fmt(s.count) }, { label: 'Sum', value: f(s.sum, d) },
            { label: 'Median', value: f(s.median, d), hint: 'the middle value' }, { label: 'Mode', value: s.modes.length ? s.modes.map((x) => f(x, d)).join(', ') : 'No value repeats', hint: 'most frequent' },
            { label: 'Smallest', value: f(s.min, d) }, { label: 'Largest', value: f(s.max, d) }, { label: 'Range', value: f(s.range, d) },
            { label: 'Lower quartile (Q1)', value: f(s.q1, d) }, { label: 'Upper quartile (Q3)', value: f(s.q3, d) }, { label: 'Interquartile range', value: f(s.iqr, d) },
            { label: 'Standard deviation', value: f(s.stdev, d), hint: 'sample (n - 1)' }, { label: 'Variance', value: f(s.variance, d), hint: 'sample (n - 1)' },
            { label: 'Standard deviation', value: f(s.popStdev, d), hint: 'population (n)' }, { label: 'Variance', value: f(s.popVariance, d), hint: 'population (n)' },
            { label: 'Standard error of the mean', value: f(s.sem, d) },
            { label: `${fmt(conf, 1)}% confidence interval of the mean`, value: isFinite(margin) ? `${f(s.mean - margin, d)} to ${f(s.mean + margin, d)}` : 'not defined', hint: isFinite(margin) ? `mean ± ${f(margin, d)}, Student's t with ${v.length - 1} degrees of freedom` : 'needs at least two numbers' },
            { label: 'Coefficient of variation', value: isFinite(s.cv) ? `${f(s.cv, 2)}%` : 'not defined' },
            { label: 'Median absolute deviation', value: f(mad(v), d), hint: 'spread that outliers do not distort' },
            { label: 'Trimmed mean', value: f(trimmedMean(v, 0.1), d), hint: 'without the lowest and highest 10%' },
            { label: 'Skewness', value: f(s.skewness, d) }, { label: 'Excess kurtosis', value: f(s.kurtosis, d) },
            { label: 'Geometric mean', value: f(s.geometricMean, d), hint: 'positive values only' }, { label: 'Harmonic mean', value: f(s.harmonicMean, d), hint: 'positive values only' },
            { label: 'Outliers', value: s.outliers.length ? s.outliers.map((x) => f(x, d)).join(', ') : 'None', hint: 'beyond 1.5 x IQR from the quartiles' },
            ...skippedRow(ctx.input.src ?? '', !!ctx.opt.thousands)] } },
          { title: 'Sorted values', output: { kind: 'table', columns: ['Rank', 'Value', 'Distance from mean', 'Z-score', 'Percentile rank'], filename: 'sorted-values.csv',
            rows: sorted(v).map((x, i) => [i + 1, x, f(x - s.mean, d), s.stdev > 0 ? f((x - s.mean) / s.stdev, 2) : '', `${f(percentileRank(v, x), 1)}%`]) } },
          { title: 'Frequency', output: { kind: 'table', columns: ['From', 'To', 'Count', 'Share', 'Cumulative'], filename: 'frequency.csv',
            rows: classes.map((c, i) => [f(c.from, d), f(c.to, d), c.count, `${f((c.count / v.length) * 100, 1)}%`, `${f((classes.slice(0, i + 1).reduce((n, x) => n + x.count, 0) / v.length) * 100, 1)}%`]) } },
        ] };
      } },
    { id: 'standard-deviation', name: 'Standard deviation', inputs: src, keywords: ['variance', 'sigma', 'spread', 'sd'],
      help: {
        summary: 'Works out the standard deviation of a list of numbers: a single figure for how far the values typically are from their average. A small value means the numbers are close together. The Working tab shows every step, which helps with homework and with checking a result by hand.',
        example: { input: '2, 4, 4, 4, 5, 5, 7, 9', output: 'Sample: 2.1381 (variance 4.5714) · Population: 2 (variance 4) · Mean 5' },
        notes: [
          'Choose "A sample" when the numbers are part of a larger group you want to draw conclusions about, which is the usual case. Choose "The whole population" when you have every value. The sample figure is always slightly larger.',
          'A sample needs at least two numbers.',
          'Variance is the standard deviation squared. Coefficient of variation is the standard deviation as a percentage of the mean, for comparing spread between sets with different units or sizes.',
          'The "about 68%" and "about 95%" hints hold only for bell-shaped data.',
          'Separate the numbers with commas, spaces, semicolons or new lines. A leading currency sign and a trailing % are ignored, so 15% is read as 15.',
        ] },
      options: [
        { id: 'kind', label: 'The numbers are', kind: 'select', default: 'sample', help: 'Decides whether the sum of squared differences is divided by n - 1 or by n.', choices: [{ value: 'sample', label: 'A sample (divide by n - 1)' }, { value: 'population', label: 'The whole population (divide by n)' }] },
        digits, thousandsOpt],
      run: (ctx) => {
        const v = numbers(ctx.input.src ?? '', !!ctx.opt.thousands), d = Number(ctx.opt.digits), sample = ctx.opt.kind !== 'population';
        if (sample && v.length < 2) throw new Error('A sample needs at least two numbers. Add another value, or choose "The whole population".');
        const m = mean(v), sd = stdev(v, sample), ss = sum(v.map((x) => (x - m) ** 2));
        return { kind: 'multi', parts: [
          { title: 'Result', output: { kind: 'kv', hero: true, rows: [
            { label: `Standard deviation (${sample ? 'sample' : 'population'})`, value: f(sd, d), hint: sample ? 's = square root of (sum of squares / (n - 1))' : 'sigma = square root of (sum of squares / n)' },
            { label: 'Variance', value: f(variance(v, sample), d) }, { label: 'Mean', value: f(m, d) }, { label: 'Count (n)', value: fmt(v.length) },
            { label: 'Sum of squared differences', value: f(ss, d) }, { label: 'Standard error of the mean', value: f(sd / Math.sqrt(v.length), d) },
            { label: 'Coefficient of variation', value: m !== 0 ? `${f((sd / Math.abs(m)) * 100, 2)}%` : 'not defined' },
            { label: 'Mean ± 1 SD', value: `${f(m - sd, d)} to ${f(m + sd, d)}`, hint: 'about 68% of values when the data is bell-shaped' },
            { label: 'Mean ± 2 SD', value: `${f(m - 2 * sd, d)} to ${f(m + 2 * sd, d)}`, hint: 'about 95%' },
            { label: sample ? 'Population standard deviation' : 'Sample standard deviation', value: f(stdev(v, !sample), d), hint: 'the other formula, for comparison' },
            ...skippedRow(ctx.input.src ?? '', !!ctx.opt.thousands)] } },
          { title: 'Working', output: { kind: 'table', columns: ['Value', 'Value - mean', 'Squared'], filename: 'standard-deviation-working.csv', rows: v.map((x) => [x, f(x - m, d), f((x - m) ** 2, d)]) } },
        ] };
      } },
    { id: 'percentile-calculator', name: 'Percentiles', inputs: src, keywords: ['quartile', 'percentile rank', 'p90', 'p95', 'p99', 'median'],
      help: {
        summary: 'Finds the value below which a chosen share of the numbers fall. The 90th percentile is the value that 90% of the numbers do not exceed. It also works the other way round and tells you where a particular value ranks. Use it for response times, exam marks or salaries.',
        steps: [
          'Type or paste the numbers.',
          'Move the Percentile slider to the share you want, for example 90.',
          'To rank a value, enter it under "Find the rank of this value".',
        ],
        example: { input: '12, 15, 11, 18, 22, 15, 19, 25, 15, 30, 14, 17   (90th percentile)', output: '24.7 with the inclusive method, 28.5 exclusive, 25 nearest rank', note: 'The percentile rank of 20 in this list is 75%: 9 of the 12 numbers are at or below it.' },
        notes: [
          'There is no single agreed formula for percentiles, which is why there are three methods. They agree closely on large lists and can differ noticeably on small ones.',
          'The two interpolated methods can return a value between two numbers in the list. Nearest rank always returns a number from the list.',
          'The exclusive method is "not defined" for percentiles too close to 0 or 100 for the length of the list.',
          'The Common percentiles tab lists the 1st to the 99th with the chosen method.',
          'Separate the numbers with commas, spaces, semicolons or new lines. A leading currency sign and a trailing % are ignored, so 15% is read as 15.',
        ] },
      options: [
        { id: 'p', label: 'Percentile', kind: 'range', default: 90, min: 0, max: 100, step: 0.5, unit: 'th' },
        { id: 'method', label: 'Method', kind: 'select', default: 'inclusive', help: 'Use the inclusive method unless you need to match another program or a textbook.', choices: [
          { value: 'inclusive', label: 'Interpolated, inclusive (spreadsheet PERCENTILE.INC)' }, { value: 'exclusive', label: 'Interpolated, exclusive (PERCENTILE.EXC)' }, { value: 'nearest', label: 'Nearest rank (always a value from the list)' }] },
        { id: 'value', label: 'Find the rank of this value', kind: 'number', default: 20, help: 'Shows the percent of numbers at or below it.' },
        digits, thousandsOpt],
      run: (ctx) => {
        const v = numbers(ctx.input.src ?? '', !!ctx.opt.thousands), d = Number(ctx.opt.digits), method = ctx.opt.method as PercentileMethod, p = Number(ctx.opt.p);
        const at = (q: number) => f(percentile(v, q, method), d);
        const x = Number(ctx.opt.value);
        const rows: Output = { kind: 'kv', hero: true, rows: [
          { label: `${fmt(p, 1)}th percentile`, value: at(p), hint: `${fmt(p, 1)}% of the numbers are at or below this` },
          ...(ctx.opt.value !== '' && isFinite(x) ? [{ label: `Percentile rank of ${fmt(x, d)}`, value: `${f(percentileRank(v, x), 2)}%`, hint: `${v.filter((y) => y <= x).length} of ${v.length} numbers are at or below it` }] : []),
          { label: 'Count', value: fmt(v.length) }, { label: 'Smallest', value: f(Math.min(...v), d) }, { label: 'Lower quartile (25th)', value: at(25) },
          { label: 'Median (50th)', value: at(50) }, { label: 'Upper quartile (75th)', value: at(75) }, { label: 'Largest', value: f(Math.max(...v), d) },
          ...skippedRow(ctx.input.src ?? '', !!ctx.opt.thousands)] };
        return { kind: 'multi', parts: [
          { title: 'Result', output: rows },
          { title: 'Common percentiles', output: { kind: 'table', columns: ['Percentile', 'Value'], filename: 'percentiles.csv', rows: [1, 5, 10, 20, 25, 30, 40, 50, 60, 70, 75, 80, 90, 95, 99].map((q) => [`${q}th`, at(q)]) } },
        ] };
      } },
];

const MERGED = withMerged(ALL_MODES, {"id": "show", "label": "Show", "help": "Full summary covers everything at once. The other two focus on one measure with its working and extra settings."}, [{"id": "statistics-calculator", "key": "summary", "label": "Full summary"}, {"id": "standard-deviation", "key": "sd", "label": "Standard deviation, step by step", "name": "Standard deviation calculator"}, {"id": "percentile-calculator", "key": "pct", "label": "Percentiles and percentile rank", "name": "Percentile calculator"}], { name: "Summary statistics" });

export default defineTool({
  id: 'data-statistics', name: 'Statistics', category: 'data', icon: 'Sigma',
  description: 'Mean, median, spread, confidence interval, percentiles, z-scores and a frequency table for a list of numbers.',
  keywords: ['average', 'descriptive statistics', 'variance', 'quartile'],
  aliases: [...MERGED.aliases],
  modes: MERGED.modes,
});
