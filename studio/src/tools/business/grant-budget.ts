import { defineTool, type KvRow } from '~/core/types';
import { ratesRows, type Source } from '~/tools/_shared/regions';
import { formatNumber } from '~/tools/utilities/_format';
import { num } from '~/tools/_shared/files';

const money = (n: number) => formatNumber(n, 2, 'intl');
export const GRANT_AS_OF = '2026-12-09';

export const GRANT_SOURCES: Record<string, Source[]> = {
  'us-de-minimis': [
    { label: '2 CFR 200.414(f): de minimis indirect cost rate', url: 'https://www.ecfr.gov/current/title-2/subtitle-A/chapter-II/part-200/subpart-E/subject-group-ECFRd93f2a98b1f6455/section-200.414', checked: 'secondary',
      note: 'Up to 15% of MTDC for recipients without a negotiated rate, for awards made on or after 1 October 2024 (was 10%). Read on agency and university summaries; eCFR blocked automated reading. Some agencies have since changed their own policy (one report says NIH returned to 10% in April 2026): check your award terms' },
    { label: '2 CFR 200.1: definition of Modified Total Direct Cost (MTDC)', url: 'https://www.law.cornell.edu/cfr/text/2/200.1', checked: 'secondary',
      note: 'Read on Cornell LII\'s copy of the eCFR. MTDC: salaries and wages, fringe benefits, materials and supplies, services, travel and the first $50,000 of each subaward. Excludes equipment (items of $10,000 or more), capital expenditures, patient care, rental costs, tuition remission, scholarships and fellowships, participant support costs and each subaward above $50,000' },
  ],
  horizon: [
    { label: 'FFG: indirect costs in Horizon Europe', url: 'https://www.ffg.at/en/europe/heu/legal-financial/theme_indirect-costs', checked: 'secondary',
      note: 'A flat 25% of eligible direct costs, excluding subcontracting and financial support to third parties. Confirm against the Model Grant Agreement for your call' },
  ],
};

export interface GrantInput {
  salaries: number; fringePct: number; travel: number; equipment: number; supplies: number; services: number; other: number;
  participant: number; rental: number; tuition: number; patientCare: number; excluded: number; subawards: number[];
  base: 'mtdc' | 'tdc' | 'sw' | 'swf' | 'horizon'; ratePct: number; subawardCap: number;
}
export function grantBudget(g: GrantInput) {
  const fringe = (g.salaries * g.fringePct) / 100;
  const subTotal = g.subawards.reduce((a, b) => a + b, 0);
  const direct = g.salaries + fringe + g.travel + g.equipment + g.supplies + g.services + g.other + g.participant + g.rental + g.tuition + g.patientCare + g.excluded + subTotal;
  let base: number, why: string;
  switch (g.base) {
    case 'mtdc': {
      const subIn = g.subawards.reduce((a, s) => a + Math.min(s, g.subawardCap), 0);
      base = g.salaries + fringe + g.travel + g.supplies + g.services + g.other + subIn;
      why = `Salaries, fringe, travel, supplies, services, other and the first ${money(g.subawardCap)} of each subaward`;
      break;
    }
    case 'tdc': base = direct; why = 'All direct costs'; break;
    case 'sw': base = g.salaries; why = 'Salaries and wages only'; break;
    case 'swf': base = g.salaries + fringe; why = 'Salaries, wages and fringe benefits'; break;
    case 'horizon': base = direct - subTotal - g.excluded; why = 'All direct costs except subcontracts and costs marked as outside the base'; break;
  }
  const indirect = (base * g.ratePct) / 100;
  return { fringe, subTotal, direct, base, why, indirect, total: direct + indirect, effective: direct > 0 ? (indirect / direct) * 100 : 0 };
}

const PRESETS: Record<string, { base: GrantInput['base']; rate: number; label: string }> = {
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
      run: ({ opt }) => {
        const preset = PRESETS[opt.preset] ?? PRESETS['us-de-minimis'];
        const base = opt.preset === 'custom' ? ((['tdc', 'mtdc', 'sw', 'swf', 'horizon'].includes(opt.base) ? opt.base : 'tdc') as GrantInput['base']) : preset.base;
        const rate = opt.preset === 'us-de-minimis' || opt.preset === 'horizon' ? preset.rate : num(opt.rate, 'the rate');
        const subs = String(opt.subawards ?? '').split(/\r?\n/).filter((l) => l.trim()).map((l, i) => {
          const m = /(-?[\d,.]+)\s*$/.exec(l.trim());
          const amount = m ? Number(m[1].replace(/,/g, '')) : NaN;
          if (!isFinite(amount) || amount < 0) throw new Error(`Subaward line ${i + 1}: end the line with the amount.`);
          return { name: l.trim().slice(0, m!.index).replace(/[,;:\s]+$/, '') || `Subaward ${i + 1}`, amount };
        });
        const g: GrantInput = {
          salaries: num(opt.salaries, 'salaries'), fringePct: num(opt.fringePct, 'the fringe rate'), travel: num(opt.travel, 'travel'), equipment: num(opt.equipment, 'equipment'),
          supplies: num(opt.supplies, 'supplies'), services: num(opt.services, 'services'), other: num(opt.other, 'other costs'), participant: num(opt.participant, 'participant support'),
          rental: num(opt.rental, 'rental costs'), tuition: num(opt.tuition, 'tuition'), patientCare: num(opt.patientCare, 'patient care'), excluded: num(opt.excluded, 'excluded costs'),
          subawards: subs.map((s) => s.amount), base, ratePct: rate, subawardCap: num(opt.cap ?? 50000, 'the subaward cap'),
        };
        const r = grantBudget(g);
        const inBase = (k: string) => {
          if (base === 'tdc') return 'Yes';
          if (base === 'sw') return k === 'salaries' ? 'Yes' : 'No';
          if (base === 'swf') return k === 'salaries' || k === 'fringe' ? 'Yes' : 'No';
          if (base === 'horizon') return k === 'sub' || k === 'excluded' ? 'No' : 'Yes';
          return ['salaries', 'fringe', 'travel', 'supplies', 'services', 'other'].includes(k) ? 'Yes' : 'No';
        };
        const line = (label: string, amount: number, k: string): (string | number)[] => [label, money(amount), inBase(k)];
        const rows: (string | number)[][] = [
          line('Salaries and wages', g.salaries, 'salaries'), line(`Fringe benefits (${g.fringePct}%)`, r.fringe, 'fringe'), line('Travel', g.travel, 'travel'),
          line('Equipment', g.equipment, 'equipment'), line('Materials and supplies', g.supplies, 'supplies'), line('Services', g.services, 'services'), line('Other direct costs', g.other, 'other'),
          line('Participant support', g.participant, 'participant'), line('Rental costs', g.rental, 'rental'), line('Tuition, scholarships, fellowships', g.tuition, 'tuition'),
          line('Patient care', g.patientCare, 'patient'), line('Other costs outside the base', g.excluded, 'excluded'),
          ...subs.map((s) => [s.name, money(s.amount), base === 'mtdc' ? (s.amount > g.subawardCap ? `First ${money(g.subawardCap)}` : 'Yes') : inBase('sub')]),
          ['Total direct costs', money(r.direct), ''], [`Indirect costs (${rate}% of ${money(r.base)})`, money(r.indirect), ''], ['Total budget', money(r.total), ''],
        ].filter((x) => x[1] !== money(0) || String(x[0]).startsWith('Total'));
        const summary: KvRow[] = [
          { label: 'Total budget', value: money(r.total) },
          { label: 'Indirect costs', value: money(r.indirect), hint: `${rate}% of the base; ${formatNumber(r.effective, 2, 'plain')}% of direct costs` },
          { label: 'Indirect cost base', value: money(r.base), hint: r.why },
          { label: 'Total direct costs', value: money(r.direct) },
          { label: 'Rule', value: opt.preset === 'custom' ? 'Other funder' : preset.label },
        ];
        const sources = GRANT_SOURCES[opt.preset] ?? (base === 'mtdc' ? GRANT_SOURCES['us-de-minimis'] : []);
        return { kind: 'multi', parts: [
          { title: 'Budget', output: { kind: 'kv', hero: true, rows: summary } },
          { title: 'Lines', output: { kind: 'table', columns: ['Line', 'Amount', 'In the indirect cost base'], rows, filename: 'grant-budget.csv' } },
          ...(sources.length ? [{ title: 'Sources', output: { kind: 'kv' as const, rows: ratesRows(GRANT_AS_OF, sources) } }] : []),
        ] };
      } },
  ],
});
