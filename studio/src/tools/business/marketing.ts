import { defineTool } from '~/core/types';
import { fixed, fmt, num } from '~/tools/_shared/files';
import { positive } from './calculators';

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
  description: 'ROAS, cost per click, CPM, click-through rate and conversion rate.',
  keywords: ['ads', 'advertising', 'campaign', 'ppc'],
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
  ],
});
