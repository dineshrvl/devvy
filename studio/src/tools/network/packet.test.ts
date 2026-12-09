/** Checksums, CRCs, the header decoder and the capture reader, with captures generated here. */
import { describe, expect, it } from 'vitest';
import { internetChecksum, onesSum, parseHex, pseudo4 } from './_checksum';
import { CRCS, crc } from './_crc';
import { eui64, macFromEui64, macInfo, macText, parseMac } from './_mac';
import { decode } from './_packet';
import { readCapture, writePcap } from './_pcap';
import { analyse, parseFilter, throughputSeries } from './_pcapRun';

const bytes = (s: string) => parseHex(s);
const ascii = (s: string) => new TextEncoder().encode(s);

describe('Internet checksum (RFC 1071)', () => {
  it('sums the RFC 1071 section 3 example: 00 01 f2 03 f4 f5 f6 f7 → ddf2, checksum 220d', () => {
    const b = bytes('00 01 f2 03 f4 f5 f6 f7');
    expect(onesSum(b)).toBe(0xddf2);
    expect(internetChecksum(b)).toBe(0x220d);
  });
  it('gives b861 for the common IPv4 header example (checksum field zeroed) and 0 over the header with it filled', () => {
    const hdr = bytes('45 00 00 73 00 00 40 00 40 11 00 00 c0 a8 00 01 c0 a8 00 c7');
    expect(internetChecksum(hdr)).toBe(0xb861);
    hdr[10] = 0xb8; hdr[11] = 0x61;
    expect(internetChecksum(hdr)).toBe(0);
  });
  it('pads an odd length with a zero byte', () => {
    expect(onesSum(bytes('01'))).toBe(0x0100);
  });
  it('reads hex dumps with offsets and ASCII columns', () => {
    expect([...parseHex('0000  45 00 00 1c  E...\n0004  00 01 00 00  ....')]).toEqual([0x45, 0, 0, 0x1c, 0, 1, 0, 0]);
    expect([...parseHex('{0x45, 0x00}')]).toEqual([0x45, 0]);
    expect([...parseHex('4500 0073')]).toEqual([0x45, 0, 0, 0x73]);
  });
});

describe('CRC catalogue (reveng check values over "123456789")', () => {
  for (const c of CRCS) {
    it(`${c.name} check value is ${c.check.toString(16)}`, () => {
      expect(crc(c, ascii('123456789'))).toBe(c.check);
    });
  }
});

describe('MAC addresses', () => {
  it('reads every common format', () => {
    const want = parseMac('00:1a:2b:3c:4d:5e');
    for (const s of ['00-1A-2B-3C-4D-5E', '001a.2b3c.4d5e', '001A2B3C4D5E', '0:1a:2b:3c:4d:5e']) expect(parseMac(s)).toBe(want);
    expect(macText(want, 'dot')).toBe('001a.2b3c.4d5e');
  });
  it('EUI-64 from 34-56-78-9A-BC-DE is 3656:78ff:fe9a:bcde (RFC 4291 appendix A) and back', () => {
    const iid = eui64(parseMac('34-56-78-9A-BC-DE'));
    expect(iid).toBe(0x365678fffe9abcden);
    expect(macFromEui64(iid)).toBe(parseMac('34:56:78:9a:bc:de'));
  });
  it('flags multicast, locally administered and broadcast', () => {
    expect(macInfo(parseMac('ff:ff:ff:ff:ff:ff')).broadcast).toBe(true);
    expect(macInfo(parseMac('01:00:5e:00:00:fb')).multicast).toBe(true);
    expect(macInfo(parseMac('02:00:00:00:00:01')).local).toBe(true);
  });
});

/* ---------- packet builders ---------- */
const ip4 = (s: string) => s.split('.').map(Number);
function ipv4Tcp(src: string, dst: string, sport: number, dport: number, seq: number, ack: number, flags: number, payload = 0, win = 65535): Uint8Array {
  const tcpLen = 20 + payload, total = 20 + tcpLen;
  const b = new Uint8Array(14 + total);
  b.set([0, 0x11, 0x22, 0x33, 0x44, 0x55, 0x02, 0, 0, 0, 0, 1, 0x08, 0x00]);
  const o = 14;
  b.set([0x45, 0, total >> 8, total & 255, 0, 1, 0x40, 0, 64, 6, 0, 0, ...ip4(src), ...ip4(dst)], o);
  const c = internetChecksum(b, o, o + 20);
  b[o + 10] = c >> 8; b[o + 11] = c & 255;
  const t = o + 20, dv = new DataView(b.buffer);
  dv.setUint16(t, sport); dv.setUint16(t + 2, dport); dv.setUint32(t + 4, seq >>> 0); dv.setUint32(t + 8, ack >>> 0);
  b[t + 12] = 0x50; b[t + 13] = flags; dv.setUint16(t + 14, win);
  for (let i = 0; i < payload; i++) b[t + 20 + i] = 0x61;
  const tc = internetChecksum(b, t, t + tcpLen, pseudo4(b, o, 6, tcpLen));
  dv.setUint16(t + 16, tc);
  return b;
}
const SYN = 2, ACK = 16, PSH = 8;

describe('packet decoder', () => {
  it('decodes Ethernet / IPv4 / TCP and verifies both checksums', () => {
    const d = decode(ipv4Tcp('192.0.2.1', '198.51.100.2', 40000, 443, 1000, 0, SYN), 'auto');
    expect(d.summary.layers).toEqual(expect.arrayContaining(['Ethernet', 'IPv4', 'TCP']));
    expect(d.summary.src).toBe('192.0.2.1');
    expect(d.summary.dport).toBe(443);
    expect(d.summary.tcp?.flags).toBe(SYN);
    expect(d.summary.errors).toEqual([]);
  });
  it('reports a bad IPv4 header checksum', () => {
    const p = ipv4Tcp('192.0.2.1', '198.51.100.2', 1, 2, 0, 0, SYN);
    p[14 + 10] ^= 0xff;
    expect(decode(p, 'eth').summary.errors.join(' ')).toMatch(/checksum/i);
  });
  it('follows the GTP-U tunnel in the screen sample (VLAN 100, PDU session container QFI 9, inner TCP SYN with MSS 1400)', () => {
    const SAMPLE = `00 11 22 33 44 55 0a 0b 0c 0d 0e 0f 81 00 60 64 08 00 45 00 00 68 00 01 40 00 40 11 4e 32 c0 00
      02 0a c6 33 64 14 08 68 08 68 00 54 cc 30 34 ff 00 44 0a 1b 2c 3d 00 00 00 85 01 10 09 00 45 00
      00 3c 1c 46 40 00 40 06 de 67 0a 2d 00 07 5d b8 d8 22 9d 78 01 bb 3b 1e 7c 20 00 00 00 00 a0 02
      fa f0 a4 96 00 00 02 04 05 78 04 02 08 0a 00 00 12 34 00 00 00 00 01 03 03 07`;
    const d = decode(parseHex(SAMPLE), 'auto');
    expect(d.summary.layers).toEqual(expect.arrayContaining(['802.1Q', 'GTP-U', 'TCP']));
    expect(d.summary.tunnel).toBeTruthy();
    expect(d.summary.src).toBe('10.45.0.7');
    expect(d.summary.tcp?.mss).toBe(1400);
    expect(d.summary.errors).toEqual([]);
    expect(d.fields.some((f) => /UL PDU session information, QFI 9$/.test(String(f.value)))).toBe(true);
    expect(d.fields.some((f) => /VLAN|VID/i.test(f.name) && /100/.test(f.value))).toBe(true);
  });
  it('never throws on truncated input', () => {
    const p = ipv4Tcp('192.0.2.1', '198.51.100.2', 1, 2, 0, 0, SYN);
    for (let n = 0; n < p.length; n++) expect(() => decode(p.slice(0, n), 'auto')).not.toThrow();
  });
});

describe('capture reader and analysis', () => {
  // Client 192.0.2.1:40000 → server 198.51.100.2:80, initial RTT 50 ms.
  const C = '192.0.2.1', S = '198.51.100.2';
  const up = (seq: number, ack: number, flags: number, len = 0) => ipv4Tcp(C, S, 40000, 80, seq, ack, flags, len);
  const down = (seq: number, ack: number, flags: number, len = 0) => ipv4Tcp(S, C, 80, 40000, seq, ack, flags, len);
  const pkts = [
    { ts: 100.000, data: up(1000, 0, SYN) },
    { ts: 100.050, data: down(5000, 1001, SYN | ACK) },
    { ts: 100.051, data: up(1001, 5001, ACK) },
    // Server sends 4 segments of 100 bytes: 5001, 5101, 5201, 5301. 5101 is held back 1 ms (reordering),
    // 5301 never arrives and is sent again 300 ms later (a retransmission of a segment lost upstream).
    { ts: 100.100, data: down(5001, 1001, ACK | PSH, 100) },
    { ts: 100.101, data: down(5201, 1001, ACK | PSH, 100) },
    { ts: 100.102, data: down(5101, 1001, ACK | PSH, 100) },
    { ts: 100.103, data: down(5401, 1001, ACK | PSH, 100) },
    { ts: 100.104, data: up(1001, 5301, ACK) },
    { ts: 100.105, data: up(1001, 5301, ACK) },
    { ts: 100.403, data: down(5301, 1001, ACK | PSH, 100) },
    // And the same segment once more: a plain retransmission.
    { ts: 100.404, data: down(5301, 1001, ACK | PSH, 100) },
  ];

  it('reads a classic pcap and finds reordering, a hole filled late, a duplicate ACK and a retransmission', () => {
    const cap = readCapture(writePcap(pkts).buffer as ArrayBuffer);
    expect(cap.format).toBe('pcap');
    expect(cap.packets).toHaveLength(pkts.length);
    expect(cap.packets[1].ts).toBeCloseTo(100.05, 6);
    const a = analyse(cap, parseFilter(''));
    expect(a.flows.size).toBe(1);
    const f = [...a.flows.values()][0];
    expect(f.irtt).toBeCloseTo(0.051, 6);
    expect(f.ooo).toBe(1);
    expect(f.retrans).toBe(2);
    expect(f.dupAcks).toBe(1);
    const kinds = a.hints.map((h) => h.kind);
    expect(kinds).toContain('Out of order');
    expect(kinds.some((k) => /Previous segment not captured/.test(k))).toBe(true);
    expect(throughputSeries(a, 0.1)[0].points.length).toBeGreaterThan(1);
  });

  it('filters by protocol, host and port', () => {
    const cap = readCapture(writePcap(pkts).buffer as ArrayBuffer);
    expect(analyse(cap, parseFilter('udp')).shown).toBe(0);
    expect(analyse(cap, parseFilter(`src host ${S}`)).shown).toBe(7);
    expect(analyse(cap, parseFilter('tcp and port 80')).shown).toBe(pkts.length);
    expect(analyse(cap, parseFilter('not port 80')).shown).toBe(0);
  });

  it('reads pcapng with a nanosecond interface (if_tsresol = 9)', () => {
    const data = up(1, 0, SYN);
    const blocks: number[] = [];
    const u32 = (v: number) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    const u16 = (v: number) => [v & 255, (v >>> 8) & 255];
    // Section header block.
    blocks.push(...u32(0x0a0d0d0a), ...u32(28), ...u32(0x1a2b3c4d), ...u16(1), ...u16(0), ...u32(0xffffffff), ...u32(0xffffffff), ...u32(28));
    // Interface description block with if_tsresol (option 9) = 9, then opt_endofopt.
    const idbOpts = [...u16(9), ...u16(1), 9, 0, 0, 0, ...u16(0), ...u16(0)];
    const idbLen = 20 + idbOpts.length;
    blocks.push(...u32(1), ...u32(idbLen), ...u16(1), ...u16(0), ...u32(65535), ...idbOpts, ...u32(idbLen));
    // Enhanced packet block at t = 1,700,000,000.123456789 s.
    const ns = 1_700_000_000_123_456_789n;
    const pad = (4 - (data.length % 4)) % 4;
    const epbLen = 32 + data.length + pad;
    blocks.push(...u32(6), ...u32(epbLen), ...u32(0), ...u32(Number(ns >> 32n)), ...u32(Number(ns & 0xffffffffn)), ...u32(data.length), ...u32(data.length), ...data, ...Array(pad).fill(0), ...u32(epbLen));
    const cap = readCapture(new Uint8Array(blocks).buffer);
    expect(cap.format).toBe('pcapng');
    expect(cap.packets).toHaveLength(1);
    expect(cap.packets[0].ts).toBeCloseTo(1_700_000_000.123456789, 5);
    expect(decode(cap.packets[0].data, 'eth').summary.tcp?.flags).toBe(SYN);
  });

  it('refuses a file that is not a capture, and reads a truncated one up to the cut', () => {
    expect(() => readCapture(new Uint8Array(40).buffer)).toThrow();
    const whole = writePcap(pkts);
    const cut = readCapture(whole.slice(0, whole.length - 10).buffer as ArrayBuffer);
    expect(cut.packets.length).toBe(pkts.length - 1);
    expect(cut.truncatedFile).toBe(true);
  });
});
