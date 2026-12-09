import { defineTool } from '~/core/types';

export interface GrantInput {
  salaries: number; fringePct: number; travel: number; equipment: number; supplies: number; services: number; other: number;
  participant: number; rental: number; tuition: number; patientCare: number; excluded: number; subawards: number[];
  base: 'mtdc' | 'tdc' | 'sw' | 'swf' | 'horizon'; ratePct: number; subawardCap: number;
}

export const PRESETS: Record<string, { base: GrantInput['base']; rate: number; label: string }> = {
  'us-de-minimis': { base: 'mtdc', rate: 15, label: 'US federal de minimis: 15% of MTDC (2 CFR 200)' },
  'us-negotiated': { base: 'mtdc', rate: 50, label: 'US negotiated rate on MTDC (enter your rate)' },
  horizon: { base: 'horizon', rate: 25, label: 'Horizon Europe: 25% flat rate' },
  custom: { base: 'tdc', rate: 10, label: 'Other funder (choose the base and rate)' },
};

export default defineTool({
  id: 'grant-budget', name: 'Grant Budget', category: 'business', icon: 'HandCoins',
  description: 'Grant budget with direct costs, fringe and indirect costs on the right base: US federal MTDC with the 15% de minimis rate (2 CFR 200), a negotiated rate, Horizon Europe 25%, or any funder\'s base and rate.',
  keywords: ['grant budget', 'indirect cost rate', 'f&a', 'facilities and administrative', 'overhead rate', 'mtdc', 'de minimis rate', 'nonprofit budget', 'research budget', 'sponsored research'],
  modes: [
    { id: 'grant-budget', name: 'Grant Budget',
      keywords: ['indirect cost calculator', 'mtdc calculator', 'modified total direct costs', '2 cfr 200', 'uniform guidance', 'de minimis 15%', 'horizon europe budget'],
      help: {
        summary: 'Adds up a grant budget and works out the indirect (overhead, F&A) costs on the base the funder uses. For US federal awards the base is usually modified total direct costs (MTDC), which leaves out equipment, rent, tuition, participant support, patient care and each subaward above $50,000.',
        steps: ['Pick the funder rule. It sets the base and the usual rate; change the rate to your negotiated one.', 'Enter the direct costs by category, and each subaward or subcontract on its own line.', 'Read the total, the base and the indirect costs; the table lists every line for the budget justification.'],
        example: { input: 'US de minimis 15%: salaries 100,000, fringe 30%, travel 5,000, equipment 20,000, supplies 8,000, participant support 10,000, subawards 80,000 and 30,000', output: 'Direct 283,000 · MTDC 223,000 · indirect 33,450 · total 316,450', note: 'MTDC = 100,000 + 30,000 + 5,000 + 8,000 + 50,000 + 30,000; equipment, participant support and 30,000 of the first subaward are left out.' },
        notes: [
          'The 15% de minimis rate is for organisations without a negotiated rate, for US federal awards made on or after 1 October 2024 (10% before). Agencies and pass-through entities can set their own terms: follow the notice of award.',
          'Equipment here means items of $10,000 or more per unit (2 CFR 200.1); cheaper items are supplies.',
          'Amounts have no currency. One budget period; repeat for each year with that year\'s figures.',
        ] },
      options: [
        { id: 'preset', label: 'Funder rule', kind: 'select', default: 'us-de-minimis', choices: Object.entries(PRESETS).map(([value, p]) => ({ value, label: p.label })) },
        { id: 'base', label: 'Indirect cost base', kind: 'select', default: 'tdc', showIf: (o) => o.preset === 'custom', choices: [
          { value: 'tdc', label: 'Total direct costs (TDC)' }, { value: 'mtdc', label: 'Modified total direct costs (MTDC)' }, { value: 'sw', label: 'Salaries and wages' }, { value: 'swf', label: 'Salaries, wages and fringe' }, { value: 'horizon', label: 'Direct costs less subcontracts' }] },
        { id: 'rate', label: 'Indirect cost rate', kind: 'number', default: 15, min: 0, max: 100, step: 0.1, unit: '%', help: 'Set by the rule; enter your negotiated rate for a negotiated or other funder rule.', showIf: (o) => o.preset !== 'us-de-minimis' && o.preset !== 'horizon' },
        { id: 'salaries', label: 'Salaries and wages', kind: 'number', default: 100000, min: 0 },
        { id: 'fringePct', label: 'Fringe benefits', kind: 'number', default: 30, min: 0, unit: '% of salaries' },
        { id: 'travel', label: 'Travel', kind: 'number', default: 5000, min: 0 },
        { id: 'equipment', label: 'Equipment', kind: 'number', default: 20000, min: 0, help: 'Items of $10,000 or more each, for US federal awards.' },
        { id: 'supplies', label: 'Materials and supplies', kind: 'number', default: 8000, min: 0 },
        { id: 'services', label: 'Services (consultants, publication, testing)', kind: 'number', default: 0, min: 0 },
        { id: 'other', label: 'Other direct costs in the base', kind: 'number', default: 0, min: 0 },
        { id: 'participant', label: 'Participant support costs', kind: 'number', default: 10000, min: 0, help: 'Stipends, travel and fees for participants (not staff) at conferences or trainings.' },
        { id: 'rental', label: 'Rental costs', kind: 'number', default: 0, min: 0 },
        { id: 'tuition', label: 'Tuition remission, scholarships and fellowships', kind: 'number', default: 0, min: 0 },
        { id: 'patientCare', label: 'Patient care', kind: 'number', default: 0, min: 0 },
        { id: 'excluded', label: 'Other costs outside the base', kind: 'number', default: 0, min: 0, help: 'For example financial support to third parties under Horizon Europe.' },
        { id: 'subawards', label: 'Subawards and subcontracts, one per line', kind: 'text', multiline: true, default: 'University partner, 80000\nField survey contractor, 30000', help: 'A name and an amount, or just the amount.' },
        { id: 'cap', label: 'Subaward amount counted in MTDC', kind: 'number', default: 50000, min: 0, help: 'The first $50,000 of each subaward under 2 CFR 200 (2024 revision); $25,000 before.', showIf: (o) => (PRESETS[o.preset]?.base ?? o.base) === 'mtdc' || (o.preset === 'custom' && o.base === 'mtdc') },
      ],
      run: async (ctx) => (await import('./_grantBudgetRun')).runGrantBudget(ctx) },
  ],
});
