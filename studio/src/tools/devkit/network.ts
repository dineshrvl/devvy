import { defineTool } from '~/core/types';

/* ---------- IPv4 ---------- */
export function parseIPv4(s: string): number {
  const t = s.trim();
  const m = t.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) throw new Error(`"${t}" is not an IPv4 address. Use four numbers such as 192.168.1.10.`);
  const p = m.slice(1).map(Number);
  if (p.some((x) => x > 255)) throw new Error(`"${t}" is not an IPv4 address: each number must be 0 to 255.`);
  return ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0;
}
export const formatIPv4 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
export const maskOf = (prefix: number) => (prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0);
export function prefixOfMask(mask: number): number {
  const inv = (~mask) >>> 0;
  if ((inv & (inv + 1)) !== 0) throw new Error(`${formatIPv4(mask)} is not a valid subnet mask: its 1 bits must be contiguous.`);
  return 32 - Math.round(Math.log2(inv + 1));
}
/** "10.0.0.5/24", "10.0.0.5 255.255.255.0" or "10.0.0.5" (taken as /32). */
export function parseCidr(s: string, defaultPrefix = 32): { ip: number; prefix: number } {
  const t = s.trim();
  if (!t) throw new Error('Enter an address such as 192.168.1.10/24.');
  const [addr, suffix] = t.split(/[\/\s]+/);
  const ip = parseIPv4(addr);
  if (suffix === undefined || suffix === '') return { ip, prefix: defaultPrefix };
  if (suffix.includes('.')) return { ip, prefix: prefixOfMask(parseIPv4(suffix)) };
  const prefix = Number(suffix);
  if (!/^\d+$/.test(suffix) || prefix > 32) throw new Error(`"/${suffix}" is not a valid prefix. Use a number from 0 to 32.`);
  return { ip, prefix };
}

export function ipClass(ip: number): string {
  const a = ip >>> 24;
  return a < 128 ? 'A' : a < 192 ? 'B' : a < 224 ? 'C' : a < 240 ? 'D (multicast)' : 'E (reserved)';
}
export function ipScope(ip: number): string {
  const within = (cidr: string) => { const c = parseCidr(cidr); return ((ip & maskOf(c.prefix)) >>> 0) === c.ip; };
  if (within('10.0.0.0/8') || within('172.16.0.0/12') || within('192.168.0.0/16')) return 'Private (RFC 1918)';
  if (within('127.0.0.0/8')) return 'Loopback';
  if (within('169.254.0.0/16')) return 'Link-local';
  if (within('100.64.0.0/10')) return 'Shared address space (carrier-grade NAT)';
  if (within('224.0.0.0/4')) return 'Multicast';
  if (within('192.0.2.0/24') || within('198.51.100.0/24') || within('203.0.113.0/24')) return 'Documentation';
  if (within('0.0.0.0/8')) return 'This network';
  if (within('240.0.0.0/4')) return 'Reserved';
  return 'Public';
}

export interface Subnet { network: number; broadcast: number; mask: number; wildcard: number; first: number; last: number; total: number; usable: number; prefix: number }
export function subnet(ip: number, prefix: number): Subnet {
  const mask = maskOf(prefix), network = (ip & mask) >>> 0, wildcard = (~mask) >>> 0, broadcast = (network | wildcard) >>> 0;
  const total = 2 ** (32 - prefix);
  const p2p = prefix >= 31;
  return { network, broadcast, mask, wildcard, prefix, total, usable: prefix === 32 ? 1 : prefix === 31 ? 2 : total - 2,
    first: p2p ? network : network + 1, last: p2p ? broadcast : broadcast - 1 };
}

/** Split a network into equal subnets of a longer prefix. */
export function splitCidr(ip: number, prefix: number, newPrefix: number, limit = 4096): { subnets: Subnet[]; count: number } {
  if (newPrefix < prefix) throw new Error(`The new prefix /${newPrefix} must be at least /${prefix}: subnets cannot be larger than the network.`);
  if (newPrefix > 32) throw new Error('The new prefix cannot be more than /32.');
  const countAll = 2 ** (newPrefix - prefix), size = 2 ** (32 - newPrefix), base = subnet(ip, prefix).network;
  const subnets: Subnet[] = [];
  for (let i = 0; i < Math.min(countAll, limit); i++) subnets.push(subnet(base + i * size, newPrefix));
  return { subnets, count: countAll };
}

/** The smallest list of CIDR blocks that covers exactly start..end. */
export function rangeToCidrs(start: number, end: number): { ip: number; prefix: number }[] {
  if (end < start) throw new Error('The last address must not be lower than the first.');
  const out: { ip: number; prefix: number }[] = [];
  let cur = start;
  while (cur <= end) {
    let size = cur === 0 ? 2 ** 32 : cur & -cur; // largest block aligned at cur
    if (size < 0) size = 2 ** 31;
    while (size > end - cur + 1) size /= 2;
    out.push({ ip: cur, prefix: 32 - Math.round(Math.log2(size)) });
    cur += size;
    if (cur > 0xffffffff) break;
  }
  return out;
}

/** Accept dotted decimal, plain decimal, 0x hex, dotted hex, binary (with or without dots) and octal dotted forms. */
export function parseAnyIPv4(s: string): number {
  const t = s.trim().toLowerCase();
  if (!t) throw new Error('Enter an IPv4 address in any notation.');
  if (/^0x[0-9a-f]{1,8}$/.test(t)) return parseInt(t, 16) >>> 0;
  if (/^[01]{32}$/.test(t)) return parseInt(t, 2) >>> 0;
  if (/^[01]{8}(\.[01]{8}){3}$/.test(t)) return parseInt(t.replace(/\./g, ''), 2) >>> 0;
  if (/^\d+$/.test(t)) { const n = Number(t); if (n > 0xffffffff) throw new Error('The number is larger than the highest IPv4 address (4294967295).'); return n >>> 0; }
  if (/^[0-9a-f]{2}([.:][0-9a-f]{2}){3}$/.test(t) && /[a-f]/.test(t)) return parseInt(t.replace(/[.:]/g, ''), 16) >>> 0;
  const parts = t.split('.');
  if (parts.length === 4 && parts.every((p) => /^(0x[0-9a-f]+|\d+)$/.test(p))) {
    const nums = parts.map((p) => (p.startsWith('0x') ? parseInt(p, 16) : p.length > 1 && p.startsWith('0') && /^[0-7]+$/.test(p) && parts.every((q) => q.startsWith('0')) ? parseInt(p, 8) : parseInt(p, 10)));
    if (nums.some((n) => n > 255)) throw new Error('Each part must be 0 to 255.');
    return ((nums[0] << 24) | (nums[1] << 16) | (nums[2] << 8) | nums[3]) >>> 0;
  }
  const mapped = t.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return parseIPv4(mapped[1]);
  throw new Error(`"${s.trim()}" could not be read as an IPv4 address. Try 192.168.1.10, 3232235786, 0xC0A8010A or 32 binary digits.`);
}

/* ---------- IPv6 ---------- */
const MAX128 = (1n << 128n) - 1n;
export function parseIPv6(s: string): bigint {
  let t = s.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  const bad = () => new Error(`"${s.trim()}" is not a valid IPv6 address.`);
  if (!t) throw new Error('Enter an IPv6 address such as 2001:db8::1/64.');
  const v4 = t.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) { const n = parseIPv4(v4[1]); t = t.slice(0, -v4[1].length) + `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`; }
  const halves = t.split('::');
  if (halves.length > 2) throw bad();
  const head = halves[0] ? halves[0].split(':') : [], tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) throw bad();
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...tail];
  let n = 0n;
  for (const g of groups) { if (!/^[0-9a-f]{1,4}$/.test(g)) throw bad(); n = (n << 16n) | BigInt(parseInt(g, 16)); }
  return n;
}
export function expandIPv6(n: bigint): string {
  return n.toString(16).padStart(32, '0').match(/.{4}/g)!.join(':');
}
/** Shortest form per RFC 5952: lower case, no leading zeros, the longest run of zero groups (2 or more) replaced by "::". */
export function compressIPv6(n: bigint): string {
  const g = expandIPv6(n).split(':').map((x) => x.replace(/^0+(?=.)/, ''));
  let best = -1, bestLen = 0;
  for (let i = 0; i < 8;) {
    if (g[i] !== '0') { i++; continue; }
    let j = i; while (j < 8 && g[j] === '0') j++;
    if (j - i > bestLen && j - i >= 2) { best = i; bestLen = j - i; }
    i = j;
  }
  if (best < 0) return g.join(':');
  return `${g.slice(0, best).join(':')}::${g.slice(best + bestLen).join(':')}`;
}
export function ipv6Scope(n: bigint): string {
  const top = (bits: bigint) => n >> (128n - bits);
  if (n === 0n) return 'Unspecified address';
  if (n === 1n) return 'Loopback';
  if (top(96n) === 0xffffn) return 'IPv4-mapped address';
  if (top(8n) === 0xffn) return 'Multicast';
  if (top(10n) === 0x3fan) return 'Link-local unicast';
  if (top(7n) === 0x7en) return 'Unique local (private)';
  if (top(32n) === 0x20010db8n) return 'Documentation';
  if (top(16n) === 0x2002n) return '6to4';
  if (top(3n) === 1n) return 'Global unicast';
  return 'Reserved';
}
export function ipv6Network(n: bigint, prefix: number) {
  const host = 128n - BigInt(prefix);
  const mask = prefix === 0 ? 0n : (MAX128 >> host) << host;
  const network = n & mask, last = network | (MAX128 ^ mask);
  return { network, last, count: 1n << host, mask };
}
const big = (n: bigint) => (n < 10n ** 15n ? n.toLocaleString('en-US') : `${n.toLocaleString('en-US')}  (about ${Number(n).toExponential(2)})`);

/* ---------- chmod ---------- */
export interface Perm { mode: number; octal: string; symbolic: string }
const RWX = 'rwx';
export function symbolicOf(mode: number): string {
  let s = '';
  for (let i = 8; i >= 0; i--) s += mode & (1 << i) ? RWX[(8 - i) % 3] : '-';
  const a = s.split('');
  if (mode & 0o4000) a[2] = a[2] === 'x' ? 's' : 'S';
  if (mode & 0o2000) a[5] = a[5] === 'x' ? 's' : 'S';
  if (mode & 0o1000) a[8] = a[8] === 'x' ? 't' : 'T';
  return a.join('');
}
/** Read 755, 0644, 4755, rwxr-xr-x, -rw-r--r-- or u=rwx,g=rx,o=r (also a+x style changes applied to `base`). */
export function parseMode(input: string, base = 0): Perm {
  const t = input.trim();
  if (!t) throw new Error('Enter permissions such as 755 or rwxr-xr-x.');
  let mode: number;
  if (/^[0-7]{3,4}$/.test(t)) mode = parseInt(t, 8);
  else if (/^[-dlbcps]?[-rwxsStT]{9}$/.test(t)) {
    const s = t.slice(-9);
    mode = 0;
    for (let i = 0; i < 9; i++) {
      const c = s[i], bit = 1 << (8 - i);
      if (c === '-') continue;
      if (i % 3 === 0 && c !== 'r' || i % 3 === 1 && c !== 'w' || i % 3 === 2 && !'xsStT'.includes(c)) throw new Error(`"${t}" is not a valid permission string: unexpected "${c}" at position ${i + 1}.`);
      if (i % 3 === 2 && 'sStT'.includes(c)) {
        if ((c === 's' || c === 'S') && i === 8 || (c === 't' || c === 'T') && i !== 8) throw new Error(`"${c}" is not allowed at position ${i + 1}.`);
        mode |= i === 2 ? 0o4000 : i === 5 ? 0o2000 : 0o1000;
        if (c === 's' || c === 't') mode |= bit;
      } else mode |= bit;
    }
  } else if (/^[ugoa]*[=+-][rwxXst]*(,[ugoa]*[=+-][rwxXst]*)*$/.test(t)) {
    mode = base;
    for (const clause of t.split(',')) {
      const m = clause.match(/^([ugoa]*)([=+-])([rwxXst]*)$/)!;
      const who = !m[1] || m[1].includes('a') ? 'ugo' : m[1];
      for (const w of who) {
        const shift = w === 'u' ? 6 : w === 'g' ? 3 : 0;
        let bits = 0, special = 0;
        for (const p of m[3]) {
          if (p === 'r') bits |= 4; else if (p === 'w') bits |= 2; else if (p === 'x') bits |= 1;
          else if (p === 'X') { if (mode & 0o111) bits |= 1; }
          else if (p === 's') special |= w === 'u' ? 0o4000 : w === 'g' ? 0o2000 : 0;
          else if (p === 't') special |= 0o1000;
        }
        const set = (bits << shift) | special;
        if (m[2] === '=') mode = (mode & ~((7 << shift) | (w === 'u' ? 0o4000 : w === 'g' ? 0o2000 : 0))) | set;
        else if (m[2] === '+') mode |= set; else mode &= ~set;
      }
    }
  } else throw new Error(`"${t}" is not understood. Use octal (755), a listing (rwxr-xr-x) or symbolic form (u=rwx,g=rx,o=r).`);
  return { mode, octal: (mode > 0o777 ? mode.toString(8).padStart(4, '0') : mode.toString(8).padStart(3, '0')), symbolic: symbolicOf(mode) };
}
const who = (bits: number) => [bits & 4 && 'read', bits & 2 && 'write', bits & 1 && 'execute'].filter(Boolean).join(', ') || 'no access';

const ip4 = (id: string, label: string, def: string) => ({ id, label, kind: 'text' as const, default: def });
const bin = (n: number) => n.toString(2).padStart(32, '0').match(/.{8}/g)!.join('.');
const hex = (n: number) => `0x${n.toString(16).toUpperCase().padStart(8, '0')}`;

export default defineTool({
  id: 'network-calc', name: 'Network Calculators', category: 'developer', icon: 'Network',
  description: 'IPv4 and IPv6 subnets, VLSM plans, CIDR lists (merge, exclude, overlap, lookup), EUI-64, address formats and file permissions.',
  keywords: ['ip', 'cidr', 'subnet', 'netmask', 'vlsm', 'supernet', 'ipv6'],
  modes: [
    { id: 'subnet-calculator', name: 'Subnet',
      help: {
        summary: 'Works out the details of an IPv4 network from an address and a prefix such as 192.168.1.130/26: the network address, subnet mask, broadcast address and the range of addresses that devices can use. The prefix (the number after the slash, also called CIDR notation) says how many leading bits identify the network.',
        example: { input: '192.168.1.130/26', output: 'Network: 192.168.1.128/26\nSubnet mask: 255.255.255.192\nBroadcast: 192.168.1.191\nUsable host range: 192.168.1.129 - 192.168.1.190\nUsable hosts: 62' },
        notes: [
          'An address with no prefix is treated as a /24.',
          'In a normal subnet the first address (network) and the last (broadcast) cannot be given to devices, so usable hosts is the total minus 2. A /31 and a /32 are special cases with no broadcast address.',
          '"Kind" says whether the address is private (such as 10.x or 192.168.x), public, loopback or another reserved range.',
          'IPv4 only. Use the IPv6 mode for IPv6.',
        ],
      },
      keywords: ['netmask', 'broadcast address', 'cidr calculator', 'ip calculator', 'wildcard mask'],
      options: [{ ...ip4('cidr', 'Address and prefix', '192.168.1.130/26'), help: 'Also accepts a mask: 192.168.1.130 255.255.255.192.' }],
      run: ({ opt }) => {
        const { ip, prefix } = parseCidr(String(opt.cidr ?? ''), 24);
        const s = subnet(ip, prefix);
        return { kind: 'kv', hero: true, rows: [
          { label: 'Network', value: `${formatIPv4(s.network)}/${prefix}` },
          { label: 'Subnet mask', value: formatIPv4(s.mask) }, { label: 'Wildcard mask', value: formatIPv4(s.wildcard) },
          { label: 'Broadcast', value: prefix >= 31 ? 'None (point-to-point or single host)' : formatIPv4(s.broadcast) },
          { label: 'Usable host range', value: `${formatIPv4(s.first)} - ${formatIPv4(s.last)}` },
          { label: 'Usable hosts', value: s.usable.toLocaleString('en-US') }, { label: 'Total addresses', value: s.total.toLocaleString('en-US') },
          { label: 'Address', value: formatIPv4(ip), hint: ip === s.network && prefix < 31 ? 'This is the network address' : ip === s.broadcast && prefix < 31 ? 'This is the broadcast address' : 'A host address' },
          { label: 'Kind', value: ipScope(ip) }, { label: 'Class', value: ipClass(ip) },
          { label: 'Mask in binary', value: bin(s.mask) }, { label: 'Address in binary', value: bin(ip) },
          { label: 'Reverse DNS zone', value: `${formatIPv4(ip).split('.').reverse().join('.')}.in-addr.arpa` },
        ] };
      } },
    { id: 'cidr-splitter', name: 'Split CIDR',
      help: {
        summary: 'Divides one IPv4 network into equal smaller subnets and lists each with its range. Use it to plan address space, for example carving a /22 into separate networks for teams or environments.',
        steps: [
          'Enter the network to split, for example 10.0.0.0/22.',
          'Choose how to split: by the new prefix length, by how many subnets you need, or by how many hosts each must hold.',
          'Read the table, or copy the List tab for a plain list of subnets.',
        ],
        example: { input: '10.0.0.0/22 split to new prefix 24', output: '10.0.0.0/24\n10.0.1.0/24\n10.0.2.0/24\n10.0.3.0/24' },
        notes: [
          'Subnet counts are powers of two. Asking for 5 subnets gives 8; asking for 100 hosts gives subnets of 126.',
          'All subnets are the same size. For subnets of different sizes use the VLSM planner.',
          'The table lists at most the first 4,096 subnets. The Summary gives the true total.',
        ],
      },
      keywords: ['subnetting', 'divide network', 'vlsm'],
      options: [ip4('cidr', 'Network', '10.0.0.0/22'),
        { id: 'by', label: 'Split by', kind: 'select', default: 'prefix', help: 'New prefix: you give the size of each subnet. Subnet count or Hosts each: the prefix is worked out for you.', choices: [{ value: 'prefix', label: 'New prefix' }, { value: 'count', label: 'Subnet count' }, { value: 'hosts', label: 'Hosts each' }] },
        { id: 'newPrefix', label: 'New prefix', kind: 'number', default: 24, min: 0, max: 32, step: 1, showIf: (o) => o.by === 'prefix' },
        { id: 'count', label: 'Subnets needed', kind: 'number', default: 4, min: 1, step: 1, showIf: (o) => o.by === 'count' },
        { id: 'hosts', label: 'Hosts needed in each', kind: 'number', default: 100, min: 1, step: 1, showIf: (o) => o.by === 'hosts' }],
      run: ({ opt }) => {
        const { ip, prefix } = parseCidr(String(opt.cidr ?? ''), 24);
        let np: number;
        if (opt.by === 'count') np = prefix + Math.ceil(Math.log2(Math.max(1, Number(opt.count) || 1)));
        else if (opt.by === 'hosts') { const h = Math.max(1, Number(opt.hosts) || 1); np = h === 1 ? 32 : h === 2 ? 31 : 32 - Math.ceil(Math.log2(h + 2)); if (np < prefix) throw new Error(`A /${prefix} network has room for only ${subnet(ip, prefix).usable.toLocaleString()} hosts.`); }
        else np = Math.floor(Number(opt.newPrefix));
        if (!isFinite(np)) throw new Error('Enter a prefix from 0 to 32.');
        if (np > 32) throw new Error(`A /${prefix} network cannot be split into that many subnets.`);
        const r = splitCidr(ip, prefix, np);
        const rows = r.subnets.map((s, i) => [i + 1, `${formatIPv4(s.network)}/${np}`, formatIPv4(s.mask), formatIPv4(s.first), formatIPv4(s.last), np >= 31 ? '' : formatIPv4(s.broadcast), s.usable]);
        return { kind: 'multi', parts: [
          { title: `${r.count.toLocaleString('en-US')} subnets`, output: { kind: 'table', filename: 'subnets.csv', columns: ['#', 'Subnet', 'Mask', 'First host', 'Last host', 'Broadcast', 'Hosts'], rows } },
          { title: 'Summary', output: { kind: 'kv', rows: [
            { label: 'Original network', value: `${formatIPv4(subnet(ip, prefix).network)}/${prefix}` }, { label: 'New prefix', value: `/${np} (${formatIPv4(maskOf(np))})` },
            { label: 'Subnets', value: r.count.toLocaleString('en-US'), hint: r.count > r.subnets.length ? `The table lists the first ${r.subnets.length.toLocaleString('en-US')}.` : undefined },
            { label: 'Usable hosts in each', value: (r.subnets[0]?.usable ?? 0).toLocaleString('en-US') },
          ] } },
          { title: 'List', output: { kind: 'code', value: r.subnets.map((s) => `${formatIPv4(s.network)}/${np}`).join('\n'), filename: 'subnets.txt' } },
        ] };
      } },
    { id: 'ip-range-to-cidr', name: 'Range to CIDR',
      help: {
        summary: 'Turns a range of IPv4 addresses, given as a first and last address, into the shortest list of CIDR blocks that covers exactly that range. Firewalls, cloud security groups and routing tables usually want CIDR blocks, not ranges.',
        example: { input: '192.168.1.10 to 192.168.1.20', output: '192.168.1.10/31\n192.168.1.12/30\n192.168.1.16/30\n192.168.1.20/32' },
        notes: [
          'The blocks cover the range exactly: no address outside it is included, which is why an awkward range needs several blocks.',
          'You can also type the whole range in the first box as 192.168.1.10 - 192.168.1.20.',
          'IPv4 only.',
        ],
      },
      description: 'The shortest list of CIDR blocks that covers a range exactly.', keywords: ['ip range', 'cidr list', 'aggregate', 'firewall rule'],
      options: [ip4('start', 'First address', '192.168.1.10'), ip4('end', 'Last address', '192.168.2.99')],
      run: ({ opt }) => {
        let a = String(opt.start ?? '').trim(), b = String(opt.end ?? '').trim();
        const dash = a.match(/^(\S+)\s*-\s*(\S+)$/);
        if (dash) { a = dash[1]; b = dash[2]; }
        const start = parseIPv4(a), end = parseIPv4(b);
        const blocks = rangeToCidrs(start, end);
        return { kind: 'multi', parts: [
          { title: `${blocks.length} CIDR block${blocks.length === 1 ? '' : 's'}`, output: { kind: 'code', value: blocks.map((c) => `${formatIPv4(c.ip)}/${c.prefix}`).join('\n'), filename: 'cidr.txt' } },
          { title: 'Details', output: { kind: 'table', filename: 'cidr.csv', columns: ['CIDR', 'First', 'Last', 'Addresses'],
            rows: blocks.map((c) => { const s = subnet(c.ip, c.prefix); return [`${formatIPv4(c.ip)}/${c.prefix}`, formatIPv4(s.network), formatIPv4(s.broadcast), s.total]; }) } },
          { title: 'Summary', output: { kind: 'kv', rows: [{ label: 'Range', value: `${formatIPv4(start)} - ${formatIPv4(end)}` }, { label: 'Addresses', value: (end - start + 1).toLocaleString('en-US') }, { label: 'Blocks', value: String(blocks.length) }] } },
        ] };
      } },
    { id: 'ip-converter', name: 'IP formats',
      help: {
        summary: 'Shows one IPv4 address in every notation: the usual dotted form, a single decimal number, hexadecimal, binary and octal, plus its IPv6-mapped form and reverse DNS name. Use it when a database, log or config stores addresses as numbers.',
        example: { input: '192.168.1.10', output: 'Decimal (integer): 3232235786\nIPv4-mapped IPv6: ::ffff:c0a8:010a\nReverse DNS name: 10.1.168.192.in-addr.arpa', note: 'Three of the rows.' },
        notes: [
          'The input can be in any of these notations: dotted, a plain number, 0x hex, or 32 binary digits.',
          'A plain number is always read as a decimal integer, so "10" means 0.0.0.10.',
        ],
      },
      keywords: ['ip to decimal', 'ip to binary', 'ip to hex', 'integer ip', 'ipv4 mapped'],
      options: [{ ...ip4('ip', 'IPv4 address in any notation', '192.168.1.10'), help: 'Dotted, a plain number, 0x hex or 32 binary digits.' }],
      run: ({ opt }) => {
        const n = parseAnyIPv4(String(opt.ip ?? ''));
        const o = [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
        const h = (x: number) => x.toString(16).padStart(2, '0');
        return { kind: 'kv', hero: true, rows: [
          { label: 'Dotted decimal', value: formatIPv4(n) },
          { label: 'Decimal (integer)', value: String(n) },
          { label: 'Hexadecimal', value: hex(n) }, { label: 'Dotted hex', value: o.map((x) => `0x${h(x).toUpperCase()}`).join('.') },
          { label: 'Binary', value: bin(n) }, { label: 'Octal', value: o.map((x) => `0${x.toString(8)}`).join('.') },
          { label: 'IPv4-mapped IPv6', value: `::ffff:${h(o[0])}${h(o[1])}:${h(o[2])}${h(o[3])}`, hint: `Also written ::ffff:${formatIPv4(n)}` },
          { label: '6to4 prefix', value: `2002:${h(o[0])}${h(o[1])}:${h(o[2])}${h(o[3])}::/48` },
          { label: 'Reverse DNS name', value: `${o.slice().reverse().join('.')}.in-addr.arpa` },
          { label: 'Kind', value: ipScope(n) }, { label: 'Class', value: ipClass(n) },
        ] };
      } },
    { id: 'ipv6-calculator', name: 'IPv6',
      help: {
        summary: 'Reads an IPv6 address with a prefix and shows its shortest and full written forms, the network it belongs to, the first and last address, and what kind of address it is.',
        example: { input: '2001:db8:85a3::8a2e:370:7334/64', output: 'Full form: 2001:0db8:85a3:0000:0000:8a2e:0370:7334\nNetwork: 2001:db8:85a3::/64', note: 'Two of the rows.' },
        notes: [
          '"::" stands for one run of zero groups and can appear only once in an address. Shortest form applies that rule; Full form writes all eight groups.',
          'Without a prefix, /64 is used, the standard size of a single IPv6 network.',
          'In a URL an IPv6 address must be wrapped in square brackets, as the "In a URL" row shows.',
        ],
      },
      keywords: ['ipv6 subnet', 'ipv6 expand', 'ipv6 compress', 'ipv6 prefix'],
      options: [{ id: 'addr', label: 'Address and prefix', kind: 'text', default: '2001:db8:85a3::8a2e:370:7334/64', help: 'Without a prefix, /64 is used.' }],
      run: ({ opt }) => {
        const t = String(opt.addr ?? '').trim();
        const [addr, pfx] = t.split('/');
        const prefix = pfx === undefined ? 64 : Number(pfx);
        if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128 || (pfx !== undefined && !/^\d+$/.test(pfx))) throw new Error(`"/${pfx}" is not a valid prefix. Use a number from 0 to 128.`);
        const n = parseIPv6(addr), net = ipv6Network(n, prefix);
        const nibbles = n.toString(16).padStart(32, '0').split('').reverse().join('.');
        return { kind: 'kv', hero: true, rows: [
          { label: 'Shortest form', value: compressIPv6(n) }, { label: 'Full form', value: expandIPv6(n) },
          { label: 'Network', value: `${compressIPv6(net.network)}/${prefix}` },
          { label: 'First address', value: expandIPv6(net.network) }, { label: 'Last address', value: expandIPv6(net.last) },
          { label: 'Addresses', value: big(net.count), hint: `2^${128 - prefix}` },
          ...(prefix <= 64 ? [{ label: '/64 networks inside', value: big(1n << BigInt(64 - prefix)) }] : []),
          { label: 'Prefix mask', value: compressIPv6(net.mask) },
          { label: 'Kind', value: ipv6Scope(n) },
          { label: 'Interface ID', value: compressIPv6(n & ((1n << 64n) - 1n)).replace(/^::/, ''), hint: 'The last 64 bits' },
          { label: 'Reverse DNS name', value: `${nibbles}.ip6.arpa` },
          { label: 'As a number', value: n.toString() },
          { label: 'In a URL', value: `http://[${compressIPv6(n)}]/` },
        ] };
      } },
    { id: 'vlsm-planner', name: 'VLSM planner',
      description: 'Carve one IPv4 network into subnets of different sizes, largest first.',
      help: {
        summary: 'Plans variable-length subnets (VLSM): give a network and the hosts each subnet needs, and it allocates the smallest block that fits each one, largest first, so every block lands on its natural boundary and no space is wasted between them.',
        steps: ['Enter the network to divide, for example 10.10.0.0/22.', 'List one subnet per line: a name and the number of hosts it needs.', 'Read the plan; the Free space tab lists what is left as prefixes.'],
        example: { input: '192.168.10.0/24\nLAN-A 100\nLAN-B 50\nLAN-C 20\nWAN-1 2', output: 'LAN-A 192.168.10.0/25\nLAN-B 192.168.10.128/26\nLAN-C 192.168.10.192/27\nWAN-1 192.168.10.224/31' },
        notes: [
          'Each block holds the hosts plus the network and broadcast addresses (RFC 950), rounded up to a power of two: 100 hosts need a /25 (126 usable).',
          'A subnet of 2 hosts gets a /31 point-to-point block (RFC 3021) unless you turn that off; it then gets a /30.',
          'Sorting largest first is the standard VLSM method: with power-of-two sizes it never leaves gaps that a later, larger block would need.',
          'IPv4 only. IPv6 subnets are normally /64 each; use Split CIDR.',
        ],
      },
      keywords: ['variable length subnet mask', 'subnet plan', 'address plan', 'ip plan', 'subnetting'],
      inputs: [{ id: 'src', kind: 'code', label: 'Subnets: name and hosts per line', sample: 'Sales 120\nEngineering 60\nGuest Wi-Fi 28\nServers 12\nWAN link 1 2\nWAN link 2 2' }],
      options: [ip4('network', 'Network to divide', '10.20.0.0/24'),
        { id: 'p2p', label: 'Use /31 for 2-host links (RFC 3021)', kind: 'toggle', default: true }],
      run: async (ctx) => (await import('./_cidrRun')).runVlsm(ctx) },
    { id: 'cidr-aggregate', name: 'Merge CIDR list',
      description: 'Merge, de-duplicate and summarise a list of IPv4 and IPv6 prefixes into the fewest prefixes.',
      help: {
        summary: 'Takes a list of prefixes, single addresses and ranges, IPv4 and IPv6 mixed, and returns the shortest list of prefixes that covers exactly the same addresses: duplicates and prefixes inside others are dropped, and neighbours are joined (route summarisation, aggregation). It also gives the single supernet that would cover them all.',
        example: { input: '10.0.0.0/24\n10.0.1.0/24\n10.0.2.0/23\n10.0.1.128/25', output: '10.0.0.0/22' },
        notes: [
          'The result covers exactly the input, never more. The supernet row is the one prefix that covers everything, and says how many extra addresses that would include.',
          'Accepts 10.0.0.0/8, 10.0.0.0 255.0.0.0, a bare address (a /32 or /128), a range 10.0.0.5-10.0.0.9, and several entries per line separated by commas or spaces. # starts a comment.',
          'An entry with host bits set (10.0.0.5/24) is read as its network (10.0.0.0/24) and listed under Notes.',
        ],
      },
      keywords: ['summarize routes', 'route aggregation', 'supernet', 'cidr merge', 'collapse addresses', 'deduplicate prefixes', 'prefix list'],
      inputs: [{ id: 'src', kind: 'code', label: 'Prefixes, addresses or ranges', sample: '10.0.0.0/24\n10.0.1.0/24\n10.0.2.0/23\n10.0.1.128/25\n192.168.5.10\n192.168.5.11\n2001:db8:0:0::/64\n2001:db8:0:1::/64' }],
      run: async (ctx) => (await import('./_cidrRun')).runAggregate({ ...ctx, opt: { ...ctx.opt, op: 'merge' } }) },
    { id: 'cidr-exclude', name: 'Exclude from CIDR list',
      description: 'Take prefixes out of a list and get what is left as prefixes.',
      help: {
        summary: 'Subtracts one list of prefixes from another and returns what remains as the fewest prefixes. Use it to write "everything except" rules: an allowlist minus a few blocks, or a VPN route list that leaves out the local networks.',
        example: { input: '0.0.0.0/0 minus 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16', output: '0.0.0.0/5\n8.0.0.0/7\n11.0.0.0/8\n... (the rest of IPv4 as prefixes)' },
        notes: ['Works for IPv4 and IPv6; each family is handled on its own.', 'The same entry forms as Merge CIDR list are accepted.'],
      },
      keywords: ['cidr subtract', 'allowed ips', 'except', 'route exclusion', 'ip set difference'],
      inputs: [{ id: 'src', kind: 'code', label: 'Start from', sample: '0.0.0.0/0' }, { id: 'exclude', kind: 'code', label: 'Take out', sample: '10.0.0.0/8\n172.16.0.0/12\n192.168.0.0/16' }],
      run: async (ctx) => (await import('./_cidrRun')).runAggregate({ ...ctx, opt: { ...ctx.opt, op: 'exclude' } }) },
    { id: 'cidr-overlap-check', name: 'Overlap check',
      description: 'Find duplicate, nested and overlapping prefixes in a list.',
      help: {
        summary: 'Checks a list of prefixes or ranges (for example the subnets of several sites, VPCs or VPN peers) for conflicts: duplicates, one prefix inside another, and ranges that partly overlap. Each conflicting pair is listed with its line numbers and how many addresses they share.',
        notes: ['Turn on "Also list adjacent prefixes" to see neighbours that could be merged into one prefix.', 'Prefixes cannot partly overlap; ranges can.', 'Stops after 10,000 pairs.'],
      },
      keywords: ['ip conflict', 'subnet conflict', 'duplicate subnet', 'cidr overlap', 'vpc overlap', 'address clash'],
      inputs: [{ id: 'src', kind: 'code', label: 'Prefixes or ranges', sample: '# site subnets\n10.1.0.0/16\n10.1.20.0/24\n10.2.0.0/16\n10.3.0.0/16\n10.2.0.0/16\n192.168.1.0/24\n192.168.1.100-192.168.2.20' }],
      options: [{ id: 'adjacent', label: 'Also list adjacent prefixes', kind: 'toggle' }],
      run: async (ctx) => (await import('./_cidrRun')).runOverlap(ctx) },
    { id: 'cidr-lookup', name: 'Address in prefix list',
      description: 'Which prefix of a list each address falls in, by longest match.',
      help: {
        summary: 'Looks up each address (or range) in a list of prefixes and gives the most specific prefix that contains it, as a router picks a route (longest-prefix match), plus how many prefixes contain it. Use it to check which firewall object, site or route an address belongs to.',
        notes: ['Addresses that no prefix contains are listed on their own tab.', 'IPv4 and IPv6 both work.'],
      },
      keywords: ['ip in subnet', 'contains', 'longest prefix match', 'which subnet', 'ip lookup', 'route lookup'],
      inputs: [{ id: 'src', kind: 'code', label: 'Prefix list', sample: '10.0.0.0/8\n10.20.0.0/16\n10.20.30.0/24\n2001:db8::/32' },
        { id: 'addresses', kind: 'code', label: 'Addresses to look up', sample: '10.20.30.40\n10.20.99.1\n10.99.0.1\n172.16.0.1\n2001:db8:5::1' }],
      run: async (ctx) => (await import('./_cidrRun')).runContains(ctx) },
    { id: 'ipv6-eui64', name: 'EUI-64',
      description: 'IPv6 interface identifier, link-local and SLAAC address from a MAC address, and back.',
      help: {
        summary: 'Builds the modified EUI-64 interface identifier that IPv6 stateless autoconfiguration (SLAAC) makes from a MAC address: FF:FE is inserted in the middle and the universal/local bit is inverted (RFC 4291 Appendix A). Gives the link-local address, the SLAAC address in a /64 and the solicited-node multicast group. Enter an IPv6 address instead to get the MAC back.',
        example: { input: '34-56-78-9A-BC-DE with 2001:db8:1::/64', output: 'Interface identifier: 3656:78ff:fe9a:bcde\nSLAAC address: 2001:db8:1:0:3656:78ff:fe9a:bcde' },
        notes: ['Many systems now use random or stable-private identifiers (RFC 7217, RFC 8981) instead of EUI-64, so an address may not reveal a MAC.'],
      },
      keywords: ['eui64', 'slaac', 'link local', 'interface id', 'mac to ipv6', 'ipv6 to mac', 'solicited node'],
      options: [{ id: 'mac', label: 'MAC address (or an IPv6 address to reverse)', kind: 'text', default: '34-56-78-9A-BC-DE' },
        { id: 'prefix', label: 'IPv6 /64 prefix', kind: 'text', default: '2001:db8:1::/64', help: 'Leave empty for the link-local address only.' }],
      run: async (ctx) => (await import('./_cidrRun')).runEui64(ctx) },
    { id: 'ip-address-list', name: 'Address list',
      description: 'Normalise a list of IPv4 and IPv6 addresses: shortest and full forms, reverse DNS names and kinds.',
      help: {
        summary: 'Reads a list of IPv4 and IPv6 addresses and writes each in its shortest form (RFC 5952 for IPv6), its full form, its reverse DNS (PTR) name and what kind of address it is. Use it to clean up address lists, compare logs that write IPv6 differently, or prepare PTR records.',
        notes: ['A prefix length after an address is ignored here.', 'The List tab gives one column as plain text; choose which with "List gives".'],
      },
      keywords: ['ipv6 compress', 'ipv6 expand', 'reverse dns', 'ptr record', 'in-addr.arpa', 'ip6.arpa', 'normalize ip', 'bulk ip'],
      inputs: [{ id: 'src', kind: 'code', label: 'Addresses, one per line', sample: '192.0.2.10\n2001:0db8:0000:0000:0000:ff00:0042:8329\n2001:db8::1\nfe80::1\n10.1.2.3' }],
      options: [{ id: 'out', label: 'List gives', kind: 'select', default: 'ptr', choices: [{ value: 'ptr', label: 'Reverse DNS names' }, { value: 'short', label: 'Shortest form' }, { value: 'full', label: 'Full form' }] }],
      run: async (ctx) => (await import('./_cidrRun')).runAddressList(ctx) },
    { id: 'chmod-calculator', name: 'chmod',
      help: {
        summary: 'Translates Unix file permissions between the three ways they are written: octal numbers (755), the letters shown by ls -l (rwxr-xr-x) and symbolic form (u=rwx,g=rx,o=rx). It explains who can read, write and run the file, and gives the chmod command to set it.',
        example: { input: '755', output: 'Listing (ls -l): -rwxr-xr-x\nSymbolic: u=rwx,g=rx,o=rx\nCommand: chmod 755 script.sh' },
        notes: [
          'Each octal digit is the sum of read (4), write (2) and execute (1), for the owner, the group and everyone else in that order. 6 is read and write; 7 is everything.',
          'A change such as g+w or o-r needs something to change. It is applied to the "Starting value", which appears when you type one.',
          'Common values: 644 for ordinary files, 755 for programs and folders, 600 for private keys.',
          'A fourth leading digit sets the special bits: setuid (4), setgid (2) and sticky (1).',
          'The command is for you to copy. Nothing is changed on this device.',
        ],
      },
      description: 'Convert file permissions between octal, listing and symbolic form.', keywords: ['file permissions', 'unix permissions', 'octal', 'rwx', '755', '644'],
      options: [
        { id: 'mode', label: 'Permissions', kind: 'text', default: '755', help: 'Octal (755, 4755), a listing (rwxr-xr-x) or symbolic (u=rwx,g=rx,o=r). Changes such as g+w are applied to the starting value.' },
        { id: 'base', label: 'Starting value for + and - changes', kind: 'text', default: '644', showIf: (o) => /[+-]/.test(String(o.mode)) && !/^[-dlbcps]?[-rwxsStT]{9}$/.test(String(o.mode).trim()) },
        { id: 'file', label: 'File name for the command', kind: 'text', default: 'script.sh' },
        { id: 'recursive', label: 'Recursive (-R)', kind: 'toggle', help: 'Adds -R so the command also changes everything inside a folder.' },
      ],
      run: ({ opt }) => {
        const usesBase = /[+-]/.test(String(opt.mode)) && !/^[-dlbcps]?[-rwxsStT]{9}$/.test(String(opt.mode).trim());
        const p = parseMode(String(opt.mode ?? ''), usesBase ? parseMode(String(opt.base || '644')).mode : 0);
        const u = (p.mode >> 6) & 7, g = (p.mode >> 3) & 7, o = p.mode & 7;
        const sym = (b: number) => (b & 4 ? 'r' : '') + (b & 2 ? 'w' : '') + (b & 1 ? 'x' : '');
        const special = [p.mode & 0o4000 && 'setuid', p.mode & 0o2000 && 'setgid', p.mode & 0o1000 && 'sticky'].filter(Boolean).join(', ');
        const f = String(opt.file || 'file'), r = opt.recursive ? '-R ' : '';
        const warn = o & 2 ? 'Anyone on the system can change this file.' : (p.mode & 0o777) === 0o600 || (p.mode & 0o777) === 0o400 ? 'Private to the owner. Right for keys and secrets.' : undefined;
        return { kind: 'kv', hero: true, rows: [
          { label: 'Octal', value: p.octal, hint: warn },
          { label: 'Listing (ls -l)', value: `-${p.symbolic}`, hint: `d${p.symbolic} for a folder` },
          { label: 'Symbolic', value: `u=${sym(u)},g=${sym(g)},o=${sym(o)}` },
          { label: 'Command', value: `chmod ${r}${p.octal} ${f}` },
          { label: 'Command (symbolic)', value: `chmod ${r}u=${sym(u)},g=${sym(g)},o=${sym(o)} ${f}` },
          { label: 'Owner', value: `${u}  ${who(u)}` }, { label: 'Group', value: `${g}  ${who(g)}` }, { label: 'Others', value: `${o}  ${who(o)}` },
          ...(special ? [{ label: 'Special bits', value: special }] : []),
          { label: 'Matching umask', value: ((~p.mode) & 0o777).toString(8).padStart(3, '0'), hint: 'For new folders. Files additionally lose execute.' },
        ] };
      } },
  ],
});
