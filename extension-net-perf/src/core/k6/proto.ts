/**
 * gRPC: the services and methods in .proto files (a small parser of its own: packages, imports, messages,
 * enums, services, streams, maps, oneofs) with a sample JSON request for each method; and listing a
 * server's services through gRPC server reflection (grpc.reflection.v1alpha / v1) over Node's HTTP/2.
 */
import * as fs from 'node:fs';
import * as http2 from 'node:http2';
import * as path from 'node:path';

export interface ProtoField { name: string; type: string; repeated: boolean; map?: [string, string] }
export interface ProtoMessage { fullName: string; fields: ProtoField[] }
export interface ProtoMethod { service: string; name: string; full: string; input: string; output: string; clientStream: boolean; serverStream: boolean }
export interface ProtoSet { messages: Map<string, ProtoMessage>; enums: Map<string, string[]>; methods: ProtoMethod[] }

function tokenize(src: string): string[] {
  const s = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
  return s.match(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[A-Za-z_][\w.]*|\.[A-Za-z_][\w.]*|-?\d[\w.+-]*|[{}()<>[\];=,:]/g) ?? [];
}

export function emptySet(): ProtoSet { return { messages: new Map(), enums: new Map(), methods: [] }; }

/** Parse one .proto source into `set`; returns its imports. */
export function parseProto(src: string, set: ProtoSet = emptySet()): { imports: string[]; set: ProtoSet } {
  const t = tokenize(src);
  let i = 0, pkg = '';
  const imports: string[] = [];
  const unquote = (x: string) => x.slice(1, -1);
  const skipBlock = () => { let d = 0; do { if (t[i] === '{') d++; else if (t[i] === '}') d--; i++; } while (d > 0 && i < t.length); };
  const skipStatement = () => { while (i < t.length && t[i] !== ';' && t[i] !== '{') i++; if (t[i] === '{') skipBlock(); else i++; };
  const pending: { scope: string; fields: ProtoField[]; msg: ProtoMessage }[] = [];

  const message = (scope: string) => {
    const name = t[++i]; i++; // name, {
    const fullName = scope ? `${scope}.${name}` : name;
    const msg: ProtoMessage = { fullName, fields: [] };
    set.messages.set(fullName, msg);
    pending.push({ scope: fullName, fields: msg.fields, msg });
    i++;
    body(fullName, msg);
  };
  const enumDecl = (scope: string) => {
    const name = t[++i]; i += 2;
    const values: string[] = [];
    while (i < t.length && t[i] !== '}') {
      if (t[i] === 'option' || t[i] === 'reserved') { skipStatement(); continue; }
      if (/^[A-Za-z_]/.test(t[i]) && t[i + 1] === '=') values.push(t[i]);
      while (i < t.length && t[i] !== ';' && t[i] !== '}') { if (t[i] === '[') { while (t[i] !== ']') i++; } i++; }
      if (t[i] === ';') i++;
    }
    i++;
    set.enums.set(scope ? `${scope}.${name}` : name, values);
  };
  const body = (scope: string, msg: ProtoMessage) => {
    while (i < t.length && t[i] !== '}') {
      const w = t[i];
      if (w === 'message') { message(scope); continue; }
      if (w === 'enum') { enumDecl(scope); continue; }
      if (w === 'oneof') { i += 3; body(scope, msg); continue; }
      if (w === 'option' || w === 'reserved' || w === 'extensions' || w === 'extend') { skipStatement(); continue; }
      if (w === ';') { i++; continue; }
      let repeated = false;
      if (w === 'repeated' || w === 'optional' || w === 'required') { repeated = w === 'repeated'; i++; }
      let type = t[i], map: [string, string] | undefined;
      if (type === 'map' && t[i + 1] === '<') { map = [t[i + 2], t[i + 4]]; i += 6; type = 'map'; } else i++;
      const name = t[i];
      msg.fields.push({ name, type, repeated, map });
      skipStatement();
    }
    i++;
  };

  while (i < t.length) {
    const w = t[i];
    if (w === 'package') { pkg = t[i + 1]; skipStatement(); }
    else if (w === 'import') { const f = t[i + 1] === 'public' || t[i + 1] === 'weak' ? t[i + 2] : t[i + 1]; imports.push(unquote(f)); skipStatement(); }
    else if (w === 'message') message(pkg);
    else if (w === 'enum') enumDecl(pkg);
    else if (w === 'service') {
      const svc = t[i + 1]; i += 3;
      const full = pkg ? `${pkg}.${svc}` : svc;
      while (i < t.length && t[i] !== '}') {
        if (t[i] !== 'rpc') { skipStatement(); continue; }
        const name = t[i + 1]; i += 3; // rpc Name (
        const cs = t[i] === 'stream'; if (cs) i++;
        const input = t[i]; i += 3; // Type ) returns
        if (t[i] === '(') i++;
        const ss = t[i] === 'stream'; if (ss) i++;
        const output = t[i]; i += 2;
        const m: ProtoMethod = { service: full, name, full: `${full}/${name}`, input, output, clientStream: cs, serverStream: ss };
        RAW.set(m, { scope: full, input, output });
        set.methods.push(m);
        if (t[i] === '{') skipBlock(); else if (t[i] === ';') i++;
      }
      i++;
    } else skipStatement();
  }
  for (const p of pending) for (const f of p.fields) RAW.set(f, { scope: p.scope, type: f.map ? f.map[1] : f.type });
  resolveTypes(set);
  return { imports, set };
}

/** Names as written in the .proto file, kept so they can be resolved again once imported files are loaded. */
const RAW = new WeakMap<object, { scope: string; type?: string; input?: string; output?: string }>();

/** Resolve field and method types relative to their scope (run again after loading imports). */
export function resolveTypes(set: ProtoSet) {
  for (const m of set.messages.values()) for (const f of m.fields) {
    const r = RAW.get(f);
    if (!r?.type) continue;
    if (f.map) f.map = [f.map[0], resolveType(set, r.type, r.scope)];
    else f.type = resolveType(set, r.type, r.scope);
  }
  for (const m of set.methods) {
    const r = RAW.get(m);
    if (!r) continue;
    m.input = resolveType(set, r.input!, r.scope, true);
    m.output = resolveType(set, r.output!, r.scope, true);
  }
}

const SCALARS: Record<string, unknown> = { double: 0, float: 0, int32: 0, int64: '0', uint32: 0, uint64: '0', sint32: 0, sint64: '0', fixed32: 0, fixed64: '0', sfixed32: 0, sfixed64: '0', bool: false, string: '', bytes: '' };
function resolveType(set: ProtoSet, type: string, scope: string, inPackage = false): string {
  if (type in SCALARS) return type;
  if (type.startsWith('.')) return type.slice(1);
  const parts = scope.split('.');
  // A service's scope is its package: drop the service name itself.
  if (inPackage) parts.pop();
  for (let k = parts.length; k >= 0; k--) {
    const c = [...parts.slice(0, k), type].filter(Boolean).join('.');
    if (set.messages.has(c) || set.enums.has(c)) return c;
  }
  // Not (yet) known: assume the package, as protoc would for a type in an import not loaded.
  return inPackage && !type.includes('.') && parts.length ? `${parts.join('.')}.${type}` : type;
}

const WELL_KNOWN: Record<string, unknown> = { 'google.protobuf.Timestamp': '2026-01-01T00:00:00Z', 'google.protobuf.Duration': '1s', 'google.protobuf.Empty': {}, 'google.protobuf.Struct': {}, 'google.protobuf.Any': {}, 'google.protobuf.StringValue': '', 'google.protobuf.Int32Value': 0, 'google.protobuf.Int64Value': '0', 'google.protobuf.BoolValue': false, 'google.protobuf.DoubleValue': 0 };

/** A sample JSON message (proto3 JSON mapping: lowerCamelCase names). */
export function sampleMessage(set: ProtoSet, type: string, depth = 0): unknown {
  if (type in WELL_KNOWN) return WELL_KNOWN[type];
  if (type in SCALARS) return SCALARS[type];
  const en = set.enums.get(type);
  if (en) return en[0] ?? 0;
  const m = set.messages.get(type);
  if (!m || depth > 5) return {};
  const out: Record<string, unknown> = {};
  for (const f of m.fields) {
    const key = f.name.replace(/_([a-z])/g, (_x, c: string) => c.toUpperCase());
    const v = f.map ? { key: sampleMessage(set, f.map[1], depth + 1) } : sampleMessage(set, f.type, depth + 1);
    out[key] = f.repeated ? [v] : v;
  }
  return out;
}

/** Load .proto files and their imports (searched in the import paths and next to the file). */
export function loadProtoFiles(files: string[], importPaths: string[]): ProtoSet {
  const set = emptySet();
  const seen = new Set<string>();
  const load = (file: string, from?: string) => {
    const candidates = path.isAbsolute(file) ? [file] : [...(from ? [path.join(path.dirname(from), file)] : []), ...importPaths.map((p) => path.join(p, file))];
    const found = candidates.find((c) => fs.existsSync(c));
    if (!found) { if (!file.startsWith('google/protobuf/')) throw new Error(`Cannot find ${file} (add its folder to the import paths).`); return; }
    if (seen.has(found)) return;
    seen.add(found);
    const { imports } = parseProto(fs.readFileSync(found, 'utf8'), set);
    for (const imp of imports) load(imp, found);
  };
  for (const f of files) load(f);
  resolveTypes(set);
  return set;
}

/* ---------- server reflection ---------- */

// Minimal protobuf wire format: varints and length-delimited fields.
function varint(n: number): Buffer { const b: number[] = []; while (n > 127) { b.push((n & 127) | 128); n = Math.floor(n / 128); } b.push(n); return Buffer.from(b); }
function field(no: number, payload: Buffer | string): Buffer { const p = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf8'); return Buffer.concat([varint((no << 3) | 2), varint(p.length), p]); }
export function readFields(buf: Buffer): { no: number; wire: number; value: Buffer | number }[] {
  const out: { no: number; wire: number; value: Buffer | number }[] = [];
  let i = 0;
  const rv = () => { let r = 0, mul = 1, b: number; do { b = buf[i++]; r += (b & 127) * mul; mul *= 128; } while (b & 128 && i < buf.length); return r; };
  while (i < buf.length) {
    const key = rv(), no = Math.floor(key / 8), wire = key & 7;
    if (wire === 0) out.push({ no, wire, value: rv() });
    else if (wire === 2) { const len = rv(); out.push({ no, wire, value: buf.subarray(i, i + len) }); i += len; }
    else if (wire === 1) { i += 8; } else if (wire === 5) { i += 4; } else break;
  }
  return out;
}
const str = (f: { value: Buffer | number } | undefined) => (f && Buffer.isBuffer(f.value) ? f.value.toString('utf8') : '');

/** gRPC frames: 1 byte flag, 4 bytes length, message. */
export function grpcFrame(msg: Buffer): Buffer { const h = Buffer.alloc(5); h.writeUInt32BE(msg.length, 1); return Buffer.concat([h, msg]); }
export function grpcUnframe(buf: Buffer): Buffer[] {
  const out: Buffer[] = [];
  let i = 0;
  while (i + 5 <= buf.length) { const len = buf.readUInt32BE(i + 1); out.push(buf.subarray(i + 5, i + 5 + len)); i += 5 + len; }
  return out;
}

async function reflectCall(address: string, tls: boolean, requests: Buffer[], timeoutMs: number, version: 'v1' | 'v1alpha'): Promise<Buffer[]> {
  const client = http2.connect(`${tls ? 'https' : 'http'}://${address}`);
  try {
    return await new Promise<Buffer[]>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`No answer from ${address} within ${timeoutMs / 1000} s.`)), timeoutMs);
      client.on('error', (e) => { clearTimeout(timer); reject(e); });
      const req = client.request({ ':method': 'POST', ':path': `/grpc.reflection.${version}.ServerReflection/ServerReflectionInfo`, 'content-type': 'application/grpc', te: 'trailers' });
      const chunks: Buffer[] = [];
      let status = '', message = '';
      req.on('response', (h) => { if (h['grpc-status'] !== undefined) { status = String(h['grpc-status']); message = String(h['grpc-message'] ?? ''); } });
      req.on('trailers', (h) => { status = String(h['grpc-status'] ?? ''); message = decodeURIComponent(String(h['grpc-message'] ?? '')); });
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => { clearTimeout(timer); if (status && status !== '0') reject(Object.assign(new Error(`Reflection failed: status ${status}${message ? ` (${message})` : ''}`), { grpcStatus: Number(status) })); else resolve(grpcUnframe(Buffer.concat(chunks))); });
      req.on('error', (e) => { clearTimeout(timer); reject(e); });
      for (const r of requests) req.write(grpcFrame(r));
      req.end();
    });
  } finally { client.close(); }
}

/** Decode FileDescriptorProto bytes into the set (services, methods, messages with fields). */
export function addFileDescriptor(set: ProtoSet, fd: Buffer) {
  const f = readFields(fd);
  const pkg = str(f.find((x) => x.no === 2));
  const TYPES: Record<number, string> = { 1: 'double', 2: 'float', 3: 'int64', 4: 'uint64', 5: 'int32', 6: 'fixed64', 7: 'fixed32', 8: 'bool', 9: 'string', 12: 'bytes', 13: 'uint32', 15: 'sfixed32', 16: 'sfixed64', 17: 'sint32', 18: 'sint64' };
  const msg = (buf: Buffer, scope: string) => {
    const m = readFields(buf);
    const full = `${scope ? `${scope}.` : ''}${str(m.find((x) => x.no === 1))}`;
    const nested = m.filter((x) => x.no === 3).map((x) => x.value as Buffer);
    const mapEntries = new Map<string, [string, string]>();
    for (const n of nested) {
      const nf = readFields(n);
      const opts = nf.find((x) => x.no === 7);
      const isMap = opts && Buffer.isBuffer(opts.value) && readFields(opts.value).some((o) => o.no === 7 && o.value === 1);
      if (isMap) {
        const fs2 = nf.filter((x) => x.no === 2).map((x) => readFields(x.value as Buffer));
        const ty = (ff: ReturnType<typeof readFields>) => { const t = Number(ff.find((x) => x.no === 5)?.value); return TYPES[t] ?? str(ff.find((x) => x.no === 6)).replace(/^\./, ''); };
        mapEntries.set(`${full}.${str(nf.find((x) => x.no === 1))}`, [ty(fs2[0] ?? []), ty(fs2[1] ?? [])]);
      } else msg(n, full);
    }
    for (const e of m.filter((x) => x.no === 4)) { const ef = readFields(e.value as Buffer); set.enums.set(`${full}.${str(ef.find((x) => x.no === 1))}`, ef.filter((x) => x.no === 2).map((v) => str(readFields(v.value as Buffer).find((x) => x.no === 1)))); }
    const fields: ProtoField[] = m.filter((x) => x.no === 2).map((x) => {
      const ff = readFields(x.value as Buffer);
      const t = Number(ff.find((y) => y.no === 5)?.value);
      const written = str(ff.find((y) => y.no === 6));
      const tn = written.replace(/^\./, '');
      // Type names are usually fully qualified (".pkg.Type"), but some servers send them relative to the message.
      const scopes = full.split('.');
      const map = written.startsWith('.') ? mapEntries.get(tn) : scopes.map((_s, k) => mapEntries.get([...scopes.slice(0, scopes.length - k), tn].join('.'))).find(Boolean);
      const field: ProtoField = { name: str(ff.find((y) => y.no === 1)), type: map ? 'map' : TYPES[t] ?? tn, repeated: !map && Number(ff.find((y) => y.no === 4)?.value) === 3, map };
      if (!(t in TYPES) && !written.startsWith('.')) RAW.set(field, { scope: full, type: map ? map[1] : tn });
      return field;
    });
    set.messages.set(full, { fullName: full, fields });
  };
  for (const x of f.filter((y) => y.no === 4)) msg(x.value as Buffer, pkg);
  for (const x of f.filter((y) => y.no === 5)) { const ef = readFields(x.value as Buffer); set.enums.set(`${pkg ? `${pkg}.` : ''}${str(ef.find((y) => y.no === 1))}`, ef.filter((y) => y.no === 2).map((v) => str(readFields(v.value as Buffer).find((z) => z.no === 1)))); }
  for (const s of f.filter((y) => y.no === 6)) {
    const sf = readFields(s.value as Buffer);
    const name = str(sf.find((y) => y.no === 1));
    const full = pkg ? `${pkg}.${name}` : name;
    for (const mm of sf.filter((y) => y.no === 2)) {
      const mf = readFields(mm.value as Buffer);
      const mname = str(mf.find((y) => y.no === 1));
      if (set.methods.some((x) => x.full === `${full}/${mname}`)) continue;
      const input = str(mf.find((y) => y.no === 2)), output = str(mf.find((y) => y.no === 3));
      const m: ProtoMethod = { service: full, name: mname, full: `${full}/${mname}`, input: input.replace(/^\./, ''), output: output.replace(/^\./, ''), clientStream: mf.find((y) => y.no === 5)?.value === 1, serverStream: mf.find((y) => y.no === 6)?.value === 1 };
      RAW.set(m, { scope: full, input, output });
      set.methods.push(m);
    }
  }
}

/** List a server's methods with server reflection: the services, then the files that define them. */
export async function reflectMethods(address: string, tls: boolean, timeoutMs = 10_000): Promise<ProtoSet> {
  let version: 'v1' | 'v1alpha' = 'v1';
  let list: Buffer[];
  try { list = await reflectCall(address, tls, [field(7, '')], timeoutMs, version); }
  catch (e) { if ((e as { grpcStatus?: number }).grpcStatus !== 12) throw e; version = 'v1alpha'; list = await reflectCall(address, tls, [field(7, '')], timeoutMs, version); }
  const services: string[] = [];
  for (const r of list) for (const fld of readFields(r)) if (fld.no === 6 && Buffer.isBuffer(fld.value)) for (const s of readFields(fld.value)) if (s.no === 1) services.push(str(readFields(s.value as Buffer).find((x) => x.no === 1)));
  const wanted = services.filter((s) => !s.startsWith('grpc.reflection.'));
  const set = emptySet();
  if (!wanted.length) return set;
  const files = await reflectCall(address, tls, wanted.map((s) => field(4, s)), timeoutMs, version);
  const loaded = new Set<string>(), deps = new Set<string>();
  const take = (responses: Buffer[]) => {
    for (const r of responses) for (const fld of readFields(r)) if (fld.no === 4 && Buffer.isBuffer(fld.value)) for (const fd of readFields(fld.value)) if (fd.no === 1 && Buffer.isBuffer(fd.value)) {
      const ff = readFields(fd.value);
      const name = str(ff.find((x) => x.no === 1));
      if (loaded.has(name)) continue;
      loaded.add(name);
      for (const d of ff.filter((x) => x.no === 3)) deps.add(str(d));
      addFileDescriptor(set, fd.value);
    }
  };
  take(files);
  // Servers may answer with only the file that defines the service: fetch the files it imports too.
  for (let round = 0; round < 5; round++) {
    const missing = [...deps].filter((d) => !loaded.has(d));
    if (!missing.length) break;
    for (const d of missing) loaded.add(d);
    try { take(await reflectCall(address, tls, missing.map((d) => field(3, d)), timeoutMs, version)); } catch { break; }
  }
  resolveTypes(set);
  set.methods = set.methods.filter((m) => wanted.includes(m.service));
  return set;
}
