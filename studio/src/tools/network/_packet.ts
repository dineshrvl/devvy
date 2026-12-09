/**
 * A small packet dissector for the header decoder and the capture viewer: Ethernet, 802.1Q/ad,
 * MPLS, PPPoE, ARP, IPv4, IPv6 (+ extension headers), ICMP, ICMPv6, TCP, UDP, GRE, GTP-U, VXLAN,
 * DNS, and the first line of HTTP/1.x and TLS ClientHello server names. Field layouts follow the RFCs
 * and 3GPP TS 29.281 named next to each parser. With `fields` off only the summary is built (fast path).
 */
import { hex16, onesSum, pseudo4, pseudo6 } from './_checksum';

export interface Field { layer: string; name: string; value: string; offset: number; length: number; warn?: boolean }
export interface Summary {
  layers: string[];
  src?: string; dst?: string; sport?: number; dport?: number;
  /** Innermost transport ("TCP", "UDP", "ICMP", ...) or the highest layer decoded. */
  proto: string;
  /** Highest protocol for the protocol column ("DNS", "HTTP", "TLS", "GTP-U" ...). */
  app: string;
  info: string;
  ipVersion?: 4 | 6;
  tcp?: { seq: number; ack: number; flags: number; win: number; payload: number; hdrLen: number; wscale?: number; mss?: number };
  udpPayload?: number;
  /** Outer addresses when a tunnel was decoded (GTP-U, VXLAN, GRE, IP-in-IP). */
  tunnel?: string;
  errors: string[];
}
export interface Decoded { fields: Field[]; summary: Summary }

export type Start = 'eth' | 'ip' | 'ipv4' | 'ipv6' | 'sll' | 'sll2' | 'null' | 'auto';

const ETHERTYPES: Record<number, string> = { 0x0800: 'IPv4', 0x86dd: 'IPv6', 0x0806: 'ARP', 0x8100: '802.1Q VLAN', 0x88a8: '802.1ad (QinQ)', 0x9100: 'QinQ (legacy)', 0x8847: 'MPLS unicast', 0x8848: 'MPLS multicast', 0x8863: 'PPPoE discovery', 0x8864: 'PPPoE session', 0x88cc: 'LLDP', 0x8809: 'Slow protocols (LACP)', 0x88e5: 'MACsec', 0x8035: 'RARP', 0x22f0: 'AVTP', 0x88f7: 'PTP', 0x6558: 'Transparent Ethernet bridging' };
const IPPROTO: Record<number, string> = { 0: 'IPv6 Hop-by-Hop', 1: 'ICMP', 2: 'IGMP', 4: 'IPv4 (IP-in-IP)', 6: 'TCP', 17: 'UDP', 41: 'IPv6 (encapsulated)', 43: 'IPv6 Routing', 44: 'IPv6 Fragment', 47: 'GRE', 50: 'ESP', 51: 'AH', 58: 'ICMPv6', 59: 'No next header', 60: 'IPv6 Destination Options', 89: 'OSPF', 103: 'PIM', 112: 'VRRP', 115: 'L2TP', 132: 'SCTP', 136: 'UDP-Lite' };
const ICMP4: Record<number, string> = { 0: 'Echo reply', 3: 'Destination unreachable', 4: 'Source quench', 5: 'Redirect', 8: 'Echo request', 9: 'Router advertisement', 10: 'Router solicitation', 11: 'Time exceeded', 12: 'Parameter problem', 13: 'Timestamp', 14: 'Timestamp reply' };
const UNREACH: Record<number, string> = { 0: 'net unreachable', 1: 'host unreachable', 2: 'protocol unreachable', 3: 'port unreachable', 4: 'fragmentation needed and DF set', 5: 'source route failed', 9: 'network administratively prohibited', 10: 'host administratively prohibited', 13: 'communication administratively prohibited' };
const ICMP6: Record<number, string> = { 1: 'Destination unreachable', 2: 'Packet too big', 3: 'Time exceeded', 4: 'Parameter problem', 128: 'Echo request', 129: 'Echo reply', 133: 'Router solicitation', 134: 'Router advertisement', 135: 'Neighbor solicitation', 136: 'Neighbor advertisement', 137: 'Redirect', 143: 'MLDv2 report' };
const GTP_TYPES: Record<number, string> = { 1: 'Echo request', 2: 'Echo response', 26: 'Error indication', 31: 'Supported extension headers notification', 253: 'Tunnel status', 254: 'End marker', 255: 'G-PDU (user data)' };
const DNS_TYPES: Record<number, string> = { 1: 'A', 2: 'NS', 5: 'CNAME', 6: 'SOA', 12: 'PTR', 15: 'MX', 16: 'TXT', 28: 'AAAA', 33: 'SRV', 35: 'NAPTR', 41: 'OPT', 43: 'DS', 46: 'RRSIG', 47: 'NSEC', 48: 'DNSKEY', 64: 'SVCB', 65: 'HTTPS', 255: 'ANY', 257: 'CAA' };
const RCODES = ['NOERROR', 'FORMERR', 'SERVFAIL', 'NXDOMAIN', 'NOTIMP', 'REFUSED'];
const PORTS: Record<number, string> = { 20: 'FTP data', 21: 'FTP', 22: 'SSH', 23: 'Telnet', 25: 'SMTP', 53: 'DNS', 67: 'DHCP', 68: 'DHCP', 69: 'TFTP', 80: 'HTTP', 110: 'POP3', 123: 'NTP', 137: 'NetBIOS', 143: 'IMAP', 161: 'SNMP', 162: 'SNMP trap', 179: 'BGP', 389: 'LDAP', 443: 'HTTPS', 500: 'IKE', 514: 'Syslog', 1701: 'L2TP', 1812: 'RADIUS', 2123: 'GTP-C', 2152: 'GTP-U', 3389: 'RDP', 3868: 'Diameter', 4500: 'IPsec NAT-T', 4789: 'VXLAN', 5060: 'SIP', 5201: 'iperf3', 5353: 'mDNS', 6081: 'Geneve', 8080: 'HTTP alt', 8472: 'VXLAN (Linux default)', 51820: 'WireGuard' };
export const portName = (p: number) => PORTS[p];

export const ipv4Str = (b: Uint8Array, o: number) => `${b[o]}.${b[o + 1]}.${b[o + 2]}.${b[o + 3]}`;
export function ipv6Str(b: Uint8Array, o: number): string {
  const g: string[] = [];
  for (let i = 0; i < 16; i += 2) g.push(((b[o + i] << 8) | b[o + i + 1]).toString(16));
  let best = -1, len = 0;
  for (let i = 0; i < 8;) { if (g[i] !== '0') { i++; continue; } let j = i; while (j < 8 && g[j] === '0') j++; if (j - i > len && j - i > 1) { best = i; len = j - i; } i = j; }
  return best < 0 ? g.join(':') : `${g.slice(0, best).join(':')}::${g.slice(best + len).join(':')}`;
}
const mac = (b: Uint8Array, o: number) => Array.from(b.subarray(o, o + 6), (x) => x.toString(16).padStart(2, '0')).join(':');
const u16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) >>> 0) + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]);
const hx = (n: number, w = 2) => `0x${n.toString(16).padStart(w, '0')}`;
export const TCP_FLAGS = ['FIN', 'SYN', 'RST', 'PSH', 'ACK', 'URG', 'ECE', 'CWR'];
export const flagText = (f: number) => TCP_FLAGS.filter((_, i) => f & (1 << i)).join(', ') || 'none';

class Ctx {
  fields: Field[] = [];
  s: Summary = { layers: [], proto: '', app: '', info: '', errors: [] };
  depth = 0;
  constructor(public b: Uint8Array, public want: boolean) {}
  f(layer: string, name: string, value: string | number, offset: number, length: number, warn = false) {
    if (this.want) this.fields.push({ layer, name, value: String(value), offset, length, warn });
  }
  err(msg: string) { this.s.errors.push(msg); }
  need(o: number, n: number, layer: string): boolean {
    if (o + n <= this.b.length) return true;
    this.err(`${layer}: truncated (needs ${n} bytes at offset ${o}, ${Math.max(0, this.b.length - o)} left)`);
    return false;
  }
  layer(name: string) { this.s.layers.push(name); this.s.app = name; }
}

export function decode(b: Uint8Array, start: Start = 'auto', fields = true): Decoded {
  const c = new Ctx(b, fields);
  try {
    if (start === 'auto') start = (b[0] >> 4 === 4 && b[0] >= 0x45 && b[0] <= 0x4f) || b[0] >> 4 === 6 ? 'ip' : 'eth';
    if (start === 'eth') ethernet(c, 0);
    else if (start === 'sll') sll(c, 0);
    else if (start === 'sll2') sll2(c, 0);
    else if (start === 'null') { if (c.need(0, 4, 'Loopback')) { const fam = b[0] || b[3]; c.layer('Loopback'); c.f('Loopback', 'Address family', fam, 0, 4); ipByFamily(c, 4, fam === 2 ? 4 : 6); } }
    else ip(c, 0, start === 'ipv4' ? 4 : start === 'ipv6' ? 6 : undefined);
  } catch (e) { c.err(`Stopped: ${(e as Error).message}`); }
  if (!c.s.proto) c.s.proto = c.s.app || 'Unknown';
  return { fields: c.fields, summary: c.s };
}

function ipByFamily(c: Ctx, o: number, v?: 4 | 6) { ip(c, o, v); }

function ethernet(c: Ctx, o: number, inner = false) {
  const b = c.b, L = inner ? 'Inner Ethernet' : 'Ethernet';
  if (!c.need(o, 14, L)) return;
  c.layer(L);
  c.f(L, 'Destination', mac(b, o), o, 6); c.f(L, 'Source', mac(b, o + 6), o + 6, 6);
  let type = u16(b, o + 12);
  if (!inner && c.s.src === undefined) { c.s.src = mac(b, o + 6); c.s.dst = mac(b, o); c.s.info = `${ETHERTYPES[type] ?? hx(type, 4)}`; }
  if (type < 0x0600) { c.f(L, 'Length (802.3)', type, o + 12, 2); c.layer('LLC'); return; }
  c.f(L, 'EtherType', `${hx(type, 4)} ${ETHERTYPES[type] ?? ''}`.trim(), o + 12, 2);
  o += 14;
  while (type === 0x8100 || type === 0x88a8 || type === 0x9100) {
    if (!c.need(o, 4, 'VLAN')) return;
    const tci = u16(b, o), V = type === 0x8100 ? '802.1Q' : '802.1ad';
    c.layer(V);
    c.f(V, 'Priority (PCP)', tci >> 13, o, 2); c.f(V, 'Drop eligible (DEI)', (tci >> 12) & 1, o, 2); c.f(V, 'VLAN ID', tci & 0xfff, o, 2);
    type = u16(b, o + 2);
    c.f(V, 'EtherType', `${hx(type, 4)} ${ETHERTYPES[type] ?? ''}`.trim(), o + 2, 2);
    o += 4;
  }
  etherPayload(c, o, type);
}

function etherPayload(c: Ctx, o: number, type: number) {
  const b = c.b;
  if (type === 0x0800) return ip(c, o, 4);
  if (type === 0x86dd) return ip(c, o, 6);
  if (type === 0x0806) return arp(c, o);
  if (type === 0x6558) return ethernet(c, o, true);
  if (type === 0x8847 || type === 0x8848) {
    for (let n = 0; n < 16; n++) {
      if (!c.need(o, 4, 'MPLS')) return;
      const w = u32(b, o);
      c.layer('MPLS');
      c.f('MPLS', 'Label', Math.floor(w / 4096), o, 3); c.f('MPLS', 'Traffic class', (w >> 9) & 7, o + 2, 1); c.f('MPLS', 'Bottom of stack', (w >> 8) & 1, o + 2, 1); c.f('MPLS', 'TTL', w & 255, o + 3, 1);
      o += 4;
      if ((w >> 8) & 1) break;
    }
    // RFC 3032 has no next-protocol field: guess from the first nibble (RFC 4928 guidance).
    const nib = c.b[o] >> 4;
    if (nib === 4) return ip(c, o, 4);
    if (nib === 6) return ip(c, o, 6);
    if (nib === 0 && c.need(o, 4, 'MPLS')) { c.f('MPLS', 'Pseudowire control word', hx(u32(b, o), 8), o, 4); return ethernet(c, o + 4, true); }
    return;
  }
  if (type === 0x8864) {
    if (!c.need(o, 8, 'PPPoE')) return;
    c.layer('PPPoE');
    c.f('PPPoE', 'Session ID', hx(u16(b, o + 2), 4), o + 2, 2); c.f('PPPoE', 'Length', u16(b, o + 4), o + 4, 2);
    const proto = u16(b, o + 6);
    c.f('PPP', 'Protocol', hx(proto, 4), o + 6, 2);
    if (proto === 0x0021) return ip(c, o + 8, 4);
    if (proto === 0x0057) return ip(c, o + 8, 6);
    return;
  }
  if (ETHERTYPES[type]) { c.layer(ETHERTYPES[type]); c.s.proto = ETHERTYPES[type]; }
}

/** Linux cooked capture v1 (LINKTYPE_LINUX_SLL, 16 bytes) and v2 (LINKTYPE_LINUX_SLL2, 20 bytes). */
function sll(c: Ctx, o: number) {
  if (!c.need(o, 16, 'Linux cooked')) return;
  c.layer('Linux cooked');
  c.f('Linux cooked', 'Packet type', u16(c.b, o), o, 2);
  etherPayload(c, o + 16, u16(c.b, o + 14));
}
function sll2(c: Ctx, o: number) {
  if (!c.need(o, 20, 'Linux cooked v2')) return;
  c.layer('Linux cooked v2');
  c.f('Linux cooked v2', 'Interface index', u32(c.b, o + 4), o + 4, 4);
  etherPayload(c, o + 20, u16(c.b, o));
}

function arp(c: Ctx, o: number) {
  const b = c.b;
  if (!c.need(o, 28, 'ARP')) return;
  c.layer('ARP'); c.s.proto = 'ARP';
  const op = u16(b, o + 6);
  c.f('ARP', 'Operation', op === 1 ? '1 (request)' : op === 2 ? '2 (reply)' : op, o + 6, 2);
  c.f('ARP', 'Sender MAC', mac(b, o + 8), o + 8, 6); c.f('ARP', 'Sender IP', ipv4Str(b, o + 14), o + 14, 4);
  c.f('ARP', 'Target MAC', mac(b, o + 18), o + 18, 6); c.f('ARP', 'Target IP', ipv4Str(b, o + 24), o + 24, 4);
  c.s.info = op === 1 ? `Who has ${ipv4Str(b, o + 24)}? Tell ${ipv4Str(b, o + 14)}` : `${ipv4Str(b, o + 14)} is at ${mac(b, o + 8)}`;
}

function setAddrs(c: Ctx, src: string, dst: string, v: 4 | 6) {
  if (c.s.ipVersion !== undefined) c.s.tunnel = `${c.s.src} → ${c.s.dst}`;
  c.s.src = src; c.s.dst = dst; c.s.ipVersion = v; c.s.sport = undefined; c.s.dport = undefined;
}

function ip(c: Ctx, o: number, v?: 4 | 6) {
  if (!c.need(o, 1, 'IP')) return;
  const ver = c.b[o] >> 4;
  if (v === undefined) v = ver === 6 ? 6 : 4;
  if (ver !== v) { c.err(`IP: version field says ${ver}, expected ${v}`); if (ver !== 4 && ver !== 6) return; v = ver as 4 | 6; }
  if (++c.depth > 6) { c.err('Too many nested headers'); return; }
  if (v === 4) ipv4(c, o); else ipv6(c, o);
}

function ipv4(c: Ctx, o: number) {
  const b = c.b, L = c.s.ipVersion ? 'Inner IPv4' : 'IPv4';
  if (!c.need(o, 20, L)) return;
  c.layer(L);
  const ihl = (b[o] & 15) * 4, total = u16(b, o + 2), fl = u16(b, o + 6), proto = b[o + 9];
  c.f(L, 'Version', 4, o, 1); c.f(L, 'Header length', `${ihl} bytes`, o, 1, ihl < 20);
  c.f(L, 'DSCP', `${b[o + 1] >> 2}`, o + 1, 1); c.f(L, 'ECN', b[o + 1] & 3, o + 1, 1);
  c.f(L, 'Total length', total, o + 2, 2, total > b.length - o);
  c.f(L, 'Identification', hx(u16(b, o + 4), 4), o + 4, 2);
  const df = !!(fl & 0x4000), mf = !!(fl & 0x2000), off = (fl & 0x1fff) * 8;
  c.f(L, 'Flags', [df && 'DF', mf && 'MF'].filter(Boolean).join(', ') || 'none', o + 6, 1);
  c.f(L, 'Fragment offset', `${fl & 0x1fff} (${off} bytes)`, o + 6, 2);
  c.f(L, 'TTL', b[o + 8], o + 8, 1);
  c.f(L, 'Protocol', `${proto} ${IPPROTO[proto] ?? ''}`.trim(), o + 9, 1);
  if (ihl < 20) { c.err(`${L}: header length ${ihl} is below 20`); return; }
  if (c.need(o, ihl, L)) {
    const ok = onesSum(b, o, o + ihl) === 0xffff;
    c.f(L, 'Header checksum', `${hex16(u16(b, o + 10))} ${ok ? '(correct)' : '(wrong)'}`, o + 10, 2, !ok);
    if (!ok) c.err(`${L}: header checksum is wrong`);
  }
  c.f(L, 'Source', ipv4Str(b, o + 12), o + 12, 4); c.f(L, 'Destination', ipv4Str(b, o + 16), o + 16, 4);
  if (ihl > 20) c.f(L, 'Options', `${ihl - 20} bytes`, o + 20, ihl - 20);
  setAddrs(c, ipv4Str(b, o + 12), ipv4Str(b, o + 16), 4);
  c.s.proto = IPPROTO[proto] ?? `IP proto ${proto}`;
  if (off > 0 || mf) {
    c.s.info = `Fragment ${mf ? '' : '(last) '}offset ${off}, ${IPPROTO[proto] ?? proto}`;
    if (off > 0) { c.layer('IPv4 fragment'); return; }
  }
  const end = Math.min(b.length, o + Math.max(total, ihl));
  transport(c, o + ihl, end, proto, o, 4);
}

function ipv6(c: Ctx, o: number) {
  const b = c.b, L = c.s.ipVersion ? 'Inner IPv6' : 'IPv6';
  if (!c.need(o, 40, L)) return;
  c.layer(L);
  const w = u32(b, o), plen = u16(b, o + 4);
  c.f(L, 'Version', 6, o, 1); c.f(L, 'Traffic class', hx((w >>> 20) & 255), o, 2); c.f(L, 'Flow label', hx(w & 0xfffff, 5), o + 1, 3);
  c.f(L, 'Payload length', plen, o + 4, 2, plen > b.length - o - 40);
  let next = b[o + 6];
  c.f(L, 'Next header', `${next} ${IPPROTO[next] ?? ''}`.trim(), o + 6, 1); c.f(L, 'Hop limit', b[o + 7], o + 7, 1);
  c.f(L, 'Source', ipv6Str(b, o + 8), o + 8, 16); c.f(L, 'Destination', ipv6Str(b, o + 24), o + 24, 16);
  setAddrs(c, ipv6Str(b, o + 8), ipv6Str(b, o + 24), 6);
  const end = Math.min(b.length, o + 40 + plen);
  let p = o + 40;
  // Extension headers (RFC 8200 4).
  for (let n = 0; n < 10 && [0, 43, 44, 60, 51].includes(next); n++) {
    if (!c.need(p, 8, 'IPv6 extension')) return;
    const name = IPPROTO[next];
    const len = next === 44 ? 8 : next === 51 ? (b[p + 1] + 2) * 4 : (b[p + 1] + 1) * 8;
    c.layer(name);
    if (next === 44) {
      const fo = u16(b, p + 2);
      c.f(name, 'Fragment offset', `${fo >> 3} (${(fo >> 3) * 8} bytes)`, p + 2, 2); c.f(name, 'More fragments', fo & 1, p + 3, 1); c.f(name, 'Identification', hx(u32(b, p + 4), 8), p + 4, 4);
      if (fo >> 3) { c.s.info = `Fragment offset ${(fo >> 3) * 8}`; c.s.proto = 'IPv6 fragment'; return; }
    } else c.f(name, 'Length', `${len} bytes`, p + 1, 1);
    next = b[p];
    p += len;
  }
  c.s.proto = IPPROTO[next] ?? `IP proto ${next}`;
  transport(c, p, end, next, o, 6);
}

function transport(c: Ctx, o: number, end: number, proto: number, ipOff: number, v: 4 | 6): void {
  if (proto === 6) return tcp(c, o, end, ipOff, v);
  if (proto === 17) return udp(c, o, end, ipOff, v);
  if (proto === 1) return icmp(c, o, end);
  if (proto === 58) return icmp6(c, o, end, ipOff);
  if (proto === 47) return gre(c, o, end);
  if (proto === 4) return ip(c, o, 4);
  if (proto === 41) return ip(c, o, 6);
  if (proto === 50 && c.need(o, 8, 'ESP')) { c.layer('ESP'); c.f('ESP', 'SPI', hx(u32(c.b, o), 8), o, 4); c.f('ESP', 'Sequence', u32(c.b, o + 4), o + 4, 4); c.s.info = `ESP SPI ${hx(u32(c.b, o), 8)}`; return; }
  if (proto === 132 && c.need(o, 12, 'SCTP')) { c.layer('SCTP'); c.s.sport = u16(c.b, o); c.s.dport = u16(c.b, o + 2); c.f('SCTP', 'Source port', c.s.sport, o, 2); c.f('SCTP', 'Destination port', c.s.dport, o + 2, 2); c.s.info = `${c.s.sport} → ${c.s.dport}`; }
}

function l4Checksum(c: Ctx, L: string, o: number, end: number, ipOff: number, v: 4 | 6, proto: number, at: number, optionalZero: boolean) {
  const stored = u16(c.b, o + at);
  if (optionalZero && stored === 0 && v === 4) { c.f(L, 'Checksum', '0x0000 (not used)', o + at, 2); return; }
  const len = end - o;
  const declared = proto === 17 ? u16(c.b, o + 4) : len;
  if (declared > len || c.b.length < end) { c.f(L, 'Checksum', `${hex16(stored)} (not checked: packet truncated)`, o + at, 2); return; }
  const sum = onesSum(c.b, o, o + declared, v === 4 ? pseudo4(c.b, ipOff, proto, declared) : pseudo6(c.b, ipOff, proto, declared));
  const ok = sum === 0xffff;
  c.f(L, 'Checksum', `${hex16(stored)} ${ok ? '(correct)' : '(wrong)'}`, o + at, 2, !ok);
  if (!ok) c.err(`${L}: checksum is wrong${c.s.tunnel ? '' : ' (often normal on the sending host: checksum offload)'}`);
}

function tcp(c: Ctx, o: number, end: number, ipOff: number, v: 4 | 6) {
  const b = c.b, L = 'TCP';
  if (!c.need(o, 20, L)) return;
  c.layer(L); c.s.proto = 'TCP';
  const sp = u16(b, o), dp = u16(b, o + 2), seq = u32(b, o + 4), ack = u32(b, o + 8), hl = (b[o + 12] >> 4) * 4, flags = b[o + 13], win = u16(b, o + 14);
  c.s.sport = sp; c.s.dport = dp;
  c.f(L, 'Source port', `${sp}${PORTS[sp] ? ` (${PORTS[sp]})` : ''}`, o, 2); c.f(L, 'Destination port', `${dp}${PORTS[dp] ? ` (${PORTS[dp]})` : ''}`, o + 2, 2);
  c.f(L, 'Sequence number', seq, o + 4, 4); c.f(L, 'Acknowledgment number', ack, o + 8, 4);
  c.f(L, 'Header length', `${hl} bytes`, o + 12, 1, hl < 20); c.f(L, 'Flags', `${hx(flags)} ${flagText(flags)}`, o + 13, 1); c.f(L, 'Window', win, o + 14, 2);
  const payload = Math.max(0, end - o - hl);
  const t: NonNullable<Summary['tcp']> = { seq, ack, flags, win, payload, hdrLen: hl };
  if (hl > 20 && c.need(o, hl, L)) {
    const opts: string[] = [];
    for (let p = o + 20; p < o + hl;) {
      const k = b[p];
      if (k === 0) break;
      if (k === 1) { p++; continue; }
      const len = b[p + 1];
      if (len < 2) break;
      if (k === 2) { t.mss = u16(b, p + 2); opts.push(`MSS ${t.mss}`); }
      else if (k === 3) { t.wscale = b[p + 2]; opts.push(`window scale ${t.wscale} (×${2 ** t.wscale})`); }
      else if (k === 4) opts.push('SACK permitted');
      else if (k === 5) { const blocks = []; for (let q = p + 2; q + 8 <= p + len; q += 8) blocks.push(`${u32(b, q)}-${u32(b, q + 4)}`); opts.push(`SACK ${blocks.join(' ')}`); }
      else if (k === 8) opts.push(`timestamps ${u32(b, p + 2)} / ${u32(b, p + 6)}`);
      else opts.push(`option ${k}`);
      p += len;
    }
    c.f(L, 'Options', opts.join('; '), o + 20, hl - 20);
  }
  if (c.b.length >= end && hl >= 20) l4Checksum(c, L, o, end, ipOff, v, 6, 16, false);
  c.s.tcp = t;
  c.s.info = `${sp} → ${dp} [${flagText(flags)}] seq=${seq} ack=${ack} win=${win} len=${payload}`;
  if (payload > 0 && o + hl < b.length) appData(c, o + hl, Math.min(end, b.length), sp, dp);
}

function udp(c: Ctx, o: number, end: number, ipOff: number, v: 4 | 6): void {
  const b = c.b, L = 'UDP';
  if (!c.need(o, 8, L)) return;
  c.layer(L); c.s.proto = 'UDP';
  const sp = u16(b, o), dp = u16(b, o + 2), len = u16(b, o + 4);
  c.s.sport = sp; c.s.dport = dp; c.s.udpPayload = Math.max(0, len - 8);
  c.f(L, 'Source port', `${sp}${PORTS[sp] ? ` (${PORTS[sp]})` : ''}`, o, 2); c.f(L, 'Destination port', `${dp}${PORTS[dp] ? ` (${PORTS[dp]})` : ''}`, o + 2, 2);
  c.f(L, 'Length', len, o + 4, 2, len < 8);
  if (c.b.length >= end) l4Checksum(c, L, o, end, ipOff, v, 17, 6, true);
  c.s.info = `${sp} → ${dp} len=${Math.max(0, len - 8)}`;
  const p = o + 8, e = Math.min(end, o + len, b.length);
  const port = (n: number) => sp === n || dp === n;
  if (port(2152)) return gtpu(c, p, e);
  if (port(4789) || port(8472)) return vxlan(c, p, e);
  if (port(53) || port(5353)) return dns(c, p, e);
  if (port(4500) && e - p >= 4 && u32(b, p) !== 0) { c.layer('NAT-T'); return transport(c, p, e, 50, ipOff, v); }
  const name = PORTS[dp] ?? PORTS[sp];
  if (name) { c.s.app = name; if (!c.s.layers.includes(name)) c.s.layers.push(name); }
}

function icmp(c: Ctx, o: number, end: number) {
  const b = c.b, L = 'ICMP';
  if (!c.need(o, 8, L)) return;
  c.layer(L); c.s.proto = 'ICMP';
  const type = b[o], code = b[o + 1];
  c.f(L, 'Type', `${type} ${ICMP4[type] ?? ''}`.trim(), o, 1); c.f(L, 'Code', `${code}${type === 3 && UNREACH[code] ? ` ${UNREACH[code]}` : ''}`, o + 1, 1);
  if (b.length >= end) { const ok = onesSum(b, o, end) === 0xffff; c.f(L, 'Checksum', `${hex16(u16(b, o + 2))} ${ok ? '(correct)' : '(wrong)'}`, o + 2, 2, !ok); if (!ok) c.err('ICMP: checksum is wrong'); }
  let info = ICMP4[type] ?? `type ${type}`;
  if (type === 0 || type === 8) { c.f(L, 'Identifier', u16(b, o + 4), o + 4, 2); c.f(L, 'Sequence', u16(b, o + 6), o + 6, 2); info += ` id=${u16(b, o + 4)} seq=${u16(b, o + 6)}`; }
  if (type === 3 && code === 4) { c.f(L, 'Next-hop MTU', u16(b, o + 6), o + 6, 2); info += `, next-hop MTU ${u16(b, o + 6)}`; }
  if (type === 3) info += ` (${UNREACH[code] ?? `code ${code}`})`;
  if (type === 11) info += code ? ' (fragment reassembly)' : ' (TTL exceeded in transit)';
  c.s.info = info;
  // Errors quote the original header (RFC 792): decode it for the fields only.
  if ([3, 4, 5, 11, 12].includes(type) && o + 8 < end && c.want) { const keep = { ...c.s }; ip(c, o + 8, 4); c.s = { ...keep, layers: c.s.layers, errors: c.s.errors }; }
}

function icmp6(c: Ctx, o: number, end: number, ipOff: number) {
  const b = c.b, L = 'ICMPv6';
  if (!c.need(o, 8, L)) return;
  c.layer(L); c.s.proto = 'ICMPv6';
  const type = b[o];
  c.f(L, 'Type', `${type} ${ICMP6[type] ?? ''}`.trim(), o, 1); c.f(L, 'Code', b[o + 1], o + 1, 1);
  if (b.length >= end) { const ok = onesSum(b, o, end, pseudo6(b, ipOff, 58, end - o)) === 0xffff; c.f(L, 'Checksum', `${hex16(u16(b, o + 2))} ${ok ? '(correct)' : '(wrong)'}`, o + 2, 2, !ok); if (!ok) c.err('ICMPv6: checksum is wrong'); }
  let info = ICMP6[type] ?? `type ${type}`;
  if (type === 128 || type === 129) info += ` id=${u16(b, o + 4)} seq=${u16(b, o + 6)}`;
  if (type === 2) { c.f(L, 'MTU', u32(b, o + 4), o + 4, 4); info += `, MTU ${u32(b, o + 4)}`; }
  if ((type === 135 || type === 136) && c.need(o, 24, L)) { c.f(L, 'Target', ipv6Str(b, o + 8), o + 8, 16); info += ` for ${ipv6Str(b, o + 8)}`; }
  c.s.info = info;
}

function gre(c: Ctx, o: number, end: number) {
  const b = c.b, L = 'GRE';
  if (!c.need(o, 4, L)) return;
  c.layer(L);
  const fl = u16(b, o), proto = u16(b, o + 2);
  c.f(L, 'Flags', [fl & 0x8000 && 'checksum', fl & 0x2000 && 'key', fl & 0x1000 && 'sequence'].filter(Boolean).join(', ') || 'none', o, 2);
  c.f(L, 'Version', fl & 7, o + 1, 1); c.f(L, 'Protocol', `${hx(proto, 4)} ${ETHERTYPES[proto] ?? ''}`.trim(), o + 2, 2);
  let p = o + 4;
  if (fl & 0x8000) p += 4;
  if (fl & 0x2000) { c.f(L, 'Key', hx(u32(b, p), 8), p, 4); p += 4; }
  if (fl & 0x1000) { c.f(L, 'Sequence', u32(b, p), p, 4); p += 4; }
  c.s.info = `GRE ${ETHERTYPES[proto] ?? hx(proto, 4)}`;
  if (p < end) etherPayload(c, p, proto);
}

/** GTP-U, 3GPP TS 29.281 5.1 and 5.2. */
function gtpu(c: Ctx, o: number, end: number) {
  const b = c.b, L = 'GTP-U';
  if (!c.need(o, 8, L)) return;
  c.layer(L);
  const fl = b[o], type = b[o + 1], len = u16(b, o + 2), teid = u32(b, o + 4);
  const ver = fl >> 5, e = fl & 4, s = fl & 2, pn = fl & 1;
  c.f(L, 'Version', ver, o, 1, ver !== 1); c.f(L, 'Protocol type', (fl >> 4) & 1 ? 'GTP' : "GTP' (charging)", o, 1);
  c.f(L, 'Flags', [e && 'extension header', s && 'sequence number', pn && 'N-PDU number'].filter(Boolean).join(', ') || 'none', o, 1);
  c.f(L, 'Message type', `${type} ${GTP_TYPES[type] ?? ''}`.trim(), o + 1, 1); c.f(L, 'Length', len, o + 2, 2); c.f(L, 'TEID', `${hx(teid, 8)} (${teid})`, o + 4, 4);
  let p = o + 8;
  if (e || s || pn) {
    if (!c.need(p, 4, L)) return;
    c.f(L, 'Sequence number', u16(b, p), p, 2); c.f(L, 'N-PDU number', b[p + 2], p + 2, 1);
    let next = b[p + 3];
    c.f(L, 'Next extension header type', hx(next), p + 3, 1);
    p += 4;
    for (let n = 0; next && n < 8; n++) {
      if (!c.need(p, 4, L)) return;
      const elen = b[p] * 4;
      if (!elen) { c.err('GTP-U: extension header length 0'); return; }
      const name = next === 0x85 ? 'PDU session container' : next === 0x40 ? 'UDP port' : next === 0xc0 ? 'PDCP PDU number' : `type ${hx(next)}`;
      if (next === 0x85 && c.need(p, 3, L)) {
        const pduType = b[p + 1] >> 4;
        c.f(L, 'PDU session container', `${pduType === 0 ? 'DL PDU session information' : pduType === 1 ? 'UL PDU session information' : `PDU type ${pduType}`}, QFI ${b[p + 2] & 0x3f}`, p, elen);
      } else c.f(L, `Extension: ${name}`, `${elen} bytes`, p, elen);
      next = b[p + elen - 1];
      p += elen;
    }
  }
  c.s.info = `GTP-U ${GTP_TYPES[type] ?? type} TEID ${hx(teid, 8)}`;
  c.s.app = 'GTP-U';
  if (type === 255 && p < end) { const nib = b[p] >> 4; if (nib === 4 || nib === 6) ip(c, p, nib as 4 | 6); }
}

/** VXLAN, RFC 7348 5. */
function vxlan(c: Ctx, o: number, end: number) {
  const b = c.b, L = 'VXLAN';
  if (!c.need(o, 8, L)) return;
  c.layer(L);
  const vni = (b[o + 4] << 16) | (b[o + 5] << 8) | b[o + 6];
  c.f(L, 'Flags', hx(b[o]), o, 1, !(b[o] & 8)); c.f(L, 'VNI', vni, o + 4, 3);
  c.s.info = `VXLAN VNI ${vni}`; c.s.app = 'VXLAN';
  if (o + 8 < end) ethernet(c, o + 8, true);
}

function dnsName(b: Uint8Array, o: number, base: number, end: number): { name: string; next: number } {
  const labels: string[] = [];
  let p = o, next = -1;
  for (let jumps = 0; jumps < 20 && p < end; jumps++) {
    const len = b[p];
    if (len === 0) { if (next < 0) next = p + 1; break; }
    if ((len & 0xc0) === 0xc0) { if (next < 0) next = p + 2; p = base + (((len & 0x3f) << 8) | b[p + 1]); continue; }
    labels.push(new TextDecoder().decode(b.subarray(p + 1, p + 1 + len)));
    p += len + 1;
  }
  return { name: labels.join('.') || '.', next: next < 0 ? p : next };
}

/** DNS, RFC 1035 4.1. */
function dns(c: Ctx, o: number, end: number) {
  const b = c.b, L = 'DNS';
  if (!c.need(o, 12, L)) return;
  c.layer(L);
  const id = u16(b, o), fl = u16(b, o + 2), qd = u16(b, o + 4), an = u16(b, o + 6);
  const qr = fl >> 15, rcode = fl & 15;
  c.f(L, 'Transaction ID', hx(id, 4), o, 2); c.f(L, 'Flags', `${qr ? 'response' : 'query'}, opcode ${(fl >> 11) & 15}${fl & 0x400 ? ', AA' : ''}${fl & 0x200 ? ', TC' : ''}${fl & 0x100 ? ', RD' : ''}${fl & 0x80 ? ', RA' : ''}, ${RCODES[rcode] ?? `rcode ${rcode}`}`, o + 2, 2);
  c.f(L, 'Questions', qd, o + 4, 2); c.f(L, 'Answers', an, o + 6, 2); c.f(L, 'Authority', u16(b, o + 8), o + 8, 2); c.f(L, 'Additional', u16(b, o + 10), o + 10, 2);
  let p = o + 12, q = '', qt = '';
  try {
    for (let i = 0; i < qd && p < end; i++) {
      const n = dnsName(b, p, o, end);
      qt = DNS_TYPES[u16(b, n.next)] ?? String(u16(b, n.next));
      if (!q) q = n.name;
      c.f(L, 'Question', `${n.name} ${qt}`, p, n.next + 4 - p);
      p = n.next + 4;
    }
    const answers: string[] = [];
    for (let i = 0; i < an && p + 10 <= end; i++) {
      const n = dnsName(b, p, o, end);
      const type = u16(b, n.next), ttl = u32(b, n.next + 4), rdlen = u16(b, n.next + 8), rd = n.next + 10;
      let val = `${rdlen} bytes`;
      if (type === 1 && rdlen === 4) val = ipv4Str(b, rd);
      else if (type === 28 && rdlen === 16) val = ipv6Str(b, rd);
      else if (type === 5 || type === 2 || type === 12) val = dnsName(b, rd, o, end).name;
      else if (type === 15) val = `${u16(b, rd)} ${dnsName(b, rd + 2, o, end).name}`;
      answers.push(val);
      c.f(L, 'Answer', `${n.name} ${DNS_TYPES[type] ?? type} TTL ${ttl} ${val}`, p, rd + rdlen - p);
      p = rd + rdlen;
    }
    c.s.info = qr ? `Response ${qt} ${q}${rcode ? ` ${RCODES[rcode] ?? rcode}` : ''}${answers.length ? ` → ${answers.slice(0, 3).join(', ')}` : ''}` : `Query ${qt} ${q}`;
  } catch { c.err('DNS: malformed'); }
  c.s.app = 'DNS';
}

const METHOD = /^(GET|POST|PUT|DELETE|HEAD|OPTIONS|PATCH|CONNECT|TRACE) \S+ HTTP\/1\.[01]/;
function appData(c: Ctx, o: number, end: number, sp: number, dp: number) {
  const b = c.b;
  const head = new TextDecoder('latin1').decode(b.subarray(o, Math.min(end, o + 512)));
  if (METHOD.test(head) || /^HTTP\/1\.[01] \d{3}/.test(head)) {
    const lines = head.split('\r\n');
    c.layer('HTTP');
    c.f('HTTP', 'Start line', lines[0], o, lines[0].length);
    const host = lines.find((l) => /^host:/i.test(l));
    if (host) c.f('HTTP', 'Host', host.slice(5).trim(), o, 0);
    c.s.info = `${lines[0]}${host ? ` (${host.slice(5).trim()})` : ''}`;
    return;
  }
  // TLS record (RFC 8446 5.1): content type 22 = handshake, 1 = ClientHello.
  if (b[o] === 0x16 && b[o + 1] === 3 && end - o > 9) {
    c.layer('TLS');
    const hs = b[o + 5];
    c.f('TLS', 'Record', `handshake, version ${b[o + 1]}.${b[o + 2]}, length ${u16(b, o + 3)}`, o, 5);
    if (hs === 1) {
      const sni = clientHelloSni(b, o + 5, end);
      c.f('TLS', 'Handshake', `ClientHello${sni ? `, server name ${sni}` : ''}`, o + 5, 4);
      c.s.info = `TLS ClientHello${sni ? ` SNI=${sni}` : ''}`;
    } else if (hs === 2) { c.f('TLS', 'Handshake', 'ServerHello', o + 5, 4); c.s.info = 'TLS ServerHello'; }
    return;
  }
  if (b[o] === 0x17 && b[o + 1] === 3) { c.layer('TLS'); c.s.info = `TLS application data, ${c.s.info.replace(/^.*len=/, 'len=')}`; return; }
  const name = PORTS[dp] ?? PORTS[sp];
  if (name) c.s.app = name;
}

function clientHelloSni(b: Uint8Array, o: number, end: number): string | undefined {
  try {
    let p = o + 4 + 2 + 32; // handshake header, client version, random
    p += 1 + b[p]; // session id
    p += 2 + u16(b, p); // cipher suites
    p += 1 + b[p]; // compression methods
    const extEnd = Math.min(end, p + 2 + u16(b, p));
    p += 2;
    while (p + 4 <= extEnd) {
      const type = u16(b, p), len = u16(b, p + 2);
      if (type === 0) { const nl = u16(b, p + 7); return new TextDecoder().decode(b.subarray(p + 9, p + 9 + nl)); }
      p += 4 + len;
    }
  } catch { /* truncated */ }
  return undefined;
}
