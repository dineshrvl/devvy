/**
 * One way to open any archive the app can read. ZIP goes to zip.js (streaming, AES and ZipCrypto). TAR and
 * TAR.GZ are read by the code in _tar.ts (no size limit, real dates). A single .gz file is unpacked with fflate.
 * Everything else (7z, RAR 4 and 5, TAR.BZ2, TAR.XZ, ISO 9660, CAB, CPIO, AR, XAR, LHA) goes to libarchive
 * compiled to WebAssembly (libarchive.js), whose worker and .wasm file are part of the app bundle.
 */
import { gunzipBlob, gzipName, isTarHeader, listTar, type TarEntry } from './_tar';
import { BAD_PASSWORD, NEEDS_PASSWORD, mimeFor, openZip, type OpenEntry, type OpenZip } from './_zipjs';

export interface OpenArchive extends OpenZip {
  /** "ZIP", "7-Zip", "TAR.GZ" and so on. */
  format: string;
  /** Which engine reads it, for the limits shown to the user. */
  engine: 'zip' | 'tar' | 'gzip' | 'libarchive';
  /** Things the user should know about this archive: limits of the engine, entries left out. */
  notes: string[];
}

const has = (b: Uint8Array, at: number, sig: number[]) => b.length >= at + sig.length && sig.every((v, i) => b[at + i] === v);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

/** The container and compression of a file, from its first bytes (and its name as a tie-breaker). */
export function sniffArchive(head: Uint8Array, name = ''): { kind: 'zip' | 'tar' | 'gzip' | 'libarchive' | 'unknown'; format: string } {
  const ext = name.toLowerCase();
  if (has(head, 0, [0x50, 0x4b, 0x03, 0x04]) || has(head, 0, [0x50, 0x4b, 0x05, 0x06]) || has(head, 0, [0x50, 0x4b, 0x07, 0x08])) return { kind: 'zip', format: 'ZIP' };
  if (has(head, 0, [0x1f, 0x8b])) return { kind: 'gzip', format: /\.(tar\.gz|tgz)$/.test(ext) ? 'TAR.GZ' : 'GZIP' };
  if (has(head, 0, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return { kind: 'libarchive', format: '7-Zip' };
  if (has(head, 0, [...ascii('Rar!'), 0x1a, 0x07, 0x01, 0x00])) return { kind: 'libarchive', format: 'RAR 5' };
  if (has(head, 0, [...ascii('Rar!'), 0x1a, 0x07, 0x00])) return { kind: 'libarchive', format: 'RAR 4' };
  if (has(head, 0, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00])) return { kind: 'libarchive', format: /\.(tar\.xz|txz)$/.test(ext) ? 'TAR.XZ' : 'XZ' };
  if (has(head, 0, ascii('BZh')) && head[3] >= 0x31 && head[3] <= 0x39) return { kind: 'libarchive', format: /\.(tar\.bz2|tbz2?|tb2)$/.test(ext) ? 'TAR.BZ2' : 'BZIP2' };
  if (has(head, 0, [0x28, 0xb5, 0x2f, 0xfd])) return { kind: 'libarchive', format: /\.(tar\.zst|tzst)$/.test(ext) ? 'TAR.ZST' : 'Zstandard' };
  if (has(head, 0, [0x5d, 0x00, 0x00]) && /\.(lzma|tlz|tar\.lzma)$/.test(ext)) return { kind: 'libarchive', format: 'LZMA' };
  if (has(head, 0, ascii('LZIP'))) return { kind: 'libarchive', format: 'LZIP' };
  if (has(head, 0, [0x04, 0x22, 0x4d, 0x18])) return { kind: 'libarchive', format: 'LZ4' };
  if (isTarHeader(head.subarray(0, 512))) return { kind: 'tar', format: 'TAR' };
  if (has(head, 0x8001, ascii('CD001'))) return { kind: 'libarchive', format: 'ISO 9660' };
  if (has(head, 0, ascii('MSCF'))) return { kind: 'libarchive', format: 'CAB' };
  if (has(head, 0, ascii('!<arch>\n'))) return { kind: 'libarchive', format: 'AR' };
  if (has(head, 0, ascii('07070')) || has(head, 0, [0xc7, 0x71]) || has(head, 0, [0x71, 0xc7])) return { kind: 'libarchive', format: 'CPIO' };
  if (has(head, 0, ascii('xar!'))) return { kind: 'libarchive', format: 'XAR' };
  if (has(head, 2, ascii('-lh')) && head[6] === 0x2d) return { kind: 'libarchive', format: 'LHA' };
  if (/\.iso$/.test(ext)) return { kind: 'libarchive', format: 'ISO 9660' };
  return { kind: 'unknown', format: '' };
}

const base = (o: Partial<OpenEntry> & { name: string; size: number }): OpenEntry => ({ packed: -1, method: -1, crc: -1, modified: null, encrypted: false, directory: false, cipher: '', comment: '', ...o });
const stop = (signal?: AbortSignal) => { if (signal?.aborted) throw new DOMException('Stopped', 'AbortError'); };
async function pipeBlob(blob: Blob, to: WritableStream<Uint8Array>, onProgress?: (done: number, total: number) => void, signal?: AbortSignal) {
  const w = to.getWriter();
  try {
    const STEP = 4 * 1024 * 1024;
    for (let at = 0; at < blob.size || at === 0; at += STEP) {
      stop(signal);
      const end = Math.min(blob.size, at + STEP);
      await w.write(new Uint8Array(await blob.slice(at, end).arrayBuffer()));
      onProgress?.(end, blob.size);
      if (end >= blob.size) break;
    }
    await w.close();
  } catch (e) { await w.abort(e).catch(() => {}); throw e; }
}

// ---------- TAR and GZIP ----------

function tarArchive(tar: Blob, list: TarEntry[], format: string, notes: string[]): OpenArchive {
  const skipped = list.filter((e) => !e.directory && e.type !== '0' && e.type !== '7');
  if (skipped.length) notes.push(`${skipped.length.toLocaleString()} link${skipped.length === 1 ? '' : 's'} or special entr${skipped.length === 1 ? 'y' : 'ies'} (symbolic links, hard links, devices) ${skipped.length === 1 ? 'is' : 'are'} not listed: a browser cannot create them.`);
  const kept = list.filter((e) => e.directory || e.type === '0' || e.type === '7');
  const byName = new Map(kept.map((e) => [e.name, e]));
  const entries = kept.map((e) => base({ name: e.name, size: e.size, modified: e.modified, directory: e.directory, methodLabel: format === 'TAR' ? 'Stored' : format.replace('TAR.', '') } as Partial<OpenEntry> & { name: string; size: number }));
  const slice = (name: string) => { const e = byName.get(name); if (!e || e.directory) throw new Error(`"${name}" is not a file in this archive.`); return tar.slice(e.offset, e.offset + e.size, mimeFor(name)); };
  return {
    format, engine: 'tar', notes, entries, comment: '',
    async extract(names, o = {}) {
      const want = entries.filter((e) => !e.directory && (!names || names.has(e.name)));
      const total = want.reduce((a, e) => a + e.size, 0);
      let done = 0;
      return want.map((e) => { stop(o.signal); done += e.size; o.onProgress?.(done, total, e.name); return { name: e.name, blob: slice(e.name) }; });
    },
    pipe: (name, to, o = {}) => pipeBlob(slice(name), to, o.onProgress, o.signal),
    checkPassword: async () => true,
    close: async () => {},
  };
}

// ---------- libarchive (WebAssembly) ----------

type Lib = { Archive: { init(o: Record<string, unknown>): unknown; open(file: File): Promise<any> } };
let libOverride: (() => Promise<Lib>) | null = null;
/** For tests, which run libarchive through its Node build instead of a browser worker. */
export function setLibarchiveLoader(fn: (() => Promise<Lib>) | null) { libOverride = fn; }
let lib: Promise<Lib> | null = null;
function loadLib(): Promise<Lib> {
  if (libOverride) return libOverride();
  lib ??= (async () => {
    const m = await import('libarchive.js') as unknown as Lib;
    // The worker script and the libarchive.wasm it loads are emitted by the bundler as app assets. No CDN.
    const { default: LibWorker } = await import('libarchive.js/dist/worker-bundle.js?worker') as { default: new () => Worker };
    m.Archive.init({ getWorker: () => new LibWorker() });
    return m;
  })();
  return lib;
}

/** libarchive holds the whole archive, and each file as it is unpacked, in WebAssembly memory. */
export const LIBARCHIVE_LIMIT = 1024 * 1024 * 1024;
export const ENCRYPTED_UNSUPPORTED = 'This archive is encrypted, and libarchive (the reader used for this format) cannot decrypt 7z or RAR archives. Open it with 7-Zip or WinRAR. File names may still be listed when only the contents are encrypted.';

function explainLib(e: unknown, format: string): Error {
  const msg = String((e as Error)?.message ?? e);
  if ((e as Error)?.name === 'AbortError') return e as Error;
  if (/Incorrect passphrase/i.test(msg)) return new Error(BAD_PASSWORD);
  if (/Passphrase required/i.test(msg)) return new Error(NEEDS_PASSWORD);
  if (/encrypt/i.test(msg)) return new Error(ENCRYPTED_UNSUPPORTED);
  if (/unable to run program|Can't initialize filter/i.test(msg)) return new Error(`This ${format} file uses a compression that this build of libarchive does not include.`);
  if (/out of memory|Cannot enlarge|memory access|table index|Aborted/i.test(msg)) return new Error(`The ${format} archive is too large to unpack in this browser's memory. libarchive needs room for the whole archive plus the file being unpacked.`);
  return new Error(`The ${format} archive could not be read${msg ? `: ${msg}` : ''}.`);
}

async function libArchive(file: File, format: string, notes: string[]): Promise<OpenArchive> {
  if (file.size > LIBARCHIVE_LIMIT) throw new Error(`This ${format} archive is ${(file.size / 1073741824).toFixed(1)} GB. Archives other than ZIP and TAR are read whole into memory by libarchive, which is practical up to about 1 GB in a browser. Use a desktop archiver for this one.`);
  const { Archive } = await loadLib();
  let reader: any = await Archive.open(file);
  let encrypted: boolean | null = null;
  let listed: { path: string; type: string; size: number }[];
  try {
    encrypted = await reader.hasEncryptedData();
    listed = await reader.client.listFiles();
  } catch (e) { await reader.close().catch(() => {}); throw explainLib(e, format); }
  if (!listed.length) {
    await reader.close().catch(() => {});
    if (encrypted) throw new Error(ENCRYPTED_UNSUPPORTED);
    if (format === 'TAR.ZST' || format === 'Zstandard') throw new Error('Zstandard archives cannot be opened: this build of libarchive has no Zstandard decoder, and none is installed in the app.');
    if (format === 'XZ' || format === 'BZIP2' || format === 'LZMA' || format === 'LZIP' || format === 'LZ4') throw new Error(`This is a single ${format}-compressed file, not an archive, or a compressed archive of a kind that could not be recognised. Single compressed files can be opened here only as .gz; ${format} is supported when it wraps a TAR archive (for example .tar.${format === 'BZIP2' ? 'bz2' : format.toLowerCase()}).`);
    throw new Error(`No files could be read from this ${format || 'file'}. It is empty, damaged, or not an archive format that libarchive knows.`);
  }
  const special = listed.filter((e) => e.type !== 'FILE' && e.type !== 'DIR').length;
  if (special) notes.push(`${special.toLocaleString()} link${special === 1 ? '' : 's'} or special entr${special === 1 ? 'y is' : 'ies are'} not listed: a browser cannot create them.`);
  notes.push('Read by libarchive in memory: sizes are shown, but packed sizes, dates and checksums are not available for this format, and files come out one at a time.');
  if (encrypted) notes.push('Some entries are encrypted. libarchive cannot decrypt 7z or RAR; extracting those entries will fail.');
  const real = listed.filter((e) => e.type === 'FILE' || e.type === 'DIR').filter((e) => e.path && e.path !== '.');
  const label = format.startsWith('TAR.') ? format.slice(4) : format;
  const entries = real.map((e) => base({ name: e.type === 'DIR' && !e.path.endsWith('/') ? `${e.path}/` : e.path, size: e.type === 'FILE' ? e.size : 0, directory: e.type === 'DIR', encrypted: false, methodLabel: label } as Partial<OpenEntry> & { name: string; size: number }));
  let password = '';
  const one = async (name: string): Promise<Blob> => {
    if (!reader) throw new Error('The archive has been closed.');
    try {
      const f: File = await reader.extractSingleFile(name);
      return new Blob([f], { type: mimeFor(name) });
    } catch (e) { throw explainLib(e, format); }
  };
  const use = async (pw?: string) => { if (pw !== undefined && pw !== password && reader) { password = pw; await reader.usePassword(pw); } };
  return {
    format, engine: 'libarchive', notes, entries, comment: '',
    async extract(names, o = {}) {
      await use(o.password);
      const want = entries.filter((e) => !e.directory && (!names || names.has(e.name)));
      const total = want.reduce((a, e) => a + e.size, 0);
      let done = 0;
      const out: { name: string; blob: Blob }[] = [];
      for (const e of want) {
        stop(o.signal);
        o.onProgress?.(done, total, e.name);
        out.push({ name: e.name, blob: await one(e.name) });
        done += e.size;
        o.onProgress?.(done, total, e.name);
      }
      return out;
    },
    async pipe(name, to, o = {}) { await use(o.password); await pipeBlob(await one(name), to, o.onProgress, o.signal); },
    async checkPassword(pw) {
      if (!encrypted) return true;
      await use(pw);
      const first = entries.find((e) => !e.directory);
      if (!first) return true;
      try { await one(first.name); return true; }
      catch (e) { if ((e as Error).message === BAD_PASSWORD) return false; throw e; }
    },
    async close() { const r = reader; reader = null; await r?.close().catch(() => {}); },
  };
}

/** Open any supported archive. Throws a plain message for files that are not archives or cannot be read here. */
export async function openArchive(file: File, o: { onProgress?: (done: number, total: number) => void; signal?: AbortSignal } = {}): Promise<OpenArchive> {
  const head = new Uint8Array(await file.slice(0, 0x8800).arrayBuffer());
  const { kind, format } = sniffArchive(head, file.name);
  const notes: string[] = [];
  if (kind === 'zip') { const z = await openZip(file); return { ...z, format: 'ZIP', engine: 'zip', notes }; }
  if (kind === 'tar') return tarArchive(file, await listTar(file, o.signal), 'TAR', notes);
  if (kind === 'gzip') {
    const plain = await gunzipBlob(file, o.onProgress, o.signal);
    const first = new Uint8Array(await plain.slice(0, 512).arrayBuffer());
    if (isTarHeader(first)) {
      notes.push('The archive was decompressed on this device first; the files are read from that copy.');
      return tarArchive(plain, await listTar(plain, o.signal), 'TAR.GZ', notes);
    }
    const name = gzipName(head) || file.name.replace(/\.(gz|gzip)$/i, '') || 'file';
    const entry = base({ name, size: plain.size, packed: file.size, methodLabel: 'Deflate (gzip)' } as Partial<OpenEntry> & { name: string; size: number });
    return {
      format: 'GZIP', engine: 'gzip', notes: ['A .gz file holds one compressed file, not a folder of files.'], entries: [entry], comment: '',
      extract: async (_n, x = {}) => { x.onProgress?.(plain.size, plain.size, name); return [{ name, blob: plain.slice(0, plain.size, mimeFor(name)) }]; },
      pipe: (_n, to, x = {}) => pipeBlob(plain, to, x.onProgress, x.signal),
      checkPassword: async () => true, close: async () => {},
    };
  }
  if (kind === 'libarchive') return libArchive(file, format, notes);
  throw new Error('This file is not an archive that can be opened here. Supported: ZIP, 7z, RAR, TAR, TAR.GZ, TAR.BZ2, TAR.XZ, GZ, ISO, CAB, CPIO, AR, XAR and LHA.');
}
