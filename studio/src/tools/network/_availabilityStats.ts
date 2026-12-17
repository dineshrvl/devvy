/**
 * Availability and reliability maths. Pure functions over numbers and text: no network, no engine,
 * nothing to measure, so every figure here can be checked on its own.
 *
 * Why this is a tool and not a spreadsheet: the sums are easy and the definitions are not. Does the
 * month have 30 days or 31? Does scheduled maintenance count against you? Do two outages that
 * overlap count twice? Does a second modem double your availability or only improve it a bit? Those
 * are where SLA arguments actually come from, so each one is a decision this file makes in the open
 * rather than a number it quietly produces.
 */

export const MINUTE = 60;
export const HOUR = 3600;
export const DAY = 86400;
export const YEAR = 365 * DAY;

export interface PeriodDef { id: string; name: string; seconds: number }

/** Periods an SLA is usually written against. A month is 30 days unless you say otherwise. */
export const PERIODS: PeriodDef[] = [
  { id: 'day', name: 'a day', seconds: DAY },
  { id: 'week', name: 'a week', seconds: 7 * DAY },
  { id: 'month', name: 'a month (30 days)', seconds: 30 * DAY },
  { id: 'quarter', name: 'a quarter (91 days)', seconds: 91 * DAY },
  { id: 'year', name: 'a year (365 days)', seconds: YEAR },
];

export const periodSeconds = (id: string) => PERIODS.find((p) => p.id === id)?.seconds ?? 30 * DAY;

// ---------------------------------------------------------------- formatting

/** A duration read the way a person would say it: the two largest units and no more. */
export function humanDuration(seconds: number): string {
  if (!isFinite(seconds)) return 'never';
  const s = Math.max(0, seconds);
  if (s === 0) return 'none';
  if (s < 1) return `${Math.round(s * 1000)} ms`;
  if (s < 60) return `${s < 10 ? s.toFixed(1) : Math.round(s)} s`;
  const parts: string[] = [];
  let left = Math.round(s);
  for (const [size, label] of [[DAY, 'd'], [HOUR, 'h'], [MINUTE, 'm'], [1, 's']] as [number, string][]) {
    const n = Math.floor(left / size);
    if (n) { parts.push(`${n}${label}`); left -= n * size; }
    if (parts.length === 2) break;
  }
  return parts.join(' ');
}

function trimZeros(text: string, keep = 2): string {
  if (!text.includes('.')) return text;
  const [whole, frac = ''] = text.split('.');
  let f = frac;
  while (f.length > keep && f.endsWith('0')) f = f.slice(0, -1);
  return f ? `${whole}.${f}` : whole;
}

/**
 * An availability as a percentage, with enough decimals to mean something. 99.95% and 99.9500% are
 * the same number, but rounding four nines to "100%" loses the whole point, so the number of digits
 * follows how close to 1 the figure is.
 */
export function fmtPct(a: number): string {
  if (!isFinite(a)) return '—';
  const pc = a * 100;
  if (pc >= 100) return '100%';
  if (pc <= 0) return '0%';
  const digits = Math.min(6, Math.max(2, Math.ceil(nines(a))));
  return `${trimZeros(pc.toFixed(digits))}%`;
}

// ---------------------------------------------------------------- the core numbers

/** Nines, as in "three nines": -log10 of the share of time that is down. */
export function nines(a: number): number {
  if (a >= 1) return Infinity;
  if (a <= 0) return 0;
  return -Math.log10(1 - a);
}

const NINE_NAMES = ['', 'one nine', 'two nines', 'three nines', 'four nines', 'five nines', 'six nines'];

export function ninesLabel(a: number): string {
  const n = nines(a);
  if (!isFinite(n)) return 'no downtime at all in the period';
  const whole = Math.floor(n + 1e-9);
  if (whole < 1) return `below one nine (${n.toFixed(2)})`;
  return `${NINE_NAMES[Math.min(whole, 6)]}${whole >= 6 ? ' or better' : ''} (${n.toFixed(2)} nines)`;
}

/** Availability from the mean time between failures and the mean time to repair one. */
export const availabilityFrom = (mtbfSeconds: number, mttrSeconds: number) =>
  mtbfSeconds + mttrSeconds > 0 ? mtbfSeconds / (mtbfSeconds + mttrSeconds) : 1;

/** The repair time a target allows, given how often the thing breaks. */
export const requiredMttr = (target: number, mtbfSeconds: number) =>
  (target >= 1 ? 0 : (mtbfSeconds * (1 - target)) / target);

/** How rarely it has to break for a target to be reachable with the repair time you actually have. */
export const requiredMtbf = (target: number, mttrSeconds: number) =>
  (target >= 1 ? Infinity : (mttrSeconds * target) / (1 - target));

export const failuresPerYear = (mtbfSeconds: number) => (mtbfSeconds > 0 ? YEAR / mtbfSeconds : 0);

// ---------------------------------------------------------------- reading what people type

const UNIT_SECONDS: Record<string, number> = {
  s: 1, sec: 1, secs: 1, second: 1, seconds: 1,
  m: MINUTE, min: MINUTE, mins: MINUTE, minute: MINUTE, minutes: MINUTE,
  h: HOUR, hr: HOUR, hrs: HOUR, hour: HOUR, hours: HOUR,
  d: DAY, day: DAY, days: DAY,
  w: 7 * DAY, week: 7 * DAY, weeks: 7 * DAY,
  y: YEAR, yr: YEAR, year: YEAR, years: YEAR,
};

/**
 * A duration: `90m`, `2h 15m`, `1:30`, `3d4h`, or a bare number, which means minutes because that is
 * what people write outage lengths in. Returns null rather than guessing when it cannot read it.
 */
export function parseDuration(text: string): number | null {
  const t = String(text ?? '').trim().toLowerCase();
  if (!t) return null;
  const clock = /^(\d+):([0-5]\d)(?::([0-5]\d))?$/.exec(t);
  if (clock) return Number(clock[1]) * HOUR + Number(clock[2]) * MINUTE + Number(clock[3] ?? 0);
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t) * MINUTE;
  let total = 0;
  let found = false;
  const re = /(\d+(?:\.\d+)?)\s*([a-z]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    const unit = UNIT_SECONDS[m[2]];
    if (unit === undefined) return null;
    total += Number(m[1]) * unit;
    found = true;
  }
  if (!found) return null;
  // Anything left over once the number-and-unit pairs are taken out means the line said something
  // else as well, and a half-read duration is worse than an error.
  if (t.replace(re, '').replace(/[\s,]/g, '')) return null;
  return total;
}

/** A date, or a date and a time. Read as local time, so a day written without one starts at midnight. */
export function parseWhen(text: string): Date | null {
  const t = String(text ?? '').trim();
  if (!t) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) {
    const d = new Date(`${t}T00:00`);
    return isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(t.replace(/^(\d{4}-\d{2}-\d{2})[ T]+/, '$1T'));
  return isNaN(d.getTime()) ? null : d;
}

export interface Outage { label: string; seconds: number; start?: Date; end?: Date; source: string }

const RANGE = /\s+(?:to|->|=>|\.\.|–|—)\s+/i;

/**
 * One outage a line. Either a length (`90m`) or a start and an end (`2026-01-03 14:00 to 15:30` with
 * the date repeated), with anything after a `#` taken as a label. A line that is only a `#` comment
 * is skipped, and a line that cannot be read is reported rather than silently dropped: an outage
 * list that quietly loses a row produces an availability figure that is wrong in your favour.
 */
export function parseOutages(text: string): { outages: Outage[]; errors: string[] } {
  const outages: Outage[] = [];
  const errors: string[] = [];
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    const hash = line.indexOf('#');
    const body = (hash >= 0 ? line.slice(0, hash) : line).trim();
    const label = hash >= 0 ? line.slice(hash + 1).trim() : '';
    if (!body) continue;

    const range = body.split(RANGE);
    if (range.length === 2) {
      const a = parseWhen(range[0]);
      const b = parseWhen(range[1]);
      if (!a || !b) { errors.push(`${line} — could not read the start or the end as a date and time.`); continue; }
      const secs = (b.getTime() - a.getTime()) / 1000;
      if (secs < 0) { errors.push(`${line} — the end is before the start.`); continue; }
      outages.push({ label: label || `${range[0].trim()} to ${range[1].trim()}`, seconds: secs, start: a, end: b, source: line });
      continue;
    }

    const d = parseDuration(body);
    if (d === null) {
      errors.push(`${line} — not a length (try 90m, 2h 15m or 1:30) and not a start and end (try 2026-01-03 14:00 to 2026-01-03 15:30).`);
      continue;
    }
    outages.push({ label: label || body, seconds: d, source: line });
  }
  return { outages, errors };
}

/**
 * Total downtime, counting time that was down twice over only once. Two systems failing in the same
 * hour is one hour of downtime, not two, and an outage list from a ticketing system is full of
 * overlaps. Rows given as a plain length cannot be checked for overlap, so they are added as given.
 */
export function mergedSeconds(outages: Outage[]): { seconds: number; overlapSeconds: number } {
  const timed = outages
    .filter((o) => o.start && o.end)
    .map((o) => [o.start!.getTime(), o.end!.getTime()] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  const plain = outages.filter((o) => !(o.start && o.end)).reduce((t, o) => t + o.seconds, 0);

  let merged = 0;
  let raw = 0;
  let cur: [number, number] | null = null;
  for (const iv of timed) {
    raw += (iv[1] - iv[0]) / 1000;
    if (!cur || iv[0] > cur[1]) {
      if (cur) merged += (cur[1] - cur[0]) / 1000;
      cur = [iv[0], iv[1]];
    } else cur[1] = Math.max(cur[1], iv[1]);
  }
  if (cur) merged += (cur[1] - cur[0]) / 1000;
  return { seconds: merged + plain, overlapSeconds: raw - merged };
}

export interface Uptime {
  periodSeconds: number;
  excludedSeconds: number;
  /** The period the figure is worked out over: the period less any excluded time. */
  measuredSeconds: number;
  downSeconds: number;
  upSeconds: number;
  overlapSeconds: number;
  availability: number;
  nines: number;
  count: number;
  mttrSeconds: number;
  mtbfSeconds: number;
  longestSeconds: number;
  longest?: Outage;
  /** True when the outages add up to more than the period, which means the input is wrong. */
  cappedToPeriod: boolean;
}

export function fromOutages(period: number, outages: Outage[], excluded = 0): Uptime {
  const excludedSeconds = Math.min(Math.max(0, excluded), Math.max(0, period));
  const measured = Math.max(0, period - excludedSeconds);
  const { seconds: total, overlapSeconds } = mergedSeconds(outages);
  const down = Math.min(total, measured);
  const up = measured - down;
  const count = outages.length;
  const availability = measured > 0 ? up / measured : 1;
  const longest = outages.reduce<Outage | undefined>((best, o) => (!best || o.seconds > best.seconds ? o : best), undefined);
  return {
    periodSeconds: period, excludedSeconds, measuredSeconds: measured,
    downSeconds: down, upSeconds: up, overlapSeconds,
    availability, nines: nines(availability),
    count,
    // Mean time to repair is the average outage; mean time between failures is the working time
    // divided by how many times it stopped working.
    mttrSeconds: count ? down / count : 0,
    mtbfSeconds: count ? up / count : Infinity,
    longestSeconds: longest?.seconds ?? 0, longest,
    cappedToPeriod: total > measured,
  };
}

// ---------------------------------------------------------------- budgets

export interface Budget {
  allowedSeconds: number;
  usedSeconds: number;
  leftSeconds: number;
  /** How much of the allowance is gone. Over 1 means the target is already missed. */
  usedShare: number;
  met: boolean;
}

export function budget(target: number, period: number, used: number): Budget {
  const allowed = Math.max(0, period * (1 - target));
  return {
    allowedSeconds: allowed, usedSeconds: used, leftSeconds: allowed - used,
    usedShare: allowed > 0 ? used / allowed : used > 0 ? Infinity : 0,
    met: used <= allowed,
  };
}

export const COMMON_TARGETS = [0.9, 0.95, 0.99, 0.995, 0.999, 0.9995, 0.9999, 0.99999];

// ---------------------------------------------------------------- putting parts together

export interface Part { name: string; availability: number; source: string }

/** `99.9`, `99.9%`, `0.999`, or a pair like `2000h / 4h` meaning that MTBF and that repair time. */
export function parseAvailability(text: string): number | null {
  const t = String(text ?? '').trim();
  if (!t) return null;
  const pair = t.split('/');
  if (pair.length === 2) {
    const mtbf = parseDuration(pair[0]);
    const mttr = parseDuration(pair[1]);
    if (mtbf === null || mttr === null) return null;
    return availabilityFrom(mtbf, mttr);
  }
  const pct = t.endsWith('%');
  const n = Number((pct ? t.slice(0, -1) : t).trim());
  if (!isFinite(n) || n < 0) return null;
  // A bare number above 1 can only be a percentage; at or below 1 it is read as a share, so 0.999
  // and 99.9% both work and neither is guessed at.
  const a = pct || n > 1 ? n / 100 : n;
  return a > 1 ? null : a;
}

export function parseParts(text: string): { parts: Part[]; errors: string[] } {
  const parts: Part[] = [];
  const errors: string[] = [];
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    const at = line.lastIndexOf(',');
    if (at < 0) { errors.push(`${line} — write a name, a comma, then the availability (Modem, 99.9%).`); continue; }
    const name = line.slice(0, at).trim();
    const a = parseAvailability(line.slice(at + 1));
    if (a === null) { errors.push(`${line} — could not read "${line.slice(at + 1).trim()}" as an availability (99.9%, 0.999, or 2000h / 4h).`); continue; }
    parts.push({ name: name || `part ${parts.length + 1}`, availability: a, source: line });
  }
  return { parts, errors };
}

/** Everything has to work: multiply. More parts in a chain always means less availability. */
export const seriesAvailability = (a: number[]) => a.reduce((t, v) => t * v, 1);

/** Any one will do, assuming the changeover never fails. */
export const parallelIdeal = (a: number[]) => 1 - a.reduce((t, v) => t * (1 - v), 1);

/**
 * Redundancy as it behaves in the field. A spare only helps when the changeover notices the failure
 * and works, and that is what turns a paper five nines into a real three. `coverage` is the share of
 * failures the changeover actually catches: at 1 this is the textbook figure, at 0 the spare might
 * as well not be there, and in between the gain is scaled in proportion. It is an approximation,
 * stated as one, and far closer to reality than assuming a perfect switch.
 */
export function parallelWith(a: number[], coverage = 1): number {
  if (!a.length) return 1;
  const best = Math.max(...a);
  const ideal = parallelIdeal(a);
  const c = Math.min(1, Math.max(0, coverage));
  return best + c * (ideal - best);
}

export function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

/** The chance that at least k of n identical things are working at any moment. */
export function kOfN(a: number, k: number, n: number): number {
  if (k <= 0) return 1;
  if (k > n) return 0;
  let p = 0;
  for (let i = k; i <= n; i++) p += choose(n, i) * a ** i * (1 - a) ** (n - i);
  return Math.min(1, Math.max(0, p));
}

export const downtimePerYear = (a: number) => Math.max(0, (1 - a) * YEAR);

// ---------------------------------------------------------------- SLA credits

export interface Tier { below: number; creditPercent: number; source: string }

/** `99.9, 10` reads as "below 99.9% availability, 10% of the fee back". */
export function parseTiers(text: string): { tiers: Tier[]; errors: string[] } {
  const tiers: Tier[] = [];
  const errors: string[] = [];
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    const at = line.lastIndexOf(',');
    if (at < 0) { errors.push(`${line} — write the availability, a comma, then the credit (99.9, 10).`); continue; }
    const below = parseAvailability(line.slice(0, at));
    const credit = Number(line.slice(at + 1).replace('%', '').trim());
    if (below === null) { errors.push(`${line} — could not read "${line.slice(0, at).trim()}" as an availability.`); continue; }
    if (!isFinite(credit) || credit < 0) { errors.push(`${line} — could not read "${line.slice(at + 1).trim()}" as a credit percentage.`); continue; }
    tiers.push({ below, creditPercent: credit, source: line });
  }
  tiers.sort((a, b) => b.below - a.below);
  return { tiers, errors };
}

/**
 * The credit owed. Every tier the measured availability falls below applies, and the largest wins:
 * that is how these tables are meant to be read, and adding them up would be reading them wrong.
 */
export function creditFor(availability: number, tiers: Tier[]): { creditPercent: number; tier?: Tier } {
  let best: Tier | undefined;
  for (const t of tiers) if (availability < t.below && (!best || t.creditPercent > best.creditPercent)) best = t;
  return { creditPercent: best?.creditPercent ?? 0, tier: best };
}
