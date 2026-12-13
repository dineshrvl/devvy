/** Statistics for repeated measurements: the app's (min, avg, median, p95, max, std dev, jitter) plus p99 and loss. */
import { percentile, statsOf, type Stats } from '../../../studio/src/tools/network/_curlTiming';

export interface FullStats extends Stats { p99: number; samples: number[]; failed: number; lossPct: number }

/** `samples` in the order taken; null is a failed attempt (counted as loss). */
export function fullStats(samples: (number | null)[]): FullStats {
  const ok = samples.filter((x): x is number => x !== null && isFinite(x));
  const s = statsOf(ok);
  const sorted = [...ok].sort((a, b) => a - b);
  const failed = samples.length - ok.length;
  return { ...s, p99: percentile(sorted, 99), samples: ok, failed, lossPct: samples.length ? (failed / samples.length) * 100 : 0 };
}

export const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((r) => { const t = setTimeout(r, ms); signal?.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); });
