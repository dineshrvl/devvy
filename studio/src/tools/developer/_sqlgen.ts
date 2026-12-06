/** SQL statement generation shared by the JSON, CSV and SQL screens. */

export type Dialect = 'postgresql' | 'mysql' | 'sqlite' | 'sqlserver';
export const DIALECTS: { value: Dialect; label: string }[] = [
  { value: 'postgresql', label: 'PostgreSQL' }, { value: 'mysql', label: 'MySQL / MariaDB' },
  { value: 'sqlite', label: 'SQLite' }, { value: 'sqlserver', label: 'SQL Server' },
];

export function quoteIdent(name: string, d: Dialect): string {
  return name.split('.').map((part) => {
    const p = part.trim();
    if (d === 'mysql') return `\`${p.replace(/`/g, '``')}\``;
    if (d === 'sqlserver') return `[${p.replace(/]/g, ']]')}]`;
    return `"${p.replace(/"/g, '""')}"`;
  }).join('.');
}

export function sqlString(s: string, d: Dialect): string {
  let body = s.replace(/'/g, "''");
  if (d === 'mysql') body = body.replace(/\\/g, '\\\\');
  // eslint-disable-next-line no-control-regex
  return `${d === 'sqlserver' && /[^\x00-\x7f]/.test(s) ? 'N' : ''}'${body}'`;
}

export function sqlValue(v: unknown, d: Dialect): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'boolean') return d === 'sqlite' || d === 'sqlserver' ? (v ? '1' : '0') : v ? 'TRUE' : 'FALSE';
  if (v instanceof Date) return sqlString(v.toISOString(), d);
  if (typeof v === 'object') return sqlString(JSON.stringify(v), d);
  return sqlString(String(v), d);
}

type Kind = 'int' | 'bigint' | 'float' | 'bool' | 'date' | 'datetime' | 'json' | 'text';
const TYPES: Record<Dialect, Record<Kind, string>> = {
  postgresql: { int: 'INTEGER', bigint: 'BIGINT', float: 'NUMERIC', bool: 'BOOLEAN', date: 'DATE', datetime: 'TIMESTAMP', json: 'JSONB', text: 'TEXT' },
  mysql: { int: 'INT', bigint: 'BIGINT', float: 'DOUBLE', bool: 'BOOLEAN', date: 'DATE', datetime: 'DATETIME', json: 'JSON', text: 'TEXT' },
  sqlite: { int: 'INTEGER', bigint: 'INTEGER', float: 'REAL', bool: 'INTEGER', date: 'TEXT', datetime: 'TEXT', json: 'TEXT', text: 'TEXT' },
  sqlserver: { int: 'INT', bigint: 'BIGINT', float: 'FLOAT', bool: 'BIT', date: 'DATE', datetime: 'DATETIME2', json: 'NVARCHAR(MAX)', text: 'NVARCHAR(MAX)' },
};

function kindOf(v: unknown): Kind | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'boolean') return 'bool';
  if (typeof v === 'bigint') return 'bigint';
  if (typeof v === 'number') return Number.isInteger(v) ? (Math.abs(v) > 2147483647 ? 'bigint' : 'int') : 'float';
  if (typeof v === 'object') return 'json';
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return 'date';
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.test(s)) return 'datetime';
  return 'text';
}

export function columnType(values: unknown[], d: Dialect): { type: string; nullable: boolean } {
  let kind: Kind | null = null, nullable = false;
  for (const v of values) {
    const k = kindOf(v);
    if (!k) { nullable = true; continue; }
    if (!kind || kind === k) kind = k;
    else if ((kind === 'int' && k === 'bigint') || (kind === 'bigint' && k === 'int')) kind = 'bigint';
    else if (['int', 'bigint', 'float'].includes(kind) && ['int', 'bigint', 'float'].includes(k)) kind = 'float';
    else if ((kind === 'date' && k === 'datetime') || (kind === 'datetime' && k === 'date')) kind = 'datetime';
    else kind = 'text';
  }
  return { type: TYPES[d][kind ?? 'text'], nullable };
}

export function createTable(table: string, columns: string[], rows: unknown[][], d: Dialect): string {
  const defs = columns.map((c, i) => {
    const t = columnType(rows.map((r) => r[i]), d);
    return `  ${quoteIdent(c, d)} ${t.type}${t.nullable ? '' : ' NOT NULL'}`;
  });
  const head = d === 'sqlserver' ? `CREATE TABLE ${quoteIdent(table, d)}` : `CREATE TABLE IF NOT EXISTS ${quoteIdent(table, d)}`;
  return `${head} (\n${defs.join(',\n')}\n);`;
}

/** INSERT statements. `batch` rows per statement; 1 gives one statement per row. */
export function insertStatements(table: string, columns: string[], rows: unknown[][], d: Dialect, batch = 1): string {
  if (!columns.length) throw new Error('No columns were found.');
  const head = `INSERT INTO ${quoteIdent(table, d)} (${columns.map((c) => quoteIdent(c, d)).join(', ')}) VALUES`;
  const tuple = (r: unknown[]) => `(${columns.map((_, i) => sqlValue(r[i], d)).join(', ')})`;
  const size = Math.max(1, Math.floor(batch) || 1);
  if (size === 1) return rows.map((r) => `${head} ${tuple(r)};`).join('\n');
  const out: string[] = [];
  for (let i = 0; i < rows.length; i += size) out.push(`${head}\n${rows.slice(i, i + size).map((r) => `  ${tuple(r)}`).join(',\n')};`);
  return out.join('\n\n');
}

/** Rows from a JSON array of objects (or a single object). Columns are the union of keys in first-seen order. */
export function tableFromJson(value: unknown): { columns: string[]; rows: unknown[][] } {
  const list = Array.isArray(value) ? value : [value];
  if (!list.length) throw new Error('The array is empty, so there is nothing to insert.');
  if (list.some((r) => r === null || typeof r !== 'object' || Array.isArray(r))) throw new Error('Expected an array of objects, for example [{"id": 1, "name": "Ada"}].');
  const columns: string[] = [];
  const seen = new Set<string>();
  for (const r of list) for (const k of Object.keys(r)) if (!seen.has(k)) { seen.add(k); columns.push(k); }
  return { columns, rows: list.map((r) => columns.map((c) => (r as any)[c] ?? null)) };
}

/** Turn a CSV cell into a typed value: numbers, booleans, NULL for empty. */
export function typedCell(s: string, emptyAsNull = true): unknown {
  const t = s.trim();
  if (t === '') return emptyAsNull ? null : '';
  if (/^null$/i.test(t)) return null;
  if (/^(true|false)$/i.test(t)) return t.toLowerCase() === 'true';
  if (/^-?(0|[1-9]\d{0,14})$/.test(t)) return Number(t);
  if (/^-?(0|[1-9]\d*)\.\d+$/.test(t) && t.length <= 17) return Number(t);
  return s;
}
