// Run functions of depreciation.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { type KvRow, type Output, type RunContext } from '~/core/types';
import { ratesRows } from '~/tools/_shared/regions';
import { COMPANIES_ACT_LIVES, COMPANIES_ACT_SOURCES, DEPRECIATION_AS_OF, INDIA_IT_BLOCKS, INDIA_IT_SOURCES, MACRS_HALF_YEAR, MACRS_SOURCES, wdvRate } from '~/tools/_shared/regions/depreciation';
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

export function runDepreciationSchedule({ opt }: RunContext): Output | Promise<Output> {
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
}

export function runMacrsDepreciation({ opt }: RunContext): Output | Promise<Output> {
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
}

export function runIndiaDepreciation({ opt }: RunContext): Output | Promise<Output> {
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
}
