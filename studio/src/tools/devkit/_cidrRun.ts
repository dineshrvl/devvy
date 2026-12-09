/**
 * CIDR list tools, VLSM, EUI-64 and address lists for the Network Calculators screen (network.ts).
 * Loaded on first use (docs/perf/tool-load.md). IPv4 and IPv6 are handled alike as bigint ranges.
 */
import { Idle, type Output, type RunContext } from '~/core/types';
import { eui64, macFromEui64, macText, parseMac } from '../network/_mac';
import { compressIPv6, expandIPv6, formatIPv4, ipScope, ipv6Scope, parseIPv4, parseIPv6, prefixOfMask } from './network';

export type Family = 4 | 6;
export interface Range { v: Family; lo: bigint; hi: bigint; /** The line as written. */ text: string; line: number; note?: string }
export interface Cidr { v: Family; net: bigint; prefix: number }

const BITS = (v: Family) => (v === 4 ? 32 : 128);
const ONES = (bits: number) => (1n << BigInt(bits)) - 1n;

export function fmtAddr(v: Family, n: bigint): string { return v === 4 ? formatIPv4(Number(n)) : compressIPv6(n); }
export const fmtCidr = (c: Cidr) => `${fmtAddr(c.v, c.net)}/${c.prefix}`;

function parseAddr(s: string): { v: Family; n: bigint } {
  const t = s.trim();
  if (t.includes(':')) return { v: 6, n: parseIPv6(t) };
  return { v: 4, n: BigInt(parseIPv4(t)) };
}

const isMask = (t: string) => { try { prefixOfMask(parseIPv4(t)); return /^(255|0)\./.test(t); } catch { return false; } };

/** Lines that are empty or comments (#, //, ;) are skipped, as is a comment after an entry. A line may hold several entries separated by commas or spaces. */
export function cleanLines(src: string): { text: string; line: number }[] {
  const out: { text: string; line: number }[] = [];
  src.split(/\r?\n/).forEach((raw, i) => {
    const t = raw.replace(/(^|\s)(#|\/\/|;).*$/, '').trim();
    if (!t) return;
    const line = i + 1;
    if (/^[0-9a-fA-F:.]+\s*-\s*[0-9a-fA-F:.]+$/.test(t)) { out.push({ text: t, line }); return; }
    const m = t.match(/^(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+)$/);
    if (m && isMask(m[2])) { out.push({ text: t, line }); return; }
    for (const text of t.split(/[,\s]+/)) if (text) out.push({ text, line });
  });
  return out;
}

/** "10.0.0.0/8", "10.0.0.0 255.0.0.0", "2001:db8::/32", "10.0.0.1" (a host), "10.0.0.1-10.0.0.9" (a range). */
export function parseRange(text: string, line = 0): Range {
  const t = text.trim();
  const dash = t.match(/^([0-9a-fA-F:.]+)\s*-\s*([0-9a-fA-F:.]+)$/);
  if (dash) {
    const a = parseAddr(dash[1]), b = parseAddr(dash[2]);
    if (a.v !== b.v) throw new Error(`Line ${line}: "${t}" mixes IPv4 and IPv6.`);
    if (b.n < a.n) throw new Error(`Line ${line}: in "${t}" the last address is lower than the first.`);
    return { v: a.v, lo: a.n, hi: b.n, text: t, line };
  }
  const m = t.match(/^(\S+?)(?:\s*\/\s*(\S+)|\s+(\d+\.\d+\.\d+\.\d+))?$/);
  if (!m) throw new Error(`Line ${line}: "${t}" is not an address, prefix or range.`);
  const a = parseAddr(m[1]);
  const bits = BITS(a.v);
  let prefix = bits;
  const suffix = m[2] ?? m[3];
  if (suffix !== undefined) {
    if (/^\d+$/.test(suffix)) prefix = Number(suffix);
    else if (a.v === 4 && /^\d+\.\d+\.\d+\.\d+$/.test(suffix)) prefix = prefixOfMask(parseIPv4(suffix));
    else throw new Error(`Line ${line}: "/${suffix}" is not a prefix length.`);
    if (prefix > bits) throw new Error(`Line ${line}: /${prefix} is longer than ${bits} bits.`);
  }
  const host = BigInt(bits - prefix);
  const lo = (a.n >> host) << host, hi = lo | ONES(Number(host));
  return { v: a.v, lo, hi, text: t, line, note: lo !== a.n ? `Host bits set: read as ${fmtAddr(a.v, lo)}/${prefix}` : undefined };
}

export function parseList(src: string): Range[] {
  return cleanLines(src).map((l) => parseRange(l.text, l.line));
}

/** The smallest list of prefixes that covers lo..hi exactly. */
export function rangeToCidrs(v: Family, lo: bigint, hi: bigint): Cidr[] {
  const bits = BITS(v);
  const out: Cidr[] = [];
  let cur = lo;
  while (cur <= hi) {
    // Largest block aligned at cur that does not run past hi.
    let size = 0;
    while (size < bits && ((cur >> BigInt(size)) & 1n) === 0n && cur + (1n << BigInt(size + 1)) - 1n <= hi) size++;
    out.push({ v, net: cur, prefix: bits - size });
    cur += 1n << BigInt(size);
  }
  return out;
}

/** Union of ranges per family, sorted: IPv4 first. */
export function mergeRanges(list: Range[]): Range[] {
  const out: Range[] = [];
  for (const v of [4, 6] as Family[]) {
    const r = list.filter((x) => x.v === v).sort((a, b) => (a.lo < b.lo ? -1 : a.lo > b.lo ? 1 : 0));
    let cur: Range | null = null;
    for (const x of r) {
      if (cur && x.lo <= cur.hi + 1n) { if (x.hi > cur.hi) cur.hi = x.hi; }
      else { if (cur) out.push(cur); cur = { ...x }; }
    }
    if (cur) out.push(cur);
  }
  return out;
}

/** `base` minus `remove`. */
export function excludeRanges(base: Range[], remove: Range[]): Range[] {
  const rm = mergeRanges(remove);
  const out: Range[] = [];
  for (const b of mergeRanges(base)) {
    let pieces: Range[] = [b];
    for (const r of rm) {
      if (r.v !== b.v) continue;
      pieces = pieces.flatMap((p) => {
        if (r.hi < p.lo || r.lo > p.hi) return [p];
        const keep: Range[] = [];
        if (r.lo > p.lo) keep.push({ ...p, hi: r.lo - 1n });
        if (r.hi < p.hi) keep.push({ ...p, lo: r.hi + 1n });
        return keep;
      });
    }
    out.push(...pieces);
  }
  return out;
}

export const cidrsOf = (ranges: Range[]): Cidr[] => ranges.flatMap((r) => rangeToCidrs(r.v, r.lo, r.hi));

/** The smallest single prefix that holds every range of one family. */
export function supernet(v: Family, ranges: Range[]): Cidr | null {
  const r = ranges.filter((x) => x.v === v);
  if (!r.length) return null;
  let lo = r[0].lo, hi = r[0].hi;
  for (const x of r) { if (x.lo < lo) lo = x.lo; if (x.hi > hi) hi = x.hi; }
  const bits = BITS(v);
  let prefix = bits;
  while (prefix > 0 && (lo >> BigInt(bits - prefix)) !== (hi >> BigInt(bits - prefix))) prefix--;
  const host = BigInt(bits - prefix);
  return { v, net: (lo >> host) << host, prefix };
}

const size = (r: { lo: bigint; hi: bigint }) => r.hi - r.lo + 1n;
const label = (r: Range) => r.text;

export interface Overlap { a: Range; b: Range; kind: 'duplicate' | 'contains' | 'inside' | 'overlaps' | 'adjacent'; shared: bigint }

/** Every pair of entries that share addresses (and, if asked, pairs that touch and could be merged). */
export function findOverlaps(list: Range[], adjacent = false, limit = 10_000): { pairs: Overlap[]; truncated: boolean } {
  const sorted = [...list].sort((a, b) => a.v - b.v || (a.lo < b.lo ? -1 : a.lo > b.lo ? 1 : (a.hi > b.hi ? -1 : a.hi < b.hi ? 1 : 0)));
  const pairs: Overlap[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j];
      if (b.v !== a.v || b.lo > a.hi + (adjacent ? 1n : 0n)) break;
      if (b.lo === a.hi + 1n) { pairs.push({ a, b, kind: 'adjacent', shared: 0n }); continue; }
      const lo = b.lo > a.lo ? b.lo : a.lo, hi = b.hi < a.hi ? b.hi : a.hi;
      const kind = a.lo === b.lo && a.hi === b.hi ? 'duplicate' : a.lo <= b.lo && a.hi >= b.hi ? 'contains' : b.lo <= a.lo && b.hi >= a.hi ? 'inside' : 'overlaps';
      pairs.push({ a, b, kind, shared: hi - lo + 1n });
      if (pairs.length >= limit) return { pairs, truncated: true };
    }
  }
  return { pairs, truncated: false };
}

/** Longest-prefix match of each address against a prefix list (as a router would). */
export function lookup(addresses: Range[], prefixes: Range[]): { addr: Range; best?: Range; all: Range[] }[] {
  return addresses.map((addr) => {
    const all = prefixes.filter((p) => p.v === addr.v && p.lo <= addr.lo && p.hi >= addr.hi);
    all.sort((x, y) => (size(x) < size(y) ? -1 : size(x) > size(y) ? 1 : 0));
    return { addr, best: all[0], all };
  });
}

const count = (n: bigint) => n.toLocaleString('en-US');

function listInput(ctx: RunContext, id = 'src'): Range[] {
  const s = ctx.input[id] ?? '';
  if (!s.trim()) throw new Idle();
  return parseList(s);
}

function noteRows(list: Range[]): (string | number)[][] {
  return list.filter((r) => r.note).map((r) => [r.line, r.text, r.note!]);
}

export function runAggregate(ctx: RunContext): Output {
  const list = listInput(ctx);
  const mode = String(ctx.opt.op ?? 'merge');
  let result: Range[];
  if (mode === 'exclude') {
    if (!(ctx.input.exclude ?? '').trim()) throw new Idle('Add the prefixes to take out');
    const ex = (ctx.input.exclude ?? '').trim() ? parseList(ctx.input.exclude) : [];
    result = excludeRanges(list, ex);
  } else result = mergeRanges(list);
  const cidrs = cidrsOf(result);
  const before = mergeRanges(list).reduce((n, r) => n + size(r), 0n), after = result.reduce((n, r) => n + size(r), 0n);
  const parts: { title: string; output: Output }[] = [
    { title: `${cidrs.length} prefix${cidrs.length === 1 ? '' : 'es'}`, output: { kind: 'code', value: cidrs.map(fmtCidr).join('\n'), filename: 'prefixes.txt' } },
    { title: 'Ranges', output: { kind: 'table', filename: 'ranges.csv', columns: ['Family', 'First', 'Last', 'Addresses'],
      rows: result.map((r) => [`IPv${r.v}`, fmtAddr(r.v, r.lo), fmtAddr(r.v, r.hi), count(size(r))]) } },
  ];
  const sn4 = supernet(4, result), sn6 = supernet(6, result);
  parts.push({ title: 'Summary', output: { kind: 'kv', rows: [
    { label: 'Entries read', value: String(list.length) },
    { label: 'Prefixes out', value: String(cidrs.length) },
    { label: 'Addresses in input (no double counting)', value: count(before) },
    ...(mode === 'exclude' ? [{ label: 'Addresses left after excluding', value: count(after) }] : []),
    ...(sn4 ? [{ label: 'IPv4 supernet (one prefix covering all)', value: fmtCidr(sn4), hint: `${count(size({ lo: sn4.net, hi: sn4.net | ONES(32 - sn4.prefix) }) - result.filter((r) => r.v === 4).reduce((n, r) => n + size(r), 0n))} addresses in it that are not in the list` }] : []),
    ...(sn6 ? [{ label: 'IPv6 supernet (one prefix covering all)', value: fmtCidr(sn6) }] : []),
  ] } });
  const notes = noteRows(list);
  if (notes.length) parts.push({ title: 'Notes', output: { kind: 'table', columns: ['Line', 'Entry', 'Note'], rows: notes } });
  return { kind: 'multi', parts };
}

export function runOverlap(ctx: RunContext): Output {
  const list = listInput(ctx);
  const { pairs, truncated } = findOverlaps(list, !!ctx.opt.adjacent);
  const words: Record<Overlap['kind'], string> = { duplicate: 'Duplicate', contains: 'First contains second', inside: 'First is inside second', overlaps: 'Partial overlap', adjacent: 'Adjacent (can be merged)' };
  const rows = pairs.map((p) => [p.a.line, label(p.a), p.b.line, label(p.b), words[p.kind], count(p.shared)]);
  const conflicts = pairs.filter((p) => p.kind !== 'adjacent').length;
  return { kind: 'multi', parts: [
    { title: conflicts ? `${conflicts} conflict${conflicts === 1 ? '' : 's'}` : 'No overlaps', output: rows.length
      ? { kind: 'table', filename: 'overlaps.csv', columns: ['Line', 'Entry', 'Line', 'Entry', 'Relation', 'Shared addresses'], rows }
      : { kind: 'kv', rows: [{ label: 'Result', value: `None of the ${list.length} entries overlap.` }] } },
    { title: 'Summary', output: { kind: 'kv', rows: [
      { label: 'Entries', value: String(list.length) },
      { label: 'Overlapping pairs', value: String(conflicts), hint: truncated ? 'Stopped after 10,000 pairs.' : undefined },
      { label: 'Duplicates', value: String(pairs.filter((p) => p.kind === 'duplicate').length) },
      { label: 'Merged, the list would be', value: `${cidrsOf(mergeRanges(list)).length} prefixes` },
    ] } },
  ] };
}

export function runContains(ctx: RunContext): Output {
  const prefixes = listInput(ctx, 'src');
  const addrSrc = ctx.input.addresses ?? '';
  if (!addrSrc.trim()) throw new Idle('Add addresses to look up');
  const addrs = parseList(addrSrc);
  const res = lookup(addrs, prefixes);
  const hit = res.filter((r) => r.best).length;
  return { kind: 'multi', parts: [
    { title: `${hit} of ${res.length} matched`, output: { kind: 'table', filename: 'lookup.csv', columns: ['Address or range', 'Longest match', 'Line', 'Matches'],
      rows: res.map((r) => [r.addr.text, r.best ? r.best.text : 'No match', r.best ? r.best.line : '', r.all.length]) } },
    { title: 'Not matched', output: { kind: 'code', value: res.filter((r) => !r.best).map((r) => r.addr.text).join('\n') || '(every address matched)', filename: 'not-matched.txt' } },
  ] };
}

/* ---------- VLSM ---------- */
export interface VlsmNeed { name: string; hosts: number }
export interface VlsmAlloc extends VlsmNeed { net: number; prefix: number; usable: number }

/** Largest first, each block the smallest power of two that holds hosts + network + broadcast (RFC 950). */
export function vlsm(base: number, basePrefix: number, needs: VlsmNeed[], p2p31 = true): { allocs: VlsmAlloc[]; free: Cidr[]; end: number } {
  const blockPrefix = (h: number) => {
    if (h <= 0) throw new Error('Each subnet needs at least 1 host.');
    if (h === 1) return 32;
    if (h === 2 && p2p31) return 31;
    return 32 - Math.ceil(Math.log2(h + 2));
  };
  const sorted = needs.map((n, i) => ({ ...n, i, prefix: blockPrefix(n.hosts) })).sort((a, b) => a.prefix - b.prefix || a.i - b.i);
  const start = ((base >>> 0) & (basePrefix === 0 ? 0 : (0xffffffff << (32 - basePrefix)) >>> 0)) >>> 0;
  const limit = start + 2 ** (32 - basePrefix);
  let cur = start;
  const allocs: VlsmAlloc[] = [];
  for (const n of sorted) {
    if (n.prefix < basePrefix) throw new Error(`"${n.name}" needs a /${n.prefix}, larger than the whole /${basePrefix}.`);
    const sz = 2 ** (32 - n.prefix);
    if (cur + sz > limit) {
      const used = cur - start;
      throw new Error(`The subnets do not fit in /${basePrefix}: "${n.name}" (a /${n.prefix}) is past the end. ${used.toLocaleString('en-US')} of ${(2 ** (32 - basePrefix)).toLocaleString('en-US')} addresses were already allocated. Use a shorter prefix or fewer hosts.`);
    }
    allocs.push({ name: n.name, hosts: n.hosts, net: cur, prefix: n.prefix, usable: n.prefix === 32 ? 1 : n.prefix === 31 ? 2 : sz - 2 });
    cur += sz;
  }
  const free = cur < limit ? rangeToCidrs(4, BigInt(cur), BigInt(limit - 1)) : [];
  return { allocs, free, end: cur };
}

export function parseNeeds(src: string): VlsmNeed[] {
  const out: VlsmNeed[] = [];
  src.split(/\r?\n/).forEach((l, i) => {
    const t = l.replace(/#.*$/, '').trim();
    if (!t) return;
    const m = t.match(/^(.*?)[\s,:;=]+(\d+)$/) ?? t.match(/^()(\d+)$/);
    if (!m) throw new Error(`Line ${i + 1}: write a name and a host count, such as "Sales 50".`);
    out.push({ name: m[1].trim() || `Subnet ${out.length + 1}`, hosts: Number(m[2]) });
  });
  return out;
}

export function runVlsm(ctx: RunContext): Output {
  const src = ctx.input.src ?? '';
  if (!src.trim()) throw new Idle();
  const r = parseRange(String(ctx.opt.network ?? ''), 0);
  if (r.v !== 4) throw new Error('The VLSM planner works on IPv4. IPv6 subnets are normally /64 each: use Split CIDR.');
  const bin = size(r).toString(2);
  if (!/^10*$/.test(bin)) throw new Error('Give the network as a prefix, such as 10.0.0.0/22.');
  const basePrefix = 32 - (bin.length - 1);
  const needs = parseNeeds(src);
  const { allocs, free, end } = vlsm(Number(r.lo), basePrefix, needs, ctx.opt.p2p !== false);
  const total = 2 ** (32 - basePrefix);
  return { kind: 'multi', parts: [
    { title: 'Plan', output: { kind: 'table', filename: 'vlsm.csv', columns: ['Name', 'Hosts needed', 'Subnet', 'Mask', 'First host', 'Last host', 'Broadcast', 'Usable', 'Spare'],
      rows: allocs.map((a) => {
        const sz = 2 ** (32 - a.prefix), last = a.net + sz - 1, p2p = a.prefix >= 31;
        return [a.name, a.hosts, `${formatIPv4(a.net)}/${a.prefix}`, formatIPv4(a.prefix === 0 ? 0 : (0xffffffff << (32 - a.prefix)) >>> 0),
          formatIPv4(p2p ? a.net : a.net + 1), formatIPv4(p2p ? last : last - 1), p2p ? '' : formatIPv4(last), a.usable, a.usable - a.hosts];
      }) } },
    { title: 'Free space', output: { kind: 'code', value: free.map(fmtCidr).join('\n') || '(none left)', filename: 'free.txt' } },
    { title: 'Summary', output: { kind: 'kv', rows: [
      { label: 'Network', value: `${formatIPv4(Number(r.lo))}/${basePrefix}` },
      { label: 'Subnets', value: String(allocs.length) },
      { label: 'Addresses allocated', value: `${(end - Number(r.lo)).toLocaleString('en-US')} of ${total.toLocaleString('en-US')} (${(100 * (end - Number(r.lo)) / total).toFixed(1)} %)` },
      { label: 'Hosts requested', value: needs.reduce((n, x) => n + x.hosts, 0).toLocaleString('en-US') },
      { label: 'Usable addresses allocated', value: allocs.reduce((n, x) => n + x.usable, 0).toLocaleString('en-US') },
    ] } },
  ] };
}

/* ---------- EUI-64 ---------- */
export function runEui64(ctx: RunContext): Output {
  const raw = String(ctx.opt.mac ?? '').trim();
  if (!raw) throw new Idle('Enter a MAC address or an IPv6 address');
  if (raw.includes('::') || (raw.includes(':') && raw.replace(/[^:]/g, '').length !== 5)) {
    const n = parseIPv6(raw.split('/')[0]);
    const mac = macFromEui64(n & ONES(64));
    if (mac === null) return { kind: 'kv', rows: [{ label: 'MAC address', value: 'Not EUI-64', hint: 'The interface identifier has no FF:FE in the middle: it is random (RFC 7217 or RFC 8981 privacy address) or set by hand.' }] };
    return { kind: 'kv', hero: true, rows: [{ label: 'MAC address', value: macText(mac) }, { label: 'Interface identifier', value: compressIPv6(n & ONES(64)).replace(/^::/, '') }] };
  }
  const mac = parseMac(raw);
  const iid = eui64(mac);
  const pfx = String(ctx.opt.prefix ?? '2001:db8::/64').trim();
  const p = pfx ? parseRange(pfx) : null;
  if (p && p.v !== 6) throw new Error('The prefix must be an IPv6 prefix such as 2001:db8:1:2::/64.');
  if (p && size(p) !== 1n << 64n) throw new Error('SLAAC addresses need a /64 prefix.');
  const ll = (0xfe80n << 112n) | iid;
  const g = p ? p.lo | iid : null;
  const solicited = 0xff0200000000000000000001ff000000n | ((g ?? ll) & 0xffffffn);
  return { kind: 'kv', hero: true, rows: [
    { label: 'Interface identifier (modified EUI-64)', value: expandIPv6(iid).split(':').slice(4).join(':') },
    { label: 'Link-local address', value: compressIPv6(ll) },
    ...(g !== null ? [{ label: 'SLAAC address', value: compressIPv6(g), hint: `In ${fmtCidr({ v: 6, net: p!.lo, prefix: 64 })}` }] : []),
    { label: 'Solicited-node multicast', value: compressIPv6(solicited), hint: 'ff02::1:ff + the last 24 bits (RFC 4291 2.7.1)' },
    { label: 'MAC address', value: macText(mac), hint: (mac >> 41n) & 1n ? 'Locally administered: the universal/local bit is set in the MAC, so it is 0 in the IID.' : 'Universally administered: the universal/local bit is 0 in the MAC, so it is 1 in the IID.' },
    { label: 'Reverse DNS name of link-local', value: `${ll.toString(16).padStart(32, '0').split('').reverse().join('.')}.ip6.arpa` },
  ] };
}

/* ---------- Address lists ---------- */
export function ptrName(v: Family, n: bigint): string {
  if (v === 4) return `${formatIPv4(Number(n)).split('.').reverse().join('.')}.in-addr.arpa`;
  return `${n.toString(16).padStart(32, '0').split('').reverse().join('.')}.ip6.arpa`;
}

export function runAddressList(ctx: RunContext): Output {
  const lines = cleanLines(ctx.input.src ?? '');
  if (!lines.length) throw new Idle();
  const rows: (string | number)[][] = [];
  const errs: string[] = [];
  for (const l of lines) {
    try {
      const a = parseAddr(l.text.split('/')[0]);
      rows.push([l.line, l.text, `IPv${a.v}`, fmtAddr(a.v, a.n), a.v === 4 ? fmtAddr(4, a.n) : expandIPv6(a.n), ptrName(a.v, a.n), a.v === 4 ? ipScope(Number(a.n)) : ipv6Scope(a.n)]);
    } catch (e) { errs.push(`Line ${l.line}: ${(e as Error).message}`); rows.push([l.line, l.text, 'Invalid', '', '', '', '']); }
  }
  const field = String(ctx.opt.out ?? 'ptr');
  const col = field === 'short' ? 3 : field === 'full' ? 4 : 5;
  return { kind: 'multi', parts: [
    { title: 'Addresses', output: { kind: 'table', filename: 'addresses.csv', columns: ['Line', 'Input', 'Family', 'Shortest form', 'Full form', 'Reverse DNS name', 'Kind'], rows } },
    { title: 'List', output: { kind: 'code', value: rows.map((r) => r[col] || `# invalid: ${r[1]}`).join('\n'), filename: 'addresses.txt' } },
    ...(errs.length ? [{ title: `${errs.length} invalid`, output: { kind: 'code' as const, value: errs.join('\n') } }] : []),
  ] };
}
