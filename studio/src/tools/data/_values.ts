/**
 * Reading amounts, dates and document numbers the way people around the world write them, for the
 * Reconcile & Match and Ageing tools. Everything here is pure and runs in a worker as well as on the page.
 *
 * - Amounts: decimal point or decimal comma, any thousands separator (1,234.56 · 1.234,56 · 1 234,56 ·
 *   1'234.56 · 1,23,456.78), currency signs and codes, brackets, a trailing minus and DR / CR.
 * - Dates: ISO (2024-03-31), day first (31/03/2024, 31.03.24), month first (03/31/2024), month names
 *   (31 Mar 2024, Mar 31, 2024, 31-Mar-24), compact 20240331 and Excel serial numbers.
 */

export type Decimal = 'point' | 'comma';
export type DateOrder = 'dmy' | 'mdy' | 'ymd';

const SEPS = /[\s   '’`]/g;
const CODES = 'USD|EUR|GBP|INR|JPY|CNY|RMB|AUD|CAD|CHF|NZD|SGD|HKD|ZAR|SEK|NOK|DKK|ISK|PLN|CZK|HUF|RON|BGN|BRL|MXN|ARS|CLP|COP|PEN|UYU|AED|SAR|QAR|KWD|BHD|OMR|JOD|EGP|NGN|KES|GHS|MAD|TND|TRY|RUB|UAH|ILS|THB|MYR|IDR|PHP|VND|KRW|TWD|PKR|BDT|LKR|NPR|RS\\.?|RM|R\\$|KR\\.?|ZŁ|ZL|FR\\.?|LEI|KČ|KC|FT|TL|DH|SH|R';
const CURRENCY_WORD = new RegExp(`^(?:${CODES})\\s*|\\s*(?:${CODES})$`, 'i');

/** An amount from a cell, or NaN. `decimal` decides a lone separator followed by exactly three digits (1,234 or 1.234). */
export function parseAmount(raw: unknown, decimal: Decimal = 'point'): number {
  if (typeof raw === 'number') return raw;
  let s = String(raw ?? '').trim();
  if (!s) return NaN;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1).trim(); }
  const drcr = /\s*(?<![a-z])(dr|cr|db|debit|credit)\.?$/i.exec(s);
  if (drcr) { if (/^d/i.test(drcr[1])) neg = !neg; s = s.slice(0, drcr.index).trim(); }
  s = s.replace(/[−‒–—]/g, '-').replace(/\p{Sc}/gu, ' ').trim();
  for (let i = 0; i < 2; i++) s = s.replace(CURRENCY_WORD, '').trim();
  if (s.endsWith('-')) { neg = !neg; s = s.slice(0, -1).trim(); }
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1).trim(); } else if (s.startsWith('+')) s = s.slice(1).trim();
  if (/^\(.*\)$/.test(s)) { neg = !neg; s = s.slice(1, -1).trim(); }
  s = s.replace(SEPS, '');
  if (!/^[0-9.,]*[0-9][0-9.,]*$/.test(s)) return NaN;
  const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
  let n: number;
  if (lastDot >= 0 && lastComma >= 0) {
    n = lastDot > lastComma ? Number(s.replace(/,/g, '')) : Number(s.replace(/\./g, '').replace(',', '.'));
  } else if (lastComma >= 0 || lastDot >= 0) {
    const sep = lastComma >= 0 ? ',' : '.';
    const count = s.split(sep).length - 1;
    const tail = s.length - 1 - s.lastIndexOf(sep);
    const isDecimal = count === 1 && (tail !== 3 || (sep === ',' ? decimal === 'comma' : decimal === 'point'));
    n = isDecimal ? Number(s.replace(sep, '.')) : Number(s.split(sep).join(''));
  } else n = Number(s);
  if (!Number.isFinite(n)) return NaN;
  return neg ? -n : n;
}

/** Whether a column writes decimals with a point or a comma, from the values that are not ambiguous. Point when nothing tells. */
export function detectDecimal(values: Iterable<unknown>, limit = 5000): Decimal {
  let point = 0, comma = 0, seen = 0;
  for (const v of values) {
    if (typeof v === 'number') { point++; continue; }
    const s = String(v ?? '').replace(SEPS, '');
    if (!s) continue;
    if (++seen > limit) break;
    const d = s.lastIndexOf('.'), c = s.lastIndexOf(',');
    if (d >= 0 && c >= 0) { if (d > c) point++; else comma++; continue; }
    const m = /([.,])(\d+)\D*$/.exec(s);
    if (!m) continue;
    const sep = m[1], count = s.split(sep).length - 1;
    if (count > 1) { if (sep === '.') comma++; else point++; continue; }
    if (m[2].length !== 3) { if (sep === '.') point++; else comma++; }
  }
  return comma > point ? 'comma' : 'point';
}

/** Whole cents (or the smallest unit at two decimals). */
export const toCents = (n: number) => Math.round(n * 100);
/** 1234.5 → "1234.50"; -5 → "-5.00". */
export const money = (cents: number) => (cents < 0 ? '-' : '') + (Math.abs(cents) / 100).toFixed(2);

// ---- dates ---------------------------------------------------------------------------------------

const MONTHS: Record<string, number> = {};
const NAMES: [number, string[]][] = [
  [1, ['jan', 'january', 'janv', 'janvier', 'januar', 'ene', 'enero', 'gen', 'jänner']],
  [2, ['feb', 'february', 'fev', 'févr', 'fevr', 'février', 'februar', 'febrero', 'febbraio']],
  [3, ['mar', 'march', 'mars', 'märz', 'mär', 'marz', 'marzo', 'mrt']],
  [4, ['apr', 'april', 'avr', 'avril', 'abr', 'abril', 'aprile']],
  [5, ['may', 'mai', 'mayo', 'mag', 'maggio', 'mei']],
  [6, ['jun', 'june', 'juin', 'juni', 'junio', 'giu', 'giugno']],
  [7, ['jul', 'july', 'juil', 'juillet', 'juli', 'julio', 'lug', 'luglio']],
  [8, ['aug', 'august', 'aout', 'août', 'ago', 'agosto']],
  [9, ['sep', 'sept', 'september', 'septembre', 'septiembre', 'set', 'settembre']],
  [10, ['oct', 'october', 'octobre', 'okt', 'oktober', 'octubre', 'ott', 'ottobre']],
  [11, ['nov', 'november', 'novembre', 'noviembre']],
  [12, ['dec', 'december', 'déc', 'decembre', 'décembre', 'dez', 'dezember', 'dic', 'diciembre', 'dicembre']],
];
for (const [m, list] of NAMES) for (const n of list) MONTHS[n] = m;
const monthOf = (s: string) => MONTHS[s.toLowerCase().replace(/\.$/, '')];

const DAY_MS = 86_400_000;
const year4 = (y: number, len: number) => (len <= 2 ? (y < 70 ? 2000 + y : 1900 + y) : y);
function dayNumber(y: number, m: number, d: number): number {
  if (!(m >= 1 && m <= 12 && d >= 1 && y >= 1900 && y <= 2200)) return NaN;
  const t = Date.UTC(y, m - 1, d);
  if (new Date(t).getUTCDate() !== d) return NaN;
  return t / DAY_MS;
}

const ISO = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:$|[T\s])/;
const NUMERIC = /^(\d{1,2})[-/.\s](\d{1,2})[-/.\s](\d{2}|\d{4})(?:$|[T\s,])/;
const D_MON_Y = /^(\d{1,2})(?:st|nd|rd|th)?[-/.\s]*([\p{L}]{3,}\.?)[-/.\s,]*(\d{2}|\d{4})(?:$|[T\s])/u;
const MON_D_Y = /^(?:[\p{L}]+,?\s+)?([\p{L}]{3,}\.?)[-/.\s]*(\d{1,2})(?:st|nd|rd|th)?,?[-/.\s]*(\d{2}|\d{4})(?:$|[T\s])/u;

/**
 * A date as a whole day number (days since 1970-01-01, UTC), or NaN. Numeric dates such as 03/04/2024
 * are read in `order`; ISO dates and dates with month names are always read correctly.
 */
export function parseDay(raw: unknown, order: DateOrder = 'dmy'): number {
  if (typeof raw === 'number') return raw > 20000 && raw < 80000 ? Math.floor(raw) - 25569 : NaN;
  const s = String(raw ?? '').trim();
  if (!s) return NaN;
  let m = ISO.exec(s);
  if (m) return dayNumber(+m[1], +m[2], +m[3]);
  if (/^(19|20)\d{6}$/.test(s)) return dayNumber(+s.slice(0, 4), +s.slice(4, 6), +s.slice(6, 8));
  if (/^\d{5}(\.\d+)?$/.test(s)) { const n = Number(s); return n > 20000 && n < 80000 ? Math.floor(n) - 25569 : NaN; }
  m = NUMERIC.exec(s);
  if (m) {
    const a = +m[1], b = +m[2], y = year4(+m[3], m[3].length);
    if (order === 'ymd') return m[3].length === 2 ? dayNumber(year4(a, 2), b, +m[3]) : NaN;
    return order === 'mdy' ? dayNumber(y, a, b) : dayNumber(y, b, a);
  }
  m = /^(\d{2})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m && order === 'ymd') return dayNumber(year4(+m[1], 2), +m[2], +m[3]);
  m = D_MON_Y.exec(s);
  if (m && monthOf(m[2])) return dayNumber(year4(+m[3], m[3].length), monthOf(m[2]), +m[1]);
  m = MON_D_Y.exec(s);
  if (m && monthOf(m[1])) return dayNumber(year4(+m[3], m[3].length), monthOf(m[1]), +m[2]);
  return NaN;
}

/** Day first or month first, from numeric dates whose first or second part is above 12. Day first when nothing tells. */
export function detectDateOrder(values: Iterable<unknown>, limit = 5000): DateOrder {
  let dmy = 0, mdy = 0, ymd = 0, seen = 0;
  for (const v of values) {
    if (typeof v !== 'string' || !v) continue;
    if (++seen > limit) break;
    const m = NUMERIC.exec(v.trim());
    if (m) { if (+m[1] > 12 && +m[2] <= 12) dmy++; else if (+m[2] > 12 && +m[1] <= 12) mdy++; continue; }
    const y = /^(\d{2})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(v.trim());
    if (y && +y[1] > 31) ymd++;
  }
  if (ymd > dmy && ymd > mdy) return 'ymd';
  return mdy > dmy ? 'mdy' : 'dmy';
}

/** Day number → 2024-03-31. */
export function isoDay(day: number): string {
  if (!Number.isFinite(day)) return '';
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}
/** Today as a day number in the device's time zone. */
export function today(): number {
  const d = new Date();
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS;
}

// ---- document numbers ----------------------------------------------------------------------------

const DOC_PREFIX = /^(?:tax\s*invoice|invoice|inv|bill|doc(?:ument)?|ref(?:erence)?|credit\s*note|cn|debit\s*note|dn|order|ord|po|so|no|number|nr|num|n[°º])\b[\s.:#\-_/]*/i;

/**
 * A document number reduced to what identifies it, so "INV-00042", "inv 42" and "#0042" agree:
 * prefixes such as INV, Invoice No. and Bill are dropped, then punctuation and spaces, then leading zeros.
 */
export function normaliseDocNumber(raw: string): string {
  let s = String(raw ?? '').trim();
  for (let i = 0; i < 3; i++) { const next = s.replace(DOC_PREFIX, ''); if (next === s || !next) break; s = next; }
  s = s.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, '').toUpperCase();
  const stripped = s.replace(/^0+(?=.)/, '');
  return stripped;
}
/** The last run of digits, without leading zeros: "INV/24-25/0042" → "42". Empty when there is none. */
export function trailingNumber(raw: string): string {
  const m = /(\d+)\D*$/.exec(String(raw ?? ''));
  return m ? m[1].replace(/^0+(?=.)/, '') : '';
}
