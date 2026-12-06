/** Reads the list of entries from a ZIP archive's central directory (ZIP64 included) without unpacking anything. */
export interface ZipEntry {
  name: string;
  size: number;
  packed: number;
  method: number;
  crc: number;
  modified: Date | null;
  encrypted: boolean;
  directory: boolean;
}

const METHODS: Record<number, string> = { 0: 'Stored', 8: 'Deflate', 9: 'Deflate64', 12: 'BZIP2', 14: 'LZMA', 93: 'Zstandard', 95: 'XZ', 98: 'PPMd', 99: 'AES' };
export const methodName = (m: number) => METHODS[m] ?? `Method ${m}`;

const NOT_ZIP = 'This file is not a ZIP archive, or it is damaged.';

export function listZip(b: Uint8Array): ZipEntry[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let eocd = -1;
  for (let i = b.length - 22, stop = Math.max(0, b.length - 22 - 65535); i >= stop; i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error(NOT_ZIP);
  let count = v.getUint16(eocd + 10, true), offset = v.getUint32(eocd + 16, true);
  if ((count === 0xffff || offset === 0xffffffff) && eocd >= 20 && v.getUint32(eocd - 20, true) === 0x07064b50) {
    const z = Number(v.getBigUint64(eocd - 12, true));
    if (z + 56 > b.length || v.getUint32(z, true) !== 0x06064b50) throw new Error(NOT_ZIP);
    count = Number(v.getBigUint64(z + 32, true));
    offset = Number(v.getBigUint64(z + 48, true));
  }
  const utf8 = new TextDecoder('utf-8', { fatal: true }), latin = new TextDecoder('latin1');
  const out: ZipEntry[] = [];
  let p = offset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > b.length || v.getUint32(p, true) !== 0x02014b50) throw new Error(NOT_ZIP);
    const flags = v.getUint16(p + 8, true), method = v.getUint16(p + 10, true), time = v.getUint16(p + 12, true), date = v.getUint16(p + 14, true);
    const crc = v.getUint32(p + 16, true);
    let packed = v.getUint32(p + 20, true), size = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), commentLen = v.getUint16(p + 32, true);
    const raw = b.subarray(p + 46, p + 46 + nameLen);
    let name: string;
    try { name = utf8.decode(raw); } catch { name = latin.decode(raw); }
    // ZIP64 sizes live in extra field 0x0001, in the order: original size, packed size.
    for (let e = p + 46 + nameLen, end = e + extraLen; e + 4 <= end;) {
      const id = v.getUint16(e, true), len = v.getUint16(e + 2, true);
      if (id === 1) {
        let q = e + 4;
        if (size === 0xffffffff && q + 8 <= end) { size = Number(v.getBigUint64(q, true)); q += 8; }
        if (packed === 0xffffffff && q + 8 <= end) packed = Number(v.getBigUint64(q, true));
      }
      e += 4 + len;
    }
    const year = (date >> 9) + 1980, month = (date >> 5) & 15, day = date & 31;
    const modified = date && month >= 1 && month <= 12 && day >= 1 ? new Date(year, month - 1, day, time >> 11, (time >> 5) & 63, (time & 31) * 2) : null;
    out.push({ name, size, packed, method, crc, modified, encrypted: (flags & 1) === 1, directory: name.endsWith('/') });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/**
 * Matches a path against a list of patterns separated by commas or new lines. `*` stands for any run of characters and `?` for one.
 * A pattern without wildcards matches anywhere in the path. An empty list matches everything. Case is ignored.
 */
export function matchGlob(patterns: string, path: string): boolean {
  const list = patterns.split(/[,\n]/).map((p) => p.trim()).filter(Boolean);
  if (!list.length) return true;
  const lower = path.toLowerCase();
  return list.some((p) => {
    const pat = p.toLowerCase();
    if (!/[*?]/.test(pat)) return lower.includes(pat);
    const re = new RegExp(`^${pat.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`);
    return re.test(lower) || re.test(lower.split('/').pop() ?? '');
  });
}

/** Makes names unique by adding -1, -2 and so on before the extension. */
export function uniqueNames(names: string[]): string[] {
  const seen = new Set<string>();
  return names.map((name) => {
    let out = name, n = 1;
    while (seen.has(out.toLowerCase())) out = name.replace(/(\.[^./]*)?$/, `-${n++}$1`);
    seen.add(out.toLowerCase());
    return out;
  });
}
