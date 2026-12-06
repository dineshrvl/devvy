import { defineTool, Idle, type KvRow, type Mode } from '~/core/types';
import { kv, need, nonNeg, positive, sig } from './_util';
import { formatNumber, formatOptions, scaleWords, styleOf, type NumberStyle } from './_format';

let F: { style: NumberStyle; cur: string } = { style: 'intl', cur: '' };
/** Money in the number format and currency symbol chosen for the mode that is running. */
const money = (n: number, digits = 2) => (isFinite(n) ? `${F.cur}${formatNumber(n, digits, F.style)}` : '-');
/** Adds the number format options to a mode and applies them while it runs. */
function formatted(mode: Mode): Mode {
  return { ...mode, options: [...(mode.options ?? []), ...formatOptions],
    run: (ctx) => { F = { style: styleOf(ctx.opt), cur: String(ctx.opt.cur ?? '').trim().slice(0, 6) }; return mode.run(ctx); } };
}

// ---- Indian income tax on salary ----------------------------------------------------------------
// Rates for FY 2026-27 (tax year 2026-27 under the Income-tax Act, 2025), resident individual under 60.
// Budget 2026 (1 February 2026) left the slabs, standard deduction, rebate and cess of FY 2025-26 unchanged.
// Checked 6 December 2026 against Business Today's FY 2026-27 slab tables (1 Feb and 1 Apr 2026) and
// Bajaj Finserv's "Income Tax Changes for FY 2026-27". Re-check after each Union Budget.
export const INDIA_TAX = {
  year: 'FY 2026-27',
  cess: 0.04,
  new: { standardDeduction: 75000, rebateLimit: 1200000, slabs: [[400000, 0], [800000, 0.05], [1200000, 0.10], [1600000, 0.15], [2000000, 0.20], [2400000, 0.25], [Infinity, 0.30]] as [number, number][],
    surcharge: [[5000000, 0], [10000000, 0.10], [20000000, 0.15], [Infinity, 0.25]] as [number, number][] },
  old: { standardDeduction: 50000, rebateLimit: 500000, slabs: [[250000, 0], [500000, 0.05], [1000000, 0.20], [Infinity, 0.30]] as [number, number][],
    surcharge: [[5000000, 0], [10000000, 0.10], [20000000, 0.15], [50000000, 0.25], [Infinity, 0.37]] as [number, number][] },
};

function slabTax(income: number, slabs: [number, number][]): number {
  let tax = 0, floor = 0;
  for (const [top, rate] of slabs) {
    if (income <= floor) break;
    tax += (Math.min(income, top) - floor) * rate;
    floor = top;
  }
  return tax;
}

export interface IndiaTax { taxable: number; standardDeduction: number; slab: number; rebate: number; surcharge: number; cess: number; total: number }
/**
 * Income tax on a yearly salary in India. `deductions` are the old-regime deductions and exemptions
 * (80C, 80D, HRA, home-loan interest and so on) beyond the standard deduction; the new regime ignores them.
 * Includes the section 87A rebate with marginal relief just above the new-regime limit, surcharge with
 * marginal relief at each threshold, and 4 % health and education cess.
 */
export function indiaTax(gross: number, regime: 'new' | 'old', deductions = 0): IndiaTax {
  const r = INDIA_TAX[regime];
  const standardDeduction = Math.min(r.standardDeduction, gross);
  const taxable = Math.max(0, gross - standardDeduction - (regime === 'old' ? deductions : 0));
  const slab = slabTax(taxable, r.slabs);
  let afterRebate = slab;
  if (taxable <= r.rebateLimit) afterRebate = 0;
  // New regime: just above the limit, the tax cannot be more than the income above the limit.
  else if (regime === 'new') afterRebate = Math.min(slab, taxable - r.rebateLimit);
  const taxWithSurcharge = (income: number, base: number) => {
    let floor = 0;
    for (const [top, rate] of r.surcharge) {
      if (income <= top) {
        const plain = base * (1 + rate);
        if (!rate) return plain;
        // Marginal relief: tax plus surcharge cannot exceed the tax at the threshold (with its surcharge) plus the income above it.
        const prevRate = r.surcharge[r.surcharge.findIndex((x) => x[0] === floor)]?.[1] ?? 0;
        const atFloor: number = slabTax(floor, r.slabs) * (1 + prevRate);
        return Math.min(plain, atFloor + (income - floor));
      }
      floor = top;
    }
    return base;
  };
  const withSurcharge = taxWithSurcharge(taxable, afterRebate);
  const surcharge = withSurcharge - afterRebate;
  const cess = withSurcharge * INDIA_TAX.cess;
  return { taxable, standardDeduction, slab, rebate: slab - afterRebate, surcharge, cess, total: withSurcharge + cess };
}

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

const PERIODS = [{ value: 'hour', label: 'Hour' }, { value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'fortnight', label: 'Two weeks' }, { value: 'month', label: 'Month' }, { value: 'year', label: 'Year' }];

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

export default defineTool({
  id: 'everyday-money', name: 'Everyday Money', category: 'utilities', icon: 'Wallet',
  description: 'Tips, bill splitting, discounts, tax, pay rates with take-home pay (flat rate or Indian income tax regimes) and running costs. Amounts in international or Indian grouping.',
  keywords: ['money', 'shopping', 'bill', 'cost'],
  modes: ([
    { id: 'tip-calculator', name: 'Tip',
      help: {
        summary: 'Works out the tip and the total for a bill, and what each person pays when it is shared. Tip = bill × tip percentage; each person pays (bill + tip) ÷ people.',
        example: { input: 'Bill 80, tip 15 %, 2 people', output: 'Total 92.00\nTip 12.00\nEach person pays 46.00' },
        notes: [
          'With "Round each share up" on, each share is rounded up to a whole number and the extra is added to the tip.',
          'The tip is worked out on the bill as entered. If the bill includes tax and you tip on the amount before tax, enter that amount instead.',
        ],
      },
      description: 'Tip and total for a bill, per person if shared.', keywords: ['gratuity', 'restaurant'],
      options: [
        { id: 'bill', label: 'Bill', kind: 'number', default: 80, min: 0 },
        { id: 'pct', label: 'Tip', kind: 'range', default: 15, min: 0, max: 40, unit: '%' },
        { id: 'people', label: 'People', kind: 'number', default: 2, min: 1, step: 1 },
        { id: 'round', label: 'Round each share up', kind: 'toggle', help: 'Rounds the amount per person up to a whole number.' },
      ],
      run: ({ opt }) => {
        const bill = nonNeg(opt, 'bill', 'the bill'), people = Math.max(1, Math.round(positive(opt, 'people', 'the number of people')));
        let tip = (bill * need(opt, 'pct', 'the tip')) / 100, each = (bill + tip) / people;
        if (opt.round) { each = Math.ceil(each - 1e-9); tip = each * people - bill; }
        return kv([{ label: 'Total', value: money(bill + tip) }, { label: 'Tip', value: money(tip) }, { label: 'Each person pays', value: money(each) }, { label: 'Tip per person', value: money(tip / people) },
          { label: 'Tip as a share of the bill', value: bill ? `${money((tip / bill) * 100, 1)} %` : '-' }]);
      } },

    { id: 'split-bill', name: 'Split bill',
      help: {
        summary: 'Divides a bill between people, either evenly or by shares, after adding tax and tip. Total = bill + bill × tax % + bill × tip %. Use shares when some people owe more, for example a couple paying two parts.',
        steps: [
          'Enter the bill, and the tax and tip percentages if they are not already in it.',
          'For an even split, enter the number of people.',
          'For an uneven split, list names one per line and add a colon and a number for anyone who pays more or less than one share.',
        ],
        example: { input: 'Bill 120, tip 10 %, names and shares:\nAsha: 2\nBen\nChloe', output: 'Total 132.00\nAsha 66.00\nBen 33.00\nChloe 33.00' },
        notes: [
          'Tax and tip are both percentages of the bill as entered. The tip is not charged on the tax.',
          'Amounts are rounded to two decimals in a way that always adds up to the total, so one person may pay a cent more than another.',
          'Once names are entered, the People option is hidden and the names decide how many are sharing. An even split takes up to 500 people.',
        ],
      },
      description: 'Divide a bill evenly or by shares, with tax and tip. Shares always add up to the total.', keywords: ['share', 'divide', 'group'],
      options: [
        { id: 'bill', label: 'Bill before tip', kind: 'number', default: 126.5, min: 0 },
        { id: 'tax', label: 'Tax added on top', kind: 'number', default: 0, min: 0, unit: '%', help: 'Leave at 0 when the bill already includes tax.' },
        { id: 'tip', label: 'Tip', kind: 'number', default: 10, min: 0, unit: '%' },
        { id: 'people', label: 'People', kind: 'number', default: 4, min: 1, step: 1, showIf: (o) => !String(o.shares ?? '').trim() },
        { id: 'shares', label: 'Names and shares (optional)', kind: 'text', multiline: true, placeholder: 'Asha: 2\nBen\nChloe: 1.5', help: 'One person per line. A number after a colon is that person’s share; without it the share is 1.' },
      ],
      run: ({ opt }) => {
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
      } },

    { id: 'discount-calculator', name: 'Discount',
      help: {
        summary: 'Works out the price after a discount, what you save, and the amount to pay once tax is added. Sale price = price × (1 − discount) × (1 − second discount); tax is then added on the sale price.',
        example: { input: 'Original price 120, discount 25 %', output: 'You pay 90.00\nYou save 30.00' },
        notes: [
          'Two discounts do not add up. The second is taken off the already reduced price, so 20 % then 10 % is 28 % in total, shown as Combined discount.',
          'Leave Tax at 0 when the price already includes tax.',
        ],
      },
      description: 'Sale price after one or two discounts and sales tax.', keywords: ['sale', 'percent off', 'coupon'],
      options: [
        { id: 'price', label: 'Original price', kind: 'number', default: 120, min: 0 },
        { id: 'pct', label: 'Discount', kind: 'number', default: 25, min: 0, max: 100, unit: '%' },
        { id: 'pct2', label: 'Second discount', kind: 'number', default: 0, min: 0, max: 100, unit: '%', help: 'Applied to the already reduced price.' },
        { id: 'tax', label: 'Tax added at checkout', kind: 'number', default: 0, min: 0, unit: '%' },
        { id: 'qty', label: 'Quantity', kind: 'number', default: 1, min: 1, step: 1 },
      ],
      run: ({ opt }) => {
        const price = nonNeg(opt, 'price', 'the price'), d1 = nonNeg(opt, 'pct', 'the discount'), d2 = nonNeg(opt, 'pct2', 'the second discount'), qty = positive(opt, 'qty', 'the quantity');
        if (d1 > 100 || d2 > 100) throw new Error('A discount cannot be more than 100 %.');
        const sale = price * (1 - d1 / 100) * (1 - d2 / 100), tax = (sale * nonNeg(opt, 'tax', 'the tax')) / 100;
        return kv([{ label: 'You pay', value: money((sale + tax) * qty) }, { label: 'Sale price each', value: money(sale) }, { label: 'You save', value: money((price - sale) * qty) },
          { label: 'Combined discount', value: price ? `${money((1 - sale / price) * 100)} %` : '-' }, { label: 'Tax', value: money(tax * qty) }]);
      } },

    { id: 'vat-calculator', name: 'VAT / sales tax',
      help: {
        summary: 'Adds VAT, GST or sales tax to a price, or works out how much tax is inside a price that already includes it. Adding: tax = amount × rate. Removing: price before tax = amount ÷ (1 + rate).',
        steps: [
          'Enter the amount and the tax rate.',
          'Set "The amount is" to Before tax to add tax, or With tax to take it out.',
        ],
        example: { input: 'Amount 120, tax rate 20 %, the amount is: With tax', output: 'Price before tax 100.00\nTax included 20.00' },
        notes: [
          'Taking 20 % off a price that includes 20 % tax gives the wrong answer (96, not 100). That is why removing tax divides by 1.2 instead.',
          'Tax rates are not built in. Enter the rate that applies to your country and product.',
        ],
      },
      description: 'Add tax to a net price or take it out of a gross price.', keywords: ['gst', 'tax', 'net', 'gross'],
      options: [
        { id: 'amount', label: 'Amount', kind: 'number', default: 100, min: 0 },
        { id: 'rate', label: 'Tax rate', kind: 'number', default: 20, min: 0, step: 0.5, unit: '%' },
        { id: 'dir', label: 'The amount is', kind: 'select', default: 'net', choices: [{ value: 'net', label: 'Before tax' }, { value: 'gross', label: 'With tax' }] },
      ],
      run: ({ opt }) => {
        const a = nonNeg(opt, 'amount', 'the amount'), r = nonNeg(opt, 'rate', 'the tax rate') / 100;
        const net = opt.dir === 'gross' ? a / (1 + r) : a, tax = net * r;
        return kv(opt.dir === 'gross'
          ? [{ label: 'Price before tax', value: money(net) }, { label: 'Tax included', value: money(tax) }, { label: 'Price with tax', value: money(net + tax) }]
          : [{ label: 'Price with tax', value: money(net + tax) }, { label: 'Tax added', value: money(tax) }, { label: 'Price before tax', value: money(net) }]);
      } },

    { id: 'unit-price', name: 'Unit price',
      help: {
        summary: 'Compares two or three packs of the same product and shows which costs least per unit. Unit price = pack price ÷ pack size. Use it in a shop when a bigger pack is not obviously cheaper.',
        example: { input: 'Unit g. Pack A: 3.49 for 500. Pack B: 5.99 for 1000', output: 'Better value: Pack B\nPack A per 100 g 0.6980\nPack B per 100 g 0.5990', note: 'Pack B is 14.2 % cheaper per g.' },
        notes: [
          'Every size must be in the same unit. Convert first if one pack is in kilograms and another in grams.',
          'When the unit price is very small it is shown per 100 units so the figures are easier to read.',
          'A pack is left out until both its price and a size above zero are filled in.',
        ],
      },
      description: 'Compare two or three packs and see which is the better value per unit.', keywords: ['price per', 'best value', 'compare packs', 'grocery'],
      options: [
        { id: 'unit', label: 'Unit', kind: 'text', default: 'g', placeholder: 'g, ml, piece', help: 'Only a label for the results. Enter every pack size in this same unit.' },
        { id: 'p1', label: 'Pack A price', kind: 'number', default: 3.49, min: 0 }, { id: 'q1', label: 'Pack A size', kind: 'number', default: 500, min: 0 },
        { id: 'p2', label: 'Pack B price', kind: 'number', default: 5.99, min: 0 }, { id: 'q2', label: 'Pack B size', kind: 'number', default: 1000, min: 0 },
        { id: 'p3', label: 'Pack C price (optional)', kind: 'number', min: 0 }, { id: 'q3', label: 'Pack C size (optional)', kind: 'number', min: 0 },
      ],
      run: ({ opt }) => {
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
      } },

    { id: 'salary-calculator', name: 'Salary',
      help: {
        summary: 'Converts pay between hourly, daily, weekly, fortnightly, monthly and yearly rates, and estimates take-home pay. Yearly pay is hourly × hours per week × paid weeks, daily × days per week × paid weeks, weekly × paid weeks, or monthly × 12; every other figure is that yearly amount divided back down.',
        steps: [
          'Enter the pay and the period it is for.',
          'Set the hours per week, days per week and paid weeks per year that apply to you.',
          'For take-home pay, either enter one overall percentage under Flat rate, or choose an India regime to have income tax worked out from the slabs.',
        ],
        example: { input: 'Pay 1500000 per year, tax: India, new regime', output: 'Income tax for the year 97,500.00\nTake-home pay per month 116,875.00', note: 'Taxable income is 1,425,000 after the 75,000 standard deduction. Slab tax is 93,750, plus 4 % cess.' },
        notes: [
          'Flat rate: take-home = pay × (1 − rate). It is a rough figure, because real tax is charged in bands.',
          'India: income tax on salary for FY 2026-27, for a resident under 60 with no other income. It applies the standard deduction (75,000 new regime, 50,000 old), the slab rates, the section 87A rebate (no tax up to a taxable income of 12 lakh in the new regime and 5 lakh in the old, with marginal relief just above 12 lakh), surcharge above 50 lakh with marginal relief, and 4 % health and education cess.',
          'In the old regime, enter the total of your deductions and exemptions (80C, 80D, HRA and so on). The new regime ignores them. The result also shows the tax under the other regime so you can compare.',
          'Not included for India: the employer\'s provident fund and gratuity inside CTC, perquisites, other income and senior-citizen slabs. The slabs are fixed in the app and need checking after each Union Budget.',
          'Per month is yearly pay ÷ 12. Per week, day and hour use the paid weeks, days and hours you entered. An estimate, not tax advice.',
        ],
      },
      description: 'Convert pay between hourly, daily, weekly, monthly and yearly, with take-home pay from a flat rate or from Indian income tax under the new or old regime.', keywords: ['wage', 'hourly', 'annual', 'pay', 'take home', 'in hand', 'ctc', 'income tax', 'new regime', 'old regime'],
      options: [
        { id: 'amount', label: 'Pay', kind: 'number', default: 60000, min: 0 },
        { id: 'period', label: 'Per', kind: 'select', default: 'year', choices: PERIODS },
        { id: 'hours', label: 'Hours per week', kind: 'number', default: 40, min: 1, unit: 'h' },
        { id: 'days', label: 'Days per week', kind: 'number', default: 5, min: 1, max: 7, unit: 'days' },
        { id: 'weeks', label: 'Paid weeks per year', kind: 'number', default: 52, min: 1, max: 52, unit: 'weeks', help: 'Use 52 when holidays are paid. Lower it by the number of unpaid weeks off.' },
        { id: 'regime', label: 'Tax', kind: 'select', default: 'flat', choices: [{ value: 'flat', label: 'Flat rate' }, { value: 'in-new', label: `India, new regime (${INDIA_TAX.year})` }, { value: 'in-old', label: `India, old regime (${INDIA_TAX.year})` }],
          help: 'The India choices work out income tax on salary for a resident under 60. Other countries: enter your own overall rate as a flat rate.' },
        { id: 'tax', label: 'Tax and deductions', kind: 'number', default: 0, min: 0, max: 100, unit: '%', help: 'A flat rate for a rough take-home figure.', showIf: (o) => !String(o.regime ?? 'flat').startsWith('in-') },
        { id: 'deductions', label: 'Deductions and exemptions (old regime)', kind: 'number', default: 150000, min: 0, unit: '/yr', help: 'Total of 80C, 80D, HRA exemption, home-loan interest and similar. The standard deduction is added automatically.', showIf: (o) => String(o.regime ?? '').startsWith('in-') },
        { id: 'pf', label: 'Other yearly deductions from pay', kind: 'number', default: 0, min: 0, unit: '/yr', help: 'For example employee provident fund or professional tax. Taken off take-home pay; not treated as a tax deduction.', showIf: (o) => String(o.regime ?? '').startsWith('in-') },
      ],
      run: ({ opt }) => {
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
      } },

    { id: 'freelance-rate-calculator', name: 'Freelance rate',
      help: {
        summary: 'Works out the hourly and day rate a freelancer needs to charge to take home a target income. Yearly cost = income wanted ÷ (1 − tax rate) + business costs; yearly revenue = cost ÷ (1 − profit margin); hourly rate = revenue ÷ (billable hours per week × working weeks).',
        example: { input: 'Income 70000, costs 8000, tax 25 %, margin 10 %, 25 billable hours a week, 6 weeks off', output: 'Hourly rate 97.91\nYearly revenue needed 112,592.59\nProfit 11,259.26', note: 'Cost is 70,000 ÷ 0.75 + 8,000 = 101,333.33. Dividing by 0.9 gives the revenue, and the profit is 10 % of it.' },
        notes: [
          'Working weeks are 52 minus the weeks off. Count holidays, sick days and time between projects.',
          'Billable hours are the hours a client pays for. Admin, sales and travel time are not billable, so this is usually well below a full working week.',
          'Tax is applied to the income only; business costs are added on top untaxed, which assumes they are fully deductible.',
          'Profit margin is profit as a share of the price charged: margin = (revenue − cost) ÷ revenue, so revenue = cost ÷ (1 − margin). A 10 % margin means 10 % of everything you bill is profit.',
          'A margin is not the same as a mark-up, which is profit as a share of cost. The result shows the equivalent mark-up: a 10 % margin is an 11.11 % mark-up, and a 50 % margin is a 100 % mark-up. The margin must be below 100 %.',
        ],
      },
      description: 'The hourly and day rate needed to reach an income target after costs, tax and time off.', keywords: ['contractor', 'hourly rate', 'day rate', 'consulting'],
      options: [
        { id: 'income', label: 'Take-home income wanted', kind: 'number', default: 70000, min: 0, unit: '/yr' },
        { id: 'costs', label: 'Business costs', kind: 'number', default: 8000, min: 0, unit: '/yr' },
        { id: 'tax', label: 'Tax rate', kind: 'number', default: 25, min: 0, max: 95, unit: '%', help: 'Your overall tax rate on income. It is applied to the income you want, not to the business costs.' },
        { id: 'margin', label: 'Profit margin', kind: 'number', default: 10, min: 0, max: 99, unit: '%', help: 'The share of your revenue left as profit after your income, tax and costs, as a buffer for quiet months and growth. It is a share of the price, not a mark-up on cost, and must be below 100 %.' },
        { id: 'hours', label: 'Billable hours per week', kind: 'number', default: 25, min: 1, unit: 'h' },
        { id: 'off', label: 'Weeks off per year', kind: 'number', default: 6, min: 0, max: 51, unit: 'weeks' },
        { id: 'day', label: 'Hours in a billed day', kind: 'number', default: 8, min: 1, unit: 'h' },
      ],
      run: ({ opt }) => {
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
      } },

    { id: 'fuel-cost-calculator', name: 'Fuel cost',
      help: {
        summary: 'Works out how much fuel a trip needs and what it costs, in total and per person. Fuel = distance × consumption; cost = fuel × price. Distance, efficiency and price can each be in metric, US or UK units.',
        steps: [
          'Enter the distance and its unit, and turn on Round trip to count the way back.',
          'Enter the vehicle\'s fuel efficiency and choose its unit.',
          'Enter the fuel price and whether it is per litre or per gallon.',
        ],
        example: { input: 'Distance 350 km, efficiency 6.5 L/100 km, price 1.75 per litre', output: 'Trip cost 39.81\nFuel needed 22.75 L' },
        notes: [
          'With L/100 km a lower number is better; with km/L and mpg a higher number is better.',
          'A US gallon is 3.785 litres and a UK gallon is 4.546 litres, so US and UK mpg are not the same.',
          'Real consumption changes with speed, load, traffic and weather. Tolls and parking are not included.',
        ],
      },
      description: 'Fuel needed and cost for a trip, with a per-person share.', keywords: ['petrol', 'gas', 'mileage', 'trip', 'diesel'],
      options: [
        { id: 'distance', label: 'Distance', kind: 'number', default: 350, min: 0 },
        { id: 'dunit', label: 'Distance unit', kind: 'select', default: 'km', choices: [{ value: 'km', label: 'km' }, { value: 'mi', label: 'miles' }] },
        { id: 'eff', label: 'Fuel efficiency', kind: 'number', default: 6.5, min: 0, help: 'How much fuel the vehicle uses, in the unit chosen below.' },
        { id: 'eunit', label: 'Efficiency unit', kind: 'select', default: 'l100', choices: [{ value: 'l100', label: 'L/100 km' }, { value: 'kml', label: 'km/L' }, { value: 'mpg-us', label: 'mpg (US)' }, { value: 'mpg-uk', label: 'mpg (UK)' }] },
        { id: 'price', label: 'Fuel price', kind: 'number', default: 1.75, min: 0 },
        { id: 'punit', label: 'Price is per', kind: 'select', default: 'l', choices: [{ value: 'l', label: 'Litre' }, { value: 'gal-us', label: 'US gallon' }, { value: 'gal-uk', label: 'UK gallon' }] },
        { id: 'people', label: 'People sharing', kind: 'number', default: 1, min: 1, step: 1 },
        { id: 'round', label: 'Round trip', kind: 'toggle' },
      ],
      run: ({ opt }) => {
        const dist = nonNeg(opt, 'distance', 'the distance') * (opt.dunit === 'mi' ? 1.609344 : 1) * (opt.round ? 2 : 1);
        const litres = (dist / 100) * litresPer100(positive(opt, 'eff', 'the fuel efficiency'), opt.eunit);
        const perLitre = nonNeg(opt, 'price', 'the fuel price') / (opt.punit === 'gal-us' ? 3.785411784 : opt.punit === 'gal-uk' ? 4.54609 : 1);
        const cost = litres * perLitre, people = Math.max(1, Math.round(positive(opt, 'people', 'the number of people')));
        const far = opt.dunit === 'mi' ? dist / 1.609344 : dist;
        return kv([{ label: 'Trip cost', value: money(cost) }, { label: 'Cost per person', value: money(cost / people) },
          { label: 'Fuel needed', value: `${money(litres)} L`, hint: `${money(litres / 3.785411784)} US gal, ${money(litres / 4.54609)} UK gal` },
          { label: `Cost per ${opt.dunit === 'mi' ? 'mile' : 'km'}`, value: far ? money(cost / far, 3) : '-' }, { label: 'Distance driven', value: `${sig(far, 6)} ${opt.dunit}` }]);
      } },

    { id: 'electricity-cost-calculator', name: 'Electricity cost',
      help: {
        summary: 'Estimates what an appliance costs to run. Energy in kWh (kilowatt hours, the unit on an electricity bill) = power in watts × hours of use ÷ 1000; cost = energy × price per kWh.',
        example: { input: 'Power 1500 W, 3 hours a day, 7 days a week, price 0.30 per kWh', output: 'Cost per month 41.09\nCost per year 493.09' },
        notes: [
          'A year is taken as 365.25 days and a month as one twelfth of a year.',
          'Assumes the appliance draws its rated power for the whole time it is on. Fridges, heaters and air conditioners switch on and off by thermostat, so they usually cost less than this.',
          'Standby power is counted for every hour of the week the appliance is not in use, and is included in all the figures.',
          'Uses one flat price. Standing charges and peak or off-peak tariffs are not included.',
        ],
      },
      description: 'Running cost of an appliance from its power and hours of use.', keywords: ['kwh', 'power', 'appliance', 'energy bill', 'watt'],
      options: [
        { id: 'power', label: 'Power', kind: 'number', default: 1500, min: 0, unit: 'W' },
        { id: 'hours', label: 'Use per day', kind: 'number', default: 3, min: 0, max: 24, unit: 'h' },
        { id: 'days', label: 'Days used per week', kind: 'number', default: 7, min: 0, max: 7, unit: 'days' },
        { id: 'price', label: 'Electricity price', kind: 'number', default: 0.3, min: 0, step: 0.01, unit: '/kWh' },
        { id: 'standby', label: 'Standby power', kind: 'number', default: 0, min: 0, unit: 'W', help: 'Drawn during the hours it is not in use.' },
      ],
      run: ({ opt }) => {
        const hours = nonNeg(opt, 'hours', 'the hours per day');
        if (hours > 24) throw new Error('A day has 24 hours.');
        const days = Math.min(7, nonNeg(opt, 'days', 'the days per week'));
        const weekKwh = (nonNeg(opt, 'power', 'the power') * hours * days + nonNeg(opt, 'standby', 'the standby power') * (168 - hours * days)) / 1000;
        const price = nonNeg(opt, 'price', 'the price'), year = (weekKwh * 365.25) / 7;
        return kv([{ label: 'Cost per month', value: money((year / 12) * price) }, { label: 'Cost per day of use', value: money(days ? (weekKwh / days) * price : 0) }, { label: 'Cost per week', value: money(weekKwh * price) },
          { label: 'Cost per year', value: money(year * price) }, { label: 'Energy per month', value: `${money(year / 12)} kWh` }, { label: 'Energy per year', value: `${money(year)} kWh` }]);
      } },
  ] as Mode[]).map(formatted),
});
