/**
 * Tables from PDF text positions. A PDF has no table structure: only pieces of text at x/y positions.
 * Rows are found by grouping pieces on the same baseline, columns by the vertical bands of white space
 * that run through the rows ("guides"). The guides can be set by hand when detection is not enough.
 */
export interface Piece { str: string; x: number; y: number; width: number; height: number }
export interface Line { y: number; height: number; pieces: Piece[] }

const median = (v: number[]) => { if (!v.length) return 0; const s = [...v].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

/** Split a piece that holds several columns' text separated by runs of spaces, placing the parts in proportion. */
export function splitWideSpaces(p: Piece): Piece[] {
  if (!/\S\s{2,}\S/.test(p.str) || !p.str.length) return [p];
  const per = p.width / p.str.length;
  const out: Piece[] = [];
  const re = /\S(?:.*?\S)??(?=\s{2,}|\s*$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(p.str))) out.push({ str: m[0], x: p.x + m.index * per, y: p.y, width: m[0].length * per, height: p.height });
  return out.length ? out : [p];
}

/** Group text pieces into lines, top to bottom, each line left to right. */
export function groupLines(items: Piece[]): Line[] {
  const pieces = items.filter((p) => p.str.trim()).flatMap(splitWideSpaces);
  const h = median(pieces.map((p) => p.height)) || 10;
  const sorted = [...pieces].sort((a, b) => (a.y + a.height / 2) - (b.y + b.height / 2));
  const lines: Line[] = [];
  for (const p of sorted) {
    const mid = p.y + p.height / 2;
    const last = lines[lines.length - 1];
    if (last && Math.abs(mid - last.y) <= Math.max(2, h * 0.45)) { last.pieces.push(p); last.y = (last.y * (last.pieces.length - 1) + mid) / last.pieces.length; last.height = Math.max(last.height, p.height); }
    else lines.push({ y: mid, height: p.height, pieces: [p] });
  }
  for (const l of lines) l.pieces.sort((a, b) => a.x - b.x);
  return lines;
}

/**
 * Column boundaries: the x positions in the middle of each vertical band that almost no line has text in.
 * Lines with a single piece (titles, paragraphs) are ignored when enough multi-piece lines exist, and
 * `tolerance` is the share of lines allowed to cross a band (a header that spans two columns, say).
 */
export function detectGuides(lines: Line[], o: { minGap?: number; tolerance?: number } = {}): number[] {
  const multi = lines.filter((l) => l.pieces.length > 1);
  const use = multi.length >= 2 ? multi : lines;
  if (!use.length) return [];
  const h = median(use.map((l) => l.height)) || 10;
  const minGap = o.minGap ?? Math.max(3, h * 0.6);
  const left = Math.floor(Math.min(...use.flatMap((l) => l.pieces.map((p) => p.x)))), right = Math.ceil(Math.max(...use.flatMap((l) => l.pieces.map((p) => p.x + p.width))));
  const n = Math.max(1, right - left);
  const cover = new Uint32Array(n + 1);
  for (const l of use) {
    const seen = new Uint8Array(n + 1);
    for (const p of l.pieces) for (let x = Math.max(0, Math.floor(p.x) - left); x <= Math.min(n, Math.ceil(p.x + p.width) - left); x++) seen[x] = 1;
    for (let x = 0; x <= n; x++) cover[x] += seen[x];
  }
  const allowed = Math.floor(use.length * (o.tolerance ?? 0.08));
  const guides: number[] = [];
  let start = -1;
  for (let x = 0; x <= n; x++) {
    const empty = cover[x] <= allowed;
    if (empty && start < 0) start = x;
    if ((!empty || x === n) && start >= 0) {
      const end = empty ? x : x - 1;
      if (start > 0 && end < n && end - start + 1 >= minGap) guides.push(Math.round((left + (start + end) / 2) * 10) / 10);
      start = -1;
    }
  }
  return guides;
}

/** Put each piece into the column its centre falls in. Pieces sharing a cell are joined in reading order. */
export function cutRows(lines: Line[], guides: number[]): string[][] {
  const g = [...guides].sort((a, b) => a - b);
  return lines.map((l) => {
    const row: string[] = Array.from({ length: g.length + 1 }, () => '');
    let prev: Piece | null = null, prevCol = -1;
    for (const p of l.pieces) {
      const mid = p.x + Math.min(p.width, p.height * 2) / 2;
      let col = 0;
      while (col < g.length && mid > g[col]) col++;
      const gap = prev ? p.x - (prev.x + prev.width) : 0;
      row[col] += (col === prevCol && row[col] && gap > p.height * 0.12 && !/\s$/.test(row[col]) && !/^\s/.test(p.str) ? ' ' : '') + p.str;
      prev = p; prevCol = col;
    }
    return row.map((c) => c.replace(/\s+/g, ' ').trim());
  });
}

export interface TableOpts { guides?: number[]; tableRowsOnly?: boolean; joinWrapped?: boolean }
/** The table of one page. `guides` overrides detection. */
export function pageTable(items: Piece[], o: TableOpts = {}): { guides: number[]; rows: string[][] } {
  const lines = groupLines(items);
  const guides = o.guides ?? detectGuides(lines);
  let rows = cutRows(lines, guides).filter((r) => r.some((c) => c));
  if (o.joinWrapped) {
    // A row whose first cell is empty continues the cells of the row above (text wrapped inside a cell).
    const out: string[][] = [];
    for (const r of rows) {
      const prev = out[out.length - 1];
      if (prev && !r[0] && r.filter((c) => c).length < r.length) r.forEach((c, i) => { if (c) prev[i] = prev[i] ? `${prev[i]} ${c}` : c; });
      else out.push([...r]);
    }
    rows = out;
  }
  if (o.tableRowsOnly && guides.length) rows = rows.filter((r) => r.filter((c) => c).length >= 2);
  // Drop columns that ended up empty on every row.
  const keep = rows.length ? rows[0].map((_, i) => rows.some((r) => r[i])) : [];
  return { guides, rows: rows.map((r) => r.filter((_, i) => keep[i])) };
}

/** "1-3, 5" -> [1,2,3,5], limited to the document; empty means every page. */
export function pageList(spec: string, total: number): number[] {
  const s = String(spec ?? '').trim();
  if (!s) return Array.from({ length: total }, (_, i) => i + 1);
  const out = new Set<number>();
  for (const part of s.split(/[,\s]+/).filter(Boolean)) {
    const m = /^(\d+)(?:-(\d+)?)?$/.exec(part);
    if (!m) throw new Error(`"${part}" is not a page or a range. Write pages like 1-3, 5.`);
    const a = +m[1], b = part.includes('-') ? (m[2] ? +m[2] : total) : a;
    for (let p = Math.min(a, b); p <= Math.max(a, b); p++) if (p >= 1 && p <= total) out.add(p);
  }
  if (!out.size) throw new Error(`This PDF has ${total} ${total === 1 ? 'page' : 'pages'}; none of the pages asked for exist.`);
  return [...out].sort((a, b) => a - b);
}

export interface BuildOpts { combine?: boolean; detectTypes?: boolean; pageColumn?: boolean }
/** An .xlsx from page tables: one sheet per page, or all pages stacked on one sheet. */
export async function tablesToXlsx(pages: { page: number; rows: string[][] }[], o: BuildOpts = {}): Promise<Blob> {
  const E = await import('./_excel');
  const X = await E.loadXlsx();
  const wb = X.utils.book_new();
  const cell = (v: string) => (v === '' ? undefined : o.detectTypes === false ? ({ t: 's', v } as const) : E.detectCell(v));
  const add = (rows: string[][], name: string) => { const ws = E.cellsToSheet(X, rows.map((r) => r.map(cell))); E.autoWidths(X, ws); X.utils.book_append_sheet(wb, ws, E.sheetName(name, wb.SheetNames)); };
  const filled = pages.filter((p) => p.rows.length);
  if (!filled.length) throw new Error('No table text was found on the chosen pages. A scanned PDF has no text to read: run it through OCR first (PDF tools, OCR).');
  if (o.combine) add(filled.flatMap((p) => p.rows.map((r) => (o.pageColumn ? [String(p.page), ...r] : r))), 'Tables');
  else for (const p of filled) add(p.rows, `Page ${p.page}`);
  return E.writeBook(X, wb);
}
export async function tablesToCsv(pages: { page: number; rows: string[][] }[], o: BuildOpts = {}): Promise<{ blob: Blob; filename: string }[]> {
  const { toDelimited } = await import('./_excelExport');
  const filled = pages.filter((p) => p.rows.length);
  if (!filled.length) throw new Error('No table text was found on the chosen pages. A scanned PDF has no text to read: run it through OCR first (PDF tools, OCR).');
  const csv = (rows: string[][]) => new Blob([toDelimited(rows)], { type: 'text/csv' });
  if (o.combine || filled.length === 1) return [{ blob: csv(filled.flatMap((p) => p.rows.map((r) => (o.pageColumn && o.combine ? [String(p.page), ...r] : r)))), filename: 'tables.csv' }];
  return filled.map((p) => ({ blob: csv(p.rows), filename: `page-${p.page}.csv` }));
}
