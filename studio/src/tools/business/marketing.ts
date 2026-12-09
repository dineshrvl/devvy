import { defineTool } from '~/core/types';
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

export default defineTool({
  id: 'marketing-calculators', name: 'Marketing Calculators', category: 'business', icon: 'Megaphone',
  description: 'ROAS, cost per click, CPM, click-through rate, conversion rate, and A/B test sample size and significance.',
  keywords: ['ads', 'advertising', 'campaign', 'ppc', 'ab test', 'a/b test', 'experiment'],
  modes: [
    { id: 'roas-calculator', name: 'ROAS', description: 'Return on ad spend: revenue earned for each unit of currency spent on ads.',
      keywords: ['return on ad spend', 'roi'],
      help: {
        summary: 'Works out ROAS, return on ad spend: how much revenue each unit of money spent on advertising brought in. A ROAS of 4x means 4 earned for every 1 spent. Use it to judge whether a campaign pays for itself.',
        example: { input: 'Revenue from ads 12000, Ad spend 3000, Gross margin 40%', output: 'ROAS 4.00x · Break-even ROAS 2.50x · Profit after ad spend 1,800.00 · ROI on ad spend 60.00%' },
        notes: [
          'ROAS looks at revenue, not profit. A campaign can have a ROAS above 1 and still lose money once the cost of the goods is counted, which is what break-even ROAS shows.',
          'Gross margin is the share of revenue left after the direct cost of what you sold. Break-even ROAS is 100 divided by that margin.',
          'ROI here is profit after ad spend divided by ad spend. Other costs, such as agency fees and salaries, are not included.',
          'The result is only as good as the revenue figure. Ad platforms differ in which sales they credit to an ad.',
        ] },
      options: [
        { id: 'revenue', label: 'Revenue from ads', kind: 'number', default: 12000, min: 0 },
        { id: 'spend', label: 'Ad spend', kind: 'number', default: 3000, min: 0 },
        { id: 'margin', label: 'Gross margin', kind: 'number', default: 40, min: 0, max: 100, unit: '%', help: 'Used for profit and the break-even ROAS.' },
      ],
      run: ({ opt }) => {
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
      } },
    { id: 'cpc-calculator', name: 'CPC', description: 'Cost per click from spend and clicks.',
      keywords: ['cost per click'],
      help: {
        summary: 'Works out CPC, cost per click: what you paid on average each time someone clicked an ad. Use it to compare campaigns or keywords, and to estimate how many clicks a budget will buy.',
        example: { input: 'Ad spend 500, Clicks 1250, Impressions 50000, Planned budget 2000', output: 'Cost per click 0.4000 · Click-through rate 2.50% · CPM 10.00 · Clicks for the planned budget 5,000' },
        notes: [
          'An impression is one showing of the ad. Enter impressions to also get the click-through rate and CPM (cost per thousand impressions). Set it to 0 to leave them out.',
          'The estimate for a planned budget assumes the same cost per click. In practice the cost usually rises as spend increases.',
          'A cost per click below 1 is shown with four decimal places.',
        ] },
      options: [
        { id: 'spend', label: 'Ad spend', kind: 'number', default: 500, min: 0 },
        { id: 'clicks', label: 'Clicks', kind: 'number', default: 1250, min: 0, step: 1 },
        { id: 'impressions', label: 'Impressions (optional)', kind: 'number', default: 50000, min: 0, step: 1 },
        { id: 'budget', label: 'Planned budget (optional)', kind: 'number', default: 2000, min: 0, help: 'Estimates clicks at the same cost per click.' },
      ],
      run: ({ opt }) => {
        const spend = num(opt.spend, 'the ad spend'), clicks = positive(num(opt.clicks, 'the number of clicks'), 'Clicks');
        const c = cpc(spend, clicks);
        const rows = [{ label: 'Cost per click', value: fixed(c, c < 1 ? 4 : 2) }];
        const imp = Number(opt.impressions), budget = Number(opt.budget);
        if (imp > 0) rows.push({ label: 'Click-through rate', value: pct(ctr(clicks, imp)) }, { label: 'CPM', value: fixed(cpm(spend, imp)) });
        if (budget > 0 && c > 0) rows.push({ label: 'Clicks for the planned budget', value: fmt(Math.floor(budget / c), 0) });
        return { kind: 'kv', hero: true, rows };
      } },
    { id: 'cpm-calculator', name: 'CPM', description: 'Cost per thousand impressions. Solve for the CPM, the cost or the impressions.',
      keywords: ['cost per mille', 'cost per thousand'],
      help: {
        summary: 'Works with CPM, the cost of 1,000 impressions of an ad (the M stands for mille, Latin for thousand). An impression is one showing of the ad. Give any two of cost, impressions and CPM, and the tool finds the third.',
        steps: [
          'Choose what to solve for: the CPM, the total cost or the number of impressions.',
          'Fill in the two values that remain.',
        ],
        example: { input: 'Solve for CPM, Total cost 750, Impressions 150000', output: 'CPM 5.00 · Cost per impression 0.00500' },
        notes: [
          'Solving for cost answers "what will 150,000 impressions cost at this CPM?". Solving for impressions answers "how many impressions does this budget buy?", rounded down.',
          'CPM measures the cost of being seen, not of being clicked. Use CPC or ROAS to judge results.',
        ] },
      options: [
        { id: 'solve', label: 'Solve for', kind: 'select', default: 'cpm', choices: [{ value: 'cpm', label: 'CPM' }, { value: 'cost', label: 'Cost' }, { value: 'impressions', label: 'Impressions' }] },
        { id: 'spend', label: 'Total cost', kind: 'number', default: 750, min: 0, showIf: (o) => o.solve !== 'cost' },
        { id: 'impressions', label: 'Impressions', kind: 'number', default: 150000, min: 0, step: 1, showIf: (o) => o.solve !== 'impressions' },
        { id: 'cpm', label: 'CPM', kind: 'number', default: 5, min: 0, showIf: (o) => o.solve !== 'cpm' },
      ],
      run: ({ opt }) => {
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
      } },
    { id: 'ctr-calculator', name: 'CTR', description: 'Click-through rate: clicks as a share of impressions.',
      keywords: ['click through rate'],
      help: {
        summary: 'Works out CTR, click-through rate: the percentage of times an ad or link was shown that led to a click. Use it to compare how well different ads, subject lines or search listings attract attention.',
        example: { input: 'Clicks 420, Impressions 18000', output: 'Click-through rate 2.33%' },
        notes: [
          'The 95% confidence range shows how far the true rate could plausibly be from the measured one. With few impressions the range is wide, so do not read much into small differences between two ads.',
          'Clicks cannot be higher than impressions.',
          'What counts as a good rate varies a great deal between channels, so compare like with like.',
        ] },
      options: [
        { id: 'clicks', label: 'Clicks', kind: 'number', default: 420, min: 0, step: 1 },
        { id: 'impressions', label: 'Impressions', kind: 'number', default: 18000, min: 0, step: 1 },
      ],
      run: ({ opt }) => {
        const clicks = num(opt.clicks, 'the clicks'), imp = positive(num(opt.impressions, 'the impressions'), 'Impressions');
        if (clicks > imp) throw new Error('Clicks cannot be higher than impressions.');
        const v = ctr(clicks, imp);
        return { kind: 'kv', hero: true, rows: [
          { label: 'Click-through rate', value: pct(v) },
          { label: '95% confidence range', value: range(clicks, imp), hint: 'Wilson interval: where the true rate probably lies given this sample size' },
          { label: 'Clicks per 1,000 impressions', value: fmt(v * 10, 1) },
          { label: 'Impressions per click', value: clicks > 0 ? fmt(imp / clicks, 1) : '-' },
        ] };
      } },
    { id: 'conversion-rate', name: 'Conversion rate', description: 'Conversions as a share of visitors, with cost and revenue per visitor.',
      keywords: ['cvr', 'cro', 'cost per acquisition'],
      help: {
        summary: 'Works out the conversion rate: the percentage of visitors who did what you wanted, such as buying, signing up or filling in a form. Add an order value and a spend to see the revenue per visitor and the cost of each conversion.',
        example: { input: 'Conversions 130, Visitors 5200, Average order value 60, Spend 1500', output: 'Conversion rate 2.50% · Revenue 7,800.00 · Revenue per visitor 1.50 · Cost per conversion 11.54 · Cost per visitor 0.29' },
        notes: [
          'The 95% confidence range shows how uncertain the rate is for this number of visitors. Before deciding that one page beats another, check that their ranges do not overlap heavily.',
          'Count visitors and conversions the same way and over the same period. Mixing visits with unique visitors gives a misleading rate.',
          'Cost per conversion is also called cost per acquisition (CPA).',
          'Set the order value or the spend to 0 to leave those rows out.',
        ] },
      options: [
        { id: 'conversions', label: 'Conversions', kind: 'number', default: 130, min: 0, step: 1 },
        { id: 'visitors', label: 'Visitors', kind: 'number', default: 5200, min: 0, step: 1 },
        { id: 'value', label: 'Average order value (optional)', kind: 'number', default: 60, min: 0 },
        { id: 'spend', label: 'Spend (optional)', kind: 'number', default: 1500, min: 0 },
      ],
      run: ({ opt }) => {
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
      } },
    { id: 'ab-test-sample-size', name: 'A/B test sample size',
      description: 'How many visitors each variant needs, and how many days the test will take.',
      keywords: ['ab test sample size calculator', 'ab test duration', 'mde calculator', 'split test', 'experiment size', 'statistical power', 'minimum detectable effect'],
      help: {
        summary: 'Works out how many visitors each version of a page needs before an A/B test can reliably show a change of the size you care about, and how long that takes with your traffic. Stopping a test before this point is the most common way to "find" a winner that is not real.',
        steps: ['Enter the current conversion rate (the baseline).', 'Enter the smallest change worth detecting: a relative lift such as 10% means 5% becomes 5.5%.', 'Keep 95% significance and 80% power unless you have a reason to change them, and enter your daily visitors to get the duration.'],
        example: { input: 'Baseline 5%, lift 10% (relative), 95% significance, 80% power', output: 'About 31,200 visitors per variant' },
        notes: [
          'Smaller effects need far more visitors: halving the effect roughly quadruples the sample size.',
          'Run the test for whole weeks, even if the sample is reached sooner, so weekday and weekend visitors are both counted.',
          'Uses the normal approximation for two proportions, two-sided unless you choose one-sided, as most testing tools do.',
        ] },
      options: [
        { id: 'baseline', label: 'Baseline conversion rate', kind: 'number', default: 5, min: 0, max: 100, step: 0.1, unit: '%' },
        { id: 'mde', label: 'Minimum detectable effect', kind: 'number', default: 10, min: 0, step: 0.5, unit: '%' },
        { id: 'mdeType', label: 'Effect is', kind: 'select', default: 'relative', choices: [{ value: 'relative', label: 'Relative (10% of the baseline)' }, { value: 'absolute', label: 'Absolute (percentage points)' }] },
        { id: 'confidence', label: 'Significance level', kind: 'select', default: '95', choices: [{ value: '90', label: '90%' }, { value: '95', label: '95%' }, { value: '99', label: '99%' }] },
        { id: 'power', label: 'Statistical power', kind: 'select', default: '80', choices: [{ value: '80', label: '80%' }, { value: '90', label: '90%' }, { value: '95', label: '95%' }] },
        { id: 'sides', label: 'Test', kind: 'select', default: 'two', choices: [{ value: 'two', label: 'Two-sided (B better or worse)' }, { value: 'one', label: 'One-sided (only B better)' }] },
        { id: 'variants', label: 'Variants, including the control', kind: 'number', default: 2, min: 2, max: 10, step: 1 },
        { id: 'daily', label: 'Visitors per day in the test', kind: 'number', default: 2000, min: 0, step: 100, help: 'Leave at 0 to skip the duration.' },
      ],
      run: ({ opt }) => {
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
      } },
    { id: 'ab-test-significance', name: 'A/B test significance',
      description: 'Did B really beat A? Conversion rates, lift, p-value and a confidence interval.',
      keywords: ['ab test significance calculator', 'statistical significance', 'p value calculator', 'split test result', 'z test', 'conversion test', 'did b win', 'sample ratio mismatch'],
      help: {
        summary: 'Checks whether the difference between two versions in an A/B test is likely to be real or just chance. Enter the visitors and conversions of each; the result shows the lift, the p-value and a range for the true difference.',
        steps: ['Enter visitors and conversions for A (the control) and B (the variant).', 'Read Result: significant means the difference is unlikely to be chance at the level you chose.', 'Check the sample ratio row: a lopsided split between A and B points to a bug in the test setup.'],
        example: { input: 'A: 10,000 visitors, 500 conversions. B: 10,000 visitors, 580 conversions', output: 'Lift +16.00%, p-value 0.0123: significant at 95%' },
        notes: [
          'Decide the sample size before the test (A/B test sample size) and check significance once it is reached. Checking every day and stopping at the first significant result finds winners that are not real.',
          'Uses a two-proportion z-test with a pooled standard error; the confidence interval for B minus A uses unpooled errors.',
          'The sample ratio check assumes traffic was meant to be split evenly between A and B.',
        ] },
      options: [
        { id: 'visitorsA', label: 'Visitors A (control)', kind: 'number', default: 10000, min: 0, step: 1 },
        { id: 'convA', label: 'Conversions A', kind: 'number', default: 500, min: 0, step: 1 },
        { id: 'visitorsB', label: 'Visitors B (variant)', kind: 'number', default: 10000, min: 0, step: 1 },
        { id: 'convB', label: 'Conversions B', kind: 'number', default: 580, min: 0, step: 1 },
        { id: 'confidence', label: 'Significance level', kind: 'select', default: '95', choices: [{ value: '90', label: '90%' }, { value: '95', label: '95%' }, { value: '99', label: '99%' }] },
        { id: 'sides', label: 'Test', kind: 'select', default: 'two', choices: [{ value: 'two', label: 'Two-sided' }, { value: 'one', label: 'One-sided (B better)' }] },
      ],
      run: ({ opt }) => {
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
      } },
  ],
});
