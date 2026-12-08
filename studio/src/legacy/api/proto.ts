/**
 * gRPC Tester: a .proto reader, a proto3/proto2 wire codec and the gRPC-Web and Connect
 * framings, all on the device. Tested in src/tools/devvy/grpc.test.ts.
 * Native gRPC (through the backend), reflection and live streams are in grpc-native.ts.
 */

export interface ProtoField { name: string; jsonName: string; number: number; type: string; repeated: boolean; optional: boolean; map?: { key: string; value: string }; oneof?: string; packed?: boolean }
export interface ProtoMessage { name: string; fullName: string; fields: ProtoField[] }
export interface ProtoEnum { name: string; fullName: string; values: { name: string; number: number }[] }
export interface ProtoMethod { name: string; input: string; output: string; clientStreaming: boolean; serverStreaming: boolean }
export interface ProtoService { name: string; fullName: string; methods: ProtoMethod[] }
export interface ProtoFile { syntax: string; package: string; imports: string[]; services: ProtoService[]; messages: Map<string, ProtoMessage>; enums: Map<string, ProtoEnum> }

const SCALARS = new Set(['double', 'float', 'int32', 'int64', 'uint32', 'uint64', 'sint32', 'sint64', 'fixed32', 'fixed64', 'sfixed32', 'sfixed64', 'bool', 'string', 'bytes']);
const camel = (s: string) => s.replace(/_([a-zA-Z0-9])/g, (_, c: string) => c.toUpperCase());

/** Well-known types, so files that import them still work. They are handled as plain messages. */
const WELL_KNOWN = `
package google.protobuf;
message Timestamp { int64 seconds = 1; int32 nanos = 2; }
message Duration { int64 seconds = 1; int32 nanos = 2; }
message Empty {}
message FieldMask { repeated string paths = 1; }
message Any { string type_url = 1; bytes value = 2; }
message DoubleValue { double value = 1; } message FloatValue { float value = 1; }
message Int64Value { int64 value = 1; } message UInt64Value { uint64 value = 1; }
message Int32Value { int32 value = 1; } message UInt32Value { uint32 value = 1; }
message BoolValue { bool value = 1; } message StringValue { string value = 1; } message BytesValue { bytes value = 1; }
message Struct { map<string, Value> fields = 1; }
message Value { oneof kind { NullValue null_value = 1; double number_value = 2; string string_value = 3; bool bool_value = 4; Struct struct_value = 5; ListValue list_value = 6; } }
message ListValue { repeated Value values = 1; }
enum NullValue { NULL_VALUE = 0; }
`;

function tokenize(src: string): string[] {
  const out: string[] = [];
  const re = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[A-Za-z_][\w.]*|-?\d[\w.+-]*|\.[A-Za-z_][\w.]*|[{}()\[\]<>;=,]|\S/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) { const t = m[0]; if (!t.startsWith('//') && !t.startsWith('/*')) out.push(t); }
  return out;
}

/** `declare`: 'all' for the main file, 'services' for an imported file the user loaded, 'none' for built-in types. */
function parseInto(src: string, file: ProtoFile, declare: 'all' | 'services' | 'none') {
  const t = tokenize(src);
  let i = 0;
  const fail = (msg: string): never => { throw new Error(`The .proto file could not be read: ${msg}${t[i] !== undefined ? ` (near "${t.slice(Math.max(0, i - 2), i + 3).join(' ')}")` : ''}.`); };
  const expect = (x: string) => { if (t[i] !== x) fail(`expected "${x}"`); i++; };
  const skipStatement = () => { let depth = 0; while (i < t.length) { const x = t[i++]; if (x === '{') depth++; else if (x === '}') { depth--; if (depth <= 0) return; } else if (x === ';' && depth === 0) return; } };
  const skipOptions = () => { if (t[i] !== '[') return { packed: undefined as boolean | undefined }; let packed: boolean | undefined; let depth = 0; while (i < t.length) { const x = t[i++]; if (x === '[') depth++; else if (x === ']') { depth--; if (!depth) break; } else if (x === 'packed' && t[i] === '=') packed = t[i + 1] === 'true'; } return { packed }; };
  let pkg = '';
  const qualify = (scope: string, name: string) => (scope ? `${scope}.${name}` : name);

  const parseEnum = (scope: string) => {
    const name = t[i++]; expect('{');
    const e: ProtoEnum = { name, fullName: qualify(scope, name), values: [] };
    while (i < t.length && t[i] !== '}') {
      if (t[i] === 'option' || t[i] === 'reserved') { skipStatement(); continue; }
      if (t[i] === ';') { i++; continue; }
      const vn = t[i++]; expect('='); const num = Number(t[i++]); skipOptions(); expect(';');
      e.values.push({ name: vn, number: num });
    }
    expect('}');
    file.enums.set(e.fullName, e);
  };
  const parseField = (msg: ProtoMessage, oneof?: string) => {
    let repeated = false; let optional = false;
    if (t[i] === 'repeated') { repeated = true; i++; } else if (t[i] === 'optional') { optional = true; i++; } else if (t[i] === 'required') i++;
    let type = t[i++]; let map: ProtoField['map'];
    if (type === 'map') { expect('<'); const key = t[i++]; expect(','); const value = t[i++]; expect('>'); map = { key, value }; type = 'map'; repeated = true; }
    if (type === 'group') fail('groups are not supported');
    const name = t[i++]; expect('=');
    const number = Number(t[i++]);
    if (!Number.isInteger(number) || number < 1) fail(`field "${name}" has no valid number`);
    const { packed } = skipOptions(); expect(';');
    msg.fields.push({ name, jsonName: camel(name), number, type, repeated, optional, map, oneof, packed });
  };
  const parseMessage = (scope: string) => {
    const name = t[i++]; expect('{');
    const msg: ProtoMessage = { name, fullName: qualify(scope, name), fields: [] };
    file.messages.set(msg.fullName, msg);
    while (i < t.length && t[i] !== '}') {
      const x = t[i];
      if (x === ';') { i++; continue; }
      if (x === 'message') { i++; parseMessage(msg.fullName); continue; }
      if (x === 'enum') { i++; parseEnum(msg.fullName); continue; }
      if (x === 'oneof') { i++; const on = t[i++]; expect('{'); while (i < t.length && t[i] !== '}') { if (t[i] === 'option') { skipStatement(); continue; } parseField(msg, on); } expect('}'); continue; }
      if (x === 'option' || x === 'reserved' || x === 'extensions' || x === 'extend') { i++; skipStatement(); continue; }
      parseField(msg);
    }
    expect('}');
  };
  const parseService = () => {
    const name = t[i++]; expect('{');
    const svc: ProtoService = { name, fullName: qualify(pkg, name), methods: [] };
    while (i < t.length && t[i] !== '}') {
      if (t[i] === ';') { i++; continue; }
      if (t[i] === 'option') { i++; skipStatement(); continue; }
      if (t[i] !== 'rpc') fail('expected "rpc"');
      i++;
      const mn = t[i++]; expect('(');
      let clientStreaming = false; if (t[i] === 'stream') { clientStreaming = true; i++; }
      const input = t[i++]; expect(')');
      if (t[i] !== 'returns') fail('expected "returns"'); i++;
      expect('(');
      let serverStreaming = false; if (t[i] === 'stream') { serverStreaming = true; i++; }
      const output = t[i++]; expect(')');
      if (t[i] === '{') skipStatement(); else expect(';');
      svc.methods.push({ name: mn, input, output, clientStreaming, serverStreaming });
    }
    expect('}');
    if (declare !== 'none') file.services.push(svc);
  };

  while (i < t.length) {
    const x = t[i++];
    if (x === ';') continue;
    if (x === 'syntax' || x === 'edition') { expect('='); if (declare === 'all') file.syntax = t[i].replace(/["']/g, ''); i++; expect(';'); }
    else if (x === 'package') { pkg = t[i++]; if (declare === 'all') file.package = pkg; expect(';'); }
    else if (x === 'import') { if (t[i] === 'public' || t[i] === 'weak') i++; if (declare !== 'none') { const p = t[i].replace(/["']/g, ''); if (!file.imports.includes(p)) file.imports.push(p); } i++; expect(';'); }
    else if (x === 'option' || x === 'extend') skipStatement();
    else if (x === 'message') parseMessage(pkg);
    else if (x === 'enum') parseEnum(pkg);
    else if (x === 'service') parseService();
    else { i--; fail(`unexpected "${x}"`); }
  }
  return pkg;
}

/**
 * Read a .proto file: package, services with their methods, messages and enums.
 * `imported` holds the text of other .proto files it imports: their messages, enums and services are added.
 */
export function parseProto(src: string, imported: string[] = []): ProtoFile {
  const file: ProtoFile = { syntax: 'proto2', package: '', imports: [], services: [], messages: new Map(), enums: new Map() };
  if ((!src || !src.trim()) && !imported.some((x) => x.trim())) return file;
  parseInto(WELL_KNOWN, file, 'none');
  parseInto(src ?? '', file, 'all');
  for (const extra of imported) parseInto(extra, file, 'services');
  // Resolve type names the way protoc does: innermost scope first.
  const resolve = (name: string, scope: string): string => {
    if (SCALARS.has(name)) return name;
    if (name.startsWith('.')) return name.slice(1);
    const parts = scope ? scope.split('.') : [];
    for (let n = parts.length; n >= 0; n--) {
      const candidate = [...parts.slice(0, n), name].join('.');
      if (file.messages.has(candidate) || file.enums.has(candidate)) return candidate;
    }
    return name;
  };
  for (const m of file.messages.values()) for (const f of m.fields) {
    if (f.map) f.map = { key: f.map.key, value: resolve(f.map.value, m.fullName) };
    else f.type = resolve(f.type, m.fullName);
  }
  for (const s of file.services) {
    const scope = s.fullName === s.name ? '' : s.fullName.slice(0, -(s.name.length + 1));
    for (const m of s.methods) { m.input = resolve(m.input, scope); m.output = resolve(m.output, scope); }
  }
  return file;
}

const baseName = (p: string) => p.replace(/\\/g, '/').split('/').pop() ?? p;
/** Imports that are not available: not a well-known type and not among the loaded files (matched by file name). */
export const unresolvedImports = (file: ProtoFile, loaded: string[] = []) => {
  const have = new Set(loaded.map(baseName));
  return file.imports.filter((p) => !p.startsWith('google/protobuf/') && !have.has(baseName(p)));
};

/** Type names used by a message tree that are not defined in the file. */
export function missingTypes(file: ProtoFile, root: string): string[] {
  const missing = new Set<string>(); const seen = new Set<string>();
  const visit = (name: string) => {
    if (SCALARS.has(name) || file.enums.has(name) || seen.has(name)) return;
    seen.add(name);
    const m = file.messages.get(name);
    if (!m) { missing.add(name); return; }
    for (const f of m.fields) visit(f.map ? f.map.value : f.type);
  };
  visit(root);
  return [...missing];
}

/* ---------------------------------------- skeleton ---------------------------------------- */

function scalarDefault(type: string): unknown {
  if (type === 'string') return '';
  if (type === 'bool') return false;
  if (type === 'bytes') return '';
  return 0;
}
/** How the protobuf JSON mapping writes the well-known types (used by native gRPC and Connect). */
const WELL_KNOWN_JSON: Record<string, () => unknown> = {
  'google.protobuf.Timestamp': () => '2025-01-01T00:00:00Z', 'google.protobuf.Duration': () => '0s', 'google.protobuf.FieldMask': () => '',
  'google.protobuf.Empty': () => ({}), 'google.protobuf.Any': () => ({}), 'google.protobuf.Struct': () => ({}), 'google.protobuf.Value': () => '', 'google.protobuf.ListValue': () => [],
  'google.protobuf.DoubleValue': () => 0, 'google.protobuf.FloatValue': () => 0, 'google.protobuf.Int64Value': () => '0', 'google.protobuf.UInt64Value': () => '0',
  'google.protobuf.Int32Value': () => 0, 'google.protobuf.UInt32Value': () => 0, 'google.protobuf.BoolValue': () => false, 'google.protobuf.StringValue': () => '', 'google.protobuf.BytesValue': () => '',
};
/**
 * An example request message with every field present, to fill in. With `jsonMapping`, well-known
 * types are written the way protobuf JSON writes them (a Timestamp is a date string), which is what
 * native gRPC through the backend and Connect take; without it they are plain messages, as the
 * on-device gRPC-Web encoder takes them.
 */
export function skeleton(file: ProtoFile, typeName: string, depth = 0, path: string[] = [], jsonMapping = false): unknown {
  if (jsonMapping && WELL_KNOWN_JSON[typeName]) return WELL_KNOWN_JSON[typeName]();
  const msg = file.messages.get(typeName);
  if (!msg) return {};
  if (path.includes(typeName) || depth > 6) return {};
  const out: Record<string, unknown> = {};
  const usedOneofs = new Set<string>();
  for (const f of msg.fields) {
    if (f.oneof) { if (usedOneofs.has(f.oneof)) continue; usedOneofs.add(f.oneof); }
    const one = (type: string): unknown => {
      if (SCALARS.has(type)) return scalarDefault(type);
      const e = file.enums.get(type);
      if (e) return e.values[0]?.name ?? 0;
      return skeleton(file, type, depth + 1, [...path, typeName], jsonMapping);
    };
    if (f.map) out[f.name] = { [f.map.key === 'string' ? 'key' : f.map.key === 'bool' ? 'true' : '0']: one(f.map.value) };
    else if (f.repeated) out[f.name] = [one(f.type)];
    else out[f.name] = one(f.type);
  }
  return out;
}

/* ---------------------------------------- wire codec ---------------------------------------- */

class Writer {
  private chunks: number[] = [];
  varint(v: bigint | number) { let n = BigInt.asUintN(64, BigInt(v)); while (n > 0x7fn) { this.chunks.push(Number(n & 0x7fn) | 0x80); n >>= 7n; } this.chunks.push(Number(n)); }
  tag(field: number, wire: number) { this.varint((field << 3) | wire); }
  bytes(b: Uint8Array) { this.varint(b.length); for (let i = 0; i < b.length; i++) this.chunks.push(b[i]); }
  raw(b: Uint8Array) { for (let i = 0; i < b.length; i++) this.chunks.push(b[i]); }
  finish() { return Uint8Array.from(this.chunks); }
}
const te = new TextEncoder(); const td = new TextDecoder();
const b64decode = (s: string) => { const bin = atob(String(s).replace(/-/g, '+').replace(/_/g, '/')); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };
const b64encode = (b: Uint8Array) => { let bin = ''; for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(bin); };
const WIRE: Record<string, number> = { double: 1, fixed64: 1, sfixed64: 1, float: 5, fixed32: 5, sfixed32: 5, string: 2, bytes: 2 };
const wireOf = (type: string) => WIRE[type] ?? 0;
const toBig = (v: unknown, field: string): bigint => {
  if (typeof v === 'bigint') return v;
  if (typeof v === 'boolean') return v ? 1n : 0n;
  if (typeof v === 'number') { if (!Number.isInteger(v)) throw new Error(`Field "${field}" needs a whole number, got ${v}.`); return BigInt(v); }
  if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) return BigInt(v.trim());
  throw new Error(`Field "${field}" needs a number, got ${JSON.stringify(v)}.`);
};

function writeScalar(w: Writer, type: string, v: unknown, field: string) {
  const dv = new DataView(new ArrayBuffer(8));
  switch (type) {
    case 'double': dv.setFloat64(0, Number(v), true); w.raw(new Uint8Array(dv.buffer)); return;
    case 'float': dv.setFloat32(0, Number(v), true); w.raw(new Uint8Array(dv.buffer, 0, 4)); return;
    case 'fixed64': dv.setBigUint64(0, BigInt.asUintN(64, toBig(v, field)), true); w.raw(new Uint8Array(dv.buffer)); return;
    case 'sfixed64': dv.setBigInt64(0, BigInt.asIntN(64, toBig(v, field)), true); w.raw(new Uint8Array(dv.buffer)); return;
    case 'fixed32': dv.setUint32(0, Number(toBig(v, field)) >>> 0, true); w.raw(new Uint8Array(dv.buffer, 0, 4)); return;
    case 'sfixed32': dv.setInt32(0, Number(toBig(v, field)) | 0, true); w.raw(new Uint8Array(dv.buffer, 0, 4)); return;
    case 'bool': if (typeof v !== 'boolean' && v !== 'true' && v !== 'false') throw new Error(`Field "${field}" needs true or false, got ${JSON.stringify(v)}.`); w.varint(v === true || v === 'true' ? 1 : 0); return;
    case 'string': if (typeof v !== 'string') throw new Error(`Field "${field}" needs text, got ${JSON.stringify(v)}.`); w.bytes(te.encode(v)); return;
    case 'bytes': try { w.bytes(b64decode(String(v))); } catch { throw new Error(`Field "${field}" needs base64 bytes.`); } return;
    case 'sint32': case 'sint64': { const n = toBig(v, field); w.varint((n << 1n) ^ (n >> 63n)); return; }
    default: w.varint(toBig(v, field)); // int32, int64, uint32, uint64 (negative int32 is sign-extended to ten bytes)
  }
}

/** Encode a JSON value as the protobuf message `typeName`. Field names may be as written or lowerCamel. */
export function encodeMessage(file: ProtoFile, typeName: string, value: unknown): Uint8Array {
  const msg = file.messages.get(typeName);
  if (!msg) throw new Error(`The message type "${typeName}" is not defined in this .proto file${file.imports.length ? ' (types from imported files are not available here)' : ''}.`);
  if (value === null || value === undefined) return new Uint8Array();
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error(`"${typeName}" needs a JSON object.`);
  const w = new Writer();
  const obj = value as Record<string, unknown>;
  const known = new Set<string>();
  const one = (w: Writer, f: ProtoField, type: string, v: unknown, number: number) => {
    if (SCALARS.has(type)) { w.tag(number, wireOf(type)); writeScalar(w, type, v, f.name); return; }
    const e = file.enums.get(type);
    if (e) {
      const n = typeof v === 'number' ? v : e.values.find((x) => x.name === v)?.number;
      if (n === undefined) throw new Error(`"${String(v)}" is not a value of the enum ${e.name} (field "${f.name}"). Values: ${e.values.map((x) => x.name).join(', ')}.`);
      w.tag(number, 0); w.varint(n); return;
    }
    w.tag(number, 2); w.bytes(encodeMessage(file, type, v));
  };
  for (const f of msg.fields) {
    known.add(f.name); known.add(f.jsonName);
    const v = obj[f.name] !== undefined ? obj[f.name] : obj[f.jsonName];
    if (v === undefined || v === null) continue;
    if (f.map) {
      if (typeof v !== 'object' || Array.isArray(v)) throw new Error(`Field "${f.name}" is a map and needs a JSON object.`);
      for (const [k, mv] of Object.entries(v as object)) {
        const entry = new Writer();
        entry.tag(1, wireOf(f.map.key)); writeScalar(entry, f.map.key, f.map.key === 'string' ? k : f.map.key === 'bool' ? k === 'true' : k, f.name);
        one(entry, f, f.map.value, mv, 2);
        w.tag(f.number, 2); w.bytes(entry.finish());
      }
    } else if (f.repeated) {
      if (!Array.isArray(v)) throw new Error(`Field "${f.name}" is repeated and needs a JSON array.`);
      const packable = (SCALARS.has(f.type) && f.type !== 'string' && f.type !== 'bytes') || file.enums.has(f.type);
      const packed = packable && (f.packed ?? file.syntax !== 'proto2');
      if (packed && v.length) {
        const inner = new Writer();
        for (const item of v) {
          if (file.enums.has(f.type)) { const e = file.enums.get(f.type)!; const n = typeof item === 'number' ? item : e.values.find((x) => x.name === item)?.number; if (n === undefined) throw new Error(`"${String(item)}" is not a value of the enum ${e.name} (field "${f.name}").`); inner.varint(n); }
          else writeScalar(inner, f.type, item, f.name);
        }
        w.tag(f.number, 2); w.bytes(inner.finish());
      } else for (const item of v) one(w, f, f.type, item, f.number);
    } else {
      // proto3 leaves default values off the wire unless the field tracks presence.
      const implicit = file.syntax !== 'proto2' && !f.optional && !f.oneof;
      if (implicit && (v === 0 || v === '' || v === false || v === '0') && (SCALARS.has(f.type) || file.enums.has(f.type))) continue;
      one(w, f, f.type, v, f.number);
    }
  }
  const unknown = Object.keys(obj).filter((k) => !known.has(k));
  if (unknown.length) throw new Error(`${msg.name} has no field named ${unknown.map((k) => `"${k}"`).join(', ')}. Fields: ${msg.fields.map((f) => f.name).join(', ') || 'none'}.`);
  return w.finish();
}

class Reader {
  pos = 0;
  constructor(public buf: Uint8Array) {}
  get done() { return this.pos >= this.buf.length; }
  varint(): bigint { let shift = 0n; let out = 0n; for (;;) { if (this.pos >= this.buf.length) throw new Error('The message ends in the middle of a value.'); const b = this.buf[this.pos++]; out |= BigInt(b & 0x7f) << shift; if (!(b & 0x80)) return out; shift += 7n; if (shift > 70n) throw new Error('The message has an invalid number.'); } }
  take(n: number) { if (this.pos + n > this.buf.length) throw new Error('The message ends in the middle of a value.'); const b = this.buf.subarray(this.pos, this.pos + n); this.pos += n; return b; }
  view(n: number) { const b = this.take(n); return new DataView(b.buffer, b.byteOffset, n); }
}
const num = (n: bigint): number | string => (n >= BigInt(Number.MIN_SAFE_INTEGER) && n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : n.toString());

function readScalar(r: Reader, type: string, wire: number): unknown {
  switch (type) {
    case 'double': return r.view(8).getFloat64(0, true);
    case 'float': return r.view(4).getFloat32(0, true);
    case 'fixed64': return num(r.view(8).getBigUint64(0, true));
    case 'sfixed64': return num(r.view(8).getBigInt64(0, true));
    case 'fixed32': return r.view(4).getUint32(0, true);
    case 'sfixed32': return r.view(4).getInt32(0, true);
    case 'bool': return r.varint() !== 0n;
    case 'string': return td.decode(r.take(Number(r.varint())));
    case 'bytes': return b64encode(r.take(Number(r.varint())));
    case 'sint32': case 'sint64': { const n = r.varint(); return num((n >> 1n) ^ -(n & 1n)); }
    case 'int32': return Number(BigInt.asIntN(32, r.varint()));
    case 'uint32': return Number(BigInt.asUintN(32, r.varint()));
    case 'int64': return num(BigInt.asIntN(64, r.varint()));
    default: void wire; return num(r.varint());
  }
}
function skip(r: Reader, wire: number) {
  if (wire === 0) r.varint(); else if (wire === 1) r.take(8); else if (wire === 2) r.take(Number(r.varint())); else if (wire === 5) r.take(4);
  else throw new Error(`The message uses wire type ${wire}, which is not supported.`);
}

/** Decode protobuf bytes as the message `typeName`. Field names are as written in the .proto file. */
export function decodeMessage(file: ProtoFile, typeName: string, bytes: Uint8Array): Record<string, unknown> {
  const msg = file.messages.get(typeName);
  if (!msg) throw new Error(`The message type "${typeName}" is not defined in this .proto file.`);
  const out: Record<string, unknown> = {};
  const byNumber = new Map(msg.fields.map((f) => [f.number, f]));
  const top = new Reader(bytes);
  const value = (r: Reader, type: string, wire: number): unknown => {
    if (SCALARS.has(type)) return readScalar(r, type, wire);
    const e = file.enums.get(type);
    if (e) { const n = Number(BigInt.asIntN(32, r.varint())); return e.values.find((x) => x.number === n)?.name ?? n; }
    return decodeMessage(file, type, r.take(Number(r.varint())));
  };
  const r = top;
  while (!r.done) {
    const tag = Number(r.varint()); const number = tag >>> 3; const wire = tag & 7;
    const f = byNumber.get(number);
    if (!f) { skip(r, wire); continue; }
    if (f.map) {
      const entry = new Reader(r.take(Number(r.varint())));
      let k: unknown = f.map.key === 'string' ? '' : f.map.key === 'bool' ? false : 0;
      let v: unknown = SCALARS.has(f.map.value) ? scalarDefault(f.map.value) : file.enums.has(f.map.value) ? file.enums.get(f.map.value)!.values[0]?.name : {};
      while (!entry.done) { const t2 = Number(entry.varint()); if (t2 >>> 3 === 1) k = readScalar(entry, f.map.key, t2 & 7); else if (t2 >>> 3 === 2) v = value(entry, f.map.value, t2 & 7); else skip(entry, t2 & 7); }
      (out[f.name] ??= {}); (out[f.name] as Record<string, unknown>)[String(k)] = v;
    } else if (f.repeated) {
      const list = (out[f.name] ??= []) as unknown[];
      const packable = (SCALARS.has(f.type) && f.type !== 'string' && f.type !== 'bytes') || file.enums.has(f.type);
      if (packable && wire === 2) {
        const end = Number(r.varint()) + r.pos;
        while (r.pos < end) list.push(value(r, f.type, wireOf(f.type)));
      } else list.push(value(r, f.type, wire));
    } else out[f.name] = value(r, f.type, wire);
  }
  // proto3 JSON shows fields that were left off the wire with their default value.
  if (file.syntax !== 'proto2') for (const f of msg.fields) {
    if (out[f.name] !== undefined || f.optional || f.oneof) continue;
    if (f.map) out[f.name] = {}; else if (f.repeated) out[f.name] = [];
    else if (SCALARS.has(f.type)) out[f.name] = scalarDefault(f.type);
    else if (file.enums.has(f.type)) out[f.name] = file.enums.get(f.type)!.values.find((x) => x.number === 0)?.name ?? 0;
  }
  return out;
}

/* ---------------------------------------- gRPC-Web and Connect framing ---------------------------------------- */

/** One length-prefixed frame: a flag byte, a 4-byte big-endian length, then the payload. */
export function frame(payload: Uint8Array, flag = 0): Uint8Array {
  const out = new Uint8Array(5 + payload.length);
  out[0] = flag; new DataView(out.buffer).setUint32(1, payload.length, false); out.set(payload, 5);
  return out;
}
export function readFrames(body: Uint8Array): { flag: number; payload: Uint8Array }[] {
  const out: { flag: number; payload: Uint8Array }[] = [];
  let pos = 0;
  while (pos + 5 <= body.length) {
    const len = new DataView(body.buffer, body.byteOffset + pos + 1, 4).getUint32(0, false);
    if (pos + 5 + len > body.length) throw new Error('The response ends in the middle of a message.');
    out.push({ flag: body[pos], payload: body.subarray(pos + 5, pos + 5 + len) });
    pos += 5 + len;
  }
  if (pos !== body.length) throw new Error('The response is not a valid gRPC-Web or Connect stream.');
  return out;
}
export const GRPC_CODES = ['OK', 'CANCELLED', 'UNKNOWN', 'INVALID_ARGUMENT', 'DEADLINE_EXCEEDED', 'NOT_FOUND', 'ALREADY_EXISTS', 'PERMISSION_DENIED', 'RESOURCE_EXHAUSTED', 'FAILED_PRECONDITION', 'ABORTED', 'OUT_OF_RANGE', 'UNIMPLEMENTED', 'INTERNAL', 'UNAVAILABLE', 'DATA_LOSS', 'UNAUTHENTICATED'];
const pct = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

export interface GrpcResult { code: number; codeName: string; message: string; messages: unknown[]; trailers: [string, string][]; headers: [string, string][] }

/** Read a gRPC-Web response body (binary or base64 "-text"): data frames, then a trailers frame. */
export function readGrpcWeb(file: ProtoFile, outputType: string, body: Uint8Array, headers: [string, string][], httpStatus: number): GrpcResult {
  const h = (n: string) => headers.find(([k]) => k.toLowerCase() === n)?.[1];
  const contentType = h('content-type') ?? '';
  let bytes = body;
  if (/grpc-web-text/i.test(contentType)) { try { bytes = b64decode(td.decode(body).replace(/\s+/g, '')); } catch { throw new Error('The response says it is base64 (grpc-web-text) but could not be decoded.'); } }
  const trailers: [string, string][] = []; const messages: unknown[] = [];
  if (/grpc/i.test(contentType) || (!contentType && bytes.length >= 5)) {
    for (const f of readFrames(bytes)) {
      if (f.flag & 0x80) for (const line of td.decode(f.payload).split(/\r?\n/)) { const at = line.indexOf(':'); if (at > 0) trailers.push([line.slice(0, at).trim().toLowerCase(), line.slice(at + 1).trim()]); }
      else if (f.flag & 0x01) throw new Error('The response is compressed, which is not supported here. Remove the grpc-accept-encoding metadata.');
      else messages.push(decodeMessage(file, outputType, f.payload));
    }
  } else if (httpStatus === 200 && bytes.length) throw new Error(`The server answered with "${contentType || 'no content type'}", not gRPC-Web. Check that this address serves gRPC-Web (for example through Envoy), or use another transport.`);
  const t = (n: string) => trailers.find(([k]) => k === n)?.[1] ?? h(n);
  const raw = t('grpc-status');
  // Without a grpc-status the HTTP status is mapped the way the gRPC specification says.
  const code = raw !== undefined ? Number(raw) : httpStatus === 200 ? (messages.length ? 0 : 2) : ({ 400: 13, 401: 16, 403: 7, 404: 12, 429: 14, 502: 14, 503: 14, 504: 14 } as Record<number, number>)[httpStatus] ?? 2;
  return { code, codeName: GRPC_CODES[code] ?? `CODE_${code}`, message: pct(t('grpc-message') ?? (raw === undefined && httpStatus !== 200 ? `HTTP ${httpStatus}` : '')), messages, trailers, headers };
}

const CONNECT_CODES: Record<string, number> = { canceled: 1, unknown: 2, invalid_argument: 3, deadline_exceeded: 4, not_found: 5, already_exists: 6, permission_denied: 7, resource_exhausted: 8, failed_precondition: 9, aborted: 10, out_of_range: 11, unimplemented: 12, internal: 13, unavailable: 14, data_loss: 15, unauthenticated: 16 };
/** Read a Connect protocol response with the JSON codec: unary (plain JSON) or streaming (enveloped). */
export function readConnect(body: Uint8Array, headers: [string, string][], httpStatus: number, streaming: boolean): GrpcResult {
  const text = () => td.decode(body);
  const fail = (j: any, fallback: string): GrpcResult => {
    const code = CONNECT_CODES[String(j?.code ?? '')] ?? 2;
    return { code, codeName: GRPC_CODES[code], message: String(j?.message ?? fallback), messages: [], trailers: [], headers };
  };
  if (!streaming) {
    let j: any; try { j = body.length ? JSON.parse(text()) : {}; } catch { return fail(null, `HTTP ${httpStatus}: the response is not JSON. Check that this address serves the Connect protocol.`); }
    if (httpStatus !== 200) return fail(j, `HTTP ${httpStatus}`);
    return { code: 0, codeName: 'OK', message: '', messages: [j], trailers: headers.filter(([k]) => k.toLowerCase().startsWith('trailer-')).map(([k, v]) => [k.slice(8).toLowerCase(), v]), headers };
  }
  if (httpStatus !== 200) { let j: any = null; try { j = JSON.parse(text()); } catch { /* not json */ } return fail(j, `HTTP ${httpStatus}`); }
  const messages: unknown[] = []; let end: any = {};
  for (const f of readFrames(body)) { const j = JSON.parse(td.decode(f.payload) || '{}'); if (f.flag & 0x02) end = j; else messages.push(j); }
  const trailers: [string, string][] = Object.entries(end.metadata ?? {}).flatMap(([k, v]) => (Array.isArray(v) ? v : [v]).map((x) => [k.toLowerCase(), String(x)] as [string, string]));
  if (end.error) return { ...fail(end.error, 'The stream ended with an error'), messages, trailers };
  return { code: 0, codeName: 'OK', message: '', messages, trailers, headers };
}

export type Transport = 'native' | 'grpc-web' | 'connect';
/** Why the two HTTP transports cannot call a method that takes a stream of requests. */
export const WEB_NO_REQUEST_STREAM = 'This method takes a stream of requests. Client-streaming and bidirectional calls cannot be made with gRPC-Web or Connect here: the gRPC-Web protocol has no request streaming, and a browser cannot send a request body in pieces while it reads the response. Choose "gRPC (through the backend)" for this method.';
/** The HTTP base address for the gRPC-Web and Connect transports. */
export function httpBase(server: string, tls: boolean): string {
  const s = (server ?? '').trim().replace(/\/+$/, '');
  if (!s) throw new Error('Enter the server address.');
  return /^https?:\/\//i.test(s) ? s : `${tls ? 'https' : 'http'}://${s}`;
}
/** host:port for the native transport. */
export const nativeTarget = (server: string) => (server ?? '').trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/\/.*$/, '');

/** The HTTP request for a gRPC-Web or Connect call (to send through the HTTP engine). */
export function buildCall(file: ProtoFile, o: { transport: 'grpc-web' | 'connect'; server: string; tls: boolean; service: ProtoService; method: ProtoMethod; message: unknown; metadata: [string, string][]; timeoutSec?: number }) {
  if (o.method.clientStreaming) throw new Error(WEB_NO_REQUEST_STREAM);
  const url = `${httpBase(o.server, o.tls)}/${o.service.fullName}/${o.method.name}`;
  const headers: [string, string][] = [...o.metadata];
  if (o.transport === 'grpc-web') {
    headers.push(['Content-Type', 'application/grpc-web+proto'], ['Accept', 'application/grpc-web+proto'], ['X-Grpc-Web', '1'], ['X-User-Agent', 'devvy-grpc-web/2']);
    if (o.timeoutSec) headers.push(['Grpc-Timeout', `${Math.round(o.timeoutSec * 1000)}m`]);
    return { url, headers, bytes: frame(encodeMessage(file, o.method.input, o.message)) };
  }
  headers.push(['Connect-Protocol-Version', '1']);
  if (o.timeoutSec) headers.push(['Connect-Timeout-Ms', String(Math.round(o.timeoutSec * 1000))]);
  const json = te.encode(JSON.stringify(o.message ?? {}));
  if (o.method.serverStreaming) { headers.push(['Content-Type', 'application/connect+json']); return { url, headers, bytes: frame(json) }; }
  headers.push(['Content-Type', 'application/json']);
  return { url, headers, bytes: json };
}
