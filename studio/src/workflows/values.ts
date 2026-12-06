/**
 * Values that travel between steps, how one type converts to another, and how a tool's Output
 * becomes port values. No React; Blob and File are the only browser types used (Node has both).
 */
import type { Output } from '~/core/types';
import type { DataType } from './model';

export interface WfFile { kind: 'file'; name: string; type: string; size: number; blob: Blob }
export interface WfTable { kind: 'table'; columns: string[]; rows: (string | number)[][] }

export const isFile = (v: unknown): v is WfFile => !!v && typeof v === 'object' && (v as WfFile).kind === 'file' && (v as WfFile).blob instanceof Blob;
export const isFiles = (v: unknown): v is WfFile[] => Array.isArray(v) && v.length > 0 && v.every(isFile);
export const isTable = (v: unknown): v is WfTable => !!v && typeof v === 'object' && (v as WfTable).kind === 'table' && Array.isArray((v as WfTable).columns) && Array.isArray((v as WfTable).rows);

export const makeFile = (blob: Blob, name: string, type?: string): WfFile => ({ kind: 'file', name, type: type || blob.type || 'application/octet-stream', size: blob.size, blob });
export const makeTable = (columns: string[], rows: (string | number)[][]): WfTable => ({ kind: 'table', columns, rows });

/** The type a runtime value has. */
export function typeOf(v: unknown): DataType {
  if (typeof v === 'string') return 'text';
  if (typeof v === 'number') return 'number';
  if (typeof v === 'boolean') return 'boolean';
  if (isTable(v)) return 'table';
  if (isFile(v) || isFiles(v)) return 'files';
  return 'json';
}

/**
 * Whether a value of type `from` can go into a port of type `to`.
 * 'yes': always works. 'parse': may fail at run time (text into JSON, for example). 'no': never.
 */
export function canConvert(from: DataType, to: DataType): 'yes' | 'parse' | 'no' {
  if (from === to || to === 'any' || from === 'any') return from === 'any' && to !== 'any' ? 'parse' : 'yes';
  const table: Record<DataType, Partial<Record<DataType, 'yes' | 'parse'>>> = {
    text: { json: 'parse', number: 'parse', boolean: 'parse', table: 'parse', files: 'yes' },
    json: { text: 'yes', table: 'parse', number: 'parse', boolean: 'yes', files: 'yes' },
    table: { text: 'yes', json: 'yes', files: 'yes', number: 'yes' },
    files: { text: 'parse', json: 'parse', table: 'parse' },
    number: { text: 'yes', json: 'yes', boolean: 'yes' },
    boolean: { text: 'yes', json: 'yes', number: 'yes' },
    any: {},
  };
  return table[from][to] ?? 'no';
}

// ---------- CSV ----------
export function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return /[",\n\r]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const tableToCsv = (t: WfTable): string => [t.columns, ...t.rows].map((r) => r.map(csvCell).join(',')).join('\n');

/** A small RFC 4180 CSV reader (quoted fields, doubled quotes, CRLF). Detects ; and tab when there are no commas. */
export function parseCsv(text: string, delimiter?: string): WfTable {
  const src = text.replace(/^﻿/, '');
  const first = src.split(/\r?\n/, 1)[0] ?? '';
  const d = delimiter || (first.includes(',') ? ',' : first.includes('\t') ? '\t' : first.includes(';') ? ';' : ',');
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === d) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && src[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  const body = rows.filter((r) => r.some((c) => c !== ''));
  const columns = body.shift() ?? [];
  return makeTable(columns, body.map((r) => columns.map((_, i) => numberish(r[i] ?? ''))));
}
const numberish = (s: string): string | number => (/^-?\d+(\.\d+)?$/.test(s.trim()) && s.trim().length < 16 && !/^-?0\d/.test(s.trim()) ? Number(s) : s);

/** Table rows as objects keyed by column. */
export const tableToRecords = (t: WfTable): Record<string, unknown>[] => t.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [c, r[i] ?? ''])));

/** An array of objects (or of arrays, or of plain values) as a table. */
export function recordsToTable(list: unknown[]): WfTable {
  if (list.every((x) => Array.isArray(x))) {
    const width = Math.max(0, ...list.map((x) => (x as unknown[]).length));
    return makeTable(Array.from({ length: width }, (_, i) => `col${i + 1}`), (list as unknown[][]).map((r) => r.map(cellOf)));
  }
  if (!list.every((x) => x && typeof x === 'object')) return makeTable(['value'], list.map((x) => [cellOf(x)]));
  const cols: string[] = [];
  for (const o of list as Record<string, unknown>[]) for (const k of Object.keys(o)) if (!cols.includes(k)) cols.push(k);
  return makeTable(cols, (list as Record<string, unknown>[]).map((o) => cols.map((c) => cellOf(o[c]))));
}
const cellOf = (v: unknown): string | number => (typeof v === 'number' ? v : v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

// ---------- conversion ----------
export class ConvertError extends Error {}

export function toText(v: unknown): string {
  if (v === undefined || v === null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (isTable(v)) return tableToCsv(v);
  if (isFile(v)) return `[file ${v.name}]`;
  return JSON.stringify(v, (_k, x) => (isFile(x) ? { name: x.name, type: x.type, size: x.size } : x), 2);
}

async function filesText(v: WfFile | WfFile[]): Promise<string> {
  const list = Array.isArray(v) ? v : [v];
  return (await Promise.all(list.map((f) => f.blob.text()))).join('\n');
}

/** Convert a value for a port of type `to`. Throws ConvertError with a plain message. */
export async function coerce(v: unknown, to: DataType, what = 'value'): Promise<unknown> {
  if (to === 'any' || v === undefined) return v;
  if (to === 'files' && isFile(v)) return [v];
  const from = typeOf(v);
  if (from === to) return v;
  switch (to) {
    case 'text':
      if (from === 'files') return filesText(v as WfFile[]);
      return toText(v);
    case 'number': {
      if (typeof v === 'boolean') return v ? 1 : 0;
      if (isTable(v)) return v.rows.length;
      const s = typeof v === 'string' ? v.trim() : v;
      const n = typeof s === 'number' ? s : s === '' || s === null ? NaN : Number(s);
      if (Number.isNaN(n)) throw new ConvertError(`The ${what} is not a number: ${preview(v)}`);
      return n;
    }
    case 'boolean':
      if (typeof v === 'string') {
        const s = v.trim().toLowerCase();
        if (['true', 'yes', '1', 'on'].includes(s)) return true;
        if (['false', 'no', '0', 'off', ''].includes(s)) return false;
        throw new ConvertError(`The ${what} is not true or false: ${preview(v)}`);
      }
      return Array.isArray(v) ? v.length > 0 : !!v;
    case 'json':
      if (typeof v === 'string') {
        try { return JSON.parse(v); } catch { throw new ConvertError(`The ${what} is not valid JSON: ${preview(v)}`); }
      }
      if (isTable(v)) return tableToRecords(v);
      if (from === 'files') {
        const t = await filesText(v as WfFile[]);
        try { return JSON.parse(t); } catch { throw new ConvertError(`The file given as ${what} is not valid JSON.`); }
      }
      return v;
    case 'table':
      if (typeof v === 'string') return parseText(v);
      if (from === 'files') return parseText(await filesText(v as WfFile[]));
      if (Array.isArray(v)) return recordsToTable(v);
      if (v && typeof v === 'object') return recordsToTable([v]);
      throw new ConvertError(`The ${what} cannot be read as a table.`);
    case 'files': {
      if (typeof v === 'string') return [makeFile(new Blob([v], { type: 'text/plain' }), 'text.txt')];
      if (isTable(v)) return [makeFile(new Blob([tableToCsv(v)], { type: 'text/csv' }), 'table.csv')];
      return [makeFile(new Blob([JSON.stringify(v, null, 2)], { type: 'application/json' }), 'data.json')];
    }
  }
  return v;
}

function parseText(s: string): WfTable {
  const t = s.trim();
  if (t.startsWith('[') || t.startsWith('{')) {
    try { const j = JSON.parse(t); return recordsToTable(Array.isArray(j) ? j : [j]); } catch { /* fall through to CSV */ }
  }
  const table = parseCsv(s);
  if (!table.columns.length) throw new ConvertError('The text has no rows to read as a table.');
  return table;
}

const preview = (v: unknown) => { const s = toText(v); return s.length > 60 ? `${s.slice(0, 60)}...` : s; };

// ---------- display and storage ----------
export const MAX_SHOWN = 20_000;

/**
 * A copy safe to keep in the run log or history: long text is cut, files become references,
 * tables keep their first 200 rows.
 */
export function summarize(v: unknown, limit = MAX_SHOWN, depth = 0): unknown {
  if (typeof v === 'string') return v.length > limit ? `${v.slice(0, limit)}\n... (${(v.length - limit).toLocaleString()} more characters)` : v;
  if (v === null || typeof v !== 'object') return v;
  if (isFile(v)) return { kind: 'file-ref', name: v.name, type: v.type, size: v.size };
  if (isTable(v)) return { kind: 'table', columns: v.columns, rows: v.rows.slice(0, 200), totalRows: v.rows.length };
  if (depth > 12) return '[nested too deep]';
  if (Array.isArray(v)) {
    const out = v.slice(0, 500).map((x) => summarize(x, limit, depth + 1));
    if (v.length > 500) out.push(`... ${v.length - 500} more items`);
    return out;
  }
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) out[k] = summarize(x, limit, depth + 1);
  return out;
}

/** A value as a workbench Output, so the standard output view can show it. */
export function valueToOutput(v: unknown, name = 'output'): Output {
  if (v === undefined) return { kind: 'code', value: '' };
  if (typeof v === 'string') return { kind: 'code', value: v, language: guessLanguage(v) };
  if (typeof v === 'number' || typeof v === 'boolean') return { kind: 'kv', hero: true, rows: [{ label: name, value: String(v) }] };
  if (isTable(v)) return { kind: 'table', columns: v.columns, rows: v.rows };
  if ((v as any)?.kind === 'table' && Array.isArray((v as any).rows)) return { kind: 'table', columns: (v as any).columns, rows: (v as any).rows };
  if (isFile(v)) return { kind: 'files', files: [{ blob: v.blob, filename: v.name }] };
  if (isFiles(v)) return { kind: 'files', files: v.map((f) => ({ blob: f.blob, filename: f.name })) };
  return { kind: 'code', value: toText(v), language: 'json' };
}
const guessLanguage = (s: string) => (/^\s*[[{]/.test(s) ? (() => { try { JSON.parse(s); return 'json'; } catch { return undefined; } })() : /^\s*</.test(s) ? 'html' : undefined);

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 32) || 'value';

/** The main value of a tool Output (what its primary port carries). */
export function outputValue(o: Output): unknown {
  switch (o.kind) {
    case 'code': return o.value;
    case 'kv': return Object.fromEntries(o.rows.map((r) => [r.label, r.value]));
    case 'table': return makeTable(o.columns, o.rows);
    case 'image': return [makeFile(o.blob, o.filename)];
    case 'media': return [makeFile(o.blob, o.filename)];
    case 'files': return o.files.map((f) => makeFile(f.blob, f.filename));
    case 'html': return o.source ?? o.html;
    case 'multi': return o.parts.length ? outputValue(o.parts[0].output) : undefined;
  }
}

export const outputType = (o: Output): DataType =>
  o.kind === 'code' || o.kind === 'html' ? 'text' : o.kind === 'kv' ? 'json' : o.kind === 'table' ? 'table' : o.kind === 'multi' ? (o.parts[0] ? outputType(o.parts[0].output) : 'any') : 'files';

/**
 * All port values of a tool Output: `output` (main value), one port per part of a multi output
 * (`part1`, `part2`...) and one per row of a key/value output (`row_<label>`).
 */
export function outputPorts(o: Output): { values: Record<string, unknown>; ports: { id: string; label: string; type: DataType }[] } {
  const values: Record<string, unknown> = { output: outputValue(o) };
  const ports: { id: string; label: string; type: DataType }[] = [{ id: 'output', label: 'Output', type: outputType(o) }];
  const addRows = (rows: { label: string; value: string }[], prefix: string) => {
    for (const r of rows) {
      const id = `${prefix}row_${slug(r.label)}`;
      if (id in values) continue;
      values[id] = r.value;
      ports.push({ id, label: r.label, type: 'text' });
    }
  };
  if (o.kind === 'kv') addRows(o.rows, '');
  if (o.kind === 'multi') {
    o.parts.forEach((p, i) => {
      const id = `part${i + 1}`;
      values[id] = outputValue(p.output);
      ports.push({ id, label: p.title, type: outputType(p.output) });
      if (p.output.kind === 'kv') addRows(p.output.rows, `${id}_`);
    });
  }
  return { values, ports };
}
