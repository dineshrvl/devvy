/** The VAT / GST / Sales tax modes of Everyday Money: one calculator for every country in regions/sales-tax.ts, and a multi-line invoice. */
import { Idle, type KvRow, type Mode, type OptionSpec } from '~/core/types';
import { countryName, ratesRows, regionOption, resolveRegion, useRegion } from '~/tools/_shared/regions';
import { gstSplit, parseInvoiceLines, SALES_TAX, SALES_TAX_REGIONS, splitTax, type SubRegion, type TaxDirection } from '~/tools/_shared/regions/sales-tax';
import { nonNeg, sig } from './_util';

const pct = (n: number) => `${sig(n, 6)}%`;
export const salesRegion = (o: Record<string, any>) => resolveRegion(o.region, SALES_TAX_REGIONS);

const rateSelects: OptionSpec[] = SALES_TAX_REGIONS.filter((c) => !SALES_TAX[c].sub).map((c) => ({
  id: `rate_${c}`, label: `${SALES_TAX[c].tax} rate`, kind: 'select' as const, default: String(SALES_TAX[c].rates[0].rate),
  choices: [...SALES_TAX[c].rates.map((r) => ({ value: String(r.rate), label: `${pct(r.rate)} ${r.label}` })), { value: 'custom', label: 'Another rate (enter it)' }],
  showIf: (o: Record<string, any>) => salesRegion(o) === c,
}));
const subSelect = (code: 'US' | 'CA', id: string, def: string, custom: string): OptionSpec => ({
  id, label: SALES_TAX[code].sub!.label, kind: 'select', default: def,
  choices: [...SALES_TAX[code].sub!.list.map((s) => ({ value: s.code, label: `${s.name}: ${pct(s.rates[0].rate)}${code === 'CA' ? ` ${s.rates[0].label}` : ''}` })), { value: 'custom', label: custom }],
  showIf: (o) => salesRegion(o) === code,
});

/** The rate the options pick, with what it is called and how it splits. */
export function chosenRate(opt: Record<string, any>): { code: string; rate: number; label: string; sub?: SubRegion; custom: boolean } {
  const code = salesRegion(opt);
  const c = SALES_TAX[code];
  const custom = () => ({ code, rate: nonNeg(opt, 'rate', 'the tax rate'), label: 'Rate entered', custom: true });
  if (c.sub) {
    const v = String(opt[code === 'US' ? 'usState' : 'caProvince'] ?? '');
    if (v === 'custom') return custom();
    const s = c.sub.list.find((x) => x.code === v) ?? c.sub.list[0];
    return { code, rate: s.rates[0].rate, label: `${s.name}, ${s.rates[0].label}`, sub: s, custom: false };
  }
  const v = String(opt[`rate_${code}`] ?? c.rates[0].rate);
  if (v === 'custom') return custom();
  const hit = c.rates.find((r) => String(r.rate) === v) ?? c.rates[0];
  return { code, rate: hit.rate, label: hit.label, custom: false };
}

const isCustom = (o: Record<string, any>) => {
  const code = salesRegion(o);
  return SALES_TAX[code].sub ? String(o[code === 'US' ? 'usState' : 'caProvince']) === 'custom' : String(o[`rate_${code}`]) === 'custom';
};

export const salesTaxOptions: OptionSpec[] = [
  regionOption(SALES_TAX_REGIONS),
  ...rateSelects,
  subSelect('US', 'usState', 'CA', 'Enter the full rate, with local tax'),
  subSelect('CA', 'caProvince', 'ON', 'Another rate (enter it)'),
  { id: 'rate', label: 'Tax rate', kind: 'number', default: 20, min: 0, step: 0.5, unit: '%', showIf: isCustom },
  { id: 'supply', label: 'Supply', kind: 'select', default: 'intra', help: 'Within one state, GST is split into CGST and SGST. Between states, and on imports, it is IGST.',
    choices: [{ value: 'intra', label: 'Within the state (CGST + SGST)' }, { value: 'inter', label: 'Between states (IGST)' }, { value: 'ut', label: 'Within a union territory (CGST + UTGST)' }],
    showIf: (o) => salesRegion(o) === 'IN' },
];

/** Rows that split the tax: CGST/SGST/IGST in India, GST and PST (or the HST parts) in Canada. */
function partsRows(code: string, rate: number, tax: number, opt: Record<string, any>, sub: SubRegion | undefined, money: (n: number) => string): KvRow[] {
  if (code === 'IN') return gstSplit(tax, String(opt.supply ?? 'intra')).map((p) => ({ label: `${p.name} (${pct(opt.supply === 'inter' ? rate : rate / 2)})`, value: money(p.amount) }));
  if (sub?.parts && sub.parts.length > 1 && rate > 0) return sub.parts.map((p) => ({ label: `${p.name} (${pct(p.rate)})`, value: money((tax * p.rate) / rate) }));
  return [];
}

export function salesTaxModes(money: (n: number) => string): Mode[] {
  return [
    { id: 'vat-calculator', name: 'VAT / GST / Sales tax',
      help: {
        summary: 'Adds VAT, GST or sales tax to a price, takes it out of a price that includes it, or works back from the tax amount. The rates of India, the EU-27, the UK, Switzerland, Norway, Canada (GST, HST and provincial tax), the US states, Australia, New Zealand, Singapore and 14 more countries are built in, each with its source and the date it was checked. Adding: tax = amount × rate. Removing (reverse): price before tax = amount ÷ (1 + rate).',
        steps: [
          'Pick the region. It starts on the one you used last, or the one in your browser\'s language settings, and is remembered for next time.',
          'Pick the rate (or the state or province). Choose "Another rate" to type any rate.',
          'Set "The amount is" to Before tax to add tax, With tax to take it out (reverse calculation), or The tax to find both prices from a tax amount.',
          'For India, choose whether the supply is within one state (CGST + SGST) or between states (IGST).',
        ],
        example: { input: 'India, 18%, amount 1180 with tax, within the state', output: 'Price before tax 1,000.00\nTax included 180.00\nCGST (9%) 90.00\nSGST (9%) 90.00' },
        notes: [
          'Taking 20% off a price that includes 20% tax gives the wrong answer (96, not 100). That is why removing tax divides by 1.2 instead.',
          'US: only the state rate is built in. Counties and cities add their own sales tax, so local rates vary: choose "Enter the full rate" and type the rate for the address.',
          'Canada: provincial sales tax (PST, RST, QST) is worked out on the price before GST, and the combined rate is shown split into its parts.',
          'Brazil is simplified: its taxes stack and vary by state and product, so pick one tax at a time.',
          'The rate for a product depends on how it is classified (HSN code in India, commodity code in the EU). The built-in list is the headline rates only.',
        ],
      },
      description: 'Add or remove VAT, GST or sales tax with built-in rates for India (CGST/SGST/IGST), the EU, UK, US states, Canada and more.',
      keywords: ['gst', 'gst calculator', 'gst inclusive calculator', 'reverse gst', 'reverse vat', 'cgst', 'sgst', 'igst', 'vat calculator uk', 'add vat', 'remove vat', 'sales tax calculator', 'hst calculator', 'pst', 'qst', 'mehrwertsteuer', 'mehrwertsteuer rechner', 'mwst', 'tva', 'iva', 'btw', 'moms', 'consumption tax', 'tax', 'net', 'gross', 'inclusive', 'exclusive'],
      options: [
        { id: 'amount', label: 'Amount', kind: 'number', default: 100, min: 0 },
        { id: 'dir', label: 'The amount is', kind: 'select', default: 'net', choices: [{ value: 'net', label: 'Before tax (add tax)' }, { value: 'gross', label: 'With tax (take tax out)' }, { value: 'tax', label: 'The tax (find the prices)' }] },
        ...salesTaxOptions,
      ],
      run: ({ opt }) => {
        const code = useRegion(opt, SALES_TAX_REGIONS);
        const c = SALES_TAX[code];
        const a = nonNeg(opt, 'amount', 'the amount');
        const { rate, label, sub } = chosenRate(opt);
        const dir = (['net', 'gross', 'tax'].includes(opt.dir) ? opt.dir : 'net') as TaxDirection;
        const { net, tax, gross } = splitTax(a, rate, dir);
        const taxName = code === 'IN' ? 'GST' : c.tax.replace(/ \(.*\)$/, '');
        const head: KvRow[] = dir === 'net'
          ? [{ label: 'Price with tax', value: money(gross) }, { label: `${taxName} added`, value: money(tax) }, { label: 'Price before tax', value: money(net) }]
          : dir === 'gross'
            ? [{ label: 'Price before tax', value: money(net) }, { label: `${taxName} included`, value: money(tax) }, { label: 'Price with tax', value: money(gross) }]
            : [{ label: 'Price before tax', value: money(net) }, { label: 'Price with tax', value: money(gross) }, { label: taxName, value: money(tax) }];
        return { kind: 'kv', hero: true, rows: [...head, ...partsRows(code, rate, tax, opt, sub, money),
          { label: 'Rate', value: pct(rate), hint: `${label}, ${countryName(code)}` },
          ...(c.notes ?? []).map((n) => ({ label: 'Note', value: n })),
          ...ratesRows(c.asOf, c.sources, { code, chosen: opt.region })] };
      } },

    { id: 'tax-invoice-calculator', name: 'Invoice tax (several lines)',
      help: {
        summary: 'Works out the tax on an invoice with several lines, each with its own rate, and the summary by rate that a tax invoice needs. For India it splits each line into CGST and SGST, or IGST, as on a GST invoice.',
        steps: [
          'Write one line per item: description, quantity, unit price, tax rate, and optionally a discount in percent. Separate with commas, or paste from a spreadsheet (tabs).',
          'Leave the rate out to use the rate chosen in the options.',
          'Turn on "Prices include tax" when the unit prices already include tax.',
        ],
        example: { input: 'Laptop, 1, 50000, 18\nBooks, 10, 250, 0\nGold coin, 1, 10000, 3\n(India, within the state)', output: 'Taxable value 62,500.00\nGST 9,300.00\nInvoice total 71,800.00' },
        notes: [
          'Tax is worked out on each line and rounded to two decimals per line, which is how most invoicing software does it. Totals add up the rounded lines.',
          'Amounts are in one currency. The rate-wise summary is the table an Indian GST invoice and a VAT invoice show at the bottom.',
        ],
      },
      description: 'Tax for a multi-line invoice, with a summary by rate and CGST/SGST/IGST for India.',
      keywords: ['gst invoice', 'tax invoice', 'vat invoice', 'invoice tax', 'rate wise summary', 'cgst sgst igst invoice'],
      inputs: [{ id: 'lines', kind: 'code', label: 'Lines: description, quantity, unit price, rate %, discount %', sample: 'Laptop, 1, 50000, 18\nBooks, 10, 250, 0\nGold coin, 1, 10000, 3\nService visit, 2, 1500, 18, 10' }],
      options: [
        { id: 'inclusive', label: 'Prices include tax', kind: 'toggle', default: false },
        ...salesTaxOptions,
      ],
      run: ({ input, opt }) => {
        const src = String(input.lines ?? '');
        if (!src.trim()) throw new Idle('Enter the invoice lines');
        const code = useRegion(opt, SALES_TAX_REGIONS);
        const c = SALES_TAX[code];
        const fallback = chosenRate(opt).rate;
        const lines = parseInvoiceLines(src, fallback);
        if (!lines.length) throw new Idle('Enter the invoice lines');
        const r2 = (n: number) => Math.round(n * 100) / 100;
        const india = code === 'IN', inter = opt.supply === 'inter';
        const rows: (string | number)[][] = [];
        const byRate = new Map<number, { taxable: number; tax: number }>();
        let taxable = 0, taxTotal = 0;
        for (const l of lines) {
          const value = l.qty * l.price * (1 - l.discount / 100);
          const s = splitTax(value, l.rate, opt.inclusive ? 'gross' : 'net');
          const t = r2(s.tax), net = r2(s.net);
          taxable += net; taxTotal += t;
          const b = byRate.get(l.rate) ?? { taxable: 0, tax: 0 };
          b.taxable += net; b.tax += t; byRate.set(l.rate, b);
          const split = india ? (inter ? [0, 0, t] : [r2(t / 2), r2(t - r2(t / 2)), 0]) : [t];
          rows.push([l.description, sig(l.qty, 8), money(l.price), l.discount ? pct(l.discount) : '', money(net), pct(l.rate), ...split.map(money), money(net + t)]);
        }
        const taxName = india ? 'GST' : c.tax.replace(/ \(.*\)$/, '');
        const taxCols = india ? ['CGST', opt.supply === 'ut' ? 'UTGST' : 'SGST', 'IGST'] : [taxName];
        const summary = [...byRate].sort((a, b) => a[0] - b[0]).map(([rate, v]) => [pct(rate), money(v.taxable),
          ...(india ? (inter ? [money(0), money(0), money(v.tax)] : [money(r2(v.tax / 2)), money(v.tax - r2(v.tax / 2)), money(0)]) : [money(v.tax)]), money(v.taxable + v.tax)]);
        return { kind: 'multi', parts: [
          { title: 'Totals', output: { kind: 'kv', hero: true, rows: [
            { label: 'Invoice total', value: money(taxable + taxTotal) }, { label: 'Taxable value', value: money(taxable) }, { label: taxName, value: money(taxTotal) },
            ...(india ? gstSplit(taxTotal, String(opt.supply ?? 'intra')).map((p) => ({ label: p.name, value: money(p.amount) })) : []),
            { label: 'Lines', value: String(lines.length) },
            ...ratesRows(c.asOf, c.sources, { code, chosen: opt.region })] } },
          { title: 'Lines', output: { kind: 'table', columns: ['Description', 'Qty', 'Unit price', 'Discount', 'Taxable value', 'Rate', ...taxCols, 'Total'], rows, filename: 'invoice-lines.csv' } },
          { title: 'Summary by rate', output: { kind: 'table', columns: ['Rate', 'Taxable value', ...taxCols, 'Total'], rows: summary, filename: 'tax-summary.csv' } },
        ] };
      } },
  ];
}
