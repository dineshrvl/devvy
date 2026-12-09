/** MAC address helpers (IEEE 802 48-bit addresses), shared by the MAC tools and EUI-64. */

const FORMS = [
  /^([0-9a-f]{2}):([0-9a-f]{2}):([0-9a-f]{2}):([0-9a-f]{2}):([0-9a-f]{2}):([0-9a-f]{2})$/i,
  /^([0-9a-f]{2})-([0-9a-f]{2})-([0-9a-f]{2})-([0-9a-f]{2})-([0-9a-f]{2})-([0-9a-f]{2})$/i,
  /^([0-9a-f]{4})\.([0-9a-f]{4})\.([0-9a-f]{4})$/i,
  /^([0-9a-f]{12})$/i,
];

/** 00:1A:2B:3C:4D:5E, 00-1A-2B-3C-4D-5E, 001a.2b3c.4d5e or 001A2B3C4D5E. Single-digit groups (0:1a:2b:...) are padded. */
export function parseMac(s: string): bigint {
  let t = s.trim();
  if (/^([0-9a-f]{1,2}:){5}[0-9a-f]{1,2}$/i.test(t) || /^([0-9a-f]{1,2}-){5}[0-9a-f]{1,2}$/i.test(t)) {
    t = t.split(/[:-]/).map((g) => g.padStart(2, '0')).join(t.includes(':') ? ':' : '-');
  }
  const m = FORMS.map((re) => t.match(re)).find(Boolean);
  if (!m) throw new Error(`"${s.trim()}" is not a MAC address. Use 00:1A:2B:3C:4D:5E, 00-1A-2B-3C-4D-5E, 001a.2b3c.4d5e or 001A2B3C4D5E.`);
  return BigInt(`0x${m.slice(1).join('')}`);
}

/** Modified EUI-64 interface identifier (RFC 4291 Appendix A): FFFE inserted after the OUI, universal/local bit inverted. */
export function eui64(mac: bigint): bigint {
  const oui = mac >> 24n, nic = mac & 0xffffffn;
  return ((oui << 40n) | (0xfffen << 24n) | nic) ^ (0x02n << 56n);
}
/** The MAC address a modified EUI-64 interface identifier was made from, or null when it has no FF:FE in the middle. */
export function macFromEui64(iid: bigint): bigint | null {
  if (((iid >> 24n) & 0xffffn) !== 0xfffen) return null;
  const x = iid ^ (0x02n << 56n);
  return ((x >> 40n) << 24n) | (x & 0xffffffn);
}

export type MacStyle = 'colon' | 'hyphen' | 'dot' | 'bare';
export function macText(m: bigint, style: MacStyle = 'colon', upper = false): string {
  const h = m.toString(16).padStart(12, '0');
  const s = style === 'dot' ? h.match(/.{4}/g)!.join('.') : style === 'bare' ? h : h.match(/.{2}/g)!.join(style === 'hyphen' ? '-' : ':');
  return upper ? s.toUpperCase() : s;
}

export interface MacInfo { mac: bigint; multicast: boolean; local: boolean; broadcast: boolean; oui: string; kind: string }
/** What the two flag bits of the first byte say (IEEE Std 802-2014, 8.2), plus well-known reserved blocks. */
export function macInfo(mac: bigint): MacInfo {
  const first = Number(mac >> 40n);
  const multicast = (first & 1) === 1, local = (first & 2) === 2, broadcast = mac === 0xffffffffffffn;
  let kind = broadcast ? 'Broadcast' : multicast ? 'Multicast' : 'Unicast';
  if ((mac >> 24n) === 0x01005en) kind = (mac & 0x800000n) ? 'Multicast (IANA block, reserved half)' : 'IPv4 multicast (RFC 1112: 01:00:5e + low 23 bits of the group)';
  else if ((mac >> 32n) === 0x3333n) kind = 'IPv6 multicast (RFC 2464: 33:33 + low 32 bits of the group)';
  else if ((mac >> 8n) === 0x0180c20000n) kind = 'IEEE 802.1 reserved group (STP, LACP, LLDP and others; not forwarded by bridges)';
  else if ((mac >> 8n) === 0x00005e0001n) kind = 'VRRP virtual router, IPv4 (RFC 5798)';
  else if ((mac >> 8n) === 0x00005e0002n) kind = 'VRRP virtual router, IPv6 (RFC 5798)';
  else if (mac === 0n) kind = 'All zeros (not a real address)';
  return { mac, multicast, local, broadcast, oui: macText(mac, 'hyphen', true).slice(0, 8), kind };
}
