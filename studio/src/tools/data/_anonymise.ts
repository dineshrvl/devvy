/**
 * Column-by-column anonymisation of a table: hash, mask, pseudonym, date shift, generalise and
 * small-cell suppression, plus a k-anonymity check on the columns that could identify a person in
 * combination. Pure functions over a { columns, rows } table; the screen is anonymise.ts.
 */
import { maskKeep } from '~/tools/_shared/ids';
import { columnIndex, type Table } from './_csv';

export type Method =
  | { kind: 'keep' } | { kind: 'drop' } | { kind: 'clear' }
  | { kind: 'hash' }
  | { kind: 'mask'; first: number; last: number }
  | { kind: 'pseudonym' }
  | { kind: 'shift' }
  | { kind: 'band'; width: number; top?: number }
  | { kind: 'prefix'; n: number } | { kind: 'zip3' } | { kind: 'outward' }
  | { kind: 'month' } | { kind: 'year' }
  | { kind: 'round'; to: number }
  | { kind: 'suppress'; k: number };
export interface Rule { column: string; method: Method }

/** The methods, as written in the rules, with what each does. */
export const METHODS: [string, string][] = [
  ['keep', 'leave the column as it is'],
  ['drop', 'remove the column'],
  ['clear', 'empty every cell'],
  ['hash', 'salted SHA-256: the same value always gives the same code with the same salt'],
  ['mask F L', 'hide all but the first F and last L letters and digits (mask 0 4)'],
  ['pseudonym', 'a made-up value, the same for the same input in this run (names, emails, IDs)'],
  ['shift', 'move dates by a random number of days per person, so intervals stay true'],
  ['band W [TOP]', 'numbers into bands of W (30-39); TOP and above become one band (band 10 90 gives 90+)'],
  ['prefix N', 'keep the first N letters and digits (postcode, phone area)'],
  ['zip3', 'US ZIP code to its first 3 digits, and 000 for the 17 sparsely populated areas HIPAA names'],
  ['outward', 'UK postcode to its outward code (SW1A 1AA to SW1A)'],
  ['month', 'dates to year and month (2024-03)'],
  ['year', 'dates to the year (2024)'],
  ['round N', 'numbers to the nearest N (round 1000)'],
  ['suppress K', 'counts from 1 to K-1 become <K (small-cell suppression)'],
];

export function parseMethod(s: string): Method {
  const [name, ...args] = s.trim().toLowerCase().split(/\s+/);
  const n = (i: number, label: string, min = 0) => {
    const v = Number(args[i]);
    if (!Number.isFinite(v) || v < min) throw new Error(`"${s.trim()}": ${label} must be a number${min ? ` of at least ${min}` : ''}.`);
    return v;
  };
  switch (name) {
    case 'keep': case 'drop': case 'clear': case 'hash': case 'pseudonym': case 'shift': case 'zip3': case 'outward': case 'month': case 'year':
      return { kind: name } as Method;
    case 'fake': case 'pseudonymise': case 'pseudonymize': return { kind: 'pseudonym' };
    case 'remove': case 'delete': return { kind: 'drop' };
    case 'mask': return { kind: 'mask', first: args.length ? n(0, 'the first count') : 0, last: args.length > 1 ? n(1, 'the last count') : 4 };
    case 'band': return { kind: 'band', width: args.length ? n(0, 'the band width', 1) : 10, top: args.length > 1 ? n(1, 'the top band') : undefined };
    case 'prefix': return { kind: 'prefix', n: args.length ? n(0, 'the count', 1) : 3 };
    case 'round': return { kind: 'round', to: args.length ? n(0, 'the step', 0.000001) : 10 };
    case 'suppress': return { kind: 'suppress', k: args.length ? n(0, 'the threshold', 2) : 5 };
    default: throw new Error(`"${s.trim()}" is not a method. Use one of: ${METHODS.map((m) => m[0].split(' ')[0]).join(', ')}.`);
  }
}
export const methodText = (m: Method): string => {
  switch (m.kind) {
    case 'mask': return `mask ${m.first} ${m.last}`;
    case 'band': return `band ${m.width}${m.top != null ? ` ${m.top}` : ''}`;
    case 'prefix': return `prefix ${m.n}`;
    case 'round': return `round ${m.to}`;
    case 'suppress': return `suppress ${m.k}`;
    default: return m.kind;
  }
};

/** Rules, one per line: "column: method". The column is a name or a number from 1. Lines starting with # are notes. */
export function parseRules(text: string): Rule[] {
  const out: Rule[] = [];
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const at = line.lastIndexOf(':');
    if (at <= 0) throw new Error(`"${line}" needs a column and a method, such as "email: hash".`);
    out.push({ column: line.slice(0, at).trim(), method: parseMethod(line.slice(at + 1)) });
  }
  return out;
}
export const rulesText = (rules: Rule[]) => rules.map((r) => `${r.column}: ${methodText(r.method)}`).join('\n');

const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
/** A first guess at a rule for each column, from its name and a look at its values. */
export function suggestRules(t: Table): Rule[] {
  return t.columns.map((column, i) => {
    const h = column.toLowerCase().replace(/[_\-.]+/g, ' ').trim();
    const has = (re: RegExp) => re.test(h);
    const values = t.rows.slice(0, 200).map((r) => (r[i] ?? '').trim()).filter(Boolean);
    const share = (re: RegExp) => (values.length ? values.filter((v) => re.test(v)).length / values.length : 0);
    let m: Method = { kind: 'keep' };
    if (has(/\b(e ?mail|mail)\b/) || share(EMAIL) > 0.8) m = { kind: 'pseudonym' };
    else if (has(/\b(dob|birth ?date|date of birth|birthday|born)\b/)) m = { kind: 'year' };
    else if (has(/\bage\b/)) m = { kind: 'band', width: 10, top: 90 };
    else if (has(/\b(zip|zip ?code)\b/)) m = { kind: 'zip3' };
    else if (has(/\b(post ?code|postal ?code|pin ?code|postcode)\b/)) m = { kind: 'prefix', n: 3 };
    else if (has(/\b(ssn|nino|aadhaar|passport|national|nhs|mrn|medical record|tax ?id|tin|pan|account|iban|card|licen[cs]e|ip|ip address|device)\b/)) m = { kind: 'hash' };
    else if (has(/\b(name|first|last|surname|given|full ?name|patient|customer|employee|contact|manager|user ?name|username)\b/)) m = { kind: 'pseudonym' };
    else if (has(/\b(phone|mobile|tel|telephone|cell|fax|whatsapp)\b/)) m = { kind: 'mask', first: 0, last: 2 };
    else if (has(/\b(address|street|addr|line ?1|line ?2|house|apartment|gps|lat|latitude|lon|lng|longitude|location)\b/)) m = { kind: 'drop' };
    else if (has(/\b(salary|income|wage|pay|compensation)\b/)) m = { kind: 'round', to: 1000 };
    else if (has(/\b(count|cases|patients|n|number of|freq|frequency)\b/) && share(/^\d+$/) > 0.8) m = { kind: 'suppress', k: 5 };
    else if (has(/\b(date|admitted|admission|discharged?|discharge|visit|appointment|dod|death|at|on)\b/) && share(DATE_ANY) > 0.6) m = { kind: 'shift' };
    else if (has(/\bid\b|\bid$/) && values.length) m = { kind: 'pseudonym' };
    return { column, method: m };
  });
}

// ---- dates ------------------------------------------------------------------------------------

const DATE_ANY = /^(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4})([T ].*)?$/;
export type DateOrder = 'dmy' | 'mdy';
interface ParsedDate { y: number; m: number; d: number; format: (y: number, m: number, d: number) => string }
const pad = (n: number, w = 2) => String(n).padStart(w, '0');
/** A date in a cell, and how to write a changed date back in the same layout. Times and zones are kept as written. */
export function parseDate(v: string, order: DateOrder = 'dmy'): ParsedDate | null {
  const s = v.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(.*)$/.exec(s);
  if (m && (!m[4] || /^[T ]\d/.test(m[4]))) {
    const [, y, mo, d, rest] = m;
    const wide = mo.length === 2 || d.length === 2;
    return valid(+y, +mo, +d, (Y, M, D) => `${pad(Y, 4)}-${wide ? pad(M) : M}-${wide ? pad(D) : D}${rest}`);
  }
  m = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4})(.*)$/.exec(s);
  if (m && (!m[5] || /^[T ,]\s*\d/.test(m[5]))) {
    const [, a, sep, b, y, rest] = m;
    const [d, mo] = order === 'mdy' ? [b, a] : [a, b];
    const w = a.length === 2;
    return valid(+y, +mo, +d, (Y, M, D) => {
      const [p, q] = order === 'mdy' ? [M, D] : [D, M];
      return `${w ? pad(p) : p}${sep}${w ? pad(q) : q}${sep}${Y}${rest}`;
    });
  }
  return null;
}
function valid(y: number, m: number, d: number, format: ParsedDate['format']): ParsedDate | null {
  if (m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return null;
  return { y, m, d, format };
}
export function shiftDate(p: ParsedDate, days: number): string {
  const t = new Date(Date.UTC(p.y, p.m - 1, p.d + days));
  return p.format(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

// ---- hashing and pseudonyms -------------------------------------------------------------------

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
export async function sha256Hex(s: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
}
/** A random salt: 16 bytes as hex. */
export const randomSalt = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, '0')).join('');

const GIVEN = ['Alex', 'Amara', 'Arjun', 'Beatriz', 'Chen', 'Dara', 'Elif', 'Emeka', 'Farah', 'Hana', 'Ivan', 'Jamal', 'Kenji', 'Leila', 'Lucas', 'Maya',
  'Mateo', 'Nadia', 'Noah', 'Olu', 'Priya', 'Rafael', 'Sara', 'Sven', 'Tomás', 'Wei', 'Yara', 'Zanele', 'Aiko', 'Omar', 'Ingrid', 'Kofi'];
const FAMILY = ['Adeyemi', 'Andersen', 'Bianchi', 'Costa', 'Dubois', 'Fischer', 'García', 'Haddad', 'Ito', 'Kaur', 'Kim', 'Kowalski', 'Mensah', 'Moreau',
  'Nakamura', 'Novak', 'Okafor', 'Park', 'Petrov', 'Quispe', 'Rossi', 'Sato', 'Silva', 'Singh', 'Smith', 'Tan', 'Walker', 'Wang', 'Yilmaz', 'Zhou', 'Nguyen', 'Murphy'];
/** The nth made-up value for a column (from 1). Names look like names, emails like emails, the rest like "Column 7". */
export function fakeValue(n: number, column: string, like: string): string {
  if (EMAIL.test(like)) return `person${n}@example.com`;
  if (/name|patient|customer|employee|contact|manager/i.test(column) && !/\d/.test(like)) {
    const i = n - 1, g = GIVEN[i % GIVEN.length], f = FAMILY[Math.floor(i / GIVEN.length) % FAMILY.length];
    const round = Math.floor(i / (GIVEN.length * FAMILY.length));
    const name = /\s/.test(like.trim()) ? `${g} ${f}` : /last|surname|family/i.test(column) ? f : g;
    return round ? `${name} ${round + 1}` : name;
  }
  return `${column.trim() || 'Value'} ${n}`;
}

// ---- the run ----------------------------------------------------------------------------------

export interface AnonOptions {
  salt: string;
  /** Characters of the hash to keep (8 to 64). */
  hashLength?: number;
  /** Largest date shift, in days, either way. */
  shiftDays?: number;
  /** The column that says which rows belong to one person, so their dates move together. */
  person?: string;
  dateOrder?: DateOrder;
  maskChar?: string;
  /** Columns that together could identify someone, and the smallest group allowed. */
  kColumns?: string;
  k?: number;
  kAction?: 'report' | 'suppress' | 'drop';
}
export interface ColumnReport { column: string; method: string; changed: number; skipped: number }
export interface AnonResult extends Table {
  report: ColumnReport[];
  warnings: string[];
  /** Original to pseudonym, per column, for a key file. */
  keys: [string, string, string][];
  smallGroups: { values: string[]; rows: number }[];
  rowsInSmallGroups: number;
  kColumns: string[];
}

export async function anonymise(t: Table, rules: Rule[], o: AnonOptions, signal?: AbortSignal): Promise<AnonResult> {
  const width = t.columns.length;
  const methods: Method[] = Array.from({ length: width }, () => ({ kind: 'keep' }));
  for (const r of rules) methods[columnIndex(t, r.column)] = r.method;
  const order = o.dateOrder ?? 'dmy';
  const hashLen = Math.max(8, Math.min(64, o.hashLength ?? 16));
  const maxShift = Math.max(1, Math.round(o.shiftDays ?? 365));
  const personCol = o.person?.trim() ? columnIndex(t, o.person) : -1;
  const report: ColumnReport[] = t.columns.map((column, i) => ({ column, method: methodText(methods[i]), changed: 0, skipped: 0 }));
  const rows = t.rows.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''));

  // Pass 1: hashes (async), one per distinct value and column.
  const hashes = new Map<string, string>();
  for (let c = 0; c < width; c++) {
    if (methods[c].kind !== 'hash') continue;
    for (const r of rows) {
      const v = r[c];
      if (v === '' || hashes.has(`${c}\u0000${v}`)) continue;
      hashes.set(`${c}\u0000${v}`, (await sha256Hex(o.salt + v)).slice(0, hashLen));
    }
    signal?.throwIfAborted();
  }
  // Date shifts: one offset per person (or one for the whole table), from the salt.
  const offsets = new Map<string, number>();
  const needShift = methods.some((m) => m.kind === 'shift');
  const offsetOf = async (person: string) => {
    let d = offsets.get(person);
    if (d === undefined) {
      const h = parseInt((await sha256Hex(`${o.salt}\u0000shift\u0000${person}`)).slice(0, 8), 16);
      const mag = 1 + (h % maxShift);
      d = (h >>> 31) & 1 ? -mag : mag;
      offsets.set(person, d);
    }
    return d;
  };
  const rowOffset: number[] = [];
  if (needShift) for (const r of rows) rowOffset.push(await offsetOf(personCol >= 0 ? r[personCol] : ''));

  const pseud = new Map<number, Map<string, string>>();
  const keys: [string, string, string][] = [];
  const ZIP3_SPARSE = new Set(['036', '059', '063', '102', '203', '556', '692', '790', '821', '823', '830', '831', '878', '879', '884', '890', '893']);
  const num = (v: string) => { const x = Number(v.replace(/[,\s]/g, '')); return v.trim() !== '' && Number.isFinite(x) ? x : null; };

  rows.forEach((r, ri) => {
    for (let c = 0; c < width; c++) {
      const v = r[c], m = methods[c], rep = report[c];
      if (m.kind === 'keep' || m.kind === 'drop') continue;
      if (v.trim() === '') continue;
      let out: string | null = v;
      switch (m.kind) {
        case 'clear': out = ''; break;
        case 'hash': out = hashes.get(`${c}\u0000${v}`)!; break;
        case 'mask': out = maskKeep(v, m.first, m.last, o.maskChar || '*'); break;
        case 'pseudonym': {
          let map = pseud.get(c);
          if (!map) pseud.set(c, (map = new Map()));
          const key = v.trim().toLowerCase();
          out = map.get(key) ?? null;
          if (out === null) { out = fakeValue(map.size + 1, t.columns[c], v); map.set(key, out); keys.push([t.columns[c], v, out]); }
          break;
        }
        case 'shift': { const p = parseDate(v, order); out = p ? shiftDate(p, rowOffset[ri]) : null; break; }
        case 'month': case 'year': { const p = parseDate(v, order); out = p ? (m.kind === 'year' ? String(p.y) : `${p.y}-${pad(p.m)}`) : null; break; }
        case 'band': {
          const x = num(v);
          if (x === null) { out = null; break; }
          if (m.top != null && x >= m.top) { out = `${m.top}+`; break; }
          const lo = Math.floor(x / m.width) * m.width;
          out = m.width === 1 ? String(lo) : `${lo}-${lo + m.width - 1}`;
          break;
        }
        case 'prefix': out = v.replace(/[^\p{L}\p{N}]/gu, '').slice(0, m.n); break;
        case 'zip3': { const z = /^\s*(\d{3})\d{2}(?:-?\d{4})?\s*$/.exec(v); out = z ? (ZIP3_SPARSE.has(z[1]) ? '000' : z[1]) : null; break; }
        case 'outward': { const s = v.trim().toUpperCase().replace(/\s+/g, ' '); out = /^[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}$/.test(s) ? (s.includes(' ') ? s.split(' ')[0] : s.slice(0, -3)) : null; break; }
        case 'round': { const x = num(v); out = x === null ? null : String(Math.round(x / m.to) * m.to); break; }
        case 'suppress': { const x = num(v); out = x === null ? v : x > 0 && x < m.k ? `<${m.k}` : v; break; }
      }
      if (out === null) { rep.skipped++; continue; }
      if (out !== v) rep.changed++;
      r[c] = out;
    }
  });

  const warnings: string[] = [];
  for (const rep of report) {
    if (!rep.skipped) continue;
    const what = /shift|month|year/.test(rep.method) ? 'dates' : /band|round/.test(rep.method) ? 'numbers' : rep.method === 'zip3' ? 'US ZIP codes' : rep.method === 'outward' ? 'UK postcodes' : 'values it can change';
    warnings.push(`${rep.column}: ${rep.skipped} cell${rep.skipped === 1 ? ' was' : 's were'} not ${what} and ${rep.skipped === 1 ? 'was' : 'were'} left as written. Check them, or clear the column.`);
  }

  // k-anonymity on the chosen columns, after the changes above.
  const kCols = String(o.kColumns ?? '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => columnIndex(t, s));
  const k = Math.max(2, Math.round(o.k ?? 5));
  let smallGroups: AnonResult['smallGroups'] = [], rowsInSmallGroups = 0, outRows = rows;
  if (kCols.length) {
    const groups = new Map<string, number[]>();
    rows.forEach((r, i) => { const key = JSON.stringify(kCols.map((c) => r[c])); const g = groups.get(key); if (g) g.push(i); else groups.set(key, [i]); });
    const small = [...groups].filter(([, g]) => g.length < k);
    smallGroups = small.map(([key, g]) => ({ values: JSON.parse(key), rows: g.length })).sort((a, b) => a.rows - b.rows);
    const flagged = new Set(small.flatMap(([, g]) => g));
    rowsInSmallGroups = flagged.size;
    if (o.kAction === 'suppress') for (const i of flagged) for (const c of kCols) rows[i][c] = '*';
    if (o.kAction === 'drop') outRows = rows.filter((_, i) => !flagged.has(i));
  }

  const keepCols = t.columns.map((_, i) => i).filter((i) => methods[i].kind !== 'drop');
  return {
    columns: keepCols.map((i) => t.columns[i]),
    rows: outRows.map((r) => keepCols.map((i) => r[i])),
    report, warnings, keys, smallGroups, rowsInSmallGroups, kColumns: kCols.map((c) => t.columns[c]),
  };
}
