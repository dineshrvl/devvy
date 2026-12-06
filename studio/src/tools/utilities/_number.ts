/** Integer and wording helpers shared by the maths screens. Pure functions, BigInt where exactness matters. */

export const absBig = (n: bigint) => (n < 0n ? -n : n);
export function gcdBig(a: bigint, b: bigint): bigint {
  a = absBig(a); b = absBig(b);
  while (b) [a, b] = [b, a % b];
  return a;
}
export const lcmBig = (a: bigint, b: bigint): bigint => (a === 0n || b === 0n ? 0n : absBig(a * b) / gcdBig(a, b));

/** A whole number from text such as "1,234" or "-42". Throws a plain message otherwise. */
export function parseBig(src: string, label = 'The value'): bigint {
  const s = String(src ?? '').trim().replace(/[,_\s]/g, '');
  if (!/^[+-]?\d+$/.test(s)) throw new Error(`${label} must be a whole number${s ? ` ("${String(src).trim()}" is not)` : ''}.`);
  return BigInt(s);
}

export function modPow(base: bigint, exp: bigint, mod: bigint): bigint {
  let r = 1n; base %= mod;
  while (exp > 0n) { if (exp & 1n) r = (r * base) % mod; base = (base * base) % mod; exp >>= 1n; }
  return r;
}

const SMALL = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n, 41n];
/**
 * Below this, Miller-Rabin with the first thirteen primes as bases is a proof (Sorenson and Webster, 2015).
 * Twelve bases are only enough below 318,665,857,834,031,151,167,461, which itself passes all twelve.
 */
export const PROVEN_BELOW = 3317044064679887385961981n;

/** Floor of the square root of a non-negative BigInt (Newton's method). */
export function isqrt(n: bigint): bigint {
  if (n < 0n) throw new Error('The square root needs a number that is zero or more.');
  if (n < 2n) return n;
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  for (;;) { const y = (x + n / x) >> 1n; if (y >= x) return x; x = y; }
}

/** Jacobi symbol (a / n) for odd positive n. */
export function jacobi(a: bigint, n: bigint): number {
  a %= n; if (a < 0n) a += n;
  let r = 1;
  while (a !== 0n) {
    while (!(a & 1n)) { a >>= 1n; const m = n & 7n; if (m === 3n || m === 5n) r = -r; }
    [a, n] = [n, a];
    if ((a & 3n) === 3n && (n & 3n) === 3n) r = -r;
    a %= n;
  }
  return n === 1n ? r : 0;
}

function millerRabin(n: bigint, bases: bigint[]): boolean {
  let d = n - 1n, s = 0;
  while (!(d & 1n)) { d >>= 1n; s++; }
  outer: for (const a of bases) {
    let x = modPow(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    for (let i = 1; i < s; i++) { x = (x * x) % n; if (x === n - 1n) continue outer; }
    return false;
  }
  return true;
}

/** Strong Lucas probable-prime test with Selfridge's parameters (the second half of Baillie-PSW). n odd, above 2. */
export function strongLucas(n: bigint): boolean {
  const root = isqrt(n);
  if (root * root === n) return false;
  let D = 5n;
  for (;;) {
    const j = jacobi(D, n);
    if (j === -1) break;
    if (j === 0 && absBig(D) % n !== 0n) return false;
    D = D > 0n ? -(D + 2n) : -(D - 2n);
  }
  const Q = (1n - D) / 4n;
  const mod = (v: bigint) => { v %= n; return v < 0n ? v + n : v; };
  const half = (v: bigint) => { v = mod(v); return (v & 1n ? v + n : v) >> 1n; };
  let d = n + 1n, s = 0;
  while (!(d & 1n)) { d >>= 1n; s++; }
  let U = 1n, V = 1n, Qk = mod(Q);
  const bits = d.toString(2);
  for (let i = 1; i < bits.length; i++) {
    U = mod(U * V); V = mod(V * V - 2n * Qk); Qk = mod(Qk * Qk);
    if (bits[i] === '1') { const u = half(U + V), v = half(D * U + V); U = u; V = v; Qk = mod(Qk * Q); }
  }
  if (U === 0n || V === 0n) return true;
  for (let r = 1; r < s; r++) { V = mod(V * V - 2n * Qk); Qk = mod(Qk * Qk); if (V === 0n) return true; }
  return false;
}

/**
 * Primality for a BigInt of any size. Below 3.3 x 10^24 the answer is proven (Miller-Rabin with thirteen fixed
 * bases). Above that it is Miller-Rabin plus a strong Lucas test, a superset of Baillie-PSW, for which no
 * composite that passes has ever been found.
 */
export function isPrime(n: bigint): boolean {
  if (n < 2n) return false;
  for (const p of SMALL) { if (n === p) return true; if (n % p === 0n) return false; }
  if (!millerRabin(n, SMALL)) return false;
  return n < PROVEN_BELOW ? true : strongLucas(n);
}

/** One non-trivial factor of an odd composite, by Pollard's rho (batched gcds). 0n when the deadline passes first. */
function rho(n: bigint, deadline = Infinity, maxBatches = Infinity): bigint {
  let batches = 0;
  for (let c = 1n; ; c++) {
    const f = (v: bigint) => (v * v + c) % n;
    let x = 2n, y = 2n, d = 1n;
    while (d === 1n) {
      if (batches++ >= maxBatches || (deadline !== Infinity && (batches & 15) === 0 && Date.now() > deadline)) return 0n;
      const sx = x, sy = y;
      let q = 1n;
      for (let i = 0; i < 128; i++) { x = f(x); y = f(f(y)); q = (q * absBig(x - y)) % n; }
      d = gcdBig(q, n);
      if (d === n) { // overshot: replay this batch one step at a time
        x = sx; y = sy; d = 1n;
        while (d === 1n) { x = f(x); y = f(f(y)); d = gcdBig(absBig(x - y), n); }
      }
    }
    if (d !== n) return d;
  }
}

let sieve: number[] = [];
function primesUpTo(limit: number): number[] {
  if (sieve.length && sieve[sieve.length - 1] >= limit - 300) return sieve;
  const flags = new Uint8Array(limit + 1), out: number[] = [];
  for (let i = 2; i <= limit; i++) { if (flags[i]) continue; out.push(i); for (let j = i * i; j <= limit; j += i) flags[j] = 1; }
  return (sieve = out);
}

/** Modular inverse, or the shared factor as `{ factor }` when there is none. */
function invMod(a: bigint, n: bigint): bigint | { factor: bigint } {
  let [r0, r1, t0, t1] = [n, ((a % n) + n) % n, 0n, 1n];
  while (r1 !== 0n) { const q = r0 / r1; [r0, r1] = [r1, r0 - q * r1]; [t0, t1] = [t1, t0 - q * t1]; }
  return r0 === 1n ? ((t0 % n) + n) % n : { factor: r0 };
}

/**
 * One factor of a composite by Lenstra's elliptic-curve method: Montgomery curves chosen with Suyama's
 * parametrisation, stage 1 only, with the smoothness bound raised in rounds. Finds factors of 20 to 30
 * digits in seconds to minutes whatever the size of the number. 0n when the deadline passes first.
 */
function ecm(n: bigint, deadline = Infinity): bigint {
  const mod = (v: bigint) => { v %= n; return v < 0n ? v + n : v; };
  let sigma = 6n;
  for (const [B1, curves] of [[2000, 25], [11000, 90], [50000, 300], [250000, 700], [1000000, 1800], [3000000, Infinity]] as [number, number][]) {
    const primes = primesUpTo(B1);
    for (let c = 0; c < curves; c++, sigma++) {
      const u = mod(sigma * sigma - 5n), v = mod(4n * sigma);
      const inv = invMod(16n * u * u * u * v, n);
      if (typeof inv !== 'bigint') { if (inv.factor !== n) return inv.factor; continue; }
      const a24 = mod((mod((v - u) ** 3n) * mod(3n * u + v) % n) * inv + 2n) * (invMod(4n, n) as bigint) % n;
      let X = mod(u * u * u), Z = mod(v * v * v);
      for (let i = 0; i < primes.length && primes[i] <= B1; i++) {
        if ((i & 63) === 0 && deadline !== Infinity && Date.now() > deadline) return 0n;
        const p = primes[i];
        let k = p; while (k * p <= B1) k *= p;
        // Montgomery ladder: (X, Z) <- k (X, Z)
        let x0 = X, z0 = Z;
        let A = (x0 + z0) * (x0 + z0) % n, B = mod((x0 - z0) * (x0 - z0)), C = mod(A - B);
        let x1 = A * B % n, z1 = C * ((B + a24 * C) % n) % n;
        const bits = k.toString(2);
        for (let b = 1; b < bits.length; b++) {
          const s = mod((x0 - z0) * (x1 + z1)), t = (x0 + z0) * mod(x1 - z1) % n;
          const ax = (s + t) * (s + t) % n * Z % n, az = mod(s - t) * mod(s - t) % n * X % n;
          const [dx, dz] = bits[b] === '1' ? [x1, z1] : [x0, z0];
          A = (dx + dz) * (dx + dz) % n; B = mod((dx - dz) * (dx - dz)); C = mod(A - B);
          const ddx = A * B % n, ddz = C * ((B + a24 * C) % n) % n;
          if (bits[b] === '1') { x0 = ax; z0 = az; x1 = ddx; z1 = ddz; } else { x1 = ax; z1 = az; x0 = ddx; z0 = ddz; }
        }
        X = x0; Z = z0;
        if ((i & 255) === 255) { const g = gcdBig(Z, n); if (g === n) break; if (g > 1n) return g; }
      }
      const g = gcdBig(Z, n);
      if (g > 1n && g < n) return g;
    }
  }
  return 0n;
}

const asc = (a: bigint, b: bigint) => (a < b ? -1 : a > b ? 1 : 0);
/**
 * Prime factors found within `ms` milliseconds, ascending with repeats, and any composite parts that were
 * still unsplit when the time ran out. Trial division, Pollard's rho for small factors, then the
 * elliptic-curve method.
 */
export function factoriseWithin(n: bigint, ms = Infinity): { factors: bigint[]; unfactored: bigint[] } {
  const factors: bigint[] = [], unfactored: bigint[] = [];
  if (n < 2n) return { factors, unfactored };
  const deadline = ms === Infinity ? Infinity : Date.now() + ms;
  const limit = n > 10n ** 24n ? 100000n : 1000n;
  for (let p = 2n; p < limit && p * p <= n; p += p === 2n ? 1n : 2n) while (n % p === 0n) { factors.push(p); n /= p; }
  const split = (m: bigint) => {
    if (m === 1n) return;
    if (isPrime(m)) { factors.push(m); return; }
    const r = isqrt(m);
    if (r * r === m) { split(r); split(r); return; }
    const d = m < 10n ** 22n ? rho(m, deadline) : rho(m, deadline, 3000) || ecm(m, deadline);
    if (d === 0n) { unfactored.push(m); return; }
    split(d); split(m / d);
  };
  split(n);
  return { factors: factors.sort(asc), unfactored: unfactored.sort(asc) };
}

/** Prime factors in ascending order, with repeats: 360 -> [2, 2, 2, 3, 3, 5]. */
export const factorise = (n: bigint): bigint[] => factoriseWithin(n).factors;

/** [[prime, exponent], ...] */
export function primePowers(n: bigint): [bigint, number][] {
  const out: [bigint, number][] = [];
  for (const p of factorise(n)) { const last = out[out.length - 1]; if (last && last[0] === p) last[1]++; else out.push([p, 1]); }
  return out;
}

export function factorial(n: number): bigint {
  if (!Number.isInteger(n) || n < 0) throw new Error('The factorial needs a whole number that is zero or more.');
  // Product tree keeps the operands balanced, which is much faster than a running product for large n.
  const prod = (lo: number, hi: number): bigint => {
    if (lo > hi) return 1n;
    if (lo === hi) return BigInt(lo);
    if (hi - lo === 1) return BigInt(lo) * BigInt(hi);
    const mid = (lo + hi) >> 1;
    return prod(lo, mid) * prod(mid + 1, hi);
  };
  return prod(2, n);
}

/**
 * n! without computing it: digit count and leading digits from the Stirling series, exact trailing zeros.
 * The leading digits lose accuracy as n grows, so only as many as a double can hold are returned.
 */
export function factorialEstimate(n: number): { digits: number; mantissa: string; exponent: number; zeros: number } {
  if (!Number.isInteger(n) || n < 0) throw new Error('The factorial needs a whole number that is zero or more.');
  let zeros = 0; for (let p = 5; p <= n; p *= 5) zeros += Math.floor(n / p);
  if (n < 2) return { digits: 1, mantissa: '1', exponent: 0, zeros };
  const ln = n * Math.log(n) - n + 0.5 * Math.log(2 * Math.PI * n) + 1 / (12 * n) - 1 / (360 * n ** 3) + 1 / (1260 * n ** 5);
  const log10 = ln / Math.LN10, exponent = Math.floor(log10);
  const keep = Math.max(1, Math.min(12, 14 - Math.ceil(Math.log10(Math.max(10, log10)))));
  return { digits: exponent + 1, mantissa: (10 ** (log10 - exponent)).toFixed(keep - 1), exponent, zeros };
}

/** "1.2345e+67" style text for a BigInt of any size. */
export function bigToExp(n: bigint, digits = 6): string {
  const s = absBig(n).toString();
  if (s.length <= digits + 1) return n.toString();
  return `${n < 0n ? '-' : ''}${s[0]}.${s.slice(1, digits)}e+${s.length - 1}`;
}

// ---- Roman numerals -------------------------------------------------------------------------

const ROMAN: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
export function toRoman(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 3999) throw new Error('Roman numerals cover whole numbers from 1 to 3999.');
  let out = '';
  for (const [v, s] of ROMAN) while (n >= v) { out += s; n -= v; }
  return out;
}
export function fromRoman(src: string): number {
  const s = src.trim().toUpperCase();
  if (!/^[MDCLXVI]+$/.test(s)) throw new Error('A Roman numeral uses only the letters I, V, X, L, C, D and M.');
  let n = 0, i = 0;
  for (const [v, sym] of ROMAN) while (s.startsWith(sym, i)) { n += v; i += sym.length; }
  if (i !== s.length || n < 1 || n > 3999 || toRoman(n) !== s) {
    throw new Error(`"${src.trim()}" is not a standard Roman numeral.${n >= 1 && n <= 3999 ? ` Did you mean ${toRoman(n)} (${n})?` : ''}`);
  }
  return n;
}

// ---- Numbers in words ------------------------------------------------------------------------

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES = ['', 'thousand', 'million', 'billion', 'trillion', 'quadrillion', 'quintillion', 'sextillion', 'septillion', 'octillion', 'nonillion', 'decillion',
  'undecillion', 'duodecillion', 'tredecillion', 'quattuordecillion', 'quindecillion', 'sexdecillion', 'septendecillion', 'octodecillion', 'novemdecillion', 'vigintillion'];

export type WordSystem = 'intl' | 'indian';

function below1000(n: number, and: boolean): string {
  const parts: string[] = [];
  if (n >= 100) { parts.push(`${ONES[Math.floor(n / 100)]} hundred`); n %= 100; if (n && and) parts.push('and'); }
  if (n >= 20) parts.push(TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : ''));
  else if (n > 0) parts.push(ONES[n]);
  return parts.join(' ');
}

/** A non-negative whole number in English words. `and` adds the British "and" after hundreds. */
export function intToWords(n: bigint, system: WordSystem = 'intl', and = false): string {
  if (n < 0n) return `minus ${intToWords(-n, system, and)}`;
  if (n === 0n) return 'zero';
  const parts: string[] = [];
  if (system === 'indian') {
    const crore = n / 10000000n;
    let rest = Number(n % 10000000n);
    if (crore > 0n) parts.push(`${intToWords(crore, 'indian', and)} crore`);
    const lakh = Math.floor(rest / 100000); rest %= 100000;
    if (lakh) parts.push(`${below1000(lakh, and)} lakh`);
    const th = Math.floor(rest / 1000); rest %= 1000;
    if (th) parts.push(`${below1000(th, and)} thousand`);
    if (rest) { if (and && rest < 100 && parts.length) parts.push('and'); parts.push(below1000(rest, and)); }
    return parts.join(' ');
  }
  const groups: number[] = [];
  for (let m = n; m > 0n; m /= 1000n) groups.push(Number(m % 1000n));
  if (groups.length > SCALES.length) throw new Error('This number is too large to name. The limit is 66 digits.');
  for (let i = groups.length - 1; i >= 0; i--) {
    if (!groups[i]) continue;
    if (and && i === 0 && groups[i] < 100 && parts.length) parts.push('and');
    parts.push(below1000(groups[i], and) + (SCALES[i] ? ` ${SCALES[i]}` : ''));
  }
  return parts.join(' ');
}

const ORDINAL: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
/** "twenty-one" -> "twenty-first" */
export function toOrdinalWords(words: string): string {
  return words.replace(/([a-z]+)$/, (w) => ORDINAL[w] ?? (w.endsWith('y') ? `${w.slice(0, -1)}ieth` : `${w}th`));
}

/** Split decimal text into sign, whole digits and fraction digits. Accepts grouping commas. */
export function splitDecimal(src: string): { neg: boolean; int: bigint; frac: string } {
  const s = String(src ?? '').trim().replace(/[,_\s]/g, '');
  const m = s.match(/^([+-]?)(\d*)(?:\.(\d*))?$/);
  if (!m || (!m[2] && !m[3])) throw new Error(`"${String(src).trim()}" is not a number. Use digits with an optional decimal point.`);
  return { neg: m[1] === '-', int: BigInt(m[2] || '0'), frac: m[3] ?? '' };
}

/** Any decimal number in words: "-12.05" -> "minus twelve point zero five". */
export function numberToWords(src: string, system: WordSystem = 'intl', and = false): string {
  const { neg, int, frac } = splitDecimal(src);
  let out = intToWords(int, system, and);
  if (frac) out += ` point ${[...frac].map((d) => ONES[Number(d)]).join(' ')}`;
  return (neg && (int !== 0n || /[1-9]/.test(frac)) ? 'minus ' : '') + out;
}

export interface Currency { code: string; major: [string, string]; minor?: [string, string]; decimals: number; system?: WordSystem }
export const CURRENCIES: Currency[] = [
  { code: 'USD', major: ['dollar', 'dollars'], minor: ['cent', 'cents'], decimals: 2 },
  { code: 'EUR', major: ['euro', 'euros'], minor: ['cent', 'cents'], decimals: 2 },
  { code: 'GBP', major: ['pound', 'pounds'], minor: ['penny', 'pence'], decimals: 2 },
  { code: 'INR', major: ['rupee', 'rupees'], minor: ['paisa', 'paise'], decimals: 2, system: 'indian' },
  { code: 'JPY', major: ['yen', 'yen'], decimals: 0 },
  { code: 'CNY', major: ['yuan', 'yuan'], minor: ['fen', 'fen'], decimals: 2 },
  { code: 'AUD', major: ['Australian dollar', 'Australian dollars'], minor: ['cent', 'cents'], decimals: 2 },
  { code: 'CAD', major: ['Canadian dollar', 'Canadian dollars'], minor: ['cent', 'cents'], decimals: 2 },
  { code: 'SGD', major: ['Singapore dollar', 'Singapore dollars'], minor: ['cent', 'cents'], decimals: 2 },
  { code: 'CHF', major: ['franc', 'francs'], minor: ['centime', 'centimes'], decimals: 2 },
  { code: 'AED', major: ['dirham', 'dirhams'], minor: ['fils', 'fils'], decimals: 2 },
  { code: 'SAR', major: ['riyal', 'riyals'], minor: ['halala', 'halalas'], decimals: 2 },
  { code: 'ZAR', major: ['rand', 'rand'], minor: ['cent', 'cents'], decimals: 2 },
  { code: 'KWD', major: ['dinar', 'dinars'], minor: ['fils', 'fils'], decimals: 3 },
];

/** "1234.5" in USD -> "one thousand two hundred thirty-four dollars and fifty cents". Rounds to the currency's minor unit. */
export function amountToWords(src: string, cur: Currency, system: WordSystem = cur.system ?? 'intl', and = false): string {
  const { neg, int, frac } = splitDecimal(src);
  const unit = 10n ** BigInt(cur.decimals);
  // Round half up at the minor unit using integer arithmetic only.
  const padded = (frac + '0'.repeat(cur.decimals + 1)).slice(0, cur.decimals + 1);
  let minorTotal = int * unit + BigInt(padded.slice(0, cur.decimals) || '0');
  if (Number(padded[cur.decimals]) >= 5) minorTotal += 1n;
  const major = minorTotal / unit, minor = minorTotal % unit;
  const parts = [`${intToWords(major, system, and)} ${major === 1n ? cur.major[0] : cur.major[1]}`];
  if (cur.minor && minor > 0n) parts.push(`${intToWords(minor, 'intl', and)} ${minor === 1n ? cur.minor[0] : cur.minor[1]}`);
  return (neg && minorTotal > 0n ? 'minus ' : '') + parts.join(' and ');
}

// ---- Fractions --------------------------------------------------------------------------------

export interface Frac { n: bigint; d: bigint }
export function reduce(n: bigint, d: bigint): Frac {
  if (d === 0n) throw new Error('A fraction cannot have zero underneath.');
  if (d < 0n) { n = -n; d = -d; }
  const g = gcdBig(n, d) || 1n;
  return { n: n / g, d: d / g };
}
/** "3/4", "-1 1/2", "0.75", "5" */
export function parseFraction(src: string): Frac {
  const s = String(src ?? '').trim();
  let m = s.match(/^([+-]?)\s*(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (m) { const d = BigInt(m[4]); const f = reduce(BigInt(m[2]) * d + BigInt(m[3]), d); return m[1] === '-' ? { n: -f.n, d: f.d } : f; }
  m = s.match(/^([+-]?\d+)\s*\/\s*([+-]?\d+)$/);
  if (m) return reduce(BigInt(m[1]), BigInt(m[2]));
  m = s.match(/^([+-]?)(\d*)(?:\.(\d+))?$/);
  if (m && (m[2] || m[3])) { const fr = m[3] ?? ''; const f = reduce(BigInt((m[2] || '0') + fr), 10n ** BigInt(fr.length)); return m[1] === '-' ? { n: -f.n, d: f.d } : f; }
  throw new Error(`"${s}" is not a fraction. Write it like 3/4, 1 1/2 or 0.75.`);
}
export function fracOp(a: Frac, op: string, b: Frac): Frac {
  switch (op) {
    case 'add': return reduce(a.n * b.d + b.n * a.d, a.d * b.d);
    case 'sub': return reduce(a.n * b.d - b.n * a.d, a.d * b.d);
    case 'mul': return reduce(a.n * b.n, a.d * b.d);
    case 'div': if (b.n === 0n) throw new Error('You cannot divide by zero.'); return reduce(a.n * b.d, a.d * b.n);
    default: throw new Error('Unknown operation.');
  }
}
export const fracText = (f: Frac) => (f.d === 1n ? f.n.toString() : `${f.n}/${f.d}`);
export function mixedText(f: Frac): string {
  if (f.d === 1n || absBig(f.n) < f.d) return fracText(f);
  const whole = absBig(f.n) / f.d, rem = absBig(f.n) % f.d;
  return `${f.n < 0n ? '-' : ''}${whole} ${rem}/${f.d}`;
}
/** Decimal expansion to `places` digits, marking a repeating part in brackets when it is found. */
export function fracDecimal(f: Frac, places = 30): string {
  const neg = f.n < 0n;
  let rem = absBig(f.n) % f.d;
  const whole = (absBig(f.n) / f.d).toString();
  if (rem === 0n) return (neg ? '-' : '') + whole;
  const seen = new Map<bigint, number>();
  let digits = '';
  while (rem !== 0n && digits.length < places) {
    if (seen.has(rem)) { const i = seen.get(rem)!; return `${neg ? '-' : ''}${whole}.${digits.slice(0, i)}(${digits.slice(i)})`; }
    seen.set(rem, digits.length);
    rem *= 10n; digits += (rem / f.d).toString(); rem %= f.d;
  }
  if (rem !== 0n && seen.has(rem)) { const i = seen.get(rem)!; return `${neg ? '-' : ''}${whole}.${digits.slice(0, i)}(${digits.slice(i)})`; }
  return `${neg ? '-' : ''}${whole}.${digits}${rem !== 0n ? '...' : ''}`;
}
