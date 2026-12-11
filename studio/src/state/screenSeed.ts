/**
 * Helpers for screens that save their state (state/screenState.ts): reading a saved state back, which
 * may come from an older version or be hand-edited, and keeping what is saved small.
 */

type Rec = Record<string, unknown>;

export const seedObj = (v: unknown): Rec => (v && typeof v === 'object' && !Array.isArray(v) ? v as Rec : {});

/** One of the allowed values, or undefined. */
export const oneOf = <T extends string>(list: readonly T[]) => (v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v);

/**
 * `base` with each of its keys taken from `raw` where the saved value has the same type (a finite number,
 * an array for an array) and passes the key's check, if it has one. Keys not in `base` are ignored.
 * A key whose base value is null takes any value that passes its check.
 */
export function seedOver<T extends object>(base: T, raw: unknown, checks: { [K in keyof T]?: (v: unknown) => boolean } = {}): T {
  const r = seedObj(raw);
  const out: Rec = { ...base as Rec };
  for (const k of Object.keys(base)) {
    if (!(k in r)) continue;
    const v = r[k], b = (base as Rec)[k], check = checks[k as keyof T];
    const typed = b === null ? !!check : Array.isArray(b) ? Array.isArray(v) : typeof v === typeof b && (typeof v !== 'number' || Number.isFinite(v));
    if (typed && (!check || check(v))) out[k] = v;
  }
  return out as T;
}

/** The longest text a screen saves in one field; longer text is left out (`fitText`). */
export const SAVE_TEXT_MAX = 256 * 1024;
/** The largest whole state a screen should save. */
export const SAVE_STATE_MAX = 1024 * 1024;

/** The text if it is small enough to save, else ''. */
export const fitText = (s: string, max = SAVE_TEXT_MAX): string => (s.length <= max ? s : '');

/** Strings in an array, as a check. */
export const strings = (v: unknown): boolean => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** The line a screen shows when it was restored without a file it needs. */
export const chooseAgain = (name: string): string => `Choose the file again: ${name}`;
/** The line a screen shows when text was too large to save with the tab and was left out. */
export const TOO_LARGE_NOTE = 'The text was too large to save with the tab. Paste or open it again.';
