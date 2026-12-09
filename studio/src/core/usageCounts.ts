// Opt-in anonymous usage counts: how many times each built-in tool was used on a day, and nothing
// else. OFF by default. Asked once, after tools were used on 3 different days. Sent at most once a
// day for the days that have ended (UTC), to POST /api/usage (backend/stats/usage.py), and dropped
// whether or not the send worked: there is no queue that grows.
//
// Pure: no DOM, no vscode. The same file is extension/src/usageCounts.ts; keep the two identical
// (a test in each compares them).

export type UsageProduct = 'vscode' | 'desktop' | 'web';
export type OsFamily = 'windows' | 'macos' | 'linux' | 'other';

export interface UsageState {
  /** Local days (YYYY-MM-DD) a tool was used, oldest first; only a few are kept. For the question only. */
  usedDays?: string[];
  /** The question was shown (answered or not): it is never shown again. */
  asked?: boolean;
  /** While counts are on: UTC day -> tool id -> uses. Cleared when they are turned off. */
  days?: Record<string, Record<string, number>>;
  /** The UTC day of the last send (or attempt): at most one a day. */
  lastSent?: string;
}

/** What is sent: one batch, the body of POST /api/usage. */
export interface UsageBatch {
  v: 1;
  product: UsageProduct;
  version: string;
  os: OsFamily;
  /** UTC day -> built-in tool id -> times used that day. */
  counts: Record<string, Record<string, number>>;
}

export const USAGE_URL = 'https://app.thedevvy.com/api/usage';
export const ASK_AFTER_DAYS = 3;
const KEEP_USED_DAYS = 5;
/** UTC days kept while waiting to be sent (today and the days before it); older ones are dropped. */
const KEEP_DAYS = 3;
/** The server's limits (usage.py): tool ids, uses per tool and day, tools per batch. */
export const TOOL_ID = /^[a-z0-9][a-z0-9-]{1,47}$/;
const MAX_COUNT = 10_000;
const MAX_TOOLS_PER_DAY = 100;
const MAX_TOOLS = 150;
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,6}(?:[-+][0-9A-Za-z.]{1,20})?$/;

/** YYYY-MM-DD in local time (for the question) or UTC (for the counts). */
export function localDay(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export const utcDay = (d = new Date()): string => d.toISOString().slice(0, 10);

/** The OS family only (never the version or the machine). */
export function osFamily(platform: string): OsFamily {
  const p = platform.toLowerCase();
  if (p.startsWith('win')) return 'windows';
  if (p === 'darwin' || p.startsWith('mac')) return 'macos';
  if (p.startsWith('linux') || p.includes('x11') || p.includes('cros')) return 'linux';
  return 'other';
}

/** Only the numbers of a version ("2.3.1", "2.3.1-beta.2"); anything else is sent as "0.0.0". */
export const cleanVersion = (v: string): string => (VERSION.test(v) ? v : '0.0.0');

/**
 * A built-in tool was used. Counts the local day for the question; while counts are on, also adds
 * one use to today's (UTC) count for `tool`. Returns the same object when nothing changed.
 */
export function noteUse(s: UsageState, tool: string, o: { enabled: boolean; now?: Date }): UsageState {
  const now = o.now ?? new Date();
  const day = localDay(now);
  let next = s;
  const used = s.usedDays ?? [];
  if (!s.asked && !used.includes(day)) next = { ...next, usedDays: [...used, day].slice(-KEEP_USED_DAYS) };
  if (o.enabled && TOOL_ID.test(tool)) {
    const today = utcDay(now);
    const days = pruneDays(next.days ?? {}, today);
    const counts = days[today] ?? {};
    if (counts[tool] !== undefined || Object.keys(counts).length < MAX_TOOLS_PER_DAY) {
      next = { ...next, days: { ...days, [today]: { ...counts, [tool]: Math.min(MAX_COUNT, (counts[tool] ?? 0) + 1) } } };
    }
  }
  return next;
}

function pruneDays(days: Record<string, Record<string, number>>, today: string): Record<string, Record<string, number>> {
  const keep = [...Object.keys(days).filter((d) => d < today).sort().slice(-(KEEP_DAYS - 1)), ...(days[today] ? [today] : [])];
  if (keep.length === Object.keys(days).length) return days;
  return Object.fromEntries(keep.map((d) => [d, days[d]]));
}

/**
 * Whether to ask now: never asked, counts are off, tools were used on 3 different days, and nothing
 * forbids it (VS Code's telemetry off, Do Not Track or Global Privacy Control in a browser).
 */
export function shouldAsk(s: UsageState, o: { enabled: boolean; allowed: boolean }): boolean {
  return !s.asked && !o.enabled && o.allowed && (s.usedDays?.length ?? 0) >= ASK_AFTER_DAYS;
}

/** The question was shown and answered (or closed): never again. Counting starts empty either way. */
export function afterAsk(s: UsageState): UsageState {
  return { asked: true, lastSent: s.lastSent };
}

/** Counts turned off (or not allowed): forget every count kept so far. */
export function clearCounts(s: UsageState): UsageState {
  if (!s.days) return s;
  const rest = { ...s };
  delete rest.days;
  return rest;
}

/** The batch that would be sent now: every day kept before today (UTC), or null when there is none. */
export function pendingBatch(s: UsageState, meta: { product: UsageProduct; version: string; os: OsFamily }, now = new Date()): UsageBatch | null {
  const today = utcDay(now);
  const counts: Record<string, Record<string, number>> = {};
  let tools = 0;
  for (const day of Object.keys(s.days ?? {}).filter((d) => d < today).sort().reverse()) {
    const entries = Object.entries(s.days![day]).filter(([t, n]) => TOOL_ID.test(t) && Number.isInteger(n) && n > 0)
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, MAX_TOOLS - tools);
    if (!entries.length) continue;
    counts[day] = Object.fromEntries(entries.map(([t, n]) => [t, Math.min(MAX_COUNT, n)]));
    tools += entries.length;
  }
  if (!tools) return null;
  return { v: 1, product: meta.product, version: cleanVersion(meta.version), os: meta.os, counts };
}

/** Today's counts so far (sent after the day ends), for "show what is sent". */
export const todaysCounts = (s: UsageState, now = new Date()): Record<string, number> => ({ ...(s.days?.[utcDay(now)] ?? {}) });

/** Whether to send now: counts on and allowed, not sent today, and something to send. */
export function shouldSend(s: UsageState, o: { enabled: boolean; allowed: boolean }, now = new Date()): boolean {
  return o.enabled && o.allowed && s.lastSent !== utcDay(now) && Object.keys(s.days ?? {}).some((d) => d < utcDay(now));
}

/** After a send, whether it worked or not: the days sent are gone and today is marked. */
export function afterSend(s: UsageState, now = new Date()): UsageState {
  const today = utcDay(now);
  const days = Object.fromEntries(Object.entries(s.days ?? {}).filter(([d]) => d >= today));
  return { ...s, days, lastSent: today };
}

/** The plain-words explanation shown with the question and with the payload. */
export const USAGE_EXPLANATION = [
  'Devvy can send us one small, anonymous message a day: which built-in tools you used and how many times, with the date, the app (VS Code, desktop or web), its version and your operating system family (Windows, macOS or Linux).',
  'It never includes file names, file contents, paths, what you typed, results, your IP address (we do not store it), or any user or machine ID, and no cookies.',
  'It is off unless you turn it on. If you are offline the day\'s counts are simply dropped. You can see exactly what would be sent at any time, and turn it off in Settings.',
];
