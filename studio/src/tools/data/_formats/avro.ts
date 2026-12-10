/**
 * Avro object container files (.avro): the schema is stored in the file. Read: every schema type (records,
 * enums, arrays, maps, unions, fixed, named references), codecs null, deflate and snappy. Write: the schema is
 * worked out from the records (nullable where a value is missing or null), codec null or deflate.
 * Written here because the usual library needs Node streams and buffers.
 */
import type { Adapter } from './types';
import { asTree, isObj, recordsOf, toBinaryReady, type Obj } from './model';

type Schema = string | Schema[] | { type: string; name?: string; namespace?: string; fields?: { name: string; type: Schema; default?: unknown }[]; symbols?: string[]; items?: Schema; values?: Schema; size?: number; logicalType?: string };

const MAGIC = [0x4f, 0x62, 0x6a, 0x01]; // "Obj" 1

class Reader {
  at = 0;
  constructor(public b: Uint8Array) {}
  long(): number | bigint {
    let shift = 0n, v = 0n, byte: number;
    do {
      if (this.at >= this.b.length) throw new Error('The data ends in the middle of a number.');
      byte = this.b[this.at++];
      v |= BigInt(byte & 0x7f) << shift; shift += 7n;
    } while (byte & 0x80);
    const r = (v >> 1n) ^ -(v & 1n);
    return r >= BigInt(Number.MIN_SAFE_INTEGER) && r <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(r) : r;
  }
  int(): number { return Number(this.long()); }
  bytes(): Uint8Array { const n = this.int(); if (n < 0 || this.at + n > this.b.length) throw new Error('A byte string runs past the end of the data.'); const s = this.b.slice(this.at, this.at + n); this.at += n; return s; }
  string(): string { return new TextDecoder().decode(this.bytes()); }
  fixed(n: number): Uint8Array { const s = this.b.slice(this.at, this.at + n); this.at += n; return s; }
  float(): number { const v = new DataView(this.b.buffer, this.b.byteOffset + this.at, 4).getFloat32(0, true); this.at += 4; return v; }
  double(): number { const v = new DataView(this.b.buffer, this.b.byteOffset + this.at, 8).getFloat64(0, true); this.at += 8; return v; }
}

class Writer {
  parts: number[] = [];
  chunks: Uint8Array[] = [];
  private flush() { if (this.parts.length) { this.chunks.push(Uint8Array.from(this.parts)); this.parts = []; } }
  long(v: number | bigint) {
    let n = BigInt(v);
    n = (n << 1n) ^ (n >> 63n);
    n = BigInt.asUintN(64, n);
    do { let byte = Number(n & 0x7fn); n >>= 7n; if (n) byte |= 0x80; this.parts.push(byte); } while (n);
  }
  raw(b: Uint8Array) { this.flush(); this.chunks.push(b); }
  bytes(b: Uint8Array) { this.long(b.length); this.raw(b); }
  string(s: string) { this.bytes(new TextEncoder().encode(s)); }
  double(v: number) { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); this.raw(b); }
  float(v: number) { const b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, v, true); this.raw(b); }
  done(): Uint8Array { this.flush(); const out = new Uint8Array(this.chunks.reduce((n, c) => n + c.length, 0)); let at = 0; for (const c of this.chunks) { out.set(c, at); at += c.length; } return out; }
}

/** Resolves named types: a schema can refer to a record, enum or fixed by its (full) name after defining it. */
function namer() {
  const named = new Map<string, Schema>();
  const resolve = (s: Schema, ns = ''): Schema => {
    if (typeof s === 'string') {
      if (['null', 'boolean', 'int', 'long', 'float', 'double', 'bytes', 'string'].includes(s)) return s;
      const hit = named.get(s) ?? named.get(ns ? `${ns}.${s}` : s);
      if (!hit) throw new Error(`The schema uses the type "${s}", which it does not define.`);
      return hit;
    }
    return s;
  };
  const register = (s: Schema, ns = '') => {
    if (Array.isArray(s)) { s.forEach((x) => register(x, ns)); return; }
    if (typeof s !== 'object') return;
    const own = s.namespace ?? (s.name?.includes('.') ? s.name.slice(0, s.name.lastIndexOf('.')) : ns);
    if (s.name && ['record', 'error', 'enum', 'fixed'].includes(s.type)) {
      const short = s.name.includes('.') ? s.name.slice(s.name.lastIndexOf('.') + 1) : s.name;
      named.set(own ? `${own}.${short}` : short, s); named.set(short, s);
    }
    s.fields?.forEach((f) => register(f.type, own));
    if (s.items) register(s.items, own);
    if (s.values) register(s.values, own);
  };
  return { resolve, register };
}

export function decodeValue(r: Reader, s: Schema, resolve: (s: Schema) => Schema): unknown {
  s = resolve(s);
  if (Array.isArray(s)) return decodeValue(r, s[r.int()] ?? (() => { throw new Error('A union branch is out of range.'); })(), resolve);
  const t = typeof s === 'string' ? s : s.type;
  switch (t) {
    case 'null': return null;
    case 'boolean': return r.b[r.at++] !== 0;
    case 'int': return r.int();
    case 'long': return r.long();
    case 'float': return r.float();
    case 'double': return r.double();
    case 'bytes': return r.bytes();
    case 'string': return r.string();
    case 'record': case 'error': { const out: Obj = {}; for (const f of (s as any).fields ?? []) out[f.name] = decodeValue(r, f.type, resolve); return out; }
    case 'enum': return (s as any).symbols[r.int()];
    case 'fixed': return r.fixed((s as any).size);
    case 'array': case 'map': {
      const isMap = t === 'map';
      const out: unknown[] = []; const obj: Obj = {};
      for (;;) {
        let n = r.int();
        if (n === 0) break;
        if (n < 0) { n = -n; r.long(); }
        for (let k = 0; k < n; k++) { if (isMap) { const key = r.string(); obj[key] = decodeValue(r, (s as any).values, resolve); } else out.push(decodeValue(r, (s as any).items, resolve)); }
      }
      return isMap ? obj : out;
    }
    default: {
      if (typeof s === 'object' && typeof s.type === 'object') return decodeValue(r, s.type as Schema, resolve);
      throw new Error(`The schema type "${t}" is not supported.`);
    }
  }
}

export async function readAvro(bytes: Uint8Array): Promise<{ schema: Schema; records: unknown[]; codec: string }> {
  if (!MAGIC.every((v, i) => bytes[i] === v)) throw new Error('This is not an Avro container file: it does not start with "Obj".');
  const r = new Reader(bytes); r.at = 4;
  const meta: Record<string, Uint8Array> = {};
  for (;;) { let n = r.int(); if (n === 0) break; if (n < 0) { n = -n; r.long(); } for (let k = 0; k < n; k++) { const key = r.string(); meta[key] = r.bytes(); } }
  const dec = new TextDecoder();
  const schema = JSON.parse(dec.decode(meta['avro.schema'] ?? new Uint8Array())) as Schema;
  const codec = meta['avro.codec'] ? dec.decode(meta['avro.codec']) : 'null';
  const sync = r.fixed(16);
  const { resolve, register } = namer();
  register(schema);
  const records: unknown[] = [];
  while (r.at < bytes.length) {
    const count = r.int();
    const size = r.int();
    let block = bytes.subarray(r.at, r.at + size);
    r.at += size;
    if (codec === 'deflate') { const { inflateSync } = await import('fflate'); block = inflateSync(block); }
    else if (codec === 'snappy') {
      const { snappyUncompress } = await import('hyparquet');
      const data = block.subarray(0, block.length - 4); // the last four bytes are a CRC-32 of the result
      let len = 0, shift = 0, k = 0; for (;;) { const byte = data[k++]; len |= (byte & 0x7f) << shift; if (!(byte & 0x80)) break; shift += 7; }
      const out = new Uint8Array(len); snappyUncompress(data, out); block = out;
    } else if (codec !== 'null') throw new Error(`This Avro file is compressed with "${codec}", which is not supported here (null, deflate and snappy are).`);
    const br = new Reader(block);
    for (let k = 0; k < count; k++) records.push(decodeValue(br, schema, resolve));
    const mark = r.fixed(16);
    if (!mark.every((v, i) => v === sync[i])) throw new Error('This Avro file is damaged: a block does not end with the file\'s sync marker.');
  }
  return { schema, records, codec };
}

// ---- schema from data ---------------------------------------------------------------------------------

interface Inferred { nul: boolean; kinds: Set<'boolean' | 'long' | 'double' | 'string' | 'bytes'>; items?: Inferred; fields?: Map<string, Inferred>; seen: number }
const blank = (): Inferred => ({ nul: false, kinds: new Set(), seen: 0 });
function infer(v: unknown, t: Inferred = blank()): Inferred {
  t.seen++;
  if (v === null || v === undefined) t.nul = true;
  else if (typeof v === 'boolean') t.kinds.add('boolean');
  else if (typeof v === 'bigint') t.kinds.add('long');
  else if (typeof v === 'number') t.kinds.add(Number.isInteger(v) ? 'long' : 'double');
  else if (typeof v === 'string') t.kinds.add('string');
  else if (v instanceof Uint8Array) t.kinds.add('bytes');
  else if (Array.isArray(v)) { t.items ??= blank(); for (const x of v) infer(x, t.items); }
  else if (isObj(v)) {
    const had = t.fields ? t.seen - 1 : 0;
    t.fields ??= new Map();
    for (const [k, x] of Object.entries(v)) { if (!t.fields.has(k)) { const f = blank(); if (had) f.nul = true; t.fields.set(k, f); } infer(x, t.fields.get(k)!); }
    for (const [k, f] of t.fields) if (!(k in v)) f.nul = true;
  } else t.kinds.add('string');
  return t;
}
const avroName = (k: string) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) ? k : (k.replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, '_$1') || '_'));

function toSchema(t: Inferred, name: string, used: Set<string>, renamed: Map<string, string>): Schema {
  const branches: Schema[] = [];
  const kinds = new Set(t.kinds);
  if (kinds.has('long') && kinds.has('double')) kinds.delete('long');
  for (const k of ['boolean', 'long', 'double', 'string', 'bytes'] as const) if (kinds.has(k)) branches.push(k);
  if (t.items) branches.push({ type: 'array', items: toSchema(t.items, `${name}Item`, used, renamed) });
  if (t.fields) {
    let rec = avroName(name); while (used.has(rec)) rec += '_'; used.add(rec);
    branches.push({ type: 'record', name: rec, fields: [...t.fields].map(([k, f]) => {
      const fname = avroName(k); if (fname !== k) renamed.set(k, fname);
      const type = toSchema(f, rec + fname.charAt(0).toUpperCase() + fname.slice(1), used, renamed);
      return Array.isArray(type) && type[0] === 'null' ? { name: fname, type, default: null } : { name: fname, type };
    }) });
  }
  if (t.nul || !branches.length) branches.unshift('null');
  return branches.length === 1 ? branches[0] : branches;
}

function encodeValue(w: Writer, s: Schema, v: unknown) {
  if (Array.isArray(s)) {
    const pick = s.findIndex((b) => fits(b, v));
    if (pick < 0) throw new Error(`The value ${JSON.stringify(v)} fits no branch of its column's type.`);
    w.long(pick); encodeValue(w, s[pick], v); return;
  }
  const t = typeof s === 'string' ? s : s.type;
  switch (t) {
    case 'null': return;
    case 'boolean': w.parts.push(v ? 1 : 0); return;
    case 'int': case 'long': w.long(typeof v === 'bigint' ? v : Math.trunc(Number(v))); return;
    case 'double': w.double(Number(v)); return;
    case 'float': w.float(Number(v)); return;
    case 'string': w.string(String(v)); return;
    case 'bytes': w.bytes(v as Uint8Array); return;
    case 'array': { const a = v as unknown[]; if (a.length) { w.long(a.length); for (const x of a) encodeValue(w, (s as any).items, x); } w.long(0); return; }
    case 'record': for (const f of (s as any).fields) encodeValue(w, f.type, (v as Obj)[f.orig ?? f.name] ?? null); return;
  }
}
function fits(s: Schema, v: unknown): boolean {
  const t = typeof s === 'string' ? s : Array.isArray(s) ? 'union' : s.type;
  switch (t) {
    case 'null': return v === null || v === undefined;
    case 'boolean': return typeof v === 'boolean';
    case 'long': return typeof v === 'bigint' || (typeof v === 'number' && Number.isInteger(v));
    case 'double': return typeof v === 'number';
    case 'string': return typeof v === 'string';
    case 'bytes': return v instanceof Uint8Array;
    case 'array': return Array.isArray(v);
    case 'record': return isObj(v);
    default: return false;
  }
}

export async function writeAvro(records: unknown[], o: { codec?: string; name?: string } = {}, notes: string[] = []): Promise<Uint8Array> {
  const t = blank();
  for (const r of records) infer(r, t);
  const renamed = new Map<string, string>();
  const schema = toSchema(t, o.name || 'Row', new Set(), renamed);
  if (renamed.size) notes.push(`Avro field names allow only letters, digits and _, so ${[...renamed].slice(0, 5).map(([a, b]) => `"${a}" became "${b}"`).join(', ')}${renamed.size > 5 ? '…' : ''}.`);
  // Field records keep the original key to read the value from; the schema written to the file has only Avro names.
  const keyed = JSON.parse(JSON.stringify(schema));
  const back = new Map([...renamed].map(([a, b]) => [b, a]));
  const mark = (s: any) => { if (Array.isArray(s)) s.forEach(mark); else if (s && typeof s === 'object') { s.fields?.forEach((f: any) => { if (back.has(f.name)) f.orig = back.get(f.name); mark(f.type); }); if (s.items) mark(s.items); } };
  mark(keyed);
  const body = new Writer();
  for (const r of records) encodeValue(body, keyed, r);
  let block = body.done();
  const codec = o.codec === 'deflate' ? 'deflate' : 'null';
  if (codec === 'deflate') { const { deflateSync } = await import('fflate'); block = deflateSync(block); }
  const sync = crypto.getRandomValues(new Uint8Array(16));
  const w = new Writer();
  w.raw(Uint8Array.from(MAGIC));
  w.long(2);
  w.string('avro.schema'); w.string(JSON.stringify(schema));
  w.string('avro.codec'); w.string(codec);
  w.long(0);
  w.raw(sync);
  if (records.length) { w.long(records.length); w.long(block.length); w.raw(block); w.raw(sync); }
  return w.done();
}

export const avro: Adapter = {
  id: 'avro',
  detect: (s) => (MAGIC.every((v, i) => s.bytes[i] === v) ? 99 : 0),
  read: async (s) => ({ kind: 'tree', value: (await readAvro(s.bytes)).records }),
  write: async (d, o, notes) => writeAvro(recordsOf(toBinaryReady(asTree(d, o), notes), notes), { codec: o.avroCodec }, notes),
};
