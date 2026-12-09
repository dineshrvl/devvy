import { describe, expect, it } from 'vitest';
import { withDefaults } from '~/core/runner';
import type { Mode, Output, Tool } from '~/core/types';
import finance, { amortise, cagr, growth, monthlyPayment, requiredMonthly, sip } from './finance';
import money from './money';
import { freelanceRevenue, litresPer100, parseShares, splitByWeights, toYearly } from './_moneyRun';
import percent, { parseWeighted, simplifyRatio, stats, weightedMean } from './percent';
import maths, { divisions, finiteText, groupIndian, solveQuadratic } from './maths';
import units, { convert } from './units';
import dates from './dates';
import health, { bmi, bmiBand, bmr, riegel } from './health';

/** Options at their defaults, and any text input filled with its sample. */
const ctx = (mode: Mode, opt: Record<string, unknown> = {}) => ({ input: Object.fromEntries((mode.inputs ?? []).map((i) => [i.id, i.kind === 'code' ? i.sample ?? '' : ''])), files: {}, opt: { ...withDefaults(mode), ...opt }, api: {} as any, signal: new AbortController().signal });
const mode = (tool: Tool, id: string) => tool.modes!.find((m) => m.id === id)!;
const run = (tool: Tool, id: string, opt: Record<string, unknown> = {}) => mode(tool, id).run(ctx(mode(tool, id), opt)) as Output;
/** Rows of a kv output, or of the first part of a multi output. */
function rows(o: Output) {
  const k = o.kind === 'multi' ? o.parts[0].output : o;
  if (k.kind !== 'kv') throw new Error('not kv');
  return k.rows;
}
const first = (o: Output) => rows(o)[0].value;

describe('every calculator gives a result with its default values', () => {
  for (const tool of [finance, money, percent, maths, units, dates, health]) {
    for (const m of tool.modes!) {
      it(`${tool.id} / ${m.id}`, async () => {
        const out = await m.run(ctx(m));
        const r = rows(out);
        expect(r.length).toBeGreaterThan(0);
        expect(r[0].value).toBeTruthy();
        expect(r[0].value).not.toMatch(/NaN|undefined|^-$/);
      });
    }
  }
});

describe('loans and interest', () => {
  it('computes the standard loan payment', async () => {
    expect(monthlyPayment(200000, 6, 360)).toBeCloseTo(1199.10, 2);
    expect(monthlyPayment(12000, 0, 12)).toBe(1000);
  });
  it('amortises to zero and totals the interest', async () => {
    const s = amortise(200000, 6, 360);
    expect(s).toHaveLength(360);
    expect(s[359].balance).toBe(0);
    expect(s.reduce((a, x) => a + x.interest, 0)).toBeCloseTo(1199.10 * 360 - 200000, -1);
    expect(s.reduce((a, x) => a + x.principal, 0)).toBeCloseTo(200000, 4);
  });
  it('shortens the loan with extra payments', async () => {
    expect(amortise(200000, 6, 360, 200).length).toBeLessThan(300);
  });
  it('shows a schedule table for the loan and mortgage', async () => {
    const o = await run(finance, 'mortgage-calculator');
    expect(o.kind).toBe('multi');
    if (o.kind === 'multi') { expect(o.parts.slice(0, 3).map((p) => p.output.kind)).toEqual(['kv', 'table', 'table']); expect((o.parts[2].output as any).rows).toHaveLength(360); }
    // 320,000 at 6.5 % over 30 years is 2,022.62; plus 400 tax and 125 insurance.
    expect(first(o)).toBe('2,547.62');
  });
  it('grows money with compound interest', async () => {
    expect(growth(1000, 10, 1, 1).balance).toBeCloseTo(1100, 6);
    expect(growth(1000, 12, 1, 12).balance).toBeCloseTo(1126.825, 2);
    expect(growth(0, 0, 2, 12, 100).balance).toBeCloseTo(2400, 6);
  });
  it('values a SIP paid at the start of each month', async () => {
    const s = sip(10000, 12, 10);
    expect(s.invested).toBe(1200000);
    expect(s.value).toBeCloseTo(2323390.76, 0);
    expect(sip(1000, 12, 2, 10).rows[1].instalment).toBeCloseTo(1100, 6);
  });
  it('computes CAGR and the savings needed', async () => {
    expect(cagr(100, 200, 10)).toBeCloseTo(7.1773, 3);
    expect(requiredMonthly(12000, 0, 0, 12)).toBe(1000);
    expect(requiredMonthly(1000, 2000, 5, 12)).toBe(0);
    const m = requiredMonthly(50000, 5000, 4, 60);
    let bal = 5000; for (let i = 0; i < 60; i++) bal = bal * (1 + 0.04 / 12) + m;
    expect(bal).toBeCloseTo(50000, 4);
  });
  it('gives the rule of 72', async () => { expect(first(await run(finance, 'rule-of-72', { rate: 8 }))).toBe('9.00'); });
  it('rejects a zero loan with a plain message', async () => { await expect((async () => run(finance, 'loan-calculator', { amount: 0 }))()).rejects.toThrow(/greater than zero/); });
});

describe('everyday money', () => {
  it('splits so the shares add up exactly', async () => {
    const parts = splitByWeights(100, [1, 1, 1]);
    expect(parts).toEqual([33.34, 33.33, 33.33]);
    expect(splitByWeights(90, [2, 1])).toEqual([60, 30]);
  });
  it('reads names and shares', async () => {
    expect(parseShares('Asha: 2\nBen, Chloe=1.5')).toEqual([{ name: 'Asha', weight: 2 }, { name: 'Ben', weight: 1 }, { name: 'Chloe', weight: 1.5 }]);
  });
  it('converts fuel efficiency and pay periods', async () => {
    expect(litresPer100(20, 'kml')).toBe(5);
    expect(litresPer100(30, 'mpg-us')).toBeCloseTo(7.84, 2);
    expect(toYearly(25, 'hour', 40, 5, 52)).toBe(52000);
    expect(toYearly(5000, 'month', 40, 5, 52)).toBe(60000);
  });
  it('computes tip, discount and VAT', async () => {
    expect(first(await run(money, 'tip-calculator', { bill: 80, pct: 15, people: 2 }))).toBe('92.00');
    expect(first(await run(money, 'discount-calculator', { price: 200, pct: 20, pct2: 10 }))).toBe('144.00');
    expect(first(await run(money, 'vat-calculator', { region: 'GB', amount: 120, dir: 'gross' }))).toBe('100.00');
  });
  it('treats the freelance profit margin as a share of the price, not a mark-up', async () => {
    // Cost 70,000 / 0.75 + 8,000 = 101,333.33. A 10 % margin: 101,333.33 / 0.9 = 112,592.59 (a mark-up would give 111,466.67).
    expect(freelanceRevenue(900, 10)).toBeCloseTo(1000, 9);
    expect(freelanceRevenue(100, 50)).toBeCloseTo(200, 9);
    expect(freelanceRevenue(100, 0)).toBe(100);
    const r = rows(await run(money, 'freelance-rate-calculator'));
    const get = (label: string) => r.find((x) => x.label === label)!;
    expect(get('Yearly revenue needed').value).toBe('112,592.59');
    expect(get('Hourly rate').value).toBe('97.91');
    expect(get('Cost to cover').value).toBe('101,333.33');
    expect(get('Profit').value).toBe('11,259.26');
    expect(get('Profit').hint).toBe('10 % of revenue, the same as a mark-up of 11.11 % on cost');
    // Profit / revenue is the margin entered.
    expect(11259.26 / 112592.59).toBeCloseTo(0.1, 6);
    await expect((async () => run(money, 'freelance-rate-calculator', { margin: 100 }))()).rejects.toThrow(/profit margin must be below 100 %/);
    await expect((async () => run(money, 'freelance-rate-calculator', { margin: 150 }))()).rejects.toThrow(/profit margin must be below 100 %/);
    expect(rows(await run(money, 'freelance-rate-calculator', { margin: 99 }))[0].value).toMatch(/^[\d,]+\.\d\d$/);
  });
  it('picks the better value pack', async () => { expect(first(await run(money, 'unit-price'))).toBe('Pack B'); });
});

describe('percentages and ratios', () => {
  it('simplifies ratios, including decimals', async () => {
    expect(simplifyRatio([1920, 1080])).toEqual([16, 9]);
    expect(simplifyRatio([1.5, 4.5])).toEqual([1, 3]);
  });
  it('computes statistics', async () => {
    const s = stats([2, 4, 4, 4, 5, 5, 7, 9]);
    expect(s.mean).toBe(5); expect(s.median).toBe(4.5); expect(s.modes).toEqual([4]); expect(s.sd).toBe(2); expect(s.range).toBe(7);
    expect(stats([1, 2, 3]).modes).toEqual([]);
    // One value repeated is its own mode; a tie lists every tied value.
    expect(stats([5, 5, 5]).modes).toEqual([5]);
    expect(stats([1, 1, 2, 2, 3]).modes).toEqual([1, 2]);
    expect(stats([7]).modes).toEqual([]);
  });
  it('computes a weighted mean', async () => {
    expect(weightedMean(parseWeighted('90, 1\n80, 3'))).toBe(82.5);
    expect(() => parseWeighted('90')).toThrow(/value and a weight/);
  });
  it('answers the percentage forms', async () => {
    expect(first(await run(percent, 'percentage-calculator', { form: 'of', p: 15, x: 240 }))).toBe('36');
    expect(first(await run(percent, 'percentage-calculator', { form: 'is', x: 30, y: 120 }))).toBe('25 %');
    expect(first(await run(percent, 'percentage-change', { from: 80, to: 100 }))).toBe('25 %');
    expect(first(await run(percent, 'proportion-calculator', { solve: 'd', a: 3, b: 4, c: 12 }))).toBe('16');
    expect(first(await run(percent, 'resolution-calculator', { w: 1920, h: 1080 }))).toBe('16 : 9');
  });
});

describe('maths', () => {
  it('solves quadratics with real and complex roots', async () => {
    expect(solveQuadratic(1, -3, -10).roots).toEqual(['-2', '5']);
    expect(solveQuadratic(1, 2, 1).roots).toEqual(['-1']);
    expect(solveQuadratic(1, 2, 5)).toMatchObject({ kind: 'complex', roots: ['-1 + 2i', '-1 - 2i'] });
    expect(solveQuadratic(1, 0, 1).roots).toEqual(['i', '-i']);
    expect(solveQuadratic(0, 2, -8)).toMatchObject({ kind: 'linear', roots: ['4'] });
    expect(() => solveQuadratic(0, 0, 1)).toThrow(/no solution/);
  });
  it('separates the three kinds of remainder', async () => {
    const d = divisions(-17, 5);
    expect(d.truncated).toEqual({ q: -3, r: -2 });
    expect(d.floored).toEqual({ q: -4, r: 3 });
    expect(d.euclidean.r).toBe(3);
    expect(divisions(17, -5).floored.r).toBe(-3);
    expect(() => divisions(1, 0)).toThrow(/zero/);
  });
  it('groups digits the Indian way', async () => { expect(groupIndian('12345678')).toBe('1,23,45,678'); expect(groupIndian('999')).toBe('999'); });
  it('runs the screens', async () => {
    expect(first(await run(maths, 'gcd-lcm', { values: '84, 126, 210' }))).toBe('42');
    expect(rows(await run(maths, 'gcd-lcm', { values: '4 6' }))[1].value).toBe('12');
    expect(first(await run(maths, 'prime-checker', { n: '97' }))).toBe('Prime');
    expect(rows(await run(maths, 'prime-checker', { n: '600851475143' }))[1].value).toBe('71 × 839 × 1471 × 6857');
    expect(first(await run(maths, 'factorial-calculator', { n: 20 }))).toBe('2,432,902,008,176,640,000');
    expect(first(await run(maths, 'exponent-calculator', { base: 2, exp: 10 }))).toBe('1,024');
    // About 15 significant digits, as the notes say.
    expect(first(await run(maths, 'exponent-calculator', { base: 2, exp: 0.5 }))).toBe('1.41421356237310'.replace(/0$/, ''));
    expect(first(await run(maths, 'exponent-calculator', { base: 3, exp: -1 }))).toBe('0.333333333333333');
    expect(first(await run(maths, 'logarithm-calculator', { x: 1000, base: '10' }))).toBe('3');
    // The antilog row: finite with the default inputs, and never the word Infinity when it overflows.
    const log = rows(await run(maths, 'logarithm-calculator'));
    expect(log[0].value).toBe('1');
    expect(log[log.length - 1]).toMatchObject({ label: '10 to the power 10', value: '10,000,000,000' });
    for (const tool of [maths]) for (const m of ['logarithm-calculator', 'exponent-calculator']) expect(rows(await run(tool, m)).map((x) => x.value).join(' ')).not.toMatch(/Infinity|NaN/);
    const over = rows(await run(maths, 'logarithm-calculator', { x: 1000, base: '10' }));
    expect(over[over.length - 1].value).toBe('Too large to display');
    expect(rows(await run(maths, 'logarithm-calculator', { x: 308, base: '10' })).pop()!.value).toBe('1e+308');
    expect(rows(await run(maths, 'logarithm-calculator', { x: 309, base: '10' })).pop()!.value).toBe('Too large to display');
    expect([finiteText(Infinity), finiteText(-Infinity), finiteText(NaN), finiteText(1024)]).toEqual(['Too large to display', 'Too large to display (negative)', 'Not a real number', '1,024']);
    expect(first(await run(maths, 'exponent-calculator', { base: 10, exp: 400 }))).toBe('Too large to display');
    expect(rows(await run(maths, 'exponent-calculator', { base: 10, exp: 400 })).map((x) => x.value).join(' ')).not.toMatch(/Infinity/);
    expect(first(await run(maths, 'exponent-calculator', { base: 0, exp: -1 }))).toBe('Not defined (division by zero)');
    expect(first(await run(maths, 'modulo-calculator', { a: -17, b: 5 }))).toBe('3');
    expect(first(await run(maths, 'fraction-calculator', { a: '1 1/2', op: 'add', b: '2/3' }))).toBe('13/6');
    expect(first(await run(maths, 'roman-numerals', { v: '1994' }))).toBe('MCMXCIV');
    expect(first(await run(maths, 'roman-numerals', { v: 'mmxxvi' }))).toBe('2026');
    expect(first(await run(maths, 'number-to-words', { n: '21', case: 'lower' }))).toBe('twenty-one');
    expect(first(await run(maths, 'amount-in-words', { amount: '1234.56', currency: 'USD', case: 'lower', only: false }))).toBe('one thousand two hundred thirty-four dollars and fifty-six cents');
    expect(first(await run(maths, 'amount-in-words', { amount: '1250000', currency: 'INR', case: 'title', only: true }))).toBe('Twelve Lakh Fifty Thousand Rupees Only');
  });
});

describe('units', () => {
  it('converts within each group', async () => {
    expect(convert(1, 'length', 'mi', 'km')).toBeCloseTo(1.609344, 9);
    expect(convert(12, 'length', 'in', 'ft')).toBeCloseTo(1, 12);
    expect(convert(1, 'weight', 'kg', 'lb')).toBeCloseTo(2.2046226, 6);
    expect(convert(1, 'area', 'ha', 'ac')).toBeCloseTo(2.4710538, 6);
    expect(convert(1, 'volume', 'gal-us', 'l')).toBeCloseTo(3.785411784, 9);
    expect(convert(100, 'speed', 'kmh', 'mph')).toBeCloseTo(62.137119, 5);
    expect(convert(1, 'data', 'gib', 'mb')).toBeCloseTo(1073.741824, 9);
    expect(convert(8, 'data', 'bit', 'byte')).toBe(1);
  });
  it('converts temperatures with offsets', async () => {
    expect(convert(100, 'temperature', 'c', 'f')).toBeCloseTo(212, 9);
    expect(convert(-40, 'temperature', 'f', 'c')).toBeCloseTo(-40, 9);
    expect(convert(0, 'temperature', 'c', 'k')).toBeCloseTo(273.15, 9);
    expect(convert(491.67, 'temperature', 'r', 'c')).toBeCloseTo(0, 9);
  });
  it('shows every unit and refuses values below absolute zero', async () => {
    const r = rows(await run(units, 'length-converter', { value: 1, from: 'm', to: 'cm' }));
    expect(r[0].value).toBe('100 cm');
    expect(r.length).toBeGreaterThan(10);
    await expect((async () => run(units, 'temperature-converter', { value: -300, from: 'c', to: 'f' }))()).rejects.toThrow(/absolute zero/);
    expect(first(await run(units, 'unit-converter', { group: 'angle', value: 180, 'from-angle': 'deg', 'to-angle': 'rad' }))).toMatch(/^3\.14159265/);
  });
});

describe('body and fitness', () => {
  it('computes BMI and its band', async () => { expect(bmi(70, 175)).toBeCloseTo(22.857, 3); expect(bmiBand(22.9)).toBe('Healthy weight'); expect(bmiBand(31)).toMatch(/Obese/); });
  it('keeps the BMI band and the advice in step', async () => {
    // 76.4 kg at 175 cm is BMI 24.95: still "Healthy weight", so no loss is asked for. 81 kg at 180 cm is BMI 25.0: overweight.
    const r = (opt: Record<string, unknown>) => rows(run(health, 'bmi-calculator', opt));
    const edge = r({ cm: 175, kg: 76.4 });
    expect(edge.find((x) => x.label === 'Band')!.value).toBe('Healthy weight');
    expect(edge.find((x) => x.label === 'To reach the healthy range')!.value).toBe('Already in range');
    expect(r({ cm: 180, kg: 81 }).find((x) => x.label === 'To reach the healthy range')!.value).toMatch(/^Lose 0\.3/);
    expect(r({ cm: 175, kg: 50 }).find((x) => x.label === 'To reach the healthy range')!.value).toMatch(/^Gain 6\.6/);
    expect(r({ cm: 170, kg: 68, scale: 'asian' }).find((x) => x.label === 'To reach the healthy range')!.value).toMatch(/^Lose 1\.8/);
  });
  it('computes BMR', async () => { expect(bmr('male', 70, 175, 30)).toBeCloseTo(1648.75, 2); expect(bmr('female', 60, 165, 30)).toBeCloseTo(1320.25, 2); });
  it('computes pace', async () => {
    const o = await run(health, 'pace-calculator', { dist: 10, unit: 'km', h: 0, m: 50, s: 0 });
    expect(first(o)).toBe('5:00 /km');
    if (o.kind === 'multi') expect((o.parts[1].output as any).rows.find((r: any[]) => r[0] === 'Marathon')[1]).toBe('3:30:59');
  });
  it('shows constant-pace times and Riegel predictions side by side, each named', async () => {
    // T2 = T1 x (D2 / D1)^1.06. A 50:00 10 km: half marathon 3000 x 2.10975^1.06 = 6,619 s; marathon 3000 x 4.2195^1.06 = 13,801 s.
    expect(riegel(3000, 10, 10)).toBeCloseTo(3000, 9);
    expect(riegel(3000, 10, 21.0975)).toBeCloseTo(6619.3, -1);
    expect(riegel(3000, 10, 42.195)).toBeCloseTo(13800.9, -1);
    expect(riegel(1200, 5, 10)).toBeCloseTo(1200 * 2 ** 1.06, 9);
    const o = await run(health, 'pace-calculator', { dist: 10, unit: 'km', h: 0, m: 50, s: 0 });
    if (o.kind !== 'multi' || o.parts[1].output.kind !== 'table') throw new Error('expected a table');
    const t = o.parts[1].output;
    expect(t.columns).toEqual(['Distance', 'Time at this pace', 'Riegel prediction', 'Predicted pace /km', 'km']);
    const at = (name: string) => t.rows.find((r) => r[0] === name)!;
    expect(at('10 km').slice(1, 4)).toEqual(['0:50:00', '0:50:00', '5:00']);
    expect(at('Marathon').slice(1, 4)).toEqual(['3:30:59', '3:50:01', '5:27']);
    expect(at('Half marathon').slice(1, 3)).toEqual(['1:45:29', '1:50:19']);
    // Shorter than the race entered: Riegel predicts a faster pace, so less time than the same pace gives.
    expect(at('5 km').slice(1, 3)).toEqual(['0:25:00', '0:23:59']);
    const m = health.modes!.find((x) => x.id === 'pace-calculator')!;
    expect(m.description).not.toMatch(/predicted times/);
    expect(m.description).toMatch(/same pace/);
  });
  it('accepts imperial units', async () => { expect(first(await run(health, 'bmi-calculator', { units: 'imperial', ft: 5, in: 9, lb: 154 }))).toMatch(/^22\.[78]/); });
});
