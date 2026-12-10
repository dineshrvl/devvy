/**
 * Excel Convert's format modes: a workbook between Excel (.xlsx), Excel 97-2003 (.xls), OpenDocument (.ods),
 * Apple Numbers and CSV, on this device with SheetJS or with LibreOffice on the engine (which keeps the
 * formatting and charts); and the tables of a Word document as sheets. Loaded on first run.
 */
import { Idle, type KvRow, type Output, type RunContext } from '~/core/types';
import { extOf, engineGap, needsEngine, officeEngine } from './_engineOffice';

export type SheetTarget = 'xlsx' | 'ods' | 'xls' | 'csv';
const MIME: Record<SheetTarget, string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ods: 'application/vnd.oasis.opendocument.spreadsheet',
  xls: 'application/vnd.ms-excel', csv: 'text/csv',
};
const LABEL: Record<SheetTarget, string> = { xlsx: 'Excel (.xlsx)', ods: 'OpenDocument (.ods)', xls: 'Excel 97-2003 (.xls)', csv: 'CSV' };
export const SHEET_TARGETS = (Object.keys(LABEL) as SheetTarget[]).map((value) => ({ value, label: LABEL[value] }));
const READS = new Set(['xlsx', 'xlsm', 'xlsb', 'xls', 'ods', 'fods', 'numbers', 'csv', 'tsv', 'txt']);

/** Convert a workbook to another spreadsheet format. */
export async function runSpreadsheetConvert(ctx: RunContext): Promise<Output> {
  const f = ctx.files.file?.[0];
  if (!f) throw new Idle('Choose a spreadsheet to begin');
  const ext = extOf(f.name);
  if (!READS.has(ext)) throw new Error(`"${f.name}" is not a spreadsheet this mode reads: choose .xlsx, .xls, .ods, .numbers or .csv.`);
  const to = (LABEL[ctx.opt.to as SheetTarget] ? ctx.opt.to : 'xlsx') as SheetTarget;
  if (ext === to) throw new Error(`The file is already ${LABEL[to]}. Choose another format under "To".`);
  const base = f.name.replace(/\.[^.]+$/, '') || 'workbook';
  const pref = String(ctx.opt.engine ?? 'auto');
  let why = '';
  // LibreOffice keeps cell formatting, column widths, merged cells and charts: used when asked, or in Best available when it is there.
  if (pref !== 'device' && ext !== 'csv' && ext !== 'tsv' && ext !== 'txt') {
    const st = await officeEngine.state(ctx);
    if (st.up && st.libreoffice) {
      try {
        const blob = await officeEngine.convert(ctx, f, to);
        return out(new Blob([blob], { type: MIME[to] }), `${base}.${to}`, [{ label: 'Converted with', value: 'LibreOffice on the Devvy engine: cell formatting, column widths, merged cells and charts are kept.' }]);
      } catch (e) {
        if ((e as Error)?.name === 'AbortError' || pref === 'libreoffice') throw e;
        why = `LibreOffice could not convert this file (${(e as Error).message}).`;
      }
    } else if (pref === 'libreoffice') throw new Error(needsEngine(`Converting ${f.name} with LibreOffice`, st));
    else why = engineGap(st);
  }
  const E = await import('./_excel');
  const X = await E.loadXlsx();
  let wb: import('./_excel').WorkBook;
  try { wb = await E.readBook(X, f); }
  catch (e) {
    if (ext === 'numbers') throw new Error(`This Numbers file could not be read on this device (${(e as Error).message}). Numbers files from recent versions are read best by LibreOffice on the Devvy engine: open the desktop app with LibreOffice installed and run again, or export to Excel from Numbers.`);
    throw e;
  }
  const notes: KvRow[] = [
    { label: 'Converted with', value: 'This device (SheetJS): values, formulas, sheets and number formats are kept; cell colours, borders, charts, pictures and macros are not.' },
    ...(why ? [{ label: 'Why this method', value: `${why} The file was converted on this device instead.` }] : []),
    { label: 'Sheets', value: wb.SheetNames.join(', ') },
  ];
  if (to === 'csv') {
    const names = E.pickSheets(wb, ctx.opt);
    const files = names.map((n) => ({ blob: new Blob([`﻿${X.utils.sheet_to_csv(wb.Sheets[n], { blankrows: false })}`], { type: 'text/csv' }), filename: names.length > 1 ? `${base}-${n.replace(/[\\/:*?"<>|]+/g, '_')}.csv` : `${base}.csv` }));
    return { kind: 'multi', parts: [{ title: 'CSV', output: { kind: 'files', files } }, { title: 'Notes', output: { kind: 'kv', rows: notes } }] };
  }
  const data = X.write(wb, { type: 'array', bookType: to === 'xls' ? 'biff8' : to, compression: true }) as ArrayBuffer;
  return out(new Blob([data], { type: MIME[to] }), `${base}.${to}`, notes);
}

function out(blob: Blob, filename: string, notes: KvRow[]): Output {
  return { kind: 'multi', parts: [{ title: 'File', output: { kind: 'files', files: [{ blob, filename }] } }, { title: 'Notes', output: { kind: 'kv', rows: notes } }] };
}

// ---------------------------------------------------------------- Word tables

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

/** The tables of a Word document as rows of cell text, merged cells left empty after their first cell. Nested tables are read on their own. */
export async function docxTables(file: Blob): Promise<{ name: string; rows: string[][]; merges: { s: { r: number; c: number }; e: { r: number; c: number } }[] }[]> {
  const { openPackage, readXml } = await import('./_ooxml');
  const zip = await openPackage(file, 'docx');
  const doc = await readXml(zip, 'word/document.xml');
  if (!doc) throw new Error('This Word document has no body.');
  const all = Array.from(doc.getElementsByTagNameNS(W, 'tbl'));
  const out: { name: string; rows: string[][]; merges: { s: { r: number; c: number }; e: { r: number; c: number } }[] }[] = [];
  const val = (el: Element | undefined, name = 'val') => el?.getAttributeNS(W, name) ?? el?.getAttribute(`w:${name}`) ?? null;
  const own = (el: Element, tag: string) => Array.from(el.children).filter((c) => c.localName === tag);
  const textOf = (tc: Element): string => {
    const lines: string[] = [];
    for (const p of Array.from(tc.getElementsByTagNameNS(W, 'p'))) {
      if (p.closest && p.parentElement && p.parentElement.closest('tbl') !== tc.closest('tbl')) { /* jsdom closest ignores namespaces; checked below */ }
      let inner: Element | null = p.parentElement;
      while (inner && inner !== tc && inner.localName !== 'tbl') inner = inner.parentElement;
      if (inner !== tc) continue; // a paragraph of a table nested in this cell
      let s = '';
      const walk = (n: Element) => {
        for (const c of Array.from(n.children)) {
          if (c.localName === 't') s += c.textContent ?? '';
          else if (c.localName === 'tab') s += '\t';
          else if (c.localName === 'br' || c.localName === 'cr') s += '\n';
          else if (c.localName === 'delText' || c.localName === 'instrText') continue;
          else walk(c);
        }
      };
      walk(p);
      lines.push(s);
    }
    return lines.join('\n').trim();
  };
  all.forEach((tbl, t) => {
    const rows: string[][] = [];
    const merges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = [];
    const vOpen = new Map<number, { r: number; c: number; span: number }>();
    for (const tr of own(tbl, 'tr')) {
      const row: string[] = [];
      for (const tc of own(tr, 'tc')) {
        const pr = own(tc, 'tcPr')[0];
        const span = Math.max(1, Number(val(pr && own(pr, 'gridSpan')[0]) ?? 1));
        const vm = pr && own(pr, 'vMerge')[0];
        const col = row.length;
        if (vm && val(vm) !== 'restart') {
          const open = vOpen.get(col);
          if (open) { const m = merges.find((x) => x.s.r === open.r && x.s.c === open.c); if (m) m.e.r = rows.length; else merges.push({ s: { r: open.r, c: open.c }, e: { r: rows.length, c: col + open.span - 1 } }); }
          for (let i = 0; i < span; i++) row.push('');
          continue;
        }
        if (vm) vOpen.set(col, { r: rows.length, c: col, span }); else vOpen.delete(col);
        row.push(textOf(tc));
        for (let i = 1; i < span; i++) row.push('');
        if (span > 1) merges.push({ s: { r: rows.length, c: col }, e: { r: rows.length, c: col + span - 1 } });
      }
      rows.push(row);
    }
    // The heading or caption right before the table names the sheet when there is one.
    let prev = tbl.previousElementSibling;
    while (prev && prev.localName === 'p' && !(prev.textContent ?? '').trim()) prev = prev.previousElementSibling;
    const caption = prev?.localName === 'p' ? (prev.textContent ?? '').trim() : '';
    const name = caption && caption.length <= 40 && /^(table|tabelle|tableau|tabla)\b|:$/i.test(caption) ? caption.replace(/:$/, '') : `Table ${t + 1}`;
    if (rows.some((r) => r.some((c) => c))) out.push({ name, rows, merges });
  });
  return out;
}
