// Run functions of marketing.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { type Output, type RunContext } from '~/core/types';
import { fixed, fmt, num } from '~/tools/_shared/files';
import { positive } from './calculators';
import { sampleSize, significance } from './_abtest';

const pct = (n: number, d = 2) => `${fixed(n, d)}%`;

export const roas = (revenue: number, spend: number) => revenue / spend;
export const cpc = (spend: number, clicks: number) => spend / clicks;
export const cpm = (spend: number, impressions: number) => (spend / impressions) * 1000;
export const ctr = (clicks: number, impressions: number) => (clicks / impressions) * 100;
export const conversionRate = (conversions: number, visitors: number) => (conversions / visitors) * 100;
/** ROAS at which ad revenue only just pays for the ads, given the gross margin on what is sold. */
export const breakEvenRoas = (marginPct: number) => 100 / marginPct;

/** Wilson score interval (95% by default) for a rate measured as successes out of trials, in percent. Reliable for small samples and rates near 0. */
export function wilson(successes: number, trials: number, z = 1.959964): { low: number; high: number } {
  if (!(trials > 0)) return { low: NaN, high: NaN };
  const p = successes / trials, z2 = z * z;
  const centre = (p + z2 / (2 * trials)) / (1 + z2 / trials);
  const half = (z * Math.sqrt(p * (1 - p) / trials + z2 / (4 * trials * trials))) / (1 + z2 / trials);
  return { low: Math.max(0, centre - half) * 100, high: Math.min(1, centre + half) * 100 };
}
const range = (successes: number, trials: number) => { const w = wilson(successes, trials); return `${fixed(w.low)}% to ${fixed(w.high)}%`; };

export function runRoasCalculator({ opt }: RunContext): Output | Promise<Output> {
  const revenue = num(opt.revenue, 'the revenue'), spend = positive(num(opt.spend, 'the ad spend'), 'Ad spend'), m = num(opt.margin, 'a gross margin');
  const r = roas(revenue, spend);
  const profit = revenue * m / 100 - spend;
  return { kind: 'kv', hero: true, rows: [
    { label: 'ROAS', value: `${fixed(r)}x`, hint: `${fixed(r * 100, 0)}% of spend returned as revenue` },
    { label: 'Revenue per 1 spent', value: fixed(r) },
    { label: 'Revenue minus ad spend', value: fixed(revenue - spend) },
    { label: 'Break-even ROAS', value: m > 0 ? `${fixed(breakEvenRoas(m))}x` : '-', hint: 'Below this the ads lose money at your margin' },
    { label: 'Profit after ad spend', value: fixed(profit), hint: 'Revenue × margin − spend' },
    { label: 'ROI on ad spend', value: pct((profit / spend) * 100) },
  ] };
}

export function runCpcCalculator({ opt }: RunContext): Output | Promise<Output> {
  const spend = num(opt.spend, 'the ad spend'), clicks = positive(num(opt.clicks, 'the number of clicks'), 'Clicks');
  const c = cpc(spend, clicks);
  const rows = [{ label: 'Cost per click', value: fixed(c, c < 1 ? 4 : 2) }];
  const imp = Number(opt.impressions), budget = Number(opt.budget);
  if (imp > 0) rows.push({ label: 'Click-through rate', value: pct(ctr(clicks, imp)) }, { label: 'CPM', value: fixed(cpm(spend, imp)) });
  if (budget > 0 && c > 0) rows.push({ label: 'Clicks for the planned budget', value: fmt(Math.floor(budget / c), 0) });
  return { kind: 'kv', hero: true, rows };
}

export function runCpmCalculator({ opt }: RunContext): Output | Promise<Output> {
  if (opt.solve === 'cost') {
    const imp = num(opt.impressions, 'the impressions'), rate = num(opt.cpm, 'a CPM');
    return { kind: 'kv', hero: true, rows: [{ label: 'Total cost', value: fixed(imp / 1000 * rate) }, { label: 'Cost per impression', value: fixed(rate / 1000, 5) }] };
  }
  if (opt.solve === 'impressions') {
    const spend = num(opt.spend, 'the cost'), rate = positive(num(opt.cpm, 'a CPM'), 'CPM');
    return { kind: 'kv', hero: true, rows: [{ label: 'Impressions', value: fmt(Math.floor(spend / rate * 1000), 0) }, { label: 'Cost per impression', value: fixed(rate / 1000, 5) }] };
  }
  const spend = num(opt.spend, 'the cost'), imp = positive(num(opt.impressions, 'the impressions'), 'Impressions');
  const v = cpm(spend, imp);
  return { kind: 'kv', hero: true, rows: [{ label: 'CPM', value: fixed(v), hint: 'Cost per 1,000 impressions' }, { label: 'Cost per impression', value: fixed(v / 1000, 5) }] };
}

export function runCtrCalculator({ opt }: RunContext): Output | Promise<Output> {
  const clicks = num(opt.clicks, 'the clicks'), imp = positive(num(opt.impressions, 'the impressions'), 'Impressions');
  if (clicks > imp) throw new Error('Clicks cannot be higher than impressions.');
  const v = ctr(clicks, imp);
  return { kind: 'kv', hero: true, rows: [
    { label: 'Click-through rate', value: pct(v) },
    { label: '95% confidence range', value: range(clicks, imp), hint: 'Wilson interval: where the true rate probably lies given this sample size' },
    { label: 'Clicks per 1,000 impressions', value: fmt(v * 10, 1) },
    { label: 'Impressions per click', value: clicks > 0 ? fmt(imp / clicks, 1) : '-' },
  ] };
}

export function runConversionRate({ opt }: RunContext): Output | Promise<Output> {
  const conv = num(opt.conversions, 'the conversions'), visitors = positive(num(opt.visitors, 'the visitors'), 'Visitors');
  if (conv > visitors) throw new Error('Conversions cannot be higher than visitors.');
  const rows = [
    { label: 'Conversion rate', value: pct(conversionRate(conv, visitors)) },
    { label: '95% confidence range', value: range(conv, visitors), hint: 'Wilson interval: where the true rate probably lies given this sample size' },
    { label: 'Visitors per conversion', value: conv > 0 ? fmt(visitors / conv, 1) : '-' },
  ];
  const value = Number(opt.value), spend = Number(opt.spend);
  if (value > 0) rows.push({ label: 'Revenue', value: fixed(conv * value) }, { label: 'Revenue per visitor', value: fixed(conv * value / visitors) });
  if (spend > 0) rows.push({ label: 'Cost per conversion', value: conv > 0 ? fixed(spend / conv) : '-' }, { label: 'Cost per visitor', value: fixed(spend / visitors) });
  return { kind: 'kv', hero: true, rows };
}

/**
 * Ad metrics: every metric the numbers given allow (0 means not given), or one metric (`show`) worked out as
 * the old one-metric modes did, with their option values (the ids are the same).
 */
export function runAdMetrics(ctx: RunContext): Output | Promise<Output> {
  const { opt } = ctx;
  const show = String(opt.show ?? 'all');
  if (show === 'roas') return runRoasCalculator(ctx);
  if (show === 'cpc') return runCpcCalculator(ctx);
  if (show === 'cpm') return runCpmCalculator(ctx);
  if (show === 'ctr') return runCtrCalculator(ctx);
  if (show === 'conversion') return runConversionRate({ ...ctx, opt: { ...opt, visitors: Number(opt.visitors) > 0 ? opt.visitors : opt.clicks } });
  const v = (k: string) => { const n = Number(opt[k]); return isFinite(n) && n > 0 ? n : 0; };
  let spend = v('spend'), imp = v('impressions');
  const clicks = v('clicks'), conv = v('conversions'), visitors = v('visitors') || clicks, value = v('value'), margin = v('margin'), budget = v('budget'), knownCpm = v('cpm');
  const revenue = v('revenue') || conv * value;
  const rows: { label: string; value: string; hint?: string }[] = [];
  if (knownCpm && !spend && imp) { spend = imp / 1000 * knownCpm; rows.push({ label: 'Cost of the impressions', value: fixed(spend), hint: `${fmt(imp, 0)} impressions at a CPM of ${fixed(knownCpm)}` }); }
  if (knownCpm && spend && !imp) { imp = Math.floor(spend / knownCpm * 1000); rows.push({ label: 'Impressions the spend buys', value: fmt(imp, 0), hint: `At a CPM of ${fixed(knownCpm)}` }); }
  if (revenue && spend) {
    const r = roas(revenue, spend);
    rows.push({ label: 'ROAS', value: `${fixed(r)}x`, hint: `${fixed(r * 100, 0)}% of spend returned as revenue` },
      { label: 'Revenue minus ad spend', value: fixed(revenue - spend) });
    if (margin) {
      const profit = revenue * margin / 100 - spend;
      rows.push({ label: 'Break-even ROAS', value: `${fixed(breakEvenRoas(margin))}x`, hint: 'Below this the ads lose money at your margin' },
        { label: 'Profit after ad spend', value: fixed(profit), hint: 'Revenue × margin − spend' }, { label: 'ROI on ad spend', value: pct((profit / spend) * 100) });
    }
  }
  if (spend && clicks) {
    const c = cpc(spend, clicks);
    rows.push({ label: 'Cost per click (CPC)', value: fixed(c, c < 1 ? 4 : 2) });
    if (budget && c > 0) rows.push({ label: 'Clicks for the planned budget', value: fmt(Math.floor(budget / c), 0) });
  }
  if (spend && imp) { const m = cpm(spend, imp); rows.push({ label: 'CPM', value: fixed(m), hint: 'Cost per 1,000 impressions' }, { label: 'Cost per impression', value: fixed(m / 1000, 5) }); }
  if (clicks && imp) {
    if (clicks > imp) throw new Error('Clicks cannot be higher than impressions.');
    rows.push({ label: 'Click-through rate (CTR)', value: pct(ctr(clicks, imp)), hint: `95% range ${range(clicks, imp)}` }, { label: 'Clicks per 1,000 impressions', value: fmt(ctr(clicks, imp) * 10, 1) });
  }
  if (conv && visitors) {
    if (conv > visitors) throw new Error(`Conversions cannot be higher than ${v('visitors') ? 'visitors' : 'clicks'}.`);
    rows.push({ label: 'Conversion rate', value: pct(conversionRate(conv, visitors)), hint: `Of ${v('visitors') ? 'visitors' : 'clicks'}; 95% range ${range(conv, visitors)}` },
      { label: `${v('visitors') ? 'Visitors' : 'Clicks'} per conversion`, value: fmt(visitors / conv, 1) });
    if (revenue) rows.push({ label: `Revenue per ${v('visitors') ? 'visitor' : 'click'}`, value: fixed(revenue / visitors) });
    if (spend) rows.push({ label: 'Cost per conversion (CPA)', value: fixed(spend / conv) });
  }
  if (!rows.length) throw new Error('Enter at least two numbers that go together, such as the spend and the clicks, or the clicks and the impressions.');
  return { kind: 'kv', hero: true, rows };
}

export function runAbTestSampleSize({ opt }: RunContext): Output | Promise<Output> {
  const r = sampleSize({ baseline: num(opt.baseline, 'the baseline rate') / 100, mde: positive(num(opt.mde, 'the effect'), 'The minimum detectable effect') / 100,
    relative: opt.mdeType !== 'absolute', alpha: 1 - Number(opt.confidence ?? 95) / 100, power: Number(opt.power ?? 80) / 100, twoSided: opt.sides !== 'one' });
  const variants = Math.max(2, Math.round(Number(opt.variants) || 2));
  const total = r.perVariant * variants, daily = Number(opt.daily) || 0;
  const days = daily > 0 ? Math.ceil(total / daily) : 0;
  return { kind: 'kv', hero: true, rows: [
    { label: 'Visitors per variant', value: fmt(r.perVariant, 0) },
    { label: 'Visitors in total', value: fmt(total, 0), hint: `${variants} variants` },
    { label: 'Detects a change from', value: `${pct(r.p1 * 100)} to ${pct(r.p2 * 100)}`, hint: `${pct(Math.abs(r.p2 - r.p1) * 100)} points` },
    ...(days ? [{ label: 'Duration', value: `${fmt(days, 0)} ${days === 1 ? 'day' : 'days'}`, hint: `About ${fmt(Math.ceil(days / 7), 0)} ${Math.ceil(days / 7) === 1 ? 'week' : 'weeks'}; run whole weeks` }] : []),
    { label: 'Settings', value: `${opt.confidence ?? 95}% significance, ${opt.power ?? 80}% power, ${opt.sides === 'one' ? 'one' : 'two'}-sided` },
  ] };
}

export function runAbTestSignificance({ opt }: RunContext): Output | Promise<Output> {
  const conf = Number(opt.confidence ?? 95) / 100;
  const r = significance(num(opt.visitorsA, 'the visitors of A'), num(opt.convA, 'the conversions of A'), num(opt.visitorsB, 'the visitors of B'), num(opt.convB, 'the conversions of B'), conf, opt.sides !== 'one');
  const sign = (n: number) => (n > 0 ? '+' : '');
  const p = r.pValue < 0.0001 ? '< 0.0001' : fixed(r.pValue, 4);
  const verdict = r.significant ? (r.diff > 0 ? 'B is better' : 'B is worse') : 'No significant difference';
  return { kind: 'kv', hero: true, rows: [
    { label: 'Result', value: `${verdict} (p = ${p})`, hint: r.significant ? `Significant at ${fixed(conf * 100, 0)}%: a difference this large would happen by chance less than ${fixed((1 - conf) * 100, 0)}% of the time` : `Not significant at ${fixed(conf * 100, 0)}%: keep the test running or accept that there is no clear winner` },
    { label: 'Conversion rate A', value: pct(r.rateA * 100) },
    { label: 'Conversion rate B', value: pct(r.rateB * 100) },
    { label: 'Relative lift', value: isFinite(r.lift) ? `${sign(r.lift)}${pct(r.lift * 100)}` : '-' },
    { label: `${fixed(conf * 100, 0)}% confidence interval for B − A`, value: `${sign(r.ciLow)}${fixed(r.ciLow * 100)} to ${sign(r.ciHigh)}${fixed(r.ciHigh * 100)} points` },
    { label: 'z-score', value: fixed(r.z, 3) },
    { label: 'Sample ratio check', value: r.srmPValue < 0.001 ? 'Mismatch' : 'OK', hint: r.srmPValue < 0.001 ? `The split between A and B is uneven (p = ${r.srmPValue < 0.0001 ? '< 0.0001' : fixed(r.srmPValue, 4)}); check the test setup before trusting the result` : 'Visitors are split about evenly' },
  ] };
}
