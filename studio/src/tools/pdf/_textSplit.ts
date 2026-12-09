/**
 * Plans for splitting a PDF by what its pages say (a new file where a phrase or pattern appears, or where an
 * employee or invoice number changes), file names taken from page text, and parts that stay under a file size.
 * Pure functions over page text and sizes, so they run in tests without a PDF engine.
 */
import { safeFileName, uniqueNames } from '~/tools/_shared/rows';

export interface Matcher { test(text: string): boolean }

/** A matcher for plain words (capitals ignored, spaces flexible) or a regular expression. */
export function matcher(pattern: string, kind: 'contains' | 'regex', matchCase = false): Matcher {
  const p = pattern.trim();
  if (!p) throw new Error('Enter the text that starts each new file.');
  if (kind === 'regex') {
    const re = compile(p, matchCase);
    return { test: (t) => { re.lastIndex = 0; return re.test(t); } };
  }
  const re = new RegExp(p.split(/\s+/).map(escape).join('\\s+'), matchCase ? 'u' : 'iu');
  return { test: (t) => re.test(t) };
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function compile(p: string, matchCase: boolean): RegExp {
  try { return new RegExp(p, matchCase ? 'mu' : 'imu'); } catch (e) { throw new Error(`The pattern is not a valid regular expression: ${(e as Error).message}`); }
}

/**
 * What a naming pattern finds on a page: the first capture group, or the whole match without one.
 * "Employee ID: (\d+)" on "Employee ID: 0042" gives "0042". A plain phrase without regex characters
 * ("Employee ID:") gives the rest of the line after it.
 */
export function extract(pattern: string, text: string, matchCase = false): string | null {
  const p = pattern.trim();
  if (!p) return null;
  const regexy = /[\\()[\]{}^$|?*+]/.test(p);
  const re = regexy ? compile(p, matchCase) : new RegExp(`${p.split(/\s+/).map(escape).join('\\s+')}[ \\t]*([^\\n]+)`, matchCase ? 'u' : 'iu');
  const m = re.exec(text);
  if (!m) return null;
  const got = (m.length > 1 ? m.slice(1).find((g) => g !== undefined) : undefined) ?? m[0];
  const v = got.replace(/\s+/g, ' ').trim();
  return v || null;
}

export type SplitHow = 'match' | 'change' | 'every';
export interface SplitPlanOptions {
  how: SplitHow;
  /** For "match": the phrase or pattern that starts a new file. */
  start?: Matcher;
  /** For "every": pages per file. */
  every?: number;
  /** Naming pattern (see `extract`); for "change" it is also what decides where files start. */
  name?: string;
  matchCase?: boolean;
  /** File name template: {value} is the text found, {n} the file number, {page} the first page, {file} the original name. */
  fileName: string;
  original: string;
}
export interface PlannedFile { pages: number[]; value: string | null; filename: string }
export interface SplitPlan { files: PlannedFile[]; blankPages: number; leading: number[] }

/**
 * Group pages into files. With "match", pages before the first match stay with the first file (they are usually
 * a cover page); `leading` lists them. With "change", a page without the value continues the current file.
 */
export function planTextSplit(pages: string[], o: SplitPlanOptions): SplitPlan {
  const groups: number[][] = [];
  const leading: number[] = [];
  if (o.how === 'every') {
    const n = Math.max(1, Math.round(o.every ?? 1));
    for (let i = 0; i < pages.length; i += n) groups.push(Array.from({ length: Math.min(n, pages.length - i) }, (_, k) => i + k));
  } else if (o.how === 'match') {
    if (!o.start) throw new Error('Enter the text that starts each new file.');
    let cur: number[] | null = null;
    pages.forEach((t, i) => {
      if (o.start!.test(t)) { cur = [i]; groups.push(cur); }
      else if (cur) cur.push(i);
      else leading.push(i);
    });
    if (!groups.length) throw new Error('No page contains that text, so the PDF was not split. Check the spelling, or choose Every N pages to see the text read from each page under Page text.');
    if (leading.length) groups[0].unshift(...leading);
  } else {
    if (!o.name?.trim()) throw new Error('Enter what to read from each page, for example Employee ID: (\\d+). A new file starts whenever it changes.');
    // Pages before the first value (a cover page) join the first file.
    let cur: number[] | null = null, last: string | null = null;
    pages.forEach((t, i) => {
      const v = extract(o.name!, t, o.matchCase);
      if (!cur) { cur = [i]; groups.push(cur); last = v; if (v === null) leading.push(i); }
      else if (v !== null && last === null) { cur.push(i); last = v; }
      else if (v !== null && v !== last) { cur = [i]; groups.push(cur); last = v; }
      else { cur.push(i); if (last === null) leading.push(i); }
    });
    if (last === null) throw new Error('The naming pattern was not found on any page, so the PDF was not split. Choose Every N pages to see the text read from each page under Page text.');
  }
  const blankPages = pages.filter((t) => !t.trim()).length;
  const pad = String(groups.length).length;
  const base = o.original.replace(/\.pdf$/i, '');
  const files = groups.map((g, k) => {
    let value: string | null = null;
    if (o.name?.trim()) for (const i of g) { value = extract(o.name, pages[i], o.matchCase); if (value) break; }
    const n = String(k + 1).padStart(pad, '0');
    const tpl = o.fileName.trim() || (o.name?.trim() ? '{value}' : '{file}-{n}');
    const raw = tpl.replace(/\{(value|n|page|file)\}/g, (_m, key: string) => key === 'value' ? (value ?? `no-match-${n}`) : key === 'n' ? n : key === 'page' ? String(g[0] + 1) : base);
    return { pages: g, value, filename: `${safeFileName(raw, `${base}-${n}`)}.pdf` };
  });
  const names = uniqueNames(files.map((f) => f.filename));
  files.forEach((f, i) => { f.filename = names[i]; });
  return { files, blankPages, leading };
}

/**
 * Split pages into consecutive parts whose saved size is at most `limit` bytes. `size(start, end)` measures the
 * part holding pages start..end-1. A single page over the limit becomes a part of its own and is reported.
 * Measures as few parts as it can: it grows each part by a guess from the average page size, then corrects.
 */
export async function planBySize(total: number, limit: number, size: (start: number, end: number) => Promise<number>, signal?: AbortSignal): Promise<{ parts: [number, number][]; oversize: number[] }> {
  const parts: [number, number][] = [], oversize: number[] = [];
  let start = 0;
  while (start < total) {
    signal?.throwIfAborted();
    // The largest end that fits, found by doubling then halving.
    let lo = start + 1;
    const one = await size(start, lo);
    if (one > limit) { parts.push([start, lo]); oversize.push(start); start = lo; continue; }
    let step = Math.max(1, Math.floor(limit / Math.max(1, one)) - 1), hi = -1;
    while (lo < total) {
      const end = Math.min(total, lo + step);
      if ((await size(start, end)) <= limit) { lo = end; step *= 2; }
      else { hi = end; break; }
    }
    if (hi > 0) {
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        if ((await size(start, mid)) <= limit) lo = mid; else hi = mid;
      }
    }
    parts.push([start, lo]);
    start = lo;
  }
  return { parts, oversize };
}

/** Bytes from a number and a unit. */
export const toBytes = (value: number, unit: string) => Math.round(value * (unit === 'kb' ? 1024 : 1024 * 1024));
