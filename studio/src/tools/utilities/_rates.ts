/**
 * Exchange rates for the currency converter.
 *
 * Source: Frankfurter (frankfurter.dev), a free public service with no key and no sign-up, which publishes the
 * euro foreign exchange reference rates set by the European Central Bank each working day at about 16:00 CET.
 * They are reference rates for information, not rates anyone can trade at.
 *
 * The request goes through the Devvy backend's HTTP proxy when the backend is running (so it works in the
 * desktop app and behind strict browser settings); otherwise the browser asks the service directly. The last
 * answer is kept on this device and reused, and when nothing can be reached the converter still works from
 * that copy or from a rate typed by hand.
 */
import type { ApiClient } from '~/platform/api';

export interface Rates { /** The day the rates were set (yyyy-mm-dd). */ date: string; /** Units of each currency for one euro; EUR itself is 1. */ rates: Record<string, number>; /** When this device received them (ms since 1970). */ fetched: number }
export type RatesVia = 'backend' | 'direct' | 'cache' | 'stale cache';
export interface RatesResult extends Rates { via: RatesVia; /** Why a stored copy was used instead of a fresh one. */ problem?: string }

export const RATES_SOURCE = 'European Central Bank euro reference rates, served by Frankfurter (frankfurter.dev)';
export const RATES_HOSTS = ['https://api.frankfurter.dev/v1', 'https://api.frankfurter.app'];
/** The currencies the ECB publishes a reference rate for, plus the euro. */
export const CURRENCY_NAMES: Record<string, string> = {
  EUR: 'Euro', USD: 'US dollar', GBP: 'British pound', JPY: 'Japanese yen', CHF: 'Swiss franc', AUD: 'Australian dollar', CAD: 'Canadian dollar', CNY: 'Chinese yuan',
  INR: 'Indian rupee', HKD: 'Hong Kong dollar', SGD: 'Singapore dollar', NZD: 'New Zealand dollar', SEK: 'Swedish krona', NOK: 'Norwegian krone', DKK: 'Danish krone',
  PLN: 'Polish zloty', CZK: 'Czech koruna', HUF: 'Hungarian forint', RON: 'Romanian leu', BGN: 'Bulgarian lev', ISK: 'Icelandic krona', TRY: 'Turkish lira', ILS: 'Israeli shekel',
  ZAR: 'South African rand', BRL: 'Brazilian real', MXN: 'Mexican peso', KRW: 'South Korean won', IDR: 'Indonesian rupiah', MYR: 'Malaysian ringgit', PHP: 'Philippine peso', THB: 'Thai baht',
};
/** Decimal places normally used for amounts in each currency. */
export const currencyDecimals = (code: string): number => (['JPY', 'KRW', 'IDR', 'ISK', 'HUF'].includes(code) ? 0 : 2);

const KEY = 'devvy:currency:rates';
/** A fresh copy is asked for when the stored one is older than this. The ECB publishes once per working day. */
export const FRESH_MS = 6 * 60 * 60 * 1000;
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

type Store = { latest?: Rates; dated?: Record<string, Rates> };
function readStore(): Store { try { const j = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return j && typeof j === 'object' ? j : {}; } catch { return {}; } }
function writeStore(s: Store) {
  try {
    // Historical rates never change, so they are kept; only the 30 most recently used dates, to stay small.
    const dated = Object.entries(s.dated ?? {}).sort((a, b) => b[1].fetched - a[1].fetched).slice(0, 30);
    localStorage.setItem(KEY, JSON.stringify({ latest: s.latest, dated: Object.fromEntries(dated) }));
  } catch { /* storage blocked: the converter works without the cache */ }
}
export const clearRatesCache = () => { try { localStorage.removeItem(KEY); } catch { /* nothing to clear */ } };

/** Check and tidy what the service sent. Throws when it is not a table of rates. */
export function parseRates(body: unknown, now = Date.now()): Rates {
  const j = body as { date?: unknown; base?: unknown; rates?: unknown };
  if (!j || typeof j !== 'object' || typeof j.date !== 'string' || !isDate(j.date) || !j.rates || typeof j.rates !== 'object') throw new Error('The rates service sent an answer that is not a table of rates.');
  if (j.base !== undefined && j.base !== 'EUR') throw new Error('The rates service answered for a different base currency than was asked for.');
  const rates: Record<string, number> = { EUR: 1 };
  for (const [code, v] of Object.entries(j.rates as Record<string, unknown>)) if (/^[A-Z]{3}$/.test(code) && typeof v === 'number' && isFinite(v) && v > 0) rates[code] = v;
  if (Object.keys(rates).length < 5) throw new Error('The rates service sent an answer with almost no rates in it.');
  return { date: j.date, rates, fetched: now };
}

const path = (host: string, date: string) => (host.endsWith('/v1') ? `${host}/${date || 'latest'}?base=EUR` : `${host}/${date || 'latest'}?from=EUR`);

async function viaBackend(api: ApiClient, url: string, signal?: AbortSignal): Promise<unknown> {
  const r = await api.json<{ status: number; body: string }>('POST', '/studio/http/send', { method: 'GET', url, headers: { Accept: 'application/json' }, timeout: 15, follow_redirects: true, store_cookies: false, send_cookies: false }, signal);
  if (r.status !== 200) throw new Error(`The rates service answered ${r.status}.`);
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(r.body), (c) => c.charCodeAt(0))));
}
async function direct(url: string, signal?: AbortSignal): Promise<unknown> {
  const timeout = AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined;
  const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: signal ?? timeout, credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!res.ok) throw new Error(`The rates service answered ${res.status}.`);
  return res.json();
}

/**
 * Rates for a date ("" for the latest). Order: a fresh stored copy; the backend proxy; a direct request; an old
 * stored copy with a note. Throws only when there is no copy at all and nothing could be reached.
 */
export async function getRates(api: ApiClient | null, date = '', o: { signal?: AbortSignal; now?: number; force?: boolean } = {}): Promise<RatesResult> {
  const now = o.now ?? Date.now();
  if (date && !isDate(date)) throw new Error('Write the date as yyyy-mm-dd.');
  if (date && date < '1999-01-04') throw new Error('The European Central Bank reference rates start on 4 January 1999.');
  const store = readStore();
  const stored = date ? store.dated?.[date] : store.latest;
  if (stored && !o.force && (date || now - stored.fetched < FRESH_MS)) return { ...stored, via: 'cache' };
  let problem = '';
  for (const host of RATES_HOSTS) {
    const url = path(host, date);
    for (const how of ['backend', 'direct'] as const) {
      if (how === 'backend' && !api) continue;
      if (o.signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      try {
        const got = parseRates(how === 'backend' ? await viaBackend(api!, url, o.signal) : await direct(url, o.signal), now);
        if (date) store.dated = { ...(store.dated ?? {}), [date]: got }; else store.latest = got;
        writeStore(store);
        return { ...got, via: how };
      } catch (e) {
        if ((e as Error)?.name === 'AbortError' && o.signal?.aborted) throw e;
        problem = (e as Error)?.message || 'the rates service could not be reached';
      }
    }
  }
  if (stored) return { ...stored, via: 'stale cache', problem };
  throw new Error(`Exchange rates could not be fetched (${problem}). This device has no saved copy yet. Check the connection, or switch "Rate" to "A rate I type in" to convert with your own rate.`);
}

/** How many units of `to` one unit of `from` buys, from a table of euro rates. */
export function crossRate(rates: Record<string, number>, from: string, to: string): number {
  const a = rates[from], b = rates[to];
  if (!a) throw new Error(`There is no reference rate for ${from} on this date.`);
  if (!b) throw new Error(`There is no reference rate for ${to} on this date.`);
  return b / a;
}
/** A rate with enough digits to be useful whatever its size: 0.0001234, 1.0842, 151.32, 16,250. */
export function rateText(r: number): string {
  if (!isFinite(r) || r <= 0) return '-';
  const digits = r >= 1000 ? 2 : r >= 10 ? 4 : r >= 0.1 ? 5 : Math.min(10, 5 - Math.floor(Math.log10(r)));
  return r.toFixed(digits).replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
}
