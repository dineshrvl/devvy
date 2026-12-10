import type { Adapter } from './types';
import { asTable, toPlain } from './model';

/** SQL INSERT statements (write only), with the SQL screen's generator: CREATE TABLE with inferred types, then the rows. */
export const sql: Adapter = {
  id: 'sql',
  write: async (d, o, notes) => {
    const { createTable, insertStatements } = await import('~/tools/developer/_sqlgen');
    const t = asTable(d, notes);
    const rows = t.rows.map((r) => r.map((c) => toPlain(c, notes)));
    const dialect = (o.dialect || 'postgresql') as 'postgresql' | 'mysql' | 'sqlite' | 'sqlserver';
    const table = String(o.table || 'data').trim() || 'data';
    const parts = [];
    if (o.create !== false) parts.push(createTable(table, t.columns, rows, dialect));
    parts.push(insertStatements(table, t.columns, rows, dialect, Number(o.batch) || 100));
    return parts.join('\n\n') + '\n';
  },
};
