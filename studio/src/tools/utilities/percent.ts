import { defineTool, Idle } from '~/core/types';
import { kv, need, parseNumbers, positive, sig } from './_util';

export function gcd(a: number, b: number): number {
  a = Math.abs(a); b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a;
}

/** Scale decimals up to whole numbers, then reduce: (1.5, 4.5) -> [1, 3]. */
export function simplifyRatio(parts: number[]): number[] {
  let scale = 1;
  for (let i = 0; i < 9 && parts.some((p) => Math.abs(p * scale - Math.round(p * scale)) > 1e-9); i++) scale *= 10;
  const ints = parts.map((p) => Math.round(p * scale));
  const g = ints.reduce((a, b) => gcd(a, b), 0) || 1;
  return ints.map((n) => n / g);
}

export interface Stats { count: number; sum: number; mean: number; median: number; modes: number[]; min: number; max: number; range: number; variance: number; sd: number; sampleSd: number; geometric: number; harmonic: number; q1: number; q3: number }

function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function stats(values: number[]): Stats {
  const n = values.length, s = [...values].sort((a, b) => a - b);
  const sum = values.reduce((a, b) => a + b, 0), mean = sum / n;
  const counts = new Map<number, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  const top = Math.max(...counts.values());
  // A value is a mode when it repeats and nothing occurs more often. A list of one repeated value has that value as its mode.
  const modes = top > 1 ? [...counts].filter(([, c]) => c === top).map(([v]) => v).sort((a, b) => a - b) : [];
  const ss = values.reduce((a, v) => a + (v - mean) ** 2, 0);
  const allPos = values.every((v) => v > 0);
  return {
    count: n, sum, mean, median: quantile(s, 0.5), modes, min: s[0], max: s[n - 1], range: s[n - 1] - s[0],
    variance: ss / n, sd: Math.sqrt(ss / n), sampleSd: n > 1 ? Math.sqrt(ss / (n - 1)) : NaN,
    geometric: allPos ? Math.exp(values.reduce((a, v) => a + Math.log(v), 0) / n) : NaN,
    harmonic: allPos ? n / values.reduce((a, v) => a + 1 / v, 0) : NaN,
    q1: quantile(s, 0.25), q3: quantile(s, 0.75),
  };
}

/** Lines of "value, weight" (comma, space, tab, x or @ between them). */
export function parseWeighted(src: string): { value: number; weight: number }[] {
  const lines = String(src ?? '').split(/\n|;/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) throw new Idle('Enter values and weights');
  return lines.map((line) => {
    const parts = line.split(/[\s,x×@*]+/).filter(Boolean);
    if (parts.length !== 2) throw new Error(`"${line}" needs a value and a weight, for example "85, 3".`);
    const [value, weight] = parts.map((p) => Number(p.replace(/%$/, '')));
    if (!isFinite(value) || !isFinite(weight)) throw new Error(`"${line}" contains something that is not a number.`);
    if (weight < 0) throw new Error(`"${line}" has a negative weight.`);
    return { value, weight };
  });
}

export function weightedMean(items: { value: number; weight: number }[]): number {
  const w = items.reduce((a, i) => a + i.weight, 0);
  if (!(w > 0)) throw new Error('The weights must add up to more than zero.');
  return items.reduce((a, i) => a + i.value * i.weight, 0) / w;
}

const pct = (n: number) => `${sig(n, 8)} %`;

export default defineTool({
  id: 'percent-ratio', name: 'Percentages and Ratios', category: 'utilities', icon: 'Percent',
  description: 'Percentages, percentage change, ratios, proportions, averages and screen resolution.',
  keywords: ['percent', 'ratio', 'mean', 'statistics'],
  modes: [
    { id: 'percentage-calculator', name: 'Percentage',
      help: {
        summary: 'Answers the six common percentage questions: a percentage of a number, one number as a percentage of another, the whole from a part, an increase, a decrease, and the value before a rise. All of them rest on one rule: P % of X = X × P ÷ 100.',
        steps: [
          'Choose the question that matches yours.',
          'Fill in P (the percentage) and X, and Y when the question asks for it.',
        ],
        example: { input: 'What is P % of X? with P = 15, X = 240', output: '15 % of 240: 36\nThe rest: 204' },
        notes: [
          'X as a percentage of Y = X ÷ Y × 100. The whole = X ÷ P × 100. Increase = X × (1 + P ÷ 100) and decrease = X × (1 − P ÷ 100). Value before a rise = X ÷ (1 + P ÷ 100).',
          'To find a value before a fall, use the last question with a negative P, for example −20.',
          'Undoing a rise is not the same as taking the same percentage off: 120 after a 20 % rise was 100, but 120 less 20 % is 96.',
        ],
      },
      description: 'The common percentage questions in one place.', keywords: ['percent of', 'what percent'],
      options: [
        { id: 'form', label: 'Question', kind: 'select', default: 'of', help: 'Pick the sentence that matches what you want to know, then fill in the letters it mentions.', choices: [
          { value: 'of', label: 'What is P % of X?' }, { value: 'is', label: 'X is what % of Y?' }, { value: 'whole', label: 'X is P % of what?' },
          { value: 'inc', label: 'Increase X by P %' }, { value: 'dec', label: 'Decrease X by P %' }, { value: 'before', label: 'X after a P % rise: what was it before?' }] },
        { id: 'p', label: 'P (percent)', kind: 'number', default: 15, unit: '%', showIf: (o) => o.form !== 'is' },
        { id: 'x', label: 'X', kind: 'number', default: 240 },
        { id: 'y', label: 'Y', kind: 'number', default: 960, showIf: (o) => o.form === 'is' },
      ],
      run: ({ opt }) => {
        const x = need(opt, 'x', 'X');
        if (opt.form === 'is') {
          const y = need(opt, 'y', 'Y');
          if (y === 0) throw new Error('Y cannot be zero.');
          return kv([{ label: `${sig(x)} as a share of ${sig(y)}`, value: pct((x / y) * 100) }, { label: 'As a fraction', value: sig(x / y) }, { label: 'The rest', value: pct(100 - (x / y) * 100) }]);
        }
        const p = need(opt, 'p', 'P');
        switch (opt.form) {
          case 'whole': if (p === 0) throw new Error('P cannot be zero.'); return kv([{ label: `${sig(x)} is ${sig(p)} % of`, value: sig((x / p) * 100) }]);
          case 'inc': return kv([{ label: `${sig(x)} increased by ${sig(p)} %`, value: sig(x * (1 + p / 100)) }, { label: 'Amount added', value: sig((x * p) / 100) }]);
          case 'dec': return kv([{ label: `${sig(x)} decreased by ${sig(p)} %`, value: sig(x * (1 - p / 100)) }, { label: 'Amount removed', value: sig((x * p) / 100) }]);
          case 'before': if (p === -100) throw new Error('P cannot be -100.'); return kv([{ label: 'Value before the change', value: sig(x / (1 + p / 100)) }, { label: 'Size of the change', value: sig(x - x / (1 + p / 100)) }]);
          default: return kv([{ label: `${sig(p)} % of ${sig(x)}`, value: sig((x * p) / 100) }, { label: 'The rest', value: sig(x - (x * p) / 100) }]);
        }
      } },

    { id: 'percentage-change', name: 'Percentage change',
      help: {
        summary: 'Shows by what percentage a value went up or down. Change = (new value − old value) ÷ old value × 100. Use it for price rises, growth figures and comparing results.',
        example: { input: 'From 80 to 100', output: 'Increase 25 %\nChange needed to go back -20 %' },
        notes: [
          'The change is measured against the starting value, so going from 80 to 100 is +25 % but going back is −20 %.',
          'Percentage difference is a separate measure that treats both values equally: the gap divided by their average.',
          'The starting value cannot be zero.',
        ],
      },
      description: 'Increase or decrease from one value to another.', keywords: ['increase', 'decrease', 'difference', 'growth'],
      options: [{ id: 'from', label: 'From', kind: 'number', default: 80 }, { id: 'to', label: 'To', kind: 'number', default: 100 }],
      run: ({ opt }) => {
        const a = need(opt, 'from', 'the starting value'), b = need(opt, 'to', 'the new value');
        if (a === 0) throw new Error('The starting value cannot be zero, because a change from zero has no percentage.');
        const ch = ((b - a) / Math.abs(a)) * 100, mid = (Math.abs(a) + Math.abs(b)) / 2;
        return kv([{ label: ch > 0 ? 'Increase' : ch < 0 ? 'Decrease' : 'No change', value: pct(Math.abs(ch)), hint: `${ch >= 0 ? '+' : '-'}${sig(Math.abs(ch), 8)} %` },
          { label: 'Difference', value: sig(b - a) }, { label: 'Multiplier', value: `${sig(b / a, 8)} x` },
          { label: 'Change needed to go back', value: b !== 0 ? pct(((a - b) / Math.abs(b)) * 100) : '-' },
          { label: 'Percentage difference', value: mid ? pct((Math.abs(b - a) / mid) * 100) : '-', hint: 'Relative to the average of both values' }]);
      } },

    { id: 'ratio-calculator', name: 'Ratio',
      help: {
        summary: 'Reduces a ratio to its simplest whole numbers, shows each part as a share of the whole, and divides an amount in that ratio. A ratio is simplified by dividing every part by their greatest common divisor. Use it for recipes, mixes, screen shapes and sharing money.',
        example: { input: 'Ratio 1920 : 1080, amount to divide 600', output: 'Simplified 16 : 9\n600 divided in this ratio 384 : 216' },
        notes: [
          'Write the parts with colons, slashes or the word "to". Two or more parts are accepted, and decimals such as 1.5 : 4.5 work.',
          'Each share of the amount is amount × part ÷ sum of all parts.',
          'Parts cannot be negative, and at least one must be above zero.',
        ],
      },
      description: 'Simplify a ratio, see each part as a share, and divide an amount by it.', keywords: ['simplify ratio', 'divide in ratio', 'parts'],
      options: [
        { id: 'ratio', label: 'Ratio', kind: 'text', default: '1920 : 1080', placeholder: '3 : 4 : 5', help: 'Two or more parts separated by colons.' },
        { id: 'total', label: 'Amount to divide (optional)', kind: 'number', default: 600, help: 'A total to share out in the ratio, for example 600 between 2 : 1.' },
      ],
      run: ({ opt }) => {
        const src = String(opt.ratio ?? '').trim();
        if (!src) throw new Idle('Enter a ratio');
        const parts = src.split(/[:/]|\bto\b/).map((s) => Number(s.trim()));
        if (parts.length < 2 || parts.some((p) => !isFinite(p))) throw new Error('Write the ratio as numbers separated by colons, for example 3 : 4.');
        if (parts.some((p) => p < 0) || parts.every((p) => p === 0)) throw new Error('The parts must be positive.');
        const simple = simplifyRatio(parts), sum = parts.reduce((a, b) => a + b, 0), min = Math.min(...parts.filter((p) => p > 0));
        const rows = [{ label: 'Simplified', value: simple.join(' : ') }, { label: 'With the smallest part as 1', value: parts.map((p) => sig(p / min, 6)).join(' : ') },
          { label: 'Shares', value: parts.map((p) => `${sig((p / sum) * 100, 6)} %`).join(' : ') }];
        if (parts.length === 2 && parts[1] !== 0) rows.push({ label: 'As a decimal', value: sig(parts[0] / parts[1]) });
        const total = Number(opt.total);
        if (opt.total !== '' && isFinite(total) && total !== 0) rows.push({ label: `${sig(total)} divided in this ratio`, value: parts.map((p) => sig((total * p) / sum, 8)).join(' : ') });
        return kv(rows);
      } },

    { id: 'proportion-calculator', name: 'Proportion',
      help: {
        summary: 'Finds the missing number in A / B = C / D when you know the other three, by cross-multiplying (A × D = B × C). Use it to scale a recipe, convert at a known rate or resize something in proportion.',
        steps: [
          'Choose which of the four values to solve for.',
          'Enter the other three.',
        ],
        example: { input: 'Solve for D with A = 3, B = 4, C = 12', output: 'D = 16', note: '3 is to 4 as 12 is to 16.' },
        notes: [
          'Some combinations would divide by zero, for example solving for D when A is 0. Change the values if you see that message.',
        ],
      },
      description: 'Solve A / B = C / D for the missing value.', keywords: ['rule of three', 'cross multiply', 'solve for x'],
      options: [
        { id: 'solve', label: 'Solve for', kind: 'select', default: 'd', choices: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }, { value: 'c', label: 'C' }, { value: 'd', label: 'D' }] },
        { id: 'a', label: 'A', kind: 'number', default: 3, showIf: (o) => o.solve !== 'a' }, { id: 'b', label: 'B', kind: 'number', default: 4, showIf: (o) => o.solve !== 'b' },
        { id: 'c', label: 'C', kind: 'number', default: 12, showIf: (o) => o.solve !== 'c' }, { id: 'd', label: 'D', kind: 'number', default: 16, showIf: (o) => o.solve !== 'd' },
      ],
      run: ({ opt }) => {
        const k = opt.solve as 'a' | 'b' | 'c' | 'd';
        const v: Record<string, number> = {};
        for (const id of ['a', 'b', 'c', 'd']) if (id !== k) v[id] = need(opt, id, id.toUpperCase());
        const div = (n: number, d: number) => { if (d === 0) throw new Error('This would divide by zero. Change the values.'); return n / d; };
        const x = k === 'a' ? div(v.b * v.c, v.d) : k === 'b' ? div(v.a * v.d, v.c) : k === 'c' ? div(v.a * v.d, v.b) : div(v.b * v.c, v.a);
        v[k] = x;
        return kv([{ label: k.toUpperCase(), value: sig(x) }, { label: 'Proportion', value: `${sig(v.a)} / ${sig(v.b)} = ${sig(v.c)} / ${sig(v.d)}` },
          { label: 'Both sides equal', value: v.b !== 0 ? sig(v.a / v.b) : '-' }, { label: 'Cross products', value: `${sig(v.a * v.d)} = ${sig(v.b * v.c)}` }]);
      } },

    { id: 'average-calculator', name: 'Average',
      help: {
        summary: 'Gives the mean, median, mode and measures of spread for a list of numbers. The mean is the sum divided by the count; the median is the middle value when sorted; the mode is the value that appears most often.',
        example: { input: '12, 15, 15, 18, 21, 24, 30', output: 'Mean 19.28571429\nMedian 18\nMode 15' },
        notes: [
          'Two standard deviations are shown. Use Population when the list is the whole group, and Sample (which divides by n − 1) when it is a sample from a larger group. The variance shown is the population one.',
          'Mode says None when no value is repeated. When several values tie for the most appearances, all of them are listed.',
          'Quartiles are found by linear interpolation between the sorted values, the same method as QUARTILE.INC in spreadsheets.',
          'The geometric and harmonic means need every number to be above zero.',
        ],
      },
      description: 'Mean, median, mode, spread and other statistics for a list of numbers.', keywords: ['mean', 'median', 'mode', 'standard deviation', 'statistics'],
      options: [{ id: 'values', label: 'Numbers', kind: 'text', multiline: true, default: '12, 15, 15, 18, 21, 24, 30', help: 'Separate with commas, spaces or new lines.' }],
      run: ({ opt }) => {
        const s = stats(parseNumbers(opt.values));
        return kv([{ label: 'Mean', value: sig(s.mean) }, { label: 'Median', value: sig(s.median) }, { label: 'Mode', value: s.modes.length ? s.modes.map((m) => sig(m)).join(', ') : 'None' },
          { label: 'Count', value: String(s.count) }, { label: 'Sum', value: sig(s.sum) }, { label: 'Smallest', value: sig(s.min) }, { label: 'Largest', value: sig(s.max) }, { label: 'Range', value: sig(s.range) },
          { label: 'Lower quartile', value: sig(s.q1) }, { label: 'Upper quartile', value: sig(s.q3) },
          { label: 'Standard deviation', value: sig(s.sd), hint: 'Population' }, { label: 'Standard deviation', value: isNaN(s.sampleSd) ? '-' : sig(s.sampleSd), hint: 'Sample' }, { label: 'Variance', value: sig(s.variance), hint: 'Population' },
          { label: 'Geometric mean', value: isNaN(s.geometric) ? 'Needs positive numbers' : sig(s.geometric) }, { label: 'Harmonic mean', value: isNaN(s.harmonic) ? 'Needs positive numbers' : sig(s.harmonic) }]);
      } },

    { id: 'weighted-average', name: 'Weighted average',
      help: {
        summary: 'Works out an average where some values count more than others, such as grades weighted by credits or prices weighted by quantity. Weighted average = sum of (value × weight) ÷ sum of weights.',
        steps: [
          'Enter one value and its weight per line, separated by a comma or a space.',
          'Open Contribution to see how much each line adds to the result.',
        ],
        example: { input: '85, 3\n92, 4\n78, 2\n88, 1', output: 'Weighted average 86.7\nPlain average 85.75' },
        notes: [
          'Weights do not need to add up to 1 or 100. Only their sizes relative to each other matter.',
          'The value and weight can also be separated by a tab, x, * or @. A % sign at the end of a number is ignored.',
          'Weights cannot be negative and must add up to more than zero.',
        ],
      },
      description: 'Average where each value counts according to its weight, such as grades and credits.', keywords: ['weighted mean', 'grade', 'gpa', 'credits'],
      options: [{ id: 'rows', label: 'Value and weight, one pair per line', kind: 'text', multiline: true, default: '85, 3\n92, 4\n78, 2\n88, 1', help: 'For example a grade followed by its credits.' }],
      run: ({ opt }) => {
        const items = parseWeighted(opt.rows), w = items.reduce((a, i) => a + i.weight, 0);
        return { kind: 'multi', parts: [
          { title: 'Summary', output: kv([{ label: 'Weighted average', value: sig(weightedMean(items)) }, { label: 'Plain average', value: sig(items.reduce((a, i) => a + i.value, 0) / items.length) },
            { label: 'Total weight', value: sig(w) }, { label: 'Sum of value x weight', value: sig(items.reduce((a, i) => a + i.value * i.weight, 0)) }, { label: 'Pairs', value: String(items.length) }]) },
          { title: 'Contribution', output: { kind: 'table', columns: ['Value', 'Weight', 'Share of weight %', 'Contribution'], rows: items.map((i) => [i.value, i.weight, Number(((i.weight / w) * 100).toFixed(2)), Number(((i.value * i.weight) / w).toFixed(4))]) } },
        ] };
      } },

    { id: 'resolution-calculator', name: 'Screen resolution',
      help: {
        summary: 'Describes a screen or image from its pixel size: the aspect ratio (its shape, such as 16 : 9), megapixels (width × height ÷ 1,000,000) and, when you give the diagonal, the pixel density in PPI (pixels per inch), which is the diagonal in pixels ÷ the diagonal in inches.',
        example: { input: 'Width 2560 px, height 1440 px, diagonal 27 in', output: 'Aspect ratio 16 : 9\nMegapixels 3.686 MP\nPixel density 108.79 PPI' },
        notes: [
          'The diagonal in pixels is √(width² + height²). Square pixels are assumed.',
          'The diagonal is the screen measured corner to corner, the size screens are sold by. Set it to 0 for an image, which has no physical size.',
          'Dot pitch is the distance between the centres of two pixels.',
        ],
      },
      description: 'Aspect ratio, megapixels and pixel density of a screen or image.', keywords: ['aspect ratio', 'ppi', 'dpi', 'megapixels', 'pixel density'],
      options: [
        { id: 'w', label: 'Width', kind: 'number', default: 2560, min: 1, step: 1, unit: 'px' }, { id: 'h', label: 'Height', kind: 'number', default: 1440, min: 1, step: 1, unit: 'px' },
        { id: 'diag', label: 'Screen diagonal', kind: 'number', default: 27, min: 0, step: 0.1, unit: 'in', help: 'Leave at 0 if you only need the ratio and megapixels.' },
        { id: 'newW', label: 'Resize to width', kind: 'number', default: 1280, min: 0, step: 1, unit: 'px', help: 'Shows the height that keeps the same shape at this width. Leave at 0 to skip.' },
      ],
      run: ({ opt }) => {
        const w = positive(opt, 'w', 'the width'), h = positive(opt, 'h', 'the height');
        const [rw, rh] = simplifyRatio([w, h]);
        const rows = [{ label: 'Aspect ratio', value: `${rw} : ${rh}`, hint: `${sig(w / h, 4)} : 1` }, { label: 'Megapixels', value: `${sig((w * h) / 1e6, 4)} MP` }, { label: 'Total pixels', value: (w * h).toLocaleString('en-US') },
          { label: 'Orientation', value: w === h ? 'Square' : w > h ? 'Landscape' : 'Portrait' }];
        const d = Number(opt.diag);
        if (d > 0) {
          const ppi = Math.hypot(w, h) / d;
          rows.push({ label: 'Pixel density', value: `${sig(ppi, 5)} PPI` }, { label: 'Dot pitch', value: `${sig(25.4 / ppi, 4)} mm` },
            { label: 'Physical size', value: `${sig(w / ppi, 4)} x ${sig(h / ppi, 4)} in`, hint: `${sig((w / ppi) * 2.54, 4)} x ${sig((h / ppi) * 2.54, 4)} cm` });
        }
        const nw = Number(opt.newW);
        if (nw > 0) rows.push({ label: `Height at ${nw} px wide`, value: `${Math.round((nw * h) / w)} px`, hint: 'Keeps the aspect ratio' });
        return kv(rows);
      } },
  ],
});
