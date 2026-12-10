import type { Adapter } from './types';
import { asTable, cellText, toPlain } from './model';

/** Excel workbooks through the Excel Convert code (SheetJS): one sheet in (the first, or the one named), one sheet out. */
export const xlsx: Adapter = {
  id: 'xlsx',
  read: async (s, o, notes) => {
    const E = await import('~/tools/office/_excel');
    const X = await E.loadXlsx();
    const blob = Object.assign(new Blob([s.bytes as BlobPart]), { name: s.name || 'book.xlsx' });
    const wb = await E.readBook(X, blob);
    const name = E.findSheet(wb, String(o.sheet ?? ''));
    if (wb.SheetNames.length > 1) notes.push(`Read the sheet "${name}" (of ${wb.SheetNames.length}: ${wb.SheetNames.join(', ')}). Choose another under "Sheet".`);
    const rows = E.sheetTable(X, wb, wb.Sheets[name], 'typed');
    const { columns, data } = E.withHeader(rows, o.header !== false);
    return { kind: 'table', table: { columns, rows: data } };
  },
  write: async (d, o, notes) => {
    const E = await import('~/tools/office/_excel');
    const X = await E.loadXlsx();
    const t = asTable(d, notes);
    const cell = (v: unknown) => { const p = toPlain(v, notes); return p === null || typeof p === 'number' || typeof p === 'boolean' ? p : typeof p === 'string' ? p : cellText(p); };
    const header = o.header !== false;
    const rows = [...(header ? [t.columns] : []), ...t.rows.map((r) => r.map(cell))] as (string | number | boolean | null)[][];
    const ws = E.plainToSheet(X, rows);
    E.autoWidths(X, ws);
    if (header) E.setFilter(X, ws);
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, ws, E.sheetName(String(o.sheetOut || 'Sheet1')));
    const blob = await E.writeBook(X, wb, { header, freeze: header });
    return new Uint8Array(await blob.arrayBuffer());
  },
};
