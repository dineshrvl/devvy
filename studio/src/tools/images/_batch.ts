/** Queue and geometry for the batch screen. Pure apart from the callbacks it is given. */
import type { Box } from './_boxes';

export interface BatchRow { file: File; status: 'waiting' | 'working' | 'done' | 'failed'; blob?: Blob; filename?: string; note?: string; error?: string;
  /** What the file is doing right now and how far along it is (0..1), while it is being worked on. */
  stage?: string; progress?: number }
export type One = (file: File, signal: AbortSignal, onProgress: (stage: string, done: number) => void) => Promise<{ blob: Blob; filename: string; note?: string }>;

const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

/**
 * Run `one` over every file, a few at a time, reporting each file's state (and its progress while it works) as it changes. A file that fails is
 * marked and the rest carry on. Between files control returns to the browser so the screen stays responsive.
 * Stopping through `signal` leaves unfinished files as "waiting".
 */
export async function runQueue(files: File[], one: One, onRow: (index: number, patch: Partial<BatchRow>) => void, signal: AbortSignal = new AbortController().signal,
  concurrency = 2, pause: () => Promise<void> = breathe): Promise<{ done: number; failed: number; stopped: boolean }> {
  let next = 0, done = 0, failed = 0;
  const worker = async () => {
    while (!signal.aborted) {
      const i = next++;
      if (i >= files.length) return;
      onRow(i, { status: 'working', error: undefined, stage: undefined, progress: 0 });
      await pause();
      if (signal.aborted) { onRow(i, { status: 'waiting' }); return; }
      try {
        const r = await one(files[i], signal, (stage, progress) => { if (!signal.aborted) onRow(i, { stage, progress }); });
        done++; onRow(i, { status: 'done', blob: r.blob, filename: r.filename, note: r.note });
      } catch (e) {
        if (signal.aborted || (e as Error)?.name === 'AbortError') { onRow(i, { status: 'waiting' }); return; }
        failed++; onRow(i, { status: 'failed', error: (e as Error)?.message || 'Could not be processed' });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, files.length)) }, worker));
  return { done, failed, stopped: signal.aborted };
}

/** Make file names unique for a ZIP by adding -1, -2 and so on before the extension. */
export function uniqueNames(names: string[]): string[] {
  const seen = new Set<string>();
  return names.map((name) => {
    let out = name, n = 1;
    while (seen.has(out.toLowerCase())) out = name.replace(/(\.[^.]*)?$/, `-${n++}$1`);
    seen.add(out.toLowerCase());
    return out;
  });
}

/**
 * Apply a crop drawn on one picture (as fractions of its size) to a picture of another size. With an aspect ratio
 * the crop keeps that shape and stays centred on the same point; without one the same share of each side is cut.
 */
export function relativeCrop(W: number, H: number, frac: Box, aspect = 0): Box {
  let w = Math.min(1, Math.max(0, frac.w)) * W, h = Math.min(1, Math.max(0, frac.h)) * H;
  if (aspect > 0) { if (w / h > aspect) w = h * aspect; else h = w / aspect; }
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  const cx = (frac.x + frac.w / 2) * W, cy = (frac.y + frac.h / 2) * H;
  return { x: Math.min(W - w, Math.max(0, Math.round(cx - w / 2))), y: Math.min(H - h, Math.max(0, Math.round(cy - h / 2))), w, h };
}

export const batchSummary = (rows: BatchRow[]) => {
  const done = rows.filter((r) => r.status === 'done'), before = done.reduce((n, r) => n + r.file.size, 0), after = done.reduce((n, r) => n + (r.blob?.size ?? 0), 0);
  return { total: rows.length, done: done.length, failed: rows.filter((r) => r.status === 'failed').length, working: rows.filter((r) => r.status === 'working').length, before, after };
};
