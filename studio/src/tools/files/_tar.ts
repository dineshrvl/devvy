/**
 * TAR archives, read and written on this device without loading them whole.
 * Reading: the 512-byte headers are walked through Blob slices, so a multi-gigabyte .tar lists at once and each
 * file is a slice of the archive. Handles ustar (name + prefix), GNU long names ('L') and PAX extended headers
 * (path, size, mtime), which between them cover what tar, bsdtar and 7-Zip write.
 * Writing: POSIX ustar with a PAX header where a name is long or not ASCII, or a file is 8 GiB or more.
 */
const BLOCK = 512;
const dec = new TextDecoder();
const enc = new TextEncoder();

export interface TarEntry { name: string; size: number; offset: number; modified: Date | null; directory: boolean; /** '0' file, '5' folder, '1' hard link, '2' symbolic link, and so on. */ type: string; mode: number; link: string }

const text = (b: Uint8Array, at: number, len: number) => { let end = at; while (end < at + len && b[end] !== 0) end++; return dec.decode(b.subarray(at, end)); };
function number(b: Uint8Array, at: number, len: number): number {
  // GNU base-256 for values that do not fit in octal digits.
  if (b[at] & 0x80) { let v = b[at] & 0x7f; for (let i = 1; i < len; i++) v = v * 256 + b[at + i]; return v; }
  const s = text(b, at, len).trim();
  return s ? parseInt(s, 8) || 0 : 0;
}
/** True when the 512 bytes are a tar header: the stored checksum matches the bytes. */
export function isTarHeader(b: Uint8Array): boolean {
  if (b.length < BLOCK) return false;
  const stored = number(b, 148, 8);
  let sum = 0, any = false;
  for (let i = 0; i < BLOCK; i++) { const v = i >= 148 && i < 156 ? 32 : b[i]; sum += v; if (b[i]) any = true; }
  return any && sum === stored;
}
function paxRecords(b: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {};
  let at = 0;
  while (at < b.length) {
    let sp = at;
    while (sp < b.length && b[sp] !== 32) sp++;
    const len = parseInt(dec.decode(b.subarray(at, sp)), 10);
    if (!len || at + len > b.length) break;
    const rec = dec.decode(b.subarray(sp + 1, at + len - 1));
    const eq = rec.indexOf('=');
    if (eq > 0) out[rec.slice(0, eq)] = rec.slice(eq + 1);
    at += len;
  }
  return out;
}

/** Lists a tar archive held in a Blob. Stops at the end-of-archive blocks or the end of the data. */
export async function listTar(file: Blob, signal?: AbortSignal): Promise<TarEntry[]> {
  const out: TarEntry[] = [];
  let at = 0, longName = '', longLink = '', pax: Record<string, string> = {}, global: Record<string, string> = {};
  // Headers are read through a moving window so that an archive of many small files does not cost a read per file.
  let win = new Uint8Array(0), winAt = 0;
  const read = async (pos: number, len: number): Promise<Uint8Array> => {
    if (pos < winAt || pos + len > winAt + win.length) {
      win = new Uint8Array(await file.slice(pos, Math.min(file.size, pos + Math.max(len, 256 * 1024))).arrayBuffer());
      winAt = pos;
    }
    return win.subarray(pos - winAt, pos - winAt + len);
  };
  while (at + BLOCK <= file.size) {
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    const h = await read(at, BLOCK);
    if (h.length < BLOCK) break;
    if (h.every((v) => v === 0)) break;
    if (!isTarHeader(h)) {
      if (!out.length) throw new Error('This file is not a TAR archive, or it is damaged.');
      throw new Error(`The TAR archive is damaged after "${out[out.length - 1].name}": a header failed its checksum.`);
    }
    const type = String.fromCharCode(h[156] || 48);
    let size = number(h, 124, 12);
    const data = at + BLOCK;
    const next = data + Math.ceil(size / BLOCK) * BLOCK;
    if (type === 'L' || type === 'K' || type === 'x' || type === 'g') {
      if (size > 1024 * 1024) throw new Error('The TAR archive has an extended header that is too large to be real.');
      const body = (await read(data, size)).slice();
      if (type === 'L') longName = text(body, 0, body.length);
      else if (type === 'K') longLink = text(body, 0, body.length);
      else if (type === 'x') pax = paxRecords(body);
      else global = { ...global, ...paxRecords(body) };
      at = next;
      continue;
    }
    const meta = { ...global, ...pax };
    const prefix = text(h, 257, 6) === 'ustar' ? text(h, 345, 155) : '';
    const name = meta.path ?? (longName || (prefix ? `${prefix}/${text(h, 0, 100)}` : text(h, 0, 100)));
    if (meta.size !== undefined && /^\d+$/.test(meta.size)) size = Number(meta.size);
    const mtime = meta.mtime !== undefined ? Number(meta.mtime) : number(h, 136, 12);
    const directory = type === '5' || (type === '0' && name.endsWith('/'));
    const isFile = type === '0' || type === '7';
    out.push({ name: directory && !name.endsWith('/') ? `${name}/` : name, size: isFile ? size : 0, offset: data, modified: mtime > 0 ? new Date(mtime * 1000) : null, directory, type, mode: number(h, 100, 8), link: meta.linkpath ?? (longLink || text(h, 157, 100)) });
    longName = ''; longLink = ''; pax = {};
    at = isFile || type === '0' ? data + Math.ceil(size / BLOCK) * BLOCK : next;
  }
  return out;
}

// ---------- writing ----------

export interface TarItem { path: string; data: Blob | Uint8Array; modified?: number; mode?: number }
const octal = (v: number, len: number) => enc.encode(`${Math.max(0, Math.floor(v)).toString(8).padStart(len - 1, '0')}\0`);
const isAscii = (s: string) => /^[\x20-\x7e]*$/.test(s);
/** Split a path into ustar's 155-byte prefix and 100-byte name, or null when it does not fit. */
export function splitUstarName(path: string): { name: string; prefix: string } | null {
  if (!isAscii(path)) return null;
  if (path.length <= 100) return { name: path, prefix: '' };
  for (let i = path.indexOf('/'); i >= 0 && i <= 155; i = path.indexOf('/', i + 1)) {
    const rest = path.length - i - 1;
    if (rest <= 100 && rest > 0) return { name: path.slice(i + 1), prefix: path.slice(0, i) };
  }
  return null;
}
function header(name: string, prefix: string, size: number, mtime: number, type: string, mode: number): Uint8Array {
  const h = new Uint8Array(BLOCK);
  h.set(enc.encode(name).subarray(0, 100), 0);
  h.set(octal(mode, 8), 100); h.set(octal(0, 8), 108); h.set(octal(0, 8), 116);
  h.set(octal(Math.min(size, 0o77777777777), 12), 124); h.set(octal(mtime, 12), 136);
  h.fill(32, 148, 156);
  h[156] = type.charCodeAt(0);
  h.set(enc.encode('ustar\0' + '00'), 257);
  h.set(enc.encode(prefix).subarray(0, 155), 345);
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += h[i];
  h.set(enc.encode(`${sum.toString(8).padStart(6, '0')}\0 `), 148);
  return h;
}
function paxRecord(key: string, value: string): Uint8Array {
  const body = enc.encode(` ${key}=${value}\n`);
  let len = body.length + 1;
  while (String(len).length + body.length !== len) len = String(len).length + body.length;
  const out = new Uint8Array(len);
  out.set(enc.encode(String(len)), 0); out.set(body, String(len).length);
  return out;
}
const pad = (n: number) => new Uint8Array((BLOCK - (n % BLOCK)) % BLOCK);

/** The parts of a tar archive in order. File data stays as the Blobs it came from, so nothing large is copied. */
export function tarParts(items: TarItem[], folders: string[] = []): BlobPart[] {
  const parts: BlobPart[] = [];
  const now = Math.floor(Date.now() / 1000);
  const add = (path: string, size: number, mtime: number, type: string, mode: number) => {
    const fit = splitUstarName(path);
    const records: Uint8Array[] = [];
    if (!fit) records.push(paxRecord('path', path));
    if (size > 0o77777777777) records.push(paxRecord('size', String(size)));
    if (records.length) {
      const len = records.reduce((a, r) => a + r.length, 0);
      parts.push(header(`PaxHeader/${path.replace(/[^\x20-\x7e]/g, '_').slice(-80)}`.slice(0, 100), '', len, mtime, 'x', 0o644) as BlobPart, ...(records as BlobPart[]), pad(len) as BlobPart);
    }
    const short = fit ?? { name: path.replace(/[^\x20-\x7e]/g, '_').slice(-100), prefix: '' };
    parts.push(header(short.name, short.prefix, size, mtime, type, mode) as BlobPart);
  };
  for (const f of folders) add(f.endsWith('/') ? f : `${f}/`, 0, now, '5', 0o755);
  for (const it of items) {
    const size = it.data instanceof Blob ? it.data.size : it.data.length;
    add(it.path, size, it.modified ? Math.floor(it.modified / 1000) : now, '0', it.mode ?? 0o644);
    parts.push(it.data as BlobPart, pad(size) as BlobPart);
  }
  parts.push(new Uint8Array(BLOCK * 2) as BlobPart);
  return parts;
}

export type TarProgress = (done: number, total: number, current: string) => void;
/** Builds a .tar, or a .tar.gz when `gzip` is set (level 1 to 9). Files are read and compressed 4 MiB at a time. */
export async function packTar(items: TarItem[], o: { gzip?: boolean; level?: number; folders?: string[]; onProgress?: TarProgress; signal?: AbortSignal } = {}): Promise<Blob> {
  const parts = tarParts(items, o.folders);
  if (!o.gzip) { o.onProgress?.(1, 1, ''); return new Blob(parts, { type: 'application/x-tar' }); }
  const { Gzip } = await import('fflate');
  const tar = new Blob(parts);
  const out: BlobPart[] = [];
  const level = Math.max(1, Math.min(9, Math.round(o.level ?? 6))) as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  const gz = new Gzip({ level, mtime: Date.now() }, (chunk) => { out.push(chunk as BlobPart); });
  const STEP = 4 * 1024 * 1024;
  for (let at = 0; at < tar.size || at === 0; at += STEP) {
    if (o.signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    const end = Math.min(tar.size, at + STEP);
    gz.push(new Uint8Array(await tar.slice(at, end).arrayBuffer()), end >= tar.size);
    o.onProgress?.(end, tar.size, '');
    if (end >= tar.size) break;
  }
  return new Blob(out, { type: 'application/gzip' });
}

/** Decompress a gzip file to a Blob, 4 MiB at a time. Concatenated gzip members are joined, as gunzip does. */
export async function gunzipBlob(file: Blob, onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<Blob> {
  const { Gunzip } = await import('fflate');
  const out: BlobPart[] = [];
  const gz = new Gunzip((chunk) => { if (chunk.length) out.push(chunk.slice() as BlobPart); });
  const STEP = 4 * 1024 * 1024;
  try {
    for (let at = 0; at < file.size; at += STEP) {
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      const end = Math.min(file.size, at + STEP);
      gz.push(new Uint8Array(await file.slice(at, end).arrayBuffer()), end >= file.size);
      onProgress?.(end, file.size);
    }
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new Error('This GZIP file is damaged or cut short and could not be unpacked.');
  }
  return new Blob(out);
}
/** The file name stored in a gzip header (FNAME), or '' when there is none. */
export function gzipName(head: Uint8Array): string {
  if (head.length < 10 || head[0] !== 0x1f || head[1] !== 0x8b || !(head[3] & 8)) return '';
  let at = 10;
  if (head[3] & 4) at += 2 + (head[10] | (head[11] << 8));
  let end = at;
  while (end < head.length && head[end] !== 0) end++;
  return end < head.length ? new TextDecoder('latin1').decode(head.subarray(at, end)) : '';
}
