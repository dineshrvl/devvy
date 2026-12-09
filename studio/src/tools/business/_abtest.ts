/**
 * A/B test arithmetic for conversion rates: sample size and duration before a test, and a two-proportion z-test after
 * it, with a check for sample ratio mismatch. Formulas follow the usual normal approximation (as in Evan Miller's
 * calculators and most testing tools).
 */

/** Standard normal cumulative distribution (Abramowitz and Stegun 26.2.17 via erf, error below 1e-7). */
export function normCdf(z: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/** Inverse of the standard normal distribution (Acklam's algorithm, relative error below 1.2e-9). */
export function normInv(p: number): number {
  if (!(p > 0 && p < 1)) throw new Error('The probability must be between 0 and 1.');
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (p < lo) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - lo) return -normInv(1 - p);
  const q = p - 0.5, r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

export interface SampleSizeInput { baseline: number; mde: number; relative?: boolean; alpha?: number; power?: number; twoSided?: boolean }
/**
 * Visitors needed in each variant to detect a change in conversion rate. `baseline` and an absolute `mde` are fractions
 * (0.05 for 5%); a relative `mde` is a fraction of the baseline (0.1 for a 10% lift).
 */
export function sampleSize(o: SampleSizeInput): { perVariant: number; p1: number; p2: number } {
  const p1 = o.baseline, p2 = o.relative === false ? p1 + o.mde : p1 * (1 + o.mde);
  if (!(p1 > 0 && p1 < 1)) throw new Error('The baseline conversion rate must be between 0% and 100%.');
  if (!(p2 > 0 && p2 < 1)) throw new Error('With this effect the expected rate is outside 0% to 100%. Use a smaller effect.');
  if (p2 === p1) throw new Error('The minimum detectable effect must not be zero.');
  const alpha = o.alpha ?? 0.05, power = o.power ?? 0.8;
  const za = normInv(1 - (o.twoSided === false ? alpha : alpha / 2)), zb = normInv(power);
  const pbar = (p1 + p2) / 2;
  const n = (za * Math.sqrt(2 * pbar * (1 - pbar)) + zb * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2))) ** 2 / (p2 - p1) ** 2;
  return { perVariant: Math.ceil(n), p1, p2 };
}

export interface SignificanceResult {
  rateA: number; rateB: number; lift: number; diff: number; z: number; pValue: number; significant: boolean;
  ciLow: number; ciHigh: number; srmPValue: number; confidence: number;
}
/** Two-proportion z-test of B against A (pooled), a confidence interval for B minus A, and a chi-square sample-ratio check against an even split. */
export function significance(visitorsA: number, convA: number, visitorsB: number, convB: number, confidence = 0.95, twoSided = true): SignificanceResult {
  if (!(visitorsA > 0 && visitorsB > 0)) throw new Error('Both variants need at least one visitor.');
  if (convA < 0 || convB < 0 || convA > visitorsA || convB > visitorsB) throw new Error('Conversions must be between 0 and the number of visitors.');
  const pa = convA / visitorsA, pb = convB / visitorsB;
  const pool = (convA + convB) / (visitorsA + visitorsB);
  const se = Math.sqrt(pool * (1 - pool) * (1 / visitorsA + 1 / visitorsB));
  const z = se > 0 ? (pb - pa) / se : 0;
  const pValue = twoSided ? 2 * (1 - normCdf(Math.abs(z))) : 1 - normCdf(z);
  const seDiff = Math.sqrt(pa * (1 - pa) / visitorsA + pb * (1 - pb) / visitorsB);
  const zc = normInv(1 - (1 - confidence) / 2);
  const expected = (visitorsA + visitorsB) / 2;
  const chi = (visitorsA - expected) ** 2 / expected + (visitorsB - expected) ** 2 / expected;
  // Chi-square with 1 degree of freedom: P(X > chi) = 2(1 - Φ(√chi)).
  const srmPValue = 2 * (1 - normCdf(Math.sqrt(chi)));
  return { rateA: pa, rateB: pb, lift: pa > 0 ? (pb - pa) / pa : NaN, diff: pb - pa, z, pValue: Math.min(1, Math.max(0, pValue)), significant: pValue < 1 - confidence,
    ciLow: pb - pa - zc * seDiff, ciHigh: pb - pa + zc * seDiff, srmPValue, confidence };
}
