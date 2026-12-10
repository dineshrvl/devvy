/**
 * iCalendar (.ics): read events (time zones by IANA name, Windows name or the file's own VTIMEZONE; repeating
 * events with RRULE, EXDATE, RDATE and moved instances; reminders), list them as an agenda, and write a calendar
 * from sheet rows. Times are worked out with the browser's own time-zone data (Intl). Plain code.
 */
import { escapeText, foldLine, parseLine, splitEscaped, unescapeText, unfold, type Prop } from './_vcard';

// ---------------------------------------------------------------- time zones

export interface Local { y: number; mo: number; d: number; h: number; mi: number; s: number }
const naive = (l: Local) => Date.UTC(l.y, l.mo - 1, l.d, l.h, l.mi, l.s);
const fromNaive = (ms: number): Local => { const d = new Date(ms); return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds() }; };

/** Common Windows time-zone names (Outlook and Exchange write these) to IANA names. */
export const WINDOWS_TZ: Record<string, string> = {
  'pacific standard time': 'America/Los_Angeles', 'mountain standard time': 'America/Denver', 'us mountain standard time': 'America/Phoenix', 'central standard time': 'America/Chicago',
  'eastern standard time': 'America/New_York', 'atlantic standard time': 'America/Halifax', 'alaskan standard time': 'America/Anchorage', 'hawaiian standard time': 'Pacific/Honolulu',
  'gmt standard time': 'Europe/London', 'greenwich standard time': 'Atlantic/Reykjavik', 'w. europe standard time': 'Europe/Berlin', 'romance standard time': 'Europe/Paris',
  'central europe standard time': 'Europe/Budapest', 'central european standard time': 'Europe/Warsaw', 'e. europe standard time': 'Europe/Chisinau', 'fle standard time': 'Europe/Kiev',
  'gtb standard time': 'Europe/Bucharest', 'russian standard time': 'Europe/Moscow', 'israel standard time': 'Asia/Jerusalem', 'south africa standard time': 'Africa/Johannesburg',
  'arabian standard time': 'Asia/Dubai', 'india standard time': 'Asia/Kolkata', 'china standard time': 'Asia/Shanghai', 'singapore standard time': 'Asia/Singapore',
  'tokyo standard time': 'Asia/Tokyo', 'korea standard time': 'Asia/Seoul', 'aus eastern standard time': 'Australia/Sydney', 'e. australia standard time': 'Australia/Brisbane',
  'cen. australia standard time': 'Australia/Adelaide', 'w. australia standard time': 'Australia/Perth', 'new zealand standard time': 'Pacific/Auckland',
  'e. south america standard time': 'America/Sao_Paulo', 'sa pacific standard time': 'America/Bogota', 'utc': 'UTC', 'coordinated universal time': 'UTC',
};

const fmtCache = new Map<string, Intl.DateTimeFormat>();
export function validZone(tz: string): boolean {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}
/** The zone's offset from UTC in minutes at this instant (Intl data). */
export function zoneOffset(utcMs: number, tz: string): number {
  if (tz === 'UTC') return 0;
  let f = fmtCache.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); fmtCache.set(tz, f); }
  const p = Object.fromEntries(f.formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute), Number(p.second));
  return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 60000);
}
/** A wall-clock time in a zone as a UTC instant. A time skipped by a clock change moves forward, as calendars do. */
export function zonedToUtc(l: Local, tz: string): number {
  const n = naive(l);
  if (tz === 'UTC') return n;
  const o1 = zoneOffset(n - zoneOffset(n, tz) * 60000, tz);
  let utc = n - o1 * 60000;
  const o2 = zoneOffset(utc, tz);
  if (o2 !== o1) utc = n - o2 * 60000;
  return utc;
}
export const utcToLocal = (utc: number, tz: string): Local => fromNaive(utc + zoneOffset(utc, tz) * 60000);

/** Zones as a calendar file names them, resolved once per file. */
export class Zones {
  private fixed = new Map<string, number>();
  approx = new Set<string>();
  constructor(public fallback: string) {}
  /** A VTIMEZONE the browser has no data for: its standard offset is used all year. */
  addFixed(tzid: string, offsetMin: number) { this.fixed.set(tzid, offsetMin); }
  resolve(tzid: string | undefined): string | { fixed: number } {
    if (!tzid) return this.fallback;
    const id = tzid.replace(/^\/[^/]*\/[^/]*\//, '').replace(/^"|"$/g, '');
    if (validZone(id)) return id;
    const win = WINDOWS_TZ[id.toLowerCase()];
    if (win) return win;
    if (this.fixed.has(tzid)) { this.approx.add(tzid); return { fixed: this.fixed.get(tzid)! }; }
    this.approx.add(tzid);
    return this.fallback;
  }
  toUtc(l: Local, tzid: string | undefined): number {
    const z = this.resolve(tzid);
    return typeof z === 'string' ? zonedToUtc(l, z) : naive(l) - z.fixed * 60000;
  }
}

// ---------------------------------------------------------------- reading

export interface CalEvent {
  uid: string; summary: string; location: string; description: string; status: string; url: string;
  organizer: string; attendees: string[]; categories: string[];
  allDay: boolean; start: number; end: number; tzid?: string; local: Local;
  rrule?: string; rdates: number[]; exdates: number[]; recurrenceId?: number; alarms: number[]; sequence: number;
}
export interface Occurrence { event: CalEvent; start: number; end: number; recurring: boolean }
export interface Calendar { name: string; events: CalEvent[]; zones: Zones; tzHint?: string }

function dateValue(p: Prop): { local: Local; allDay: boolean; utc: boolean } | null {
  const v = p.value.trim();
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(v);
  if (!m) return null;
  const allDay = !m[4] || (p.params.VALUE?.[0] ?? '').toUpperCase() === 'DATE';
  return { local: { y: +m[1], mo: +m[2], d: +m[3], h: allDay ? 0 : +m[4], mi: allDay ? 0 : +m[5], s: allDay ? 0 : +(m[6] ?? 0) }, allDay, utc: !!m[7] };
}
const instant = (zones: Zones, p: Prop, dv: { local: Local; allDay: boolean; utc: boolean }) => (dv.allDay ? naive(dv.local) : dv.utc ? naive(dv.local) : zones.toUtc(dv.local, p.params.TZID?.[0]));

/** ISO 8601 duration (P1DT2H30M, -PT15M) in seconds. */
export function durationSec(v: string): number {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  if (!m) return 0;
  const s = (+(m[2] ?? 0)) * 604800 + (+(m[3] ?? 0)) * 86400 + (+(m[4] ?? 0)) * 3600 + (+(m[5] ?? 0)) * 60 + (+(m[6] ?? 0));
  return m[1] === '-' ? -s : s;
}
const mailto = (v: string) => v.replace(/^mailto:/i, '');
const person = (p: Prop) => { const cn = p.params.CN?.[0]; const addr = mailto(p.value.trim()); return cn && cn !== addr ? `${cn} <${addr}>` : addr; };

/** Every event in an .ics file. Times are UTC milliseconds; all-day dates are kept as dates (midnight UTC). */
export function parseIcs(text: string, fallbackZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'): Calendar {
  const lines = unfold(text.replace(/^﻿/, '')).split('\n').map((l) => l.replace(/\r$/, '')).filter(Boolean);
  const zones = new Zones(fallbackZone);
  const cal: Calendar = { name: '', events: [], zones };
  // First pass: VTIMEZONE blocks the browser may not know, and the calendar's own zone.
  let inTz = '', inStd = false, stdOffset: number | null = null;
  for (const l of lines) {
    const p = parseLine(l);
    if (!p) continue;
    if (p.name === 'X-WR-TIMEZONE' && validZone(p.value.trim())) { cal.tzHint = p.value.trim(); zones.fallback = cal.tzHint; }
    if (p.name === 'X-WR-CALNAME') cal.name = unescapeText(p.value);
    if (p.name === 'BEGIN' && p.value === 'VTIMEZONE') { inTz = ''; stdOffset = null; }
    if (p.name === 'TZID' && !inStd) inTz = p.value.trim();
    if (p.name === 'BEGIN' && p.value === 'STANDARD') inStd = true;
    if (p.name === 'END' && p.value === 'STANDARD') inStd = false;
    if (p.name === 'TZOFFSETTO' && inStd && stdOffset === null) { const m = /^([+-])(\d{2})(\d{2})/.exec(p.value.trim()); if (m) stdOffset = (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]); }
    if (p.name === 'END' && p.value === 'VTIMEZONE' && inTz && stdOffset !== null) zones.addFixed(inTz, stdOffset);
  }
  let ev: CalEvent | null = null;
  let depth = 0;
  let alarm: number | null = null, inAlarm = false;
  let duration: number | null = null, hasEnd = false;
  for (const l of lines) {
    const p = parseLine(l);
    if (!p) continue;
    if (p.name === 'BEGIN') {
      if (p.value === 'VEVENT') { ev = { uid: '', summary: '', location: '', description: '', status: '', url: '', organizer: '', attendees: [], categories: [], allDay: false, start: 0, end: 0, local: fromNaive(0), rdates: [], exdates: [], alarms: [], sequence: 0 }; depth = 0; duration = null; hasEnd = false; continue; }
      if (ev && p.value === 'VALARM') { inAlarm = true; alarm = null; continue; }
      if (ev) depth++;
      continue;
    }
    if (p.name === 'END') {
      if (ev && p.value === 'VALARM') { inAlarm = false; if (alarm !== null) ev.alarms.push(alarm); continue; }
      if (ev && p.value === 'VEVENT') {
        if (!hasEnd) ev.end = duration !== null ? ev.start + duration * 1000 : ev.allDay ? ev.start + 86400000 : ev.start;
        if (ev.start) cal.events.push(ev);
        ev = null; continue;
      }
      if (ev) depth--;
      continue;
    }
    if (!ev || depth > 0) continue;
    if (inAlarm) {
      if (p.name === 'TRIGGER') {
        const v = p.value.trim();
        if ((p.params.VALUE?.[0] ?? '').toUpperCase() === 'DATE-TIME') { const dv = dateValue(p); if (dv) alarm = Math.round((ev.start - instant(zones, p, dv)) / 60000); }
        else alarm = Math.round(-durationSec(v) / 60);
      }
      continue;
    }
    switch (p.name) {
      case 'UID': ev.uid = p.value.trim(); break;
      case 'SUMMARY': ev.summary = unescapeText(p.value); break;
      case 'LOCATION': ev.location = unescapeText(p.value); break;
      case 'DESCRIPTION': ev.description = unescapeText(p.value); break;
      case 'STATUS': ev.status = p.value.trim().toLowerCase(); break;
      case 'URL': ev.url = p.value.trim(); break;
      case 'SEQUENCE': ev.sequence = Number(p.value) || 0; break;
      case 'ORGANIZER': ev.organizer = person(p); break;
      case 'ATTENDEE': ev.attendees.push(person(p)); break;
      case 'CATEGORIES': ev.categories.push(...splitEscaped(p.value, ',').map(unescapeText).filter(Boolean)); break;
      case 'DTSTART': { const dv = dateValue(p); if (dv) { ev.allDay = dv.allDay; ev.local = dv.local; ev.tzid = dv.utc ? 'UTC' : p.params.TZID?.[0]; ev.start = instant(zones, p, dv); } break; }
      case 'DTEND': case 'DUE': { const dv = dateValue(p); if (dv) { ev.end = instant(zones, p, dv); hasEnd = true; } break; }
      case 'DURATION': duration = durationSec(p.value); break;
      case 'RRULE': ev.rrule = p.value.trim(); break;
      case 'RDATE': case 'EXDATE': for (const v of p.value.split(',')) { const dv = dateValue({ ...p, value: v }); if (dv) (p.name === 'RDATE' ? ev.rdates : ev.exdates).push(instant(zones, p, dv)); } break;
      case 'RECURRENCE-ID': { const dv = dateValue(p); if (dv) ev.recurrenceId = instant(zones, p, dv); break; }
      default: break;
    }
  }
  return cal;
}

// ---------------------------------------------------------------- repeating events

export interface Rule { freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY' | 'HOURLY' | 'MINUTELY' | 'SECONDLY'; interval: number; count?: number; until?: number; byday: { n: number; wd: number }[]; bymonthday: number[]; bymonth: number[]; bysetpos: number[]; wkst: number }
const WD = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
export function parseRule(s: string, zones?: Zones, tzid?: string): Rule {
  const kv = Object.fromEntries(s.replace(/^RRULE:/i, '').split(';').map((x) => x.split('=')).filter((x) => x.length === 2).map(([k, v]) => [k.toUpperCase(), v]));
  const list = (v?: string) => (v ? v.split(',').map(Number).filter((n) => !Number.isNaN(n)) : []);
  let until: number | undefined;
  if (kv.UNTIL) {
    const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(kv.UNTIL);
    if (m) {
      const l = { y: +m[1], mo: +m[2], d: +m[3], h: m[4] ? +m[4] : 23, mi: m[4] ? +m[5] : 59, s: m[4] ? +m[6] : 59 };
      until = m[7] || !zones ? naive(l) : zones.toUtc(l, tzid);
    }
  }
  return {
    freq: (kv.FREQ ?? 'DAILY').toUpperCase() as Rule['freq'], interval: Math.max(1, Number(kv.INTERVAL) || 1), count: kv.COUNT ? Number(kv.COUNT) : undefined, until,
    byday: (kv.BYDAY ? kv.BYDAY.split(',') : []).map((x) => { const m = /^([+-]?\d+)?([A-Z]{2})$/i.exec(x.trim()); return m ? { n: m[1] ? Number(m[1]) : 0, wd: WD.indexOf(m[2].toUpperCase()) } : null; }).filter((x): x is { n: number; wd: number } => !!x && x.wd >= 0),
    bymonthday: list(kv.BYMONTHDAY), bymonth: list(kv.BYMONTH), bysetpos: list(kv.BYSETPOS), wkst: Math.max(0, WD.indexOf((kv.WKST ?? 'MO').toUpperCase())),
  };
}

const DAY = 86400000;
const daysIn = (y: number, mo: number) => new Date(Date.UTC(y, mo, 0)).getUTCDate();

/** Dates (naive day numbers, midnight) in a month that match BYDAY / BYMONTHDAY, or the start's day. */
function monthDays(y: number, mo: number, r: Rule, startDay: number): number[] {
  const n = daysIn(y, mo);
  let days: number[] = [];
  if (r.bymonthday.length) days = r.bymonthday.map((d) => (d < 0 ? n + d + 1 : d)).filter((d) => d >= 1 && d <= n);
  if (r.byday.length) {
    const hits: number[] = [];
    for (const { n: ord, wd } of r.byday) {
      const all: number[] = [];
      for (let d = 1; d <= n; d++) if (new Date(Date.UTC(y, mo - 1, d)).getUTCDay() === wd) all.push(d);
      if (!ord) hits.push(...all); else { const x = ord > 0 ? all[ord - 1] : all[all.length + ord]; if (x) hits.push(x); }
    }
    days = r.bymonthday.length ? days.filter((d) => hits.includes(d)) : hits;
  }
  if (!r.bymonthday.length && !r.byday.length) days = startDay <= n ? [startDay] : [];
  days = [...new Set(days)].sort((a, b) => a - b);
  if (r.bysetpos.length) days = r.bysetpos.map((p) => (p > 0 ? days[p - 1] : days[days.length + p])).filter((d): d is number => d !== undefined).sort((a, b) => a - b);
  return days.map((d) => Date.UTC(y, mo - 1, d));
}

/**
 * The start times of a repeating event, in wall-clock time so a 9:00 meeting stays at 9:00 across clock changes,
 * from its first time up to `until` (and the rule's own COUNT and UNTIL), at most `max` of them.
 */
export function expandRule(ev: CalEvent, zones: Zones, rangeEnd: number, max = 5000): number[] {
  if (!ev.rrule) return [ev.start];
  const r = parseRule(ev.rrule, zones, ev.tzid);
  const l = ev.local;
  const timeOfDay = ((l.h * 60 + l.mi) * 60 + l.s) * 1000;
  const startNaive = naive(l);
  const toUtc = (n: number) => (ev.allDay ? n : ev.tzid === 'UTC' ? n : zones.toUtc(fromNaive(n), ev.tzid));
  const out: number[] = [];
  let count = 0;
  const push = (n: number): boolean => {
    if (n < startNaive) return true;
    const u = toUtc(n);
    if (r.until !== undefined && u > r.until) return false;
    if (u > rangeEnd) return false;
    count++;
    out.push(u);
    if (r.count !== undefined && count >= r.count) return false;
    return out.length < max;
  };
  const sub = r.freq === 'HOURLY' ? 3600000 : r.freq === 'MINUTELY' ? 60000 : r.freq === 'SECONDLY' ? 1000 : 0;
  if (sub) {
    for (let n = startNaive, i = 0; i < 200000; n += sub * r.interval, i++) if (!push(n)) break;
    return out;
  }
  const startDate = Date.UTC(l.y, l.mo - 1, l.d);
  const dayOk = (d: number) => {
    const dt = new Date(d);
    if (r.bymonth.length && !r.bymonth.includes(dt.getUTCMonth() + 1)) return false;
    if (r.bymonthday.length) { const n = daysIn(dt.getUTCFullYear(), dt.getUTCMonth() + 1); if (!r.bymonthday.some((x) => (x < 0 ? n + x + 1 : x) === dt.getUTCDate())) return false; }
    if (r.byday.length && !r.byday.some((b) => b.wd === dt.getUTCDay())) return false;
    return true;
  };
  for (let period = 0; period < 100000; period++) {
    let cands: number[] = [];
    if (r.freq === 'DAILY') { const d = startDate + period * r.interval * DAY; cands = dayOk(d) ? [d] : []; }
    else if (r.freq === 'WEEKLY') {
      const sdow = new Date(startDate).getUTCDay();
      const weekStart = startDate - ((sdow - r.wkst + 7) % 7) * DAY + period * r.interval * 7 * DAY;
      const wds = r.byday.length ? r.byday.map((b) => b.wd) : [sdow];
      cands = wds.map((wd) => weekStart + ((wd - r.wkst + 7) % 7) * DAY).filter((d) => !r.bymonth.length || r.bymonth.includes(new Date(d).getUTCMonth() + 1)).sort((a, b) => a - b);
      if (r.bysetpos.length) cands = r.bysetpos.map((p) => (p > 0 ? cands[p - 1] : cands[cands.length + p])).filter((x): x is number => x !== undefined);
    } else if (r.freq === 'MONTHLY') {
      const m0 = l.y * 12 + (l.mo - 1) + period * r.interval;
      const y = Math.floor(m0 / 12), mo = (m0 % 12) + 1;
      cands = !r.bymonth.length || r.bymonth.includes(mo) ? monthDays(y, mo, r, l.d) : [];
    } else {
      const y = l.y + period * r.interval;
      const months = r.bymonth.length ? r.bymonth : [l.mo];
      for (const mo of months) cands.push(...monthDays(y, mo, { ...r, bysetpos: [] }, r.byday.length || r.bymonthday.length ? l.d : l.d));
      cands.sort((a, b) => a - b);
      if (r.bysetpos.length) cands = r.bysetpos.map((p) => (p > 0 ? cands[p - 1] : cands[cands.length + p])).filter((x): x is number => x !== undefined);
    }
    let go = true;
    for (const d of cands) if (!(go = push(d + timeOfDay))) break;
    if (!go) break;
    const periodStart = r.freq === 'DAILY' ? startDate + period * r.interval * DAY : r.freq === 'WEEKLY' ? startDate + period * r.interval * 7 * DAY : r.freq === 'MONTHLY' ? Date.UTC(l.y, l.mo - 1 + period * r.interval, 1) : Date.UTC(l.y + period * r.interval, 0, 1);
    if (toUtc(periodStart) > rangeEnd + 7 * DAY || (r.until !== undefined && periodStart - 2 * DAY > r.until)) break;
  }
  // DTSTART is always the first occurrence, even when it does not match the rule.
  if (!out.includes(ev.start) && (r.count === undefined || out.length < r.count)) { out.unshift(ev.start); if (r.count !== undefined && out.length > r.count) out.pop(); }
  return out;
}

/** Every occurrence between `from` and `to` (UTC ms), with exceptions, extra dates and moved instances applied, in time order. */
export function occurrences(cal: Calendar, from: number, to: number, max = 20000): Occurrence[] {
  const moved = new Map<string, Set<number>>();
  for (const e of cal.events) if (e.recurrenceId !== undefined) { if (!moved.has(e.uid)) moved.set(e.uid, new Set()); moved.get(e.uid)!.add(e.recurrenceId); }
  const out: Occurrence[] = [];
  for (const e of cal.events) {
    const len = e.end - e.start;
    if (e.recurrenceId !== undefined || !e.rrule) {
      if (e.end >= from && e.start <= to) out.push({ event: e, start: e.start, end: e.end, recurring: e.recurrenceId !== undefined });
      if (!e.rrule) { for (const r of e.rdates) if (r + len >= from && r <= to) out.push({ event: e, start: r, end: r + len, recurring: true }); continue; }
    }
    const skip = new Set([...e.exdates, ...(moved.get(e.uid) ?? [])]);
    const starts = [...expandRule(e, cal.zones, to, max), ...e.rdates];
    for (const s of [...new Set(starts)]) {
      if (skip.has(s) || s + len < from || s > to) continue;
      out.push({ event: e, start: s, end: s + len, recurring: true });
    }
  }
  return out.sort((a, b) => a.start - b.start || a.event.summary.localeCompare(b.event.summary)).slice(0, max);
}

// ---------------------------------------------------------------- writing

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
export const icsLocal = (l: Local) => `${l.y}${pad(l.mo)}${pad(l.d)}T${pad(l.h)}${pad(l.mi)}${pad(l.s)}`;
export const icsDate = (l: Local) => `${l.y}${pad(l.mo)}${pad(l.d)}`;
export const icsUtc = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const offsetStr = (min: number) => `${min < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(min) / 60))}${pad(Math.abs(min) % 60)}`;

/** A VTIMEZONE for an IANA zone, with every clock change from `fromYear` to `toYear` taken from the browser's data. */
export function vtimezone(tz: string, fromYear: number, toYear: number): string[] {
  const L = ['BEGIN:VTIMEZONE', `TZID:${tz}`];
  const changes: { at: number; from: number; to: number }[] = [];
  let t = Date.UTC(fromYear, 0, 1), prev = zoneOffset(t, tz);
  const end = Date.UTC(toYear + 1, 0, 1);
  for (t += DAY; t <= end; t += DAY) {
    const o = zoneOffset(t, tz);
    if (o === prev) continue;
    let lo = t - DAY, hi = t;
    while (hi - lo > 60000) { const mid = lo + Math.floor((hi - lo) / 120000) * 60000; if (zoneOffset(mid, tz) === prev) lo = mid; else hi = mid; }
    changes.push({ at: hi, from: prev, to: o });
    prev = o;
  }
  const name = (ms: number) => new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' }).formatToParts(new Date(ms)).find((p) => p.type === 'timeZoneName')?.value ?? '';
  if (!changes.length) {
    const o = zoneOffset(Date.UTC(fromYear, 0, 1), tz);
    L.push('BEGIN:STANDARD', 'DTSTART:19700101T000000', `TZOFFSETFROM:${offsetStr(o)}`, `TZOFFSETTO:${offsetStr(o)}`, `TZNAME:${name(Date.UTC(fromYear, 0, 1))}`, 'END:STANDARD');
  }
  for (const c of changes) {
    const kind = c.to > c.from ? 'DAYLIGHT' : 'STANDARD';
    L.push(`BEGIN:${kind}`, `DTSTART:${icsLocal(fromNaive(c.at + c.from * 60000))}`, `TZOFFSETFROM:${offsetStr(c.from)}`, `TZOFFSETTO:${offsetStr(c.to)}`, `TZNAME:${name(c.at + 1000)}`, `END:${kind}`);
  }
  L.push('END:VTIMEZONE');
  return L;
}

export interface NewEvent {
  summary: string; start: Local; end?: Local; allDay: boolean; tz: string; location?: string; description?: string; url?: string;
  rrule?: string; reminders?: number[]; attendees?: string[]; categories?: string[]; uid?: string;
}

/** A small stable hash for UIDs, so the same row always gets the same UID and re-importing updates instead of duplicating. */
export function hashUid(s: string): string {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 + c, 2246822519) ^ (h2 >>> 13); }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function writeIcs(events: NewEvent[], o: { name?: string; now?: number; tz?: string } = {}): string {
  const now = icsUtc(o.now ?? Date.now());
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Devvy Studio//Calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  if (o.name) L.push(`X-WR-CALNAME:${escapeText(o.name)}`);
  if (o.tz && o.tz !== 'UTC') L.push(`X-WR-TIMEZONE:${o.tz}`);
  const zones = new Map<string, [number, number]>();
  for (const e of events) {
    if (e.allDay || e.tz === 'UTC') continue;
    const r = zones.get(e.tz) ?? [e.start.y, e.start.y];
    const untilY = /UNTIL=(\d{4})/.exec(e.rrule ?? '')?.[1];
    zones.set(e.tz, [Math.min(r[0], e.start.y), Math.max(r[1], e.start.y, untilY ? Number(untilY) : e.rrule ? e.start.y + 2 : e.start.y)]);
  }
  for (const [tz, [a, b]] of zones) L.push(...vtimezone(tz, a, b));
  for (const e of events) {
    L.push('BEGIN:VEVENT', `UID:${e.uid ?? `${hashUid(`${e.summary}|${icsLocal(e.start)}|${e.tz}|${e.location ?? ''}`)}@devvy.studio`}`, `DTSTAMP:${now}`);
    if (e.allDay) {
      L.push(`DTSTART;VALUE=DATE:${icsDate(e.start)}`);
      const end = e.end ? Math.max(naive({ ...e.end, h: 0, mi: 0, s: 0 }) + DAY, naive({ ...e.start, h: 0, mi: 0, s: 0 }) + DAY) : naive({ ...e.start, h: 0, mi: 0, s: 0 }) + DAY;
      L.push(`DTEND;VALUE=DATE:${icsDate(fromNaive(end))}`);
    } else if (e.tz === 'UTC') {
      L.push(`DTSTART:${icsLocal(e.start)}Z`);
      if (e.end) L.push(`DTEND:${icsLocal(e.end)}Z`);
    } else {
      L.push(`DTSTART;TZID=${e.tz}:${icsLocal(e.start)}`);
      if (e.end) L.push(`DTEND;TZID=${e.tz}:${icsLocal(e.end)}`);
    }
    L.push(`SUMMARY:${escapeText(e.summary || 'Event')}`);
    if (e.location) L.push(`LOCATION:${escapeText(e.location)}`);
    if (e.description) L.push(`DESCRIPTION:${escapeText(e.description)}`);
    if (e.url) L.push(`URL:${e.url}`);
    if (e.categories?.length) L.push(`CATEGORIES:${e.categories.map(escapeText).join(',')}`);
    if (e.rrule) L.push(`RRULE:${e.rrule.replace(/^RRULE:/i, '')}`);
    for (const a of e.attendees ?? []) { const m = /^(.*?)\s*<([^>]+)>$/.exec(a); L.push(m ? `ATTENDEE;CN=${JSON.stringify(m[1].replace(/"/g, ''))};RSVP=TRUE:mailto:${m[2]}` : `ATTENDEE;RSVP=TRUE:mailto:${a}`); }
    for (const r of e.reminders ?? []) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(e.summary || 'Reminder')}`, `TRIGGER:${r <= 0 ? 'PT0S' : `-P${r % 1440 === 0 ? `${r / 1440}D` : `T${r % 60 === 0 ? `${r / 60}H` : `${r}M`}`}`}`, 'END:VALARM');
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(foldLine).join('\r\n') + '\r\n';
}

// ---------------------------------------------------------------- sheet cells

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** A time of day in minutes: 9:00, 09:30, 9am, 2:30 PM, 14.30, or an Excel day fraction. */
export function parseTime(v: unknown): number | null {
  if (typeof v === 'number') return v >= 0 && v < 1 ? Math.round(v * 1440) : null;
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return null;
  const m = /^(\d{1,2})(?:[:.h](\d{2}))?(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?$/.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  const mi = Number(m[2] ?? 0);
  if (!m[2] && !m[4]) return null;
  if (m[4]?.startsWith('p') && h < 12) h += 12;
  if (m[4]?.startsWith('a') && h === 12) h = 0;
  return h < 24 && mi < 60 ? h * 60 + mi : null;
}

/** A date, with an optional time, from a sheet cell: Excel serials, Date objects, ISO, d/m/y or m/d/y, "1 March 2025", "March 1, 2025". */
export function parseDateTime(v: unknown, dayFirst = false): { local: Local; hasTime: boolean } | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const l = { y: v.getFullYear(), mo: v.getMonth() + 1, d: v.getDate(), h: v.getHours(), mi: v.getMinutes(), s: 0 };
    return { local: l, hasTime: !!(l.h || l.mi) };
  }
  if (typeof v === 'number' && v > 59 && v < 2958466) {
    const ms = Math.round((v - 25569) * 86400) * 1000;
    const l = fromNaive(ms);
    return { local: { ...l, s: 0 }, hasTime: v % 1 !== 0 };
  }
  const s = String(v ?? '').trim();
  if (!s) return null;
  let date: [number, number, number] | null = null, rest = '';
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s]+(.*))?$/.exec(s);
  if (m) { date = [+m[1], +m[2], +m[3]]; rest = m[4] ?? ''; }
  if (!date && (m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:[,\s]+(.*))?$/.exec(s))) {
    let [a, b] = [+m[1], +m[2]];
    if (a > 12) dayFirst = true; else if (b > 12) dayFirst = false;
    if (dayFirst) [a, b] = [b, a];
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    date = [y, a, b]; rest = m[4] ?? '';
  }
  if (!date && (m = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3})[a-z]*\.?,?\s+(\d{4})(?:[,\s]+(.*))?$/i.exec(s))) { const mo = MONTHS.indexOf(m[2].toLowerCase()); if (mo >= 0) { date = [+m[3], mo + 1, +m[1]]; rest = m[4] ?? ''; } }
  if (!date && (m = /^(?:[a-z]+,?\s+)?([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?:[,\s]+(?:at\s+)?(.*))?$/i.exec(s))) { const mo = MONTHS.indexOf(m[1].toLowerCase()); if (mo >= 0) { date = [+m[3], mo + 1, +m[2]]; rest = m[4] ?? ''; } }
  if (!date) return null;
  const [y, mo, d] = date;
  if (mo < 1 || mo > 12 || d < 1 || d > daysIn(y, mo)) return null;
  const t = rest ? parseTime(rest.replace(/^at\s+/i, '').replace(/(:\d{2})\.\d+$/, '$1').replace(/z$/i, '')) : null;
  return { local: { y, mo, d, h: t === null ? 0 : Math.floor(t / 60), mi: t === null ? 0 : t % 60, s: 0 }, hasTime: t !== null };
}

/** Minutes from "15", "15m", "1h", "1 hour", "2 days", "1d 2h", "90 min". */
export function parseMinutes(v: unknown): number | null {
  if (typeof v === 'number') return Math.max(0, Math.round(v));
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s));
  let total = 0, any = false;
  for (const m of s.matchAll(/(\d+(?:\.\d+)?)\s*(w|weeks?|d|days?|h|hrs?|hours?|m|mins?|minutes?)\b/g)) {
    any = true;
    const n = Number(m[1]), u = m[2][0];
    total += u === 'w' ? n * 10080 : u === 'd' ? n * 1440 : u === 'h' ? n * 60 : n;
  }
  const hm = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (hm) return +hm[1] * 60 + +hm[2];
  return any ? Math.round(total) : null;
}

/** "weekly", "every 2 weeks", "weekdays", "monthly", "yearly", "weekly on Mon, Wed" or an RRULE, as an RRULE. */
export function parseRepeat(v: string, until?: Local | null, count?: number | null): string | undefined {
  const s = v.trim();
  if (!s || /^(no|none|never|once|-)$/i.test(s)) return undefined;
  let rule: string;
  if (/FREQ=/i.test(s)) rule = s.replace(/^RRULE:/i, '').toUpperCase();
  else {
    const t = s.toLowerCase();
    const n = Number(/every\s+(\d+)/.exec(t)?.[1] ?? 1);
    const freq = /week|fortnight/.test(t) ? 'WEEKLY' : /month/.test(t) ? 'MONTHLY' : /year|annual/.test(t) ? 'YEARLY' : /day|daily/.test(t) ? 'DAILY' : /hour/.test(t) ? 'HOURLY' : '';
    if (/weekday/.test(t)) rule = 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR';
    else if (!freq) throw new Error(`"${s}" is not a repeat this tool understands. Use daily, weekly, every 2 weeks, weekdays, monthly, yearly, or an RRULE such as FREQ=MONTHLY;BYDAY=1MO.`);
    else {
      rule = `FREQ=${freq}${/fortnight/.test(t) ? ';INTERVAL=2' : n > 1 ? `;INTERVAL=${n}` : ''}`;
      const days = [...t.matchAll(/\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*/g)].map((m) => ({ mon: 'MO', tue: 'TU', wed: 'WE', thu: 'TH', fri: 'FR', sat: 'SA', sun: 'SU' } as Record<string, string>)[m[1]]);
      if (freq === 'WEEKLY' && days.length) rule += `;BYDAY=${[...new Set(days)].join(',')}`;
    }
  }
  if (until && !/UNTIL=/.test(rule)) rule += `;UNTIL=${icsDate(until)}T235959Z`;
  if (count && !/COUNT=/.test(rule) && !/UNTIL=/.test(rule)) rule += `;COUNT=${count}`;
  return rule;
}

// ---------------------------------------------------------------- sheet rows to events

export type EvField = 'summary' | 'start' | 'startTime' | 'end' | 'endTime' | 'duration' | 'allDay' | 'location' | 'description' | 'repeat' | 'until' | 'count' | 'reminder' | 'tz' | 'attendees' | 'url' | 'categories' | 'skip';
const EV_GUESS: [RegExp, EvField][] = [
  [/^(title|subject|summary|event|name|event name|what)$/, 'summary'], [/^(start|start date|date|starts|from|begin|start date time|when|day)$/, 'start'], [/^(start time|time|starts at|from time)$/, 'startTime'],
  [/^(end|end date|ends|to|finish|end date time|until date)$/, 'end'], [/^(end time|ends at|to time|finish time)$/, 'endTime'], [/^(duration|length|minutes|duration minutes)$/, 'duration'],
  [/^(all day|all day event|allday|whole day)$/, 'allDay'], [/^(location|where|place|venue|room|address)$/, 'location'], [/^(description|notes|details|note|body|agenda)$/, 'description'],
  [/^(repeat|repeats|recurrence|rrule|frequency|recurring)$/, 'repeat'], [/^(repeat until|until|end repeat|repeat end|recurrence end)$/, 'until'], [/^(repeat count|occurrences|count|times)$/, 'count'],
  [/^(reminder|alert|alarm|reminder minutes|remind|notification)$/, 'reminder'], [/^(time zone|timezone|tz|zone)$/, 'tz'], [/^(attendees|guests|invitees|participants|emails|email)$/, 'attendees'],
  [/^(url|link|website|meeting link)$/, 'url'], [/^(category|categories|calendar|label|tags|type)$/, 'categories'],
];
export function guessEventFields(headers: string[]): EvField[] {
  return headers.map((h) => { const n = String(h ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); for (const [re, f] of EV_GUESS) if (re.test(n)) return f; return 'skip'; });
}

export interface RowOptions { tz: string; duration: number; reminder: number | null; dayFirst: boolean }
const truthy = (v: unknown) => /^(y|yes|true|1|x|all day|✓)$/i.test(String(v ?? '').trim());

/** Events from sheet rows (the first row is the header). Rows that cannot be read are listed with the reason. */
export function rowsToEvents(rows: unknown[][], o: RowOptions): { events: NewEvent[]; problems: { row: number; reason: string }[]; fields: EvField[] } {
  const [headers = [], ...body] = rows;
  const fields = guessEventFields(headers.map(String));
  const events: NewEvent[] = [];
  const problems: { row: number; reason: string }[] = [];
  if (!fields.includes('start')) throw new Error(`No start date column was found. Name a column "Start" or "Date" (the columns are: ${headers.map(String).join(', ')}).`);
  body.forEach((row, i) => {
    const get = (f: EvField) => { const k = fields.indexOf(f); return k < 0 ? undefined : row[k]; };
    if (!row.some((v) => String(v ?? '').trim())) return;
    const r = i + 2;
    try {
      const start = parseDateTime(get('start'), o.dayFirst);
      if (!start) throw new Error(`the start "${String(get('start') ?? '')}" is not a date`);
      const st = parseTime(get('startTime'));
      if (st !== null) { start.local.h = Math.floor(st / 60); start.local.mi = st % 60; start.hasTime = true; }
      const tzCell = String(get('tz') ?? '').trim();
      const tz = tzCell ? (validZone(tzCell) ? tzCell : WINDOWS_TZ[tzCell.toLowerCase()] ?? (/^(utc|gmt|z)$/i.test(tzCell) ? 'UTC' : '')) : o.tz;
      if (!tz) throw new Error(`the time zone "${tzCell}" is not known; use a name such as Europe/London or America/New_York`);
      const allDay = truthy(get('allDay')) || (!start.hasTime && st === null);
      let end: Local | undefined;
      const endCell = get('end');
      const endDt = endCell !== undefined && String(endCell).trim() ? parseDateTime(endCell, o.dayFirst) : null;
      const et = parseTime(get('endTime'));
      const dur = parseMinutes(get('duration'));
      if (endDt) { end = endDt.local; if (et !== null) { end.h = Math.floor(et / 60); end.mi = et % 60; } else if (!endDt.hasTime && !allDay) { end.h = start.local.h; end.mi = start.local.mi; } }
      else if (et !== null) end = { ...start.local, h: Math.floor(et / 60), mi: et % 60 };
      else if (!allDay) end = fromNaive(naive(start.local) + (dur ?? o.duration) * 60000);
      if (end && !allDay && naive(end) < naive(start.local)) {
        if (!endDt) end = fromNaive(naive(end) + DAY); else throw new Error('it ends before it starts');
      }
      const untilCell = get('until');
      const until = untilCell !== undefined && String(untilCell).trim() ? parseDateTime(untilCell, o.dayFirst)?.local ?? null : null;
      const countN = Number(get('count')) || null;
      const repeat = parseRepeat(String(get('repeat') ?? ''), until, countN);
      const remCell = get('reminder');
      const rem = remCell !== undefined && String(remCell).trim() ? parseMinutes(remCell) : o.reminder;
      const attendees = String(get('attendees') ?? '').split(/[;,\n]+/).map((x) => x.trim()).filter((x) => /@/.test(x));
      events.push({
        summary: String(get('summary') ?? '').trim() || 'Event', start: start.local, end, allDay, tz, rrule: repeat,
        location: String(get('location') ?? '').trim() || undefined, description: String(get('description') ?? '').trim() || undefined, url: String(get('url') ?? '').trim() || undefined,
        reminders: rem !== null && rem !== undefined ? [rem] : [], attendees, categories: String(get('categories') ?? '').split(/[;,]+/).map((x) => x.trim()).filter(Boolean),
      });
    } catch (e) { problems.push({ row: r, reason: (e as Error).message }); }
  });
  return { events, problems, fields };
}
