import { describe, expect, it } from 'vitest';
import { withDefaults } from '~/core/runner';
import type { Mode, Output } from '~/core/types';
import maths from './maths';
import { factorial, factorialEstimate, factorise, factoriseWithin, isPrime, isqrt, jacobi, strongLucas } from './_number';
import { EXACT_FACTORIAL_MAX, factorialJob, parseBigExpr, primeJob } from './_numberJobs';
import { runNumberJob } from './_numberRun';

const run = (id: string, opt: Record<string, unknown> = {}, signal = new AbortController().signal) => { const m: Mode = maths.modes!.find((x) => x.id === id)!; return m.run({ input: {}, files: {}, opt: { ...withDefaults(m), ...opt }, api: {} as any, signal }); };
const rows = (o: Output) => { const k = o.kind === 'multi' ? o.parts[0].output : o; if (k.kind !== 'kv') throw new Error('not kv'); return k.rows; };
const M = (p: number) => 2n ** BigInt(p) - 1n;

describe('primality at any size', () => {
  it('has the building blocks right', () => {
    expect(isqrt(0n)).toBe(0n); expect(isqrt(15n)).toBe(3n); expect(isqrt(16n)).toBe(4n); expect(isqrt(10n ** 40n + 5n)).toBe(10n ** 20n);
    expect([1n, 2n, 3n, 4n, 5n, 6n].map((a) => jacobi(a, 7n))).toEqual([1, 1, -1, 1, -1, -1]); expect(jacobi(1001n, 9907n)).toBe(-1); expect(jacobi(15n, 45n)).toBe(0);
  });
  it('finds exactly the known strong Lucas pseudoprimes below 20,000', () => {
    const liars: bigint[] = [];
    for (let n = 3n; n < 20000n; n += 2n) if (strongLucas(n) && !isPrime(n)) liars.push(n);
    expect(liars).toEqual([5459n, 5777n, 10877n, 16109n, 18971n]); // OEIS A217255
    for (let n = 3n; n < 3000n; n += 2n) if (isPrime(n)) expect(strongLucas(n), String(n)).toBe(true);
  });
  it('decides numbers far beyond the old 20-digit limit', () => {
    for (const p of [89, 107, 127, 521, 607]) expect(isPrime(M(p)), `M${p}`).toBe(true);
    for (const p of [67, 101, 137, 257]) expect(isPrime(M(p)), `M${p}`).toBe(false);
    expect(isPrime(M(89) * M(61))).toBe(false);
    expect(isPrime(10n ** 99n + 289n)).toBe(true); // the first prime after 10^99
    expect(isPrime(10n ** 99n + 1n)).toBe(false);
    // Carmichael numbers and strong pseudoprimes to many bases
    for (const n of [561n, 41041n, 825265n, 3215031751n, 3825123056546413051n, 318665857834031151167461n, 3317044064679887385961981n]) expect(isPrime(n), String(n)).toBe(false);
  });
});

describe('factoring', () => {
  it('splits numbers with factors that Pollard rho alone would take too long on', () => {
    expect(factorise(M(67))).toEqual([193707721n, 761838257287n]);
    expect(factorise(10n ** 40n + 1n)).toEqual([17n, 5070721n, 5882353n, 19721061166646717498359681n]);
    expect(factorise(2n ** 64n + 1n)).toEqual([274177n, 67280421310721n]);
    expect(factorise(M(61) * M(61))).toEqual([M(61), M(61)]);
    expect(factorise(1000003n ** 3n * 2n ** 10n)).toEqual([...Array(10).fill(2n), 1000003n, 1000003n, 1000003n]);
  });
  it('stops at the time limit and returns what it has', () => {
    const n = M(89) * M(107) * 1000003n;
    const t0 = Date.now(), r = factoriseWithin(n, 300);
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(r.factors).toEqual([1000003n]); expect(r.unfactored).toEqual([M(89) * M(107)]);
    expect([...r.factors, ...r.unfactored].reduce((a, b) => a * b, 1n)).toBe(n);
  });
});

describe('number expressions', () => {
  it('reads powers, products, sums, brackets and factorials', () => {
    expect(parseBigExpr('2^127 - 1')).toBe(M(127)); expect(parseBigExpr('10^40+1')).toBe(10n ** 40n + 1n); expect(parseBigExpr('3 * 2**4 + 1')).toBe(49n);
    expect(parseBigExpr('1,000,003')).toBe(1000003n); expect(parseBigExpr('(2^5-1)*(2^7-1)')).toBe(3937n); expect(parseBigExpr('2^3^2')).toBe(512n); expect(parseBigExpr('20!+1')).toBe(2432902008176640001n);
    expect(parseBigExpr('-5 + 12')).toBe(7n);
    for (const bad of ['', 'abc', '2^', '12.5', '(3', '2^^3', '7 8x']) expect(() => parseBigExpr(bad, 'The number'), bad).toThrow(/whole number/);
    expect(() => parseBigExpr('10^1000000')).toThrow(/too many digits/);
  });
});

describe('prime check screen', () => {
  it('answers small numbers at once, without a worker', () => {
    const out = run('prime-checker', { n: '360' }) as Output;
    expect(rows(out).map((r) => r.value).slice(0, 5)).toEqual(['Not prime', '2³ × 3² × 5', '2, 3, 5', '24', '1170']);
    expect(rows(run('prime-checker', { n: '0' }) as Output)[0].value).toBe('Neither prime nor composite');
    expect(rows(run('prime-checker', { n: '28' }) as Output).find((r) => r.label === 'Sum of divisors')!.hint).toBe('A perfect number');
    expect(rows(run('prime-checker', { n: '18446744073709551557' }) as Output)[0].value).toBe('Prime');
  });
  it('works on large numbers in the background and says how sure it is', async () => {
    const p = rows(await run('prime-checker', { n: '2^127 - 1' }));
    expect(p[0].value).toBe('Prime (almost certainly)'); expect(p[0].hint).toMatch(/Baillie-PSW/);
    expect(p.find((r) => r.label === 'Digits')!.value).toBe('39'); expect(p.find((r) => r.label === 'Bits')!.value).toBe('127');
    expect(BigInt(p.find((r) => r.label === 'Next prime')!.value)).toBeGreaterThan(M(127));
    const c = rows(await run('prime-checker', { n: '10^40 + 1' }));
    expect(c[0].value).toBe('Not prime'); expect(c[1]).toMatchObject({ label: 'Prime factorisation', value: '17 × 5070721 × 5882353 × 19721061166646717498359681' });
  });
  it('gives partial factors when the time limit runs out', async () => {
    const r = primeJob((M(89) * M(107) * 9n).toString(), 200);
    expect(r.prime).toBe(false); expect(r.proven).toBe(false); expect(r.factors).toEqual([['3', 2]]); expect(r.unfactored).toEqual([(M(89) * M(107)).toString()]); expect(r.divisorCount).toBeUndefined();
    const out = rows(await run('prime-checker', { n: (M(89) * M(107) * 9n).toString(), budget: 1 }));
    expect(out[1].label).toBe('Factors found so far'); expect(out[1].value).toMatch(/^3² × \[\d{60}\]$/); expect(out[1].hint).toMatch(/not split within the time limit/);
  }, 20000);
  it('rejects input it cannot use', () => {
    expect(() => run('prime-checker', { n: '-7' })).toThrow(/zero or more/);
    expect(() => run('prime-checker', { n: 'seven' })).toThrow(/whole number/);
    expect(() => run('prime-checker', { n: '10^24000' })).toThrow(/20,000 digits|too many digits/);
  });
});

describe('factorial screen', () => {
  it('is exact with no small cap', async () => {
    const o = await run('factorial-calculator', { n: 25000 });
    const r = rows(o);
    expect(r[1]).toMatchObject({ label: 'Digits', value: '99,094' }); expect(r[2].value).toBe('6,249');
    if (o.kind === 'multi' && o.parts[1].output.kind === 'code') expect(o.parts[1].output.value.slice(0, 12)).toBe(factorial(25000).toString().slice(0, 12)); else throw new Error('expected the digits as code');
    const big = await run('factorial-calculator', { n: 60000 });
    expect(big.kind === 'multi' && big.parts[1].output.kind).toBe('files'); // 260,635 digits: offered as a file
    expect(rows(big)[1].value).toBe('260,635');
  }, 30000);
  it('matches the exact value in its estimate, and estimates beyond the exact range', () => {
    for (const n of [25, 1000, 20000]) {
      const exact = factorial(n).toString(), e = factorialEstimate(n);
      expect(e.digits).toBe(exact.length); expect(e.mantissa.replace('.', '').slice(0, 8)).toBe(exact.slice(0, 8));
      expect(e.zeros).toBe(exact.length - exact.replace(/0+$/, '').length);
    }
    expect(factorialJob(10)).toMatchObject({ digits: '3628800', zeros: 2, digitSum: 27 });
    const r = rows(run('factorial-calculator', { n: EXACT_FACTORIAL_MAX * 1000 }) as Output);
    expect(r[0].value).toMatch(/^≈ \d\.\d+ × 10\^8,565,705,522$/); expect(r[1].value).toBe('8,565,705,523'); expect(r[2].value).toBe('249,999,998');
    expect(() => run('factorial-calculator', { n: 2.5 })).toThrow(/whole number/); expect(() => run('factorial-calculator', { n: -1 })).toThrow(/whole number/);
  });
});

describe('background jobs', () => {
  it('run on the page when workers are missing, and can be cancelled', async () => {
    expect((await runNumberJob<{ digits: string }>({ op: 'factorial', n: 5 })).digits).toBe('120');
    const ac = new AbortController();
    const job = runNumberJob({ op: 'factorial', n: 5 }, ac.signal);
    ac.abort();
    await expect(job).rejects.toMatchObject({ name: 'AbortError' });
    const done = new AbortController(); done.abort();
    await expect(runNumberJob({ op: 'factorial', n: 5 }, done.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('stops a real worker when cancelled', async () => {
    let terminated = 0;
    class FakeWorker { onmessage: any; onerror: any; postMessage() { /* never answers */ } terminate() { terminated++; } }
    (globalThis as any).Worker = FakeWorker;
    try {
      const ac = new AbortController();
      const job = runNumberJob({ op: 'prime', n: '7', budgetMs: 1000 }, ac.signal);
      ac.abort();
      await expect(job).rejects.toMatchObject({ name: 'AbortError' });
      expect(terminated).toBe(1);
    } finally { delete (globalThis as any).Worker; }
  });
});
