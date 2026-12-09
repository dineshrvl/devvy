// Run functions of money.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type KvRow, type Output, type RunContext } from '~/core/types';
import { kv, need, nonNeg, positive, sig } from './_util';
import { formatNumber, scaleWords } from './_format';
import { INDIA_TAX, indiaTax } from '~/tools/_shared/regions/india';
import { money } from './money';

/** Split a total by weights so the rounded shares add up exactly to the total (largest remainder). */
export function splitByWeights(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) throw new Error('The shares must add up to more than zero.');
  const cents = Math.round(total * 100);
  const raw = weights.map((w) => (cents * w) / sum);
  const out = raw.map(Math.floor);
  let left = cents - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, f: r - Math.floor(r) })).sort((a, b) => b.f - a.f);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) out[order[k].i]++;
  return out.map((c) => c / 100);
}

/** "Asha: 2, Ben, Chloe: 1.5" or one per line -> names and weights (default weight 1). */
export function parseShares(src: string): { name: string; weight: number }[] {
  return String(src ?? '').split(/[\n,]+/).map((s) => s.trim()).filter(Boolean).map((part) => {
    const m = part.match(/^(.*?)[:=]\s*([0-9.]+)$/);
    if (!m) return { name: part, weight: 1 };
    const w = Number(m[2]);
    if (!isFinite(w) || w < 0) throw new Error(`"${part}" has a share that is not a number.`);
    return { name: m[1].trim() || 'Person', weight: w };
  });
}

/** Litres used per 100 km for an efficiency value in any supported unit. */
export function litresPer100(value: number, unit: string): number {
  switch (unit) {
    case 'l100': return value;
    case 'kml': return 100 / value;
    case 'mpg-us': return 235.214583 / value;
    case 'mpg-uk': return 282.480936 / value;
    default: throw new Error('Unknown efficiency unit.');
  }
}

/** Yearly pay for an amount paid per period. */
export function toYearly(amount: number, period: string, hoursPerWeek: number, daysPerWeek: number, weeksPerYear: number): number {
  switch (period) {
    case 'hour': return amount * hoursPerWeek * weeksPerYear;
    case 'day': return amount * daysPerWeek * weeksPerYear;
    case 'week': return amount * weeksPerYear;
    case 'fortnight': return (amount * weeksPerYear) / 2;
    case 'month': return amount * 12;
    default: return amount;
  }
}

/** Revenue that leaves `marginPct` percent of itself as profit after `cost`: cost / (1 - margin). */
export function freelanceRevenue(cost: number, marginPct: number): number {
  if (!(marginPct < 100)) throw new Error('The profit margin must be below 100 %.');
  return cost / (1 - marginPct / 100);
}

export function runTipCalculator({ opt }: RunContext): Output | Promise<Output> {
  const bill = nonNeg(opt, 'bill', 'the bill'), people = Math.max(1, Math.round(positive(opt, 'people', 'the number of people')));
  let tip = (bill * need(opt, 'pct', 'the tip')) / 100, each = (bill + tip) / people;
  if (opt.round) { each = Math.ceil(each - 1e-9); tip = each * people - bill; }
  return kv([{ label: 'Total', value: money(bill + tip) }, { label: 'Tip', value: money(tip) }, { label: 'Each person pays', value: money(each) }, { label: 'Tip per person', value: money(tip / people) },
    { label: 'Tip as a share of the bill', value: bill ? `${money((tip / bill) * 100, 1)} %` : '-' }]);
}

export function runSplitBill({ opt }: RunContext): Output | Promise<Output> {
  const bill = nonNeg(opt, 'bill', 'the bill');
  const tax = (bill * nonNeg(opt, 'tax', 'the tax')) / 100, tip = (bill * nonNeg(opt, 'tip', 'the tip')) / 100, total = bill + tax + tip;
  let people = parseShares(opt.shares);
  if (!people.length) {
    const n = Math.round(positive(opt, 'people', 'the number of people'));
    if (n > 500) throw new Error('Enter 500 people or fewer.');
    people = Array.from({ length: n }, (_, i) => ({ name: `Person ${i + 1}`, weight: 1 }));
  }
  const parts = splitByWeights(total, people.map((p) => p.weight));
  const even = people.every((p) => p.weight === people[0].weight);
  return kv([{ label: even ? 'Each person pays' : 'Total to pay', value: even ? money(total / people.length) : money(total), hint: even && parts.some((p) => p !== parts[0]) ? 'Shares below differ by a cent so they add up exactly' : undefined },
    { label: 'Total', value: money(total) }, { label: 'Tax', value: money(tax) }, { label: 'Tip', value: money(tip) },
    ...people.map((p, i) => ({ label: p.name, value: money(parts[i]), hint: even ? undefined : `${sig(p.weight)} share${p.weight === 1 ? '' : 's'}` }))]);
}

export function runDiscountCalculator({ opt }: RunContext): Output | Promise<Output> {
  const price = nonNeg(opt, 'price', 'the price'), d1 = nonNeg(opt, 'pct', 'the discount'), d2 = nonNeg(opt, 'pct2', 'the second discount'), qty = positive(opt, 'qty', 'the quantity');
  if (d1 > 100 || d2 > 100) throw new Error('A discount cannot be more than 100 %.');
  const sale = price * (1 - d1 / 100) * (1 - d2 / 100), tax = (sale * nonNeg(opt, 'tax', 'the tax')) / 100;
  return kv([{ label: 'You pay', value: money((sale + tax) * qty) }, { label: 'Sale price each', value: money(sale) }, { label: 'You save', value: money((price - sale) * qty) },
    { label: 'Combined discount', value: price ? `${money((1 - sale / price) * 100)} %` : '-' }, { label: 'Tax', value: money(tax * qty) }]);
}

export function runUnitPrice({ opt }: RunContext): Output | Promise<Output> {
  const unit = String(opt.unit || 'unit').trim();
  const packs = [['A', opt.p1, opt.q1], ['B', opt.p2, opt.q2], ['C', opt.p3, opt.q3]]
    .filter(([, p, q]) => typeof p === 'number' && typeof q === 'number' && isFinite(p) && q > 0)
    .map(([n, p, q]) => ({ name: n as string, price: p as number, size: q as number, per: (p as number) / (q as number) }));
  if (!packs.length) throw new Idle('Enter a price and a size');
  const best = [...packs].sort((a, b) => a.per - b.per)[0];
  const scale = best.per < 0.1 ? 100 : 1;
  const worst = Math.max(...packs.map((p) => p.per));
  return kv([
    { label: 'Better value', value: packs.length > 1 ? (packs.every((p) => p.per === best.per) ? 'Same value' : `Pack ${best.name}`) : `Pack ${best.name}`,
      hint: packs.length > 1 && worst > best.per ? `${money((1 - best.per / worst) * 100, 1)} % cheaper per ${unit} than the most expensive pack` : undefined },
    ...packs.map((p) => ({ label: `Pack ${p.name} per ${scale === 100 ? '100 ' : ''}${unit}`, value: money(p.per * scale, 4), hint: `${money(p.price)} for ${sig(p.size)} ${unit}` })),
    ...packs.filter((p) => p !== best).map((p) => ({ label: `Pack ${p.name} at pack ${best.name}’s rate would cost`, value: money(best.per * p.size) })),
  ]);
}

export function runSalaryCalculator({ opt }: RunContext): Output | Promise<Output> {
  const h = positive(opt, 'hours', 'hours per week'), d = positive(opt, 'days', 'days per week'), w = positive(opt, 'weeks', 'weeks per year');
  const year = toYearly(nonNeg(opt, 'amount', 'the pay'), opt.period, h, d, w);
  const india = String(opt.regime ?? 'flat').startsWith('in-');
  let keep = 1 - Math.min(100, nonNeg(opt, 'tax', 'the tax rate')) / 100;
  const taxRows: KvRow[] = [];
  if (india) {
    const regime = opt.regime === 'in-old' ? 'old' : 'new', ded = nonNeg(opt, 'deductions', 'the deductions'), pf = nonNeg(opt, 'pf', 'the other deductions');
    const t = indiaTax(year, regime, ded), other = indiaTax(year, regime === 'old' ? 'new' : 'old', ded);
    const net = Math.max(0, year - t.total - pf);
    keep = year > 0 ? net / year : 1;
    const words = (n: number) => { const s = scaleWords(n, 'indian'); return s ? `₹${s}` : undefined; };
    taxRows.push(
      { label: 'Take-home pay per month', value: money(net / 12), hint: words(net) ? `${words(net)} a year` : undefined },
      { label: 'Income tax for the year', value: money(t.total), hint: `${formatNumber(year ? (t.total / year) * 100 : 0, 2, 'plain')} % of gross pay, ${regime} regime` },
      { label: 'Gross pay for the year', value: money(year), hint: words(year) },
      { label: 'Standard deduction', value: money(t.standardDeduction) },
      ...(regime === 'old' ? [{ label: 'Other deductions and exemptions', value: money(Math.min(ded, Math.max(0, year - t.standardDeduction))) }] : []),
      { label: 'Taxable income', value: money(t.taxable) },
      { label: 'Tax by slab', value: money(t.slab) },
      { label: 'Section 87A rebate', value: money(t.rebate), hint: t.rebate > 0 && t.rebate < t.slab ? 'Marginal relief: the tax is held to the income above the rebate limit' : `Full rebate up to a taxable income of ${money(INDIA_TAX[regime].rebateLimit, 0)}` },
      { label: 'Surcharge', value: money(t.surcharge), hint: 'Applies above a taxable income of 50 lakh' },
      { label: 'Health and education cess (4 %)', value: money(t.cess) },
      { label: `Tax under the ${regime === 'old' ? 'new' : 'old'} regime instead`, value: money(other.total),
        hint: Math.abs(other.total - t.total) < 0.5 ? 'Both regimes give the same tax' : other.total < t.total ? `The ${regime === 'old' ? 'new' : 'old'} regime saves ${money(t.total - other.total)}` : `The ${regime} regime saves ${money(other.total - t.total)}` },
      { label: 'Assumptions', value: `${INDIA_TAX.year}, resident individual under 60, salary income only`,
        hint: 'Slabs, standard deduction, rebate and cess as left unchanged by Budget 2026. Not included: employer PF and gratuity inside CTC, perquisites, other income, senior-citizen slabs. An estimate, not tax advice.' },
    );
  }
  const rows = [['Per year', year], ['Per month', year / 12], ['Per two weeks', (year / w) * 2], ['Per week', year / w], ['Per day', year / w / d], ['Per hour', year / w / h]] as [string, number][];
  const periods = rows.map(([label, v]) => ({ label, value: money(v), hint: keep < 1 ? `${money(v * keep)} after ${india ? 'tax' : 'deductions'}` : undefined }));
  return kv(india ? [...taxRows, ...periods] : periods);
}

export function runFreelanceRateCalculator({ opt }: RunContext): Output | Promise<Output> {
  const tax = nonNeg(opt, 'tax', 'the tax rate');
  if (tax >= 100) throw new Error('The tax rate must be below 100 %.');
  const weeks = 52 - nonNeg(opt, 'off', 'weeks off');
  if (weeks <= 0) throw new Error('Weeks off must be fewer than 52.');
  const hours = positive(opt, 'hours', 'billable hours') * weeks;
  const margin = nonNeg(opt, 'margin', 'the profit margin');
  if (margin >= 100) throw new Error('The profit margin must be below 100 %. Margin is profit as a share of the price, so at 100 % no price could cover your costs.');
  const cost = nonNeg(opt, 'income', 'the income') / (1 - tax / 100) + nonNeg(opt, 'costs', 'the costs');
  const revenue = freelanceRevenue(cost, margin);
  const rate = revenue / hours;
  return kv([{ label: 'Hourly rate', value: money(rate) }, { label: 'Day rate', value: money(rate * positive(opt, 'day', 'hours in a day')) }, { label: 'Weekly revenue', value: money(revenue / weeks) },
    { label: 'Monthly revenue', value: money(revenue / 12) }, { label: 'Yearly revenue needed', value: money(revenue) },
    { label: 'Cost to cover', value: money(cost), hint: 'Income before tax plus business costs' },
    { label: 'Profit', value: money(revenue - cost), hint: `${sig(Number(margin.toFixed(2)))} % of revenue, the same as a mark-up of ${sig(Number(((margin / (100 - margin)) * 100).toFixed(2)))} % on cost` },
    { label: 'Billable hours per year', value: sig(hours) }]);
}

export function runFuelCostCalculator({ opt }: RunContext): Output | Promise<Output> {
  const dist = nonNeg(opt, 'distance', 'the distance') * (opt.dunit === 'mi' ? 1.609344 : 1) * (opt.round ? 2 : 1);
  const litres = (dist / 100) * litresPer100(positive(opt, 'eff', 'the fuel efficiency'), opt.eunit);
  const perLitre = nonNeg(opt, 'price', 'the fuel price') / (opt.punit === 'gal-us' ? 3.785411784 : opt.punit === 'gal-uk' ? 4.54609 : 1);
  const cost = litres * perLitre, people = Math.max(1, Math.round(positive(opt, 'people', 'the number of people')));
  const far = opt.dunit === 'mi' ? dist / 1.609344 : dist;
  return kv([{ label: 'Trip cost', value: money(cost) }, { label: 'Cost per person', value: money(cost / people) },
    { label: 'Fuel needed', value: `${money(litres)} L`, hint: `${money(litres / 3.785411784)} US gal, ${money(litres / 4.54609)} UK gal` },
    { label: `Cost per ${opt.dunit === 'mi' ? 'mile' : 'km'}`, value: far ? money(cost / far, 3) : '-' }, { label: 'Distance driven', value: `${sig(far, 6)} ${opt.dunit}` }]);
}

export function runElectricityCostCalculator({ opt }: RunContext): Output | Promise<Output> {
  const hours = nonNeg(opt, 'hours', 'the hours per day');
  if (hours > 24) throw new Error('A day has 24 hours.');
  const days = Math.min(7, nonNeg(opt, 'days', 'the days per week'));
  const weekKwh = (nonNeg(opt, 'power', 'the power') * hours * days + nonNeg(opt, 'standby', 'the standby power') * (168 - hours * days)) / 1000;
  const price = nonNeg(opt, 'price', 'the price'), year = (weekKwh * 365.25) / 7;
  return kv([{ label: 'Cost per month', value: money((year / 12) * price) }, { label: 'Cost per day of use', value: money(days ? (weekKwh / days) * price : 0) }, { label: 'Cost per week', value: money(weekKwh * price) },
    { label: 'Cost per year', value: money(year * price) }, { label: 'Energy per month', value: `${money(year / 12)} kWh` }, { label: 'Energy per year', value: `${money(year)} kWh` }]);
}
