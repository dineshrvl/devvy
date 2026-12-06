/** Byte helpers shared by the file tools. Everything runs on the device. */

export const readBytes = async (f: Blob): Promise<Uint8Array> => new Uint8Array(await f.arrayBuffer());

export const toHex = (b: Uint8Array): string => { let s = ''; for (let i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, '0'); return s; };

export async function digestHex(algorithm: 'SHA-1' | 'SHA-256' | 'SHA-512', bytes: Uint8Array): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest(algorithm, bytes as BufferSource)));
}
export const sha256 = (bytes: Uint8Array) => digestHex('SHA-256', bytes);

/** Shannon entropy in bits per byte: 0 for one repeated byte, 8 for uniformly random data. */
export function entropy(bytes: Uint8Array): number {
  if (!bytes.length) return 0;
  const counts = new Uint32Array(256);
  for (let i = 0; i < bytes.length; i++) counts[bytes[i]]++;
  let h = 0;
  for (let i = 0; i < 256; i++) if (counts[i]) { const p = counts[i] / bytes.length; h -= p * Math.log2(p); }
  return h;
}
export function describeEntropy(h: number): string {
  if (h < 1) return 'Very repetitive data';
  if (h < 5.5) return 'Typical of plain text or structured data';
  if (h < 7.5) return 'Mixed content or lightly compressed';
  return 'Typical of compressed or encrypted data';
}

/** Classic hex dump: offset, sixteen bytes, printable characters. */
export function hexDump(bytes: Uint8Array, start = 0, length = 256): string {
  const end = Math.min(bytes.length, start + length);
  const lines: string[] = [];
  for (let o = start - (start % 16); o < end; o += 16) {
    let hex = '', chars = '';
    for (let i = 0; i < 16; i++) {
      const p = o + i;
      if (p < start || p >= end) { hex += '   '; chars += ' '; }
      else { const v = bytes[p]; hex += `${v.toString(16).padStart(2, '0')} `; chars += v >= 32 && v < 127 ? String.fromCharCode(v) : '.'; }
      if (i === 7) hex += ' ';
    }
    lines.push(`${o.toString(16).padStart(8, '0')}  ${hex} |${chars}|`);
  }
  return lines.join('\n');
}

/** Decodes bytes as text when they are valid UTF-8 (or UTF-16 with a byte order mark) without control bytes. Returns null for binary data. */
export function decodeText(bytes: Uint8Array): string | null {
  if (bytes.length >= 2 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))) {
    try { return new TextDecoder(bytes[0] === 0xff ? 'utf-16le' : 'utf-16be', { fatal: true }).decode(bytes.subarray(2)); } catch { return null; }
  }
  for (let i = 0; i < bytes.length; i++) { const v = bytes[i]; if (v === 0 || (v < 32 && v !== 9 && v !== 10 && v !== 13 && v !== 12 && v !== 27)) return null; }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return null; }
}
/** Text check on the start of a file. A multi-byte character cut off at the sample edge does not count against it. */
export function looksLikeText(bytes: Uint8Array, sample = 65536): boolean {
  if (bytes.length <= sample) return decodeText(bytes) !== null;
  for (let cut = 0; cut < 4; cut++) if (decodeText(bytes.subarray(0, sample - cut)) !== null) return true;
  return false;
}

export interface ByteDiff { identical: boolean; firstDiff: number; differing: number; sizeA: number; sizeB: number }
/** Byte-by-byte comparison. `firstDiff` is -1 when identical; when one file is a prefix of the other it is the shorter length. */
export function compareBytes(a: Uint8Array, b: Uint8Array): ByteDiff {
  const common = Math.min(a.length, b.length);
  let firstDiff = -1, differing = 0;
  for (let i = 0; i < common; i++) if (a[i] !== b[i]) { if (firstDiff < 0) firstDiff = i; differing++; }
  if (firstDiff < 0 && a.length !== b.length) firstDiff = common;
  return { identical: firstDiff < 0, firstDiff, differing: differing + Math.abs(a.length - b.length), sizeA: a.length, sizeB: b.length };
}

export const extension = (name: string): string => { const base = name.split(/[\\/]/).pop() ?? ''; const dot = base.lastIndexOf('.'); return dot > 0 ? base.slice(dot + 1).toLowerCase() : ''; };
/** Path a browser gives a file picked from a folder, or just its name. */
export const pathOf = (f: File): string => (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;

export function aborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
}
