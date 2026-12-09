/**
 * Rows of named values from a CSV, Excel or JSON file (or pasted CSV), and text templates filled from one row:
 * "{name}", "{dob|date:DDMMYYYY}", "{name|upper|first:4}". Shared by the "one row, one output" tools
 * (label sheets, certificates, per-file PDF passwords). No UI and no heavy imports at the top.
 */
export type Row = Record<string, unknown>;
export interface Table { columns: string[]; rows: Row[]; note: string }

/** Read a data file (CSV, TSV, Excel, ODS, JSON) or pasted CSV text into rows. */
export async function readTable(src: File | string): Promise<Table> {
  const { readData } = await import('~/tools/office/_mail');
  const file = typeof src === 'string' ? new File([src], 'pasted.csv', { type: 'text/csv' }) : src;
  const d = await readData(file);
  const rows = d.rows.filter((r) => Object.values(r).some((v) => String(v ?? '').trim() !== ''));
  return { columns: d.columns, rows, note: d.note };
}

/** A column name reduced for matching: "Employee ID" and "employee_id" are the same column. */
export const columnKey = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** The value of a column in a row, matching the name loosely. Undefined when there is no such column. */
export function cell(row: Row, name: string): string | undefined {
  if (name in row) return row[name] == null ? '' : String(row[name]);
  const want = columnKey(name);
  for (const k of Object.keys(row)) if (columnKey(k) === want) return row[k] == null ? '' : String(row[k]);
  return undefined;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * A calendar date from the ways people type one: 1990-03-12, 12/03/1990, 12-03-1990, 12.03.1990, 12 Mar 1990,
 * Mar 12, 1990, 19900312 or an Excel day number. Slash and dash dates are read day first (12/03 is 12 March)
 * (or month first with `monthFirst`), unless that cannot be a date and the other order can.
 */
export function parseDate(src: string, monthFirst = false): { y: number; m: number; d: number } | null {
  const s = String(src ?? '').trim();
  if (!s) return null;
  const ok = (y: number, m: number, d: number) => {
    if (y < 100) y += y >= 50 ? 1900 : 2000;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? { y, m, d } : null;
  };
  let r: RegExpExecArray | null;
  if ((r = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/.exec(s))) return ok(+r[1], +r[2], +r[3]);
  if ((r = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(s))) {
    const a = +r[1], b = +r[2];
    let day = a, month = b;
    if (monthFirst ? !(a > 12 && b <= 12) : b > 12 && a <= 12) { day = b; month = a; }
    return ok(+r[3], month, day);
  }
  if ((r = /^(\d{1,2})[\s-]*([A-Za-z]{3,9})[\s,-]*(\d{2,4})$/.exec(s))) { const m = MONTHS.indexOf(r[2].slice(0, 3).toLowerCase()); return m < 0 ? null : ok(+r[3], m + 1, +r[1]); }
  if ((r = /^([A-Za-z]{3,9})[\s-]*(\d{1,2})(?:st|nd|rd|th)?[\s,-]*(\d{2,4})$/.exec(s))) { const m = MONTHS.indexOf(r[1].slice(0, 3).toLowerCase()); return m < 0 ? null : ok(+r[3], m + 1, +r[2]); }
  if ((r = /^(\d{4})(\d{2})(\d{2})$/.exec(s))) return ok(+r[1], +r[2], +r[3]);
  if (/^\d{4,5}(\.\d+)?$/.test(s)) {
    // Excel day number (1900 date system): day 1 is 1900-01-01, with Excel's phantom 29 February 1900.
    const n = Math.floor(Number(s));
    if (n < 61 || n > 80000) return null;
    const dt = new Date(Date.UTC(1899, 11, 30) + n * 86400000);
    return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
  }
  return null;
}

/** A date written in a pattern made of DD, D, MM, M, MMM, YYYY and YY, with any other characters kept. */
export function formatDate(dt: { y: number; m: number; d: number }, pattern: string): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return pattern.replace(/YYYY|YY|MMM|MM|M|DD|D/g, (t) => {
    switch (t) {
      case 'YYYY': return String(dt.y);
      case 'YY': return two(dt.y % 100);
      case 'MMM': { const m = MONTHS[dt.m - 1]; return m[0].toUpperCase() + m.slice(1); }
      case 'MM': return two(dt.m);
      case 'M': return String(dt.m);
      case 'DD': return two(dt.d);
      default: return String(dt.d);
    }
  });
}

export const FILTER_HELP = 'Filters after a bar change the value: upper, lower, title, trim, nospace, digits, first:4, last:4, date:DDMMYYYY (also DD-MM-YYYY, YYYYMMDD, DDMM, DD MMM YYYY).';

function applyFilter(v: string, name: string, arg: string | undefined, column: string): string {
  switch (name) {
    case 'upper': return v.toUpperCase();
    case 'lower': return v.toLowerCase();
    case 'title': return v.toLowerCase().replace(/(^|[\s\-'])(\p{L})/gu, (_m, a, b) => a + b.toUpperCase());
    case 'trim': return v.trim();
    case 'nospace': return v.replace(/\s+/g, '');
    case 'digits': return v.replace(/\D+/g, '');
    case 'first': return [...v].slice(0, Math.max(0, Number(arg) || 0)).join('');
    case 'last': { const n = Math.max(0, Number(arg) || 0); return n ? [...v].slice(-n).join('') : ''; }
    case 'date': {
      if (!v.trim()) return '';
      const dt = parseDate(v);
      if (!dt) throw new Error(`"${v}" in column ${column} is not a date that can be read. Write dates as 1990-03-12 or 12/03/1990.`);
      return formatDate(dt, arg || 'DDMMYYYY');
    }
    default: throw new Error(`Unknown filter "${name}". ${FILTER_HELP}`);
  }
}

/** The {placeholders} a template uses, without filters. "n" (the row number) is left out. */
export function templateFields(tpl: string): string[] {
  const out: string[] = [];
  for (const m of tpl.matchAll(/\{([^{}|]+)(?:\|[^{}]*)?\}/g)) { const k = m[1].trim(); if (k && k !== 'n' && !out.includes(k)) out.push(k); }
  return out;
}

/**
 * Fill "{column}" and "{column|filter:arg|filter}" from a row. {n} is the row number from 1.
 * A column that does not exist is an error naming it, so a typo is not silently printed as nothing.
 */
export function fillRow(tpl: string, row: Row, n = 1): string {
  return tpl.replace(/\{([^{}]+)\}/g, (_m, inner: string) => {
    const [head, ...filters] = inner.split('|').map((s) => s.trim());
    if (head === 'n') return String(n);
    const v = cell(row, head);
    if (v === undefined) throw new Error(`There is no column named "${head}". Columns: ${Object.keys(row).join(', ') || 'none'}.`);
    return filters.reduce((acc, f) => { const [name, ...rest] = f.split(':'); return applyFilter(acc, name.trim().toLowerCase(), rest.length ? rest.join(':').trim() : undefined, head); }, v);
  });
}

/** A safe file name from any text: no path or reserved characters, at most 120 characters. */
export function safeFileName(s: string, fallback: string): string {
  const clean = String(s ?? '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-').replace(/\s+/g, ' ').replace(/^[\s.-]+|[\s.]+$/g, '').slice(0, 120).trim();
  return clean || fallback;
}

/** Make names unique by adding -2, -3 before the extension. */
export function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((n) => { const k = n.toLowerCase(), c = (seen.get(k) ?? 0) + 1; seen.set(k, c); return c === 1 ? n : n.replace(/(\.[^.]*)?$/, `-${c}$1`); });
}
