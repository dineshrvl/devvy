/** Byte and text helpers shared by the encoder and number-base screens. */

export const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);

/** Decode UTF-8, or return null when the bytes are not valid UTF-8 text. */
export function utf8Decode(bytes: Uint8Array): string | null {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return null; }
}
export const latin1 = (bytes: Uint8Array): string => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return s; };

export function bytesToBase64(bytes: Uint8Array, o: { urlSafe?: boolean; padding?: boolean; wrap?: number } = {}): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  let out = btoa(bin);
  if (o.urlSafe) out = out.replace(/\+/g, '-').replace(/\//g, '_');
  if (o.padding === false) out = out.replace(/=+$/, '');
  if (o.wrap && o.wrap > 0) out = out.replace(new RegExp(`(.{${Math.floor(o.wrap)}})(?=.)`, 'g'), '$1\n');
  return out;
}

/** Accepts standard and URL-safe Base64, with or without padding, whitespace or a data: prefix. */
export function base64ToBytes(src: string): Uint8Array {
  let s = src.trim().replace(/^data:[^,]*,/, '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  const bad = /[^A-Za-z0-9+/]/.exec(s);
  if (bad) throw new Error(`This is not Base64: "${bad[0]}" is not a Base64 character.`);
  if (s.length % 4 === 1) throw new Error('This Base64 text is cut short: its length cannot be right. Check that nothing is missing from the end.');
  s += '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToHex(bytes: Uint8Array, o: { upper?: boolean; separator?: string; prefix?: string } = {}): string {
  const parts: string[] = [];
  for (const b of bytes) { const h = b.toString(16).padStart(2, '0'); parts.push((o.prefix ?? '') + (o.upper ? h.toUpperCase() : h)); }
  return parts.join(o.separator ?? '');
}

export function hexToBytes(src: string): Uint8Array {
  const s = src.replace(/0x|\\x|%/gi, '').replace(/[\s,:;\-_]/g, '');
  const bad = /[^0-9a-f]/i.exec(s);
  if (bad) throw new Error(`This is not hexadecimal: "${bad[0]}" is not a hex digit (0-9, a-f).`);
  if (s.length % 2) throw new Error('Hex needs two digits per byte, but there is an odd number of digits.');
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.substr(i * 2, 2), 16);
  return out;
}

const B32 = { rfc: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', hex: '0123456789ABCDEFGHIJKLMNOPQRSTUV' };

export function base32Encode(bytes: Uint8Array, variant: 'rfc' | 'hex' = 'rfc', padding = true): string {
  const abc = B32[variant];
  let out = '', bits = 0, acc = 0;
  for (const b of bytes) {
    acc = (acc << 8) | b; bits += 8;
    while (bits >= 5) { out += abc[(acc >>> (bits - 5)) & 31]; bits -= 5; }
    acc &= (1 << bits) - 1;
  }
  if (bits) out += abc[(acc << (5 - bits)) & 31];
  if (padding) out += '='.repeat((8 - (out.length % 8)) % 8);
  return out;
}

export function base32Decode(src: string, variant: 'rfc' | 'hex' = 'rfc'): Uint8Array {
  const abc = B32[variant];
  const s = src.replace(/\s+/g, '').replace(/=+$/, '').toUpperCase();
  const out: number[] = [];
  let bits = 0, acc = 0;
  for (const ch of s) {
    const v = abc.indexOf(ch);
    if (v < 0) throw new Error(`This is not Base32: "${ch}" is not in the alphabet (${variant === 'rfc' ? 'A-Z and 2-7' : '0-9 and A-V'}).`);
    acc = (acc << 5) | v; bits += 5;
    if (bits >= 8) { out.push((acc >>> (bits - 8)) & 255); bits -= 8; }
    acc &= (1 << bits) - 1;
  }
  return new Uint8Array(out);
}

/** A file type from the first bytes, for naming decoded binary data. */
export function sniff(b: Uint8Array): { ext: string; mime: string } {
  const at = (sig: number[], off = 0) => sig.every((v, i) => b[off + i] === v);
  if (at([0x89, 0x50, 0x4e, 0x47])) return { ext: 'png', mime: 'image/png' };
  if (at([0xff, 0xd8, 0xff])) return { ext: 'jpg', mime: 'image/jpeg' };
  if (at([0x47, 0x49, 0x46, 0x38])) return { ext: 'gif', mime: 'image/gif' };
  if (at([0x52, 0x49, 0x46, 0x46]) && at([0x57, 0x45, 0x42, 0x50], 8)) return { ext: 'webp', mime: 'image/webp' };
  if (at([0x25, 0x50, 0x44, 0x46])) return { ext: 'pdf', mime: 'application/pdf' };
  if (at([0x50, 0x4b, 0x03, 0x04])) return { ext: 'zip', mime: 'application/zip' };
  if (at([0x1f, 0x8b])) return { ext: 'gz', mime: 'application/gzip' };
  if (at([0x49, 0x44, 0x33]) || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return { ext: 'mp3', mime: 'audio/mpeg' };
  if (at([0x66, 0x74, 0x79, 0x70], 4)) return { ext: 'mp4', mime: 'video/mp4' };
  if (at([0x77, 0x4f, 0x46, 0x32])) return { ext: 'woff2', mime: 'font/woff2' };
  return { ext: 'bin', mime: 'application/octet-stream' };
}
