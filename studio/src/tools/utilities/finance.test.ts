import { describe, expect, it } from 'vitest';
import type { Mode, Output, Tool } from '~/core/types';
import finance, { amortise, amortisePlan, impliedRate, monthlyPayment, pmiMonths, roundedSchedule, yearMarks } from './finance';
import money from './money';
import { indiaTax } from '~/tools/_shared/regions/india';
import units, { convert, GROUPS, showValue } from './units';
import dates from './dates';
import health, { bmiBandAsian, bmrHarris, bmrKatch } from './health';
import { meetingSlots, meetingWindows, resolveZone } from './_dates';
import { formatNumber, lineChartSvg, niceStep, scaleWords } from './_format';

const defaults = (m: Mode) => Object.fromEntries((m.options ?? []).filter((o) => 'default' in o && o.default !== undefined).map((o) => [o.id, (o as any).default]));
// An id may be a mode, or an alias of a mode that opens it with some options set (EMI and mortgage open the loan calculator).
const alias = (tool: Tool, id: string) => (tool.aliases ?? []).find((a) => a.id === id && a.mode);
const mode = (tool: Tool, id: string) => tool.modes!.find((m) => m.id === id) ?? tool.modes!.find((m) => m.id === alias(tool, id)?.mode)!;
const preset = (tool: Tool, id: string) => ({ ...defaults(mode(tool, id)), ...(alias(tool, id)?.opt ?? {}) });
const run = (tool: Tool, id: string, opt: Record<string, unknown> = {}) => mode(tool, id).run({ input: {}, files: {}, opt: { ...preset(tool, id), ...opt }, api: {} as any, signal: new AbortController().signal }) as Output;
const parts = (o: Output) => (o.kind === 'multi' ? o.parts : [{ title: '', output: o }]);
const kvRows = (o: Output) => { const k = parts(o)[0].output; if (k.kind !== 'kv') throw new Error('not kv'); return k.rows; };
const row = (o: Output, label: string | RegExp) => kvRows(o).find((r) => (typeof label === 'string' ? r.label === label : label.test(r.label)))!;

describe('loan schedule in cents', () => {
  it('prints rows where principal plus interest is the payment and the balance ends at zero', async () => {
    const cents = (n: number) => Math.round(n * 100);
    for (const [p, rate, months, extra] of [[250_000, 6.5, 360, 0], [18_500, 7.9, 60, 0], [123_456.78, 4.25, 240, 150], [10_000, 0, 36, 0]] as const) {
      const raw = amortisePlan(p, rate, months, { monthly: extra });
      const rows = roundedSchedule(raw, p);
      let bal = cents(p);
      for (const r of rows) {
        expect(cents(r.principal) + cents(r.interest), `${p} month ${r.month}`).toBe(cents(r.payment));
        bal -= cents(r.principal);
        expect(cents(r.balance)).toBe(bal);
      }
      expect(rows[rows.length - 1].balance).toBe(0);
      expect(rows.reduce((t, r) => t + cents(r.interest), 0)).toBe(cents(raw.reduce((t, r) => t + r.interest, 0)));
    }
  });
});

describe('number formats', () => {
  it('groups digits in each style', async () => {
    expect(formatNumber(1234567.891, 2, 'intl')).toBe('1,234,567.89');
    expect(formatNumber(1234567.891, 2, 'indian')).toBe('12,34,567.89');
    expect(formatNumber(123456789, 0, 'indian')).toBe('12,34,56,789');
    expect(formatNumber(1234567.891, 2, 'eu')).toBe('1.234.567,89');
    expect(formatNumber(-999.5, 0, 'indian')).toBe('-1,000');
    expect(formatNumber(1234.5, 1, 'plain')).toBe('1234.5');
    expect(formatNumber(-0.001, 2)).toBe('0.00');
    expect(formatNumber(100, 2, 'indian')).toBe('100.00');
  });
  it('names large amounts', async () => {
    expect(scaleWords(1250000, 'indian')).toBe('12.5 lakh');
    expect(scaleWords(25000000, 'indian')).toBe('2.5 crore');
    expect(scaleWords(2500000, 'intl')).toBe('2.5 million');
    expect(scaleWords(500, 'intl')).toBe('');
  });
  it('applies the format and symbol to a calculator', async () => {
    expect(kvRows(await run(finance, 'emi-calculator', { amount: 2500000, rate: 8.5, months: 240, fee: 0, numfmt: 'indian', cur: '₹' }))[0].value).toBe('₹21,695.58');
    expect(kvRows(await run(money, 'tip-calculator', { bill: 1500, pct: 10, people: 1, numfmt: 'eu' }))[0].value).toBe('1.650,00');
  });
});

describe('amortisation with prepayments', () => {
  it('matches the plain schedule when nothing extra is paid', async () => {
    const a = amortise(200000, 6, 360), b = amortisePlan(200000, 6, 360);
    expect(b).toHaveLength(360);
    expect(b[100].balance).toBeCloseTo(a[100].balance, 8);
    // Reference: 200,000 at 6 % over 30 years, balance after 60 payments is 186,108.71.
    expect(b[59].balance).toBeCloseTo(186108.71, 1);
  });
  it('applies yearly and lump-sum prepayments to principal', async () => {
    const s = amortisePlan(200000, 6, 360, { yearly: 5000, lump: 20000, lumpMonth: 24 });
    expect(s[11].extra).toBe(5000);
    expect(s[23].extra).toBe(25000);
    expect(s[0].extra).toBe(0);
    expect(s.length).toBeLessThan(250);
    expect(s[s.length - 1].balance).toBe(0);
    expect(s.reduce((a, x) => a + x.principal, 0)).toBeCloseTo(200000, 4);
  });
  it('lowers the instalment and keeps the term when asked', async () => {
    const s = amortisePlan(200000, 6, 360, { lump: 50000, lumpMonth: 12, reduce: 'payment' });
    expect(s).toHaveLength(360);
    const before = s[5].payment, after = s[20].payment;
    expect(before).toBeCloseTo(1199.10, 2);
    expect(after).toBeLessThan(before - 250);
    expect(after).toBeCloseTo(monthlyPayment(s[11].balance, 6, 348), 6);
  });
  it('shows a comparison, a chart and a dated schedule', async () => {
    const o = await run(finance, 'loan-calculator', { amount: 200000, rate: 6, years: 30, extra: 200, start: '2026-01-15' });
    const p = parts(o);
    expect(p.map((x) => x.title)).toEqual(['Summary', 'By year', 'By month', 'Chart', 'Prepayment comparison']);
    const month = p[2].output as any;
    expect(month.columns).toContain('Due');
    expect(month.rows[0][6]).toBe('2026-02');
    expect(month.rows[11][6]).toBe('2027-01');
    const cmp = (p[4].output as any).rows;
    expect(cmp[0][1]).toBeCloseTo(231676.38, 0);
    expect(cmp[0][2]).toBeLessThan(cmp[0][1]);
    expect(cmp[2][1]).toBe(360);
    expect((p[3].output as any).html).toContain('<svg');
    expect(row(o, 'Interest saved by prepayments').value).toMatch(/^\d/);
    expect(parts(await run(finance, 'loan-calculator')).map((x) => x.title)).toEqual(['Summary', 'By year', 'By month', 'Chart']);
  });
  it('finds the APR of a loan with a fee', async () => {
    const pay = monthlyPayment(100000, 10, 36);
    expect(impliedRate(100000, pay, 36)).toBeCloseTo(10, 6);
    expect(impliedRate(98000, pay, 36)).toBeGreaterThan(11);
    expect(impliedRate(98000, pay, 36)).toBeLessThan(12);
    expect(row(await run(finance, 'emi-calculator'), 'APR including the fee').value).toMatch(/^1\d\.\d{3} %$/);
  });
  it('adds mortgage insurance only below 20 % down', async () => {
    expect(row(await run(finance, 'mortgage-calculator', { down: 10, pmi: 0.5 }), 'Mortgage insurance').value).toBe('150.00');
    expect(row(await run(finance, 'mortgage-calculator', { down: 20, pmi: 0.5 }), 'Mortgage insurance').value).toBe('0.00');
  });
  it('stops mortgage insurance once the balance reaches 80 % of the home price', async () => {
    // 400,000 home, 10 % down: a 360,000 loan at 6.5 % over 30 years, insurance 0.5 % a year = 150 a month.
    const sched = amortise(360000, 6.5, 360);
    const n = pmiMonths(sched, 360000, 400000);
    expect(n).toBe(95);
    expect(sched[n - 2].balance).toBeGreaterThan(320000);
    expect(sched[n - 1].balance).toBeLessThanOrEqual(320000);
    expect(pmiMonths(sched, 360000, 400000, 0.78)).toBe(109);
    expect(pmiMonths(amortise(320000, 6.5, 360), 320000, 400000)).toBe(0);
    const o = await run(finance, 'mortgage-calculator', { down: 10, pmi: 0.5, start: '2026-01-15' });
    expect(row(o, 'Mortgage insurance ends').value).toBe('December 2033');
    expect(row(o, 'Mortgage insurance ends').hint).toMatch(/instalments 1 to 95/);
    expect(row(o, 'Total mortgage insurance paid').value).toBe('14,250.00');
    expect(row(o, 'Automatic end at 78 %').value).toBe('February 2035');
    // 2,275.44 loan payment + 400 tax + 125 insurance, with and without the 150.
    expect(row(o, 'Monthly cost').value).toBe('2,950.44');
    expect(row(o, 'Monthly cost').hint).toMatch(/falls to 2,800\.44 after December 2033/);
    expect(row(o, 'Monthly cost after mortgage insurance ends').value).toBe('2,800.44');
    // Prepayments reach 80 % sooner, so less insurance is paid; the automatic date keeps to the original schedule.
    const fast = await run(finance, 'mortgage-calculator', { down: 10, pmi: 0.5, extra: 500, start: '2026-01-15' });
    expect(Number(row(fast, 'Total mortgage insurance paid').value.replace(/,/g, ''))).toBeLessThan(14250);
    expect(row(fast, 'Automatic end at 78 %').value).toBe('February 2035');
    expect(kvRows(await run(finance, 'mortgage-calculator', { down: 20, pmi: 0.5 })).some((r) => /ends|Total mortgage insurance/.test(r.label))).toBe(false);
  });
  it('ends the inflation table at the exact period', async () => {
    expect(yearMarks(3)).toEqual([{ year: 1, part: 1 }, { year: 2, part: 1 }, { year: 3, part: 1 }]);
    expect(yearMarks(2.5).map((k) => k.year)).toEqual([1, 2, 2.5]);
    expect(yearMarks(2.5)[2].part).toBeCloseTo(0.5, 9);
    expect(yearMarks(0.25).map((k) => k.year)).toEqual([0.25]);
    expect(yearMarks(0)).toEqual([]);
    const o = await run(finance, 'inflation-calculator', { amount: 1000, rate: 4, years: 2.5 });
    const table = parts(o)[1].output as any;
    expect(table.rows.map((r: any[]) => r[0])).toEqual([1, 2, 2.5]);
    const last = table.rows[table.rows.length - 1];
    expect(last[3]).toBe('Part year (0.5 of a year)');
    expect(table.rows[0][3]).toBe('Full year');
    // 1000 x 1.04^2.5 = 1,103.02: the last row is the headline figure.
    expect(last[1]).toBe(1103.02);
    expect(row(o, 'Cost after the period').value).toBe('1,103.02');
    expect(last[2]).toBe(Number(row(o, 'Buying power of the amount').value.replace(/,/g, '')));
    const whole = parts(await run(finance, 'inflation-calculator', { amount: 1000, rate: 4, years: 10 }))[1].output as any;
    expect(whole.rows).toHaveLength(10);
    expect(whole.rows[9].slice(0, 3)).toEqual([10, 1480.24, 675.56]);
    await expect((async () => run(finance, 'inflation-calculator', { years: 201 }))()).rejects.toThrow(/200 years/);
  });
  it('compounds continuously', async () => {
    expect(kvRows(await run(finance, 'compound-interest', { amount: 1000, rate: 10, years: 1, n: 'c', monthly: 0 }))[0].value).toBe('1,105.17');
  });
});

describe('Indian income tax', () => {
  it('gives no tax up to 12 lakh of taxable income in the new regime', async () => {
    expect(indiaTax(1275000, 'new').total).toBe(0);
    expect(indiaTax(1275000, 'new').taxable).toBe(1200000);
  });
  it('applies marginal relief just above the rebate limit', async () => {
    const t = indiaTax(1285000, 'new');
    expect(t.slab).toBeCloseTo(61500, 6);
    expect(t.total).toBeCloseTo(10000 * 1.04, 6);
  });
  it('taxes by slab with cess', async () => {
    expect(indiaTax(1575000, 'new').total).toBeCloseTo(109200, 6);
    expect(indiaTax(2575000, 'new').total).toBeCloseTo((300000 + 30000) * 1.04, 6);
    expect(indiaTax(1050000, 'old', 150000).total).toBeCloseTo(85800, 6);
    expect(indiaTax(550000, 'old').total).toBe(0);
  });
  it('adds surcharge above 50 lakh with marginal relief', async () => {
    const t = indiaTax(7575000, 'new'); // taxable 75 lakh: 18,30,000 slab tax, 10 % surcharge
    expect(t.slab).toBeCloseTo(1830000, 6);
    expect(t.surcharge).toBeCloseTo(183000, 6);
    const edge = indiaTax(5085000, 'new'); // taxable 50,10,000: relief holds the rise to the extra 10,000
    expect(edge.slab + edge.surcharge).toBeCloseTo(1080000 + 10000, 6);
  });
  it('shows take-home pay and compares the regimes', async () => {
    const o = await run(money, 'salary-calculator', { amount: 1800000, regime: 'in-new', numfmt: 'indian', cur: '₹' });
    expect(kvRows(o)[0].label).toBe('Take-home pay per month');
    expect(row(o, 'Income tax for the year').value).toBe('₹1,50,800.00');
    expect(row(o, /old regime instead/).hint).toMatch(/new regime saves/);
    expect(row(o, 'Assumptions').value).toMatch(/FY 2026-27/);
    expect(kvRows(await run(money, 'salary-calculator'))[0]).toMatchObject({ label: 'Per year', value: '60,000.00' });
  });
});

describe('unit converter', () => {
  it('converts reciprocal fuel economy units', async () => {
    expect(convert(5, 'fuel', 'l100', 'kml')).toBeCloseTo(20, 9);
    expect(convert(30, 'fuel', 'mpg-us', 'l100')).toBeCloseTo(7.84049, 4);
    expect(convert(30, 'fuel', 'mpg-us', 'mpg-uk')).toBeCloseTo(36.0285, 3);
    expect(convert(20, 'fuel', 'kml', 'mpg-us')).toBeCloseTo(47.0429, 3);
    await expect((async () => run(units, 'unit-converter', { group: 'fuel', value: 0, 'from-fuel': 'l100', 'to-fuel': 'kml' }))()).rejects.toThrow(/Zero/);
  });
  it('converts the added categories', async () => {
    expect(convert(3000, 'frequency', 'rpm', 'hz')).toBeCloseTo(50, 9);
    expect(convert(50, 'frequency', 'hz', 'period-ms')).toBeCloseTo(20, 9);
    expect(convert(1, 'force', 'kgf', 'n')).toBeCloseTo(9.80665, 9);
    expect(convert(1, 'force', 'lbf', 'n')).toBeCloseTo(4.4482216, 6);
    expect(convert(100, 'torque', 'nm', 'lbft')).toBeCloseTo(73.756215, 5);
    expect(convert(1, 'density', 'gcm3', 'lbft3')).toBeCloseTo(62.427961, 5);
    expect(convert(1, 'flow', 'gpm', 'lmin')).toBeCloseTo(3.785411784, 9);
    expect(convert(1, 'illuminance', 'fc', 'lux')).toBeCloseTo(10.76391, 4);
    expect(convert(100, 'datarate', 'mbps', 'mbs')).toBeCloseTo(12.5, 9);
    expect(convert(1, 'cooking', 'cup-us', 'tbsp-us')).toBeCloseTo(16, 9);
    expect(convert(1, 'cooking', 'tbsp-us', 'tsp-us')).toBeCloseTo(3, 9);
    expect(convert(12, 'typography', 'pt', 'px')).toBeCloseTo(16, 9);
    expect(convert(1, 'typography', 'in', 'pc')).toBeCloseTo(6, 9);
    expect(convert(1, 'acceleration', 'g', 'fts2')).toBeCloseTo(32.17405, 4);
    expect(convert(5000, 'charge', 'mah', 'c')).toBeCloseTo(18000, 9);
    expect(convert(80, 'temperature', 're', 'c')).toBeCloseTo(100, 9);
    expect(convert(1, 'pressure', 'atm', 'torr')).toBeCloseTo(760, 9);
    expect(convert(1, 'length', 'pc', 'ly')).toBeCloseTo(3.26156, 4);
  });
  it('has unique unit ids and at least twenty categories', async () => {
    expect(GROUPS.length).toBeGreaterThanOrEqual(20);
    for (const g of GROUPS) {
      expect(new Set(g.units.map((x) => x.id)).size, g.id).toBe(g.units.length);
      expect(g.units.some((x) => x.id === g.from) && g.units.some((x) => x.id === g.to), g.id).toBe(true);
      for (const x of g.units) expect(convert(convert(7, g.id, g.from, x.id), g.id, x.id, g.from), `${g.id}/${x.id}`).toBeCloseTo(7, 6);
    }
  });
  it('controls precision and notation', async () => {
    expect(showValue(Math.PI, 4)).toBe('3.142');
    // Up to 15 significant digits are shown when asked for, not 12.
    expect(showValue(Math.PI, 15)).toBe('3.14159265358979');
    expect(showValue(1 / 3, 14)).toBe('0.33333333333333');
    expect(showValue(0.1 + 0.2, 15)).toBe('0.3');
    expect(showValue(Math.PI, 14, 'fixed')).toBe('3.14159265358979');
    expect(showValue(1.23456789012345e-9, 15)).toBe('1.23456789012345e-9');
    expect(showValue(1234.5678, 2, 'fixed')).toBe('1,234.57');
    expect(showValue(1500000, 3, 'sci')).toBe('1.5e6');
    expect(showValue(0.00015, 3, 'eng')).toBe('150e-6');
    expect(showValue(0.1 + 0.2, 15)).toBe('0.3');
    const o = await run(units, 'length-converter', { value: 1, from: 'in', to: 'cm', digits: 3 });
    expect(kvRows(o)[0].value).toBe('2.54 cm');
    expect(kvRows(o)[0].hint).toMatch(/1 in = 2\.54 cm/);
    expect(parts(o)[1].output.kind).toBe('table');
    expect(kvRows(await run(units, 'temperature-converter'))[0].hint).toMatch(/°F = °C x 1\.8 \+ 32/);
  });
});

describe('time zones and the meeting planner', () => {
  it('resolves cities and abbreviations', async () => {
    expect(resolveZone('Madrid')).toBe('Europe/Madrid');
    expect(resolveZone('mumbai')).toBe('Asia/Kolkata');
    expect(resolveZone('PST')).toBe('America/Los_Angeles');
    expect(resolveZone('new york')).toBe('America/New_York');
    expect(resolveZone('Asia/Kolkata')).toBe('Asia/Kolkata');
    expect(() => resolveZone('Atlantis')).toThrow(/not a known time zone/);
  });
  it('finds the hours when every zone is at work', async () => {
    // Wednesday 14 January 2026: London is UTC+0, Kolkata UTC+5:30, so 09:00 to 12:30 London suits both (9 to 18).
    const slots = meetingSlots(2026, 1, 14, ['Europe/London', 'Asia/Kolkata'], 9, 18, 30);
    expect(slots).toHaveLength(48);
    expect(slots[18].local[1]).toMatchObject({ hour: 14, minute: 30, dayShift: 0, working: true });
    const w = meetingWindows(slots, 2);
    expect(w[0]).toEqual({ from: 18, to: 24 });
    // New York against Tokyo on the same day has no shared working hour.
    expect(meetingWindows(meetingSlots(2026, 1, 14, ['America/New_York', 'Asia/Tokyo']), 2)).toEqual([]);
    // Saturdays are not working days unless asked.
    expect(meetingWindows(meetingSlots(2026, 1, 17, ['Europe/London']), 1)).toEqual([]);
    expect(meetingWindows(meetingSlots(2026, 1, 17, ['Europe/London'], 9, 18, 60, true), 1)).toEqual([{ from: 9, to: 17 }]);
  });
  it('shows the planner beside the conversion', async () => {
    const o = await run(dates, 'timezone-converter', { when: '2026-01-14T10:00', from: 'Europe/London', to: 'Asia/Kolkata', extra: 'Berlin' });
    expect(kvRows(o)[0].value).toMatch(/15:30/);
    expect(row(o, 'Best meeting window').value).toBe('09:00 to 13:00 in Europe/London');
    const t = parts(o)[1].output as any;
    expect(t.columns).toHaveLength(5);
    expect(t.rows).toHaveLength(24);
    expect(t.rows[10][1]).toBe('15:30');
    expect(t.rows[10][4]).toBe('Everyone');
    expect(t.rows[0][0]).toBe('00:00 (off)');
  });
});

describe('body and fitness additions', () => {
  it('uses the other BMR equations', async () => {
    expect(bmrHarris('male', 70, 175, 30)).toBeCloseTo(1695.67, 1);
    expect(bmrKatch(70, 20)).toBeCloseTo(1579.6, 4);
    expect(bmiBandAsian(24)).toMatch(/Overweight/);
    expect(row(await run(health, 'bmi-calculator', { scale: 'asian' }), 'Band').value).toBe('Healthy weight');
    expect(row(await run(health, 'calorie-calculator'), 'Macros to maintain weight').value).toMatch(/g protein/);
  });
});

describe('charts', () => {
  it('picks round steps and draws every series', async () => {
    expect(niceStep(100, 5)).toBe(20);
    expect(niceStep(7, 5)).toBe(2);
    const svg = lineChartSvg({ title: 'A & B', xLabel: 'Year', series: [{ name: 'One', color: '#000', points: [[0, 0], [1, 10]] }, { name: 'Two', color: '#f00', points: [[0, 5], [1, 2]] }] });
    expect(svg.match(/<path /g)).toHaveLength(2);
    expect(svg).toContain('A &amp; B');
    expect(svg).not.toContain('NaN');
  });
});

import { chartData, chartOutput, chartPng, echartsOption, hasChart, interactiveCharts, interactiveHtml } from './_format';
describe('interactive charts', () => {
  const spec = { title: 'Balance <over> time', xLabel: 'Year', format: (n: number) => `$${n.toFixed(2)}`,
    series: [{ name: 'Balance', color: '#2563eb', fill: true, points: [[0, 1000], [1, 500.5], [2, 0]] as [number, number][] }, { name: 'Interest', color: '#d97706', dashed: true, points: [[0, 0], [1, 40], [2, 55]] as [number, number][] }] };
  it('prepares formatted values and a self-contained ECharts option', async () => {
    const d = chartData(spec);
    expect(d.series[0].data[1]).toEqual({ value: [1, 500.5], text: '$500.50', x: '1' });
    const o = echartsOption(d, true) as any;
    expect(o.series.map((s: any) => [s.type, s.name, s.lineStyle.type, !!s.areaStyle])).toEqual([['line', 'Balance', 'solid', true], ['line', 'Interest', 'dashed', false]]);
    expect(o.legend.selectedMode).toBe(true);
    expect(o.tooltip.trigger).toBe('axis');
    expect(o.tooltip.formatter([{ data: d.series[0].data[1], marker: '*', seriesName: 'A<b>' }])).toBe('<b>Year 1</b><br>*A&lt;b&gt;: <b>$500.50</b>');
    expect(o.yAxis.axisLabel.formatter(1_250_000)).toBe('1.25M');
    expect(o.yAxis.axisLabel.formatter(12_500)).toBe('12.5K');
    // The option builder runs inside the preview frame from its source text, so it must not rely on outside names.
    const rebuilt = new Function(`return (${echartsOption.toString()})`)()(d, false);
    expect(rebuilt.series).toHaveLength(2);
    expect(rebuilt.animation).toBe(false);
  });
  it('builds a page that loads ECharts from the app and falls back to the SVG', async () => {
    const html = interactiveHtml(spec, 'http://localhost/assets/echarts.common.min-abc.js');
    expect(html).toContain('<script src="http://localhost/assets/echarts.common.min-abc.js"></script>');
    expect(html).toContain('<div id="fallback"><svg');
    expect(html).toContain('echarts.init(el)');
    expect(html).toContain("type:'inside'");
    expect(html).toContain('"title":"Balance \\u003cover> time"');
    expect(html).not.toMatch(/cdn\.|unpkg|jsdelivr/);
    expect(interactiveHtml(spec, '')).not.toContain('<script');
  });
  it('upgrades chart outputs and leaves other outputs alone', async () => {
    const chart = chartOutput(spec, 'x.svg');
    expect(hasChart(chart)).toBe(true);
    expect(hasChart({ kind: 'code', value: '' })).toBe(false);
    const multi = await interactiveCharts({ kind: 'multi', parts: [{ title: 'Summary', output: { kind: 'kv', rows: [] } }, { title: 'Chart', output: chart }] }) as any;
    expect(multi.parts.map((p: any) => p.title).slice(0, 2)).toEqual(['Summary', 'Chart']);
    expect(multi.parts[1].output).toMatchObject({ kind: 'html', filename: 'x.svg' });
    expect(multi.parts[1].output.source.startsWith('<svg')).toBe(true);
    // jsdom has no canvas, so no PNG part is added here; in a browser "Chart (PNG)" follows the chart.
    expect(await chartPng(spec)).toBe(null);
  });
  it('the loan, mortgage, investment and savings calculators return their chart through it', async () => {
    for (const id of ['loan-calculator', 'mortgage-calculator', 'compound-interest', 'sip-calculator', 'savings-goal']) {
      const pending = mode(finance, id).run({ input: {}, files: {}, opt: preset(finance, id), api: {} as any, signal: new AbortController().signal });
      expect(pending, id).toBeInstanceOf(Promise);
      const chart = parts(await pending).find((p) => p.title === 'Chart')!.output as any;
      expect(chart.html, id).toContain('<svg');
      expect(chart.source.startsWith('<svg'), id).toBe(true);
    }
    expect(mode(finance, 'rule-of-72').run({ input: {}, files: {}, opt: defaults(mode(finance, 'rule-of-72')), api: {} as any, signal: new AbortController().signal })).not.toBeInstanceOf(Promise);
  });
});
