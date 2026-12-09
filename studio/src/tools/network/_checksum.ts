/** The Internet checksum (RFC 1071) and the IPv4/IPv6 pseudo-headers that TCP, UDP and ICMPv6 checksums cover. */

/** 16-bit one's-complement sum of bytes[start, end), folded; odd lengths are padded with a zero byte. */
export function onesSum(b: Uint8Array, start = 0, end = b.length, init = 0): number {
  let sum = init;
  let i = start;
  for (; i + 1 < end; i += 2) sum += (b[i] << 8) | b[i + 1];
  if (i < end) sum += b[i] << 8;
  while (sum > 0xffff) sum = (sum & 0xffff) + (sum >>> 16);
  return sum;
}
/** The checksum to put in the header: the one's complement of the sum. Over data that includes a correct checksum, this gives 0. */
export const internetChecksum = (b: Uint8Array, start = 0, end = b.length, init = 0) => (~onesSum(b, start, end, init)) & 0xffff;

/** Sum of the IPv4 pseudo-header (RFC 9293 3.1, RFC 768): source, destination, zero, protocol, length. */
export function pseudo4(b: Uint8Array, ipOff: number, proto: number, len: number): number {
  return onesSum(b, ipOff + 12, ipOff + 20, proto + len);
}
/** Sum of the IPv6 pseudo-header (RFC 8200 8.1): source, destination, upper-layer length, next header. */
export function pseudo6(b: Uint8Array, ipOff: number, proto: number, len: number): number {
  return onesSum(b, ipOff + 8, ipOff + 40, proto + (len >>> 16) + (len & 0xffff));
}

/**
 * Reads hex in any common shape: plain (45 00 00 73, 4500 0073, 45:00, 0x45, 0x45,), C arrays, and dumps
 * with an offset at the start of each line (Wireshark, xxd, tcpdump -X, od) whose ASCII column is ignored.
 */
export function parseHex(src: string): Uint8Array {
  const out: number[] = [];
  const push = (tok: string, line: number) => {
    if (!/^[0-9a-f]+$/i.test(tok)) throw new Error(`Line ${line}: "${tok}" is not hex.`);
    const t = tok.length % 2 ? `0${tok}` : tok;
    for (let i = 0; i < t.length; i += 2) out.push(parseInt(t.slice(i, i + 2), 16));
  };
  src.split(/\r?\n/).forEach((raw, i) => {
    const dump = raw.match(/^\s*(?:0x)?[0-9a-f]{4,8}(?::\s*|\s{2,})(?=[0-9a-f]{2})/i);
    if (dump && /[0-9a-f]{2}(\s|$)/i.test(raw.slice(dump[0].length)) && raw.slice(dump[0].length).trim().split(/\s+/).length > 1) {
      // A dump line: at most 16 bytes (32 for wide dumps), stop at the first token that is not hex or at a gap of 3+ spaces.
      const rest = raw.slice(dump[0].length).split(/\s{3,}/)[0];
      let n = 0;
      for (const tok of rest.trim().split(/\s+/)) {
        if (!/^[0-9a-f]+$/i.test(tok) || tok.length % 2 || n >= 32) break;
        push(tok, i + 1);
        n += tok.length / 2;
      }
      return;
    }
    const cleaned = raw.replace(/\/\/.*$|#.*$/, '').replace(/0x/gi, ' ').replace(/[,;{}[\]"'\\]/g, ' ').replace(/[:\-.]/g, ' ');
    for (const tok of cleaned.split(/\s+/).filter(Boolean)) push(tok, i + 1);
  });
  return Uint8Array.from(out);
}

export const hex16 = (n: number) => `0x${n.toString(16).padStart(4, '0')}`;
