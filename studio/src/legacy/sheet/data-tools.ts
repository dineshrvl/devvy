/** Everyday data jobs that work on the workbook model: remove duplicates, find and replace across sheets, selection totals. */
import { cellRaw, cellRef, cellText, forEachCell, type LCell, type LSheet } from './model';

const keyOf = (cell: LCell | null | undefined) => { const v = cellRaw(cell); return v === null ? '\u0000' : typeof v === 'string' ? `s:${v.toLowerCase()}` : `${typeof v}:${String(v)}`; };

/**
 * Remove duplicate rows the way Excel does: a row is a duplicate when the chosen columns match
 * an earlier row (text without regard to case); the first of each is kept and the rest move up.
 * `columns` are positions inside the block. Returns the block at its old size, emptied at the end.
 */
export function removeDuplicateRows<T extends LCell | null>(block: T[][], columns: number[], hasHeader: boolean): { rows: (T | null)[][]; removed: number; kept: number } {
  const width = block.reduce((n, r) => Math.max(n, r.length), 0);
  const cols = columns.length ? columns : Array.from({ length: width }, (_, i) => i);
  const seen = new Set<string>();
  const keptRows: (T | null)[][] = [];
  let removed = 0;
  block.forEach((row, i) => {
    if (hasHeader && i === 0) { keptRows.push(row); return; }
    const key = cols.map((c) => keyOf(row[c])).join('\u0001');
    if (seen.has(key)) { removed++; return; }
    seen.add(key); keptRows.push(row);
  });
  const kept = keptRows.length - (hasHeader && block.length ? 1 : 0);
  const rows: (T | null)[][] = keptRows.map((r) => Array.from({ length: width }, (_, c) => r[c] ?? null));
  while (rows.length < block.length) rows.push(new Array(width).fill(null));
  return { rows, removed, kept };
}

export interface FindOptions { matchCase?: boolean; wholeCell?: boolean; inFormulas?: boolean; regex?: boolean }
export interface Found { sheet: string; order: number; r: number; c: number; ref: string; text: string; formula?: string }

function matcher(query: string, o: FindOptions): RegExp | null {
  if (!query) return null;
  try {
    const body = o.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(o.wholeCell ? `^(?:${body})$` : body, o.matchCase ? 'g' : 'gi');
  } catch { return null; }
}

/** Every cell of every visible sheet that holds the text. `inFormulas` also looks at formula text. */
export function findInWorkbook(sheets: LSheet[], query: string, o: FindOptions = {}, limit = 5000): Found[] {
  const re = matcher(query, o);
  const out: Found[] = [];
  if (!re) return out;
  for (const sheet of [...sheets].sort((a, b) => Number(a.order) - Number(b.order))) {
    if (sheet.hide) continue;
    forEachCell(sheet, (r, c, cell) => {
      if (out.length >= limit) return;
      const text = cellText(cell);
      const formula = typeof cell.f === 'string' ? cell.f : undefined;
      re.lastIndex = 0;
      const hit = (text !== '' && re.test(text)) || (!!o.inFormulas && !!formula && ((re.lastIndex = 0), re.test(formula)));
      if (hit) out.push({ sheet: sheet.name, order: Number(sheet.order), r, c, ref: cellRef(r, c), text, formula });
    });
  }
  return out.sort((a, b) => a.order - b.order || a.r - b.r || a.c - b.c);
}

/** What a found cell should hold after the replacement: its new formula, or its new value. Null when nothing changes. */
export function replacement(found: Found, cell: LCell | null | undefined, query: string, replaceWith: string, o: FindOptions = {}): string | number | null {
  const re = matcher(query, o);
  if (!re) return null;
  const swap = (s: string) => (o.regex ? s.replace(re, replaceWith) : s.replace(re, () => replaceWith));
  if (found.formula) {
    if (!o.inFormulas) return null; // the shown result of a formula cannot be edited
    const next = swap(found.formula);
    return next === found.formula ? null : next;
  }
  const raw = cellRaw(cell);
  const source = typeof raw === 'string' ? raw : found.text;
  const next = swap(source);
  if (next === source) return null;
  return next !== '' && isFinite(Number(next)) && typeof raw === 'number' ? Number(next) : next;
}

/** Sum, average, count, minimum and maximum of the numbers in the selected ranges (the figures a status bar shows). */
export function selectionStats(sheet: LSheet | null, ranges: { row: number[]; column: number[] }[]): { count: number; numbers: number; sum: number; average: number | null; min: number | null; max: number | null } {
  let count = 0; let numbers = 0; let sum = 0; let min = Infinity; let max = -Infinity;
  const data = sheet?.data;
  const seen = new Set<string>();
  if (Array.isArray(data)) {
    for (const rg of ranges) {
      const r2 = Math.min(rg.row[1], data.length - 1);
      for (let r = rg.row[0]; r <= r2; r++) {
        const row = data[r]; if (!row) continue;
        if (sheet!.config?.rowhidden && r in sheet!.config.rowhidden) continue;
        const c2 = Math.min(rg.column[1], row.length - 1);
        for (let c = rg.column[0]; c <= c2; c++) {
          const cell = row[c]; if (!cell) continue;
          if (ranges.length > 1) { const k = `${r}_${c}`; if (seen.has(k)) continue; seen.add(k); }
          const v = cellRaw(cell);
          if (v === null) continue;
          count++;
          if (typeof v === 'number' && isFinite(v)) { numbers++; sum += v; if (v < min) min = v; if (v > max) max = v; }
        }
      }
    }
  }
  return { count, numbers, sum: Number(sum.toPrecision(15)), average: numbers ? Number((sum / numbers).toPrecision(15)) : null, min: numbers ? min : null, max: numbers ? max : null };
}

/** The cells of a block as the grid holds them (a copy of each), for writing back with changes. */
export function blockOf(sheet: LSheet, r1: number, c1: number, r2: number, c2: number): (LCell | null)[][] {
  const out: (LCell | null)[][] = [];
  for (let r = r1; r <= r2; r++) { const row: (LCell | null)[] = []; for (let c = c1; c <= c2; c++) { const cell = sheet.data?.[r]?.[c]; row.push(cell ? { ...cell } : null); } out.push(row); }
  return out;
}
