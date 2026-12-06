import { defineTool, Idle, type KvRow, type Output } from '~/core/types';
import { kv, need, sig } from './_util';
import { EXACT_FACTORIAL_MAX, factorialJob, parseBigExpr, primeJob, type FactorialResult, type PrimeResult } from './_numberJobs';
import { runNumberJob } from './_numberRun';
import {
  absBig, amountToWords, CURRENCIES, factorialEstimate, fracDecimal, fracOp, fracText, fromRoman, gcdBig, lcmBig, mixedText,
  numberToWords, parseBig, parseFraction, splitDecimal, toOrdinalWords, toRoman, type WordSystem,
} from './_number';

/** A result for display. A value past the largest number a double can hold (about 1.8e308) is named as such, never shown as "Infinity". */
export function finiteText(v: number, digits = 12): string {
  if (isNaN(v)) return 'Not a real number';
  if (!isFinite(v)) return v > 0 ? 'Too large to display' : 'Too large to display (negative)';
  return sig(v, digits);
}

export interface Quadratic { kind: 'two-real' | 'one-real' | 'complex' | 'linear'; discriminant: number; roots: string[]; vertex?: [number, number] }

/** Roots of ax^2 + bx + c = 0. Complex roots are written as "p + qi". */
export function solveQuadratic(a: number, b: number, c: number): Quadratic {
  if (a === 0) {
    if (b === 0) throw new Error(c === 0 ? 'Every x is a solution, because all three values are zero.' : 'There is no solution: with a and b both zero the equation has no x in it.');
    return { kind: 'linear', discriminant: NaN, roots: [sig(-c / b)] };
  }
  const d = b * b - 4 * a * c, vertex: [number, number] = [-b / (2 * a), c - (b * b) / (4 * a)];
  if (d > 0) {
    // Avoid cancellation by computing the larger-magnitude root first.
    const q = -0.5 * (b + Math.sign(b || 1) * Math.sqrt(d));
    const r = [q / a, c / q].sort((x, y) => x - y);
    return { kind: 'two-real', discriminant: d, roots: r.map((x) => sig(x === 0 ? 0 : x)), vertex };
  }
  if (d === 0) return { kind: 'one-real', discriminant: 0, roots: [sig(-b / (2 * a) || 0)], vertex };
  const re = -b / (2 * a) || 0, im = Math.abs(Math.sqrt(-d) / (2 * a));
  const imText = im === 1 ? '' : sig(im);
  return { kind: 'complex', discriminant: d, roots: [`${re === 0 ? '' : `${sig(re)} + `}${imText}i`, `${re === 0 ? '-' : `${sig(re)} - `}${imText}i`], vertex };
}

/** Whole numbers from free text, separated by commas, spaces or new lines. */
export function parseBigList(src: string): bigint[] {
  const parts = String(src ?? '').split(/[\s,;]+/).filter(Boolean);
  if (!parts.length) throw new Idle('Enter whole numbers');
  return parts.map((p) => parseBig(p, 'Each value'));
}

/** Truncated, floored and Euclidean division of a by b. */
export function divisions(a: number, b: number) {
  if (b === 0) throw new Error('You cannot divide by zero.');
  const qt = Math.trunc(a / b), rt = a - qt * b;
  const qf = Math.floor(a / b), rf = a - qf * b;
  const re = rt < 0 ? rt + Math.abs(b) : rt, qe = (a - re) / b;
  const clean = (n: number) => Number(n.toPrecision(12));
  return { truncated: { q: qt, r: clean(rt) }, floored: { q: qf, r: clean(rf) }, euclidean: { q: clean(qe), r: clean(re) } };
}

const superscript = (n: number) => String(n).replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)]);
const cased = (s: string, style: string) => style === 'upper' ? s.toUpperCase() : style === 'title' ? s.replace(/(^|[\s-])([a-z])/g, (_, p, c) => p + c.toUpperCase()).replace(/\bAnd\b/g, 'and')
  : style === 'sentence' ? s[0].toUpperCase() + s.slice(1) : s;
const CASES = [{ value: 'sentence', label: 'Sentence case' }, { value: 'lower', label: 'lower case' }, { value: 'title', label: 'Title Case' }, { value: 'upper', label: 'UPPER CASE' }];
const SYSTEMS = [{ value: 'intl', label: 'Million, billion' }, { value: 'indian', label: 'Lakh, crore' }];

const big = (s: string) => (s.length > 60 ? `${s.slice(0, 24)}…${s.slice(-24)} (${s.length.toLocaleString('en-US')} digits)` : s);
/** The result rows for a prime check. */
export function primeOutput(r: PrimeResult): Output {
  const n = BigInt(r.n);
  const done = r.unfactored.length === 0;
  const verdict = r.prime ? (r.proven ? 'Prime' : 'Prime (almost certainly)') : n < 2n ? 'Neither prime nor composite' : 'Not prime';
  const smallest = r.factors[0]?.[0] ?? null;
  const rows: KvRow[] = [{ label: big(r.n), value: verdict,
    hint: r.prime ? (r.proven ? 'Divisible only by 1 and itself. Proven by a deterministic Miller-Rabin test.' : 'Passed Miller-Rabin with thirteen bases and a strong Lucas test (Baillie-PSW). No composite number is known to pass both.')
      : n >= 2n ? (smallest ? `Smallest factor found: ${smallest}` : 'It fails the Miller-Rabin test, so it has factors, but none was found in the time allowed') : undefined }];
  if (n >= 2n) {
    const term = ([p, e]: [string, number]) => (e > 1 ? `${p}${superscript(e)}` : p);
    const pieces = [...r.factors.map(term), ...r.unfactored.map((c) => `[${c}]`)];
    rows.push({ label: done ? 'Prime factorisation' : 'Factors found so far', value: pieces.join(' × '),
      hint: done ? undefined : `The part in brackets (${r.unfactored.map((c) => `${c.length} digits`).join(', ')}) is not prime but was not split within the time limit. Raise the limit to keep trying; factors above about 30 digits are out of reach in a browser.` });
    if (done) {
      rows.push({ label: 'Prime factors', value: r.factors.map(([p]) => p).join(', ') }, { label: 'Number of divisors', value: r.divisorCount! },
        { label: 'Sum of divisors', value: big(r.divisorSum!), hint: r.perfect ? 'A perfect number' : undefined });
      if (r.divisors) rows.push({ label: 'All divisors', value: r.divisors.join(', ') });
    }
  }
  if (r.next !== undefined) rows.push({ label: 'Previous prime', value: r.prev ?? 'None' }, { label: 'Next prime', value: r.next });
  else rows.push({ label: 'Neighbouring primes', value: 'Not searched', hint: 'Skipped for numbers above 300 digits, where each candidate takes a long time to test' });
  rows.push({ label: 'Digits', value: r.n.length.toLocaleString('en-US') }, { label: 'Bits', value: n.toString(2).length.toLocaleString('en-US') });
  if (r.ms >= 100) rows.push({ label: 'Time taken', value: `${(r.ms / 1000).toFixed(1)} s` });
  const out = kv(rows);
  return r.n.length > 60 ? { kind: 'multi', parts: [{ title: 'Summary', output: out }, { title: 'Number', output: { kind: 'code', value: r.n } },
    { title: 'Factors', output: { kind: 'code', value: [...r.factors.map(([p, e]) => (e > 1 ? `${p} ^ ${e}` : p)), ...r.unfactored.map((c) => `${c}  (composite, not split)`)].join('\n') || r.n } }] } : out;
}

function factorialOutput(n: number, r: FactorialResult): Output {
  const s = r.digits;
  const grouped = s.length <= 60 ? s.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : `${s[0]}.${s.slice(1, 12)}e+${s.length - 1}`;
  const summary = kv([{ label: `${n}!`, value: grouped, hint: s.length > 60 ? 'Rounded. Open "All digits" for the exact value.' : undefined }, { label: 'Digits', value: s.length.toLocaleString('en-US') },
    { label: 'Trailing zeros', value: r.zeros.toLocaleString('en-US') }, { label: 'Scientific form', value: s.length <= 11 ? s : `${s[0]}.${s.slice(1, 10)}e+${s.length - 1}` }, { label: 'Sum of digits', value: r.digitSum.toLocaleString('en-US') },
    ...(r.ms >= 100 ? [{ label: 'Time taken', value: `${(r.ms / 1000).toFixed(1)} s` }] : [])]);
  // Very long results are offered as a file: an editor with millions of digits on one line would stall the page.
  const all: Output = s.length > 200_000 ? { kind: 'files', files: [{ blob: new Blob([s], { type: 'text/plain' }), filename: `${n}-factorial.txt` }] } : { kind: 'code', value: s, filename: `${n}-factorial.txt` };
  return { kind: 'multi', parts: [{ title: 'Summary', output: summary }, { title: 'All digits', output: all }] };
}

export default defineTool({
  id: 'maths-tools', name: 'Maths', category: 'utilities', icon: 'Sigma',
  description: 'Whole-number tools, powers and logs, equations, fractions, Roman numerals and numbers in words.',
  keywords: ['math', 'number', 'arithmetic', 'algebra'],
  modes: [
    { id: 'gcd-lcm', name: 'GCD and LCM',
      help: {
        summary: 'Finds the GCD (greatest common divisor, also called HCF: the largest whole number that divides every number in the list) and the LCM (least common multiple: the smallest number they all divide into). Use them to simplify fractions or find when repeating events line up. The GCD is found by Euclid\'s method of repeated remainders, and LCM = a × b ÷ GCD.',
        example: { input: '84, 126, 210', output: 'GCD 42\nLCM 1260' },
        notes: [
          'Enter at least two whole numbers. They can be of any length; the arithmetic is exact.',
          'Decimals and fractions are not accepted.',
        ],
      },
      description: 'Greatest common divisor and least common multiple of two or more whole numbers.', keywords: ['hcf', 'greatest common factor', 'least common multiple'],
      options: [{ id: 'values', label: 'Whole numbers', kind: 'text', default: '84, 126, 210', help: 'Separate with commas or spaces. Any size is fine.' }],
      run: ({ opt }) => {
        const list = parseBigList(opt.values);
        if (list.length < 2) throw new Idle('Enter at least two numbers');
        const g = list.reduce(gcdBig), l = list.reduce(lcmBig);
        return kv([{ label: 'GCD', value: g.toString(), hint: 'Greatest common divisor' }, { label: 'LCM', value: l.toString(), hint: 'Least common multiple' },
          { label: 'Coprime', value: g === 1n ? 'Yes, they share no factor above 1' : 'No' },
          ...(g > 1n ? [{ label: 'Divided by the GCD', value: list.map((n) => (n / g).toString()).join(', ') }] : []),
          ...(l !== 0n ? [{ label: 'LCM divided by each', value: list.map((n) => (l / absBig(n)).toString()).join(', ') }] : [])]);
      } },

    { id: 'prime-checker', name: 'Prime check',
      help: {
        summary: 'Tells you whether a whole number is prime (divisible only by 1 and itself) and, if it is not, breaks it into its prime factors. It also lists the divisors and the nearest primes on either side.',
        steps: [
          'Type the number. You can also write it as a sum of powers, such as 2^127 - 1.',
          'For a large number, wait for the result or press Stop. Raise the time limit if the factors were not all found.',
        ],
        example: { input: '600851475143', output: 'Not prime\nPrime factorisation 71 × 839 × 1471 × 6857' },
        notes: [
          'Expressions may use ^ (power), *, +, -, ! (factorial) and brackets.',
          'For numbers up to about 24 digits the answer is a proof. Above that the verdict reads "Prime (almost certainly)": the number passed tests that no non-prime is known to pass.',
          'Knowing that a number is not prime is quick; finding its factors can be very slow. When the time limit runs out, the part still unsplit is shown in square brackets. Factors longer than about 30 digits are out of reach.',
          'Numbers above 20 digits are worked out in the background so the page stays usable. The limit is 20,000 digits, and the neighbouring primes are skipped above 300 digits.',
          'All divisors are listed only when there are 200 or fewer. 0 and 1 are neither prime nor composite.',
        ],
      },
      description: 'Whether a whole number of any size is prime, with its prime factors, divisors and neighbouring primes. Large numbers are worked out in the background and can be cancelled.',
      keywords: ['prime factorisation', 'factorization', 'factors', 'divisors', 'miller-rabin', 'pollard rho', 'elliptic curve', 'big number', 'mersenne'],
      options: [{ id: 'n', label: 'Whole number', kind: 'text', default: '600851475143', help: 'Any number of digits. You can also write powers and sums, such as 2^127 - 1 or 10^40 + 1.' },
        { id: 'budget', label: 'Time limit for factoring', kind: 'number', default: 20, min: 1, max: 600, step: 1, unit: 's', help: 'Finding the factors of a large number can take very long. When the time runs out you get the factors found so far.' }],
      run: ({ opt, signal }) => {
        if (!String(opt.n ?? '').trim()) throw new Idle('Enter a whole number');
        const n = parseBigExpr(opt.n, 'The number');
        if (n < 0n) throw new Error('Enter a number that is zero or more.');
        const digits = n.toString().length;
        if (digits > 20000) throw new Error('This number has more than 20,000 digits. Testing it would take hours in a browser.');
        const budget = Math.max(1, Math.min(600, Number(opt.budget) || 20)) * 1000;
        // Up to 20 digits is instant; larger numbers go to a background worker so the page stays usable.
        if (digits <= 20) return primeOutput(primeJob(n.toString(), budget));
        return runNumberJob<PrimeResult>({ op: 'prime', n: n.toString(), budgetMs: budget }, signal).then(primeOutput);
      } },

    { id: 'factorial-calculator', name: 'Factorial',
      help: {
        summary: 'Works out n! (n factorial), the product of every whole number from 1 to n, for example 5! = 1 × 2 × 3 × 4 × 5 = 120. Factorials count the ways to arrange n things in order.',
        example: { input: 'n = 25', output: '25! = 15,511,210,043,330,985,984,000,000\nDigits 26\nTrailing zeros 6' },
        notes: [
          'Every digit is given for n up to 1,000,000. Large values take a while and run in the background; press Stop to cancel.',
          'When the result has more than 60 digits the Summary shows it rounded. Open "All digits" for the exact value; above 200,000 digits it is offered as a text file.',
          'Above 1,000,000 you get an estimate (leading digits and the power of ten), the number of digits and the exact count of trailing zeros.',
          'n must be a whole number that is zero or more. 0! is 1.',
        ],
      },
      description: 'Exact n! with every digit for n up to one million, worked out in the background for large n, and digit count, leading digits and trailing zeros for any larger n.', keywords: ['n!', 'permutations', 'stirling', 'big factorial'],
      options: [{ id: 'n', label: 'n', kind: 'number', default: 25, min: 0, step: 1 }],
      run: ({ opt, signal }) => {
        const n = need(opt, 'n', 'n');
        if (!Number.isInteger(n) || n < 0) throw new Error('n must be a whole number that is zero or more.');
        if (n > Number.MAX_SAFE_INTEGER) throw new Error('n is too large to be held exactly. Enter a whole number below 9,007,199,254,740,992.');
        if (n > EXACT_FACTORIAL_MAX) {
          const e = factorialEstimate(n);
          return kv([{ label: `${n.toLocaleString('en-US')}!`, value: `≈ ${e.mantissa} × 10^${e.exponent.toLocaleString('en-US')}`, hint: `An estimate from Stirling's series. Every digit is given for n up to ${EXACT_FACTORIAL_MAX.toLocaleString('en-US')}; beyond that the number has too many digits to hold.` },
            { label: 'Digits', value: e.digits.toLocaleString('en-US'), hint: n > 1e12 ? 'May be off by a few in the last places at this size' : undefined }, { label: 'Trailing zeros', value: e.zeros.toLocaleString('en-US'), hint: 'Exact' }]);
        }
        if (n <= 3000) return factorialOutput(n, factorialJob(n));
        return runNumberJob<FactorialResult>({ op: 'factorial', n }, signal).then((r) => factorialOutput(n, r));
      } },

    { id: 'exponent-calculator', name: 'Powers and roots',
      help: {
        summary: 'Raises a number to a power and, from the same two inputs, takes the root of that degree. With base 2 and exponent 10 it gives 2 to the power 10 and the 10th root of 2. The square root and cube root of the base are always shown too.',
        example: { input: 'Base 2, exponent 10', output: '2 to the power 10: 1,024\nRoot of degree 10 of 2: 1.07177346254' },
        notes: [
          'Decimal and negative exponents work: 0.5 is a square root and −1 is one divided by the base.',
          'A negative base with a fractional exponent has no real answer and shows "Not a real number". Odd roots of negative numbers do work, for example the cube root of −8 is −2.',
          'Results carry about 15 significant digits. When base and exponent are whole numbers and the result is longer than that, the exact value is added on its own row.',
          'Results beyond about 1.8 × 10^308, the largest number the calculator can hold, read "Too large to display". Zero raised to a negative power is a division by zero and reads "Not defined".',
        ],
      },
      description: 'Raise a number to a power and take its nth root.', keywords: ['power', 'exponent', 'square root', 'cube root', 'nth root'],
      options: [{ id: 'base', label: 'Base', kind: 'number', default: 2 }, { id: 'exp', label: 'Exponent / root degree', kind: 'number', default: 10, help: 'Used twice: as the power to raise the base to, and as the degree of the root (2 for a square root, 3 for a cube root).' }],
      run: ({ opt }) => {
        const b = need(opt, 'base', 'the base'), e = need(opt, 'exp', 'the exponent');
        const p = Math.pow(b, e);
        const real = (v: number) => (b === 0 && !isFinite(v) && !isNaN(v) ? 'Not defined (division by zero)' : finiteText(v, 12));
        let exact: string | undefined;
        if (Number.isInteger(b) && Number.isInteger(e) && e >= 0 && Math.abs(b) <= Number.MAX_SAFE_INTEGER && e * Math.log10(Math.abs(b) || 1) < 5000) {
          const v = BigInt(b) ** BigInt(e);
          if (v.toString().length > 15) exact = v.toString();
        }
        const oddRoot = Number.isInteger(e) && Math.abs(e) % 2 === 1;
        const root = e === 0 ? NaN : b < 0 && oddRoot ? -Math.pow(-b, 1 / e) : Math.pow(b, 1 / e);
        return kv([{ label: `${sig(b)} to the power ${sig(e)}`, value: real(p) }, ...(exact ? [{ label: 'Exact value', value: exact }] : []),
          { label: 'Scientific form', value: isFinite(p) ? p.toExponential(10).replace(/\.?0+e/, 'e') : real(p) },
          { label: `Root of degree ${sig(e)} of ${sig(b)}`, value: e === 0 ? 'Not defined for degree 0' : real(root) },
          { label: 'Square root of the base', value: real(Math.sqrt(b)) }, { label: 'Cube root of the base', value: real(Math.cbrt(b)) },
          { label: 'Reciprocal of the power', value: p === 0 ? 'Not defined' : real(1 / p) }]);
      } },

    { id: 'logarithm-calculator', name: 'Logarithm',
      help: {
        summary: 'Finds the logarithm of a number: the power the base must be raised to in order to give that number. Log base 10 of 1000 is 3 because 10³ = 1000. For any base, log = ln(number) ÷ ln(base).',
        example: { input: 'Number 10, base 10', output: 'Log base 10 of 10: 1\nNatural log (ln): 2.30258509299\nLog base 2: 3.32192809489\n10 to the power 10: 10,000,000,000' },
        notes: [
          'The number must be greater than zero. The base must be greater than zero and not 1.',
          'ln is the logarithm in base e (about 2.71828).',
          'The last row is the reverse operation (the antilog), the base raised to the power of your number: 10 to the power 3 is 1,000. It grows very quickly, and reads "Too large to display" once the result passes about 1.8 × 10^308, the largest number the calculator can hold. That happens for 10 to the power 309.',
        ],
      },
      description: 'Logarithm of a number in any base, alongside the common bases.', keywords: ['log', 'ln', 'natural log', 'log10', 'log2'],
      options: [{ id: 'x', label: 'Number', kind: 'number', default: 10 },
        { id: 'base', label: 'Base', kind: 'select', default: '10', choices: [{ value: '10', label: '10' }, { value: 'e', label: 'e' }, { value: '2', label: '2' }, { value: 'custom', label: 'Other' }] },
        { id: 'custom', label: 'Other base', kind: 'number', default: 5, showIf: (o) => o.base === 'custom' }],
      run: ({ opt }) => {
        const x = need(opt, 'x', 'the number');
        if (x <= 0) throw new Error('A logarithm needs a number greater than zero.');
        const base = opt.base === 'e' ? Math.E : opt.base === 'custom' ? need(opt, 'custom', 'the base') : Number(opt.base);
        if (base <= 0 || base === 1) throw new Error('The base must be greater than zero and not equal to 1.');
        const clean = (v: number) => sig(Number(v.toPrecision(13)), 12);
        return kv([{ label: `Log base ${opt.base === 'e' ? 'e' : sig(base)} of ${sig(x)}`, value: clean(Math.log(x) / Math.log(base)) },
          { label: 'Natural log (ln)', value: clean(Math.log(x)) }, { label: 'Log base 10', value: clean(Math.log10(x)) }, { label: 'Log base 2', value: clean(Math.log2(x)) },
          { label: `${opt.base === 'e' ? 'e' : sig(base)} to the power ${sig(x)}`, value: finiteText(Math.pow(base, x), 12), hint: 'Inverse (antilog)' }]);
      } },

    { id: 'modulo-calculator', name: 'Modulo',
      help: {
        summary: 'Gives the remainder after dividing one number by another, the operation written "mod" or %. For positive numbers there is one answer; for negative numbers programming languages disagree, so all three conventions are shown.',
        example: { input: 'Dividend -17, divisor 5', output: '-17 mod 5: 3 (floored, as in Python)\nRemainder (truncated): -2 (as in C, Java, JavaScript)\nEuclidean remainder: 3' },
        notes: [
          'Floored: the result takes the sign of the divisor. Truncated: it takes the sign of the dividend. Euclidean: it is never negative.',
          'The Check row confirms the answer: quotient × divisor + remainder = dividend.',
          'The divisor cannot be zero. Decimals are accepted. Whole numbers beyond about 9 quadrillion lose exactness.',
        ],
      },
      description: 'Remainder and quotient under the three common conventions, which differ for negative numbers.', keywords: ['remainder', 'mod', 'quotient', 'division'],
      options: [{ id: 'a', label: 'Dividend (a)', kind: 'number', default: -17 }, { id: 'b', label: 'Divisor (n)', kind: 'number', default: 5 }],
      run: ({ opt }) => {
        const a = need(opt, 'a', 'the dividend'), b = need(opt, 'b', 'the divisor');
        const d = divisions(a, b);
        return kv([{ label: `${sig(a)} mod ${sig(b)}`, value: sig(d.floored.r), hint: 'Floored: the result takes the sign of the divisor (Python, Ruby, maths texts)' },
          { label: 'Remainder (truncated)', value: sig(d.truncated.r), hint: 'Takes the sign of the dividend: the % operator in C, Java, JavaScript' },
          { label: 'Euclidean remainder', value: sig(d.euclidean.r), hint: 'Never negative' },
          { label: 'Quotient (floored)', value: sig(d.floored.q) }, { label: 'Quotient (truncated)', value: sig(d.truncated.q) },
          { label: 'Exact division', value: sig(a / b, 12) }, { label: 'Divides evenly', value: d.truncated.r === 0 ? 'Yes' : 'No' },
          { label: 'Check', value: `${sig(d.floored.q)} × ${sig(b)} + ${sig(d.floored.r)} = ${sig(a)}` }]);
      } },

    { id: 'quadratic-solver', name: 'Quadratic equation',
      help: {
        summary: 'Solves a quadratic equation ax² + bx + c = 0 for x using the quadratic formula, x = (−b ± √(b² − 4ac)) ÷ 2a. It also gives the discriminant, the vertex of the parabola and its axis of symmetry.',
        steps: [
          'Rearrange your equation so that one side is zero.',
          'Enter the numbers in front of x² (a), in front of x (b), and the constant (c). Use a minus sign for negative terms.',
        ],
        example: { input: 'a = 1, b = -3, c = -10 (x² − 3x − 10 = 0)', output: 'x = -2 and 5\nDiscriminant 49\nVertex (1.5, -12.25)' },
        notes: [
          'The discriminant b² − 4ac decides the kind of answer: positive gives two real roots, zero gives one repeated root, negative gives two complex roots written as p + qi.',
          'With a = 0 the equation is a straight line and has one solution, x = −c ÷ b.',
        ],
      },
      description: 'Solve ax² + bx + c = 0, including complex roots.', keywords: ['roots', 'discriminant', 'parabola', 'equation solver'],
      options: [{ id: 'a', label: 'a', kind: 'number', default: 1 }, { id: 'b', label: 'b', kind: 'number', default: -3 }, { id: 'c', label: 'c', kind: 'number', default: -10 }],
      run: ({ opt }) => {
        const a = need(opt, 'a', 'a'), b = need(opt, 'b', 'b'), c = need(opt, 'c', 'c');
        const q = solveQuadratic(a, b, c);
        const term = (v: number, s: string, first = false) => v === 0 ? '' : `${v < 0 ? (first ? '-' : ' - ') : first ? '' : ' + '}${Math.abs(v) === 1 && s ? '' : sig(Math.abs(v))}${s}`;
        const eq = `${[term(a, 'x²', true), term(b, 'x', a === 0), term(c, '', a === 0 && b === 0)].join('') || '0'} = 0`;
        if (q.kind === 'linear') return kv([{ label: 'x', value: q.roots[0], hint: 'With a = 0 this is a straight-line equation' }, { label: 'Equation', value: eq }]);
        return kv([{ label: q.kind === 'one-real' ? 'x (repeated root)' : 'x', value: q.roots.join('  and  '), hint: { 'two-real': 'Two real roots', 'one-real': 'One real root', complex: 'Two complex roots' }[q.kind] },
          ...(q.roots.length > 1 ? q.roots.map((r, i) => ({ label: `x${i + 1}`, value: r })) : []),
          { label: 'Equation', value: eq }, { label: 'Discriminant', value: sig(q.discriminant), hint: 'b² - 4ac' },
          { label: 'Vertex', value: `(${sig(q.vertex![0])}, ${sig(q.vertex![1])})`, hint: a > 0 ? 'Lowest point' : 'Highest point' },
          { label: 'Axis of symmetry', value: `x = ${sig(q.vertex![0])}` }, { label: 'Sum of roots', value: sig(-b / a || 0) }, { label: 'Product of roots', value: sig(c / a || 0) }]);
      } },

    { id: 'fraction-calculator', name: 'Fractions',
      help: {
        summary: 'Adds, subtracts, multiplies or divides two fractions and gives the answer in lowest terms, as a mixed number and as a decimal. Leave the second fraction empty to simplify one fraction.',
        example: { input: '1 1/2 + 2/3', output: '13/6\nMixed number 2 1/6\nDecimal 2.1(6)', note: 'Digits in brackets repeat for ever: 2.1666…' },
        notes: [
          'Write a fraction as 3/4, a mixed number with a space as 1 1/2, a whole number as 5, or a decimal as 0.75.',
          'The arithmetic is exact, with no rounding. Only the Percent row is rounded.',
          'The decimal is given to 30 places. A repeating part is put in brackets when it is found within them; otherwise it ends with "...".',
        ],
      },
      description: 'Add, subtract, multiply and divide fractions, with the answer in lowest terms.', keywords: ['simplify fraction', 'mixed number', 'lowest terms'],
      options: [{ id: 'a', label: 'First fraction', kind: 'text', default: '1 1/2', placeholder: '3/4, 1 1/2 or 0.75' },
        { id: 'op', label: 'Operation', kind: 'select', default: 'add', choices: [{ value: 'add', label: 'Add (+)' }, { value: 'sub', label: 'Subtract (-)' }, { value: 'mul', label: 'Multiply (×)' }, { value: 'div', label: 'Divide (÷)' }] },
        { id: 'b', label: 'Second fraction', kind: 'text', default: '2/3', placeholder: '3/4, 1 1/2 or 0.75' }],
      run: ({ opt }) => {
        if (!String(opt.a ?? '').trim()) throw new Idle('Enter a fraction');
        const a = parseFraction(opt.a);
        if (!String(opt.b ?? '').trim()) return kv([{ label: 'In lowest terms', value: fracText(a) }, { label: 'Mixed number', value: mixedText(a) }, { label: 'Decimal', value: fracDecimal(a) }]);
        const b = parseFraction(opt.b), r = fracOp(a, opt.op, b);
        const sym = { add: '+', sub: '-', mul: '×', div: '÷' }[opt.op as string];
        const common = lcmBig(a.d, b.d);
        return kv([{ label: `${fracText(a)} ${sym} ${fracText(b)}`, value: fracText(r) }, { label: 'Mixed number', value: mixedText(r) }, { label: 'Decimal', value: fracDecimal(r), hint: r.d !== 1n && /\(/.test(fracDecimal(r)) ? 'Digits in brackets repeat' : undefined },
          { label: 'Percent', value: `${sig((Number(r.n) / Number(r.d)) * 100)} %` },
          { label: 'With a common denominator', value: `${(a.n * (common / a.d)).toString()}/${common} and ${(b.n * (common / b.d)).toString()}/${common}` },
          { label: 'Larger of the two', value: a.n * b.d === b.n * a.d ? 'They are equal' : a.n * b.d > b.n * a.d ? fracText(a) : fracText(b) }]);
      } },

    { id: 'roman-numerals', name: 'Roman numerals',
      help: {
        summary: 'Converts a number to a Roman numeral or a Roman numeral to a number. It detects the direction from what you type.',
        example: { input: '2026', output: 'MMXXVI\nBuilt from: M = 1000, M = 1000, X = 10, X = 10, V = 5, I = 1' },
        notes: [
          'Covers whole numbers from 1 to 3999. The Romans had no zero, and larger numbers need symbols that cannot be typed.',
          'Only the standard form is accepted. IIII is rejected, with IV offered as the likely meaning.',
          'Lower-case letters are fine. Separate several values with spaces or commas to convert them all at once.',
        ],
      },
      description: 'Convert between numbers and Roman numerals, in either direction.', keywords: ['roman to number', 'mmxxiv'],
      options: [{ id: 'v', label: 'Number or Roman numeral', kind: 'text', default: '2026', placeholder: '1994 or MCMXCIV', help: 'Whole numbers from 1 to 3999. Several values can be separated by spaces.' }],
      run: ({ opt }) => {
        const parts = String(opt.v ?? '').trim().split(/[\s,]+/).filter(Boolean);
        if (!parts.length) throw new Idle('Enter a number or a Roman numeral');
        const conv = (p: string) => (/^\d+$/.test(p) ? toRoman(Number(p)) : String(fromRoman(p)));
        if (parts.length === 1) {
          const out = conv(parts[0]), n = /^\d+$/.test(parts[0]) ? Number(parts[0]) : Number(out), r = toRoman(n);
          const pieces = (r.match(/CM|CD|XC|XL|IX|IV|[MDCLXVI]/g) ?? []).map((s) => `${s} = ${fromRoman(s)}`);
          return kv([{ label: /^\d+$/.test(parts[0]) ? 'Roman numeral' : 'Number', value: out }, { label: 'Number', value: String(n) }, { label: 'Roman numeral', value: r }, { label: 'Built from', value: pieces.join(', ') }]);
        }
        return kv(parts.map((p) => ({ label: p, value: conv(p) })), false);
      } },

    { id: 'number-to-words', name: 'Number to words',
      help: {
        summary: 'Spells out a number in English words, including decimals and negative numbers, and gives the ordinal form (first, second, twenty-third) for whole numbers.',
        example: { input: '1234567.89', output: 'One million two hundred thirty-four thousand five hundred sixty-seven point eight nine' },
        notes: [
          'Digits after the decimal point are read one at a time.',
          'Grouping commas, spaces and underscores in the input are ignored. Exponent forms such as 1e6 are not accepted.',
          'With million and billion naming, the limit is 66 digits. Billion means a thousand million.',
          'The result always shows the other naming system as well, so you can compare lakh and crore with million and billion.',
        ],
      },
      description: 'Spell out a number in English words, with decimals and ordinals.', keywords: ['spell number', 'words', 'ordinal', 'lakh', 'crore'],
      options: [{ id: 'n', label: 'Number', kind: 'text', default: '1234567.89' },
        { id: 'system', label: 'Naming', kind: 'select', default: 'intl', choices: SYSTEMS, help: 'Lakh (100,000) and crore (10,000,000) are the names used in India and its neighbours.' },
        { id: 'case', label: 'Letter case', kind: 'select', default: 'sentence', choices: CASES },
        { id: 'and', label: 'Use "and" after hundreds', kind: 'toggle', help: 'British style: one hundred and five.' }],
      run: ({ opt }) => {
        if (!String(opt.n ?? '').trim()) throw new Idle('Enter a number');
        const sys = opt.system as WordSystem, words = numberToWords(opt.n, sys, !!opt.and);
        const { int, frac, neg } = splitDecimal(opt.n);
        const rows = [{ label: 'In words', value: cased(words, opt.case) }];
        if (!frac && !neg) rows.push({ label: 'Ordinal', value: cased(toOrdinalWords(words), opt.case) },
          { label: 'Ordinal in digits', value: `${int}${['th', 'st', 'nd', 'rd'][Number(int % 100n) > 10 && Number(int % 100n) < 14 ? 0 : Math.min(Number(int % 10n), 4) % 4]}` });
        const other: WordSystem = sys === 'intl' ? 'indian' : 'intl';
        rows.push({ label: other === 'indian' ? 'With lakh and crore' : 'With million and billion', value: cased(numberToWords(opt.n, other, !!opt.and), opt.case) },
          { label: 'Digits grouped', value: `${neg ? '-' : ''}${sys === 'indian' ? groupIndian(int.toString()) : int.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${frac ? `.${frac}` : ''}` });
        return kv(rows);
      } },

    { id: 'amount-in-words', name: 'Amount in words',
      help: {
        summary: 'Writes a money amount in words with its currency, the way it is written on cheques, invoices and contracts so the figure cannot be altered.',
        example: { input: '125430.75, currency USD', output: 'One Hundred Twenty-Five Thousand Four Hundred Thirty Dollars and Seventy-Five Cents Only' },
        notes: [
          'The amount is rounded to the currency\'s smallest unit first: two decimals for most, none for yen, three for Kuwaiti dinar.',
          '"Usual for the currency" uses lakh and crore for rupees and million and billion for the rest.',
          'The words are English only, whatever the currency.',
        ],
      },
      description: 'Write a money amount in words for cheques, invoices and contracts.', keywords: ['cheque', 'check writing', 'currency words', 'rupees in words', 'lakh', 'crore'],
      options: [{ id: 'amount', label: 'Amount', kind: 'text', default: '125430.75' },
        { id: 'currency', label: 'Currency', kind: 'select', default: 'USD', choices: CURRENCIES.map((c) => ({ value: c.code, label: `${c.code} (${c.major[1]})` })) },
        { id: 'system', label: 'Naming', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Usual for the currency' }, ...SYSTEMS] },
        { id: 'case', label: 'Letter case', kind: 'select', default: 'title', choices: CASES },
        { id: 'only', label: 'End with "only"', kind: 'toggle', default: true, help: 'Common on cheques so nothing can be added after the amount.' },
        { id: 'and', label: 'Use "and" after hundreds', kind: 'toggle', help: 'British style: one hundred and five.' }],
      run: ({ opt }) => {
        if (!String(opt.amount ?? '').trim()) throw new Idle('Enter an amount');
        const cur = CURRENCIES.find((c) => c.code === opt.currency) ?? CURRENCIES[0];
        const sys: WordSystem = opt.system === 'auto' ? cur.system ?? 'intl' : opt.system;
        const words = amountToWords(opt.amount, cur, sys, !!opt.and) + (opt.only ? ' only' : '');
        const { int, frac, neg } = splitDecimal(opt.amount);
        const num = Number(`${int}.${frac || '0'}`);
        const [whole, cents] = num < 1e21 ? num.toFixed(cur.decimals).split('.') : [int.toString(), ''];
        const figures = `${sys === 'indian' ? groupIndian(whole) : whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${cents ? `.${cents}` : ''}`;
        return kv([{ label: 'In words', value: cased(words, opt.case) },
          { label: 'In figures', value: `${neg ? '-' : ''}${cur.code} ${figures}`, hint: num > Number.MAX_SAFE_INTEGER ? 'Rounded for display; the words above are exact' : undefined },
          { label: 'Upper case', value: words.toUpperCase() }]);
      } },
  ],
});

/** 12345678 -> 1,23,45,678 */
export function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  return `${digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${digits.slice(-3)}`;
}
