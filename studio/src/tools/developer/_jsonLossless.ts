/**
 * Lossless numbers for JSON. JavaScript numbers are IEEE doubles: an integer above 2^53 or a decimal with more
 * than 17 significant digits changes when parsed and printed again. Here such a literal is kept as its original
 * text in a `BigNum`, and written back unchanged. Every other number stays an ordinary number.
 */

const MARK = '#';

export class BigNum {
  constructor(readonly raw: string) {}
  valueOf(): number { return Number(this.raw); }
  toString(): string { return this.raw; }
  toJSON(): string { return MARK + this.raw; }
}
export const isBigNum = (v: unknown): v is BigNum => v instanceof BigNum;

const NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

/** True when the literal would not survive a round trip through a JavaScript number. */
export function isUnsafeNumber(lit: string): boolean {
  const n = Number(lit);
  if (!Number.isFinite(n)) return true;
  if (lit.length < 16) return false;
  if (/^-?\d+$/.test(lit)) return !Number.isSafeInteger(n);
  // A decimal: compare significant digits. Doubles hold 15 to 17 of them.
  const m = /^-?(\d+)(?:\.(\d+))?(?:[eE][+-]?\d+)?$/.exec(lit);
  if (!m) return false;
  const digits = (m[1] + (m[2] ?? '')).replace(/^0+/, '').replace(/0+$/, '');
  return digits.length > 17;
}

/** Cheap test: could this text hold a number that needs the lossless path at all? */
export const mayHaveBigNumbers = (text: string): boolean => /\d{16}|\d[\d.]{16}|[eE][+-]?\d{3}/.test(text);

/**
 * Rewrite unsafe number literals as marked strings so JSON.parse keeps them. Returns null when there are none
 * (the ordinary parser is then exact). Only numbers outside strings are touched.
 */
export function markBigNumbers(text: string): string | null {
  if (!mayHaveBigNumbers(text)) return null;
  const parts: string[] = [];
  let last = 0, i = 0, found = false;
  const n = text.length;
  while (i < n) {
    const c = text.charCodeAt(i);
    if (c === 34) { // a string: skip to its closing quote
      i++;
      while (i < n) { const d = text.charCodeAt(i); if (d === 92) i += 2; else if (d === 34) { i++; break; } else i++; }
    } else if (c === 45 || (c >= 48 && c <= 57)) {
      let j = i + 1;
      while (j < n) { const d = text.charCodeAt(j); if ((d >= 48 && d <= 57) || d === 46 || d === 101 || d === 69 || d === 43 || d === 45) j++; else break; }
      if (j - i >= 16 || (j - i >= 5 && /[eE][+-]?\d{3}/.test(text.slice(i, j)))) {
        const lit = text.slice(i, j);
        if (NUMBER.test(lit) && isUnsafeNumber(lit)) { parts.push(text.slice(last, i), '"', MARK, lit, '"'); last = j; found = true; }
      }
      i = j;
    } else i++;
  }
  if (!found) return null;
  parts.push(text.slice(last));
  return parts.join('');
}

const revive = (_k: string, v: unknown) => (typeof v === 'string' && v.startsWith(MARK) ? new BigNum(v.slice(MARK.length)) : v);

/** Strict JSON.parse that keeps numbers it cannot hold exactly. `big` says whether any were found. */
export function parseLossless(text: string): { value: unknown; big: boolean } {
  const marked = markBigNumbers(text);
  if (marked === null) return { value: JSON.parse(text), big: false };
  return { value: JSON.parse(marked, revive), big: true };
}

const UNMARK = /"#(-?[0-9.eE+-]+)"/g;
/** JSON.stringify that prints kept numbers back exactly as they were written. */
export function stringifyLossless(value: unknown, indent?: number | string): string {
  const t = JSON.stringify(value, null, indent);
  if (t === undefined) return 'null';
  return t.includes(MARK) ? t.replace(UNMARK, '$1') : t;
}

/** A deep copy that keeps BigNum values. */
export function cloneLossless<T>(v: T): T {
  if (v === null || typeof v !== 'object') return v;
  if (v instanceof BigNum) return v;
  if (Array.isArray(v)) return v.map(cloneLossless) as unknown as T;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v)) out[k] = cloneLossless((v as Record<string, unknown>)[k]);
  return out as T;
}

/** True when the value contains at least one kept number. */
export function hasBigNum(v: unknown): boolean {
  if (v === null || typeof v !== 'object') return false;
  if (v instanceof BigNum) return true;
  if (Array.isArray(v)) return v.some(hasBigNum);
  for (const k of Object.keys(v)) if (hasBigNum((v as Record<string, unknown>)[k])) return true;
  return false;
}
