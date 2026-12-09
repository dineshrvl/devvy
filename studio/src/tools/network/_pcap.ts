/**
 * Readers for libpcap files (draft-ietf-opsawg-pcap) and pcapng files (draft-ietf-opsawg-pcapng):
 * both byte orders, microsecond and nanosecond pcap, pcapng Enhanced, Simple and obsolete Packet
 * blocks with per-interface link types and if_tsresol. Nothing else is needed to read a capture.
 */
import type { Start } from './_packet';

export interface RawPacket { n: number; ts: number; caplen: number; len: number; linktype: number; data: Uint8Array }
export interface CaptureInfo { format: 'pcap' | 'pcapng'; nanos?: boolean; linktypes: number[]; snaplen?: number; packets: RawPacket[]; truncatedFile: boolean; skipped: number }

export const LINKTYPES: Record<number, { name: string; start: Start }> = {
  0: { name: 'BSD loopback', start: 'null' }, 1: { name: 'Ethernet', start: 'eth' }, 12: { name: 'Raw IP', start: 'ip' }, 14: { name: 'Raw IP', start: 'ip' },
  101: { name: 'Raw IP', start: 'ip' }, 108: { name: 'OpenBSD loopback', start: 'null' }, 113: { name: 'Linux cooked', start: 'sll' }, 228: { name: 'Raw IPv4', start: 'ipv4' },
  229: { name: 'Raw IPv6', start: 'ipv6' }, 276: { name: 'Linux cooked v2', start: 'sll2' },
};

export function readCapture(buf: ArrayBuffer, maxPackets = 2_000_000): CaptureInfo {
  const dv = new DataView(buf);
  if (buf.byteLength < 24) throw new Error('The file is too short to be a capture.');
  const magic = dv.getUint32(0, false);
  if (magic === 0x0a0d0d0a) return readPcapng(buf, maxPackets);
  const le = magic === 0xd4c3b2a1 || magic === 0x4d3cb2a1;
  const be = magic === 0xa1b2c3d4 || magic === 0xa1b23c4d;
  if (!le && !be) throw new Error('This is not a pcap or pcapng file (unknown magic number). Save the capture as pcap or pcapng.');
  const nanos = magic === 0xa1b23c4d || magic === 0x4d3cb2a1;
  const snaplen = dv.getUint32(16, le), linktype = dv.getUint32(20, le) & 0xffff;
  const packets: RawPacket[] = [];
  let o = 24, truncatedFile = false;
  const div = nanos ? 1e9 : 1e6;
  while (o + 16 <= buf.byteLength && packets.length < maxPackets) {
    const sec = dv.getUint32(o, le), frac = dv.getUint32(o + 4, le), caplen = dv.getUint32(o + 8, le), len = dv.getUint32(o + 12, le);
    if (caplen > 0x4000000) throw new Error(`Packet ${packets.length + 1} claims ${caplen} bytes: the file is damaged.`);
    if (o + 16 + caplen > buf.byteLength) { truncatedFile = true; break; }
    packets.push({ n: packets.length + 1, ts: sec + frac / div, caplen, len, linktype, data: new Uint8Array(buf, o + 16, caplen) });
    o += 16 + caplen;
  }
  if (o < buf.byteLength && packets.length < maxPackets && !truncatedFile) truncatedFile = buf.byteLength - o > 0;
  return { format: 'pcap', nanos, linktypes: [linktype], snaplen, packets, truncatedFile, skipped: 0 };
}

function readPcapng(buf: ArrayBuffer, maxPackets: number): CaptureInfo {
  const dv = new DataView(buf);
  const packets: RawPacket[] = [];
  let le = true;
  let ifaces: { linktype: number; res: number; snaplen: number }[] = [];
  let o = 0, truncatedFile = false, skipped = 0;
  while (o + 12 <= buf.byteLength && packets.length < maxPackets) {
    const typeBE = dv.getUint32(o, false);
    if (typeBE === 0x0a0d0d0a) {
      const bom = dv.getUint32(o + 8, true);
      if (bom === 0x1a2b3c4d) le = true; else if (bom === 0x4d3c2b1a) le = false; else throw new Error('pcapng: unknown byte-order magic.');
      ifaces = []; // interface ids restart in each section
    }
    const type = dv.getUint32(o, le), blen = dv.getUint32(o + 4, le);
    if (blen < 12 || blen % 4) throw new Error(`pcapng: block at offset ${o} has a bad length (${blen}).`);
    if (o + blen > buf.byteLength) { truncatedFile = true; break; }
    if (type === 1) {
      const linktype = dv.getUint16(o + 8, le), snaplen = dv.getUint32(o + 12, le);
      let res = 1e-6;
      // Options: if_tsresol (code 9): high bit set = negative power of 2, else of 10.
      for (let p = o + 16; p + 4 <= o + blen - 4;) {
        const code = dv.getUint16(p, le), len = dv.getUint16(p + 2, le);
        if (code === 0) break;
        if (code === 9 && len >= 1) { const v = dv.getUint8(p + 4); res = v & 0x80 ? 2 ** -(v & 0x7f) : 10 ** -v; }
        p += 4 + Math.ceil(len / 4) * 4;
      }
      ifaces.push({ linktype, res, snaplen });
    } else if (type === 6 || type === 2) {
      const id = type === 6 ? dv.getUint32(o + 8, le) : dv.getUint16(o + 8, le);
      const iface = ifaces[id];
      if (!iface) { skipped++; o += blen; continue; }
      const hi = dv.getUint32(o + 12, le), lo = dv.getUint32(o + 16, le), caplen = dv.getUint32(o + 20, le), len = dv.getUint32(o + 24, le);
      const ticks = hi * 4294967296 + lo;
      if (28 + caplen > blen) throw new Error(`pcapng: packet at offset ${o} is longer than its block.`);
      packets.push({ n: packets.length + 1, ts: ticks * iface.res, caplen, len, linktype: iface.linktype, data: new Uint8Array(buf, o + 28, caplen) });
    } else if (type === 3) {
      const iface = ifaces[0];
      if (!iface) { skipped++; o += blen; continue; }
      const len = dv.getUint32(o + 8, le), caplen = Math.min(len, blen - 16, iface.snaplen || Infinity);
      packets.push({ n: packets.length + 1, ts: NaN, caplen, len, linktype: iface.linktype, data: new Uint8Array(buf, o + 12, caplen) });
    }
    o += blen;
  }
  return { format: 'pcapng', linktypes: [...new Set(ifaces.map((i) => i.linktype))], packets, truncatedFile, skipped };
}

/** Writes a classic little-endian microsecond pcap (used by the tests to build captures). */
export function writePcap(packets: { ts: number; data: Uint8Array; len?: number }[], linktype = 1): Uint8Array {
  const size = 24 + packets.reduce((n, p) => n + 16 + p.data.length, 0);
  const out = new Uint8Array(size), dv = new DataView(out.buffer);
  dv.setUint32(0, 0xa1b2c3d4, true); dv.setUint16(4, 2, true); dv.setUint16(6, 4, true); dv.setUint32(16, 262144, true); dv.setUint32(20, linktype, true);
  let o = 24;
  for (const p of packets) {
    const sec = Math.floor(p.ts), us = Math.round((p.ts - sec) * 1e6);
    dv.setUint32(o, sec, true); dv.setUint32(o + 4, us, true); dv.setUint32(o + 8, p.data.length, true); dv.setUint32(o + 12, p.len ?? p.data.length, true);
    out.set(p.data, o + 16);
    o += 16 + p.data.length;
  }
  return out;
}
