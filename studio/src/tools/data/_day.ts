/** Day numbers (days since 1970-01-01, UTC) as ISO dates. Small on purpose: tool definitions use it for samples without loading _values.ts. */
export const DAY_MS = 86_400_000;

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
