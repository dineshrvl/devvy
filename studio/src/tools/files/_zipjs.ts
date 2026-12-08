/**
 * ZIP engine built on zip.js: streams files in and out (ZIP64 for big archives), compresses in
 * workers, and reads and writes password-protected archives (WinZip AES-256, and the older
 * ZipCrypto for compatibility).
 */
import { uniqueNames, type ZipEntry } from './_zip';

/** Safe archive path: forward slashes, no leading slash, no "." or ".." parts. */
export function cleanPath(p: string): string {
  return p.replace(/\\/g, '/').split('/').filter((s) => s && s !== '.' && s !== '..').join('/');
}

export type ZipProgress = (done: number, total: number, current: string) => void;
export interface PackItem { path: string; data: Blob | Uint8Array; modified?: number }
export interface PackOptions {
  /** 0 stores, 9 is smallest and slowest. */
  level?: number;
  /** Put everything inside this folder in the archive. */
  folder?: string;
  password?: string;
  /** 'aes' is AES-256 (WinZip AE-2, opened by 7-Zip, WinZip, Keka, macOS Archive Utility). 'zipcrypto' is weak but opens in Windows Explorer. */
  encryption?: 'aes' | 'zipcrypto';
  /** Folders to record even though they hold no files. */
  emptyFolders?: string[];
  onProgress?: ZipProgress;
  signal?: AbortSignal;
}

const MIN_DATE = new Date(1980, 0, 1).getTime(), MAX_DATE = new Date(2099, 11, 31).getTime();
// Checked with isView, not instanceof: typed arrays made in another realm (a worker, an iframe) are still bytes.
const isBytes = (d: Blob | Uint8Array): d is Uint8Array => ArrayBuffer.isView(d);
/** The errors a browser gives when a picked file can no longer be read. */
const unreadable = (e: unknown) => { const x = e as Error | undefined; return x?.name === 'NotReadableError' || x?.name === 'NotFoundError' || /network error|could not be read/i.test(x?.message ?? ''); };
const sizeOf = (d: Blob | Uint8Array) => (isBytes(d) ? d.length : d.size);

async function lib() {
  const zip = await import('@zip.js/zip.js');
  // Without Web Workers (tests, some embedded web views) the codecs run on the calling thread.
  zip.configure({ useWebWorkers: typeof Worker !== 'undefined' });
  return zip;
}

/** The archive paths `packZip` will write for a list of items: cleaned, prefixed and made unique. */
export function archivePaths(paths: string[], folder = ''): string[] {
  const prefix = cleanPath(folder);
  return uniqueNames(paths.map((p) => cleanPath(prefix ? `${prefix}/${p}` : p) || 'file'));
}

/** Builds a ZIP, reading each file as a stream. Folder paths in `path` are preserved. */
export async function packZip(items: PackItem[], o: PackOptions = {}): Promise<Blob> {
  const zip = await lib();
  const level = Math.min(9, Math.max(0, Math.round(o.level ?? 6)));
  const names = archivePaths(items.map((i) => i.path), o.folder);
  const total = items.reduce((a, i) => a + sizeOf(i.data), 0);
  const secure = o.password ? { password: o.password, ...(o.encryption === 'zipcrypto' ? { zipCrypto: true } : { encryptionStrength: 3 as const }) } : {};
  const writer = new zip.ZipWriter(new zip.BlobWriter('application/zip'), { level, ...secure });
  let done = 0;
  try {
    const prefix = cleanPath(o.folder ?? '');
    for (const dir of new Set((o.emptyFolders ?? []).map((d) => cleanPath(prefix ? `${prefix}/${d}` : d)).filter(Boolean))) {
      if (!names.some((n) => n.startsWith(`${dir}/`))) await writer.add(`${dir}/`, undefined, { directory: true });
    }
    for (let i = 0; i < items.length; i++) {
      if (o.signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      const it = items[i], size = sizeOf(it.data);
      const reader = isBytes(it.data) ? new zip.Uint8ArrayReader(it.data) : new zip.BlobReader(it.data);
      try {
        await writer.add(names[i], reader, {
          lastModDate: new Date(Math.min(MAX_DATE, Math.max(MIN_DATE, it.modified ?? Date.now()))), signal: o.signal,
          onprogress: async (d: number) => { o.onProgress?.(done + Math.min(d, size), total, names[i]); },
        });
      } catch (e) {
        // A file that was moved, changed or deleted after it was added fails with a bare "network error" or NotReadableError.
        if (!isBytes(it.data) && !o.signal?.aborted && (e as Error)?.name !== 'AbortError' && unreadable(e)) {
          throw new Error(`"${it.path}" could not be read. It may have been moved, changed or deleted after it was added: remove it or add it again.`);
        }
        throw e;
      }
      done += size;
      o.onProgress?.(done, total, names[i]);
    }
    return await writer.close();
  } catch (e) {
    if ((e as Error)?.name === 'AbortError' || o.signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    throw e;
  }
}

export interface OpenEntry extends ZipEntry { /** 'AES-256', 'AES-192', 'AES-128', 'ZipCrypto' or ''. */ cipher: string; comment: string; /** Compression name for archives that are not ZIP. `packed` and `crc` are -1 when the format does not give them. */ methodLabel?: string }
export interface OpenZip {
  entries: OpenEntry[];
  comment: string;
  /** Unpacks the entries with these names, in archive order. */
  extract(names: Set<string> | null, o?: { password?: string; onProgress?: ZipProgress; signal?: AbortSignal }): Promise<{ name: string; blob: Blob }[]>;
  /** Streams one entry into a writable stream, for saving straight to disk. */
  pipe(name: string, to: WritableStream<Uint8Array>, o?: { password?: string; onProgress?: (done: number, total: number) => void; signal?: AbortSignal }): Promise<void>;
  /** True when the password opens the protected entries. */
  checkPassword(password: string): Promise<boolean>;
  close(): Promise<void>;
}

const NOT_ZIP = 'This file is not a ZIP archive, or it is damaged.';
export const NEEDS_PASSWORD = 'This archive is password protected. Enter its password to unpack it.';
export const BAD_PASSWORD = 'That password does not open this archive.';

function explain(e: unknown, zip: typeof import('@zip.js/zip.js'), name = ''): Error {
  const msg = (e as Error)?.message ?? '';
  if ((e as Error)?.name === 'AbortError') return e as Error;
  if (msg === zip.ERR_INVALID_PASSWORD) return new Error(BAD_PASSWORD);
  if (msg === zip.ERR_ENCRYPTED) return new Error(NEEDS_PASSWORD);
  if (msg === zip.ERR_UNSUPPORTED_COMPRESSION) return new Error(`"${name}" uses a compression method that cannot be unpacked here. Stored and Deflate entries are supported.`);
  if (msg === zip.ERR_UNSUPPORTED_ENCRYPTION) return new Error(`"${name}" uses an encryption method that cannot be opened here.`);
  if (msg === zip.ERR_INVALID_CRC32) return new Error(`"${name}" failed its checksum. The archive is damaged.`);
  return new Error(`The archive is damaged and could not be unpacked${msg ? ` (${msg})` : ''}.`);
}

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown', json: 'application/json', html: 'text/html', css: 'text/css', csv: 'text/csv', xml: 'application/xml', mp3: 'audio/mpeg', mp4: 'video/mp4', zip: 'application/zip' };
export const mimeFor = (name: string) => MIME[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';

/** Opens an archive by reading only its directory, so listing a multi-gigabyte ZIP is instant. */
export async function openZip(file: Blob): Promise<OpenZip> {
  const zip = await lib();
  const reader = new zip.ZipReader(new zip.BlobReader(file));
  let raw: Awaited<ReturnType<typeof reader.getEntries>>;
  try { raw = await reader.getEntries(); } catch { await reader.close().catch(() => {}); throw new Error(NOT_ZIP); }
  const entries: OpenEntry[] = raw.map((e) => {
    const any = e as any;
    const aes = any.extraFieldAES as { strength?: number } | undefined;
    return {
      name: e.filename, size: e.uncompressedSize, packed: e.compressedSize, method: any.compressionMethod ?? 8, crc: (any.signature ?? 0) >>> 0,
      modified: e.lastModDate instanceof Date && !isNaN(e.lastModDate.getTime()) ? e.lastModDate : null, encrypted: !!e.encrypted, directory: !!e.directory,
      cipher: !e.encrypted ? '' : aes ? `AES-${[0, 128, 192, 256][aes.strength ?? 3] ?? 256}` : 'ZipCrypto', comment: e.comment ?? '',
    };
  });
  const byName = new Map(raw.map((e) => [e.filename, e]));
  const dataOf = (name: string) => { const e = byName.get(name) as any; if (!e || e.directory || !e.getData) throw new Error(`"${name}" is not a file in this archive.`); return e; };
  return {
    entries,
    comment: reader.comment?.length ? new TextDecoder().decode(reader.comment) : '',
    async extract(names, o = {}) {
      const list = entries.filter((e) => !e.directory && (!names || names.has(e.name)));
      if (list.some((e) => e.encrypted) && !o.password) throw new Error(NEEDS_PASSWORD);
      const total = list.reduce((a, e) => a + e.size, 0);
      let done = 0;
      const out: { name: string; blob: Blob }[] = [];
      for (const e of list) {
        if (o.signal?.aborted) throw new DOMException('Stopped', 'AbortError');
        try {
          const blob: Blob = await dataOf(e.name).getData(new zip.BlobWriter(mimeFor(e.name)), { password: e.encrypted ? o.password : undefined, signal: o.signal,
            onprogress: async (d: number) => { o.onProgress?.(done + Math.min(d, e.size), total, e.name); } });
          out.push({ name: e.name, blob });
        } catch (err) { throw explain(err, zip, e.name); }
        done += e.size;
        o.onProgress?.(done, total, e.name);
      }
      return out;
    },
    async pipe(name, to, o = {}) {
      const e = entries.find((x) => x.name === name);
      if (e?.encrypted && !o.password) throw new Error(NEEDS_PASSWORD);
      try { await dataOf(name).getData(to, { password: e?.encrypted ? o.password : undefined, signal: o.signal, onprogress: async (d: number, t: number) => { o.onProgress?.(d, t); } }); }
      catch (err) { throw explain(err, zip, name); }
    },
    async checkPassword(password) {
      const first = entries.find((e) => e.encrypted && !e.directory);
      if (!first) return true;
      try { await dataOf(first.name).getData(new zip.BlobWriter(), { password, checkPasswordOnly: true }); return true; }
      catch (err) { if ((err as Error)?.message === zip.ERR_INVALID_PASSWORD) return false; throw explain(err, zip, first.name); }
    },
    close: () => reader.close(),
  };
}
