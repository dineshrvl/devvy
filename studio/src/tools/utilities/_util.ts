import { Idle, type KvRow, type Output } from '~/core/types';

/** A finite number from an option, or the idle state while the field is empty. */
export function need(opt: Record<string, any>, id: string, label: string): number {
  const v = opt[id];
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  if (!isFinite(n)) throw new Idle(`Enter ${label}`);
  return n;
}
/** Like `need`, and the value must be greater than zero. */
export function positive(opt: Record<string, any>, id: string, label: string): number {
  const n = need(opt, id, label);
  if (n <= 0) throw new Error(`${label[0].toUpperCase()}${label.slice(1)} must be greater than zero.`);
  return n;
}
/** Like `need`, and the value must not be negative. */
export function nonNeg(opt: Record<string, any>, id: string, label: string): number {
  const n = need(opt, id, label);
  if (n < 0) throw new Error(`${label[0].toUpperCase()}${label.slice(1)} cannot be negative.`);
  return n;
}

export const money = (n: number, digits = 2) =>
  isFinite(n) ? n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '-';

/** Up to `sig` significant digits, grouped, switching to exponent form for very large or small values. */
export function sig(n: number, digits = 10): string {
  if (!isFinite(n)) return isNaN(n) ? 'Not a number' : n > 0 ? 'Infinity' : '-Infinity';
  if (n === 0) return '0';
  const a = Math.abs(n);
  const d = Math.min(15, Math.max(1, Math.round(digits)));
  // Exponent form keeps at most 9 digits unless more were asked for.
  if (a >= 1e15 || a < 1e-7) return n.toExponential(d > 10 ? d - 1 : Math.min(d - 1, 8)).replace(/\.?0+e/, 'e');
  return Number(n.toPrecision(d)).toLocaleString('en-US', { maximumFractionDigits: 20 });
}

export const kv = (rows: KvRow[], hero = true): Output => ({ kind: 'kv', hero, rows });
export const withTable = (summary: KvRow[], title: string, columns: string[], rows: (string | number)[][], filename?: string): Output => ({
  kind: 'multi',
  parts: [
    { title: 'Summary', output: { kind: 'kv', hero: true, rows: summary } },
    { title, output: { kind: 'table', columns, rows, filename } },
  ],
});

/** Numbers from free text: separated by commas, spaces, semicolons or new lines. */
export function parseNumbers(src: string): number[] {
  const parts = String(src ?? '').split(/[\s,;]+/).filter(Boolean);
  if (!parts.length) throw new Idle('Enter some numbers');
  return parts.map((p) => {
    const n = Number(p);
    if (!isFinite(n)) throw new Error(`"${p}" is not a number.`);
    return n;
  });
}

/** Uniform random integer in [0, n) from the system random source, without modulo bias. */
export function randomBelow(n: number): number {
  if (!(n >= 1) || n > 2 ** 53) throw new Error('The range is too large.');
  if (n === 1) return 0;
  if (n <= 2 ** 32) {
    const limit = Math.floor(2 ** 32 / n) * n;
    const buf = new Uint32Array(1);
    for (;;) { crypto.getRandomValues(buf); if (buf[0] < limit) return buf[0] % n; }
  }
  const limit = Math.floor(2 ** 53 / n) * n;
  const buf = new Uint32Array(2);
  for (;;) {
    crypto.getRandomValues(buf);
    const v = (buf[0] & 0x1fffff) * 2 ** 32 + buf[1];
    if (v < limit) return v % n;
  }
}
/** Uniform random float in [0, 1) with 53 bits. */
export function randomFloat(): number {
  const buf = new Uint32Array(2);
  crypto.getRandomValues(buf);
  return ((buf[0] & 0x1fffff) * 2 ** 32 + buf[1]) / 2 ** 53;
}
export function shuffle<T>(list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = randomBelow(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
