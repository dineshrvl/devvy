import { describe, expect, it } from 'vitest';
import {
  amountToWords, bigToExp, CURRENCIES, factorial, factorise, fracDecimal, fracOp, fracText, fromRoman, gcdBig, intToWords, isPrime, lcmBig, mixedText, modPow,
  numberToWords, parseBig, parseFraction, primePowers, toOrdinalWords, toRoman,
} from './_number';
import {
  addMonths, addWorkingDays, calendarDiff, clockText, dayOfYear, dayText, diffText, durationWords, isoDuration, isoWeek, offsetText, parseDay, parseDuration, parseHolidays,
  sumDurations, workingDays, zonedToInstant, zoneOffset,
} from './_dates';
import datesTool, { isoForms, parseAnyDate, plural, relativeText } from './dates';
import { cdAdd, cdLeft, cdNew, cdToggle, clock, lapRows, nextPhase, spanParts, swElapsed, swLap, swNew, swToggle, tapTempo, tempoName } from './_clocks';
import { applyFade, encodeWav, makeLoop, nearestNote, renderNoise, renderTone } from './_audio';
import { randomBelow, randomFloat, shuffle, sig } from './_util';
import { diceRange, hslToRgb, parseDice, randomInts, rgbToHsl, rollDice, toHex } from './random';
import { describeQr } from './codes';
import { checkEan, checkUpc, contrastRatio, gs1CheckDigit, vcard, wifiPayload } from './_codesRun';
import { createEngine, normalise } from './_calcEngine';

const B = String.fromCharCode(92); // one backslash
const usd = CURRENCIES.find((c) => c.code === 'USD')!, inr = CURRENCIES.find((c) => c.code === 'INR')!, jpy = CURRENCIES.find((c) => c.code === 'JPY')!, gbp = CURRENCIES.find((c) => c.code === 'GBP')!;

describe('whole numbers', () => {
  it('finds gcd and lcm of big values', () => {
    expect(gcdBig(84n, 126n)).toBe(42n);
    expect(lcmBig(4n, 6n)).toBe(12n);
    expect(gcdBig(2n ** 100n, 2n ** 60n * 3n)).toBe(2n ** 60n);
    expect(parseBig('1,234')).toBe(1234n);
    expect(() => parseBig('1.5')).toThrow(/whole number/);
  });
  it('tests primality exactly', () => {
    expect([0n, 1n, 2n, 3n, 4n, 97n, 561n, 7919n].map(isPrime)).toEqual([false, false, true, true, false, true, false, true]);
    expect(isPrime(2147483647n)).toBe(true);
    expect(isPrime(18446744073709551557n)).toBe(true); // largest prime below 2^64
    expect(isPrime(18446744073709551556n)).toBe(false);
    expect(isPrime(3215031751n)).toBe(false); // strong pseudoprime to bases 2, 3, 5, 7
    expect(modPow(4n, 13n, 497n)).toBe(445n);
  });
  it('factorises, including large semiprimes and prime squares', () => {
    expect(factorise(360n)).toEqual([2n, 2n, 2n, 3n, 3n, 5n]);
    expect(primePowers(360n)).toEqual([[2n, 3], [3n, 2], [5n, 1]]);
    expect(factorise(600851475143n)).toEqual([71n, 839n, 1471n, 6857n]);
    expect(factorise(1000003n * 1000003n)).toEqual([1000003n, 1000003n]);
    expect(factorise(2147483647n * 4294967311n)).toEqual([2147483647n, 4294967311n]);
    expect(factorise(1n)).toEqual([]);
    expect(factorise(97n)).toEqual([97n]);
  });
  it('computes exact factorials', () => {
    expect(factorial(0)).toBe(1n); expect(factorial(1)).toBe(1n); expect(factorial(5)).toBe(120n);
    expect(factorial(25).toString()).toBe('15511210043330985984000000');
    expect(factorial(1000).toString()).toHaveLength(2568);
    expect(bigToExp(factorial(25), 6)).toBe('1.55112e+25');
    expect(() => factorial(-1)).toThrow();
  });
});

describe('roman numerals', () => {
  it('converts both ways', () => {
    expect(toRoman(1994)).toBe('MCMXCIV'); expect(toRoman(3999)).toBe('MMMCMXCIX'); expect(toRoman(4)).toBe('IV');
    expect(fromRoman('MCMXCIV')).toBe(1994); expect(fromRoman('xlii')).toBe(42);
    for (let n = 1; n <= 3999; n += 37) expect(fromRoman(toRoman(n))).toBe(n);
  });
  it('rejects malformed numerals and out-of-range numbers', () => {
    expect(() => fromRoman('IIII')).toThrow(/IV/);
    expect(() => fromRoman('ABC')).toThrow(/letters/);
    expect(() => toRoman(4000)).toThrow(/3999/);
    expect(() => toRoman(0)).toThrow();
  });
});

describe('numbers in words', () => {
  it('names whole numbers', () => {
    expect(intToWords(0n)).toBe('zero');
    expect(intToWords(115n)).toBe('one hundred fifteen');
    expect(intToWords(115n, 'intl', true)).toBe('one hundred and fifteen');
    expect(intToWords(1000001n, 'intl', true)).toBe('one million and one');
    expect(intToWords(1234567n)).toBe('one million two hundred thirty-four thousand five hundred sixty-seven');
    expect(intToWords(10n ** 12n)).toBe('one trillion');
  });
  it('uses lakh and crore', () => {
    expect(intToWords(1234567n, 'indian')).toBe('twelve lakh thirty-four thousand five hundred sixty-seven');
    expect(intToWords(10000000n, 'indian')).toBe('one crore');
    expect(intToWords(1234500000n, 'indian')).toBe('one hundred twenty-three crore forty-five lakh');
    expect(intToWords(10n ** 12n, 'indian')).toBe('one lakh crore');
  });
  it('handles decimals, negatives and ordinals', () => {
    expect(numberToWords('-12.05')).toBe('minus twelve point zero five');
    expect(numberToWords('1,000')).toBe('one thousand');
    expect(numberToWords('-0')).toBe('zero');
    expect(() => numberToWords('12a')).toThrow(/not a number/);
    expect(toOrdinalWords('twenty-one')).toBe('twenty-first');
    expect(toOrdinalWords('forty')).toBe('fortieth');
    expect(toOrdinalWords('one hundred')).toBe('one hundredth');
    expect(toOrdinalWords('twelve')).toBe('twelfth');
  });
  it('writes amounts with currency units', () => {
    expect(amountToWords('1234.56', usd)).toBe('one thousand two hundred thirty-four dollars and fifty-six cents');
    expect(amountToWords('1', usd)).toBe('one dollar');
    expect(amountToWords('0.01', usd)).toBe('zero dollars and one cent');
    expect(amountToWords('2.5', gbp)).toBe('two pounds and fifty pence');
    expect(amountToWords('150000.50', inr)).toBe('one lakh fifty thousand rupees and fifty paise');
    expect(amountToWords('150000', inr, 'intl')).toBe('one hundred fifty thousand rupees');
    expect(amountToWords('1999.6', jpy)).toBe('two thousand yen');
    expect(amountToWords('0.999', usd)).toBe('one dollar');
    expect(amountToWords('-5', usd)).toBe('minus five dollars');
    expect(amountToWords('9007199254740993.01', usd)).toMatch(/nine hundred ninety-three dollars and one cent$/);
  });
});

describe('fractions', () => {
  it('parses the common ways of writing one', () => {
    expect(parseFraction('3/4')).toEqual({ n: 3n, d: 4n });
    expect(parseFraction('-1 1/2')).toEqual({ n: -3n, d: 2n });
    expect(parseFraction('0.75')).toEqual({ n: 3n, d: 4n });
    expect(parseFraction('6/-8')).toEqual({ n: -3n, d: 4n });
    expect(parseFraction('5')).toEqual({ n: 5n, d: 1n });
    expect(() => parseFraction('1/0')).toThrow(/zero/);
    expect(() => parseFraction('abc')).toThrow(/not a fraction/);
  });
  it('does arithmetic in lowest terms', () => {
    const a = parseFraction('1/2'), b = parseFraction('1/3');
    expect(fracText(fracOp(a, 'add', b))).toBe('5/6');
    expect(fracText(fracOp(a, 'sub', b))).toBe('1/6');
    expect(fracText(fracOp(a, 'mul', b))).toBe('1/6');
    expect(fracText(fracOp(a, 'div', b))).toBe('3/2');
    expect(fracText(fracOp(a, 'add', a))).toBe('1');
    expect(() => fracOp(a, 'div', parseFraction('0'))).toThrow(/zero/);
  });
  it('writes mixed numbers and repeating decimals', () => {
    expect(mixedText({ n: 13n, d: 6n })).toBe('2 1/6');
    expect(mixedText({ n: -7n, d: 2n })).toBe('-3 1/2');
    expect(fracDecimal({ n: 1n, d: 3n })).toBe('0.(3)');
    expect(fracDecimal({ n: 1n, d: 6n })).toBe('0.1(6)');
    expect(fracDecimal({ n: 1n, d: 7n })).toBe('0.(142857)');
    expect(fracDecimal({ n: -5n, d: 4n })).toBe('-1.25');
    expect(fracDecimal({ n: 4n, d: 2n })).toBe('2');
  });
});

describe('dates', () => {
  const d = (s: string) => parseDay(s);
  it('parses and rejects dates', () => {
    expect(dayText(d('2024-02-29'))).toBe('2024-02-29');
    expect(() => d('2023-02-29')).toThrow(/does not exist/);
    expect(() => d('tomorrow')).toThrow(/YYYY-MM-DD/);
  });
  it('gives calendar differences', () => {
    expect(calendarDiff(d('2020-01-15'), d('2024-03-20'))).toEqual({ years: 4, months: 2, days: 5, totalDays: 1526 });
    expect(calendarDiff(d('2024-01-31'), d('2024-03-01'))).toMatchObject({ years: 0, months: 1, days: 1 });
    expect(calendarDiff(d('2024-03-01'), d('2024-01-31')).totalDays).toBe(30);
    expect(calendarDiff(d('2000-02-29'), d('2001-02-28'))).toMatchObject({ years: 1, months: 0, days: 0 }); // 29 Feb is clamped to 28 Feb in a common year
    expect(diffText({ years: 1, months: 0, days: 2 })).toBe('1 year, 2 days');
    expect(diffText({ years: 0, months: 0, days: 0 })).toBe('0 days');
  });
  it('clamps month ends', () => {
    expect(dayText(addMonths(d('2024-01-31'), 1))).toBe('2024-02-29');
    expect(dayText(addMonths(d('2023-03-31'), -1))).toBe('2023-02-28');
    expect(dayText(addMonths(d('2024-02-29'), 12))).toBe('2025-02-28');
  });
  it('counts working days', () => {
    expect(workingDays(d('2026-03-02'), d('2026-03-08'))).toMatchObject({ working: 5, weekendDays: 2, total: 7 });
    expect(workingDays(d('2026-03-02'), d('2026-03-08'), [0, 6], parseHolidays('2026-03-04\n2026-03-07'))).toMatchObject({ working: 4, holidayDays: 1 });
    expect(workingDays(d('2026-03-02'), d('2026-03-06'), [0, 6], new Set(), false).working).toBe(4);
    expect(workingDays(d('2026-03-01'), d('2026-03-07'), [5, 6]).working).toBe(5);
    expect(() => parseHolidays('2026-13-01')).toThrow(/Holiday/);
  });
  it('adds working days in both directions', () => {
    expect(dayText(addWorkingDays(d('2026-03-06'), 1))).toBe('2026-03-09'); // Friday -> Monday
    expect(dayText(addWorkingDays(d('2026-03-09'), -1))).toBe('2026-03-06');
    expect(dayText(addWorkingDays(d('2026-03-06'), 1, [0, 6], new Set(['2026-03-09'])))).toBe('2026-03-10');
    expect(dayText(addWorkingDays(d('2026-03-02'), 10))).toBe('2026-03-16');
  });
  it('numbers ISO weeks', () => {
    expect(isoWeek(d('2021-01-03'))).toEqual({ year: 2020, week: 53, weekday: 7 });
    expect(isoWeek(d('2024-12-30'))).toEqual({ year: 2025, week: 1, weekday: 1 });
    expect(isoWeek(d('2026-12-06'))).toEqual({ year: 2026, week: 49, weekday: 7 });
    expect(dayOfYear(d('2024-12-31'))).toBe(366);
  });
});

describe('durations', () => {
  it('reads each form', () => {
    expect(parseDuration('1h 30m')).toBe(5400);
    expect(parseDuration('2:20:00')).toBe(8400);
    expect(parseDuration('1:45')).toBe(6300);
    expect(parseDuration('1:02:03:04')).toBe(93784);
    expect(parseDuration('90 min')).toBe(5400);
    expect(parseDuration('PT1H30M')).toBe(5400);
    expect(parseDuration('P1DT2H3M4S')).toBe(93784);
    expect(parseDuration('1.5 hours')).toBe(5400);
    expect(parseDuration('2 days, 3 hours')).toBe(183600);
    expect(parseDuration('45')).toBe(45);
    expect(() => parseDuration('soon')).toThrow(/not a duration/);
    expect(() => parseDuration('1:75:00')).toThrow(/above 59/);
  });
  it('adds and subtracts', () => {
    expect(sumDurations('1h 30m + 2:20:00').total).toBe(13800);
    expect(sumDurations('1h 30m + 2:20:00 + 45 min - 90s').total).toBe(16410);
    expect(sumDurations('1h\n30m\n15m').total).toBe(6300);
    expect(sumDurations('10m - 1h').total).toBe(-3000);
    expect(sumDurations('- 5m + 10m').terms.map((t) => t.seconds)).toEqual([-300, 600]);
  });
  it('formats totals', () => {
    expect(clockText(13800)).toBe('3:50:00');
    expect(clockText(-3000)).toBe('-0:50:00');
    expect(clockText(90000)).toBe('25:00:00');
    expect(clockText(1.5)).toBe('0:00:01.5');
    expect(isoDuration(13800)).toBe('PT3H50M');
    expect(isoDuration(93784)).toBe('P1DT2H3M4S');
    expect(isoDuration(0)).toBe('PT0S');
    expect(isoDuration(86400)).toBe('P1D');
    expect(durationWords(93784)).toBe('1 day, 2 hours, 3 minutes, 4 seconds');
  });
});

describe('time zones and formats', () => {
  it('knows zone offsets through daylight saving', () => {
    expect(zoneOffset('UTC', Date.UTC(2026, 0, 1))).toBe(0);
    expect(zoneOffset('Asia/Kolkata', Date.UTC(2026, 0, 1))).toBe(19800000);
    expect(zoneOffset('America/New_York', Date.UTC(2026, 0, 15))).toBe(-5 * 3600000);
    expect(zoneOffset('America/New_York', Date.UTC(2026, 6, 15))).toBe(-4 * 3600000);
    expect(offsetText(19800000)).toBe('+05:30');
    expect(offsetText(-4 * 3600000)).toBe('-04:00');
  });
  it('turns a wall-clock time in a zone into an instant', () => {
    expect(new Date(zonedToInstant(2026, 7, 15, 9, 0, 'America/New_York')).toISOString()).toBe('2026-07-15T13:00:00.000Z');
    expect(new Date(zonedToInstant(2026, 1, 15, 9, 0, 'America/New_York')).toISOString()).toBe('2026-01-15T14:00:00.000Z');
    expect(new Date(zonedToInstant(2026, 3, 9, 18, 30, 'Asia/Kolkata')).toISOString()).toBe('2026-03-09T13:00:00.000Z');
    expect(new Date(zonedToInstant(2026, 11, 1, 1, 30, 'Australia/Sydney')).toISOString()).toBe('2026-10-31T14:30:00.000Z');
  });
  it('reads dates and Unix times', () => {
    expect(parseAnyDate('1773066600').toISOString()).toBe('2026-03-09T14:30:00.000Z');
    expect(parseAnyDate('1773066600000').toISOString()).toBe('2026-03-09T14:30:00.000Z');
    expect(parseAnyDate('2026-03-09T14:30:00Z').getTime()).toBe(1773066600000);
    expect(() => parseAnyDate('not a date')).toThrow(/could not be read/);
  });
  it('writes the ISO family of formats', () => {
    const f = isoForms(new Date('2026-03-09T14:30:05.120Z'), 'UTC');
    expect(f.date).toBe('2026-03-09');
    expect(f.local).toBe('2026-03-09T14:30:05+00:00');
    expect(f.utc).toBe('2026-03-09T14:30:05.120Z');
    expect(f.utcSeconds).toBe('2026-03-09T14:30:05Z');
    expect(f.basic).toBe('20260309T143005Z');
    expect(f.week).toBe('2026-W11-1');
    expect(f.ordinal).toBe('2026-068');
    expect(f.rfc2822).toBe('Mon, 09 Mar 2026 14:30:05 +0000');
    expect(f.unix).toBe(1773066605);
    expect(new Date(f.local).getTime()).toBe(1773066605000);
  });
  it('works out the date, week and ordinal forms in the chosen zone', () => {
    // 22:30 UTC on Monday 9 March is already Tuesday in India and Japan, and still Monday in Los Angeles.
    const d = new Date('2026-03-09T22:30:00Z');
    const india = isoForms(d, 'Asia/Kolkata'), la = isoForms(d, 'America/Los_Angeles'), utc = isoForms(d, 'UTC');
    expect([utc.date, utc.week, utc.ordinal]).toEqual(['2026-03-09', '2026-W11-1', '2026-068']);
    expect([india.date, india.week, india.ordinal]).toEqual(['2026-03-10', '2026-W11-2', '2026-069']);
    expect(india.local).toBe('2026-03-10T04:00:00+05:30');
    expect(india.utcDate).toBe('2026-03-09');
    expect([la.date, la.week, la.ordinal]).toEqual(['2026-03-09', '2026-W11-1', '2026-068']);
    expect(la.local).toBe('2026-03-09T15:30:00-07:00');
    // Across a year end: 23:30 UTC on 31 December 2026 is 1 January 2027 in Tokyo, which is still ISO week 53 of 2026.
    const ny = isoForms(new Date('2026-12-31T23:30:00Z'), 'Asia/Tokyo');
    expect([ny.date, ny.week, ny.ordinal]).toEqual(['2027-01-01', '2026-W53-5', '2027-001']);
    // The forms that are UTC by definition do not move.
    expect(india.utc).toBe(utc.utc);
    expect(india.basic).toBe('20260309T223000Z');
    expect(india.unix).toBe(utc.unix);
  });
  it('reads text without a zone in the chosen zone and names the zone in the result', () => {
    expect(parseAnyDate('2026-03-09', 'Asia/Kolkata').toISOString()).toBe('2026-03-08T18:30:00.000Z');
    expect(parseAnyDate('2026-03-09 14:30', 'America/New_York').toISOString()).toBe('2026-03-09T18:30:00.000Z');
    expect(parseAnyDate('2026-03-09T14:30:05.250', 'UTC').toISOString()).toBe('2026-03-09T14:30:05.250Z');
    expect(parseAnyDate('2026-03-09T14:30:00+05:30', 'America/New_York').toISOString()).toBe('2026-03-09T09:00:00.000Z');
    expect(() => parseAnyDate('2026-02-30', 'UTC')).toThrow(/not a date in the calendar/);
    const mode = datesTool.modes!.find((m) => m.id === 'iso-8601-formatter')!;
    const run = (opt: Record<string, unknown>) => { const o = mode.run({ input: {}, files: {}, opt, api: {} as any, signal: new AbortController().signal }) as any; return o.rows as { label: string; value: string; hint?: string }[]; };
    const get = (rows: { label: string; value: string; hint?: string }[], label: string) => rows.find((r) => r.label === label)!;
    // A date typed on its own stays that date in the chosen zone, east or west of Greenwich.
    for (const zone of ['Asia/Kolkata', 'America/Los_Angeles', 'Pacific/Auckland', 'UTC']) {
      const rows = run({ src: '2026-03-09', zone });
      expect(get(rows, 'Date only').value).toBe('2026-03-09');
      expect(get(rows, 'Week date').value).toBe('2026-W11-1');
      expect(get(rows, 'Ordinal date').value).toBe('2026-068');
      for (const label of ['Date only', 'Week date', 'Ordinal date', 'ISO 8601 (local, RFC 3339)']) expect(get(rows, label).hint).toContain(zone.replace(/_/g, ' '));
    }
    const tokyo = run({ src: '2026-03-09T22:30:00Z', zone: 'Asia/Tokyo' });
    expect(get(tokyo, 'Date only').value).toBe('2026-03-10');
    expect(get(tokyo, 'Date only').hint).toBe('In Asia/Tokyo (UTC+09:00). The UTC date is 2026-03-09.');
    expect(get(tokyo, 'Week date').hint).toBe('In Asia/Tokyo (UTC+09:00)');
  });
  it('writes singular and plural nouns', () => {
    expect([plural(0, 'day'), plural(1, 'day'), plural(2, 'day'), plural(-1, 'day'), plural(1200, 'week')]).toEqual(['0 days', '1 day', '2 days', '-1 day', '1,200 weeks']);
    const run = (id: string, opt: Record<string, unknown>) => { const m = datesTool.modes!.find((x) => x.id === id)!; const o = m.run({ input: {}, files: {}, opt, api: {} as any, signal: new AbortController().signal }) as any; return (o.kind === 'multi' ? o.parts[0].output.rows : o.rows) as { label: string; value: string; hint?: string }[]; };
    const get = (rows: { label: string; value: string }[], label: string) => rows.find((r) => r.label === label)!.value;
    const today = new Date(), iso = (n: number) => { const d = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate() + n)); return d.toISOString().slice(0, 10); };
    // 8 days apart: one week and one day. 1 Jan to 2 Feb: one month and one day.
    const d8 = run('date-difference', { start: '2026-03-01', end: '2026-03-09' });
    expect(get(d8, 'Weeks')).toBe('1 week, 1 day');
    expect(get(run('date-difference', { start: '2026-01-01', end: '2026-02-02' }), 'Months')).toBe('1 month, 1 day');
    expect(get(run('date-difference', { start: '2026-01-01', end: '2026-03-15' }), 'Months')).toBe('2 months, 14 days');
    expect(get(run('date-difference', { start: iso(0), end: iso(1) }), 'Second date from today')).toBe('In 1 day');
    expect(get(run('date-difference', { start: iso(0), end: iso(-1) }), 'Second date from today')).toBe('1 day ago');
    expect(get(run('add-days', { start: iso(0), dir: 'add', n: 1, unit: 'days' }), 'From today')).toBe('In 1 day');
    expect(get(run('add-days', { start: iso(0), dir: 'sub', n: 1, unit: 'days' }), 'From today')).toBe('1 day ago');
    expect(get(run('add-days', { start: iso(0), dir: 'add', n: 2, unit: 'days' }), 'From today')).toBe('In 2 days');
    const age = run('age-calculator', { birth: '2025-02-08', on: '2026-03-09' });
    expect(get(age, 'Age')).toBe('1 year');
    expect(get(age, 'Months')).toBe('13 months, 1 day');
    expect(get(run('age-calculator', { birth: '2026-03-01', on: '2026-03-09' }), 'Weeks')).toBe('1 week, 1 day');
    expect(get(run('time-calculator', { h1: 23, m1: 0, s1: 0, op: 'add', h2: 2, m2: 0, s2: 0, times: 1 }), 'As a time of day')).toBe('01:00:00 (+1 day)');
    expect(get(run('time-calculator', { h1: 23, m1: 0, s1: 0, op: 'add', h2: 26, m2: 0, s2: 0, times: 1 }), 'As a time of day')).toBe('01:00:00 (+2 days)');
    // One zone on both sides is not "all 1 zones".
    const tz = run('timezone-converter', { when: '2026-03-09T10:00', from: 'UTC', to: 'UTC', workStart: 9, workEnd: 18, step: '60' });
    expect(tz.find((r) => r.label === 'Best meeting window')!.hint).toBe('9 h when the zone is inside working hours');
  });
  it('phrases relative times', () => {
    expect(relativeText(-3 * 86400)).toBe('3 days ago');
    expect(relativeText(7200)).toBe('in 2 hours');
    expect(relativeText(-86400)).toBe('yesterday');
    expect(relativeText(-86400, 'en', 'long', 'always')).toBe('1 day ago');
    expect(relativeText(-30)).toBe('30 seconds ago');
  });
});

describe('clocks', () => {
  it('runs a stopwatch from timestamps', () => {
    let s = swToggle(swNew(), 1000);
    expect(swElapsed(s, 3500)).toBe(2500);
    s = swLap(s, 3000); s = swLap(s, 4500);
    s = swToggle(s, 6000);
    expect(swElapsed(s, 99999)).toBe(5000);
    s = swToggle(s, 10000);
    expect(swElapsed(s, 11000)).toBe(6000);
    expect(lapRows(s.laps)).toEqual([{ n: 1, split: 2000, total: 2000, best: false, worst: true }, { n: 2, split: 1500, total: 3500, best: true, worst: false }]);
  });
  it('runs a countdown from timestamps', () => {
    let c = cdToggle(cdNew(60000), 1000);
    expect(cdLeft(c, 31000)).toBe(30000);
    expect(cdLeft(c, 999999)).toBe(0);
    c = cdToggle(c, 31000);
    expect(c).toMatchObject({ running: false, left: 30000 });
    expect(cdLeft(c, 500000)).toBe(30000);
    c = cdAdd(c, 60000, 31000);
    expect(c.left).toBe(90000); expect(c.total).toBe(90000);
    expect(cdToggle(cdNew(0), 0).running).toBe(false);
  });
  it('cycles pomodoro phases', () => {
    expect(nextPhase('work', 1, 4)).toBe('short');
    expect(nextPhase('work', 4, 4)).toBe('long');
    expect(nextPhase('work', 8, 4)).toBe('long');
    expect(nextPhase('short', 1, 4)).toBe('work');
    expect(nextPhase('long', 4, 4)).toBe('work');
  });
  it('formats clock faces', () => {
    expect(clock(3723450, true)).toBe('1:02:03.45');
    expect(clock(61000)).toBe('01:01');
    expect(clock(59001, false, true)).toBe('01:00');
    expect(clock(0, false, true)).toBe('00:00');
    expect(clock(-5)).toBe('00:00');
    expect(spanParts(93784000)).toEqual({ days: 1, hours: 2, minutes: 3, seconds: 4 });
  });
  it('reads tap tempo', () => {
    expect(tapTempo([0])).toBeNull();
    expect(tapTempo([0, 500, 1000, 1500])).toBe(120);
    expect(tapTempo([0, 5000])).toBeNull();
    expect(tempoName(120)).toBe('Allegro');
    expect(tempoName(60)).toBe('Larghetto');
  });
});

describe('sound', () => {
  it('renders tones at the right pitch and level', () => {
    const s = renderTone('sine', 441, 1, 0.5, 44100, 0);
    expect(s).toHaveLength(44100);
    let crossings = 0, peak = 0;
    for (let i = 1; i < s.length; i++) { if (s[i - 1] < 0 && s[i] >= 0) crossings++; peak = Math.max(peak, Math.abs(s[i])); }
    expect(crossings).toBeGreaterThanOrEqual(440); expect(crossings).toBeLessThanOrEqual(441);
    expect(peak).toBeCloseTo(0.5, 3);
    for (const w of ['square', 'sawtooth', 'triangle'] as const) {
      const t = renderTone(w, 220, 0.5, 0.8);
      expect(Math.max(...t)).toBeLessThanOrEqual(1); expect(Math.max(...t)).toBeGreaterThan(0.7);
      expect(t[0]).toBe(0);
    }
  });
  it('renders noise within the requested level', () => {
    for (const c of ['white', 'pink', 'brown'] as const) {
      const s = renderNoise(c, 0.5, 0.4);
      let peak = 0, sum = 0;
      for (const v of s) { peak = Math.max(peak, Math.abs(v)); sum += v; }
      expect(peak).toBeCloseTo(0.4, 5);
      expect(Math.abs(sum / s.length)).toBeLessThan(0.2);
    }
    const a = renderNoise('white', 0.1, 1, 44100, () => 0.75);
    expect(a[0]).toBeCloseTo(1, 6);
  });
  it('fades and loops', () => {
    expect(Array.from(applyFade(new Float32Array([1, 1, 1, 1, 1, 1]), 2))).toEqual([0, 0.5, 1, 1, 0.5, 0]);
    const loop = makeLoop(Float32Array.from({ length: 100 }, (_, i) => i), 10);
    expect(loop).toHaveLength(90);
    expect(loop[0]).toBe(90); // the head starts where the tail left off
    expect(loop[50]).toBe(50);
  });
  it('writes a valid WAV header', async () => {
    const blob = encodeWav([new Float32Array([0, 1, -1, 0.5])], 44100);
    expect(blob.type).toBe('audio/wav');
    const v = new DataView(await blob.arrayBuffer());
    const tag = (o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
    expect([tag(0), tag(8), tag(12), tag(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect(v.byteLength).toBe(52);
    expect(v.getUint32(4, true)).toBe(44);
    expect(v.getUint16(22, true)).toBe(1); expect(v.getUint32(24, true)).toBe(44100); expect(v.getUint16(34, true)).toBe(16); expect(v.getUint32(40, true)).toBe(8);
    expect([v.getInt16(44, true), v.getInt16(46, true), v.getInt16(48, true), v.getInt16(50, true)]).toEqual([0, 32767, -32768, 16384]);
    const st = new DataView(await encodeWav([new Float32Array(10), new Float32Array(10)], 48000).arrayBuffer());
    expect(st.getUint16(22, true)).toBe(2); expect(st.getUint32(28, true)).toBe(192000); expect(st.getUint32(40, true)).toBe(40);
  });
  it('names notes', () => {
    expect(nearestNote(440)).toMatchObject({ name: 'A4', cents: 0 });
    expect(nearestNote(261.63).name).toBe('C4');
    expect(nearestNote(450)).toMatchObject({ name: 'A4', cents: 39 });
  });
});

describe('random', () => {
  it('draws unbiased integers in range', () => {
    const counts = new Array(6).fill(0);
    for (let i = 0; i < 6000; i++) counts[randomBelow(6)]++;
    for (const c of counts) { expect(c).toBeGreaterThan(800); expect(c).toBeLessThan(1200); }
    expect(randomBelow(1)).toBe(0);
    const big = randomBelow(2 ** 40);
    expect(Number.isInteger(big) && big >= 0 && big < 2 ** 40).toBe(true);
    const f = randomFloat(); expect(f >= 0 && f < 1).toBe(true);
  });
  it('draws without repeats and shuffles', () => {
    const all = randomInts(1, 10, 10, true);
    expect([...all].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(new Set(randomInts(1, 1000000, 500, true)).size).toBe(500);
    expect(() => randomInts(1, 5, 6, true)).toThrow(/only 5/);
    expect(randomInts(5, 5, 3, false)).toEqual([5, 5, 5]);
    expect(shuffle([1, 2, 3, 4]).sort()).toEqual([1, 2, 3, 4]);
  });
  it('parses dice notation', () => {
    expect(parseDice('2d6+3')).toEqual([{ sign: 1, count: 2, sides: 6, keep: undefined }, { sign: 1, count: 3, sides: 0 }]);
    expect(parseDice('d20')[0]).toMatchObject({ count: 1, sides: 20 });
    expect(parseDice('d%')[0].sides).toBe(100);
    expect(parseDice('4d6kh3')[0].keep).toEqual({ high: true, n: 3 });
    expect(parseDice('4d6dl1')[0].keep).toEqual({ high: true, n: 3 });
    expect(parseDice('2d20kl1 - 1d4')[1]).toMatchObject({ sign: -1, count: 1, sides: 4 });
    for (const bad of ['banana', '2d', '2d6+', 'd1', '2d6x3', '4d6kh4']) expect(() => parseDice(bad)).toThrow();
  });
  it('rolls and totals', () => {
    const seq = [6, 1, 4, 3];
    const r = rollDice(parseDice('4d6kh3+2'), () => seq.shift()!);
    expect(r.total).toBe(15);
    expect(r.detail).toBe('[6, (1), 4, 3] + 2');
    expect(diceRange(parseDice('2d6+3'))).toEqual({ min: 5, max: 15, mean: 10 });
    expect(diceRange(parseDice('1d20-1d4'))).toMatchObject({ min: -3, max: 19 });
    for (let i = 0; i < 200; i++) { const t = rollDice(parseDice('3d6')).total; expect(t).toBeGreaterThanOrEqual(3); expect(t).toBeLessThanOrEqual(18); }
  });
  it('converts colours', () => {
    expect(hslToRgb(0, 100, 50)).toEqual([255, 0, 0]);
    expect(hslToRgb(120, 100, 25)).toEqual([0, 128, 0]);
    expect(rgbToHsl(0, 0, 255)).toEqual([240, 100, 50]);
    expect(rgbToHsl(128, 128, 128)).toEqual([0, 0, 50]);
    expect(toHex([255, 0, 10])).toBe('#ff000a');
  });
  it('formats significant digits', () => {
    expect(sig(1234567.891)).toBe('1,234,567.891');
    expect(sig(0.1 + 0.2)).toBe('0.3');
    expect(sig(1e21)).toBe('1e+21');
    expect(sig(NaN)).toBe('Not a number');
  });
});

describe('codes', () => {
  it('computes GS1 check digits', () => {
    expect(gs1CheckDigit('590123412345')).toBe(7);
    expect(gs1CheckDigit('03600029145')).toBe(2);
    expect(gs1CheckDigit('9638507')).toBe(4);
  });
  it('adds or verifies EAN and UPC check digits', () => {
    expect(checkEan('590123412345')).toEqual({ code: '5901234123457', kind: 'EAN-13', added: true, check: 7 });
    expect(checkEan('5901234123457')).toMatchObject({ added: false, kind: 'EAN-13' });
    expect(checkEan('9638507')).toMatchObject({ code: '96385074', kind: 'EAN-8' });
    expect(checkEan('590 1234-123457').code).toBe('5901234123457');
    expect(() => checkEan('5901234123458')).toThrow(/should be 7, not 8/);
    expect(() => checkEan('12345')).toThrow(/7, 8, 12 or 13 digits/);
    expect(() => checkEan('59012341234A')).toThrow(/digits only/);
    expect(checkUpc('03600029145').code).toBe('036000291452');
    expect(() => checkUpc('036000291453')).toThrow(/check digit/);
    expect(() => checkUpc('123')).toThrow(/11 or 12 digits/);
  });
  it('builds Wi-Fi payloads with escaping', () => {
    expect(wifiPayload('Home', 'pass1234', 'WPA')).toBe('WIFI:T:WPA;S:Home;P:pass1234;;');
    expect(wifiPayload('My;Net', `a:b,c${B}d"e`, 'WPA', true)).toBe(`WIFI:T:WPA;S:My${B};Net;P:a${B}:b${B},c${B}${B}d${B}"e;H:true;;`);
    expect(wifiPayload('Cafe', '', 'nopass')).toBe('WIFI:T:nopass;S:Cafe;;');
    expect(() => wifiPayload('Home', 'short', 'WPA')).toThrow(/8 to 63/);
  });
  it('builds vCards', () => {
    const v = vcard({ first: 'Alex', last: 'Morgan', org: 'Example, Ltd', email: 'alex@example.com', mobile: '+1 555 010 0199', city: 'Leeds' });
    expect(v.split('\r\n')).toEqual(['BEGIN:VCARD', 'VERSION:3.0', 'N:Morgan;Alex;;;', 'FN:Alex Morgan', 'ORG:Example\\, Ltd', 'TEL;TYPE=CELL:+1 555 010 0199', 'EMAIL;TYPE=INTERNET:alex@example.com', 'ADR;TYPE=WORK:;;;Leeds;;;', 'END:VCARD']);
  });
  it('describes scanned content', () => {
    expect(describeQr('https://example.com/a')).toEqual([{ label: 'Kind of content', value: 'Web address' }, { label: 'Site', value: 'example.com' }]);
    const w = describeQr(`WIFI:T:WPA;S:My${B};Net;P:a${B}:b;;`);
    expect(w.map((r) => r.value)).toEqual(['Wi-Fi network', 'My;Net', 'WPA', 'a:b']);
    expect(describeQr(vcard({ first: 'Alex', last: 'Morgan' }))[1]).toEqual({ label: 'Name', value: 'Alex Morgan' });
    expect(describeQr('hello')[0].value).toBe('Plain text');
  });
  it('measures colour contrast', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#777777')).toBe(1);
  });
});

describe('scientific calculator engine', () => {
  it('evaluates arithmetic without floating noise', () => {
    const e = createEngine();
    expect(e.run('0.1 + 0.2').text).toBe('0.3');
    expect(e.run('2 + 3 * 4').text).toBe('14');
    expect(e.run('2^10').text).toBe('1024');
    expect(e.run('sqrt(16) + 5!').text).toBe('124');
    expect(e.run('combinations(5, 2)').text).toBe('10');
    expect(e.run('permutations(5, 2)').text).toBe('20');
    expect(e.run('log10(1000)').text).toBe('3');
    expect(e.run('log(e^2)').text).toBe('2');
    expect(e.run('17 mod 5').text).toBe('2');
    expect(e.run('1/3').text).toBe('0.333333333333');
    expect(e.run('2e3 * 4').text).toBe('8000');
  });
  it('switches between degrees and radians', () => {
    const e = createEngine();
    expect(e.run('sin(30)', true).text).toBe('0.5');
    expect(e.run('cos(60)', true).text).toBe('0.5');
    expect(e.run('asin(0.5)', true).text).toBe('30');
    expect(e.run('atan2(1, 1)', true).text).toBe('45');
    expect(e.run('sin(pi / 6)', false).text).toBe('0.5');
    expect(e.run('acos(0)', false).text).toBe('1.57079632679');
    expect(e.vars().map((v) => v.name)).toEqual(['ans']);
  });
  it('keeps variables, functions and the last answer', () => {
    const e = createEngine();
    expect(e.run('rate = 0.07')).toEqual({ text: '0.07', assigned: 'rate' });
    expect(e.run('1000 * (1 + rate)^10').text).toBe('1967.15135729');
    expect(e.run('ans / 2').text).toBe('983.575678645');
    expect(e.run('f(x) = x^2 + 1')).toEqual({ text: 'f(x) defined', assigned: 'f' });
    expect(e.run('f(3)').text).toBe('10');
    expect(e.vars().map((v) => v.name)).toEqual(['ans', 'f', 'rate']);
    e.remove('rate');
    expect(() => e.run('rate * 2')).toThrow(/"rate" is not a known name/);
    e.clear();
    expect(e.vars()).toEqual([]);
  });
  it('reads typed symbols and units', () => {
    const e = createEngine();
    expect(normalise('6 × 7 ÷ 2 − 1')).toBe('6 * 7 / 2 - 1');
    expect(e.run('6 × 7 ÷ 2 − 1').text).toBe('20');
    expect(e.run('2π').text).toBe('6.28318530718');
    expect(e.run('√(81)').text).toBe('9');
    expect(e.run('5 cm to inch').text).toBe('1.96850393701 inch');
    expect(e.run('sqrt(-4)').text).toBe('2i');
    expect(e.run('combinations(10,300 - 298)').text).toBe('45');
  });
  it('previews quietly and reports errors plainly', () => {
    const e = createEngine();
    expect(e.peek('2 + 2')).toBe('4');
    expect(e.peek('2 +')).toBe('');
    expect(e.peek('x = 5')).toBe('');
    expect(e.vars()).toEqual([]);
    expect(() => e.run('2 +')).toThrow(/not finished/);
    expect(() => e.run('(2 + 3')).toThrow(/not finished/);
    expect(() => e.run('foo(2)')).toThrow(/"foo" is not a known function/);
    expect(() => e.run('0/0')).toThrow(/not a real number/);
    expect(() => e.run('')).toThrow(/Type an expression/);
  });
  it('blocks functions that could change the evaluator', () => {
    const e = createEngine();
    expect(() => e.run('import({}, {})')).toThrow(/not available/);
    expect(() => e.run('createUnit("foo")')).toThrow(/not available/);
    expect(() => e.run('evaluate("1+1")')).toThrow(/not available/);
    expect(() => e.run('parse("1+1")')).toThrow(/not available/);
    expect(() => e.run('derivative("x^2", "x")')).toThrow(/not available/);
    expect(e.run('1 + 1').text).toBe('2');
  });
});
