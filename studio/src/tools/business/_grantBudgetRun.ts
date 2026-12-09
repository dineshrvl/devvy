// Run functions of grant-budget.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { type KvRow, type Output, type RunContext } from '~/core/types';
import { ratesRows, type Source } from '~/tools/_shared/regions';
import { formatNumber } from '~/tools/utilities/_format';
import { num } from '~/tools/_shared/files';
import { PRESETS, type GrantInput } from './grant-budget';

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

export function runGrantBudget({ opt }: RunContext): Output | Promise<Output> {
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
}
