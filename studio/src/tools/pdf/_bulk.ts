/**
 * Logic for PDF jobs over many files or many attempts: matching files to rows of a list (per-file passwords)
 * and searching a ladder of compression settings for the best one under a target size. Pure, for tests.
 */
import { cell, columnKey, type Row } from '~/tools/_shared/rows';

const stem = (name: string) => name.replace(/\.[^.]+$/, '').trim().toLowerCase();

/** The column that most likely holds file names: one named like "file", else one whose values end in .pdf. */
export function guessFileColumn(columns: string[], rows: Row[]): string | null {
  const named = columns.find((c) => /^(file|filename|file name|pdf|document|attachment)$/i.test(c.trim()) || /^(file|filename|pdf)$/.test(columnKey(c)));
  if (named) return named;
  return columns.find((c) => rows.slice(0, 20).some((r) => /\.pdf$/i.test(String(r[c] ?? '').trim()))) ?? null;
}

export interface FileMatch { file: string; row: Row | null; index: number; why?: string }

/**
 * Pair each file with a row. By order: the n-th file (sorted by name, numbers in order) with the n-th row.
 * By name: the row whose value in `column` is the file name (with or without .pdf, capitals ignored), or, failing
 * that, the only row whose value appears in the file name as a whole word, so "payslip-1001.pdf" finds 1001.
 */
export function matchFiles(files: string[], rows: Row[], o: { by: 'name' | 'order'; column?: string }): FileMatch[] {
  if (o.by === 'order') {
    const sorted = [...files].map((f, i) => ({ f, i })).sort((a, b) => a.f.localeCompare(b.f, undefined, { numeric: true }));
    const out: FileMatch[] = new Array(files.length);
    sorted.forEach(({ f, i }, k) => { out[i] = k < rows.length ? { file: f, row: rows[k], index: k } : { file: f, row: null, index: -1, why: `The list has only ${rows.length} row${rows.length === 1 ? '' : 's'}` }; });
    return out;
  }
  const column = o.column ?? '';
  const values = rows.map((r) => (cell(r, column) ?? '').trim());
  return files.map((file) => {
    const s = stem(file);
    const exact = values.findIndex((v) => v && stem(v) === s);
    if (exact >= 0) return { file, row: rows[exact], index: exact };
    const hits = values.map((v, i) => ({ v, i })).filter(({ v }) => v && new RegExp(`(^|[^\\p{L}\\p{N}])${v.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'u').test(s));
    if (hits.length === 1) return { file, row: rows[hits[0].i], index: hits[0].i };
    if (hits.length > 1) return { file, row: null, index: -1, why: `More than one row matches: ${hits.slice(0, 3).map((h) => h.v).join(', ')}` };
    return { file, row: null, index: -1, why: `No row has this file name in column ${column}` };
  });
}

/** "A•••••5" for showing that a password was made without showing it. */
export const mask = (p: string) => (p.length <= 2 ? '•'.repeat(p.length) : `${p[0]}${'•'.repeat(Math.min(10, p.length - 2))}${p[p.length - 1]}`);

/** Picture resolution and JPEG quality to try, from gentle to strong. */
export const LADDER: { dpi: number; quality: number; grayscale?: boolean }[] = [
  { dpi: 150, quality: 75 }, { dpi: 120, quality: 65 }, { dpi: 100, quality: 55 }, { dpi: 85, quality: 45 },
  { dpi: 72, quality: 40 }, { dpi: 60, quality: 32 }, { dpi: 50, quality: 25 }, { dpi: 40, quality: 20 },
];
export const withGrayscale = (ladder = LADDER) => [...ladder, ...ladder.slice(-3).map((s) => ({ ...s, grayscale: true }))];

/**
 * The gentlest step of `steps` whose result is at most `target` bytes, found by binary search (size falls as the
 * steps get stronger). Returns the chosen step, or the smallest result when no step reaches the target.
 */
export async function searchLadder<T extends { size: number }>(count: number, target: number, attempt: (i: number) => Promise<T>, signal?: AbortSignal): Promise<{ best: T; index: number; reached: boolean; tries: number }> {
  const seen = new Map<number, T>();
  const at = async (i: number) => { signal?.throwIfAborted(); let r = seen.get(i); if (!r) { r = await attempt(i); seen.set(i, r); } return r; };
  // Most files need a middle step, so start in the middle rather than at either end.
  let lo = 0, hi = count - 1, found = -1;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    if ((await at(mid)).size <= target) { found = mid; hi = mid - 1; } else lo = mid + 1;
  }
  if (found >= 0) return { best: seen.get(found)!, index: found, reached: true, tries: seen.size };
  let smallest = -1;
  for (const [i, r] of seen) if (smallest < 0 || r.size < seen.get(smallest)!.size) smallest = i;
  return { best: seen.get(smallest)!, index: smallest, reached: false, tries: seen.size };
}
