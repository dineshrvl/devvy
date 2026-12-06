/**
 * Table comparison for Data Compare: reads CSV, TSV, Excel and JSON files into tables, infers
 * each column's type, and compares schema and rows. Pure functions (the readers take the
 * parsing libraries as arguments), used by tableCompare.worker.js and by tests.
 */

const isEmpty = (v) => v === null || v === undefined || v === '';
const NUMERIC = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;

const pad = (n) => String(n).padStart(2, '0');
/** Parts of a date ({ y, m, d, H, M, S }) as text: date only when the time is midnight. */
export function dateToText(p) {
  const date = `${p.y}-${pad(p.m)}-${pad(p.d)}`;
  const S = Math.round(p.S || 0);
  if (!p.H && !p.M && !S) return date;
  return `${date}T${pad(p.H)}:${pad(p.M)}:${pad(S)}`;
}

export function valueType(v) {
  if (isEmpty(v)) return 'empty';
  if (typeof v === 'boolean') return 'boolean';
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number';
  if (typeof v === 'object') return 'json';
  const s = String(v).trim();
  if (NUMERIC.test(s)) return /^[+-]?\d+$/.test(s) && !(s.length > 1 && /^[+-]?0\d/.test(s)) ? 'integer' : /^[+-]?0\d/.test(s) ? 'text' : 'number';
  if (/^(true|false)$/i.test(s)) return 'boolean';
  if (ISO_DATE.test(s)) return 'date';
  if (ISO_DATETIME.test(s)) return 'datetime';
  return 'text';
}

/** Rows as objects -> { name, columns, rows } with every row holding every column. */
export function makeTable(name, rows, columns) {
  const cols = columns ? [...columns] : [];
  const seen = new Set(cols);
  if (!columns) for (const r of rows) for (const k of Object.keys(r || {})) if (!seen.has(k)) { seen.add(k); cols.push(k); }
  return { name, columns: cols, rows };
}

export function inferSchema(table) {
  return table.columns.map((name, position) => {
    const counts = {};
    let nulls = 0, maxLength = 0, sample, leadingZero = false;
    const distinct = new Set();
    for (const r of table.rows) {
      const v = r[name];
      const t = valueType(v);
      if (t === 'empty') { nulls++; continue; }
      counts[t] = (counts[t] || 0) + 1;
      const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
      if (t === 'text' && /^0\d+$/.test(s.trim())) leadingZero = true;
      if (s.length > maxLength) maxLength = s.length;
      if (sample === undefined) sample = s;
      if (distinct.size <= 100000) distinct.add(s);
    }
    const kinds = Object.keys(counts);
    let type = 'empty';
    if (kinds.length === 1) type = kinds[0];
    // codes such as postal codes: some start with a zero, so the whole column is text
    else if (leadingZero && kinds.every((k) => k === 'text' || k === 'integer')) type = 'text';
    else if (kinds.length === 2 && counts.integer && counts.number) type = 'number';
    else if (kinds.length === 2 && counts.date && counts.datetime) type = 'datetime';
    else if (kinds.length > 1) type = 'mixed';
    const filled = table.rows.length - nulls;
    return { name, position, type, kinds: counts, nulls, nullable: nulls > 0, maxLength, sample: sample ?? '', distinct: distinct.size, unique: filled > 0 && distinct.size === filled && distinct.size <= 100000 };
  });
}

const nameKey = (n, ci) => (ci ? String(n).trim().toLowerCase() : String(n));

/** Column-by-column comparison of two schemas. */
export function compareSchemas(left, right, { ignoreColumnCase = false } = {}) {
  const rByKey = new Map(right.map((c) => [nameKey(c.name, ignoreColumnCase), c]));
  const used = new Set();
  const rows = [];
  for (const l of left) {
    const r = rByKey.get(nameKey(l.name, ignoreColumnCase));
    if (!r) { rows.push({ column: l.name, status: 'only-left', left: l, right: null, notes: ['Missing on the right'] }); continue; }
    used.add(r.name);
    const notes = [];
    if (l.type !== r.type && l.type !== 'empty' && r.type !== 'empty') notes.push(`Type: ${l.type} vs ${r.type}`);
    if (l.nullable !== r.nullable) notes.push(`Empty values: ${l.nulls} vs ${r.nulls}`);
    if (l.name !== r.name) notes.push(`Name case: ${l.name} vs ${r.name}`);
    if (l.position !== r.position) notes.push(`Position: ${l.position + 1} vs ${r.position + 1}`);
    const typeDiffers = notes.some((n) => n.startsWith('Type'));
    rows.push({ column: l.name, rightColumn: r.name, status: typeDiffers ? 'type-differs' : notes.length ? 'differs' : 'same', left: l, right: r, notes });
  }
  for (const r of right) if (!used.has(r.name)) rows.push({ column: r.name, status: 'only-right', left: null, right: r, notes: ['Missing on the left'] });
  const count = (s) => rows.filter((x) => x.status === s).length;
  return { rows, summary: { same: count('same'), differs: count('differs'), typeDiffers: count('type-differs'), onlyLeft: count('only-left'), onlyRight: count('only-right') } };
}

function normaliser({ ignoreCase, trim = true, tolerance = 0 }) {
  const text = (v) => {
    if (isEmpty(v)) return '';
    let s = typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (trim) s = s.trim();
    if (ignoreCase) s = s.toLowerCase();
    return s;
  };
  const numeric = (v) => (typeof v === 'number' ? v : typeof v === 'string' && NUMERIC.test(v.trim()) && !/^[+-]?0\d/.test(v.trim()) ? Number(v) : NaN);
  const equal = (a, b) => {
    if (a === b) return true;
    const x = numeric(a), y = numeric(b);
    if (!Number.isNaN(x) && !Number.isNaN(y)) return x === y || Math.abs(x - y) <= tolerance;
    const s = text(a), t = text(b);
    if (s === t) return true;
    return /^(true|false)$/i.test(s) && s.toLowerCase() === t.toLowerCase();
  };
  /** Text that is the same for values `equal` treats as the same (tolerance aside). */
  const canon = (v) => { const n = numeric(v); return Number.isNaN(n) ? text(v) : String(n); };
  return { text, equal, canon };
}

const ID_NAME = [/^_?id$/i, /(^|_)(uuid|guid)$/i, /(_id|Id|ID)$/, /^(key|code|sku|email|username)$/i];
/** A column that identifies rows on both sides: same name, unique and never empty in both. */
export function detectKeyColumns(left, right, leftSchema, rightSchema) {
  const rs = new Map(rightSchema.map((c) => [c.name, c]));
  const ok = leftSchema.filter((c) => c.unique && !c.nullable && rs.get(c.name)?.unique && !rs.get(c.name).nullable);
  if (!ok.length) return [];
  const rank = (n) => { const i = ID_NAME.findIndex((re) => re.test(n)); return i < 0 ? ID_NAME.length : i; };
  ok.sort((a, b) => rank(a.name) - rank(b.name) || a.position - b.position);
  return [ok[0].name];
}

/**
 * Row comparison. With key columns rows are paired by key and compared cell by cell; without,
 * whole rows are matched as a multiset (so only "only in left / right" can be reported).
 */
export function compareRows(left, right, opts = {}) {
  const n = normaliser(opts);
  const rightCols = new Set(right.columns);
  const ignore = new Set(opts.ignoreColumns || []);
  const common = left.columns.filter((c) => rightCols.has(c) && !ignore.has(c));
  const keys = (opts.keys || []).filter((k) => left.columns.includes(k) && rightCols.has(k));
  const missingKeys = (opts.keys || []).filter((k) => !keys.includes(k));
  const out = { keys, missingKeys, comparedColumns: common, mode: keys.length ? 'key' : 'row', same: 0, changed: [], cellChanges: 0, onlyLeft: [], onlyRight: [], duplicateKeys: { left: 0, right: 0 }, byColumn: {} };
  if (missingKeys.length) return out;

  if (!keys.length) {
    const sig = (r) => common.map((c) => n.canon(r[c])).join('\u0001');
    const bag = new Map();
    for (const r of right.rows) { const s = sig(r); const list = bag.get(s); if (list) list.push(r); else bag.set(s, [r]); }
    for (const r of left.rows) { const list = bag.get(sig(r)); if (list && list.length) { list.pop(); out.same++; } else out.onlyLeft.push(r); }
    for (const list of bag.values()) for (const r of list) out.onlyRight.push(r);
    return out;
  }

  const keyOf = (r) => keys.map((k) => n.canon(r[k])).join('\u0001');
  const rIndex = new Map();
  for (const r of right.rows) { const k = keyOf(r); if (rIndex.has(k)) out.duplicateKeys.right++; else rIndex.set(k, r); }
  const seen = new Set();
  const valueCols = common.filter((c) => !keys.includes(c));
  for (const l of left.rows) {
    const k = keyOf(l);
    if (seen.has(k)) { out.duplicateKeys.left++; continue; }
    seen.add(k);
    const r = rIndex.get(k);
    if (!r) { out.onlyLeft.push(l); continue; }
    rIndex.delete(k);
    let cells = null;
    for (const c of valueCols) {
      if (n.equal(l[c], r[c])) continue;
      (cells || (cells = [])).push({ column: c, left: l[c] ?? null, right: r[c] ?? null });
      out.byColumn[c] = (out.byColumn[c] || 0) + 1;
    }
    if (cells) { out.changed.push({ key: keys.map((x) => l[x]), cells }); out.cellChanges += cells.length; } else out.same++;
  }
  for (const r of rIndex.values()) out.onlyRight.push(r);
  return out;
}

/* ---- readers ------------------------------------------------------------------------------ */

const ext = (name) => (/\.([^.]+)$/.exec(name || '') || [])[1]?.toLowerCase() || '';

/** Guess the delimiter of delimited text from its first lines. */
export function detectDelimiter(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 20);
  let best = ',', bestScore = 0;
  for (const d of [',', ';', '\t', '|']) {
    const counts = lines.map((l) => { let c = 0, q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === d && !q) c++; } return c; });
    if (!counts.length || counts[0] === 0) continue;
    const steady = counts.filter((c) => c === counts[0]).length / counts.length;
    const score = steady * counts[0];
    if (score > bestScore) { bestScore = score; best = d; }
  }
  return best;
}

export function tablesFromJson(value, fileName = 'data') {
  const asRows = (v) => (Array.isArray(v) ? v.map((r) => (r && typeof r === 'object' && !Array.isArray(r) ? r : { value: r })) : null);
  if (Array.isArray(value)) return [makeTable(fileName, asRows(value))];
  if (value && typeof value === 'object') {
    const lists = Object.entries(value).filter(([, v]) => Array.isArray(v) && v.length && v.every((x) => x && typeof x === 'object'));
    if (lists.length) return lists.map(([k, v]) => makeTable(k, asRows(v)));
    return [makeTable(fileName, [value])];
  }
  throw new Error('The JSON file must hold an array of records, or an object whose values are arrays of records.');
}

/**
 * Read a file into tables. `libs` = { Papa, XLSX } (passed in so the page does not load them).
 * CSV/TSV/text: one table. Excel/ODS: one per sheet. JSON / JSON Lines: one per array of records.
 */
export async function readTables(file, libs) {
  const e = ext(file.name);
  const base = file.name.replace(/\.[^.]+$/, '');
  if (['xlsx', 'xlsm', 'xlsb', 'xls', 'ods'].includes(e)) {
    const { XLSX } = libs;
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellNF: true });
    const tables = wb.SheetNames.map((name) => {
      const ws = wb.Sheets[name];
      // Date cells are numbers with a date format: write them as text so both sides compare alike.
      for (const addr in ws) {
        if (addr[0] === '!') continue;
        const c = ws[addr];
        if (c && c.t === 'n' && c.z && XLSX.SSF.is_date(String(c.z))) {
          const parts = XLSX.SSF.parse_date_code(c.v);
          if (parts) { c.t = 's'; c.v = dateToText(parts); delete c.w; delete c.z; }
        }
      }
      const rows = XLSX.utils.sheet_to_json(ws, { defval: null, raw: true });
      const header = libs.XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, range: 0, blankrows: false })[0];
      return makeTable(name, rows, rows.length ? undefined : (header || []).map(String));
    });
    if (!tables.length) throw new Error(`${file.name} has no sheets.`);
    return tables;
  }
  const text = (await file.text()).replace(/^﻿/, '');
  if (e === 'json') {
    let v;
    try { v = JSON.parse(text); } catch (err) { throw new Error(`${file.name} is not valid JSON: ${err.message}`); }
    return tablesFromJson(v, base);
  }
  if (e === 'jsonl' || e === 'ndjson') {
    const rows = text.split(/\r?\n/).filter((l) => l.trim()).map((l, i) => { try { return JSON.parse(l); } catch (err) { throw new Error(`${file.name}, line ${i + 1}: ${err.message}`); } });
    return tablesFromJson(rows, base);
  }
  const delimiter = e === 'tsv' ? '\t' : detectDelimiter(text.slice(0, 20000));
  const parsed = libs.Papa.parse(text, { header: true, delimiter, skipEmptyLines: 'greedy', dynamicTyping: false });
  const fatal = parsed.errors.find((x) => x.type === 'Quotes');
  if (fatal) throw new Error(`${file.name}, row ${fatal.row + 2}: ${fatal.message}`);
  const columns = (parsed.meta.fields || []).filter((f) => f !== '');
  if (!columns.length) throw new Error(`${file.name} has no header row.`);
  return [makeTable(base, parsed.data, columns)];
}

/* ---- exports ------------------------------------------------------------------------------ */

const csvCell = (v) => {
  let s = isEmpty(v) ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !NUMERIC.test(s)) s = "'" + s; // do not let a spreadsheet read a value as a formula
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (columns, rows) => [columns, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');

export function schemaCsv(schemaDiff) {
  return toCsv(['column', 'status', 'left type', 'right type', 'left empty', 'right empty', 'notes'],
    schemaDiff.rows.map((r) => [r.column, r.status, r.left?.type ?? '', r.right?.type ?? '', r.left?.nulls ?? '', r.right?.nulls ?? '', r.notes.join('; ')]));
}
export function changesCsv(rowDiff) {
  const rows = [];
  for (const ch of rowDiff.changed) for (const c of ch.cells) rows.push([...ch.key, c.column, c.left, c.right]);
  return toCsv([...rowDiff.keys, 'column', 'left', 'right'], rows);
}
export const rowsCsv = (columns, rows) => toCsv(columns, rows.map((r) => columns.map((c) => r[c])));

/**
 * A pasted table as a File the reader understands. JSON (an array or object) becomes .json, text
 * with tabs (cells copied from a spreadsheet) becomes .tsv, anything else is read as CSV with
 * the delimiter detected. Returns null when there is nothing to read.
 */
export function pastedTableFile(text, side = 'left') {
  const t = String(text ?? '').replace(/^\uFEFF/, '');
  if (!t.trim()) return null;
  const head = t.trimStart();
  let ext = 'csv', type = 'text/csv';
  if (/^[[{]/.test(head)) { ext = 'json'; type = 'application/json'; }
  else if (head.split(/\r?\n/, 1)[0].includes('\t')) { ext = 'tsv'; type = 'text/tab-separated-values'; }
  return new File([t], `pasted-${side}.${ext}`, { type });
}
