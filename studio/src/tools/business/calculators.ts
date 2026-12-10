import { withMerged } from '~/tools/_shared/fold';
import { defineTool, type Mode } from '~/core/types';
import { fixed, fmt, num } from '~/tools/_shared/files';

/** Throws a plain-language error unless `n` is above zero. */
export function positive(n: number, label: string): number {
  if (!(n > 0)) throw new Error(`${label} must be greater than zero.`);
  return n;
}
const pct = (n: number) => `${fixed(n)}%`;

/** Margin is profit as a share of the selling price; markup is profit as a share of cost. */
export function margin(cost: number, price: number) {
  const profit = price - cost;
  return { profit, margin: price === 0 ? NaN : (profit / price) * 100, markup: cost === 0 ? NaN : (profit / cost) * 100 };
}
export function markup(cost: number, markupPct: number) {
  const price = cost * (1 + markupPct / 100);
  const profit = price - cost;
  return { price, profit, margin: price === 0 ? NaN : (profit / price) * 100 };
}
/** Selling price needed to reach a target margin on a known cost. */
export const priceForMargin = (cost: number, marginPct: number) => cost / (1 - marginPct / 100);

export function breakEven(fixedCosts: number, price: number, variable: number, targetProfit = 0) {
  const contribution = price - variable;
  if (!(contribution > 0)) throw new Error('The price per unit must be higher than the variable cost per unit, otherwise every sale loses money.');
  const exact = fixedCosts / contribution;
  const units = Math.ceil(exact - 1e-9);
  const targetUnits = Math.ceil((fixedCosts + targetProfit) / contribution - 1e-9);
  return { contribution, ratio: (contribution / price) * 100, exact, units, revenue: exact * price, targetUnits, targetRevenue: targetUnits * price };
}

/** Commission with an optional higher rate on sales above a quota. */
export function commission(sales: number, ratePct: number, base = 0, quota = 0, overRatePct = ratePct) {
  const below = quota > 0 ? Math.min(sales, quota) : sales;
  const above = quota > 0 ? Math.max(0, sales - quota) : 0;
  const standard = below * ratePct / 100;
  const accelerated = above * overRatePct / 100;
  const total = standard + accelerated;
  return { standard, accelerated, commission: total, earnings: base + total, effective: sales === 0 ? 0 : (total / sales) * 100 };
}

/** Month 0 is the current month. Revenue in month m is start × (1 + g)^m. */
export function revenueProjection(start: number, growthPct: number, months: number) {
  const g = growthPct / 100;
  const at = (m: number) => start * Math.pow(1 + g, m);
  const series = Array.from({ length: Math.max(0, Math.floor(months)) + 1 }, (_, m) => at(m));
  const cumulative = series.slice(1).reduce((a, b) => a + b, 0);
  return { now: start, final: series[series.length - 1], cumulative, series, annualRunRate: series[series.length - 1] * 12 };
}

const ALL_MODES: Mode[] = [
    { id: 'profit-margin', name: 'Profit margin', description: 'Margin, markup and profit from a cost and a selling price.',
      keywords: ['gross margin', 'net margin'],
      help: {
        summary: 'Works out how much of a selling price is profit. Enter what an item costs you and what you sell it for; the result gives the profit, the margin and the markup. Use it to check whether a price leaves enough room, or to find the price that reaches a margin you are aiming for.',
        example: { input: 'Cost 60, Selling price 100, Target margin 50%', output: 'Profit margin 40.00% · Profit per unit 40.00 · Markup 66.67% · Price for a 50% margin 120.00' },
        notes: [
          'Margin and markup describe the same profit in two ways. Margin is profit divided by the selling price; markup is profit divided by the cost. A 50% markup is a 33.33% margin, so make sure you know which one a supplier or colleague means.',
          'Cost here is whatever you count as the cost of the item. If it covers only what you paid for the goods, the result is gross margin. Include overheads and other costs to get closer to net margin.',
          'A selling price below cost gives a negative margin, which is a loss.',
          'A target margin of 100% or more cannot be reached at any price.',
          'Amounts have no currency. Enter every figure in the same currency and read the results in it.',
        ] },
      options: [
        { id: 'cost', label: 'Cost', kind: 'number', default: 60, min: 0 },
        { id: 'price', label: 'Selling price', kind: 'number', default: 100, min: 0 },
        { id: 'units', label: 'Units sold', kind: 'number', default: 1, min: 0, step: 1 },
        { id: 'target', label: 'Target margin', kind: 'number', default: 50, unit: '%', help: 'Shows the price needed to reach this margin.' },
      ],
      run: ({ opt }) => {
        const cost = num(opt.cost, 'a cost'), price = positive(num(opt.price, 'a selling price'), 'Selling price');
        const units = num(opt.units, 'units sold'), target = num(opt.target, 'a target margin');
        const r = margin(cost, price);
        return { kind: 'kv', hero: true, rows: [
          { label: 'Profit margin', value: pct(r.margin), hint: 'Profit as a share of the selling price' },
          { label: 'Profit per unit', value: fixed(r.profit) },
          { label: 'Markup', value: isFinite(r.markup) ? pct(r.markup) : '-', hint: 'Profit as a share of cost' },
          { label: 'Total revenue', value: fixed(price * units) },
          { label: 'Total cost', value: fixed(cost * units) },
          { label: 'Total profit', value: fixed(r.profit * units) },
          { label: `Price for a ${fmt(target)}% margin`, value: target < 100 ? fixed(priceForMargin(cost, target)) : 'Not reachable' },
        ] };
      } },
    { id: 'markup-calculator', name: 'Markup', description: 'Selling price from a cost and a markup percentage.',
      help: {
        summary: 'Sets a selling price by adding a percentage to what an item costs you. That percentage is the markup. Use it when you price by a rule such as "cost plus 50%".',
        example: { input: 'Cost 40, Markup 50%', output: 'Selling price 60.00 · Profit 20.00 · Profit margin 33.33%' },
        notes: [
          'Markup is not the same as margin. A 50% markup gives a 33.33% margin, and a 100% markup gives a 50% margin. Use the Profit margin tool to work from a target margin.',
          'Sales tax is added on top of the selling price and is not part of your profit.',
          'A negative markup gives a price below cost.',
          'Amounts have no currency. Enter every figure in the same currency and read the results in it.',
        ] },
      options: [
        { id: 'cost', label: 'Cost', kind: 'number', default: 40, min: 0 },
        { id: 'markup', label: 'Markup', kind: 'number', default: 50, unit: '%' },
        { id: 'tax', label: 'Sales tax', kind: 'number', default: 0, min: 0, unit: '%', help: 'Added on top of the selling price.' },
      ],
      run: ({ opt }) => {
        const cost = num(opt.cost, 'a cost'), m = num(opt.markup, 'a markup'), tax = num(opt.tax, 'a tax rate');
        const r = markup(cost, m);
        return { kind: 'kv', hero: true, rows: [
          { label: 'Selling price', value: fixed(r.price) },
          { label: 'Profit', value: fixed(r.profit) },
          { label: 'Profit margin', value: isFinite(r.margin) ? pct(r.margin) : '-' },
          { label: 'Price including tax', value: fixed(r.price * (1 + tax / 100)) },
          { label: 'Tax amount', value: fixed(r.price * tax / 100) },
        ] };
      } },
    { id: 'break-even-calculator', name: 'Break-even', description: 'Units and revenue needed to cover fixed costs.',
      help: {
        summary: 'Finds how many units you must sell before a product or business stops losing money. That point is called break-even. Use it to test a price, a new product or a business plan.',
        steps: [
          'Enter the fixed costs for a period: what you pay whatever you sell, such as rent, salaries and software.',
          'Enter the price per unit and the variable cost per unit: what each extra sale costs you, such as materials, packaging and payment fees.',
          'Enter a target profit to see how many units reach it.',
        ],
        example: { input: 'Fixed costs 12000, Price 50, Variable cost 20, Target profit 5000', output: 'Break-even units 400 · Break-even revenue 20,000.00 · Contribution per unit 30.00 · Units for target profit 567' },
        notes: [
          'Use the same period for the fixed costs and for the units you compare the result with, for example one month.',
          'Units are rounded up to a whole number, because part of a unit cannot be sold. The exact figure is shown beside it.',
          'The price must be higher than the variable cost, otherwise every sale adds to the loss and there is no break-even point.',
          'The model assumes one product at one price, with costs that stay the same at any volume. Discounts, several products and step changes in cost are not covered.',
          'Amounts have no currency. Enter every figure in the same currency and read the results in it.',
        ] },
      options: [
        { id: 'fixed', label: 'Fixed costs per period', kind: 'number', default: 12000, min: 0 },
        { id: 'price', label: 'Price per unit', kind: 'number', default: 50, min: 0 },
        { id: 'variable', label: 'Variable cost per unit', kind: 'number', default: 20, min: 0 },
        { id: 'target', label: 'Target profit', kind: 'number', default: 5000, min: 0 },
      ],
      run: ({ opt }) => {
        const r = breakEven(num(opt.fixed, 'fixed costs'), positive(num(opt.price, 'a price'), 'Price per unit'), num(opt.variable, 'a variable cost'), num(opt.target, 'a target profit'));
        return { kind: 'kv', hero: true, rows: [
          { label: 'Break-even units', value: fmt(r.units, 0), hint: `Exactly ${fmt(r.exact, 2)} units` },
          { label: 'Break-even revenue', value: fixed(r.revenue) },
          { label: 'Contribution per unit', value: fixed(r.contribution), hint: 'Price minus variable cost' },
          { label: 'Contribution margin', value: pct(r.ratio) },
          { label: 'Units for target profit', value: fmt(r.targetUnits, 0) },
          { label: 'Revenue for target profit', value: fixed(r.targetRevenue) },
          { label: 'Price to break even at the target volume', value: r.targetUnits > 0 ? fixed(num(opt.variable, 'a variable cost') + num(opt.fixed, 'fixed costs') / r.targetUnits) : '-', hint: 'Lowest price that still covers all costs at that many units' },
        ] };
      } },
    { id: 'commission-calculator', name: 'Commission', description: 'Sales commission and total earnings, with an optional higher rate above quota.',
      help: {
        summary: 'Works out the commission on a sales amount and the total pay with a base salary. It can apply a higher rate to sales above a quota (a sales target), which is a common way to reward exceeding the target.',
        example: { input: 'Sales 50000, Rate 5%, Base salary 3000, Quota 40000, Rate above quota 8%', output: 'Commission 2,800.00 · Total earnings 5,800.00 · Effective rate 5.60%', note: 'With "Higher rate above quota" off, the commission is 2,500.00.' },
        notes: [
          'With a quota, the standard rate applies to sales up to the quota and the higher rate only to the part above it. It is not applied to the whole amount once the quota is passed.',
          'Effective rate is the total commission as a percentage of all sales.',
          'Use the same period for the sales amount and the base salary, for example one month.',
          'Tax and other deductions are not included.',
        ] },
      options: [
        { id: 'sales', label: 'Sales amount', kind: 'number', default: 50000, min: 0 },
        { id: 'rate', label: 'Commission rate', kind: 'number', default: 5, min: 0, unit: '%' },
        { id: 'base', label: 'Base salary', kind: 'number', default: 3000, min: 0 },
        { id: 'tiered', label: 'Higher rate above quota', kind: 'toggle' },
        { id: 'quota', label: 'Quota', kind: 'number', default: 40000, min: 0, showIf: (o) => !!o.tiered },
        { id: 'over', label: 'Rate above quota', kind: 'number', default: 8, min: 0, unit: '%', showIf: (o) => !!o.tiered },
      ],
      run: ({ opt }) => {
        const sales = num(opt.sales, 'a sales amount'), rate = num(opt.rate, 'a commission rate'), base = num(opt.base, 'a base salary');
        const r = opt.tiered ? commission(sales, rate, base, num(opt.quota, 'a quota'), num(opt.over, 'a rate above quota')) : commission(sales, rate, base);
        const rows = [
          { label: 'Commission', value: fixed(r.commission) },
          { label: 'Total earnings', value: fixed(r.earnings), hint: 'Base salary plus commission' },
          { label: 'Effective rate', value: pct(r.effective) },
        ];
        if (opt.tiered) rows.push({ label: 'At standard rate', value: fixed(r.standard) }, { label: 'At rate above quota', value: fixed(r.accelerated) });
        return { kind: 'kv', hero: true, rows };
      } },
    { id: 'revenue-calculator', name: 'Revenue', description: 'Current revenue and a projection with steady monthly growth.',
      keywords: ['mrr', 'growth', 'forecast'],
      help: {
        summary: 'Multiplies units or customers by the average price to give monthly revenue, then projects it forward at a steady monthly growth rate. Use it for a quick forecast of sales or subscription income.',
        example: { input: '200 customers, Average price 49, Monthly growth 5%, 12 months ahead', output: 'Monthly revenue now 9,800.00 · Monthly revenue in 12 months 17,599.39 · Change 79.59%' },
        notes: [
          'Growth compounds: each month grows on the month before. 5% a month is about 80% over a year, not 60%.',
          '"Total over the next months" adds up the months after the current one and does not include the current month.',
          'Annual run rate at the end is the final month multiplied by 12. It is a snapshot of pace, not a forecast of the year.',
          'A negative growth rate projects a decline.',
          'Real growth is rarely steady. Customers leaving, seasons and price changes are not modelled.',
        ] },
      options: [
        { id: 'units', label: 'Units or customers per month', kind: 'number', default: 200, min: 0 },
        { id: 'price', label: 'Average price', kind: 'number', default: 49, min: 0 },
        { id: 'growth', label: 'Monthly growth', kind: 'number', default: 5, unit: '%' },
        { id: 'months', label: 'Months ahead', kind: 'number', default: 12, min: 1, max: 120, step: 1 },
      ],
      run: ({ opt }) => {
        const months = Math.min(600, Math.max(1, Math.round(num(opt.months, 'the number of months'))));
        const r = revenueProjection(num(opt.units, 'units') * num(opt.price, 'a price'), num(opt.growth, 'a growth rate'), months);
        const marks = [3, 6, 12, 24, 36].filter((m) => m < months);
        return { kind: 'kv', hero: true, rows: [
          { label: `Monthly revenue in ${months} month${months === 1 ? '' : 's'}`, value: fixed(r.final) },
          { label: 'Monthly revenue now', value: fixed(r.now) },
          { label: 'Annual revenue at the current rate', value: fixed(r.now * 12) },
          { label: `Total over the next ${months} month${months === 1 ? '' : 's'}`, value: fixed(r.cumulative) },
          { label: 'Annual run rate at the end', value: fixed(r.annualRunRate) },
          { label: 'Change', value: r.now === 0 ? '-' : pct((r.final / r.now - 1) * 100) },
          ...marks.map((m) => ({ label: `Month ${m}`, value: fixed(r.series[m]) })),
        ] };
      } },
];

const MERGED = withMerged(ALL_MODES, {"id": "from", "label": "Work from", "help": "Selling price: enter cost and price to get margin and markup. Markup: enter cost and a markup to get the price."}, [{"id": "profit-margin", "key": "price", "label": "Selling price"}, {"id": "markup-calculator", "key": "markup", "label": "Markup percentage", "preset": {"cost": 40}, "name": "Markup calculator"}], { name: "Margin and markup", description: "Margin, markup and profit from a cost and a selling price, or the selling price from a cost and a markup." });

export default defineTool({
  id: 'business-calculators', name: 'Business Calculators', category: 'business', icon: 'Calculator',
  description: 'Profit margin, markup, break-even point, sales commission and revenue growth.',
  keywords: ['profit', 'pricing', 'finance'],
  aliases: [...MERGED.aliases],
  modes: MERGED.modes,
});
