import { defineTool } from '~/core/types';
import { TDS } from '~/tools/_shared/regions/india';

export const SECTION_CHOICES = [{ value: '192', label: '192 Salary (392 in the 2025 Act)' }, ...TDS.map((r) => ({ value: r.id, label: `${r.section} ${r.what}` }))];

export default defineTool({
  id: 'tds-india', name: 'TDS Calculator (India)', category: 'business', icon: 'Landmark',
  description: 'Tax deducted at source in India by section (194C, 194J, 194H, 194I, 194Q, 192 salary and more): threshold check, rate with or without PAN, and the rate chart for tax year 2026-27.',
  keywords: ['tds', 'india', 'tax deducted at source', 'section 393'],
  modes: [
    { id: 'tds-calculator', name: 'TDS on a payment', description: 'TDS on one payment by section, with the threshold check and the no-PAN rate.',
      keywords: ['tds calculator', '194c', '194j', '194h', '194i', '194q', '194a', '192', 'tds on salary', 'tds on rent', 'tds on contractor', 'tds without pan', '206aa'],
      help: {
        summary: 'Works out the tax to deduct at source on a payment in India: whether the threshold is crossed, the rate for the payee type, and the higher rate when the payee has no valid PAN. For salary (section 192) it spreads the year\'s income tax over the remaining months.',
        steps: ['Pick the section (the old 1961 Act number, which is still how people refer to them; the 2025 Act reference is shown).', 'Enter this payment and what you have already paid the same payee this financial year.', 'Say whether the payee is an individual or HUF, and whether they gave a valid PAN.'],
        example: { input: '194C, payment 40,000 to a company, nothing paid before, PAN given', output: 'TDS 800 (2% of 40,000; the payment is above 30,000)' },
        notes: [
          'From 1 April 2026 TDS is in section 393 of the Income-tax Act, 2025 (salary in section 392). The CBDT says the rates and thresholds were carried over unchanged.',
          'Without a valid PAN, TDS is the higher of the normal rate and 20% (5% for 194Q and 194O).',
          'For 194C, once payments in the year pass 1 lakh, TDS is due on the earlier payments too if none was deducted. The result covers this payment; add the earlier ones yourself.',
          'Lower or nil deduction certificates, DTAA rates for non-residents, and the higher rate for non-filers are not covered.',
        ],
      },
      options: [
        { id: 'section', label: 'Section', kind: 'select', default: '194C', choices: SECTION_CHOICES },
        { id: 'amount', label: 'This payment', kind: 'number', default: 40000, min: 0, unit: '₹', showIf: (o) => o.section !== '192', help: 'For rent, the rent for the month.' },
        { id: 'before', label: 'Already paid to this payee this year', kind: 'number', default: 0, min: 0, unit: '₹', showIf: (o) => o.section !== '192' && !['194I-pm', '194I-lb', '194IB', '194IA'].includes(o.section) },
        { id: 'payee', label: 'Payee', kind: 'select', default: 'other', choices: [{ value: 'individual', label: 'Individual or HUF' }, { value: 'other', label: 'Company, firm or other' }], showIf: (o) => o.section !== '192' },
        { id: 'pan', label: 'Payee gave a valid PAN', kind: 'toggle', default: true },
        { id: 'salary', label: 'Estimated salary for the year', kind: 'number', default: 1800000, min: 0, unit: '₹/yr', showIf: (o) => o.section === '192' },
        { id: 'regime', label: 'Regime', kind: 'select', default: 'new', choices: [{ value: 'new', label: 'New regime' }, { value: 'old', label: 'Old regime' }], showIf: (o) => o.section === '192' },
        { id: 'deductions', label: 'Declared deductions (old regime)', kind: 'number', default: 0, min: 0, unit: '₹/yr', showIf: (o) => o.section === '192' && o.regime === 'old' },
        { id: 'deducted', label: 'TDS already deducted this year', kind: 'number', default: 0, min: 0, unit: '₹', showIf: (o) => o.section === '192' },
        { id: 'months', label: 'Months left in the year, this one included', kind: 'number', default: 12, min: 1, max: 12, step: 1, showIf: (o) => o.section === '192' },
      ],
      run: async (ctx) => (await import('./_tdsRun')).runTdsCalculator(ctx) },
    { id: 'tds-rate-chart', name: 'TDS rate chart', description: 'TDS sections, thresholds and rates for tax year 2026-27.',
      keywords: ['tds rate chart', 'tds rates 2026-27', 'tds chart', 'section 393 table'],
      help: { summary: 'The common TDS sections with their 2025 Act reference, threshold and rates for individuals and others, as built into the calculator, and how each figure was checked.', notes: ['Rates as of 9 December 2026. Re-check after each Union Budget.'] },
      run: async (ctx) => (await import('./_tdsRun')).runTdsRateChart(ctx) },
  ],
});
