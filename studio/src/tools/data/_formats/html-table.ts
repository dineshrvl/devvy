import type { Adapter } from './types';
import { asTable, cellText } from './model';

/** HTML tables: the first <table> of a page (or the one numbered under "Table"). Written as one <table> element. */
export const htmlTable: Adapter = {
  id: 'html-table',
  detect: (s) => (/<table[\s>]/i.test(s.text()) ? 70 : 0),
  read: async (s, o, notes) => {
    const { htmlTables } = await import('~/tools/office/_excelExport');
    const tables = htmlTables(s.text());
    if (!tables.length) throw new Error('No <table> with any text was found in this HTML.');
    const k = Math.min(tables.length, Math.max(1, Number(o.tableIndex) || 1)) - 1;
    if (tables.length > 1) notes.push(`Read table ${k + 1} of ${tables.length}. Choose another under "Table number".`);
    const { typedValue } = await import('../_csv');
    const [head, ...rows] = tables[k].rows;
    const width = Math.max(head.length, ...rows.map((r) => r.length));
    const columns = Array.from({ length: width }, (_, i) => head[i] || `Column ${i + 1}`);
    return { kind: 'table', table: { columns, rows: rows.map((r) => columns.map((_, i) => (o.typed === false ? r[i] ?? '' : typedValue(r[i] ?? '')))) } };
  },
  write: async (d, o, notes) => {
    const { toHtmlTable } = await import('~/tools/office/_excelExport');
    const t = asTable(d, notes);
    return toHtmlTable([t.columns, ...t.rows.map((r) => r.map((c) => (typeof c === 'number' ? c : cellText(c))))] as any, { header: true }) + '\n';
  },
};
