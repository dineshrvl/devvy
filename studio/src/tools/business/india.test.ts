import { describe, expect, it } from 'vitest';
import payroll from './payroll';
import tds from './tds';
import { tdsOn, tdsRate } from './_tdsRun';
import { withDefaults } from '~/core/runner';
import type { Output, Tool } from '~/core/types';
import { ESI, indiaTax, PF, professionalTax, professionalTaxYear, TDS } from '~/tools/_shared/regions/india';
import { ctcBreakup, fullFinal, gratuityIndia, gratuityUae, hraExemption, indiaInput, proRata } from '~/tools/_shared/regions/payroll-in';

const run = (tool: Tool, id: string, opt: Record<string, unknown> = {}) => {
  const m = tool.modes!.find((x) => x.id === id)!;
  return m.run({ input: {}, files: {}, opt: { ...withDefaults(m), ...opt }, api: {} as any, signal: new AbortController().signal }) as Output;
};
const kvRows = (o: Output) => (o.kind === 'kv' ? o.rows : o.kind === 'multi' && o.parts[0].output.kind === 'kv' ? o.parts[0].output.rows : []);
const row = (o: Output, label: string) => kvRows(o).find((r) => r.label === label)?.value;

describe('India income tax (incometax.gov.in slab table, AY 2026-27)', () => {
  it('matches the official slab amounts', async () => {
    // New regime: 12-16 lakh is 60,000 + 15% above 12 lakh, so 16 lakh of taxable income is 1,20,000 before cess.
    expect(indiaTax(1675000, 'new').slab).toBe(120000);
    expect(indiaTax(1675000, 'new').total).toBeCloseTo(124800, 6);
    // Old regime: 5-10 lakh is 12,500 + 20% above 5 lakh, so 10 lakh is 1,12,500.
    expect(indiaTax(1050000, 'old').slab).toBe(112500);
    // Section 87A: no tax up to a taxable income of 12 lakh (new) and 5 lakh (old).
    expect(indiaTax(1275000, 'new').total).toBe(0);
    expect(indiaTax(550000, 'old').total).toBe(0);
  });
});

describe('PF, ESI and professional tax', () => {
  it('uses the official contribution rates and ceilings', async () => {
    expect(PF.ceiling * PF.employeeRate).toBe(3000); // 12% of the 25,000 ceiling
    expect(PF.previousCeiling * PF.employeeRate).toBe(1800);
    // ESIC: 0.75% and 3.25% of wages up to 21,000.
    expect(20000 * ESI.employeeRate).toBe(150);
    expect(20000 * ESI.employerRate).toBe(650);
  });
  it('applies state slabs, including February in Maharashtra and Karnataka', async () => {
    expect(professionalTax('MH', 50000, 1)).toBe(200);
    expect(professionalTax('MH', 50000, 2)).toBe(300);
    expect(professionalTaxYear('MH', 50000)).toBe(2500);
    expect(professionalTax('MH', 9000)).toBe(175);
    expect(professionalTax('MH', 20000, 1, true)).toBe(0);
    expect(professionalTaxYear('KA', 30000)).toBe(2500);
    expect(professionalTax('KA', 24000)).toBe(0);
    expect(professionalTaxYear('MP', 50000)).toBe(2500);
    expect(professionalTax('none', 50000)).toBe(0);
  });
});

describe('CTC breakup', () => {
  it('splits 12 lakh CTC into gross, deductions and in-hand pay', async () => {
    const b = ctcBreakup(indiaInput({ in_ctc: 1200000 }));
    expect(b.basic).toBe(50000);
    expect(b.employerPf).toBe(3000);
    expect(b.gratuity).toBeCloseTo((50000 * 15) / 26 / 12, 6);
    expect(b.gross).toBeCloseTo(100000 - 3000 - b.gratuity, 6);
    expect(b.tax.total).toBe(0);
    expect(b.inHand).toBeCloseTo(b.gross - 3000 - 2500 / 12, 6);
    expect(b.eps).toBeCloseTo(1249.5, 6);
  });
  it('covers ESI for low pay and takes PF on the old 15,000 ceiling when asked', async () => {
    const b = ctcBreakup(indiaInput({ in_ctc: 240000, in_pfceiling: '15000', in_gratuity: false, in_pt: 'none' }));
    expect(b.esiCovered).toBe(true);
    expect(b.employeePf).toBe(1200); // 12% of a 10,000 basic, under the ceiling
    expect(b.employeeEsi).toBeCloseTo(b.gross * 0.0075, 6);
    expect(b.gross + b.employerEsi + b.employerPf).toBeCloseTo(20000, 6);
  });
  it('gives the old regime an HRA exemption and compares regimes', async () => {
    const b = ctcBreakup(indiaInput({ in_ctc: 2400000, in_regime: 'old', in_rent: 40000, in_80c: 100000 }));
    expect(b.hraEx!.exempt).toBeGreaterThan(0);
    expect(b.c80).toBe(136000); // employee PF 36,000 + 1,00,000, under the 1.5 lakh cap
    expect(b.otherRegime.total).toBeGreaterThan(0);
  });
  it('explains an impossible split', async () => {
    expect(() => ctcBreakup(indiaInput({ in_ctc: 600000, in_basic: 90, in_hra: 50 }))).toThrow(/Lower the basic/);
  });
  it('shows the take-home screen for India', async () => {
    const out = await run(payroll, 'take-home-pay', { region: 'IN' });
    expect(out.kind).toBe('multi');
    expect(row(out, 'Take-home pay per month')).toBe('₹91,388');
  });
});

describe('gratuity, HRA, full and final, pro rata', () => {
  it('follows the 15/26 rule with the six-month rounding and the 20 lakh cap', async () => {
    // 15 × 60,000 × 20 / 26 = 6,92,307.69 (20 years 3 months: 3 months are not counted).
    expect(gratuityIndia({ wage: 60000, years: 20, months: 3, covered: true, fixedTerm: false, reason: 'leaving' }).amount).toBeCloseTo(692307.69, 2);
    expect(gratuityIndia({ wage: 60000, years: 20, months: 7, covered: true, fixedTerm: false, reason: 'leaving' }).years).toBe(21);
    expect(gratuityIndia({ wage: 300000, years: 30, months: 0, covered: true, fixedTerm: false, reason: 'leaving' }).amount).toBe(2000000);
    expect(gratuityIndia({ wage: 60000, years: 4, months: 11, covered: true, fixedTerm: false, reason: 'leaving' }).eligible).toBe(false);
    expect(gratuityIndia({ wage: 60000, years: 1, months: 6, covered: true, fixedTerm: true, reason: 'leaving' }).amount).toBeCloseTo((15 * 60000 * 1.5) / 26, 6);
    expect(gratuityIndia({ wage: 60000, years: 10, months: 0, covered: false, fixedTerm: false, reason: 'leaving' }).amount).toBe(300000);
  });
  it('pays UAE end-of-service at 21 then 30 days a year, capped at two years', async () => {
    const r = gratuityUae(10000, 7);
    expect(r.first).toBeCloseTo(35000, 6);
    expect(r.after).toBeCloseTo(20000, 6);
    expect(gratuityUae(10000, 0.9).eligible).toBe(false);
    expect(gratuityUae(10000, 40).amount).toBe(240000);
    expect(row(await run(payroll, 'gratuity-calculator', { region: 'AE', wage: 10000, years: 7, months: 0 }), 'End-of-service gratuity')).toBe('AED 55,000.00');
  });
  it('takes the least of the three HRA limits', async () => {
    const r = hraExemption({ basic: 600000, hra: 240000, rent: 300000, metro: true });
    expect(r.limits).toEqual({ received: 240000, rentLessTenth: 240000, share: 300000 });
    expect(r.exempt).toBe(240000);
    expect(hraExemption({ basic: 600000, hra: 300000, rent: 200000, metro: false }).exempt).toBe(140000);
  });
  it('builds a full and final settlement', async () => {
    const r = fullFinal({ monthlyGross: 80000, monthDays: 30, daysWorked: 15, leaveDays: 12, leaveBasis: 40000, leaveDivisor: 26, noticeShortDays: 0, noticeBasis: 80000, noticeDivisor: 30, noticePaidByEmployer: false, gratuity: 150000, bonus: 0, reimbursements: 0, recoveries: 0, tds: 0 });
    expect(r.net).toBeCloseTo(208461.54, 2);
    expect(proRata(60000, 30, 19).pay).toBe(38000);
  });
});

describe('TDS', () => {
  const s = (id: string) => TDS.find((r) => r.id === id)!;
  it('checks the thresholds and rates', async () => {
    expect(tdsOn(s('194C'), 40000, 0, false, true)).toMatchObject({ applies: true, rate: 2, tds: 800 });
    expect(tdsOn(s('194C'), 20000, 0, true, true).applies).toBe(false);
    expect(tdsOn(s('194C'), 20000, 90000, true, true)).toMatchObject({ applies: true, tds: 200 });
    expect(tdsOn(s('194J-prof'), 60000, 0, true, true).tds).toBe(6000);
    expect(tdsOn(s('194J-tech'), 60000, 0, true, true).tds).toBe(1200);
    expect(tdsOn(s('194I-lb'), 60000, 0, true, true).tds).toBe(6000);
    expect(tdsOn(s('194I-lb'), 50000, 0, true, true).applies).toBe(false);
    expect(tdsOn(s('194H'), 25000, 0, true, true).tds).toBe(500);
    // 194Q: only the part above 50 lakh.
    expect(tdsOn(s('194Q'), 2000000, 4000000, false, true)).toMatchObject({ base: 1000000, tds: 1000 });
  });
  it('uses the higher no-PAN rate', async () => {
    expect(tdsRate(s('194C'), false, false)).toBe(20);
    expect(tdsRate(s('194Q'), false, false)).toBe(5);
    expect(tdsRate(s('194B'), true, false)).toBe(30);
  });
  it('spreads salary TDS over the months left', async () => {
    const out = await run(tds, 'tds-calculator', { section: '192', salary: 1675000, months: 12 });
    expect(row(out, 'TDS per month')).toBe('₹10,400');
  });
});
