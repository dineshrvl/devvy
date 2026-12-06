import { describe, expect, it } from 'vitest';
import { describe as describeMoment, humanInZone, isoInZone, isoWeek, parseMoment, relative, statedOffset, zonedToEpoch, zoneOffset } from './timestamp';
import tool from './timestamp';

const run = (id: string, src: string, opt: Record<string, unknown> = {}) =>
  tool.modes!.find((m) => m.id === id)!.run({ input: { src }, opt, files: {}, api: {} as any, signal: new AbortController().signal }) as any;
const T = 1700000000000; // 2023-11-14T22:13:20Z

describe('parseMoment', () => {
  it('detects the unit from the size of the number', () => {
    expect(parseMoment('1700000000').ms).toBe(T);
    expect(parseMoment('1700000000000').ms).toBe(T);
    expect(parseMoment('1700000000000000').ms).toBe(T);
    expect(parseMoment('1700000000000000000').ms).toBe(T);
    expect(parseMoment('1700000000.5').ms).toBe(T + 500);
    expect(parseMoment('-86400').ms).toBe(-86400000);
    expect(parseMoment('0').ms).toBe(0);
    expect(parseMoment('1700000000').readAs).toMatch(/seconds/);
  });
  it('respects a forced unit', () => {
    expect(parseMoment('1700000000', 'ms').ms).toBe(1700000000);
    expect(parseMoment('1700', 's').ms).toBe(1700000);
  });
  it('reads dates, now and rejects junk', () => {
    expect(parseMoment('2023-11-14T22:13:20Z').ms).toBe(T);
    expect(parseMoment('2023-11-14T23:13:20+01:00').ms).toBe(T);
    expect(parseMoment('now', 'auto', 42).ms).toBe(42);
    expect(parseMoment('', 'auto', 42).ms).toBe(42);
    expect(() => parseMoment('next tuesday-ish')).toThrow(/not a timestamp or date/);
    expect(() => parseMoment('99999999999999999999999')).toThrow(/outside the range/);
  });
});

describe('time zones', () => {
  it('finds offsets, including half hours and daylight saving', () => {
    expect(zoneOffset(T, 'UTC')).toBe(0);
    expect(zoneOffset(T, 'Asia/Kolkata')).toBe(330);
    expect(zoneOffset(T, 'America/New_York')).toBe(-300);
    expect(zoneOffset(Date.UTC(2023, 6, 1), 'America/New_York')).toBe(-240);
  });
  it('formats in a zone', () => {
    expect(isoInZone(T, 'UTC')).toBe('2023-11-14T22:13:20Z');
    expect(isoInZone(T, 'Asia/Kolkata')).toBe('2023-11-15T03:43:20+05:30');
    expect(isoInZone(T, 'America/New_York')).toBe('2023-11-14T17:13:20-05:00');
    expect(humanInZone(T, 'Asia/Kolkata')).toBe('Wednesday, 15 November 2023, 03:43:20 (UTC+05:30)');
    expect(humanInZone(T, 'UTC')).toBe('Tuesday, 14 November 2023, 22:13:20 (UTC)');
  });
  it('turns wall-clock time in a zone into an instant', () => {
    expect(zonedToEpoch(2023, 11, 15, 3, 43, 20, 'Asia/Kolkata')).toBe(T);
    expect(zonedToEpoch(2023, 11, 14, 17, 13, 20, 'America/New_York')).toBe(T);
    expect(zonedToEpoch(2023, 7, 1, 12, 0, 0, 'Europe/Berlin')).toBe(Date.UTC(2023, 6, 1, 10));
    expect(zonedToEpoch(1970, 1, 1, 0, 0, 0, 'UTC')).toBe(0);
  });
});

describe('relative and weeks', () => {
  it('describes distances in time', () => {
    const now = T;
    expect(relative(now, now)).toBe('right now');
    expect(relative(now - 90_000, now)).toBe('1 minute, 30 seconds ago');
    expect(relative(now + 3 * 86400000, now)).toBe('in 3 days');
    expect(relative(now - 2 * 3600000, now)).toBe('2 hours ago');
    expect(relative(0, now)).toMatch(/^53 years, 1\d months ago$/);
  });
  it('computes ISO weeks', () => {
    expect(isoWeek(2023, 11, 14)).toEqual({ week: 46, year: 2023, dayOfYear: 318 });
    expect(isoWeek(2021, 1, 3)).toEqual({ week: 53, year: 2020, dayOfYear: 3 });
    expect(isoWeek(2024, 12, 30)).toEqual({ week: 1, year: 2025, dayOfYear: 365 });
  });
});

describe('modes', () => {
  it('describes a single timestamp', () => {
    const rows = describeMoment(parseMoment('1700000000'), 'Asia/Kolkata', T + 60000);
    const get = (l: string) => rows.find((r) => r.label === l)!.value;
    expect(rows[0]).toEqual({ label: 'Unix seconds', value: '1700000000' });
    expect(get('Unix milliseconds')).toBe('1700000000000');
    expect(get('ISO 8601 (UTC)')).toBe('2023-11-14T22:13:20.000Z');
    expect(get('ISO 8601 (Asia/Kolkata)')).toBe('2023-11-15T03:43:20+05:30');
    expect(get('RFC 2822')).toBe('Tue, 14 Nov 2023 22:13:20 +0000');
    expect(get('Relative')).toBe('1 minute ago');
    expect(get('Week')).toBe('Week 46 of 2023, day 319 of the year');
  });
  it('gives a table for several lines and marks bad ones', () => {
    let out = run('timestamp-converter', '1700000000\n2023-11-14T22:13:20Z\nnope', { zone: 'UTC', unit: 'auto' });
    expect(out.kind).toBe('multi');
    out = out.parts[0].output;
    expect(out.kind).toBe('table');
    expect(out.rows[0].slice(1, 5)).toEqual(['1700000000', '1700000000000', '2023-11-14T22:13:20.000Z', '2023-11-14T22:13:20Z']);
    expect(out.rows[1][1]).toBe('1700000000');
    expect(out.rows[2][1]).toBe('not a date');
  });
  it('converts a picked date in a zone, with a shift', () => {
    const out = run('unix-timestamp', '', { date: '2023-11-15T03:43:20', zone: 'Asia/Kolkata', shift: 1, shiftUnit: 'hours' });
    expect(out.rows[0].value).toBe(String(T / 1000 + 3600));
    expect(out.rows.find((r: any) => r.label === 'Start of that day').value).toBe(String(Date.UTC(2023, 10, 14, 18, 30) / 1000));
  });
});

import { checkZone, convertInText, dotNetTicks, excelSerial, fileTime, idMoment, rfc2822, rfc3339, worldRows } from './timestamp';

describe('other time formats', () => {
  const rows = (src: string, zone = 'UTC', unit = 'auto') => Object.fromEntries(describeMoment(parseMoment(src, unit as any, T, zone), zone, T).map((r) => [r.label, r.value]));
  it('writes RFC 2822, RFC 3339, HTTP, ISO week and ordinal dates', () => {
    const r = rows('1700000000', 'Asia/Kolkata');
    expect(r['RFC 2822 (Asia/Kolkata)']).toBe('Wed, 15 Nov 2023 03:43:20 +0530');
    expect(r['RFC 3339']).toBe('2023-11-15T03:43:20.000+05:30');
    expect(r['HTTP date (RFC 9110)']).toBe('Tue, 14 Nov 2023 22:13:20 GMT');
    expect(r['ISO week date']).toBe('2023-W46-3');
    expect(r['ISO ordinal date']).toBe('2023-319');
    expect(r['SQL datetime']).toBe('2023-11-15 03:43:20');
    expect(rfc2822(T, 'America/New_York')).toBe('Tue, 14 Nov 2023 17:13:20 -0500');
    expect(rfc3339(parseMoment('1700000000123456789'), 'UTC')).toBe('2023-11-14T22:13:20.123456789Z');
    expect(rfc3339(parseMoment('1700000000123456'), 'UTC')).toBe('2023-11-14T22:13:20.123456Z');
  });
  it('writes Excel serials, .NET ticks, FILETIME and friends', () => {
    const r = rows('1700000000');
    expect(r['Excel serial date']).toBe('45244.92592593'); // 2023-11-14 22:13:20
    expect(r['.NET ticks']).toBe('638355968000000000');
    expect(r['LDAP / Windows FILETIME']).toBe('133444736000000000');
    expect(r['WebKit / Chrome time']).toBe('13344473600000000');
    expect(r['Apple Cocoa time']).toBe('721692800');
    expect(r['Julian date']).toBe('2460263.42593');
    expect(r['Hex seconds']).toBe('0x6553f100');
    expect(r['MongoDB ObjectId at this time']).toBe('6553f1000000000000000000');
    expect(r['Unix microseconds']).toBe('1700000000000000');
    expect(r['Unix nanoseconds']).toBe('1700000000000000000');
    // Known anchors: 1 January 2000 is serial 36526 and .NET tick 630822816000000000; the Unix epoch is FILETIME 116444736000000000.
    expect(excelSerial(Date.UTC(2000, 0, 1), 'UTC')).toBe(36526);
    expect(excelSerial(Date.UTC(1900, 0, 1), 'UTC')).toBe(1);
    expect(excelSerial(Date.UTC(1900, 2, 1), 'UTC')).toBe(61);
    expect(dotNetTicks({ ms: Date.UTC(2000, 0, 1), readAs: '' })).toBe(630822816000000000n);
    expect(fileTime({ ms: 0, readAs: '' })).toBe(116444736000000000n);
  });
  it('reads those formats back', () => {
    expect(parseMoment('638355968000000000').ms).toBe(T); // .NET ticks, detected
    expect(parseMoment('133444736000000000').ms).toBe(T); // FILETIME, detected
    expect(parseMoment('13344473600000000').ms).toBe(T); // WebKit, detected
    expect(parseMoment('133444736000000000').readAs).toMatch(/FILETIME/);
    expect(parseMoment('45244.92592593', 'excel', T, 'UTC').ms).toBe(T);
    expect(parseMoment('36526', 'excel', T, 'UTC').ms).toBe(Date.UTC(2000, 0, 1));
    expect(parseMoment('1', 'excel', T, 'UTC').ms).toBe(Date.UTC(1900, 0, 1));
    expect(parseMoment('45244.5', 'excel', T, 'Asia/Kolkata').ms).toBe(Date.UTC(2023, 10, 14, 6, 30));
    expect(parseMoment('721692800', 'cocoa').ms).toBe(T);
    expect(parseMoment('2440587.5', 'julian').ms).toBe(0);
    expect(parseMoment('0x6553f100').ms).toBe(T);
    expect(parseMoment('@1700000000').ms).toBe(T);
    expect(parseMoment('Tue, 14 Nov 2023 22:13:20 +0000').ms).toBe(T);
    expect(parseMoment('Tue, 14 Nov 2023 17:13:20 -0500').ms).toBe(T);
    expect(parseMoment('2023-W46-2', 'auto', T, 'UTC').ms).toBe(Date.UTC(2023, 10, 14));
    expect(parseMoment('2021-W01-1', 'auto', T, 'UTC').ms).toBe(Date.UTC(2021, 0, 4));
    expect(parseMoment('2020-W53-7', 'auto', T, 'UTC').ms).toBe(Date.UTC(2021, 0, 3));
    expect(parseMoment('2023-318', 'auto', T, 'UTC').ms).toBe(Date.UTC(2023, 10, 14));
    expect(parseMoment('2023-11-14T22:13:20.123456789Z').ns).toBe(1700000000123456789n);
    expect(() => parseMoment('2023-W54-1')).toThrow(/Week 54/);
    expect(() => parseMoment('2023-13-40 10:00')).toThrow(/not a real date/);
  });
  it('reads dates without an offset in the chosen zone', () => {
    expect(parseMoment('2023-11-15 03:43:20', 'auto', T, 'Asia/Kolkata').ms).toBe(T);
    expect(parseMoment('2023-11-14T17:13:20', 'auto', T, 'America/New_York').ms).toBe(T);
    expect(parseMoment('2023-11-15', 'auto', T, 'Asia/Tokyo').ms).toBe(Date.UTC(2023, 10, 14, 15));
    expect(parseMoment('today', 'auto', T, 'UTC').ms).toBe(Date.UTC(2023, 10, 14));
    expect(parseMoment('tomorrow', 'auto', T, 'Asia/Kolkata').ms).toBe(Date.UTC(2023, 10, 15, 18, 30));
  });
  it('finds the time inside identifiers', () => {
    expect(idMoment('018bcfe5-6800-7abc-8def-0123456789ab')!.ms).toBe(T); // UUID v7
    expect(idMoment('c232ab00-9414-11ec-b3c8-9f6bdeced846')!.ms).toBe(Date.UTC(2022, 1, 22, 19, 22, 22)); // UUID v1, the RFC 9562 example
    expect(idMoment('1ec9414c-232a-6b00-b3c8-9f6bdeced846')!.ms).toBe(Date.UTC(2022, 1, 22, 19, 22, 22)); // the same instant as v6
    expect(idMoment('01HF7YAT00ZZZZZZZZZZZZZZZZ')!.ms).toBe(T); // ULID
    expect(idMoment('6553f1000000000000000000')!.ms).toBe(T); // ObjectId
    expect(() => idMoment('f47ac10b-58cc-4372-a567-0e02b2c3d479')).toThrow(/version 4/);
    expect(idMoment('hello')).toBeNull();
    expect(parseMoment('018bcfe5-6800-7abc-8def-0123456789ab').readAs).toMatch(/version 7 UUID/);
  });
  it('converts timestamps inside log text', () => {
    const log = 'ts=1700000000 level=info id=12345678901 took 1700000000123ms user 9999999999\n{"at":1700000000123456,"n":1700000000123456789}';
    const r = convertInText(log, 'UTC');
    expect(r.count).toBe(3);
    expect(r.text).toBe('ts=2023-11-14T22:13:20Z level=info id=12345678901 took 1700000000123ms user 9999999999\n{"at":2023-11-14T22:13:20.123Z,"n":2023-11-14T22:13:20.123Z}');
    expect(convertInText('at 1700000000', 'Asia/Kolkata', true).text).toBe('at 1700000000 [2023-11-15T03:43:20+05:30]');
  });
  it('shows the instant around the world and checks zone names', () => {
    expect(worldRows(T, ['UTC', 'Asia/Kolkata', 'America/New_York'])).toEqual([
      ['UTC', '2023-11-14 22:13:20', 'Tuesday', 'UTC', 'UTC'], ['Asia/Kolkata', '2023-11-15 03:43:20', 'Wednesday', 'UTC+05:30', 'GMT+5:30'], ['America/New York', '2023-11-14 17:13:20', 'Tuesday', 'UTC-05:00', 'EST']]);
    expect(checkZone('Europe/Zurich')).toBe('Europe/Zurich');
    expect(() => checkZone('Mars/Phobos')).toThrow(/not a time zone/);
  });
  it('the modes use the new formats', () => {
    const one = run('timestamp-converter', '1700000000', { zone: 'other', zoneOther: 'Europe/Zurich', unit: 'auto' });
    expect(one.parts.map((p: any) => p.title)).toEqual(['Formats', 'Around the world']);
    expect(one.parts[0].output.rows.find((r: any) => r.label === 'ISO 8601 (Europe/Zurich)').value).toBe('2023-11-14T23:13:20+01:00');
    expect(one.parts[1].output.rows[0][0]).toBe('Europe/Zurich');
    const many = run('timestamp-converter', '1700000000\n638355968000000000', { zone: 'UTC', unit: 'auto', extra: 'filetime' });
    expect(many.parts[0].output.columns).toContain('LDAP / FILETIME');
    expect(many.parts[0].output.rows.map((r: any[]) => r[6])).toEqual(['133444736000000000', '133444736000000000']);
    expect(many.parts[1].output.rows[0].value).toBe('2 of 2');
    const scan = run('timestamp-converter', 'a 1700000000 b\nc', { zone: 'UTC', batch: 'scan' });
    expect(scan.parts[0].output.value).toBe('a 2023-11-14T22:13:20Z b\nc');
    const date = run('unix-timestamp', '', { date: '2023-11-14T22:13:20', zone: 'UTC', shift: 0 });
    expect(date.rows.find((r: any) => r.label === '.NET ticks').value).toBe('638355968000000000');
  });
});

describe('free-form dates and the chosen time zone', () => {
  it('reads a date without an offset as clock time in the chosen zone', () => {
    const tokyo = parseMoment('30 June 2025 14:05', 'auto', T, 'Asia/Tokyo');
    expect(tokyo.ms).toBe(Date.UTC(2025, 5, 30, 5, 5));
    expect(tokyo.readAs).toMatch(/without an offset.*Asia\/Tokyo/);
    expect(parseMoment('30 June 2025 14:05', 'auto', T, 'America/New_York').ms).toBe(Date.UTC(2025, 5, 30, 18, 5));
    expect(parseMoment('06/30/2025 2:05 PM', 'auto', T, 'UTC').ms).toBe(Date.UTC(2025, 5, 30, 14, 5));
    // "August" ends in letters that used to be mistaken for a zone abbreviation.
    expect(parseMoment('30 August 2025 14:05', 'auto', T, 'Asia/Kolkata').ms).toBe(Date.UTC(2025, 7, 30, 8, 35));
    // Daylight saving is that of the chosen zone on that date.
    expect(parseMoment('15 January 2025 12:00', 'auto', T, 'Europe/Berlin').ms).toBe(Date.UTC(2025, 0, 15, 11, 0));
    expect(parseMoment('15 July 2025 12:00', 'auto', T, 'Europe/Berlin').ms).toBe(Date.UTC(2025, 6, 15, 10, 0));
  });
  it('keeps an offset the date states, whatever zone is chosen', () => {
    for (const z of ['Asia/Tokyo', 'America/New_York', 'UTC', 'local']) {
      expect(parseMoment('2025-06-30T14:05:00+02:00', 'auto', T, z).ms).toBe(Date.UTC(2025, 5, 30, 12, 5));
      expect(parseMoment('30 June 2025 14:05 GMT', 'auto', T, z).ms).toBe(Date.UTC(2025, 5, 30, 14, 5));
      expect(parseMoment('Mon, 30 Jun 2025 14:05:00 -0700', 'auto', T, z).ms).toBe(Date.UTC(2025, 5, 30, 21, 5));
      expect(parseMoment('2025-06-30T14:05:00Z', 'auto', T, z).ms).toBe(Date.UTC(2025, 5, 30, 14, 5));
    }
    expect(parseMoment('2025-06-30T14:05:00+02:00', 'auto', T, 'Asia/Tokyo').readAs).toMatch(/own offset \(\+02:00\).*kept/);
    expect(parseMoment('30 June 2025 14:05 GMT', 'auto', T, 'Asia/Tokyo').readAs).toMatch(/own offset \(GMT\)/);
  });
  it('tells a stated offset from the end of a date', () => {
    expect(statedOffset('2025-06-30')).toBe('');
    expect(statedOffset('30 August 2025 14:05')).toBe('');
    expect(statedOffset('30 June 2025 14:05')).toBe('');
    expect(statedOffset('2025-06-30T14:05:00.123+0530')).toBe('+0530');
    expect(statedOffset('Mon Jun 30 2025 14:05:00 GMT+0530 (India Standard Time)')).toBe('+0530');
    expect(statedOffset('30 Jun 2025 14:05 est')).toBe('EST');
  });
  it('says in the output which reading was used', () => {
    const rows = (src: string) => run('timestamp-converter', src, { zone: 'Asia/Tokyo', unit: 'auto' });
    const flat = (o: any): any[] => (o.rows ?? []).concat(...(o.parts ?? []).map((p: any) => flat(p.output)));
    const readAs = (src: string) => flat(rows(src)).find((r: any) => r.label === 'Read as')?.value;
    expect(readAs('30 June 2025 14:05')).toMatch(/clock time in Asia\/Tokyo/);
    expect(readAs('30 June 2025 14:05 +01:00')).toMatch(/own offset \(\+01:00\)/);
  });
});
