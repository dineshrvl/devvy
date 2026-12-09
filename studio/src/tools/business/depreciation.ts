import { defineTool, type KvRow } from '~/core/types';
import { ratesRows } from '~/tools/_shared/regions';
import {
  COMPANIES_ACT_LIVES, COMPANIES_ACT_RESIDUAL, COMPANIES_ACT_SOURCES, DEPRECIATION_AS_OF, INDIA_IT_BLOCKS, INDIA_IT_SOURCES, MACRS_CLASSES, MACRS_HALF_YEAR, MACRS_SOURCES, wdvRate,
} from '~/tools/_shared/regions/depreciation';
import { formatNumber } from '~/tools/utilities/_format';
import { num } from '~/tools/_shared/files';

const money = (n: number) => formatNumber(n, 2, 'intl');
const pct = (n: number, d = 2) => `${formatNumber(n, d, 'plain')}%`;

export type Method = 'sl' | 'db' | 'ddb' | 'syd' | 'units';
export interface YearRow { year: number; opening: number; depreciation: number; accumulated: number; closing: number }

/**
 * Depreciation for each full year of the asset's life. Declining balance never goes below the salvage value
 * and, with `switchToSl`, moves to straight line once that gives more. Units of production spreads
 * cost − salvage by the share of total units made each year.
 */
export function assetYears(cost: number, salvage: number, life: number, method: Method, o: { factor?: number; switchToSl?: boolean; units?: number[]; totalUnits?: number } = {}): number[] {
  const base = cost - salvage;
  if (method === 'units') {
    const total = o.totalUnits || (o.units ?? []).reduce((a, b) => a + b, 0);
    if (!(total > 0)) throw new Error('Enter the units made each year and the total units the asset will make.');
    let left = base;
    return (o.units ?? []).map((u) => { const d = Math.min(left, (base * u) / total); left -= d; return d; });
  }
  const n = Math.round(life);
  if (method === 'sl') return Array.from({ length: n }, () => base / n);
  if (method === 'syd') { const sum = (n * (n + 1)) / 2; return Array.from({ length: n }, (_, i) => (base * (n - i)) / sum); }
  const rate = (method === 'ddb' ? 2 : o.factor ?? 1.5) / n;
  const out: number[] = [];
  let book = cost;
  for (let y = 1; y <= n; y++) {
    let d = book * rate;
    if (o.switchToSl) d = Math.max(d, (book - salvage) / (n - y + 1));
    if (y === n && o.switchToSl) d = book - salvage;
    d = Math.max(0, Math.min(d, book - salvage));
    out.push(d); book -= d;
  }
  return out;
}

/** Spreads asset years over financial years when the asset starts part way through the first one (fraction `first` of a year). */
export function toFinancialYears(amounts: number[], first: number): number[] {
  if (first >= 1) return amounts.slice();
  const out: number[] = [];
  for (let y = 0; y <= amounts.length; y++) out.push((amounts[y] ?? 0) * first + (amounts[y - 1] ?? 0) * (1 - first));
  return out.filter((v, i) => i < amounts.length || v > 1e-9);
}

export function schedule(cost: number, amounts: number[]): YearRow[] {
  let book = cost, acc = 0;
  return amounts.map((d, i) => { const opening = book; book -= d; acc += d; return { year: i + 1, opening, depreciation: d, accumulated: acc, closing: book }; });
}

/** India, Income-tax Act block of assets: one year of written-down-value depreciation. */
export function itBlock(opening: number, addFull: number, addHalf: number, sales: number, ratePct: number) {
  const wdv = opening + addFull + addHalf - sales;
  if (wdv <= 0) return { wdv, depreciation: 0, closing: 0, ceased: true, gain: -wdv };
  const half = Math.min(addHalf, wdv);
  const depreciation = ((wdv - half) * ratePct) / 100 + (half * ratePct) / 200;
  return { wdv, depreciation, closing: wdv - depreciation, ceased: false, gain: 0 };
}

const table = (rows: YearRow[], filename: string, first = 'Year') => ({ kind: 'table' as const, filename,
  columns: [first, 'Opening value', 'Depreciation', 'Accumulated', 'Closing value'],
  rows: rows.map((r) => [r.year, money(r.opening), money(r.depreciation), money(r.accumulated), money(r.closing)]) });

export default defineTool({
  id: 'depreciation', name: 'Depreciation', category: 'business', icon: 'TrendingDown',
  description: 'Depreciation schedules: straight-line, declining balance, double-declining, sum-of-years\' digits and units of production; US MACRS tables; India Income-tax Act block WDV and Companies Act useful lives.',
  keywords: ['depreciation', 'fixed assets', 'asset register', 'book value', 'accounting'],
  modes: [
    { id: 'depreciation-schedule', name: 'Depreciation schedule', description: 'Year-by-year depreciation and book value by straight-line, declining balance, double-declining, sum-of-years\' digits or units of production.',
      keywords: ['depreciation schedule', 'depreciation calculator', 'straight line depreciation', 'declining balance', 'double declining balance', 'ddb', 'sum of years digits', 'syd', 'units of production', 'wdv'],
      help: {
        summary: 'Builds a depreciation schedule for one asset: opening value, depreciation, accumulated depreciation and closing book value for every year.',
        example: { input: 'Cost 100,000, salvage 10,000, 5 years', output: 'Straight line 18,000 a year · double-declining 40,000, 24,000, 14,400, 8,640, 2,960 · sum-of-years 30,000, 24,000, 18,000, 12,000, 6,000' },
        notes: [
          'Straight line: (cost − salvage) ÷ life. Declining balance: book value × factor ÷ life (factor 2 is double-declining), never below salvage. Sum-of-years\' digits: (cost − salvage) × remaining life ÷ (1 + 2 + … + life).',
          'Declining balance does not reach the salvage value by itself; "Switch to straight line" moves to straight line when that gives more, so the asset ends at its salvage value.',
          'When the asset is bought part way through a year, each asset year is split across two financial years in proportion. Tax rules often use their own conventions instead (see MACRS and the India modes).',
        ] },
      options: [
        { id: 'cost', label: 'Cost', kind: 'number', default: 100000, min: 0 },
        { id: 'salvage', label: 'Salvage (residual) value', kind: 'number', default: 10000, min: 0 },
        { id: 'life', label: 'Useful life', kind: 'number', default: 5, min: 1, step: 1, unit: 'years' },
        { id: 'method', label: 'Method', kind: 'select', default: 'sl', choices: [{ value: 'sl', label: 'Straight line' }, { value: 'ddb', label: 'Double-declining balance' }, { value: 'db', label: 'Declining balance (other factor)' }, { value: 'syd', label: 'Sum-of-years\' digits' }, { value: 'units', label: 'Units of production' }] },
        { id: 'factor', label: 'Declining balance factor', kind: 'number', default: 1.5, min: 0.1, step: 0.25, showIf: (o) => o.method === 'db', help: '1.5 is 150% declining balance.' },
        { id: 'switchToSl', label: 'Switch to straight line', kind: 'toggle', default: true, showIf: (o) => o.method === 'db' || o.method === 'ddb' },
        { id: 'units', label: 'Units made each year', kind: 'text', default: '12000, 15000, 10000, 8000, 5000', showIf: (o) => o.method === 'units', help: 'Comma-separated, one figure per year.' },
        { id: 'totalUnits', label: 'Total units over the life', kind: 'number', default: 50000, min: 0, showIf: (o) => o.method === 'units' },
        { id: 'months', label: 'Months used in the first year', kind: 'number', default: 12, min: 1, max: 12, step: 1, showIf: (o) => o.method !== 'units' },
      ],
      run: ({ opt }) => {
        const cost = num(opt.cost, 'the cost'), salvage = num(opt.salvage, 'the salvage value'), life = num(opt.life, 'the useful life');
        if (salvage > cost) throw new Error('The salvage value cannot be more than the cost.');
        if (!(life >= 1)) throw new Error('The useful life must be at least one year.');
        const method = (['sl', 'db', 'ddb', 'syd', 'units'].includes(opt.method) ? opt.method : 'sl') as Method;
        const units = String(opt.units ?? '').split(/[\s,;]+/).filter(Boolean).map(Number);
        if (method === 'units' && units.some((u) => !isFinite(u) || u < 0)) throw new Error('Units must be numbers, separated by commas.');
        const years = assetYears(cost, salvage, life, method, { factor: num(opt.factor ?? 1.5, 'the factor'), switchToSl: !!opt.switchToSl, units, totalUnits: Number(opt.totalUnits) || 0 });
        const months = method === 'units' ? 12 : Math.min(12, Math.max(1, Math.round(Number(opt.months) || 12)));
        const rows = schedule(cost, toFinancialYears(years, months / 12));
        const last = rows[rows.length - 1];
        const summary: KvRow[] = [
          { label: 'First-year depreciation', value: money(rows[0]?.depreciation ?? 0) },
          { label: 'Total depreciation', value: money(last?.accumulated ?? 0), hint: `Cost less salvage is ${money(cost - salvage)}` },
          { label: 'Book value at the end', value: money(last?.closing ?? cost) },
          { label: 'Years in the schedule', value: String(rows.length), hint: months < 12 ? `First year has ${months} months, so the schedule runs one year longer` : undefined },
        ];
        if (method === 'sl') summary.splice(1, 0, { label: 'Yearly rate', value: pct(100 / life), hint: 'Of cost less salvage' });
        if (method === 'db' || method === 'ddb') summary.splice(1, 0, { label: 'Rate on the book value', value: pct(((method === 'ddb' ? 2 : Number(opt.factor)) / Math.round(life)) * 100) });
        return { kind: 'multi', parts: [
          { title: 'Summary', output: { kind: 'kv', hero: true, rows: summary } },
          { title: 'Schedule', output: table(rows, 'depreciation-schedule.csv') },
        ] };
      } },

    { id: 'macrs-depreciation', name: 'MACRS depreciation (US)', description: 'US tax depreciation from the IRS MACRS tables: 3, 5, 7, 10, 15 and 20-year property, half-year convention.',
      keywords: ['macrs', 'macrs calculator', 'macrs table', 'irs depreciation', 'form 4562', 'publication 946', 'gds'],
      help: {
        summary: 'Applies the IRS percentage table for the General Depreciation System with the half-year convention (Publication 946, Table A-1) to the depreciable basis. The deduction runs one year longer than the class life because the first and last years count as half years.',
        example: { input: '7-year property, basis 10,000, 100% business use', output: '1,429, 2,449, 1,749, 1,249, 893, 892, 893, 446', note: 'The worked example in Publication 946.' },
        notes: ['Not applied: the mid-quarter convention (required when over 40% of the year\'s property is placed in service in the last quarter), residential (27.5-year) and non-residential (39-year) real property, bonus depreciation and section 179. Land is not depreciable.', 'Not tax advice: check the current Publication 946 and your tax adviser.'],
      },
      options: [
        { id: 'basis', label: 'Depreciable basis', kind: 'number', default: 10000, min: 0, help: 'Cost plus improvements, less any section 179 or bonus amount claimed.' },
        { id: 'class', label: 'Property class', kind: 'select', default: '7', choices: MACRS_CLASSES.map((c) => ({ value: String(c.years), label: c.label })) },
        { id: 'use', label: 'Business use', kind: 'number', default: 100, min: 0, max: 100, unit: '%' },
        { id: 'year', label: 'First tax year', kind: 'number', default: 2026, step: 1 },
      ],
      run: ({ opt }) => {
        const basis = (num(opt.basis, 'the basis') * Math.min(100, Math.max(0, num(opt.use, 'business use')))) / 100;
        const cls = MACRS_HALF_YEAR[Number(opt.class)] ? Number(opt.class) : 7;
        const rates = MACRS_HALF_YEAR[cls];
        let acc = 0;
        const rows = rates.map((r, i) => { const d = Math.round(basis * r) / 100; acc += d; return [Number(opt.year) + i, `${r}%`, money(d), money(acc), money(Math.max(0, basis - acc))]; });
        return { kind: 'multi', parts: [
          { title: 'Summary', output: { kind: 'kv', hero: true, rows: [
            { label: 'First-year deduction', value: money((basis * rates[0]) / 100), hint: `${rates[0]}% of ${money(basis)}` },
            { label: 'Recovery period', value: `${cls} years`, hint: `Deductions over ${rates.length} tax years, half-year convention` },
            { label: 'Method', value: cls >= 15 ? '150% declining balance, switching to straight line' : '200% declining balance, switching to straight line' },
          ] } },
          { title: 'Schedule', output: { kind: 'table', columns: ['Tax year', 'Rate', 'Deduction', 'Accumulated', 'Remaining basis'], rows, filename: 'macrs.csv' } },
          { title: 'Sources', output: { kind: 'kv', rows: ratesRows(DEPRECIATION_AS_OF, MACRS_SOURCES) } },
        ] };
      } },

    { id: 'india-depreciation', name: 'Depreciation for India (IT Act and Companies Act)', description: 'Income-tax Act block of assets at WDV rates with the 180-day half rate, or Companies Act Schedule II useful lives by SLM or WDV.',
      keywords: ['depreciation as per income tax act', 'income tax depreciation rates', 'block of assets', 'wdv method', 'companies act depreciation', 'schedule ii', 'slm', 'depreciation india'],
      help: {
        summary: 'Income-tax Act: depreciation on a block of assets at its written-down-value rate. Assets put to use for less than 180 days in the year of purchase get half the rate that year. Companies Act: depreciation over the Schedule II useful life with a 5% residual value, by straight line (SLM) or written-down value (WDV).',
        example: { input: 'IT Act, plant and machinery 15%, opening WDV 10,00,000, additions 2,00,000 (over 180 days) and 1,00,000 (under 180 days)', output: 'Depreciation 1,87,500 · closing WDV 11,12,500', note: '15% of 12,00,000 = 1,80,000, plus 7.5% of 1,00,000 = 7,500.' },
        notes: [
          'If sales of the block are more than its value, the block ends and the excess is a short-term capital gain.',
          'Companies Act WDV rate = 1 − (residual ÷ cost)^(1 ÷ life). SLM = (cost − residual) ÷ life. Additional depreciation for manufacturers is not applied.',
        ] },
      options: [
        { id: 'law', label: 'Rules', kind: 'select', default: 'it', choices: [{ value: 'it', label: 'Income-tax Act (block WDV)' }, { value: 'ca', label: 'Companies Act, Schedule II' }] },
        { id: 'block', label: 'Block of assets', kind: 'select', default: 'plant', choices: [...INDIA_IT_BLOCKS.map((b) => ({ value: b.id, label: `${b.label}: ${b.rate}%` })), { value: 'custom', label: 'Other rate' }], showIf: (o) => o.law !== 'ca' },
        { id: 'rate', label: 'Rate', kind: 'number', default: 15, min: 0, max: 100, unit: '%', showIf: (o) => o.law !== 'ca' && o.block === 'custom' },
        { id: 'opening', label: 'Opening WDV of the block', kind: 'number', default: 1000000, min: 0, showIf: (o) => o.law !== 'ca' },
        { id: 'addFull', label: 'Additions used 180 days or more', kind: 'number', default: 200000, min: 0, showIf: (o) => o.law !== 'ca' },
        { id: 'addHalf', label: 'Additions used under 180 days', kind: 'number', default: 100000, min: 0, showIf: (o) => o.law !== 'ca' },
        { id: 'sales', label: 'Sale proceeds in the year', kind: 'number', default: 0, min: 0, showIf: (o) => o.law !== 'ca' },
        { id: 'asset', label: 'Asset', kind: 'select', default: 'plant', choices: [...COMPANIES_ACT_LIVES.map((a) => ({ value: a.id, label: `${a.label}: ${a.years} years` })), { value: 'custom', label: 'Other life' }], showIf: (o) => o.law === 'ca' },
        { id: 'life', label: 'Useful life', kind: 'number', default: 15, min: 1, step: 1, unit: 'years', showIf: (o) => o.law === 'ca' && o.asset === 'custom' },
        { id: 'cost', label: 'Cost', kind: 'number', default: 1000000, min: 0, showIf: (o) => o.law === 'ca' },
        { id: 'residual', label: 'Residual value', kind: 'number', default: COMPANIES_ACT_RESIDUAL, min: 0, max: 100, unit: '% of cost', showIf: (o) => o.law === 'ca' },
        { id: 'method', label: 'Method', kind: 'select', default: 'slm', choices: [{ value: 'slm', label: 'Straight line (SLM)' }, { value: 'wdv', label: 'Written-down value (WDV)' }], showIf: (o) => o.law === 'ca' },
        { id: 'years', label: 'Years to show', kind: 'number', default: 5, min: 1, max: 60, step: 1 },
      ],
      run: ({ opt }) => {
        const yearsShown = Math.max(1, Math.min(60, Math.round(Number(opt.years) || 5)));
        if (opt.law === 'ca') {
          const a = COMPANIES_ACT_LIVES.find((x) => x.id === opt.asset);
          const life = a ? a.years : Math.round(num(opt.life, 'the useful life'));
          const cost = num(opt.cost, 'the cost'), residualPct = num(opt.residual, 'the residual value');
          if (!(life >= 1)) throw new Error('The useful life must be at least one year.');
          const residual = (cost * residualPct) / 100;
          const wdv = opt.method === 'wdv';
          const rate = wdv ? wdvRate(life, Math.max(residualPct, 0.0001)) : ((100 - residualPct) / life);
          const amounts = Array.from({ length: Math.min(life, yearsShown) }, (_, i) => i);
          let book = cost;
          const rows = schedule(cost, amounts.map(() => { const d = wdv ? (book * rate) / 100 : ((cost - residual) / life); const x = Math.min(d, book - residual); book -= x; return x; }));
          return { kind: 'multi', parts: [
            { title: 'Summary', output: { kind: 'kv', hero: true, rows: [
              { label: 'First-year depreciation', value: money(rows[0].depreciation) },
              { label: 'Rate', value: pct(rate), hint: wdv ? 'Of the opening written-down value each year' : 'Of cost (cost less residual, spread over the life)' },
              { label: 'Useful life', value: `${life} years`, hint: a ? `Schedule II: ${a.label}` : 'Entered' },
              { label: 'Residual value', value: money(residual) },
            ] } },
            { title: 'Schedule', output: table(rows, 'companies-act-depreciation.csv') },
            { title: 'Sources', output: { kind: 'kv', rows: ratesRows(DEPRECIATION_AS_OF, COMPANIES_ACT_SOURCES) } },
          ] };
        }
        const block = INDIA_IT_BLOCKS.find((b) => b.id === opt.block);
        const rate = block ? block.rate : num(opt.rate, 'the rate');
        const first = itBlock(num(opt.opening, 'the opening WDV'), num(opt.addFull, 'the additions'), num(opt.addHalf, 'the additions'), num(opt.sales, 'the sale proceeds'), rate);
        const rows: (string | number)[][] = [];
        let open = first.closing;
        rows.push([1, money(first.wdv), money(first.depreciation), money(first.closing)]);
        for (let y = 2; y <= yearsShown && !first.ceased; y++) { const d = (open * rate) / 100; rows.push([y, money(open), money(d), money(open - d)]); open -= d; }
        return { kind: 'multi', parts: [
          { title: 'Summary', output: { kind: 'kv', hero: true, rows: first.ceased ? [
            { label: 'Depreciation', value: money(0), hint: 'The block has ceased to exist' },
            { label: 'Short-term capital gain', value: money(first.gain), hint: 'Sale proceeds above the block\'s value' },
          ] : [
            { label: 'Depreciation for the year', value: money(first.depreciation), hint: `${rate}% (half rate on additions used under 180 days)` },
            { label: 'Closing WDV', value: money(first.closing) },
            { label: 'Block value before depreciation', value: money(first.wdv), hint: 'Opening + additions − sale proceeds' },
          ] } },
          { title: 'Schedule', output: { kind: 'table', columns: ['Year', 'WDV before depreciation', 'Depreciation', 'Closing WDV'], rows, filename: 'it-act-depreciation.csv' } },
          { title: 'Sources', output: { kind: 'kv', rows: ratesRows(DEPRECIATION_AS_OF, INDIA_IT_SOURCES) } },
        ] };
      } },
  ],
});
