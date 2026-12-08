/**
 * Cron engine: parses Unix (5 fields), seconds-first (6 fields), Quartz (6 or 7 fields) and
 * AWS EventBridge (6 fields, year last) expressions and works out run times in any IANA time zone.
 * Supports lists, ranges, steps, names, and the L, L-n, W, LW, nL and n#k day forms.
 */

export type Flavour = 'unix' | 'seconds' | 'quartz' | 'aws';
export const FLAVOUR_NAME: Record<Flavour, string> = {
  unix: 'Unix cron (5 fields)', seconds: 'With seconds (6 fields)', quartz: 'Quartz (6 or 7 fields)', aws: 'AWS EventBridge (6 fields)',
};

export type FieldKey = 'second' | 'minute' | 'hour' | 'dom' | 'month' | 'dow' | 'year';
export const FIELD_LABEL: Record<FieldKey, string> = { second: 'Second', minute: 'Minute', hour: 'Hour', dom: 'Day of month', month: 'Month', dow: 'Day of week', year: 'Year' };
export const LAYOUT: Record<Flavour, FieldKey[]> = {
  unix: ['minute', 'hour', 'dom', 'month', 'dow'],
  seconds: ['second', 'minute', 'hour', 'dom', 'month', 'dow'],
  quartz: ['second', 'minute', 'hour', 'dom', 'month', 'dow', 'year'],
  aws: ['minute', 'hour', 'dom', 'month', 'dow', 'year'],
};

const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const DAY_NAMES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
/** Sunday is 1 in Quartz and AWS, 0 (or 7) in Unix cron. */
export const sundayIsOne = (f: Flavour) => f === 'quartz' || f === 'aws';

export function allowedText(key: FieldKey, f: Flavour): string {
  switch (key) {
    case 'second': case 'minute': return '0-59';
    case 'hour': return '0-23';
    case 'dom': return '1-31, L, L-3, 15W, LW';
    case 'month': return '1-12 or JAN-DEC';
    case 'dow': return sundayIsOne(f) ? '1-7 or SUN-SAT (1 is Sunday), 6L, 2#1' : '0-7 or SUN-SAT (0 and 7 are Sunday), 5L, 1#2';
    case 'year': return f === 'aws' ? '1970-2199' : '1970-2099, optional';
  }
}

export interface CronSpec {
  flavour: Flavour;
  /** Field text keyed by position, in the order of LAYOUT[flavour] (the Quartz year may be absent). */
  parts: { key: FieldKey; value: string }[];
  second: number[]; minute: number[]; hour: number[];
  months: Set<number>;
  years: Set<number> | null;
  dom: { any: boolean; days: Set<number>; last: boolean; lastOffsets: number[]; nearest: number[]; lastWeekday: boolean };
  /** Weekdays are stored 0-6 with Sunday 0, whatever the flavour. */
  dow: { any: boolean; days: Set<number>; lastOf: number[]; nth: [number, number][] };
  /** Unix rule: when both day fields are restricted, a day matching either one runs. */
  orDays: boolean;
  /** True when the minute or hour field is a wildcard; such jobs do not catch up after a clock change. */
  wildcardTime: boolean;
}

const ALIASES: Record<string, string> = {
  '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *', '@monthly': '0 0 1 * *', '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@hourly': '0 * * * *',
};

function parseSet(field: string, label: string, min: number, max: number, names: string[] | null, nameBase: number, wrap: boolean): number[] {
  const value = (tok: string): number => {
    const up = tok.toUpperCase();
    if (names) { const i = names.indexOf(up); if (i >= 0) return i + nameBase; }
    if (!/^\d+$/.test(tok)) throw new Error(`${label}: "${tok}" is not a number${names ? ' or a name' : ''}.`);
    const n = Number(tok);
    if (n < min || n > max) throw new Error(`${label}: ${n} is out of range. Allowed: ${min}-${max}.`);
    return n;
  };
  const out = new Set<number>();
  for (const part of field.split(',')) {
    if (!part) throw new Error(`${label}: there is an empty item in the list "${field}".`);
    const [range, stepText, extra] = part.split('/');
    if (extra !== undefined) throw new Error(`${label}: "${part}" has more than one "/".`);
    let step = 1;
    if (stepText !== undefined) {
      if (!/^\d+$/.test(stepText) || Number(stepText) < 1) throw new Error(`${label}: the step in "${part}" must be a whole number of 1 or more.`);
      step = Number(stepText);
    }
    let a: number, b: number;
    if (range === '*' || range === '?') { a = min; b = max; }
    else if (range.includes('-')) {
      const [x, y, z] = range.split('-');
      if (z !== undefined || !x || !y) throw new Error(`${label}: "${range}" is not a range. Write it as 1-5.`);
      a = value(x); b = value(y);
    } else { a = value(range); b = stepText !== undefined ? max : a; }
    if (a > b) {
      if (!wrap) throw new Error(`${label}: the range ${range} runs backwards. Put the smaller value first.`);
      const seq: number[] = [];
      for (let v = a; v <= max; v++) seq.push(v);
      for (let v = min; v <= b; v++) seq.push(v);
      seq.forEach((v, i) => { if (i % step === 0) out.add(v); });
    } else for (let v = a; v <= b; v += step) out.add(v);
  }
  return [...out].sort((x, y) => x - y);
}

/** Work out which flavour an expression is written in from its field count and its use of "?". */
export function detectFlavour(fields: string[]): Flavour {
  if (fields.length === 5) return 'unix';
  if (fields.length === 7) return 'quartz';
  if (fields.length === 6) {
    if (fields[2] === '?' || fields[4] === '?') return 'aws';
    if (fields[3] === '?' || fields[5] === '?') return 'quartz';
    return 'seconds';
  }
  throw new Error(`A cron expression has 5 fields (minute hour day month weekday), 6 with seconds first, or up to 7 in Quartz. This one has ${fields.length}.`);
}

export function parseCron(input: string, flavour: Flavour | 'auto' = 'auto'): CronSpec {
  let raw = input.trim().replace(/\s+/g, ' ');
  if (!raw) throw new Error('Enter a cron expression such as */15 9-17 * * 1-5.');
  const aws = /^cron\((.*)\)$/i.exec(raw);
  if (aws) { raw = aws[1].trim(); if (flavour === 'auto') flavour = 'aws'; }
  if (/^rate\(/i.test(raw)) throw new Error('rate(...) is an AWS rate expression, not a cron expression. It simply repeats at the given interval.');
  if (raw.startsWith('@')) {
    if (raw.toLowerCase() === '@reboot') throw new Error('@reboot runs once when the system starts, so it has no schedule to show.');
    const hit = ALIASES[raw.toLowerCase()];
    if (!hit) throw new Error(`"${raw}" is not a known shortcut. Known: ${Object.keys(ALIASES).join(', ')}.`);
    raw = hit; flavour = 'unix';
  }
  const fields = raw.split(' ');
  const f: Flavour = flavour === 'auto' ? detectFlavour(fields) : flavour;
  const layout = LAYOUT[f];
  const okCount = f === 'quartz' ? fields.length === 6 || fields.length === 7 : fields.length === layout.length;
  if (!okCount) {
    throw new Error(`${FLAVOUR_NAME[f]} needs ${f === 'quartz' ? '6 or 7' : layout.length} fields (${layout.map((k) => FIELD_LABEL[k].toLowerCase()).join(', ')}). This expression has ${fields.length}.`);
  }
  const parts = fields.map((value, i) => ({ key: layout[i], value }));
  const get = (k: FieldKey) => parts.find((p) => p.key === k)?.value;
  const quartzLike = sundayIsOne(f);

  const plain = (k: FieldKey, min: number, max: number, fallback: string) => {
    const v = get(k) ?? fallback;
    if (v === '?') throw new Error(`${FIELD_LABEL[k]}: "?" is only allowed in the day-of-month and day-of-week fields.`);
    return parseSet(v, FIELD_LABEL[k], min, max, null, 0, false);
  };
  const second = plain('second', 0, 59, '0'), minute = plain('minute', 0, 59, '*'), hour = plain('hour', 0, 23, '*');
  const monthText = get('month')!;
  if (monthText === '?') throw new Error('Month: "?" is only allowed in the day-of-month and day-of-week fields.');
  const months = new Set(parseSet(monthText, 'Month', 1, 12, MONTH_NAMES, 1, quartzLike));
  const yearText = get('year');
  const years = yearText === undefined || yearText === '*' ? null : new Set(parseSet(yearText, 'Year', 1970, f === 'aws' ? 2199 : 2099, null, 0, false));

  const domText = get('dom')!, dowText = get('dow')!;
  if (domText === '?' && dowText === '?') throw new Error('Only one of day-of-month and day-of-week can be "?".');
  if (quartzLike) {
    if (domText !== '?' && dowText !== '?') {
      throw new Error(`${f === 'aws' ? 'AWS EventBridge' : 'Quartz'} needs "?" in either the day-of-month or the day-of-week field: the two cannot both be set. For example, write ${f === 'aws' ? '0 12 * * ? *' : '0 0 12 * * ?'}.`);
    }
  }

  const dom: CronSpec['dom'] = { any: domText === '*' || domText === '?', days: new Set(), last: false, lastOffsets: [], nearest: [], lastWeekday: false };
  if (!dom.any) {
    const rest: string[] = [];
    for (const item of domText.split(',')) {
      const up = item.toUpperCase();
      let m: RegExpExecArray | null;
      if (up === 'L') dom.last = true;
      else if (up === 'LW' || up === 'WL') dom.lastWeekday = true;
      else if ((m = /^L-(\d+)$/.exec(up))) { const n = Number(m[1]); if (n < 1 || n > 30) throw new Error(`Day of month: the offset in "${item}" must be 1-30.`); dom.lastOffsets.push(n); }
      else if ((m = /^(\d+)W$/.exec(up))) { const n = Number(m[1]); if (n < 1 || n > 31) throw new Error(`Day of month: "${item}" is out of range. Use 1W to 31W.`); dom.nearest.push(n); }
      else rest.push(item);
    }
    if (rest.length) for (const d of parseSet(rest.join(','), 'Day of month', 1, 31, null, 0, false)) dom.days.add(d);
  }

  const dow: CronSpec['dow'] = { any: dowText === '*' || dowText === '?', days: new Set(), lastOf: [], nth: [] };
  const dowMin = quartzLike ? 1 : 0, dowMax = 7;
  const toZeroBased = (n: number) => (quartzLike ? n - 1 : n % 7);
  if (!dow.any) {
    const one = (tok: string, item: string) => {
      const [v] = parseSet(tok, 'Day of week', dowMin, dowMax, DAY_NAMES, quartzLike ? 1 : 0, false);
      if (v === undefined) throw new Error(`Day of week: "${item}" is not valid.`);
      return toZeroBased(v);
    };
    const rest: string[] = [];
    for (const item of dowText.split(',')) {
      const up = item.toUpperCase();
      let m: RegExpExecArray | null;
      if (up === 'L') dow.days.add(6);
      else if ((m = /^([A-Z]{3}|\d)L$/.exec(up))) dow.lastOf.push(one(m[1], item));
      else if ((m = /^([A-Z]{3}|\d)#(\d+)$/.exec(up))) {
        const k = Number(m[2]);
        if (k < 1 || k > 5) throw new Error(`Day of week: in "${item}" the number after # must be 1-5 (first to fifth).`);
        dow.nth.push([one(m[1], item), k]);
      } else rest.push(item);
    }
    if (rest.length) for (const d of parseSet(rest.join(','), 'Day of week', dowMin, dowMax, DAY_NAMES, quartzLike ? 1 : 0, true)) dow.days.add(toZeroBased(d));
  }

  // Vixie cron treats a field starting with * as unrestricted when deciding between "either" and "both".
  const orDays = !quartzLike && !domText.startsWith('*') && domText !== '?' && !dowText.startsWith('*') && dowText !== '?';
  const wildcardTime = (get('minute') ?? '*').startsWith('*') || (get('hour') ?? '*').startsWith('*');
  return { flavour: f, parts, second, minute, hour, months, years, dom, dow, orDays, wildcardTime };
}

const daysIn = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
const weekday = (y: number, m0: number, d: number) => new Date(Date.UTC(y, m0, d)).getUTCDay();

/** The weekday (Monday to Friday) nearest to a day, without leaving the month. 0 when the month has no such day. */
export function nearestWeekday(y: number, m0: number, day: number): number {
  const dim = daysIn(y, m0);
  if (day > dim) return 0;
  const wd = weekday(y, m0, day);
  if (wd === 6) return day > 1 ? day - 1 : day + 2;
  if (wd === 0) return day < dim ? day + 1 : day - 2;
  return day;
}

export function dayMatches(spec: CronSpec, y: number, m0: number, d: number): boolean {
  const dim = daysIn(y, m0), wd = weekday(y, m0, d);
  const domOk = () => spec.dom.days.has(d) || (spec.dom.last && d === dim) || spec.dom.lastOffsets.some((n) => d === dim - n)
    || (spec.dom.lastWeekday && d === nearestWeekday(y, m0, dim)) || spec.dom.nearest.some((n) => d === nearestWeekday(y, m0, n));
  const dowOk = () => spec.dow.days.has(wd) || spec.dow.lastOf.some((w) => w === wd && d + 7 > dim) || spec.dow.nth.some(([w, k]) => w === wd && Math.ceil(d / 7) === k);
  if (spec.orDays) return domOk() || dowOk();
  return (spec.dom.any || domOk()) && (spec.dow.any || dowOk());
}

// ---------- time zones ----------

const formatters = new Map<string, Intl.DateTimeFormat>();
export const deviceZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } };

/** The wall-clock reading of an instant in a zone, expressed as if it were UTC milliseconds. */
export function wallClock(ms: number, tz: string): number {
  let f = formatters.get(tz);
  if (!f) {
    try { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); }
    catch { throw new Error(`"${tz}" is not a known time zone. Use an IANA name such as Europe/Berlin.`); }
    formatters.set(tz, f);
  }
  const p: Record<string, number> = {};
  for (const part of f.formatToParts(new Date(ms))) if (part.type !== 'literal') p[part.type] = Number(part.value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
}
const offsetAt = (ms: number, tz: string) => { const t = Math.floor(ms / 1000) * 1000; return wallClock(t, tz) - t; };

/** Next run times after `from` (exclusive), oldest first. */
export function nextRuns(spec: CronSpec, o: { tz?: string; from?: Date; count?: number } = {}): Date[] {
  const tz = o.tz || deviceZone();
  const count = Math.max(1, Math.min(500, Math.floor(o.count ?? 10)));
  const start = (o.from ?? new Date()).getTime();
  const out: Date[] = [];
  let last = start;
  const startWall = new Date(wallClock(start, tz));
  // Begin one day early: around a clock change, a run can belong to the previous wall-clock day.
  let cur = Date.UTC(startWall.getUTCFullYear(), startWall.getUTCMonth(), startWall.getUTCDate()) - 86400000;
  const lastYear = spec.years ? Math.max(...spec.years) : startWall.getUTCFullYear() + 100;
  const DAY = 86400000;
  const localOffset = (wallMidnight: number) => offsetAt(wallMidnight - offsetAt(wallMidnight, tz), tz);

  for (let guard = 0; guard < 80000 && out.length < count; guard++) {
    const dt = new Date(cur);
    const y = dt.getUTCFullYear(), m0 = dt.getUTCMonth(), d = dt.getUTCDate();
    if (y > lastYear) break;
    if (spec.years && !spec.years.has(y)) { cur = Date.UTC(y + 1, 0, 1); continue; }
    if (!spec.months.has(m0 + 1)) { cur = Date.UTC(y, m0 + 1, 1); continue; }
    if (!dayMatches(spec, y, m0, d)) { cur += DAY; continue; }

    const a = localOffset(cur), b = localOffset(cur + DAY);
    if (a === b) {
      scan: for (const h of spec.hour) for (const mi of spec.minute) for (const s of spec.second) {
        const e = cur + h * 3600000 + mi * 60000 + s * 1000 - a;
        if (e > last) { out.push(new Date(e)); last = e; if (out.length >= count) break scan; }
      }
    } else {
      // The clocks change on this day. Find the instant, then place each wall time on the right side of it.
      let lo = cur - a - 3600000, hi = cur + DAY - b + 3600000;
      while (hi - lo > 1000) { const mid = Math.floor((lo + hi) / 2000) * 1000; if (offsetAt(mid, tz) === a) lo = mid; else hi = mid; }
      const change = hi;
      const list: number[] = [];
      for (const h of spec.hour) for (const mi of spec.minute) for (const s of spec.second) {
        const w = cur + h * 3600000 + mi * 60000 + s * 1000;
        const e1 = w - a, e2 = w - b, ok1 = e1 < change, ok2 = e2 >= change;
        if (ok1) list.push(e1);
        if (ok2 && (!ok1 || spec.wildcardTime)) list.push(e2);
        // A time skipped by the clocks going forward: fixed-time jobs run straight after the jump, wildcard jobs do not.
        if (!ok1 && !ok2 && !spec.wildcardTime) list.push(change);
      }
      list.sort((p, q) => p - q);
      for (const e of list) if (e > last) { out.push(new Date(e)); last = e; if (out.length >= count) break; }
    }
    cur += DAY;
  }
  return out;
}

export interface CronInfo {
  /** The expression as evaluated (shortcuts expanded, cron(...) unwrapped). */
  expression: string; description: string; flavour: Flavour; hasSeconds: boolean;
  fields: { key: FieldKey; name: string; value: string; allowed: string }[];
  next: Date[]; notes: string[];
}

/** Describe a cron expression and list its next run times. `tz` is an IANA zone name; empty means the device zone. */
export async function explainCron(input: string, o: { tz?: string; count?: number; from?: Date; hour24?: boolean; flavour?: Flavour | 'auto' } = {}): Promise<CronInfo> {
  const spec = parseCron(input, o.flavour ?? 'auto');
  const expression = spec.parts.map((p) => p.value).join(' ');
  const { default: cronstrue } = await import('cronstrue');
  let description: string;
  try {
    description = cronstrue.toString(spec.flavour === 'aws' ? `0 ${expression}` : expression,
      { use24HourTimeFormat: o.hour24 ?? true, verbose: false, dayOfWeekStartIndexZero: !sundayIsOne(spec.flavour) });
  } catch (e) { throw new Error(String(e).replace(/^Error:\s*/, '')); }
  const next = nextRuns(spec, { tz: o.tz, from: o.from, count: o.count ?? 10 });
  const notes: string[] = [];
  if (spec.orDays) notes.push('Both day fields are set, so the job runs when either one matches (standard cron behaviour).');
  if (sundayIsOne(spec.flavour) && !spec.dow.any) notes.push('Day-of-week numbers here count from 1 = Sunday to 7 = Saturday.');
  if (spec.dom.days.size && [...spec.dom.days].every((d) => d > 28) && !spec.dom.last) notes.push('Months without that day are skipped. Use L for the last day of every month.');
  if (!next.length) notes.push('This schedule has no future run times.');
  return {
    expression, description, flavour: spec.flavour, hasSeconds: spec.flavour === 'seconds' || spec.flavour === 'quartz', next, notes,
    fields: spec.parts.map((p) => ({ key: p.key, name: FIELD_LABEL[p.key], value: p.value, allowed: allowedText(p.key, spec.flavour) })),
  };
}

export function formatIn(d: Date, tz?: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz || undefined, weekday: 'short', year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZoneName: 'short' }).format(d);
}
export function untilText(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `in ${d}d ${h}h` : h ? `in ${h}h ${m}m` : m ? `in ${m}m ${s % 60}s` : `in ${s}s`;
}

// ---------- visual builder ----------

export type FieldShape =
  | { kind: 'every' }
  | { kind: 'step'; start: number | null; step: number }
  | { kind: 'range'; from: number; to: number }
  | { kind: 'list'; values: number[] }
  | { kind: 'custom' };

export function fieldBounds(key: FieldKey, f: Flavour): { min: number; max: number; names?: string[] } {
  switch (key) {
    case 'second': case 'minute': return { min: 0, max: 59 };
    case 'hour': return { min: 0, max: 23 };
    case 'dom': return { min: 1, max: 31 };
    case 'month': return { min: 1, max: 12, names: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] };
    case 'dow': return sundayIsOne(f) ? { min: 1, max: 7, names: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] } : { min: 0, max: 6, names: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] };
    case 'year': return { min: 1970, max: f === 'aws' ? 2199 : 2099 };
  }
}

/** Read one field back into the simple shape the builder edits. Anything richer is "custom". */
export function fieldShape(value: string, key: FieldKey, f: Flavour): FieldShape {
  const { min, max } = fieldBounds(key, f);
  const v = value.trim();
  if (v === '*' || v === '?') return { kind: 'every' };
  let m: RegExpExecArray | null;
  if ((m = /^(\*|\d+)\/(\d+)$/.exec(v)) && Number(m[2]) >= 1) return { kind: 'step', start: m[1] === '*' ? null : Number(m[1]), step: Number(m[2]) };
  const inRange = (n: number) => n >= min && n <= (key === 'dow' && !sundayIsOne(f) ? 7 : max);
  if ((m = /^(\d+)-(\d+)$/.exec(v)) && inRange(Number(m[1])) && inRange(Number(m[2])) && Number(m[1]) <= Number(m[2])) return { kind: 'range', from: Number(m[1]), to: Number(m[2]) };
  if (/^\d+(,\d+)*$/.test(v)) {
    const values = [...new Set(v.split(',').map(Number).map((n) => (key === 'dow' && !sundayIsOne(f) && n === 7 ? 0 : n)))].sort((a, b) => a - b);
    if (values.every(inRange)) return { kind: 'list', values };
  }
  return { kind: 'custom' };
}

export function shapeToField(shape: FieldShape, key: FieldKey, f: Flavour, otherDayIsSet = false): string {
  const any = (key === 'dom' || key === 'dow') && sundayIsOne(f) && (key === 'dow' || otherDayIsSet) ? '?' : '*';
  switch (shape.kind) {
    case 'every': return any;
    case 'step': return `${shape.start === null ? '*' : shape.start}/${Math.max(1, Math.floor(shape.step))}`;
    case 'range': return `${shape.from}-${shape.to}`;
    case 'list': return shape.values.length ? [...shape.values].sort((a, b) => a - b).join(',') : any;
    case 'custom': return any;
  }
}

/**
 * Replace one field of an expression. In Quartz and AWS, exactly one of the two day fields must be "?",
 * so setting one day field turns the other into "?" and clearing one turns the other back into "*".
 */
export function setField(expression: string, flavour: Flavour, key: FieldKey, value: string): string {
  const layout = LAYOUT[flavour];
  const fields = expression.trim().split(/\s+/).filter(Boolean);
  const defaults: Record<FieldKey, string> = { second: '0', minute: '0', hour: '*', dom: '*', month: '*', dow: sundayIsOne(flavour) ? '?' : '*', year: '*' };
  const size = flavour === 'quartz' ? (key === 'year' || fields.length === 7 ? 7 : 6) : layout.length;
  const out = layout.slice(0, size).map((k, i) => fields[i] ?? defaults[k]);
  const at = (k: FieldKey) => layout.indexOf(k);
  out[at(key)] = value;
  if (sundayIsOne(flavour) && (key === 'dom' || key === 'dow')) {
    const other = key === 'dom' ? 'dow' : 'dom';
    const set = value !== '*' && value !== '?';
    if (set) out[at(other)] = '?';
    else { out[at('dom')] = '*'; out[at('dow')] = '?'; }
  }
  if (flavour === 'quartz' && out.length === 7 && out[6] === '*') out.pop();
  return out.join(' ');
}

/**
 * Why a Unix expression cannot be used where plain POSIX cron is read (GitHub Actions, crontab, Kubernetes),
 * or null when it can. Those have no L, W or #, so a schedule such as "last day of the month" would be rejected.
 */
export function posixProblem(expression: string): string | null {
  const f = expression.trim().split(/\s+/);
  if (f.length !== 5) return null;
  const [, , dom, , dow] = f;
  const used = [...new Set([...(dom.match(/[LW]/gi) ?? []), ...(dow.match(/[L#]/gi) ?? [])].map((c) => c.toUpperCase()))];
  if (!used.length) return null;
  return `This schedule uses ${used.join(' and ')}, which plain cron (GitHub Actions, crontab, Kubernetes) does not understand. Run the job daily or weekly and check the date in the job itself, or use a scheduler that supports it.`;
}

/**
 * Day-of-week numbers between Unix (Sunday 0 or 7, Monday 1) and Quartz or AWS (Sunday 1, Monday 2).
 * A range that ends on Unix Sunday 7 cannot stay one range, so it is split: 5-7 (Friday to Sunday) is 6-7,1.
 */
export function renumberDays(dow: string, up: boolean): string {
  const one = (n: number) => (up ? (n % 7) + 1 : n - 1);
  return dow.split(',').map((item) => {
    const m = /^(\d+)(?:-(\d+))?(\/\d+)?(.*)$/.exec(item);
    if (!m) return item; // names, *, ?, */n keep their meaning
    const a = Number(m[1]), step = m[3] ?? '', rest = m[4];
    if (m[2] === undefined) return `${one(a)}${step}${rest}`;
    const b = Number(m[2]);
    if (step) {
      // A stepped range is written out as the days it picks.
      const k = Number(step.slice(1)) || 1, days = new Set<number>();
      for (let d = a; d <= b; d += k) days.add(one(d));
      return [...days].sort((x, y) => x - y).join(',');
    }
    if (!up) return `${one(a)}-${one(b)}${rest}`;
    if (b < 7) return `${one(a)}-${one(b)}${rest}`;
    if (a === 0) return `1-7${rest}`;
    return `${one(a) === 7 ? '7' : `${one(a)}-7`},1`;
  }).join(',');
}

/** Rewrite an expression in another flavour, keeping its meaning where the target can express it. */
export function convertFlavour(expression: string, to: Flavour): string {
  const spec = parseCron(expression);
  const from = spec.flavour;
  if (from === to) return spec.parts.map((p) => p.value).join(' ');
  const get = (k: FieldKey) => spec.parts.find((p) => p.key === k)?.value;
  let dom = get('dom')!, dow = get('dow')!;
  if (sundayIsOne(from) !== sundayIsOne(to) && !/^[*?]$/.test(dow)) {
    const up = sundayIsOne(to);
    dow = renumberDays(dow, up);
  }
  if (sundayIsOne(to)) {
    if (spec.orDays) throw new Error('This expression sets both day fields, which runs on either. Quartz and AWS cannot express that in one expression; use two schedules.');
    if (dom === '?') dom = '*';
    if (dow === '?') dow = '*';
    if (dow === '*') dow = '?'; else if (dom === '*') dom = '?';
    else throw new Error('Quartz and AWS cannot set both day fields at once.');
  } else { if (dom === '?') dom = '*'; if (dow === '?') dow = '*'; }
  const second = get('second') ?? '0', year = get('year');
  const base = [get('minute')!, get('hour')!, dom, get('month')!, dow];
  if (to === 'unix') {
    if (second !== '0') throw new Error('Unix cron has no seconds field, and this schedule uses seconds.');
    if (year && year !== '*') throw new Error('Unix cron has no year field, and this schedule is limited to certain years.');
    return base.join(' ');
  }
  if (to === 'seconds') {
    if (year && year !== '*') throw new Error('This format has no year field, and the schedule is limited to certain years.');
    return [second, ...base].join(' ');
  }
  if (to === 'aws') {
    if (second !== '0') throw new Error('AWS EventBridge has no seconds field, and this schedule uses seconds.');
    return [...base, year ?? '*'].join(' ');
  }
  return [second, ...base, ...(year && year !== '*' ? [year] : [])].join(' ');
}
