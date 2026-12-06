import { describe, expect, it } from 'vitest';
import { amortise, byYear, irr, levelPayment, paymentDate, periodRate, regularPayment, solve, type LoanInput } from '@/misc/loan';

const base: LoanInput = { principal: 300_000, annualRate: 6, periods: 360, frequency: 'monthly', startDate: '2025-01-15' };
const total = (rows: { [k: string]: any }[], k: string) => Math.round(rows.reduce((a, r) => a + r[k], 0) * 100) / 100;

describe('payment', () => {
  it('matches published figures', () => {
    expect(regularPayment(base)).toBe(1798.65);                                                        // 300,000 at 6% over 30 years
    expect(regularPayment({ ...base, principal: 200_000, annualRate: 5, periods: 180 })).toBe(1581.59); // 200,000 at 5% over 15 years
    expect(regularPayment({ ...base, principal: 25_000, annualRate: 7.5, periods: 60 })).toBe(500.95);  // 25,000 at 7.5% over 5 years
    expect(regularPayment({ ...base, principal: 12_000, annualRate: 0, periods: 24 })).toBe(500);
    // Canadian mortgage: 6% compounded semi-annually, paid monthly over 25 years
    expect(regularPayment({ ...base, principal: 100_000, periods: 300, compounding: 'semiannually' })).toBe(639.81);
  });
  it('handles other frequencies, compounding and a balloon', () => {
    const r = 0.06 / 26;
    expect(regularPayment({ ...base, frequency: 'fortnightly', periods: 780 })).toBeCloseTo((300_000 * r) / (1 - (1 + r) ** -780), 2);
    expect(periodRate(12, 'monthly')).toBeCloseTo(0.01, 12);
    expect(periodRate(12, 'annually', 'monthly')).toBeCloseTo(1.01 ** 12 - 1, 12);
    expect(periodRate(12, 'monthly', 'continuous')).toBeCloseTo(Math.exp(0.01) - 1, 12);
    expect(regularPayment({ ...base, principal: 100_000, periods: 60, balloon: 50_000 })).toBeCloseTo(1216.64, 1);
    expect(levelPayment(1000, 0, 10)).toBe(100);
  });
});

describe('schedule', () => {
  it('amortises to exactly zero and the parts add up', () => {
    const { rows, summary } = amortise(base);
    expect(rows).toHaveLength(360);
    expect(rows[0]).toMatchObject({ n: 1, date: '2025-02-15', interest: 1500, principal: 298.65, payment: 1798.65, balance: 299_701.35 });
    expect(rows[359].balance).toBe(0);
    expect(total(rows, 'principal')).toBe(300_000);
    expect(Math.abs(summary.totalInterest - 347_514.57)).toBeLessThan(2);     // published total interest
    expect(summary.totalPaid).toBeCloseTo(300_000 + summary.totalInterest, 2);
    expect(Math.abs(rows[359].payment - 1798.65)).toBeLessThan(5);            // the last payment absorbs the rounding
    for (const r of rows) expect(r.payment).toBeCloseTo(r.interest + r.principal, 2);
    expect(summary).toMatchObject({ payment: 1798.65, periods: 360, payoffDate: '2055-01-15', interestSaved: 0, periodsSaved: 0 });
    expect(summary.apr).toBeCloseTo(6, 2);
    expect(summary.effectiveRate).toBeCloseTo((1.005 ** 12 - 1) * 100, 2);
  });
  it('uses real payment dates', () => {
    expect([1, 2, 3, 13].map((k) => paymentDate('2025-01-31', k, 'monthly'))).toEqual(['2025-02-28', '2025-03-31', '2025-04-30', '2026-02-28']);
    expect(paymentDate('2024-01-31', 1, 'monthly')).toBe('2024-02-29');
    expect(paymentDate('2025-01-01', 2, 'fortnightly')).toBe('2025-01-29');
    expect(paymentDate('2025-12-30', 1, 'weekly')).toBe('2026-01-06');
    expect(paymentDate('2025-11-30', 1, 'quarterly')).toBe('2026-02-28');
    expect(paymentDate('2025-06-15', 3, 'annually')).toBe('2028-06-15');
  });
  it('shortens the loan with extra repayments and reports the saving', () => {
    const { rows, summary } = amortise({ ...base, extra: 100 });
    expect(rows).toHaveLength(313);                                           // -ln(1 - P r / 1898.65) / ln(1.005) = 312.9
    expect(summary.periodsSaved).toBe(47);
    expect(summary.interestSaved).toBeGreaterThan(50_000);
    expect(rows[312].balance).toBe(0);
    expect(total(rows, 'principal') + total(rows, 'extra')).toBeCloseTo(300_000, 2);
    const one = amortise({ ...base, oneOffs: [{ period: 12, amount: 20_000 }] });
    expect(one.rows[11].extra).toBe(20_000); expect(one.rows.length).toBeLessThan(360); expect(one.rows[20].payment).toBe(1798.65);
    const lower = amortise({ ...base, oneOffs: [{ period: 12, amount: 20_000 }], afterExtra: 'lower' });
    expect(lower.rows).toHaveLength(360); expect(lower.rows[20].payment).toBeLessThan(1700); expect(lower.rows[359].balance).toBe(0);
    const late = amortise({ ...base, extra: 100, extraFrom: 121 });
    expect(late.rows[119].extra).toBe(0); expect(late.rows[120].extra).toBe(100);
  });
  it('supports interest-only periods, a balloon and flat interest', () => {
    const io = amortise({ ...base, interestOnly: 24 });
    expect(io.rows[0]).toMatchObject({ payment: 1500, principal: 0, balance: 300_000 });
    expect(io.rows[24].payment).toBe(regularPayment({ ...base, interestOnly: 24 }));
    expect(io.rows[24].payment).toBeGreaterThan(1798.65); expect(io.rows[359].balance).toBe(0); expect(io.summary.payment).toBe(io.rows[24].payment);
    const b = amortise({ ...base, principal: 100_000, periods: 60, balloon: 50_000 });
    expect(b.rows[59]).toMatchObject({ balloon: 50_000, balance: 0 }); expect(b.summary.balloon).toBe(50_000);
    expect(total(b.rows, 'principal')).toBe(50_000);
    const flat = amortise({ ...base, principal: 12_000, annualRate: 10, periods: 24, method: 'flat' });
    expect(flat.rows[0]).toMatchObject({ interest: 100, principal: 500, payment: 600 });
    expect(flat.summary.totalInterest).toBe(2400); expect(flat.rows[23].balance).toBe(0);
    expect(flat.summary.apr).toBeGreaterThan(17);                             // a 10% flat rate costs about 17.9% a year
  });
  it('applies rate changes, fees and whole-unit currencies', () => {
    const v = amortise({ ...base, rateChanges: [{ period: 61, annualRate: 8 }] });
    expect(v.rows[59].payment).toBe(1798.65); expect(v.rows[60].rate).toBe(8); expect(v.rows[60].payment).toBeGreaterThan(2100); expect(v.rows[359].balance).toBe(0);
    const f = amortise({ ...base, upfrontFee: 3000, periodFee: 10 });
    expect(f.summary.totalFees).toBe(3000 + 3600); expect(f.rows[0].total).toBe(1808.65);
    expect(f.summary.apr).toBeGreaterThan(6.12); expect(f.summary.apr).toBeLessThan(6.2);
    expect(f.summary.totalPaid).toBeCloseTo(300_000 + f.summary.totalInterest + 6600, 2);
    const fin = amortise({ ...base, upfrontFee: 3000, financeFee: true });
    expect(fin.rows[0].interest).toBe(1515); expect(fin.summary.apr).toBeGreaterThan(6.05); expect(fin.summary.apr).toBeLessThan(6.12);   // the fee is repaid with interest
    const yen = amortise({ ...base, principal: 30_000_000, annualRate: 1.5, decimals: 0 });
    expect(Number.isInteger(yen.rows[0].payment)).toBe(true); expect(yen.rows[359].balance).toBe(0);
  });
  it('groups by calendar year', () => {
    const { rows, summary } = amortise(base);
    const years = byYear(rows);
    expect(years).toHaveLength(31); expect(years[0]).toMatchObject({ year: '2025', payments: 11 }); expect(years[30]).toMatchObject({ year: '2055', payments: 1, balance: 0 });
    expect(years.reduce((a, y) => a + y.interest, 0)).toBeCloseTo(summary.totalInterest, 1);
  });
  it('refuses input that cannot be a loan', () => {
    expect(() => amortise({ ...base, principal: 0 })).toThrow(/greater than zero/);
    expect(() => amortise({ ...base, periods: 0 })).toThrow(/at least one/);
    expect(() => amortise({ ...base, balloon: 300_000 })).toThrow(/balloon/);
    expect(() => amortise({ ...base, interestOnly: 360 })).toThrow(/interest-only/);
    expect(() => amortise({ ...base, payment: 1000 })).toThrow(/never be repaid/);
  });
});

describe('solving', () => {
  it('finds the amount, the rate and the term for a wanted payment', () => {
    const p = solve({ ...base, principal: 1 }, 'principal', 1798.65);
    expect(Math.abs(p.principal - 300_000)).toBeLessThan(1); expect(regularPayment(p)).toBeLessThanOrEqual(1798.65);
    expect(solve({ ...base, annualRate: 0 }, 'rate', 1798.65).annualRate).toBeCloseTo(6, 3);
    const t = solve({ ...base, periods: 1 }, 'term', 1898.65);
    expect(t.periods).toBe(313);
    const rows = amortise(t).rows;
    expect(rows).toHaveLength(313); expect(rows[0].payment).toBe(1898.65); expect(rows[312].payment).toBeLessThan(1898.65); expect(rows[312].balance).toBe(0);
    expect(solve(base, 'payment').payment).toBeUndefined();
    expect(() => solve(base, 'term', 1500)).toThrow(/only covers the interest/);
    expect(() => solve(base, 'rate', 500)).toThrow(/too low/);
    expect(() => solve(base, 'principal', 0)).toThrow(/Enter the payment/);
  });
  it('computes the internal rate of return', () => {
    expect(irr(1000, [1100])).toBeCloseTo(0.1, 8);
    expect(irr(1000, [500, 500])).toBe(0);
  });
});

/* ----- the screen itself, mounted with real data (editors and charts are stand-ins) ----- */
import { afterEach, beforeAll, vi } from 'vitest';
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('~/core/registry', () => ({ findEntry: () => undefined, getTool: () => undefined, allTools: () => [], allEntries: () => [], searchEntries: () => [], registerTools: () => {} }));
vi.mock('~/workbench/monaco', () => ({ monaco: {} }));
vi.mock('@monaco-editor/react', () => {
  const Stub = (p: { value?: string }) => createElement('pre', { 'data-testid': 'editor' }, p.value ?? '');
  return { default: Stub, Editor: Stub, DiffEditor: Stub, loader: { config: () => {} }, useMonaco: () => null };
});
vi.mock('echarts-for-react', () => ({ default: () => createElement('div', { 'data-testid': 'chart' }) }));

let root: Root | null = null; let host: HTMLElement | null = null;
// React flushes updates when an act() scope ends, so wait in short slices to let chains of effects run
const settle = async (ms = 1200) => { for (let t = 0; t < ms; t += 60) await act(async () => { await new Promise((r) => setTimeout(r, 60)); }); };
async function mountView(load: () => Promise<{ default: unknown }>, tabId: string) {
  const View = (await load()).default as ComponentType<{ tabId: string; fullscreen: boolean }>;
  host = document.createElement('div'); document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(View, { tabId, fullscreen: false })); });
  await settle();
  return host;
}
const editors = () => [...host!.querySelectorAll('[data-testid=editor]')].map((e) => e.textContent ?? '');
const click = async (label: string) => {
  const b = [...host!.querySelectorAll('button')].find((x) => x.textContent?.trim() === label || x.getAttribute('aria-label') === label);
  if (!b) throw new Error(`no button "${label}"`);
  await act(async () => { b.click(); }); await settle(300);
};
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  delete (globalThis as any).Worker; // the JSON client then runs its engine inline
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView ??= () => {};
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as any;
});
afterEach(async () => { if (root) await act(async () => { root!.unmount(); }); host?.remove(); root = null; host = null; localStorage.clear(); });

describe('the screen', () => {
  it('shows the payment, totals and a virtualised schedule for the default loan', async () => {
    const h = await mountView(() => import('./_views/RepaymentCalculator'), 'loan1');
    expect(h.textContent).toContain('$1,798.65'); expect(h.textContent).toContain('360 payments');
    expect(h.textContent).toMatch(/APR 6\.00%/); expect(h.textContent).toContain('Total interest');
    expect(h.textContent).toContain('299,701.35');                           // balance after the first payment
    expect(h.querySelectorAll('.font-mono.tabular-nums.absolute').length).toBeLessThan(80);   // only the visible rows are in the page
    await click('By year');
    expect(h.textContent).toContain('Payments'); expect(h.textContent).toContain(String(new Date().getFullYear() + 30));
    await click('Chart');
    expect(h.querySelector('[data-testid=chart]')).not.toBeNull();
    await click('Compare');
    expect(h.textContent).toContain('Scenario A'); expect(h.textContent).toContain('Difference');
    await settle(600);
    const data = JSON.parse(localStorage.getItem('devvy:legacy:loan1')!).data;
    expect(data.scenarios).toHaveLength(2); expect(data).not.toHaveProperty('schedule');
  });
});
