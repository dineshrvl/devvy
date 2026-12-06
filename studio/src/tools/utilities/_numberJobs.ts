/** The heavy whole-number work, as plain data in and out so it can run in a Web Worker or on the page. */
import { factorial, factoriseWithin, isPrime, PROVEN_BELOW } from './_number';

export type NumberJob = { op: 'prime'; n: string; budgetMs: number } | { op: 'factorial'; n: number };

/** Above this n! has more than 5.5 million digits; the exact value is no longer practical in a browser tab. */
export const EXACT_FACTORIAL_MAX = 1_000_000;

export interface PrimeResult {
  n: string; prime: boolean;
  /** True when the primality answer is a proof, false when it is a probable-prime result. */
  proven: boolean;
  /** [prime, exponent] pairs found. */
  factors: [string, number][];
  /** Composite parts not split in the time allowed. */
  unfactored: string[];
  divisorCount?: string; divisorSum?: string; perfect?: boolean; divisors?: string[];
  prev?: string | null; next?: string;
  ms: number;
}
export interface FactorialResult { digits: string; zeros: number; digitSum: number; ms: number }

export function primeJob(src: string, budgetMs: number): PrimeResult {
  const t0 = Date.now(), n = BigInt(src);
  const prime = isPrime(n);
  const out: PrimeResult = { n: src, prime, proven: n < PROVEN_BELOW, factors: [], unfactored: [], ms: 0 };
  if (n >= 2n) {
    const f = prime ? { factors: [n], unfactored: [] as bigint[] } : factoriseWithin(n, budgetMs);
    const pp: [bigint, number][] = [];
    for (const p of f.factors) { const last = pp[pp.length - 1]; if (last && last[0] === p) last[1]++; else pp.push([p, 1]); }
    out.factors = pp.map(([p, e]) => [p.toString(), e]);
    out.unfactored = f.unfactored.map(String);
    if (!f.unfactored.length) {
      const count = pp.reduce((a, [, e]) => a * BigInt(e + 1), 1n);
      const sigma = pp.reduce((a, [p, e]) => a * ((p ** BigInt(e + 1) - 1n) / (p - 1n)), 1n);
      out.divisorCount = count.toString(); out.divisorSum = sigma.toString(); out.perfect = sigma - n === n;
      if (count <= 200n) {
        let ds = [1n];
        for (const [p, e] of pp) { const base = ds; let m = 1n; for (let i = 0; i < e; i++) { m *= p; ds = ds.concat(base.map((d) => d * m)); } }
        out.divisors = ds.sort((a, b) => (a < b ? -1 : 1)).map(String);
      }
    }
  }
  if (src.length <= 300) {
    let next = n < 2n ? 2n : n + 1n; while (!isPrime(next)) next++;
    let prev = n - 1n; while (prev >= 2n && !isPrime(prev)) prev--;
    out.next = next.toString(); out.prev = prev >= 2n ? prev.toString() : null;
  }
  out.ms = Date.now() - t0;
  return out;
}

export function factorialJob(n: number): FactorialResult {
  const t0 = Date.now();
  const digits = factorial(n).toString();
  let zeros = 0; for (let p = 5; p <= n; p *= 5) zeros += Math.floor(n / p);
  let digitSum = 0; for (let i = 0; i < digits.length; i++) digitSum += digits.charCodeAt(i) - 48;
  return { digits, zeros, digitSum, ms: Date.now() - t0 };
}

export function doNumberJob(job: NumberJob): PrimeResult | FactorialResult {
  return job.op === 'prime' ? primeJob(job.n, job.budgetMs) : factorialJob(job.n);
}

/**
 * A whole number from text. Plain digits (with optional separators), or a sum of products of powers such as
 * "2^127 - 1", "10^40 + 1" or "3 * 2^64 + 1". Factorials are written "25!".
 */
export function parseBigExpr(src: string, label = 'The value'): bigint {
  const s = String(src ?? '').replace(/[,_\s]/g, '').replace(/\*\*/g, '^').replace(/[×·]/g, '*').replace(/−/g, '-');
  const bad = () => new Error(`${label} must be a whole number, optionally written with ^, *, + and - (for example 2^127 - 1).`);
  if (!s) throw bad();
  let i = 0;
  const atom = (): bigint => {
    if (s[i] === '(') { i++; const v = sum(); if (s[i] !== ')') throw bad(); i++; return bang(v); }
    const m = /^\d+/.exec(s.slice(i));
    if (!m) throw bad();
    i += m[0].length;
    return bang(BigInt(m[0]));
  };
  const bang = (v: bigint): bigint => {
    while (s[i] === '!') { i++; if (v > 5000n) throw new Error('Factorials inside an expression are limited to 5000!.'); v = factorial(Number(v)); }
    return v;
  };
  const power = (): bigint => {
    const base = atom();
    if (s[i] !== '^') return base;
    i++;
    const exp = power();
    if (exp < 0n) throw bad();
    const digits = base < 2n ? 1 : Number(exp) * (base.toString().length);
    if (exp > 100000n || digits > 25000) throw new Error('This power has too many digits to work with here.');
    return base ** exp;
  };
  const product = (): bigint => { let v = power(); while (s[i] === '*') { i++; v *= power(); } return v; };
  function sum(): bigint {
    let v = s[i] === '-' ? (i++, -product()) : (s[i] === '+' && i++, product());
    while (s[i] === '+' || s[i] === '-') { const op = s[i++]; const r = product(); v = op === '+' ? v + r : v - r; }
    return v;
  }
  const v = sum();
  if (i !== s.length) throw bad();
  return v;
}
