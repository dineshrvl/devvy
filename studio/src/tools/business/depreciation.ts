import { defineTool } from '~/core/types';
import { COMPANIES_ACT_LIVES, COMPANIES_ACT_RESIDUAL, INDIA_IT_BLOCKS, MACRS_CLASSES } from '~/tools/_shared/regions/depreciation';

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
      run: async (ctx) => (await import('./_depreciationRun')).runDepreciationSchedule(ctx) },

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
      run: async (ctx) => (await import('./_depreciationRun')).runMacrsDepreciation(ctx) },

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
      run: async (ctx) => (await import('./_depreciationRun')).runIndiaDepreciation(ctx) },
  ],
});
