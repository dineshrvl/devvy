/** Date arithmetic helpers. Date-only values are handled as UTC midnights so daylight saving never shifts a day count. */

export const DAY = 86400000;
const pad = (n: number, w = 2) => String(Math.trunc(Math.abs(n))).padStart(w, '0');

export const todayText = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const nowText = () => { const d = new Date(); return `${todayText()}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };

/** "2026-03-09" (anything after the date part is ignored) -> UTC midnight. Blank means today. */
export function parseDay(src: string | undefined, label = 'The date'): Date {
  const s = String(src ?? '').trim() || todayText();
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) throw new Error(`${label} is not a valid date. Use the form YYYY-MM-DD.`);
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) throw new Error(`${label} does not exist in the calendar.`);
  return d;
}
/** "2026-03-09T14:30" in the device's time zone. Blank means now. */
export function parseLocal(src: string | undefined, label = 'The date'): Date {
  const s = String(src ?? '').trim();
  if (!s) return new Date();
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  const d = m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)) : new Date(s);
  if (isNaN(d.getTime())) throw new Error(`${label} is not a valid date and time.`);
  return d;
}
export const dayText = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const longDay = (d: Date) => d.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const daysBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / DAY);
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
/** Add calendar months, clamping to the last day of a shorter month (31 Jan + 1 month = 28 or 29 Feb). */
export function addMonths(d: Date, n: number): Date {
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + n, day = d.getUTCDate();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(day, last)));
}

/** Calendar difference as whole years, months and days. The order of the two dates does not matter. */
export function calendarDiff(a: Date, b: Date): { years: number; months: number; days: number; totalDays: number } {
  if (a > b) [a, b] = [b, a];
  let months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
  if (addMonths(a, months) > b) months--;
  return { years: Math.floor(months / 12), months: months % 12, days: daysBetween(addMonths(a, months), b), totalDays: daysBetween(a, b) };
}
export function diffText(d: { years: number; months: number; days: number }): string {
  const p = (n: number, w: string) => (n ? `${n} ${w}${n === 1 ? '' : 's'}` : '');
  return [p(d.years, 'year'), p(d.months, 'month'), p(d.days, 'day')].filter(Boolean).join(', ') || '0 days';
}

/** Days from `a` up to `b` that are not weekend days or listed holidays. `weekend` holds getUTCDay numbers. */
export function workingDays(a: Date, b: Date, weekend: number[] = [0, 6], holidays: Set<string> = new Set(), includeEnd = true) {
  if (a > b) [a, b] = [b, a];
  const total = daysBetween(a, b) + (includeEnd ? 1 : 0);
  if (total > 366 * 400) throw new Error('The range is too long. Keep it under 400 years.');
  let working = 0, weekendDays = 0, holidayDays = 0;
  for (let i = 0; i < total; i++) {
    const d = addDays(a, i);
    if (weekend.includes(d.getUTCDay())) weekendDays++;
    else if (holidays.has(dayText(d))) holidayDays++;
    else working++;
  }
  return { working, weekendDays, holidayDays, total };
}
/** Move forward (or back, for negative n) by working days. The start day itself is not counted. */
export function addWorkingDays(start: Date, n: number, weekend: number[] = [0, 6], holidays: Set<string> = new Set()): Date {
  if (weekend.length >= 7) throw new Error('Every day is marked as a weekend day.');
  if (Math.abs(n) > 200000) throw new Error('That is too many days.');
  let d = start;
  const step = n < 0 ? -1 : 1;
  for (let left = Math.abs(n); left > 0;) {
    d = addDays(d, step);
    if (!weekend.includes(d.getUTCDay()) && !holidays.has(dayText(d))) left--;
  }
  return d;
}
export function parseHolidays(src: string): Set<string> {
  const out = new Set<string>();
  for (const part of String(src ?? '').split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean)) out.add(dayText(parseDay(part, `Holiday "${part}"`)));
  return out;
}

/** ISO 8601 week: weeks start on Monday and week 1 holds the first Thursday of the year. */
export function isoWeek(d: Date): { year: number; week: number; weekday: number } {
  const weekday = d.getUTCDay() || 7;
  const thursday = addDays(d, 4 - weekday);
  const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
  return { year: thursday.getUTCFullYear(), week: Math.floor(daysBetween(yearStart, thursday) / 7) + 1, weekday };
}
export const dayOfYear = (d: Date) => daysBetween(new Date(Date.UTC(d.getUTCFullYear(), 0, 1)), d) + 1;
export const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

// ---- Durations ---------------------------------------------------------------------------------

const UNIT_SECONDS: Record<string, number> = {
  w: 604800, wk: 604800, wks: 604800, week: 604800, weeks: 604800,
  d: 86400, day: 86400, days: 86400,
  h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600,
  m: 60, min: 60, mins: 60, minute: 60, minutes: 60,
  s: 1, sec: 1, secs: 1, second: 1, seconds: 1,
  ms: 0.001, millisecond: 0.001, milliseconds: 0.001,
};

/** One duration: "1h 30m", "2:20:00", "90 min", "PT1H30M", or a bare number of seconds. Returns seconds. */
export function parseDuration(src: string): number {
  const s = src.trim().toLowerCase();
  if (!s) throw new Error('A duration is missing between two signs.');
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  if (/^\d+(:\d{1,2}){1,3}(\.\d+)?$/.test(s)) {
    const p = s.split(':').map(Number);
    if (p.slice(1).some((v, i) => (p.length === 4 && i === 0 ? v >= 24 : v >= 60))) throw new Error(`"${src.trim()}" has minutes or seconds above 59.`);
    const [sec, min, hr, day] = [...p].reverse();
    // Two parts are read as hours:minutes, the way a clock shows them.
    return p.length === 2 ? p[0] * 3600 + p[1] * 60 : sec + min * 60 + (hr ?? 0) * 3600 + (day ?? 0) * 86400;
  }
  const iso = s.match(/^p(?:(\d+(?:\.\d+)?)w)?(?:(\d+(?:\.\d+)?)d)?(?:t(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m)?(?:(\d+(?:\.\d+)?)s)?)?$/);
  if (iso && s.length > 1) return (+iso[1] || 0) * 604800 + (+iso[2] || 0) * 86400 + (+iso[3] || 0) * 3600 + (+iso[4] || 0) * 60 + (+iso[5] || 0);
  let total = 0, rest = s;
  const re = /^\s*(\d+(?:\.\d+)?)\s*([a-z]+)\s*,?/;
  while (rest.trim()) {
    const m = rest.match(re);
    if (!m || !(m[2] in UNIT_SECONDS)) throw new Error(`"${src.trim()}" is not a duration. Write it like 1h 30m, 2:20:00 or 90 min.`);
    total += Number(m[1]) * UNIT_SECONDS[m[2]];
    rest = rest.slice(m[0].length);
  }
  return total;
}
/** A sum such as "1h 30m + 2:20:00 - 45s". Returns each term and the total, in seconds. */
export function sumDurations(src: string): { terms: { text: string; seconds: number }[]; total: number } {
  const terms: { text: string; seconds: number }[] = [];
  let sign = 1, buf = '';
  const flush = () => { const sec = parseDuration(buf) * sign; terms.push({ text: `${sign < 0 ? '- ' : ''}${buf.trim()}`, seconds: sec }); buf = ''; };
  const text = src.replace(/\n+/g, ' + ').trim().replace(/^\+\s*/, '').replace(/(\+\s*)+$/, '');
  for (const ch of text) {
    if ((ch === '+' || ch === '-' || ch === '−') && buf.trim()) { flush(); sign = ch === '+' ? 1 : -1; }
    else if ((ch === '-' || ch === '−') && !buf.trim()) sign = -sign;
    else if (ch === '+' && !buf.trim()) { /* repeated plus */ }
    else buf += ch;
  }
  flush();
  return { terms, total: terms.reduce((a, t) => a + t.seconds, 0) };
}
/** 5400 -> "1:30:00"; days are folded into hours. */
export function clockText(seconds: number): string {
  const neg = seconds < 0, s = Math.abs(seconds);
  const whole = Math.floor(s + 1e-9), frac = s - whole;
  const f = frac > 1e-6 ? `.${frac.toFixed(3).slice(2).replace(/0+$/, '')}` : '';
  return `${neg ? '-' : ''}${Math.floor(whole / 3600)}:${pad(Math.floor(whole / 60) % 60)}:${pad(whole % 60)}${f === '.' ? '' : f}`;
}
/** 93784 -> "P1DT2H3M4S" */
export function isoDuration(seconds: number): string {
  const neg = seconds < 0;
  let s = Math.round(Math.abs(seconds) * 1000) / 1000;
  const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s = Math.round((s - m * 60) * 1000) / 1000;
  const time = `${h ? `${h}H` : ''}${m ? `${m}M` : ''}${s ? `${s}S` : ''}`;
  return `${neg ? '-' : ''}P${d ? `${d}D` : ''}${time ? `T${time}` : ''}` + (!d && !time ? 'T0S' : '');
}
export function durationWords(seconds: number): string {
  let s = Math.round(Math.abs(seconds));
  const out: string[] = [];
  for (const [n, w] of [[86400, 'day'], [3600, 'hour'], [60, 'minute'], [1, 'second']] as [number, string][]) {
    const v = Math.floor(s / n); s -= v * n;
    if (v) out.push(`${v.toLocaleString('en-US')} ${w}${v === 1 ? '' : 's'}`);
  }
  return (seconds < 0 ? 'minus ' : '') + (out.join(', ') || '0 seconds');
}

// ---- Time zones --------------------------------------------------------------------------------

/** Offset of a zone from UTC at an instant, in milliseconds (positive east of Greenwich). */
export function zoneOffset(zone: string, ts: number): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(ts));
  const v: Record<string, number> = {};
  for (const p of parts) if (p.type !== 'literal') v[p.type] = Number(p.value);
  return Date.UTC(v.year, v.month - 1, v.day, v.hour % 24, v.minute, v.second) - Math.floor(ts / 1000) * 1000;
}
/** The instant at which a wall-clock time occurs in a zone. */
export function zonedToInstant(y: number, mo: number, d: number, h: number, mi: number, zone: string): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let t = guess - zoneOffset(zone, guess);
  const again = guess - zoneOffset(zone, t);
  if (again !== t) t = again;
  return t;
}
export function offsetText(ms: number): string {
  const min = Math.round(ms / 60000);
  return `${min < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(min) / 60))}:${pad(Math.abs(min) % 60)}`;
}
export function zoneList(): string[] {
  let list: string[] = [];
  try { list = (Intl as any).supportedValuesOf('timeZone'); } catch { /* older runtime */ }
  if (!list.length) list = ['America/Los_Angeles', 'America/Denver', 'America/Chicago', 'America/New_York', 'America/Sao_Paulo', 'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Europe/Moscow', 'Africa/Cairo', 'Africa/Johannesburg', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Dhaka', 'Asia/Bangkok', 'Asia/Singapore', 'Asia/Shanghai', 'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Auckland'];
  return list.includes('UTC') ? list : ['UTC', ...list];
}
export const localZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } };

const ZONE_ALIASES: Record<string, string> = {
  utc: 'UTC', gmt: 'UTC', z: 'UTC', zulu: 'UTC',
  ist: 'Asia/Kolkata', india: 'Asia/Kolkata', mumbai: 'Asia/Kolkata', bombay: 'Asia/Kolkata', delhi: 'Asia/Kolkata', 'new delhi': 'Asia/Kolkata', bangalore: 'Asia/Kolkata', bengaluru: 'Asia/Kolkata',
  chennai: 'Asia/Kolkata', hyderabad: 'Asia/Kolkata', pune: 'Asia/Kolkata', calcutta: 'Asia/Kolkata', ahmedabad: 'Asia/Kolkata',
  pst: 'America/Los_Angeles', pdt: 'America/Los_Angeles', pt: 'America/Los_Angeles', 'san francisco': 'America/Los_Angeles', seattle: 'America/Los_Angeles', 'san diego': 'America/Los_Angeles', 'las vegas': 'America/Los_Angeles', 'silicon valley': 'America/Los_Angeles',
  mst: 'America/Denver', mdt: 'America/Denver', mt: 'America/Denver', 'salt lake city': 'America/Denver',
  cst: 'America/Chicago', cdt: 'America/Chicago', ct: 'America/Chicago', dallas: 'America/Chicago', houston: 'America/Chicago', austin: 'America/Chicago',
  est: 'America/New_York', edt: 'America/New_York', et: 'America/New_York', boston: 'America/New_York', washington: 'America/New_York', 'washington dc': 'America/New_York', miami: 'America/New_York', atlanta: 'America/New_York', philadelphia: 'America/New_York', nyc: 'America/New_York',
  montreal: 'America/Toronto', ottawa: 'America/Toronto', 'rio de janeiro': 'America/Sao_Paulo', rio: 'America/Sao_Paulo',
  bst: 'Europe/London', uk: 'Europe/London', manchester: 'Europe/London', edinburgh: 'Europe/London',
  cet: 'Europe/Berlin', cest: 'Europe/Berlin', munich: 'Europe/Berlin', frankfurt: 'Europe/Berlin', hamburg: 'Europe/Berlin', geneva: 'Europe/Zurich', barcelona: 'Europe/Madrid', milan: 'Europe/Rome',
  eet: 'Europe/Athens', eest: 'Europe/Athens', msk: 'Europe/Moscow', 'st petersburg': 'Europe/Moscow',
  gst: 'Asia/Dubai', 'abu dhabi': 'Asia/Dubai', uae: 'Asia/Dubai', doha: 'Asia/Qatar', 'tel aviv': 'Asia/Jerusalem', pkt: 'Asia/Karachi', islamabad: 'Asia/Karachi', lahore: 'Asia/Karachi',
  sgt: 'Asia/Singapore', hkt: 'Asia/Hong_Kong', beijing: 'Asia/Shanghai', shenzhen: 'Asia/Shanghai', china: 'Asia/Shanghai', jst: 'Asia/Tokyo', japan: 'Asia/Tokyo', osaka: 'Asia/Tokyo', kst: 'Asia/Seoul', korea: 'Asia/Seoul',
  hanoi: 'Asia/Ho_Chi_Minh', saigon: 'Asia/Ho_Chi_Minh', 'kuala lumpur': 'Asia/Kuala_Lumpur', kathmandu: 'Asia/Kathmandu',
  aest: 'Australia/Sydney', aedt: 'Australia/Sydney', canberra: 'Australia/Sydney', awst: 'Australia/Perth', acst: 'Australia/Adelaide', nzst: 'Pacific/Auckland', nzdt: 'Pacific/Auckland', wellington: 'Pacific/Auckland',
  hst: 'Pacific/Honolulu', hawaii: 'Pacific/Honolulu', akst: 'America/Anchorage', alaska: 'America/Anchorage', 'cape town': 'Africa/Johannesburg', sast: 'Africa/Johannesburg', wat: 'Africa/Lagos', eat: 'Africa/Nairobi',
};

/**
 * An IANA zone for what a person typed: a full name, a city ("Madrid", "Mumbai"), or a common abbreviation ("IST", "PST").
 * Abbreviations give the region's zone, so "EST" in July follows New York's daylight time.
 */
export function resolveZone(text: string, zones: string[] = zoneList()): string {
  const raw = String(text ?? '').trim();
  if (!raw) throw new Error('A time zone name is missing.');
  const key = raw.toLowerCase().replace(/[_.]/g, ' ').replace(/\s+/g, ' ');
  const norm = (z: string) => z.toLowerCase().replace(/_/g, ' ');
  const exact = zones.find((z) => norm(z) === key);
  if (exact) return exact;
  if (ZONE_ALIASES[key]) return ZONE_ALIASES[key];
  const city = zones.find((z) => norm(z).split('/').pop() === key);
  if (city) return city;
  const starts = zones.filter((z) => norm(z).split('/').pop()!.startsWith(key));
  if (starts.length === 1 || (starts.length > 1 && key.length >= 4)) return starts[0];
  // A name the runtime accepts although it is not in its list (older aliases such as Asia/Calcutta).
  try { new Intl.DateTimeFormat('en-US', { timeZone: raw.replace(/ /g, '_') }); return raw.replace(/ /g, '_'); } catch { /* not a zone */ }
  throw new Error(`"${raw}" is not a known time zone or city. Use a name such as Europe/Madrid, a city such as Mumbai, or an abbreviation such as PST.`);
}

export interface PlannerSlot { ts: number; local: { zone: string; hour: number; minute: number; dayShift: number; working: boolean }[]; workingCount: number }
/**
 * Slots across one calendar day of the first zone, with the wall-clock time in every zone and whether it
 * falls inside working hours there (Monday to Friday unless `weekends` is set).
 */
export function meetingSlots(y: number, mo: number, d: number, zones: string[], workStart = 9, workEnd = 18, stepMin = 60, weekends = false): PlannerSlot[] {
  const out: PlannerSlot[] = [];
  const baseDay = Date.UTC(y, mo - 1, d);
  for (let min = 0; min < 1440; min += stepMin) {
    const ts = zonedToInstant(y, mo, d, Math.floor(min / 60), min % 60, zones[0]);
    const local = zones.map((zone) => {
      const wall = new Date(ts + zoneOffset(zone, ts));
      const hour = wall.getUTCHours(), minute = wall.getUTCMinutes(), t = hour + minute / 60;
      const dayShift = Math.round((Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate()) - baseDay) / DAY);
      const dow = wall.getUTCDay();
      // A working day that runs past midnight (start 22, end 6) is handled as a wrap-around.
      const inHours = workStart <= workEnd ? t >= workStart && t < workEnd : t >= workStart || t < workEnd;
      return { zone, hour, minute, dayShift, working: inHours && (weekends || (dow !== 0 && dow !== 6)) };
    });
    out.push({ ts, local, workingCount: local.filter((l) => l.working).length });
  }
  return out;
}

/** Runs of consecutive slots where at least `need` zones are inside working hours, longest first. */
export function meetingWindows(slots: PlannerSlot[], need: number): { from: number; to: number }[] {
  const runs: { from: number; to: number }[] = [];
  let start = -1;
  slots.forEach((s, i) => {
    if (s.workingCount >= need) { if (start < 0) start = i; }
    else if (start >= 0) { runs.push({ from: start, to: i - 1 }); start = -1; }
  });
  if (start >= 0) runs.push({ from: start, to: slots.length - 1 });
  return runs.sort((a, b) => b.to - b.from - (a.to - a.from) || a.from - b.from);
}
