import { describe, expect, it } from 'vitest';
import type { Output, Tool } from '~/core/types';
import { withDefaults } from '~/core/runner';
import property from './property';
import { affordability, bricks, concrete, loanForPayment, paintLitres, rentalDeal, sellerNet, tiles } from './_propertyRun';
import { delhiDuty, nswDuty, sdlt, vicDuty, AFFORD_PRESETS } from '~/tools/_shared/regions/property';

const run = async (tool: Tool, id: string, opt: Record<string, unknown> = {}, input: Record<string, string> = {}) => {
  const mode = tool.modes!.find((m) => m.id === id)!;
  return mode.run({ input, files: {}, opt: { ...withDefaults(mode), ...opt }, api: {} as any, signal: new AbortController().signal }) as Promise<Output> | Output;
};
const kv = (o: Output, title?: string) => {
  const part = o.kind === 'multi' ? (title ? o.parts.find((p) => p.title === title)!.output : o.parts[0].output) : o;
  if (part.kind !== 'kv') throw new Error('not kv');
  return Object.fromEntries(part.rows.map((r) => [r.label, r.value]));
};

describe('stamp duty', () => {
  it('SDLT matches the GOV.UK worked example and its reliefs and surcharges', () => {
    // GOV.UK: a £295,000 home pays 0% on £125,000, 2% on £125,000 and 5% on £45,000 = £4,750.
    expect(sdlt(295_000, 'standard').tax).toBe(4_750);
    // First-time buyer: nothing up to £300,000, 5% on the rest up to £500,000.
    expect(sdlt(295_000, 'first-time').tax).toBe(0);
    expect(sdlt(500_000, 'first-time').tax).toBe(10_000);
    // Over £500,000 the relief is lost and standard rates apply.
    const lost = sdlt(510_000, 'first-time');
    expect(lost.reliefLost).toBe(true);
    expect(lost.tax).toBe(sdlt(510_000, 'standard').tax);
    expect(sdlt(510_000, 'standard').tax).toBe(2_500 + 13_000);
    // Additional property: 5 points on every band, from £40,000.
    expect(sdlt(295_000, 'additional').tax).toBe(4_750 + 0.05 * 295_000);
    expect(sdlt(39_000, 'additional').tax).toBe(0);
    // Non-resident: 2 points more.
    expect(sdlt(295_000, 'standard', true).tax).toBeCloseTo(4_750 + 0.02 * 295_000, 6);
    // Top bands: £2,000,000 = 2,500 + 33,750 + 57,500 + 60,000.
    expect(sdlt(2_000_000, 'standard').tax).toBe(153_750);
  });
  it('NSW transfer duty follows the Revenue NSW 2026-27 table', () => {
    expect(nswDuty(800_000).duty).toBeCloseTo(11_602 + 0.045 * 413_000, 6); // 30,187
    expect(Math.round(nswDuty(800_000).duty)).toBe(30_187);
    expect(nswDuty(10_000).duty).toBe(125);
    expect(nswDuty(1_000).duty).toBe(20); // minimum duty
    // Bases continue from the band below.
    expect(nswDuty(387_000).duty).toBeCloseTo(11_602, 0);
    expect(nswDuty(1_290_000).duty).toBeCloseTo(52_237, 0);
    expect(nswDuty(4_000_000).duty).toBeCloseTo(194_137 + 0.07 * 130_000, 6);
    expect(nswDuty(4_000_000, false).duty).toBeCloseTo(52_237 + 0.055 * 2_710_000, 6);
  });
  it('Victoria land transfer duty, general and principal place of residence', () => {
    expect(vicDuty(800_000).duty).toBe(43_070); // 2,870 + 6% × 670,000
    expect(vicDuty(1_000_000).duty).toBe(55_000); // 5.5% of the whole value
    expect(vicDuty(2_500_000).duty).toBe(142_500);
    expect(vicDuty(500_000, true).duty).toBe(21_970); // 18,370 + 6% × 60,000
    expect(vicDuty(600_000, true).concession).toBe(false);
  });
  it('Delhi stamp duty is charged on the higher of price and circle rate, with the 1% registration fee', () => {
    const r = delhiDuty(10_000_000, 12_000_000, 'female');
    expect(r).toMatchObject({ base: 12_000_000, duty: 480_000, registration: 120_100, total: 600_100 });
    expect(delhiDuty(5_000_000, 0, 'male').duty).toBe(300_000);
  });
  it('shows the source and the date in every region', async () => {
    for (const region of ['GB', 'IN', 'AU']) {
      const out = await run(property, 'stamp-duty-calculator', { region });
      const src = kv(out, 'Sources');
      expect(src['Rates as of']).toBe('9 December 2026');
      expect(Object.keys(src).some((k) => k.startsWith('Source:'))).toBe(true);
    }
    expect(kv(await run(property, 'stamp-duty-calculator', { region: 'GB', price: 295000 }))['Stamp Duty Land Tax']).toBe('£4,750');
  });
});

describe('rental deal analyser', () => {
  const deal = rentalDeal({ price: 200_000, closing: 5_000, repairs: 0, downPct: 25, ratePct: 7, years: 30, rent: 1_800, otherIncome: 0,
    vacancyPct: 5, maintenancePct: 5, capexPct: 5, managementPct: 8, tax: 2_400, insurance: 1_200, hoa: 0, utilities: 0 });
  it('works out NOI, yields and ratios', () => {
    expect(deal.gross).toBe(21_600);
    expect(deal.effective).toBe(20_520);
    expect(deal.management).toBeCloseTo(1_641.6, 6);
    expect(deal.noi).toBeCloseTo(20_520 - 1_080 - 1_080 - 1_641.6 - 3_600, 6); // 13,118.40
    expect(deal.capRate).toBeCloseTo(6.5592, 4);
    expect(deal.grossYield).toBeCloseTo(10.8, 6);
    expect(deal.grm).toBeCloseTo(9.259, 3);
    expect(deal.payment).toBeCloseTo(997.95, 2); // 150,000 at 7% for 30 years
    expect(deal.dscr).toBeCloseTo(13_118.4 / (997.95 * 12), 3);
    expect(deal.cashIn).toBe(55_000);
    expect(deal.cashOnCash).toBeCloseTo(((13_118.4 - deal.debt) / 55_000) * 100, 6);
  });
  it('is a cash purchase at 100% down', () => {
    const cash = rentalDeal({ price: 100_000, closing: 0, repairs: 0, downPct: 100, ratePct: 7, years: 30, rent: 1_000, otherIncome: 0, vacancyPct: 0, maintenancePct: 0, capexPct: 0, managementPct: 0, tax: 0, insurance: 0, hoa: 0, utilities: 0 });
    expect(cash.debt).toBe(0);
    expect(cash.capRate).toBe(12);
    expect(cash.cashOnCash).toBe(12);
    expect(cash.dscr).toBeNaN();
  });
});

describe('home loan affordability', () => {
  it('US 28/36 uses the lower of the two limits', () => {
    const a = affordability({ rule: 'dti', income: 8_000, debts: 500, ratePct: 6.5, years: 30, housing: 400, down: 60_000, front: 28, back: 36 });
    expect(a.maxPayment).toBeCloseTo(1_840, 6);
    expect(a.limitBy).toBe('housing-cost ratio');
    expect(a.loan).toBeCloseTo(loanForPayment(1_840, 6.5, 360), 6);
    expect(Math.round(a.loan / 1000)).toBe(291);
    expect(a.payment).toBeCloseTo(1_840, 6);
  });
  it('Canada tests the payment at the qualifying rate', () => {
    const p = AFFORD_PRESETS.CA;
    const a = affordability({ rule: 'dti', income: 10_000, debts: 0, ratePct: 4, years: 25, housing: 500, down: 100_000, front: p.front, back: p.back, buffer: p.buffer, floor: p.floor });
    expect(a.tested).toBe(6);
    expect(a.loan).toBeCloseTo(loanForPayment(3_400, 6, 300), 6);
    expect(affordability({ rule: 'dti', income: 10_000, debts: 0, ratePct: 3, years: 25, housing: 0, down: 0, front: 39, back: 44, buffer: 2, floor: 5.25 }).tested).toBe(5.25);
  });
  it('UK income multiple and India FOIR with the RBI loan-to-value limits', () => {
    expect(affordability({ rule: 'multiple', income: 5_000, debts: 0, ratePct: 5, years: 25, housing: 0, down: 30_000, multiple: 4.5 }).loan).toBe(270_000);
    const india = affordability({ rule: 'foir', income: 100_000, debts: 10_000, ratePct: 8.5, years: 20, housing: 0, down: 2_000_000, foir: 50, ltv: AFFORD_PRESETS.IN.ltv });
    expect(india.maxPayment).toBe(40_000);
    expect(india.ltvCap).toBeUndefined();
    // A small deposit caps the loan: with 5 lakh down, 80% LTV allows 20 lakh, 90% (loans to 30 lakh) allows 45 lakh but only up to 30 lakh.
    const small = affordability({ rule: 'foir', income: 100_000, debts: 10_000, ratePct: 8.5, years: 20, housing: 0, down: 500_000, foir: 50, ltv: AFFORD_PRESETS.IN.ltv });
    expect(small.loan).toBe(3_000_000);
    expect(small.loan / small.price).toBeLessThanOrEqual(0.9);
  });
});

describe('seller net sheet and materials', () => {
  it('subtracts every selling cost and the payoff', () => {
    const r = sellerNet({ price: 450_000, commissionPct: 5, closingPct: 1, closingFixed: 1_500, transferPct: 0, payoff: 260_000, liens: 0, credits: 0, repairs: 0, prorations: 0 });
    expect(r.costs).toBe(28_500);
    expect(r.net).toBe(161_500);
  });
  it('estimates concrete, bricks, tiles and paint', () => {
    const c = concrete(15);
    expect(c.cementBags).toBeCloseTo((15 * 1.54) / 5.5 / 0.0347, 6); // about 121 bags
    expect(c.sandM3).toBeCloseTo(6.3, 6);
    expect(c.aggregateM3).toBeCloseTo(12.6, 6);
    // 190 × 90 mm modular bricks with 10 mm joints: 50 per m² of half-brick wall.
    expect(bricks(1, 190, 90, 10)).toBeCloseTo(50, 6);
    // US modular 7-5/8 × 2-1/4 in with 3/8 in joints: 144 ÷ (8 × 2.625) = 6.86 per sq ft (the BIA's 6.75 assumes 3 courses in 8 in).
    expect(bricks(0.09290304, 7.625 * 25.4, 2.25 * 25.4, 0.375 * 25.4)).toBeCloseTo(144 / (8 * 2.625), 6);
    expect(tiles(80, 600, 600)).toBeCloseTo(222.22, 2);
    expect(paintLitres(300, 2, 10)).toBe(60);
  });
  it('lists the materials of the help example', async () => {
    const out = await run(property, 'construction-cost-estimator');
    const t = out.kind === 'multi' ? out.parts[1].output : out;
    if (t.kind !== 'table') throw new Error('no table');
    const q = Object.fromEntries(t.rows.map((r) => [r[0], r[1]]));
    expect(q).toMatchObject({ Concrete: '15.75', Cement: '128', Bricks: '6,300', 'Floor tiles': '234', Paint: '63.00' });
  });
  it('gives a headline result with the default numbers in every mode', async () => {
    for (const m of property.modes!) {
      const out = await run(property, m.id);
      expect(out.kind, m.id).toBe('multi');
      const first = out.kind === 'multi' ? out.parts[0].output : out;
      expect(first.kind === 'kv' && first.hero, m.id).toBe(true);
      if (first.kind === 'kv') expect(first.rows[0].value, m.id).toMatch(/\d/);
    }
  });
});
