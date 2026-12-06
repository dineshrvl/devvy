/** Timing state for the Clocks screen. Everything is derived from timestamps, so nothing drifts when a tab is throttled or reopened. */

export interface Stopwatch { running: boolean; startedAt: number; banked: number; laps: number[] }
export const swNew = (): Stopwatch => ({ running: false, startedAt: 0, banked: 0, laps: [] });
export const swElapsed = (s: Stopwatch, now: number) => s.banked + (s.running ? Math.max(0, now - s.startedAt) : 0);
export const swToggle = (s: Stopwatch, now: number): Stopwatch => (s.running ? { ...s, running: false, banked: swElapsed(s, now) } : { ...s, running: true, startedAt: now });
export const swLap = (s: Stopwatch, now: number): Stopwatch => ({ ...s, laps: [...s.laps, swElapsed(s, now)] });

export interface Lap { n: number; split: number; total: number; best: boolean; worst: boolean }
/** Laps with their split times; the fastest and slowest are marked once there are at least two. */
export function lapRows(laps: number[]): Lap[] {
  const rows = laps.map((total, i) => ({ n: i + 1, split: total - (i ? laps[i - 1] : 0), total, best: false, worst: false }));
  if (rows.length > 1) {
    const splits = rows.map((r) => r.split), lo = Math.min(...splits), hi = Math.max(...splits);
    if (lo !== hi) { rows[splits.indexOf(lo)].best = true; rows[splits.indexOf(hi)].worst = true; }
  }
  return rows;
}

export interface Countdown { running: boolean; endsAt: number; left: number; total: number }
export const cdNew = (total: number): Countdown => ({ running: false, endsAt: 0, left: total, total });
export const cdLeft = (c: Countdown, now: number) => (c.running ? Math.max(0, c.endsAt - now) : c.left);
export const cdToggle = (c: Countdown, now: number): Countdown =>
  c.running ? { ...c, running: false, left: cdLeft(c, now) } : c.left <= 0 ? c : { ...c, running: true, endsAt: now + c.left };
/** Add (or remove) time on a countdown, whether or not it is running. */
export function cdAdd(c: Countdown, ms: number, now: number): Countdown {
  const left = Math.max(0, cdLeft(c, now) + ms);
  return { ...c, left, endsAt: now + left, total: Math.max(c.total, left) };
}

export type Phase = 'work' | 'short' | 'long';
/** The phase after the current one. `done` counts finished work sessions including the one just ended. */
export const nextPhase = (phase: Phase, done: number, every: number): Phase => (phase !== 'work' ? 'work' : done > 0 && done % Math.max(1, every) === 0 ? 'long' : 'short');

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
/** 3723450 -> "1:02:03" or, with hundredths, "1:02:03.45". Hours are left out below one hour. */
export function clock(ms: number, hundredths = false, ceil = false): string {
  const t = Math.max(0, ms), whole = ceil ? Math.ceil(t / 1000 - 1e-9) : Math.floor(t / 1000);
  const h = Math.floor(whole / 3600), m = Math.floor(whole / 60) % 60, s = whole % 60;
  return `${h ? `${h}:` : ''}${pad(m)}:${pad(s)}${hundredths ? `.${pad(Math.floor((t % 1000) / 10))}` : ''}`;
}
/** Whole days, hours, minutes and seconds in a span. */
export function spanParts(ms: number): { days: number; hours: number; minutes: number; seconds: number } {
  const s = Math.floor(Math.abs(ms) / 1000);
  return { days: Math.floor(s / 86400), hours: Math.floor(s / 3600) % 24, minutes: Math.floor(s / 60) % 60, seconds: s % 60 };
}
/** Tempo from the gaps between recent taps; null until there are two taps close enough together. */
export function tapTempo(taps: number[]): number | null {
  const recent = taps.slice(-6);
  if (recent.length < 2) return null;
  const gaps = recent.slice(1).map((t, i) => t - recent[i]);
  if (gaps.some((g) => g > 2500)) return null;
  return Math.round(60000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length));
}
export const TEMPO_NAMES: [number, string][] = [[40, 'Grave'], [60, 'Largo'], [66, 'Larghetto'], [76, 'Adagio'], [108, 'Andante'], [120, 'Moderato'], [156, 'Allegro'], [176, 'Vivace'], [200, 'Presto'], [Infinity, 'Prestissimo']];
export const tempoName = (bpm: number) => TEMPO_NAMES.find(([max]) => bpm < max)![1];

// ---- Meeting planner ---------------------------------------------------------------------------

export type HourKind = 'work' | 'edge' | 'night';
export interface PlannerCell { ts: number; hour: number; minute: number; kind: HourKind; dayShift: number }
/** How an hour of the day counts for a meeting: inside working hours, awake but outside them, or night. */
export function hourKind(hour: number, workStart = 9, workEnd = 17): HourKind {
  const inside = workStart <= workEnd ? hour >= workStart && hour < workEnd : hour >= workStart || hour < workEnd;
  if (inside) return 'work';
  return hour >= 7 && hour < 22 ? 'edge' : 'night';
}
/**
 * One row of the planner: for each of the 24 hours starting at `dayStart` (an instant, midnight in the home zone),
 * the wall-clock time in a zone with the given offset function. `dayShift` is the calendar day relative to the home day.
 */
export function plannerRow(dayStart: number, homeOffset: number, offsetAt: (ts: number) => number, workStart = 9, workEnd = 17, weekend = true): PlannerCell[] {
  const homeDay = Math.floor((dayStart + homeOffset) / 86400000);
  return Array.from({ length: 24 }, (_, i) => {
    const ts = dayStart + i * 3600000, local = ts + offsetAt(ts);
    const minutes = Math.floor((((local % 86400000) + 86400000) % 86400000) / 60000), hour = Math.floor(minutes / 60);
    const dow = new Date(local).getUTCDay();
    let kind = hourKind(hour + (minutes % 60) / 60, workStart, workEnd);
    if (weekend && kind === 'work' && (dow === 0 || dow === 6)) kind = 'edge';
    return { ts, hour, minute: minutes % 60, kind, dayShift: Math.floor(local / 86400000) - homeDay };
  });
}
/** Score each of the 24 columns: 2 when every zone is in working hours, 1 when nobody is asleep, else 0. */
export function plannerScores(rows: PlannerCell[][]): number[] {
  return Array.from({ length: 24 }, (_, i) => (rows.length && rows.every((r) => r[i].kind === 'work') ? 2 : rows.length && rows.every((r) => r[i].kind !== 'night') ? 1 : 0));
}
/** Runs of consecutive columns with at least the given score, as [firstIndex, length]. */
export function plannerSlots(scores: number[], min = 2): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < scores.length; i++) {
    if (scores[i] < min) continue;
    let j = i;
    while (j + 1 < scores.length && scores[j + 1] >= min) j++;
    out.push([i, j - i + 1]); i = j;
  }
  return out;
}
