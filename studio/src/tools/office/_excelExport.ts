/** Tables to text formats: delimited, JSON, HTML, Markdown, SQL and XML. Pure functions over plain rows. */
import { escXml } from './_ooxml';
import { withHeader, type Plain } from './_excel';

const str = (v: Plain) => (v == null ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v));

export function toDelimited(rows: Plain[][], delimiter = ',', o: { quoteAll?: boolean; eol?: string; guardFormulas?: boolean } = {}): string {
  const needs = new RegExp(`["\\r\\n${delimiter === '\t' ? '\\t' : delimiter.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}]|^\\s|\\s$`);
  const cell = (v: Plain) => {
    let s = str(v);
    // A text cell that starts with = + - or @ would be run as a formula when the CSV is opened in a spreadsheet.
    if (o.guardFormulas && typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return o.quoteAll || needs.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(delimiter)).join(o.eol ?? '\n') + (rows.length ? o.eol ?? '\n' : '');
}

export interface JsonOpts { header?: boolean; shape?: 'objects' | 'arrays'; empty?: 'null' | 'omit' | 'string'; indent?: number }
export function toJsonValue(rows: Plain[][], o: JsonOpts = {}): unknown {
  const blank = (v: Plain) => (v == null ? (o.empty === 'string' ? '' : null) : v);
  if (o.shape === 'arrays') return rows.map((r) => r.map(blank));
  const { columns, data } = withHeader(rows, o.header !== false);
  return data.filter((r) => r.some((v) => v != null && v !== '')).map((r) => {
    const obj: Record<string, unknown> = {};
    columns.forEach((c, i) => { const v = r[i] ?? null; if (v == null && o.empty === 'omit') return; obj[c] = blank(v); });
    return obj;
  });
}
export const toJson = (rows: Plain[][], o: JsonOpts = {}) => JSON.stringify(toJsonValue(rows, o), null, o.indent ?? 2);

const escHtml = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]!));
export const TABLE_CSS = 'table{border-collapse:collapse;font:13px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}th,td{border:1px solid #c8ccd1;padding:4px 8px;text-align:left;vertical-align:top}th{background:#eef1f5;font-weight:600}td.n{text-align:right;font-variant-numeric:tabular-nums}caption{caption-side:top;text-align:left;font-weight:600;padding:6px 0}';
export function toHtmlTable(rows: Plain[][], o: { header?: boolean; caption?: string } = {}): string {
  const td = (v: Plain, tag: string) => `<${tag}${tag === 'td' && typeof v === 'number' ? ' class="n"' : ''}>${escHtml(str(v)).replace(/\r?\n/g, '<br>')}</${tag}>`;
  const head = o.header !== false && rows.length ? `  <thead>\n    <tr>${rows[0].map((v) => td(v, 'th')).join('')}</tr>\n  </thead>\n` : '';
  const body = (o.header !== false ? rows.slice(1) : rows).map((r) => `    <tr>${r.map((v) => td(v, 'td')).join('')}</tr>`).join('\n');
  return `<table>\n${o.caption ? `  <caption>${escHtml(o.caption)}</caption>\n` : ''}${head}  <tbody>\n${body}\n  </tbody>\n</table>`;
}
export const htmlPage = (tables: string[], title = 'Workbook', extraCss = '') => `<!doctype html>\n<html>\n<head>\n<meta charset="utf-8">\n<title>${escHtml(title)}</title>\n<style>body{margin:16px}${TABLE_CSS}table{margin-bottom:24px}${extraCss}</style>\n</head>\n<body>\n${tables.join('\n')}\n</body>\n</html>\n`;

/** `typed` is the same table with stored values; when given it decides which columns are numeric (right-aligned). */
export function toMarkdown(rows: Plain[][], o: { header?: boolean; typed?: Plain[][] } = {}): string {
  if (!rows.length) return '';
  const { columns, data } = withHeader(rows, o.header !== false);
  const esc = (v: Plain) => str(v).replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
  const kind = o.typed ? withHeader(o.typed, o.header !== false).data : data;
  const numeric = columns.map((_, i) => { const vals = kind.map((r) => r[i]).filter((v) => v != null && v !== ''); return vals.length > 0 && vals.every((v) => typeof v === 'number'); });
  const body = data.map((r) => columns.map((_, i) => esc(r[i] ?? null)));
  const head = columns.map((c) => esc(c));
  const w = columns.map((_, i) => Math.max(3, head[i].length, ...body.map((r) => r[i].length)));
  const line = (cells: string[]) => `| ${cells.map((c, i) => (numeric[i] ? c.padStart(w[i]) : c.padEnd(w[i]))).join(' | ')} |`;
  return [line(head), `| ${w.map((n, i) => (numeric[i] ? `${'-'.repeat(n - 1)}:` : '-'.repeat(n))).join(' | ')} |`, ...body.map(line)].join('\n') + '\n';
}

export type Dialect = 'postgres' | 'mysql' | 'sqlite' | 'sqlserver' | 'oracle';
export const DIALECTS: { value: Dialect; label: string }[] = [{ value: 'postgres', label: 'PostgreSQL' }, { value: 'mysql', label: 'MySQL / MariaDB' }, { value: 'sqlite', label: 'SQLite' }, { value: 'sqlserver', label: 'SQL Server' }, { value: 'oracle', label: 'Oracle' }];
type ColType = 'int' | 'bigint' | 'decimal' | 'bool' | 'date' | 'datetime' | 'text' | 'empty';
const TYPE_NAMES: Record<Dialect, Record<Exclude<ColType, 'text' | 'empty'>, string>> = {
  postgres: { int: 'INTEGER', bigint: 'BIGINT', decimal: 'NUMERIC', bool: 'BOOLEAN', date: 'DATE', datetime: 'TIMESTAMP' },
  mysql: { int: 'INT', bigint: 'BIGINT', decimal: 'DECIMAL(38,10)', bool: 'BOOLEAN', date: 'DATE', datetime: 'DATETIME' },
  sqlite: { int: 'INTEGER', bigint: 'INTEGER', decimal: 'REAL', bool: 'INTEGER', date: 'TEXT', datetime: 'TEXT' },
  sqlserver: { int: 'INT', bigint: 'BIGINT', decimal: 'DECIMAL(38,10)', bool: 'BIT', date: 'DATE', datetime: 'DATETIME2' },
  oracle: { int: 'NUMBER(10)', bigint: 'NUMBER(19)', decimal: 'NUMBER', bool: 'NUMBER(1)', date: 'DATE', datetime: 'TIMESTAMP' },
};
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/, ISO_DT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;
export function inferColumn(values: Plain[]): { type: ColType; maxLen: number; nullable: boolean } {
  let type: ColType = 'empty', maxLen = 0, nullable = false;
  const widen = (t: ColType) => {
    if (type === 'empty' || type === t) { type = t; return; }
    const nums: ColType[] = ['int', 'bigint', 'decimal'];
    if (nums.includes(type) && nums.includes(t)) { type = nums[Math.max(nums.indexOf(type), nums.indexOf(t))]; return; }
    if ((type === 'date' && t === 'datetime') || (type === 'datetime' && t === 'date')) { type = 'datetime'; return; }
    type = 'text';
  };
  for (const v of values) {
    if (v == null || v === '') { nullable = true; continue; }
    const s = str(v);
    if (s.length > maxLen) maxLen = s.length;
    if (typeof v === 'boolean') widen('bool');
    else if (typeof v === 'number') widen(Number.isInteger(v) ? (Math.abs(v) > 2147483647 ? 'bigint' : 'int') : 'decimal');
    else if (ISO_DATE.test(s)) widen('date');
    else if (ISO_DT.test(s)) widen('datetime');
    else widen('text');
  }
  return { type, maxLen, nullable };
}
export interface SqlOpts { table?: string; dialect?: Dialect; header?: boolean; create?: boolean; drop?: boolean; batch?: number }
export function toSql(rows: Plain[][], o: SqlOpts = {}): string {
  const d = o.dialect ?? 'postgres';
  const { columns, data: all } = withHeader(rows, o.header !== false);
  const data = all.filter((r) => r.some((v) => v != null && v !== ''));
  const q = (name: string) => (d === 'mysql' ? `\`${name.replace(/`/g, '``')}\`` : d === 'sqlserver' ? `[${name.replace(/]/g, ']]')}]` : `"${name.replace(/"/g, '""')}"`);
  const ident = (s: string) => s.trim().toLowerCase().replace(/[^\p{L}\p{N}_]+/gu, '_').replace(/^_+|_+$/g, '') || 'col';
  const names: string[] = [];
  for (const c of columns) { let n = /^\d/.test(ident(c)) ? `c_${ident(c)}` : ident(c); for (let i = 2; names.includes(n); i++) n = `${ident(c)}_${i}`; names.push(n); }
  const table = q(ident(o.table || 'data'));
  const info = columns.map((_, i) => inferColumn(data.map((r) => r[i] ?? null)));
  const typeName = (c: (typeof info)[number]) => {
    if (c.type === 'text' || c.type === 'empty') {
      if (d === 'postgres' || d === 'sqlite') return 'TEXT';
      const n = Math.max(1, c.maxLen);
      if (d === 'mysql') return n <= 255 ? 'VARCHAR(255)' : 'TEXT';
      if (d === 'sqlserver') return n <= 4000 ? `NVARCHAR(${n <= 255 ? 255 : 4000})` : 'NVARCHAR(MAX)';
      return n <= 4000 ? `VARCHAR2(${n <= 255 ? 255 : 4000})` : 'CLOB';
    }
    return TYPE_NAMES[d][c.type];
  };
  const lit = (v: Plain, c: (typeof info)[number]) => {
    if (v == null || v === '') return 'NULL';
    if (typeof v === 'number') return isFinite(v) ? String(v) : 'NULL';
    if (typeof v === 'boolean') return c.type === 'bool' && (d === 'postgres' || d === 'mysql') ? (v ? 'TRUE' : 'FALSE') : c.type === 'bool' ? (v ? '1' : '0') : `'${v ? 'TRUE' : 'FALSE'}'`;
    const s = String(v).replace(/'/g, "''");
    const text = d === 'mysql' ? s.replace(/\\/g, '\\\\') : s;
    if (d === 'oracle' && c.type === 'date') return `DATE '${text}'`;
    if (d === 'oracle' && c.type === 'datetime') return `TIMESTAMP '${text.replace('T', ' ')}'`;
    if (c.type === 'datetime') return `'${text.replace('T', ' ')}'`;
    return `${d === 'sqlserver' && c.type === 'text' ? 'N' : ''}'${text}'`;
  };
  const out: string[] = [];
  if (o.drop) out.push(d === 'oracle' ? `DROP TABLE ${table};` : `DROP TABLE IF EXISTS ${table};`);
  if (o.create !== false) out.push(`CREATE TABLE ${table} (\n${names.map((n, i) => `  ${q(n)} ${typeName(info[i])}${info[i].nullable || info[i].type === 'empty' ? '' : ' NOT NULL'}`).join(',\n')}\n);`);
  const cols = names.map(q).join(', ');
  const batch = d === 'oracle' ? 1 : Math.max(1, Math.min(1000, Math.floor(o.batch ?? 500)));
  for (let i = 0; i < data.length; i += batch) {
    const tuples = data.slice(i, i + batch).map((r) => `(${names.map((_, c) => lit(r[c] ?? null, info[c])).join(', ')})`);
    out.push(`INSERT INTO ${table} (${cols}) VALUES${tuples.length > 1 ? `\n  ${tuples.join(',\n  ')}` : ` ${tuples[0]}`};`);
  }
  return out.join('\n\n') + '\n';
}

/** A valid XML element name made from any text. */
export function xmlName(s: string, fallback = 'field'): string {
  const n = s.trim().replace(/[^\p{L}\p{N}_.-]+/gu, '_').replace(/^_+|_+$/g, '');
  return !n ? fallback : /^[\p{L}_]/u.test(n) && !/^xml/i.test(n) ? n : `_${n}`;
}
export function toXml(rows: Plain[][], o: { header?: boolean; root?: string; row?: string; attributes?: boolean; declaration?: boolean } = {}): string {
  const { columns, data } = withHeader(rows, o.header !== false);
  const root = xmlName(o.root || 'rows', 'rows'), row = xmlName(o.row || 'row', 'row');
  const names: string[] = [];
  for (const c of columns) { const base = xmlName(c); let n = base; for (let i = 2; names.includes(n); i++) n = `${base}_${i}`; names.push(n); }
  const lines = data.filter((r) => r.some((v) => v != null && v !== '')).map((r) => (o.attributes
    ? `  <${row}${names.map((n, i) => (r[i] == null ? '' : ` ${n}="${escXml(str(r[i]))}"`)).join('')}/>`
    : `  <${row}>\n${names.map((n, i) => (r[i] == null || r[i] === '' ? `    <${n}/>` : `    <${n}>${escXml(str(r[i]))}</${n}>`)).join('\n')}\n  </${row}>`));
  return `${o.declaration === false ? '' : '<?xml version="1.0" encoding="UTF-8"?>\n'}<${root}>\n${lines.join('\n')}${lines.length ? '\n' : ''}</${root}>\n`;
}

// ---- text formats in -----------------------------------------------------------------------------
/** Rows of every `<table>` in an HTML document. Cells that span columns or rows are repeated as blanks. */
export function htmlTables(html: string): { name: string; rows: string[][] }[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: { name: string; rows: string[][] }[] = [];
  doc.querySelectorAll('table').forEach((table, t) => {
    if (table.parentElement?.closest('table') && !table.querySelector('table')) { /* a nested table is still read on its own */ }
    const rows: string[][] = [];
    const carry: number[] = [];
    Array.from(table.rows).forEach((tr) => {
      if (tr.closest('table') !== table) return;
      const row: string[] = [];
      let c = 0;
      const skip = () => { while (carry[c] > 0) { carry[c]--; row[c] = ''; c++; } };
      for (const cell of Array.from(tr.cells)) {
        skip();
        const copy = cell.cloneNode(true) as HTMLElement;
        copy.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
        copy.querySelectorAll('script,style').forEach((b) => b.remove());
        const text = (copy.textContent ?? '').replace(/ /g, ' ').replace(/[ \t]*\n[ \t]*/g, '\n').replace(/[ \t]+/g, ' ').trim();
        const cs = Math.max(1, Math.min(500, cell.colSpan || 1)), rs = Math.max(1, Math.min(5000, cell.rowSpan || 1));
        for (let k = 0; k < cs; k++) { row[c] = k === 0 ? text : ''; if (rs > 1) carry[c] = rs - 1; c++; }
      }
      skip();
      rows.push(row);
    });
    if (rows.some((r) => r.some((v) => v))) out.push({ name: table.caption?.textContent?.trim() || table.getAttribute('id') || `Table ${t + 1}`, rows });
  });
  return out;
}

/** Pipe tables in Markdown text. Inline formatting marks are removed from the cell text. */
export function markdownTables(md: string): { name: string; rows: string[][] }[] {
  const split = (line: string) => {
    const cells: string[] = [];
    let cur = '', code = false;
    const s = line.trim().replace(/^\|/, '').replace(/\|\s*$/, '');
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '\\' && s[i + 1] === '|') { cur += '|'; i++; }
      else if (ch === '`') { code = !code; cur += ch; }
      else if (ch === '|' && !code) { cells.push(cur); cur = ''; }
      else cur += ch;
    }
    cells.push(cur);
    return cells.map((c) => c.trim().replace(/<br\s*\/?>/gi, '\n').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/(?<![\w*])([*_])(?!\s)(.+?)(?<!\s)\1(?![\w*])/g, '$2').replace(/~~(.+?)~~/g, '$1').replace(/`([^`]*)`/g, '$1').replace(/\\([\\`*_{}[\]()#+\-.!|])/g, '$1'));
  };
  const isRule = (l: string) => /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/.test(l) && l.includes('-');
  const lines = md.split(/\r?\n/);
  const out: { name: string; rows: string[][] }[] = [];
  let heading = '';
  for (let i = 0; i < lines.length; i++) {
    const h = /^#{1,6}\s+(.*?)\s*#*$/.exec(lines[i]);
    if (h) { heading = h[1]; continue; }
    if (lines[i].includes('|') && i + 1 < lines.length && isRule(lines[i + 1])) {
      const rows = [split(lines[i])];
      let j = i + 2;
      for (; j < lines.length && lines[j].trim() && lines[j].includes('|'); j++) rows.push(split(lines[j]));
      out.push({ name: heading || `Table ${out.length + 1}`, rows });
      heading = '';
      i = j - 1;
    }
  }
  return out;
}

/** Flatten nested objects to one level with dotted keys; arrays of plain values are joined with ", ". */
export function flatten(v: unknown, prefix = '', out: Record<string, Plain> = {}): Record<string, Plain> {
  if (v == null || typeof v !== 'object') { out[prefix || 'value'] = v == null ? null : (v as Plain); return out; }
  if (Array.isArray(v)) { out[prefix || 'value'] = v.every((x) => x == null || typeof x !== 'object') ? v.map((x) => (x == null ? '' : String(x))).join(', ') : JSON.stringify(v); return out; }
  const keys = Object.keys(v as object);
  if (!keys.length && prefix) out[prefix] = null;
  for (const k of keys) flatten((v as Record<string, unknown>)[k], prefix ? `${prefix}.${k}` : k, out);
  return out;
}
/** JSON to one or more tables: an array of objects or arrays is one table, an object of such arrays is one table per key. */
export function jsonTables(value: unknown): { name: string; rows: Plain[][] }[] {
  const table = (arr: unknown[]): Plain[][] => {
    if (arr.every((r) => Array.isArray(r))) return (arr as unknown[][]).map((r) => r.map((v) => (v == null ? null : typeof v === 'object' ? JSON.stringify(v) : (v as Plain))));
    const flat = arr.map((r) => flatten(r));
    const cols: string[] = [];
    for (const r of flat) for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k);
    return [cols, ...flat.map((r) => cols.map((c) => r[c] ?? null))];
  };
  if (Array.isArray(value)) return [{ name: 'Sheet1', rows: table(value) }];
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length && entries.every(([, v]) => Array.isArray(v))) return entries.map(([k, v]) => ({ name: k, rows: table(v as unknown[]) }));
    return [{ name: 'Sheet1', rows: table([value]) }];
  }
  throw new Error('The JSON must be an array of rows, or an object with one array of rows per sheet.');
}
