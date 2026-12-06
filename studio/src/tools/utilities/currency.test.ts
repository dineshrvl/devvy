import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withDefaults } from '~/core/runner';
import { Idle, type Mode } from '~/core/types';
import { BackendDown } from '~/platform/api';
import tool from './currency';
import { CURRENCY_NAMES, FRESH_MS, clearRatesCache, crossRate, getRates, parseRates, rateText } from './_rates';

const ECB = { amount: 1, base: 'EUR', date: '2026-12-04', rates: { USD: 1.085, GBP: 0.86, JPY: 162.4, INR: 91.2, CHF: 0.95, AUD: 1.66 } };
const b64 = (v: unknown) => btoa(JSON.stringify(v));
/** A stand-in for the backend: answers /studio/http/send as the real proxy does, or is switched off. */
function backend(answer: unknown = ECB, status = 200) {
  const calls: any[] = [];
  const api: any = { json: vi.fn(async (_m: string, path: string, body: any) => { calls.push({ path, body }); return { status, body: b64(answer) }; }) };
  return { api, calls };
}
const down: any = { json: vi.fn(async () => { throw new BackendDown(); }) };
const mode = tool.modes![0] as Mode;
const run = (opt: Record<string, unknown>, api: any) => mode.run({ input: {}, files: {}, opt: { ...withDefaults(mode), ...opt }, api, signal: new AbortController().signal }) as Promise<any>;
const rows = (o: any) => (o.kind === 'multi' ? o.parts[0].output.rows : o.rows) as { label: string; value: string; hint?: string }[];
const row = (o: any, label: string) => rows(o).find((r) => r.label === label)!;

beforeEach(() => { clearRatesCache(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('exchange rates', () => {
  it('reads a table of rates and refuses anything else', () => {
    const r = parseRates(ECB, 5);
    expect(r).toEqual({ date: '2026-12-04', fetched: 5, rates: { EUR: 1, ...ECB.rates } });
    expect(() => parseRates({ message: 'not found' })).toThrow(/not a table of rates/);
    expect(() => parseRates({ ...ECB, base: 'USD' })).toThrow(/different base currency/);
    expect(() => parseRates({ date: '2026-12-04', rates: { USD: 'x', ZZ: 1 } })).toThrow(/almost no rates/);
    expect(parseRates({ ...ECB, rates: { ...ECB.rates, BAD: -1, usd: 2 } }).rates.BAD).toBeUndefined();
  });
  it('crosses two currencies through the euro and prints rates with useful precision', () => {
    const { rates } = parseRates(ECB);
    expect(crossRate(rates, 'EUR', 'USD')).toBe(1.085);
    expect(crossRate(rates, 'USD', 'INR')).toBeCloseTo(91.2 / 1.085, 12);
    expect(crossRate(rates, 'USD', 'USD')).toBe(1);
    expect(() => crossRate(rates, 'USD', 'THB')).toThrow('There is no reference rate for THB on this date.');
    expect([rateText(84.05529954), rateText(0.921658986), rateText(16250.4), rateText(0.00006153), rateText(1), rateText(0)]).toEqual(['84.0553', '0.92166', '16250.4', '0.00006153', '1', '-']);
  });
  it('asks the backend proxy first, with only the date in the address, and saves the answer', async () => {
    const { api, calls } = backend();
    const r = await getRates(api, '', { now: 1000 });
    expect(r).toMatchObject({ via: 'backend', date: '2026-12-04', fetched: 1000 });
    expect(calls).toHaveLength(1);
    expect(calls[0].path).toBe('/studio/http/send');
    expect(calls[0].body).toMatchObject({ method: 'GET', url: 'https://api.frankfurter.dev/v1/latest?base=EUR', send_cookies: false });
    // Within six hours the saved copy answers and nothing is fetched.
    expect((await getRates(api, '', { now: 1000 + FRESH_MS - 1 })).via).toBe('cache');
    expect(calls).toHaveLength(1);
    expect((await getRates(api, '', { now: 1000 + FRESH_MS + 1 })).via).toBe('backend');
    expect((await getRates(api, '', { now: 2000, force: true })).via).toBe('backend');
    expect(calls).toHaveLength(3);
  });
  it('falls back to a direct request when the backend is not running', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ECB }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await getRates(down, '');
    expect(r.via).toBe('direct');
    expect((fetchMock.mock.calls[0] as any[])[0]).toBe('https://api.frankfurter.dev/v1/latest?base=EUR');
    expect((fetchMock.mock.calls[0] as any[])[1]).toMatchObject({ credentials: 'omit' });
  });
  it('tries the second address, then uses an old saved copy, then says plainly that nothing is available', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (u: string) => { urls.push(u); if (u.includes('frankfurter.app')) return { ok: true, status: 200, json: async () => ECB }; throw new TypeError('Failed to fetch'); }));
    expect((await getRates(null, '', { now: 10 })).via).toBe('direct');
    expect(urls).toEqual(['https://api.frankfurter.dev/v1/latest?base=EUR', 'https://api.frankfurter.app/latest?from=EUR']);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const stale = await getRates(down, '', { now: 10 + FRESH_MS * 10 });
    expect(stale).toMatchObject({ via: 'stale cache', date: '2026-12-04', problem: 'Failed to fetch' });
    clearRatesCache();
    await expect(getRates(down, '')).rejects.toThrow(/could not be fetched \(Failed to fetch\)\. This device has no saved copy yet\..*A rate I type in/);
  });
  it('keeps rates of past dates for good and validates the date', async () => {
    const { api, calls } = backend({ ...ECB, date: '2020-03-13' });
    expect((await getRates(api, '2020-03-14', { now: 1 })).date).toBe('2020-03-13');
    expect(calls[0].body.url).toBe('https://api.frankfurter.dev/v1/2020-03-14?base=EUR');
    expect((await getRates(api, '2020-03-14', { now: 1 + FRESH_MS * 1000 })).via).toBe('cache');
    await expect(getRates(api, '1998-12-31')).rejects.toThrow(/start on 4 January 1999/);
    await expect(getRates(api, '14/03/2020')).rejects.toThrow(/yyyy-mm-dd/);
    const bad = backend({ message: 'not found' }, 404);
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })));
    await expect(getRates(bad.api, '2021-01-01')).rejects.toThrow(/could not be fetched \(The rates service answered 404\.\)/);
  });
});

describe('currency converter', () => {
  it('converts with the fetched rate and shows the date, source and how it was fetched', async () => {
    const { api } = backend();
    const o = await run({ amount: 100, from: 'USD', to: 'EUR' }, api);
    expect(rows(o)[0]).toMatchObject({ label: '100.00 USD =', value: '92.17 EUR', hint: 'US dollar to Euro' });
    expect(row(o, 'Rate').value).toBe('1 USD = 0.92166 EUR');
    expect(row(o, 'Inverse rate').value).toBe('1 EUR = 1.085 USD');
    expect(row(o, 'Rates date').value).toBe('2026-12-04');
    expect(row(o, 'Rate source').value).toMatch(/European Central Bank.*Frankfurter/);
    expect(row(o, 'Fetched').value).toMatch(/^Fetched just now through the Devvy backend \(less than a minute ago\)$/);
    const table = o.parts[1];
    expect(table.title).toBe('All currencies');
    expect(table.output.rows.find((r: string[]) => r[0] === 'INR')).toEqual(['INR', 'Indian rupee', '84.0553', '8405.53']);
    expect(table.output.rows.find((r: string[]) => r[0] === 'JPY')![3]).toBe('14968');
    expect(table.output.rows.some((r: string[]) => r[0] === 'USD' || r[0] === 'THB')).toBe(false);
    expect((await run({ amount: 100, from: 'USD', to: 'EUR' }, api)).parts[0].output.rows.find((r: any) => r.label === 'Fetched').value).toMatch(/^From the copy saved on this device/);
  });
  it('rounds to the currency, applies a fee and the number format', async () => {
    const { api } = backend();
    const o = await run({ amount: 2500000, from: 'INR', to: 'JPY', fee: 2, numfmt: 'indian' }, api);
    expect(rows(o)[0].label).toBe('25,00,000.00 INR =');
    expect(rows(o)[0].value).toBe('43,62,719 JPY');
    expect(rows(o)[0].hint).toBe('After the 2 % fee. Before the fee: 44,51,754 JPY');
    expect(row(o, 'Fee').value).toBe('89,035 JPY');
    expect(row(o, 'Rate after the fee').value).toBe('1 INR = 1.74509 JPY');
    expect(rows(await run({ amount: 5, from: 'CHF', to: 'CHF' }, api))[0].value).toBe('5.00 CHF');
  });
  it('works with a typed rate without fetching anything', async () => {
    const api: any = { json: vi.fn(async () => { throw new Error('must not be called'); }) };
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('must not be called'); }));
    const o = await run({ amount: 250, from: 'USD', to: 'INR', source: 'manual', rate: 83.5 }, api);
    expect(o.kind).toBe('kv');
    expect(rows(o)[0]).toMatchObject({ label: '250.00 USD =', value: '20,875.00 INR' });
    expect(row(o, 'Rate source')).toEqual({ label: 'Rate source', value: 'Typed in by you', hint: 'No rates were fetched' });
    expect(api.json).not.toHaveBeenCalled();
    await expect(run({ source: 'manual', rate: 0 }, api)).rejects.toThrow(/Enter the rate/);
  });
  it('says so when it is offline with an old copy, and explains what to do with none', async () => {
    const { api } = backend();
    await run({}, api);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 3 * 24 * 3600 * 1000);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const o = await run({}, down);
    expect(row(o, 'Fetched').value).toBe('From an older copy saved on this device, because the service could not be reached (3 days ago)');
    expect(row(o, 'Fetched').hint).toMatch(/could not be reached: Failed to fetch/);
    expect(row(o, 'Rates date').value).toBe('2026-12-04');
    clearRatesCache();
    await expect(run({}, down)).rejects.toThrow(/no saved copy yet/);
  });
  it('validates input and is documented', async () => {
    await expect(run({ amount: '' }, down)).rejects.toBeInstanceOf(Idle);
    await expect(run({ amount: -1 }, down)).rejects.toThrow(/cannot be negative/);
    const { api } = backend();
    await expect(run({ from: 'USD', to: 'THB' }, api)).rejects.toThrow('There is no reference rate for THB on this date.');
    expect(mode.usesBackendWhenAvailable).toBe(true);
    expect(mode.id).toBe('currency-converter');
    expect(mode.help!.notes!.join(' ')).toMatch(/European Central Bank, fetched from Frankfurter \(api\.frankfurter\.dev\)/);
    expect(Object.keys(CURRENCY_NAMES)).toHaveLength(31);
  });
});
