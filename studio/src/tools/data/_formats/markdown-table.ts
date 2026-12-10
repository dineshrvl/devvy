import type { Adapter } from './types';
import { asTable, cellText } from './model';

const typedRows = async (rows: string[][], typed: boolean) => { const { typedValue } = await import('../_csv'); return rows.map((r) => r.map((c) => (typed ? typedValue(c) : c))); };

/** Markdown pipe tables (the first one in the text, or the one numbered under "Table"). Written aligned, numbers right-aligned. */
export const markdownTable: Adapter = {
  id: 'markdown-table',
  detect: (s) => (/^\s*\|?.*\|.*\n\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/m.test(s.text()) ? 75 : 0),
  read: async (s, o, notes) => {
    const { markdownTables } = await import('~/tools/office/_excelExport');
    const tables = markdownTables(s.text());
    if (!tables.length) throw new Error('No Markdown table was found. A table needs a header row, then a line such as | --- | --- |.');
    const k = Math.min(tables.length, Math.max(1, Number(o.tableIndex) || 1)) - 1;
    if (tables.length > 1) notes.push(`Read table ${k + 1} of ${tables.length}. Choose another under "Table number".`);
    const [head, ...rows] = tables[k].rows;
    return { kind: 'table', table: { columns: head, rows: await typedRows(rows, o.typed !== false) } };
  },
  write: async (d, o, notes) => {
    const { toMarkdown } = await import('~/tools/office/_excelExport');
    const t = asTable(d, notes);
    const typed = [t.columns, ...t.rows.map((r) => r.map((c) => (typeof c === 'number' ? c : cellText(c))))];
    return toMarkdown([t.columns, ...t.rows.map((r) => r.map(cellText))], { typed: typed as any });
  },
};
