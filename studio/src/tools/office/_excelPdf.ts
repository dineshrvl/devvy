/** Spreadsheet to PDF: printed by the backend's browser engine when it is running, otherwise drawn here as a plain grid. Import inside `run`. */
import type { ApiClient } from '~/platform/api';
import type { HtmlPdfOptions } from '~/tools/_shared/pdf-export';
import { formatCell, loadXlsx, readBook, sheetCells, type WorkBook, type XLSXT } from './_excel';

export const XLSX_PDF_ENGINES = {
  browser: 'Printed by the browser engine on the Devvy backend: one table per sheet with merged cells, the first row repeated on every page, and text that can be selected.',
  device: 'Drawn on this device as a plain grid (the backend is not running): cell text only, long values are cut to fit their column, and merged cells are not joined. Text can be selected.',
} as const;
export interface XlsxPdfOptions { pageSize?: HtmlPdfOptions['pageSize']; orientation?: 'auto' | 'portrait' | 'landscape'; sheets?: string[]; titles?: boolean; repeatHeader?: boolean; device?: boolean }

const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]!));
const SIZES: Record<string, [number, number]> = { A3: [841.89, 1190.55], A4: [595.28, 841.89], A5: [419.53, 595.28], Letter: [612, 792], Legal: [612, 1008], Tabloid: [792, 1224] };

/** One HTML table for a sheet, with merged cells, hidden rows and columns left out, numbers right-aligned. */
export function sheetHtml(X: XLSXT, wb: WorkBook, name: string, o: { title?: boolean; repeatHeader?: boolean } = {}): { html: string; columns: number; rows: number } {
  const ws = wb.Sheets[name];
  const cells = sheetCells(X, ws);
  const span = new Map<string, { cs: number; rs: number }>(), covered = new Set<string>();
  for (const m of (ws?.['!merges'] ?? [])) {
    span.set(`${m.s.r}:${m.s.c}`, { cs: m.e.c - m.s.c + 1, rs: m.e.r - m.s.r + 1 });
    for (let r = m.s.r; r <= m.e.r; r++) for (let c = m.s.c; c <= m.e.c; c++) if (r !== m.s.r || c !== m.s.c) covered.add(`${r}:${c}`);
  }
  let lastRow = -1, lastCol = -1;
  cells.forEach((row, r) => row.forEach((c, i) => { if (c) { lastRow = Math.max(lastRow, r); lastCol = Math.max(lastCol, i); } }));
  const hiddenCol = (c: number) => !!ws?.['!cols']?.[c]?.hidden, hiddenRow = (r: number) => !!ws?.['!rows']?.[r]?.hidden;
  const tr = (r: number, tag: string) => {
    let out = '';
    for (let c = 0; c <= lastCol; c++) {
      if (hiddenCol(c) || covered.has(`${r}:${c}`)) continue;
      const cell = cells[r]?.[c], s = span.get(`${r}:${c}`);
      out += `<${tag}${s ? `${s.cs > 1 ? ` colspan="${s.cs}"` : ''}${s.rs > 1 ? ` rowspan="${s.rs}"` : ''}` : ''}${cell && cell.t === 'n' && tag === 'td' ? ' class="n"' : ''}>${esc(formatCell(X, cell)).replace(/\r?\n/g, '<br>')}</${tag}>`;
    }
    return `<tr>${out}</tr>`;
  };
  const rows: number[] = [];
  for (let r = 0; r <= lastRow; r++) if (!hiddenRow(r)) rows.push(r);
  // A first row that takes part in a vertical merge cannot be lifted into the repeating header.
  const head = o.repeatHeader !== false && rows.length > 1 && ![...span].some(([k, s]) => k.startsWith(`${rows[0]}:`) && s.rs > 1);
  const body = (head ? rows.slice(1) : rows).map((r) => tr(r, 'td')).join('\n');
  const html = `<section>${o.title ? `<h2>${esc(name)}</h2>` : ''}<table>${head ? `<thead>${tr(rows[0], 'th')}</thead>` : ''}<tbody>${body}</tbody></table></section>`;
  return { html, columns: lastCol + 1, rows: rows.length };
}

export function bookHtml(X: XLSXT, wb: WorkBook, o: XlsxPdfOptions = {}): { html: string; landscape: boolean; sheets: number } {
  const names = (o.sheets ?? wb.SheetNames).filter((n) => wb.Sheets[n]);
  const parts = names.map((n) => sheetHtml(X, wb, n, { title: o.titles !== false && names.length > 1, repeatHeader: o.repeatHeader })).filter((p) => p.rows > 0);
  if (!parts.length) throw new Error('The chosen sheets are empty, so there is nothing to print.');
  const landscape = o.orientation === 'landscape' || (o.orientation !== 'portrait' && parts.some((p) => p.columns > 7));
  const widest = Math.max(...parts.map((p) => p.columns));
  const size = widest > 16 ? 6 : widest > 11 ? 7 : widest > 8 ? 8 : 9;
  const css = `body{margin:0;font:${size}pt/1.3 "Noto Sans","Segoe UI",Helvetica,Arial,sans-serif;color:#111}h2{font-size:${size + 3}pt;margin:0 0 6pt}section{break-after:page}section:last-child{break-after:auto}
table{border-collapse:collapse;width:100%;table-layout:auto}th,td{border:0.5pt solid #9aa0a6;padding:2pt 4pt;text-align:left;vertical-align:top;overflow-wrap:anywhere}thead{display:table-header-group}th{background:#e9edf2;font-weight:600}td.n{text-align:right;white-space:nowrap}tr{break-inside:avoid}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}`;
  return { html: `<!doctype html><html><head><meta charset="utf-8"><title>Workbook</title><style>${css}</style></head><body>${parts.map((p) => p.html).join('\n')}</body></html>`, landscape, sheets: parts.length };
}

/** Convert a spreadsheet file to PDF. `engine` says in words how it was made. */
export async function xlsxToPdfBlob(file: Blob, api: ApiClient, signal: AbortSignal, o: XlsxPdfOptions = {}): Promise<{ blob: Blob; engine: string; id: keyof typeof XLSX_PDF_ENGINES }> {
  const X = await loadXlsx();
  const wb = await readBook(X, file);
  const { html, landscape } = bookHtml(X, wb, o);
  signal.throwIfAborted();
  if (!o.device) {
    const { htmlToPdf } = await import('~/tools/_shared/pdf-export');
    const blob = await htmlToPdf(api, html, { pageSize: o.pageSize ?? 'A4', landscape, marginMm: 10 }, signal).catch((e) => { if ((e as Error)?.name === 'AbortError') throw e; return null; });
    if (blob) return { blob, engine: XLSX_PDF_ENGINES.browser, id: 'browser' };
  }
  return { blob: await gridPdf(X, wb, o, landscape, signal), engine: XLSX_PDF_ENGINES.device, id: 'device' };
}

async function gridPdf(X: XLSXT, wb: WorkBook, o: XlsxPdfOptions, landscape: boolean, signal: AbortSignal): Promise<Blob> {
  const [{ PDFDocument, rgb }, P] = await Promise.all([import('pdf-lib'), import('~/tools/pdf/_pdf')]);
  const doc = await PDFDocument.create();
  const names = (o.sheets ?? wb.SheetNames).filter((n) => wb.Sheets[n]);
  const tables = names.map((n) => ({ name: n, rows: sheetCells(X, wb.Sheets[n]).map((r) => r.map((c) => formatCell(X, c).replace(/\s+/g, ' '))).filter((r) => r.some((v) => v)) })).filter((t) => t.rows.length);
  const all = tables.flatMap((t) => [t.name, ...t.rows.flat()]);
  const font = await P.embedFontFor(doc, 'helvetica', all), bold = await P.embedFontFor(doc, 'helvetica-bold', all);
  const safe = (s: string, f = font) => { try { f.encodeText(s); return s; } catch { return Array.from(s, (ch) => { try { f.encodeText(ch); return ch; } catch { return '?'; } }).join(''); } };
  let [pw, ph] = SIZES[o.pageSize ?? 'A4'] ?? SIZES.A4;
  if (landscape) [pw, ph] = [ph, pw];
  const margin = 28, usable = pw - margin * 2;
  for (const t of tables) {
    signal.throwIfAborted();
    const ncol = Math.max(...t.rows.map((r) => r.length));
    let size = 9;
    const natural = (sz: number) => Array.from({ length: ncol }, (_, c) => Math.min(220, Math.max(24, ...t.rows.slice(0, 400).map((r) => font.widthOfTextAtSize(safe(r[c] ?? ''), sz) + 8))));
    let widths = natural(size);
    while (widths.reduce((a, b) => a + b, 0) > usable && size > 5) { size -= 0.5; widths = natural(size); }
    const total = widths.reduce((a, b) => a + b, 0);
    if (total > usable) widths = widths.map((w) => (w * usable) / total);
    const rowH = size + 6;
    const fit = (s: string, w: number, f: typeof font) => {
      let text = safe(s, f);
      if (f.widthOfTextAtSize(text, size) <= w - 6) return text;
      while (text.length > 1 && f.widthOfTextAtSize(`${text}...`, size) > w - 6) text = text.slice(0, -1);
      return `${text}...`;
    };
    let page = doc.addPage([pw, ph]), y = ph - margin;
    const drawRow = (r: string[], f: typeof font, fill: boolean) => {
      let x = margin;
      for (let c = 0; c < ncol; c++) {
        page.drawRectangle({ x, y: y - rowH, width: widths[c], height: rowH, borderColor: rgb(0.62, 0.64, 0.66), borderWidth: 0.5, color: fill ? rgb(0.91, 0.93, 0.95) : undefined });
        if (r[c]) page.drawText(fit(r[c], widths[c], f), { x: x + 3, y: y - rowH + 4, size, font: f, color: rgb(0.07, 0.07, 0.07) });
        x += widths[c];
      }
      y -= rowH;
    };
    if (o.titles !== false && tables.length > 1) { page.drawText(safe(t.name, bold), { x: margin, y: y - 12, size: 12, font: bold }); y -= 22; }
    t.rows.forEach((r, i) => {
      if (y - rowH < margin) { page = doc.addPage([pw, ph]); y = ph - margin; if (o.repeatHeader !== false && t.rows.length > 1) drawRow(t.rows[0], bold, true); }
      drawRow(r, i === 0 && o.repeatHeader !== false && t.rows.length > 1 ? bold : font, i === 0 && o.repeatHeader !== false && t.rows.length > 1);
    });
  }
  if (!doc.getPageCount()) throw new Error('The chosen sheets are empty, so there is nothing to print.');
  return P.toBlob(await doc.save());
}
