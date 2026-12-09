/** Australia take-home pay, 2026-27 income year: resident tax rates, low income tax offset, Medicare levy, super guarantee. */
import { bandTax, type PayLine, type PayrollEngine } from './payroll';
import type { Source } from './index';

export const AU_AS_OF = '2026-12-09';
/** Resident rates for 1 July 2026 to 30 June 2027 (the 16% rate cut to 15%). */
export const AU_BANDS: [number, number][] = [[18200, 0], [45000, 0.15], [135000, 0.30], [190000, 0.37], [Infinity, 0.45]];
export const MEDICARE_LEVY = 0.02;
export const SUPER_GUARANTEE = 0.12;
export const AU_SOURCES: Source[] = [
  { label: 'Australian Government Budget: new tax cuts for every Australian taxpayer (16% rate cut to 15% from 1 July 2026)', url: 'https://budget.gov.au/content/factsheets/download/factsheet-new-tax-cuts.docx', checked: 'official', note: 'ato.gov.au refused automated access, so the ATO table was not read; the bands match the Budget factsheet and secondary tables ($4,020 at $45,000; $31,020 at $135,000; $51,370 at $190,000)' },
  { label: 'ATO: low income tax offset (up to $700, phased out at $66,667)', url: 'https://www.ato.gov.au/individuals-and-families/income-deductions-offsets-and-records/tax-offsets/low-income-tax-offset', checked: 'secondary', note: 'The $66,667 limit appears in ATO search snippets; $700, $37,500 and $45,000 from secondary sources' },
  { label: 'ATO: Medicare levy (2% of taxable income)', url: 'https://www.ato.gov.au/individuals-and-families/medicare-and-private-health-insurance/medicare-levy', checked: 'secondary', note: 'The low-income reduction and the Medicare levy surcharge are not modelled' },
  { label: 'ATO: super guarantee rate 12% from 1 July 2025', url: 'https://www.ato.gov.au/businesses-and-organisations/super-for-employers/paying-super-contributions/how-much-super-to-pay', checked: 'secondary' },
];

export const auIncomeTax = (taxable: number) => bandTax(Math.max(0, taxable), AU_BANDS);
export function lito(taxable: number): number {
  if (taxable <= 37500) return 700;
  if (taxable <= 45000) return 700 - (taxable - 37500) * 0.05;
  return Math.max(0, 325 - (taxable - 45000) * 0.015);
}

export const AUSTRALIA_ENGINE: PayrollEngine = {
  code: 'AU', asOf: AU_AS_OF, sources: AU_SOURCES,
  covers: 'Resident income tax for 2026-27, low income tax offset, Medicare levy and the employer\'s super guarantee',
  terms: ['pay calculator australia', 'australian tax calculator', 'take home pay australia', 'salary after tax australia', 'payg withholding', 'super calculator', 'medicare levy'],
  options: [
    { id: 'au_salary', label: 'Salary per year', kind: 'number', default: 80000, min: 0, unit: 'A$' },
    { id: 'au_package', label: 'The salary includes super (total package)', kind: 'toggle', default: false },
    { id: 'au_ss', label: 'Salary sacrifice into super per year', kind: 'number', default: 0, min: 0, unit: 'A$', help: 'Taxed at 15% in the fund instead of your marginal rate; concessional contributions are capped at $30,000 a year including the employer\'s.' },
  ],
  compute(o) {
    const input = Number(o.au_salary) || 0;
    if (!(input > 0)) throw new Error('Enter a salary above zero.');
    const salary = o.au_package ? input / (1 + SUPER_GUARANTEE) : input;
    const sacrifice = Math.min(Number(o.au_ss) || 0, salary);
    const taxable = salary - sacrifice;
    const gross = auIncomeTax(taxable);
    const offset = Math.min(gross, lito(taxable));
    const medicare = taxable * MEDICARE_LEVY;
    const sg = salary * SUPER_GUARANTEE;
    const lines: PayLine[] = [
      { label: 'Salary', yearly: salary, kind: 'gross', hint: o.au_package ? `A package of $${Math.round(input).toLocaleString('en-AU')} less 12% super` : undefined },
      ...(sacrifice ? [{ label: 'Salary sacrifice to super', yearly: sacrifice, kind: 'employee' as const, hint: 'Before tax' }] : []),
      { label: 'Income tax (resident rates 2026-27)', yearly: gross - offset, kind: 'tax', hint: offset ? `After a low income tax offset of $${Math.round(offset).toLocaleString('en-AU')}` : `Taxable income $${Math.round(taxable).toLocaleString('en-AU')}` },
      { label: 'Medicare levy (2%)', yearly: medicare, kind: 'tax' },
      { label: 'Super guarantee (12%), paid by the employer into your fund', yearly: sg, kind: 'employer' },
    ];
    return {
      gross: salary, net: taxable - (gross - offset) - medicare, lines,
      notes: [
        'Full-year tax resident with the tax-free threshold claimed. Payroll withholding (PAYG) uses ATO tax tables that round per pay; the year\'s tax is settled in your return.',
        'Not included: HELP and other study loan repayments, the Medicare levy low-income reduction and surcharge, private health rebates and other offsets.',
        'Super guarantee is on ordinary time earnings, up to the maximum contribution base each quarter.',
        'An estimate, not tax advice.',
      ],
    };
  },
};
