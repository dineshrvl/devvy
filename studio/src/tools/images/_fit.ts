/** Searches for the setting that just fits a target file size. Pure, so they run in a worker as well. */
export interface Sized { size: number }

/** Encode at the highest quality whose size is at most `maxBytes`, by bisection. Returns the smallest tried if none fits. */
export async function fitQuality<T extends Sized = Blob>(encode: (q: number) => Promise<T>, maxBytes: number, lo = 0.05, hi = 0.95, steps = 7): Promise<{ blob: T; quality: number; fits: boolean }> {
  let best: { blob: T; quality: number } | null = null;
  const top = await encode(hi);
  if (top.size <= maxBytes) return { blob: top, quality: hi, fits: true };
  let smallest = { blob: top, quality: hi };
  let a = lo, b = hi;
  for (let i = 0; i < steps; i++) {
    const mid = (a + b) / 2, blob = await encode(mid);
    if (blob.size < smallest.blob.size) smallest = { blob, quality: mid };
    if (blob.size <= maxBytes) { best = { blob, quality: mid }; a = mid; } else b = mid;
  }
  return best ? { ...best, fits: true } : { ...smallest, fits: false };
}

/** The most palette colours (2..256) whose PNG is at most `maxBytes`. */
export async function fitColors<T extends Sized = Blob>(encode: (colors: number) => Promise<T>, maxBytes: number, max = 256): Promise<{ blob: T; colors: number; fits: boolean }> {
  const top = await encode(max);
  if (top.size <= maxBytes) return { blob: top, colors: max, fits: true };
  let best: { blob: T; colors: number } | null = null, smallest = { blob: top, colors: max }, a = 2, b = max - 1;
  while (a <= b) {
    const mid = (a + b) >> 1, blob = await encode(mid);
    if (blob.size < smallest.blob.size) smallest = { blob, colors: mid };
    if (blob.size <= maxBytes) { best = { blob, colors: mid }; a = mid + 1; } else b = mid - 1;
  }
  return best ? { ...best, fits: true } : { ...smallest, fits: false };
}
