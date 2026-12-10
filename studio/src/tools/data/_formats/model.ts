/**
 * The one internal model every conversion goes through. Document formats read into a tree (plain objects,
 * arrays and values); tabular formats read into a table. A table becomes a tree as an array of records
 * (dotted column names such as address.city become nested objects again); a tree becomes a table as one row
 * per record, with nested objects flattened to dotted columns and lists written as JSON text.
 */
import type { OptValues } from '~/core/types';
import type { Data, Table } from './types';

export type Obj = Record<string, unknown>;
export const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && !(v instanceof Uint8Array);

export function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromBase64(s: string): Uint8Array {
  const bin = atob(s.replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * The tree as plain JSON-able values, for the text formats: bytes become Base64 text, big integers become
 * numbers when they fit (text otherwise), dates ISO text, maps objects. Notes say what was changed.
 */
export function toPlain(v: unknown, notes?: string[]): unknown {
  const said = new Set<string>();
  const note = (s: string) => { if (notes && !said.has(s) && !notes.includes(s)) { said.add(s); notes.push(s); } };
  const walk = (x: unknown): unknown => {
    if (x === undefined) return null;
    if (typeof x === 'bigint') {
      if (x >= BigInt(Number.MIN_SAFE_INTEGER) && x <= BigInt(Number.MAX_SAFE_INTEGER)) return Number(x);
      note('Integers too large for an exact JavaScript number were written as text.');
      return x.toString();
    }
    if (typeof x === 'number' && !Number.isFinite(x)) { note('NaN and Infinity have no JSON form and were written as null.'); return null; }
    if (x instanceof Date) return Number.isNaN(x.getTime()) ? null : x.toISOString();
    if (x instanceof Uint8Array) { note('Binary values were written as Base64 text.'); return toBase64(x); }
    if (ArrayBuffer.isView(x)) return Array.from(x as unknown as ArrayLike<number>);
    if (x instanceof Map) return Object.fromEntries([...x.entries()].map(([k, y]) => [String(k), walk(y)]));
    if (Array.isArray(x)) return x.map(walk);
    if (x && typeof x === 'object') {
      // Library wrapper types (BSON ObjectId, Decimal128, Long; CBOR tags) give their JSON form.
      const j = (x as { toJSON?: () => unknown }).toJSON;
      if (typeof j === 'function' && !isPlainProto(x)) return walk(j.call(x));
      return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, walk(y)]));
    }
    return x;
  };
  return walk(v);
}
const isPlainProto = (x: object) => { const p = Object.getPrototypeOf(x); return p === Object.prototype || p === null; };

/**
 * The tree for the binary formats, which have bytes and big integers of their own: only dates (as ISO text),
 * maps (as objects) and library wrapper types are changed.
 */
export function toBinaryReady(v: unknown, notes?: string[]): unknown {
  const walk = (x: unknown): unknown => {
    if (x === undefined) return null;
    if (x instanceof Date) { if (notes && !notes.includes('Dates were written as ISO text.')) notes.push('Dates were written as ISO text.'); return Number.isNaN(x.getTime()) ? null : x.toISOString(); }
    if (x instanceof Uint8Array || typeof x !== 'object' || x === null) return x;
    if (ArrayBuffer.isView(x)) return new Uint8Array((x as ArrayBufferView).buffer, (x as ArrayBufferView).byteOffset, (x as ArrayBufferView).byteLength);
    if (x instanceof Map) return Object.fromEntries([...x.entries()].map(([k, y]) => [String(k), walk(y)]));
    if (Array.isArray(x)) return x.map(walk);
    const j = (x as { toJSON?: () => unknown }).toJSON;
    if (typeof j === 'function' && !isPlainProto(x)) return walk(j.call(x));
    return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, walk(y)]));
  };
  return walk(v);
}

/** Maps with any keys (CBOR, MessagePack) as plain objects with text keys. */
export function mapsToObjects(v: unknown): unknown {
  if (v instanceof Map) return Object.fromEntries([...v.entries()].map(([k, y]) => [typeof k === 'string' ? k : JSON.stringify(toPlain(k)), mapsToObjects(y)]));
  if (Array.isArray(v)) return v.map(mapsToObjects);
  if (isObj(v) && isPlainProto(v)) return Object.fromEntries(Object.entries(v).map(([k, y]) => [k, mapsToObjects(y)]));
  return v;
}

// ---- table to tree ----------------------------------------------------------------------------------

/** Puts dotted keys back into nested objects: {"a.b": 1} becomes {"a": {"b": 1}}. Keys that clash stay as they are. */
export function unflatten(rec: Obj): Obj {
  if (!Object.keys(rec).some((k) => k.includes('.'))) return rec;
  const out: Obj = {};
  for (const [k, v] of Object.entries(rec)) {
    const parts = k.split('.');
    if (parts.some((p) => !p)) { out[k] = v; continue; }
    let at: Obj = out, ok = true;
    for (let i = 0; i < parts.length - 1; i++) {
      const cur = at[parts[i]];
      if (cur === undefined) at = (at[parts[i]] = {}) as Obj;
      else if (isObj(cur)) at = cur;
      else { ok = false; break; }
    }
    const last = parts[parts.length - 1];
    if (ok && !(last in at)) at[last] = v;
    else out[k] = v;
  }
  return out;
}

export function tableToTree(t: Table, o: OptValues = {}): Obj[] {
  return t.rows.map((r) => {
    const rec: Obj = {};
    t.columns.forEach((c, i) => { rec[c] = r[i] === undefined ? null : r[i]; });
    return o.unflatten === false ? rec : unflatten(rec);
  });
}

// ---- tree to table ----------------------------------------------------------------------------------

function flattenInto(v: unknown, prefix: string, out: Obj) {
  if (isObj(v) && Object.keys(v).length) {
    for (const [k, x] of Object.entries(v)) flattenInto(x, prefix ? `${prefix}.${k}` : k, out);
  } else if (Array.isArray(v)) out[prefix || 'value'] = JSON.stringify(toPlain(v));
  else if (isObj(v)) out[prefix || 'value'] = null;
  else out[prefix || 'value'] = v === undefined ? null : v;
}

/** The records a tree holds: an array's items, the one array of records an object wraps, or the object itself. */
export function recordsOf(v: unknown, notes: string[] = []): unknown[] {
  if (Array.isArray(v)) return v;
  // Wrappers with one key each, such as {"users": [...]} or XML's {"root": {"item": [...]}}: the list inside.
  let at: unknown = v;
  const path: string[] = [];
  while (isObj(at) && Object.keys(at).length === 1 && path.length < 4) {
    const k = Object.keys(at)[0];
    path.push(k);
    at = at[k];
    if (Array.isArray(at) && at.every((x) => isObj(x))) {
      notes.push(`The rows were taken from "${path.join('.')}", the one list in the document.`);
      return at;
    }
  }
  return v === undefined || v === null ? [] : [v];
}

export function treeToTable(v: unknown, notes: string[] = []): Table {
  const recs = recordsOf(v, notes);
  // An array of arrays is rows with a header row first.
  if (recs.length && recs.every((r) => Array.isArray(r)) && (recs[0] as unknown[]).every((c) => typeof c === 'string')) {
    const [head, ...rest] = recs as unknown[][];
    return { columns: head as string[], rows: rest.map((r) => head.map((_, i) => cellOf(r[i]))) };
  }
  const columns: string[] = [];
  const seen = new Set<string>();
  const flat = recs.map((r) => {
    const out: Obj = {};
    if (isObj(r)) flattenInto(r, '', out); else out.value = cellOf(r);
    for (const k of Object.keys(out)) if (!seen.has(k)) { seen.add(k); columns.push(k); }
    return out;
  });
  if (recs.some((r) => isObj(r) && Object.values(r).some((x) => Array.isArray(x)))) notes.push('Lists inside records were written as JSON text, one cell each.');
  return { columns, rows: flat.map((r) => columns.map((c) => (c in r ? r[c] : null))) };
}
const cellOf = (v: unknown) => (v === undefined ? null : Array.isArray(v) || isObj(v) ? JSON.stringify(toPlain(v)) : v);

export const asTree = (d: Data, o: OptValues = {}): unknown => (d.kind === 'tree' ? d.value : tableToTree(d.table, o));
export const asTable = (d: Data, notes: string[] = []): Table => (d.kind === 'table' ? d.table : treeToTable(d.value, notes));

/** A cell as text, for CSV and the other text tables. */
export function cellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'bigint' || typeof v === 'boolean') return String(v);
  if (v instanceof Date) return v.toISOString();
  if (v instanceof Uint8Array) return toBase64(v);
  return JSON.stringify(toPlain(v));
}

/** A table with every cell made plain (no bytes, dates or big integers), for writers that need JSON-able values. */
export const plainTable = (t: Table, notes?: string[]): Table => ({ columns: t.columns, rows: t.rows.map((r) => r.map((c) => toPlain(c, notes))) });
