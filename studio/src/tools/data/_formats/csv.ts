import type { OptValues } from '~/core/types';
import type { Adapter, Src, Table } from './types';
import { asTable, cellText } from './model';

/** Reads delimited text with the CSV Tools parser (Papa Parse). Typed: numbers and true/false become values, empty cells null. */
export async function readDelimited(s: Src, o: OptValues, delimiter: string, notes: string[]): Promise<Table> {
  const { parseCsv, typedValue } = await import('../_csv');
  const p = parseCsv(s.text(), { delimiter, header: o.header !== false });
  if (p.errors.length) notes.push(`${p.errors.length} ${p.errors.length === 1 ? 'row was' : 'rows were'} not well formed (first: row ${p.errors[0].row}, ${p.errors[0].message}).`);
  const typed = o.typed !== false;
  return { columns: p.columns, rows: p.rows.map((r) => r.map((c) => (typed ? typedValue(c) : c))) };
}
export async function writeDelimited(t: Table, o: OptValues, delimiter: string): Promise<string> {
  const { toCsv } = await import('../_csv');
  return toCsv({ columns: t.columns, rows: t.rows.map((r) => r.map(cellText)) }, { delimiter, header: o.header !== false, quotes: !!o.quoteAll }) + '\n';
}

/** How sure a text is delimited by `d`: most lines have the same number of fields, more than one. */
export function delimitedScore(text: string, d: string): number {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 20);
  if (lines.length < 2) return 0;
  const count = (l: string) => { let n = 0, q = false; for (const c of l) { if (c === '"') q = !q; else if (c === d && !q) n++; } return n; };
  const counts = lines.map(count);
  if (!counts[0]) return 0;
  // Code ends its lines with ; and that is not a separator.
  if (lines.every((l) => l.trimEnd().endsWith(d))) return 0;
  const same = counts.filter((c) => c === counts[0]).length / counts.length;
  return same >= 0.9 ? 60 + Math.min(20, counts[0] * 3) : 0;
}

export const csv: Adapter = {
  id: 'csv',
  detect: (s) => Math.max(delimitedScore(s.text(), ','), delimitedScore(s.text(), ';') - 5, delimitedScore(s.text(), '|') - 10),
  read: async (s, o, notes) => ({ kind: 'table', table: await readDelimited(s, o, o.inDelimiter && o.inDelimiter !== 'auto' ? o.inDelimiter : '', notes) }),
  write: async (d, o, notes) => writeDelimited(asTable(d, notes), o, o.delimiter || 'comma'),
};
