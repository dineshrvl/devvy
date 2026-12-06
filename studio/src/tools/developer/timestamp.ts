import { fromZonedTime } from 'date-fns-tz';
import { defineTool, Idle, type KvRow, type OptionSpec } from '~/core/types';

export type Unit = 's' | 'ms' | 'us' | 'ns' | 'excel' | 'ticks' | 'filetime' | 'webkit' | 'cocoa' | 'julian';
const UNIT_NAME: Record<Unit, string> = {
  s: 'seconds', ms: 'milliseconds', us: 'microseconds', ns: 'nanoseconds', excel: 'Excel serial date', ticks: '.NET ticks',
  filetime: 'Windows FILETIME / LDAP timestamp', webkit: 'WebKit / Chrome timestamp', cocoa: 'Apple Cocoa seconds', julian: 'Julian date',
};
const MAX_MS = 8.64e15;
/** Milliseconds from 1601-01-01 (FILETIME, LDAP, WebKit) and from 0001-01-01 (.NET) to the Unix epoch. */
export const EPOCH_1601_MS = 11644473600000, EPOCH_0001_MS = 62135596800000, EPOCH_2001_S = 978307200, EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);

export interface Moment { ms: number; readAs: string; /** Exact nanoseconds since the Unix epoch, when the input carried more than milliseconds. */ ns?: bigint }

const outOfRange = (what: string) => new Error(`${what} is outside the range dates can represent (about 271,821 BC to AD 275,760).`);
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Timestamps hidden inside identifiers: UUID versions 1, 6 and 7, ULID and MongoDB ObjectId. */
export function idMoment(s: string): Moment | null {
  const uuid = /^\{?([0-9a-f]{8})-([0-9a-f]{4})-([1-8])([0-9a-f]{3})-[89ab][0-9a-f]{3}-[0-9a-f]{12}\}?$/i.exec(s);
  if (uuid) {
    const v = uuid[3];
    if (v === '7') return { ms: parseInt(uuid[1] + uuid[2], 16), readAs: 'Time inside a version 7 UUID' };
    if (v === '1' || v === '6') {
      // 60-bit count of 100 ns steps since 15 October 1582.
      const ticks = v === '1' ? BigInt(`0x${uuid[4]}${uuid[2]}${uuid[1]}`) : BigInt(`0x${uuid[1]}${uuid[2]}${uuid[4]}`);
      const ns = (ticks - 122192928000000000n) * 100n;
      return { ms: Number(ns / 1000000n), ns, readAs: `Time inside a version ${v} UUID` };
    }
    throw new Error(`This is a version ${v} UUID, which does not contain a time. Only versions 1, 6 and 7 do.`);
  }
  if (/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/i.test(s)) {
    let ms = 0;
    for (const ch of s.slice(0, 10).toUpperCase()) ms = ms * 32 + CROCKFORD.indexOf(ch);
    return { ms, readAs: 'Time inside a ULID' };
  }
  if (/^[0-9a-f]{24}$/i.test(s)) return { ms: parseInt(s.slice(0, 8), 16) * 1000, readAs: 'Time inside a MongoDB ObjectId' };
  return null;
}

/**
 * Read a timestamp in any unit, an ISO 8601 / RFC 2822 date, an ISO week or ordinal date, or an identifier that carries a time.
 * `zone` is where dates without their own offset are taken to be (default: this device).
 */
export function parseMoment(input: string, unit: Unit | 'auto' = 'auto', now = Date.now(), zone = 'local'): Moment {
  let s = input.trim().replace(/^@/, '');
  if (!s || /^now$/i.test(s)) return { ms: now, readAs: 'Current time' };
  if (/^(today|tomorrow|yesterday)$/i.test(s)) {
    const p = parts(now, zone), shift = /^tom/i.test(s) ? 1 : /^y/i.test(s) ? -1 : 0;
    return { ms: zonedToEpoch(p.year, p.month, p.day + shift, 0, 0, 0, zone), readAs: `Start of ${s.toLowerCase()} in ${zoneOf(zone)}` };
  }
  if (/^0x[0-9a-f]+$/i.test(s) && (unit === 'auto' || unit === 's')) {
    const ms = parseInt(s, 16) * 1000;
    if (Math.abs(ms) > MAX_MS) throw outOfRange(s);
    return { ms, readAs: 'Unix seconds in hexadecimal' };
  }
  if (/^[-+]?\d+(\.\d+)?$/.test(s.replace(/[_,]/g, ''))) {
    const clean = s.replace(/[_,]/g, '');
    const n = Number(clean);
    const abs = Math.abs(n);
    const whole = /^[-+]?\d+$/.test(clean);
    // Sizes of "now" in each unit: 1.7e9 s, 1.7e12 ms, 1.7e15 us, 1.3e16 WebKit, 1.3e17 FILETIME, 6.4e17 .NET ticks, 1.7e18 ns.
    const u: Unit = unit !== 'auto' ? unit : abs < 1e11 ? 's' : abs < 1e14 ? 'ms' : abs < 5e15 ? 'us' : abs < 5e16 ? 'webkit' : abs < 3e17 ? 'filetime' : abs < 1e18 ? 'ticks' : 'ns';
    let ms: number, ns: bigint | undefined;
    if (u === 's') ms = n * 1000;
    else if (u === 'ms') ms = n;
    else if (u === 'us' || u === 'ns') {
      if (whole) { ns = BigInt(clean) * (u === 'us' ? 1000n : 1n); ms = Number(ns / 1000000n); if (ns < 0n && ns % 1000000n) ms -= 1; }
      else ms = n / (u === 'us' ? 1e3 : 1e6);
    } else if (u === 'ticks' || u === 'filetime') {
      const base = BigInt(u === 'ticks' ? EPOCH_0001_MS : EPOCH_1601_MS) * 1000000n;
      if (whole) { ns = BigInt(clean) * 100n - base; ms = Number(ns / 1000000n); if (ns < 0n && ns % 1000000n) ms -= 1; }
      else ms = n / 1e4 - (u === 'ticks' ? EPOCH_0001_MS : EPOCH_1601_MS);
    } else if (u === 'webkit') {
      if (whole) { ns = BigInt(clean) * 1000n - BigInt(EPOCH_1601_MS) * 1000000n; ms = Number(ns / 1000000n); if (ns < 0n && ns % 1000000n) ms -= 1; }
      else ms = n / 1e3 - EPOCH_1601_MS;
    } else if (u === 'cocoa') ms = (n + EPOCH_2001_S) * 1000;
    else if (u === 'julian') ms = (n - 2440587.5) * 86400000;
    else {
      // Excel stores wall-clock time with no zone: days since 30 December 1899, time as a fraction of a day.
      if (n < 0) throw new Error('An Excel serial date cannot be negative.');
      const wall = EXCEL_EPOCH_MS + Math.round((n < 60 ? n + 1 : n) * 86400000);
      const d = new Date(wall);
      ms = zonedToEpoch(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), zone) + d.getUTCMilliseconds();
    }
    if (!Number.isFinite(ms) || Math.abs(ms) > MAX_MS) throw outOfRange(`${s} ${UNIT_NAME[u]}`);
    const unix = u === 's' || u === 'ms' || u === 'us' || u === 'ns';
    return { ms: Math.trunc(ms), ns, readAs: `${unix ? `Unix ${UNIT_NAME[u]}` : UNIT_NAME[u]}${unit === 'auto' ? ' (detected from the size of the number)' : u === 'excel' ? ` in ${zoneOf(zone)}` : ''}` };
  }
  const id = idMoment(s);
  if (id) return id;
  let m: RegExpExecArray | null;
  // ISO week date 2025-W27-1 and ordinal date 2025-181, with an optional time.
  if ((m = /^(\d{4})-?W(\d{2})(?:-?([1-7]))?(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/i.exec(s))) {
    const [y, w, dow] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 1)];
    if (w < 1 || w > 53) throw new Error(`Week ${w} does not exist. ISO weeks run from 01 to 52 or 53.`);
    const jan4 = new Date(Date.UTC(y, 0, 4)), mondayWeek1 = jan4.getTime() - ((jan4.getUTCDay() || 7) - 1) * 86400000;
    const d = new Date(mondayWeek1 + ((w - 1) * 7 + dow - 1) * 86400000);
    return { ms: zonedToEpoch(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0), zone), readAs: `ISO week date in ${zoneOf(zone)}` };
  }
  if ((m = /^(\d{4})-(\d{3})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(s))) {
    const day = Number(m[2]);
    if (day < 1 || day > 366) throw new Error(`Day ${day} does not exist. Ordinal dates run from 001 to 365 or 366.`);
    return { ms: zonedToEpoch(Number(m[1]), 1, day, Number(m[3] ?? 0), Number(m[4] ?? 0), Number(m[5] ?? 0), zone), readAs: `ISO ordinal date in ${zoneOf(zone)}` };
  }
  // A date with no offset is wall-clock time in the chosen zone.
  if ((m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?)?$/.exec(s))) {
    const frac = (m[7] ?? '').padEnd(9, '0');
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || Number(m[4] ?? 0) > 24 || Number(m[5] ?? 0) > 59 || Number(m[6] ?? 0) > 60) throw new Error(`"${s}" is not a real date or time.`);
    const base = zonedToEpoch(y, mo, d, Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0), zone);
    const ms = base + Number(frac.slice(0, 3));
    return { ms, ns: m[7] && m[7].length > 3 ? BigInt(base) * 1000000n + BigInt(frac) : undefined, readAs: `Date in ${zone === 'local' ? 'this device’s time zone' : zoneOf(zone)}` };
  }
  s = s.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/, '$1T$2');
  // More than three fraction digits: keep them, and let the engine read the rest.
  const fine = /^(.*T\d{2}:\d{2}:\d{2})[.,](\d{4,9})(.*)$/.exec(s);
  let ms = Date.parse(fine ? `${fine[1]}.${fine[2].slice(0, 3)}${fine[3]}` : s);
  if (Number.isNaN(ms)) ms = Date.parse(s.replace(/(\d)(st|nd|rd|th)\b/gi, '$1'));
  if (Number.isNaN(ms)) throw new Error(`"${s.length > 60 ? `${s.slice(0, 60)}...` : s}" is not a timestamp or date. Try 1700000000, 1700000000000, 2025-06-30T14:05:00Z, 2025-W27-1, "30 June 2025 14:05", or a UUID, ULID or ObjectId.`);
  const own = statedOffset(s);
  // The engine reads a date without an offset as clock time on this device. Take that clock time and place it in the chosen zone.
  if (!own && zone !== 'local' && zoneOf(zone) !== localZone()) ms = fromZonedTime(new Date(ms), zoneOf(zone)).getTime();
  if (Number.isNaN(ms)) throw new Error(`"${s}" could not be placed in ${zoneOf(zone)}.`);
  const ns = fine ? BigInt(Math.floor(ms / 1000)) * 1000000000n + BigInt(fine[2].padEnd(9, '0')) : undefined;
  return { ms, ns, readAs: own ? `Date with its own offset (${own}), which was kept; the chosen time zone was not used to read it` : `Date without an offset, read as clock time in ${zoneOf(zone)}${zone === 'local' ? ' (this device)' : ''}` };
}

/**
 * The offset or zone name a free-form date states for itself ("Z", "+05:30", "GMT", "EST"), or '' when it has none.
 * A numeric offset only counts after a time of day, so the "-30" of 2025-06-30 is not taken for one.
 */
export function statedOffset(s: string): string {
  const t = s.trim().replace(/\s*\([^)]*\)\s*$/, '');
  let m = /\d{1,2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?\s*(?:[ap]\.?m\.?)?\s*(?:GMT|UTC|UT)?\s*([+-]\d{2}(?::?\d{2})?)$/i.exec(t);
  if (m) return m[1];
  if ((m = /\d\s*(Z)$/i.exec(t))) return 'Z';
  if ((m = /(?:^|[\s\d])(GMT|UTC|UT|EST|EDT|CST|CDT|MST|MDT|PST|PDT)$/i.exec(t))) return m[1].toUpperCase();
  return '';
}

export const localZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } };
const zoneOf = (z: string) => (!z || z === 'local' ? localZone() : z);
/** Check a zone name, with a plain message when the engine does not know it. Returns the name to use. */
export function checkZone(z: string): string {
  const name = zoneOf(z.trim());
  try { new Intl.DateTimeFormat('en-GB', { timeZone: name }); return name; }
  catch { throw new Error(`"${z}" is not a time zone this device knows. Use an IANA name such as Europe/Berlin or Asia/Kolkata, or an offset such as +05:30.`); }
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function parts(ms: number, zone: string) {
  const z = zoneOf(zone);
  let f = formatters.get(z);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', { timeZone: z, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', weekday: 'long', era: 'short' });
    formatters.set(z, f);
  }
  const p: Record<string, string> = {};
  for (const part of f.formatToParts(new Date(ms))) p[part.type] = part.value;
  const year = Number(p.year) * (p.era && /B/i.test(p.era) ? -1 : 1) + (p.era && /B/i.test(p.era) ? 1 : 0);
  return { year, month: Number(p.month), day: Number(p.day), hour: Number(p.hour) % 24, minute: Number(p.minute), second: Number(p.second), weekday: p.weekday };
}

/** Minutes east of UTC for a zone at an instant. */
export function zoneOffset(ms: number, zone: string): number {
  const p = parts(ms, zone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  if (p.year >= 0 && p.year < 100) return 0;
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60000);
}

const two = (n: number) => String(Math.abs(n)).padStart(2, '0');
const offsetText = (min: number, colon = true) => (min === 0 && colon ? 'Z' : `${min < 0 ? '-' : '+'}${two(Math.trunc(Math.abs(min) / 60))}${colon ? ':' : ''}${two(Math.abs(min) % 60)}`);
const yearText = (y: number) => (y >= 0 && y <= 9999 ? String(y).padStart(4, '0') : `${y < 0 ? '-' : '+'}${String(Math.abs(y)).padStart(6, '0')}`);

/** 2025-06-30T14:05:09+02:00 */
export function isoInZone(ms: number, zone: string): string {
  const p = parts(ms, zone);
  return `${yearText(p.year)}-${two(p.month)}-${two(p.day)}T${two(p.hour)}:${two(p.minute)}:${two(p.second)}${offsetText(zoneOffset(ms, zone))}`;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Monday, 30 June 2025, 14:05:09 (UTC+02:00) */
export function humanInZone(ms: number, zone: string): string {
  const p = parts(ms, zone);
  const off = zoneOffset(ms, zone);
  return `${p.weekday}, ${p.day} ${MONTHS[p.month - 1]} ${p.year}, ${two(p.hour)}:${two(p.minute)}:${two(p.second)} (UTC${off === 0 ? '' : offsetText(off)})`;
}

/** The instant at which a zone's clock shows the given wall time. */
export function zonedToEpoch(y: number, mo: number, d: number, h: number, mi: number, s: number, zone: string): number {
  const wall = Date.UTC(y, mo - 1, d, h, mi, s);
  let guess = wall - zoneOffset(wall, zone) * 60000;
  guess = wall - zoneOffset(guess, zone) * 60000;
  return guess;
}

export function relative(ms: number, now = Date.now()): string {
  const diff = ms - now;
  const abs = Math.abs(diff);
  if (abs < 1000) return 'right now';
  const steps: [number, string][] = [[31557600000, 'year'], [2629800000, 'month'], [604800000, 'week'], [86400000, 'day'], [3600000, 'hour'], [60000, 'minute'], [1000, 'second']];
  const out: string[] = [];
  let rest = abs;
  for (const [size, name] of steps) {
    if (rest >= size && out.length < 2) {
      const n = Math.floor(rest / size);
      rest -= n * size;
      out.push(`${n.toLocaleString('en-US')} ${name}${n === 1 ? '' : 's'}`);
    } else if (out.length) break;
  }
  return diff < 0 ? `${out.join(', ')} ago` : `in ${out.join(', ')}`;
}

export function isoWeek(year: number, month: number, day: number): { week: number; year: number; dayOfYear: number } {
  const date = new Date(Date.UTC(year, month - 1, day));
  const dayOfYear = Math.round((date.getTime() - Date.UTC(year, 0, 1)) / 86400000) + 1;
  const dow = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dow);
  const weekYear = date.getUTCFullYear();
  return { week: Math.ceil(((date.getTime() - Date.UTC(weekYear, 0, 1)) / 86400000 + 1) / 7), year: weekYear, dayOfYear };
}

const DAYS3 = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Wed, 15 Nov 2023 03:43:20 +0530 */
export function rfc2822(ms: number, zone: string): string {
  const p = parts(ms, zone);
  const dow = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
  return `${DAYS3[dow]}, ${two(p.day)} ${MONTHS[p.month - 1].slice(0, 3)} ${yearText(p.year)} ${two(p.hour)}:${two(p.minute)}:${two(p.second)} ${offsetText(zoneOffset(ms, zone), false)}`;
}
/** 2023-11-15T03:43:20.123+05:30, with as many fraction digits as the moment carries (3, 6 or 9). */
export function rfc3339(m: Moment, zone: string): string {
  const base = isoInZone(m.ms, zone);
  const sub = m.ns !== undefined ? ((m.ns % 1000000000n) + 1000000000n) % 1000000000n : BigInt(((m.ms % 1000) + 1000) % 1000) * 1000000n;
  let frac = sub.toString().padStart(9, '0');
  frac = frac.endsWith('000000') ? frac.slice(0, 3) : frac.endsWith('000') ? frac.slice(0, 6) : frac;
  return base.replace(/(T\d{2}:\d{2}:\d{2})/, `$1.${frac}`);
}
/** Excel serial date for the wall-clock time in a zone (1900 date system). */
export function excelSerial(ms: number, zone: string): number {
  const p = parts(ms, zone);
  const days = (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) + (((ms % 1000) + 1000) % 1000) - EXCEL_EPOCH_MS) / 86400000;
  // Excel believes 29 February 1900 existed, so serials before 1 March 1900 are one lower.
  return days < 61 ? days - 1 : days;
}
const nanos = (m: Moment) => m.ns ?? BigInt(m.ms) * 1000000n;
const floorDiv = (a: bigint, b: bigint) => (a >= 0n ? a / b : -((-a + b - 1n) / b));
export const dotNetTicks = (m: Moment) => floorDiv(nanos(m), 100n) + BigInt(EPOCH_0001_MS) * 10000n;
export const fileTime = (m: Moment) => floorDiv(nanos(m), 100n) + BigInt(EPOCH_1601_MS) * 10000n;
export function zoneAbbreviation(ms: number, zone: string): string {
  try { return new Intl.DateTimeFormat('en-US', { timeZone: zoneOf(zone), timeZoneName: 'short' }).formatToParts(new Date(ms)).find((p) => p.type === 'timeZoneName')?.value ?? ''; }
  catch { return ''; }
}

export function describe(m: Moment, zone: string, now = Date.now()): KvRow[] {
  const z = zoneOf(zone);
  const p = parts(m.ms, z);
  const w = isoWeek(p.year, p.month, p.day);
  const inRange = Math.abs(m.ms) <= 253402300799999 && m.ms >= -62135596800000;
  const ns = nanos(m);
  const dow = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay() || 7;
  const sec = Math.floor(m.ms / 1000);
  const serial = excelSerial(m.ms, z);
  const off = zoneOffset(m.ms, z);
  const jan = zoneOffset(Date.UTC(p.year, 0, 1), z), jul = zoneOffset(Date.UTC(p.year, 6, 1), z);
  return [
    { label: 'Unix seconds', value: String(sec) },
    { label: 'Unix milliseconds', value: String(m.ms) },
    { label: 'Unix microseconds', value: floorDiv(ns, 1000n).toString() },
    { label: 'Unix nanoseconds', value: ns.toString() },
    { label: 'ISO 8601 (UTC)', value: new Date(m.ms).toISOString() },
    { label: `ISO 8601 (${z})`, value: isoInZone(m.ms, z) },
    { label: z, value: humanInZone(m.ms, z), hint: [zoneAbbreviation(m.ms, z), jan !== jul ? (off === Math.max(jan, jul) ? 'daylight saving time in effect' : 'standard time') : 'no daylight saving in this zone'].filter(Boolean).join(', ') },
    { label: 'UTC', value: humanInZone(m.ms, 'UTC') },
    { label: 'RFC 3339', value: rfc3339(m, z), hint: 'Internet timestamps: JSON APIs, Atom, logs' },
    ...(inRange ? [
      { label: 'RFC 2822', value: new Date(m.ms).toUTCString().replace('GMT', '+0000'), hint: 'Email Date header' },
      ...(off !== 0 ? [{ label: `RFC 2822 (${z})`, value: rfc2822(m.ms, z) }] : []),
      { label: 'HTTP date (RFC 9110)', value: new Date(m.ms).toUTCString(), hint: 'Date, Expires and Last-Modified headers' },
    ] : []),
    { label: 'SQL datetime', value: `${isoInZone(m.ms, z).slice(0, 19).replace('T', ' ')}`, hint: `Wall-clock time in ${z}, no offset` },
    { label: 'ISO week date', value: `${yearText(w.year)}-W${two(w.week)}-${dow}` },
    { label: 'ISO ordinal date', value: `${yearText(p.year)}-${String(w.dayOfYear).padStart(3, '0')}` },
    ...(serial >= 1 && inRange ? [{ label: 'Excel serial date', value: String(Math.round(serial * 1e8) / 1e8), hint: `1900 date system, wall-clock time in ${z}. The 1904 system (old Mac files) gives ${Math.round((serial - 1462) * 1e8) / 1e8}` }] : []),
    ...(m.ms >= -EPOCH_0001_MS ? [{ label: '.NET ticks', value: dotNetTicks(m).toString(), hint: 'DateTime.Ticks in UTC: 100 ns steps since 0001-01-01' }] : []),
    ...(m.ms >= -EPOCH_1601_MS ? [
      { label: 'LDAP / Windows FILETIME', value: fileTime(m).toString(), hint: 'Active Directory lastLogon, pwdLastSet: 100 ns steps since 1601-01-01 UTC' },
      { label: 'WebKit / Chrome time', value: (floorDiv(ns, 1000n) + BigInt(EPOCH_1601_MS) * 1000n).toString(), hint: 'Microseconds since 1601-01-01 UTC' },
    ] : []),
    { label: 'Apple Cocoa time', value: String(Number((m.ms / 1000 - EPOCH_2001_S).toFixed(3))), hint: 'Seconds since 2001-01-01 UTC (NSDate, Core Data)' },
    { label: 'Julian date', value: (m.ms / 86400000 + 2440587.5).toFixed(5) },
    ...(sec >= 0 && sec <= 0xffffffff ? [
      { label: 'Hex seconds', value: `0x${sec.toString(16)}` },
      { label: 'MongoDB ObjectId at this time', value: `${sec.toString(16).padStart(8, '0')}0000000000000000`, hint: 'Use in _id range queries' },
    ] : []),
    { label: 'Relative', value: relative(m.ms, now) },
    { label: 'Week', value: `Week ${w.week} of ${w.year}, day ${w.dayOfYear} of the year` },
    { label: 'Read as', value: m.readAs },
  ];
}

/** The same instant on clocks around the world. */
export function worldRows(ms: number, zones: string[]): string[][] {
  return zones.map((z) => { const off = zoneOffset(ms, z); return [z.replace(/_/g, ' '), isoInZone(ms, z).slice(0, 19).replace('T', ' '), parts(ms, z).weekday, `UTC${off === 0 ? '' : offsetText(off)}`, zoneAbbreviation(ms, z)]; });
}

const SCAN = /(?<![\w.])(\d{19}|\d{16}|\d{13}|\d{10})(?![\w]|\.\d)/g;
/** Replace every Unix timestamp found inside free text (10, 13, 16 or 19 digits) with a readable date. */
export function convertInText(text: string, zone: string, keep = false): { text: string; count: number } {
  let count = 0;
  const out = text.replace(SCAN, (all) => {
    const n = Number(all.slice(0, 10));
    // Ten digits starting from 2001 up to 2100: outside that, a long number is more likely an id than a time.
    if (n < 978307200 || n > 4102444800) return all;
    count++;
    const ms = all.length === 10 ? n * 1000 : all.length === 13 ? Number(all) : Number(BigInt(all) / (all.length === 16 ? 1000n : 1000000n));
    const iso = all.length === 10 ? isoInZone(ms, zone) : isoInZone(ms, zone).replace(/(T\d{2}:\d{2}:\d{2})/, `$1.${String(ms % 1000).padStart(3, '0')}`);
    return keep ? `${all} [${iso}]` : iso;
  });
  return { text: out, count };
}

const ZONES = ['UTC', 'Pacific/Honolulu', 'America/Anchorage', 'America/Los_Angeles', 'America/Vancouver', 'America/Phoenix', 'America/Denver', 'America/Chicago', 'America/Mexico_City',
  'America/New_York', 'America/Toronto', 'America/Bogota', 'America/Lima', 'America/Caracas', 'America/Halifax', 'America/Santiago', 'America/St_Johns', 'America/Sao_Paulo',
  'America/Argentina/Buenos_Aires', 'Atlantic/Reykjavik', 'Europe/London', 'Europe/Dublin', 'Europe/Lisbon', 'Africa/Casablanca', 'Africa/Lagos', 'Europe/Madrid', 'Europe/Paris',
  'Europe/Brussels', 'Europe/Amsterdam', 'Europe/Berlin', 'Europe/Zurich', 'Europe/Rome', 'Europe/Vienna', 'Europe/Prague', 'Europe/Stockholm', 'Europe/Oslo', 'Europe/Copenhagen',
  'Europe/Warsaw', 'Europe/Budapest', 'Europe/Athens', 'Europe/Bucharest', 'Europe/Helsinki', 'Europe/Kyiv', 'Africa/Cairo', 'Africa/Johannesburg', 'Asia/Jerusalem', 'Europe/Istanbul',
  'Europe/Moscow', 'Asia/Riyadh', 'Africa/Nairobi', 'Asia/Tehran', 'Asia/Dubai', 'Asia/Kabul', 'Asia/Karachi', 'Asia/Tashkent', 'Asia/Kolkata', 'Asia/Colombo', 'Asia/Kathmandu',
  'Asia/Dhaka', 'Asia/Yangon', 'Asia/Bangkok', 'Asia/Ho_Chi_Minh', 'Asia/Jakarta', 'Asia/Singapore', 'Asia/Kuala_Lumpur', 'Asia/Hong_Kong', 'Asia/Shanghai', 'Asia/Taipei', 'Asia/Manila',
  'Australia/Perth', 'Asia/Seoul', 'Asia/Tokyo', 'Australia/Darwin', 'Australia/Adelaide', 'Australia/Brisbane', 'Australia/Sydney', 'Australia/Melbourne', 'Pacific/Guam', 'Pacific/Noumea',
  'Pacific/Auckland', 'Pacific/Fiji', 'Pacific/Chatham', 'Pacific/Apia', 'Pacific/Kiritimati'];
const WORLD = ['UTC', 'America/Los_Angeles', 'America/Denver', 'America/Chicago', 'America/New_York', 'America/Sao_Paulo', 'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Europe/Moscow',
  'Africa/Lagos', 'Africa/Johannesburg', 'Asia/Dubai', 'Asia/Karachi', 'Asia/Kolkata', 'Asia/Dhaka', 'Asia/Bangkok', 'Asia/Singapore', 'Asia/Shanghai', 'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Auckland'];
const zone: OptionSpec = { id: 'zone', label: 'Time zone', kind: 'select', default: 'local', help: 'Used to display results and to read dates that do not state their own offset.',
  choices: [{ value: 'local', label: 'This device' }, ...ZONES.map((z) => ({ value: z, label: z.replace(/_/g, ' ') })), { value: 'other', label: 'Another zone (type its name)' }] };
const zoneOther: OptionSpec = { id: 'zoneOther', label: 'Zone name', kind: 'text', placeholder: 'Asia/Kolkata, Europe/Zurich, +05:30', showIf: (o) => o.zone === 'other',
  help: 'Any IANA time zone name. Fixed offsets such as +05:30 work on recent browsers.' };
/** The zone chosen by the two options, checked. */
const pickZone = (opt: Record<string, any>) => checkZone(opt.zone === 'other' ? String(opt.zoneOther ?? '').trim() || 'local' : String(opt.zone ?? 'local'));
const UNIT_CHOICES = [{ value: 'auto', label: 'Detect automatically' }, { value: 's', label: 'Unix seconds' }, { value: 'ms', label: 'Unix milliseconds' }, { value: 'us', label: 'Unix microseconds' },
  { value: 'ns', label: 'Unix nanoseconds' }, { value: 'excel', label: 'Excel serial date' }, { value: 'ticks', label: '.NET ticks' }, { value: 'filetime', label: 'LDAP / Windows FILETIME' },
  { value: 'webkit', label: 'WebKit / Chrome time' }, { value: 'cocoa', label: 'Apple Cocoa seconds (since 2001)' }, { value: 'julian', label: 'Julian date' }];
const EXTRA: Record<string, { label: string; get: (m: Moment, z: string) => string }> = {
  rfc2822: { label: 'RFC 2822', get: (m, z) => rfc2822(m.ms, z) },
  rfc3339: { label: 'RFC 3339', get: (m, z) => rfc3339(m, z) },
  http: { label: 'HTTP date', get: (m) => new Date(m.ms).toUTCString() },
  sql: { label: 'SQL datetime', get: (m, z) => isoInZone(m.ms, z).slice(0, 19).replace('T', ' ') },
  week: { label: 'ISO week date', get: (m, z) => { const p = parts(m.ms, z), w = isoWeek(p.year, p.month, p.day); return `${yearText(w.year)}-W${two(w.week)}-${new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay() || 7}`; } },
  excel: { label: 'Excel serial', get: (m, z) => String(Math.round(excelSerial(m.ms, z) * 1e8) / 1e8) },
  ticks: { label: '.NET ticks', get: (m) => dotNetTicks(m).toString() },
  filetime: { label: 'LDAP / FILETIME', get: (m) => fileTime(m).toString() },
  human: { label: 'Long form', get: (m, z) => humanInZone(m.ms, z) },
};

export default defineTool({
  id: 'timestamp-tools', name: 'Timestamps', category: 'developer', icon: 'Clock',
  description: 'Convert Unix timestamps, dates and other time formats (RFC 2822, RFC 3339, ISO week, Excel, .NET ticks, LDAP/FILETIME) in any time zone, one at a time or in batches.',
  keywords: ['epoch', 'unix time', 'iso 8601', 'date', 'time zone', 'rfc 3339', 'rfc 2822', 'excel date', 'ticks', 'filetime', 'ldap'],
  modes: [
    { id: 'timestamp-converter', name: 'Timestamp converter',
      help: {
        summary: 'A Unix timestamp is a count of seconds since 1 January 1970 UTC, used by computers to store a moment in time. This turns a timestamp into a readable date, or a date into a timestamp, and shows the same moment in every common format and in time zones around the world.',
        steps: [
          'Paste one timestamp or date. You get every format, plus an "Around the world" tab.',
          'Paste several, one per line, to get a table with one row each.',
          'To convert timestamps buried in log text, set "With several lines" to "Find Unix timestamps inside the text".',
        ],
        example: { input: '1700000000', output: 'ISO 8601 (UTC): 2023-11-14T22:13:20.000Z\nUnix milliseconds: 1700000000000\nRead as: Unix seconds (detected from the size of the number)', note: 'Three of the rows.' },
        notes: [
          'With "Detect automatically" the unit is guessed from the size of the number, which is right for present-day dates. A millisecond value from before about 1973 would be read as seconds; set "Numbers are" to be sure.',
          'A date written as 2025-06-30 14:05 with no offset is taken to be in the chosen time zone. Dates in other styles, such as "30 June 2025 14:05" or 06/30/2025, are taken to be in the chosen time zone too, and a date like 03/04/2025 is read month first.',
          'A date that states its own offset or zone, such as 2025-06-30T14:05:00+02:00, "30 June 2025 14:05 GMT" or an email Date header, keeps it; the chosen time zone is then only used to display the result. The "Read as" row says which of the two happened.',
          'Type "now", "today", "tomorrow" or "yesterday" in place of a date.',
          'A version 1, 6 or 7 UUID, a ULID or a MongoDB ObjectId shows the time it was created. Other UUID versions hold no time.',
          'Log scanning only converts whole numbers of exactly 10, 13, 16 or 19 digits that fall between 2001 and 2100, so that IDs are not mistaken for times.',
          'Excel serial dates use the 1900 date system and hold no time zone; they are read as clock time in the chosen zone.',
        ],
      },
      keywords: ['epoch to date', 'iso 8601', 'time zone', 'milliseconds', 'batch', 'rfc 2822', 'rfc 3339', 'excel serial', 'dotnet ticks', 'filetime', 'ldap timestamp', 'uuid time', 'ulid', 'objectid', 'log timestamps'],
      description: 'Paste a timestamp or date to see it in every common format and around the world. Several lines give a table. Reads Unix time in any unit, ISO 8601, RFC 2822, ISO week dates, Excel serials, .NET ticks, LDAP/FILETIME, and the time inside UUIDs, ULIDs and ObjectIds.',
      inputs: [{ id: 'src', kind: 'code', label: 'Timestamps or dates, one per line', sample: '1700000000', placeholder: '1700000000\n1700000000000\n2025-06-30T14:05:00Z\nMon, 30 Jun 2025 14:05:00 +0200\n2025-W27-1\n133432736000000000\nnow' }],
      options: [
        zone, zoneOther,
        { id: 'unit', label: 'Numbers are', kind: 'select', default: 'auto', choices: UNIT_CHOICES,
          help: 'Detection goes by size: seconds, milliseconds, microseconds, WebKit, FILETIME, .NET ticks, then nanoseconds. Excel, Cocoa and Julian numbers must be chosen here.' },
        { id: 'batch', label: 'With several lines', kind: 'select', default: 'table', help: 'Choose the second setting to paste log lines: every Unix timestamp found in the text is replaced with a readable date.', choices: [{ value: 'table', label: 'One timestamp per line, as a table' }, { value: 'scan', label: 'Find Unix timestamps inside the text (logs)' }] },
        { id: 'extra', label: 'Extra table column', kind: 'select', default: 'none', help: 'One more format to add to the table when converting several lines.', showIf: (o) => o.batch !== 'scan',
          choices: [{ value: 'none', label: 'None' }, ...Object.entries(EXTRA).map(([value, e]) => ({ value, label: e.label }))] },
        { id: 'keep', label: 'Keep the number next to the date', kind: 'toggle', showIf: (o) => o.batch === 'scan' },
      ],
      run: ({ input, opt }) => {
        const src = input.src ?? '';
        const lines = src.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        if (!lines.length) throw new Idle();
        const now = Date.now();
        const z = pickZone(opt);
        if (opt.batch === 'scan') {
          const r = convertInText(src, z, !!opt.keep);
          return { kind: 'multi', parts: [
            { title: 'Converted text', output: { kind: 'code', value: r.text, filename: 'converted.txt' } },
            { title: 'Summary', output: { kind: 'kv', rows: [{ label: 'Timestamps converted', value: String(r.count), hint: 'Numbers of 10, 13, 16 or 19 digits that fall between 2001 and 2100' }, { label: 'Time zone', value: z }] } },
          ] };
        }
        if (lines.length === 1) {
          const m = parseMoment(lines[0], opt.unit, now, z);
          const zones = [...new Set([z, ...WORLD])];
          return { kind: 'multi', parts: [
            { title: 'Formats', output: { kind: 'kv', hero: true, rows: describe(m, z, now) } },
            { title: 'Around the world', output: { kind: 'table', filename: 'time-zones.csv', columns: ['Zone', 'Local time', 'Day', 'Offset', 'Abbreviation'], rows: worldRows(m.ms, zones) } },
          ] };
        }
        const extra = EXTRA[opt.extra as string];
        let bad = 0;
        const rows = lines.map((l) => {
          try {
            const m = parseMoment(l, opt.unit, now, z);
            return [l, String(Math.floor(m.ms / 1000)), String(m.ms), new Date(m.ms).toISOString(), isoInZone(m.ms, z), relative(m.ms, now), ...(extra ? [extra.get(m, z)] : []), m.readAs.replace(/ \(detected.*\)$/, '')];
          } catch { bad++; return [l, 'not a date', '', '', '', '', ...(extra ? [''] : []), '']; }
        });
        const good = rows.filter((r) => r[2] !== '').map((r) => Number(r[2]));
        return { kind: 'multi', parts: [
          { title: 'Table', output: { kind: 'table', filename: 'timestamps.csv', columns: ['Input', 'Unix seconds', 'Unix ms', 'ISO 8601 (UTC)', z, 'Relative', ...(extra ? [extra.label] : []), 'Read as'], rows } },
          { title: 'Summary', output: { kind: 'kv', rows: [
            { label: 'Lines converted', value: `${lines.length - bad} of ${lines.length}` },
            ...(good.length > 1 ? [
              { label: 'Earliest', value: isoInZone(Math.min(...good), z) }, { label: 'Latest', value: isoInZone(Math.max(...good), z) },
              { label: 'Span', value: relative(Math.max(...good), Math.min(...good)).replace(/^in /, '') },
            ] : []),
          ] } },
        ] };
      } },

    { id: 'unix-timestamp', name: 'Date to Unix time',
      help: {
        summary: 'Pick a date and time and get its Unix timestamp (seconds since 1 January 1970 UTC) along with every other format. Leave the date empty to get the current time.',
        steps: [
          'Choose the date and time, and the time zone that clock time is in.',
          'Optionally add or subtract an amount, for example 30 days for an expiry time.',
          'Copy the format you need. The first row is Unix seconds.',
        ],
        notes: [
          'With the date empty, the result is the time of the last calculation. It does not tick; change an option or run again to refresh.',
          'Added days and weeks are exact multiples of 24 hours, so across a daylight-saving change the clock time moves by an hour.',
          '"Start of that day" and "End of that day" are midnight and 23:59:59 in the chosen zone, for building date-range queries.',
        ],
      },
      keywords: ['epoch', 'current timestamp', 'now', 'date to epoch', 'date to ticks', 'date to excel serial'],
      description: 'Pick a date and time to get its Unix timestamp and every other format. Leave the date empty for the current time.',
      options: [
        { id: 'date', label: 'Date and time', kind: 'date', withTime: true, help: 'Empty means now.' },
        { ...zone, label: 'The date is in' }, zoneOther,
        { id: 'shift', label: 'Then add', kind: 'number', default: 0, step: 1, help: 'Use a negative number to subtract.' },
        { id: 'shiftUnit', label: 'Unit', kind: 'select', default: 'hours', choices: [{ value: 'seconds', label: 'Seconds' }, { value: 'minutes', label: 'Minutes' }, { value: 'hours', label: 'Hours' }, { value: 'days', label: 'Days' }, { value: 'weeks', label: 'Weeks' }] },
      ],
      run: ({ opt }) => {
        const now = Date.now();
        const z = pickZone(opt);
        const raw = String(opt.date ?? '').trim();
        let ms = now;
        if (raw) {
          const m = /^(\d{4,6})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(raw);
          if (!m) throw new Error('Pick a date and time, or clear the field to use the current time.');
          ms = zonedToEpoch(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0), z);
        }
        const size = { seconds: 1000, minutes: 60000, hours: 3600000, days: 86400000, weeks: 604800000 }[opt.shiftUnit as string] ?? 3600000;
        ms += Math.round((Number(opt.shift) || 0) * size);
        if (Math.abs(ms) > MAX_MS) throw new Error('That is outside the range dates can represent.');
        const p = parts(ms, z);
        const dayStart = zonedToEpoch(p.year, p.month, p.day, 0, 0, 0, z);
        const all = describe({ ms, readAs: '' }, z, now).filter((r) => r.label !== 'Read as');
        all[0] = { ...all[0], hint: raw ? undefined : 'The current time, as of the last calculation' };
        return { kind: 'kv', hero: true, rows: [
          ...all,
          { label: 'Start of that day', value: String(Math.floor(dayStart / 1000)), hint: isoInZone(dayStart, z) },
          { label: 'End of that day', value: String(Math.floor(zonedToEpoch(p.year, p.month, p.day, 23, 59, 59, z) / 1000)) },
        ] };
      } },
  ],
});
