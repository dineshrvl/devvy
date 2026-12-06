/**
 * Printing a sheet: the page set-up kept with each sheet, how a sheet is cut into pages, and the
 * HTML that is printed (to PDF by the backend's browser engine, or by the browser's own print).
 * Pages are cut here rather than left to the browser, so the preview, the PDF and the page count
 * agree, the header rows repeat on every page and manual page breaks are honoured.
 */
import { cellRaw, cellText, colName, fontName, forEachCell, parseRange, toHex6, usedSize, type LCell, type LSheet } from './model';

export type PageSize = 'A3' | 'A4' | 'A5' | 'Letter' | 'Legal' | 'Tabloid';
/** Paper sizes in millimetres (portrait) and Excel's paper number. */
export const PAPER: Record<PageSize, { w: number; h: number; excel: number }> = {
  A3: { w: 297, h: 420, excel: 8 }, A4: { w: 210, h: 297, excel: 9 }, A5: { w: 148, h: 210, excel: 11 },
  Letter: { w: 215.9, h: 279.4, excel: 1 }, Legal: { w: 215.9, h: 355.6, excel: 5 }, Tabloid: { w: 279.4, h: 431.8, excel: 3 },
};
export interface Margins { top: number; right: number; bottom: number; left: number }
export const MARGIN_PRESETS: Record<string, Margins> = {
  normal: { top: 19, right: 18, bottom: 19, left: 18 }, narrow: { top: 10, right: 6, bottom: 10, left: 6 }, wide: { top: 25, right: 25, bottom: 25, left: 25 }, none: { top: 0, right: 0, bottom: 0, left: 0 },
};
export interface PrintSettings {
  pageSize: PageSize; landscape: boolean;
  /** Millimetres. */
  margins: Margins;
  /** 'none' prints at 100%; a number is a percentage; the fit choices shrink the sheet (never enlarge it). */
  scale: 'none' | 'fit-width' | 'fit-page' | number;
  /** Cells to print, e.g. "A1:F40". Empty: everything in use. */
  area: string;
  /** How many rows from the top of the print area repeat on every page. */
  repeatRows: number;
  gridlines: boolean; headings: boolean;
  /** Manual page breaks: a break comes before each of these rows (0-based). */
  breaks: number[];
}
export const DEFAULT_PRINT: PrintSettings = { pageSize: 'A4', landscape: false, margins: MARGIN_PRESETS.normal, scale: 'none', area: '', repeatRows: 0, gridlines: false, headings: false, breaks: [] };

/** The page set-up of a sheet (its own, over the defaults). */
export function printSettings(sheet: LSheet): PrintSettings {
  const own = (sheet as any).dvPrint as Partial<PrintSettings> | undefined;
  const merged = { ...DEFAULT_PRINT, ...(own ?? {}) };
  return { ...merged, margins: { ...DEFAULT_PRINT.margins, ...(own?.margins ?? {}) }, breaks: Array.isArray(own?.breaks) ? [...own!.breaks].filter((n) => Number.isInteger(n) && n > 0).sort((a, b) => a - b) : [], repeatRows: Math.max(0, Math.trunc(Number(merged.repeatRows) || 0)) };
}

const PX_PER_MM = 96 / 25.4;
const HEAD_W = 34; const HEAD_H = 18;

export interface PagePlan {
  /** Rows and columns of each page, in print order (down, then across). `rows` leaves out the repeated header rows. */
  pages: { rows: number[]; cols: number[] }[];
  header: number[];
  scale: number;
  /** Printable area of a page, in CSS pixels. */
  pageWidth: number; pageHeight: number;
  rowBreaks: number[]; colBreaks: number[];
  area: { r1: number; r2: number; c1: number; c2: number } | null;
}

/** Cut a sheet into pages for a page set-up. */
export function planPages(sheet: LSheet, p: PrintSettings): PagePlan {
  const paper = PAPER[p.pageSize] ?? PAPER.A4;
  const w = (p.landscape ? paper.h : paper.w) - p.margins.left - p.margins.right;
  const h = (p.landscape ? paper.w : paper.h) - p.margins.top - p.margins.bottom;
  const pageWidth = Math.max(50, Math.floor(w * PX_PER_MM)); const pageHeight = Math.max(50, Math.floor(h * PX_PER_MM) - 2);
  const used = usedSize(sheet);
  let area: PagePlan['area'] = used.rows && used.cols ? { r1: 0, r2: used.rows - 1, c1: 0, c2: used.cols - 1 } : null;
  if (p.area && /^\$?[A-Za-z]+\$?\d+(:\$?[A-Za-z]+\$?\d+)?$/.test(p.area.trim())) { const a = parseRange(p.area.trim().replace(/\$/g, '')); area = { r1: a.s.r, r2: a.e.r, c1: a.s.c, c2: a.e.c }; }
  if (!area) return { pages: [], header: [], scale: 1, pageWidth, pageHeight, rowBreaks: [], colBreaks: [], area: null };
  const cfg = sheet.config ?? {};
  const colW = (c: number) => Number(cfg.columnlen?.[c] ?? sheet.defaultColWidth ?? 73);
  const rowH = (r: number) => Number(cfg.rowlen?.[r] ?? sheet.defaultRowHeight ?? 19) + 1;
  const cols: number[] = []; for (let c = area.c1; c <= area.c2; c++) if (!(cfg.colhidden && c in cfg.colhidden)) cols.push(c);
  const allRows: number[] = []; for (let r = area.r1; r <= area.r2; r++) if (!(cfg.rowhidden && r in cfg.rowhidden)) allRows.push(r);
  const header = allRows.filter((r) => r < area!.r1 + p.repeatRows);
  const rows = allRows.filter((r) => r >= area!.r1 + p.repeatRows);
  const headW = p.headings ? HEAD_W : 0; const headH = (p.headings ? HEAD_H : 0) + header.reduce((t, r) => t + rowH(r), 0);
  const totalW = cols.reduce((t, c) => t + colW(c), 0) + headW; const totalH = rows.reduce((t, r) => t + rowH(r), 0) + headH;
  let scale = 1;
  if (p.scale === 'fit-width') scale = Math.min(1, pageWidth / Math.max(1, totalW));
  else if (p.scale === 'fit-page') scale = Math.min(1, pageWidth / Math.max(1, totalW), pageHeight / Math.max(1, totalH));
  else if (typeof p.scale === 'number' && p.scale > 0) scale = Math.max(0.1, Math.min(4, p.scale / 100));
  scale = Math.max(0.05, Math.floor(scale * 1000) / 1000);
  const availW = pageWidth / scale - headW; const availH = pageHeight / scale - headH;

  const colBands: number[][] = [];
  if (p.scale === 'fit-width' || p.scale === 'fit-page') colBands.push(cols);
  else { let band: number[] = []; let acc = 0; for (const c of cols) { const cw = colW(c); if (band.length && acc + cw > availW) { colBands.push(band); band = []; acc = 0; } band.push(c); acc += cw; } if (band.length) colBands.push(band); }
  const rowBands: number[][] = [];
  if (p.scale === 'fit-page') rowBands.push(rows);
  else {
    const manual = new Set(p.breaks);
    let band: number[] = []; let acc = 0;
    for (const r of rows) { const rh = rowH(r); if (band.length && (acc + rh > availH || manual.has(r))) { rowBands.push(band); band = []; acc = 0; } band.push(r); acc += rh; }
    if (band.length) rowBands.push(band);
  }
  if (!rowBands.length && header.length) rowBands.push([]);
  const pages: PagePlan['pages'] = [];
  for (const cb of colBands) for (const rb of rowBands) pages.push({ rows: rb, cols: cb });
  return { pages, header, scale, pageWidth, pageHeight, rowBreaks: rowBands.slice(1).map((b) => b[0]), colBreaks: colBands.slice(1).map((b) => b[0]), area };
}

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const BORDER_CSS = ['', '1px solid', '1px dotted', '1px dotted', '1px dashed', '1px dashed', '1px dashed', '3px double', '2px solid', '2px dashed', '2px dashed', '2px dashed', '2px dashed', '3px solid'];
interface Side { style: number; color: string }
export type BorderMap = Map<string, { l?: Side; r?: Side; t?: Side; b?: Side }>;

/** CSS for a cell: fill, font, alignment, wrapping and borders. */
export function cellCss(cell: LCell | undefined, border: { l?: Side; r?: Side; t?: Side; b?: Side } | undefined): string[] {
  const st: string[] = [];
  if (cell) {
    const bg = toHex6(cell.bg as string); if (bg) st.push(`background:#${bg}`);
    const fc = toHex6(cell.fc as string); if (fc) st.push(`color:#${fc}`);
    if (Number(cell.bl)) st.push('font-weight:700');
    if (Number(cell.it)) st.push('font-style:italic');
    const deco = [Number(cell.un) ? 'underline' : '', Number(cell.cl) ? 'line-through' : ''].filter(Boolean).join(' ');
    if (deco) st.push(`text-decoration:${deco}`);
    if (cell.fs) st.push(`font-size:${Number(cell.fs)}pt`);
    const ff = fontName(cell.ff); if (ff) st.push(`font-family:'${ff.replace(/'/g, '')}',sans-serif`);
    const raw = cellRaw(cell);
    const ht = cell.ht === undefined || cell.ht === null || cell.ht === '' ? (typeof raw === 'number' ? 2 : 1) : Number(cell.ht);
    st.push(`text-align:${ht === 0 ? 'center' : ht === 2 ? 'right' : 'left'}`);
    const vt = cell.vt === undefined || cell.vt === null || cell.vt === '' ? 2 : Number(cell.vt);
    st.push(`vertical-align:${vt === 0 ? 'middle' : vt === 1 ? 'top' : 'bottom'}`);
    st.push(Number(cell.tb) === 2 ? 'white-space:pre-wrap' : 'white-space:nowrap');
  }
  if (border) for (const [k, side] of [['l', 'left'], ['r', 'right'], ['t', 'top'], ['b', 'bottom']] as const) { const s = border[k]; if (s && BORDER_CSS[s.style]) st.push(`border-${side}:${BORDER_CSS[s.style]} #${toHex6(s.color) ?? '000000'}`); }
  return st;
}

export interface PrintChart { src: string; width: number; height: number; title?: string }
export interface PrintOptions {
  title: string;
  /** Borders per cell (from `bordersOf`), by sheet. */
  borders?: (sheet: LSheet) => BorderMap;
  /** Pictures of the sheet's charts, printed after its cells. */
  charts?: (sheet: LSheet) => PrintChart[];
  /** 'screen' lays the pages out as sheets of paper for the preview. */
  mode?: 'print' | 'screen';
  /** Preview only: stop after this many pages. */
  maxPages?: number;
}

function pageTable(sheet: LSheet, cells: Map<string, LCell>, borders: BorderMap, plan: PagePlan, page: { rows: number[]; cols: number[] }, p: PrintSettings): string {
  const cfg = sheet.config ?? {};
  const colSet = new Set(page.cols);
  const rows = [...plan.header, ...page.rows]; const rowSet = new Set(rows);
  let html = '<table><colgroup>';
  if (p.headings) html += `<col style="width:${HEAD_W}px">`;
  for (const c of page.cols) html += `<col style="width:${Number(cfg.columnlen?.[c] ?? sheet.defaultColWidth ?? 73)}px">`;
  html += '</colgroup>';
  if (p.headings) html += `<tr class="hd"><th></th>${page.cols.map((c) => `<th>${colName(c)}</th>`).join('')}</tr>`;
  for (const r of rows) {
    html += `<tr style="height:${Number(cfg.rowlen?.[r] ?? sheet.defaultRowHeight ?? 19) + 1}px">`;
    if (p.headings) html += `<th>${r + 1}</th>`;
    for (const c of page.cols) {
      let cell = cells.get(`${r}_${c}`);
      const mc = cell?.mc;
      let span = '';
      if (mc) {
        // A merged block is drawn once per page, from its first cell on that page, clipped to the page.
        const main = cells.get(`${mc.r}_${mc.c}`); const rs = main?.mc?.rs ?? 1; const cs = main?.mc?.cs ?? 1;
        let firstR = r; let firstC = c;
        for (let rr = mc.r; rr < mc.r + rs; rr++) if (rowSet.has(rr)) { firstR = rr; break; }
        for (let cc = mc.c; cc < mc.c + cs; cc++) if (colSet.has(cc)) { firstC = cc; break; }
        if (firstR !== r || firstC !== c) continue;
        let spanR = 0; let spanC = 0;
        for (let rr = mc.r; rr < mc.r + rs; rr++) if (rowSet.has(rr)) spanR++;
        for (let cc = mc.c; cc < mc.c + cs; cc++) if (colSet.has(cc)) spanC++;
        span = `${spanR > 1 ? ` rowspan="${spanR}"` : ''}${spanC > 1 ? ` colspan="${spanC}"` : ''}`;
        cell = main ?? cell;
      }
      const st = cellCss(cell, borders.get(`${r}_${c}`));
      html += `<td${span}${st.length ? ` style="${st.join(';')}"` : ''}>${escHtml(cellText(cell))}</td>`;
    }
    html += '</tr>';
  }
  return `${html}</table>`;
}

/** The printed document for some sheets. Each sheet uses its own page set-up for the cut into pages; the paper is that of the first sheet. */
export function printHtml(sheets: LSheet[], o: PrintOptions): { html: string; pages: number; settings: PrintSettings } {
  const visible = sheets.filter((s) => !s.hide);
  const first = printSettings(visible[0] ?? ({ config: {} } as LSheet));
  const paper = PAPER[first.pageSize] ?? PAPER.A4;
  let count = 0; let body = '';
  const screen = o.mode === 'screen';
  for (const sheet of visible) {
    const p = printSettings(sheet);
    const plan = planPages(sheet, p);
    const cells = new Map<string, LCell>();
    if (plan.area) forEachCell(sheet, (r, c, cell) => { if (r >= plan.area!.r1 && r <= plan.area!.r2 && c >= plan.area!.c1 && c <= plan.area!.c2) cells.set(`${r}_${c}`, cell); });
    const borders = o.borders?.(sheet) ?? new Map();
    const cls = `pg${p.gridlines ? ' grid' : ''}`;
    for (const page of plan.pages) {
      if (o.maxPages && count >= o.maxPages) break;
      count++;
      body += `<section class="${cls}" data-sheet="${escHtml(sheet.name)}"><div class="fit" style="zoom:${plan.scale}">${pageTable(sheet, cells, borders, plan, page, p)}</div></section>`;
    }
    for (const ch of o.charts?.(sheet) ?? []) {
      if (o.maxPages && count >= o.maxPages) break;
      count++;
      const k = Math.min(1, plan.pageWidth / ch.width, plan.pageHeight / ch.height);
      body += `<section class="pg chart"><img alt="${escHtml(ch.title ?? 'Chart')}" src="${ch.src}" width="${Math.round(ch.width * k)}" height="${Math.round(ch.height * k)}"></section>`;
    }
  }
  if (!body) body = '<section class="pg"><p>(nothing to print)</p></section>';
  const wMm = first.landscape ? paper.h : paper.w; const hMm = first.landscape ? paper.w : paper.h;
  const m = first.margins;
  const css = `*{box-sizing:border-box} html,body{margin:0;padding:0}
body{font:10pt Calibri,Arial,Helvetica,sans-serif;color:#000;background:${screen ? '#e5e7eb' : '#fff'};-webkit-print-color-adjust:exact;print-color-adjust:exact}
@page{size:${wMm}mm ${hMm}mm;margin:${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm}
section.pg{break-after:page;page-break-after:always;overflow:hidden}
section.pg:last-child{break-after:auto;page-break-after:auto}
table{border-collapse:collapse;table-layout:fixed;width:max-content}
td{padding:1px 3px;overflow:hidden;height:19px}
section.grid td{border:0.5px solid #c8ccd2}
th{font-weight:400;font-size:8pt;color:#444;background:#f0f1f3;border:0.5px solid #c8ccd2;text-align:center;padding:0 2px}
tr.hd th{height:${HEAD_H}px}
${screen ? `section.pg{width:${wMm}mm;height:${hMm}mm;padding:${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm;margin:12px auto;background:#fff;box-shadow:0 1px 6px rgba(0,0,0,.25)}` : ''}`;
  return { html: `<!doctype html><html><head><meta charset="utf-8"><title>${escHtml(o.title)}</title><style>${css}</style></head><body>${body}</body></html>`, pages: count, settings: first };
}

/** Print HTML with the browser's own print dialog (the fallback when the backend's engine is not running). */
export function browserPrint(html: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    const done = () => { setTimeout(() => frame.remove(), 1000); resolve(); };
    frame.onload = () => {
      try {
        const win = frame.contentWindow;
        if (!win) throw new Error('The print frame did not open.');
        win.onafterprint = done;
        win.focus(); win.print();
        setTimeout(done, 60_000);
      } catch (e) { frame.remove(); reject(e); }
    };
    frame.srcdoc = html;
    document.body.appendChild(frame);
  });
}

/** A short description of the cut, for the dialog: "3 pages at 82%: rows 1-45, 46-90, 91-104". */
export function describePlan(plan: PagePlan): string {
  if (!plan.pages.length) return 'Nothing to print: the sheet is empty.';
  const n = plan.pages.length;
  const bands = [...new Set(plan.pages.map((pg) => (pg.rows.length ? `${pg.rows[0] + 1}-${pg.rows[pg.rows.length - 1] + 1}` : '')))].filter(Boolean);
  const across = new Set(plan.pages.map((pg) => pg.cols[0])).size;
  return `${n} page${n === 1 ? '' : 's'} at ${Math.round(plan.scale * 100)}%${across > 1 ? `, ${across} pages across` : ''}. Rows per page: ${bands.slice(0, 6).join(', ')}${bands.length > 6 ? ', …' : ''}.`;
}
