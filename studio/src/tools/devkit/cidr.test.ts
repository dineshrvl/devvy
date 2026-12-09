import { describe, expect, it } from 'vitest';
import { findEntry } from '~/core/registry';
import { runMode } from '~/core/runner';
import { api } from '~/platform/api';
import type { Output } from '~/core/types';
import {
  cidrsOf, excludeRanges, findOverlaps, fmtCidr, lookup, mergeRanges, parseList, parseRange, ptrName, rangeToCidrs, supernet, vlsm,
} from './_cidrRun';
import { eui64, macFromEui64, parseMac } from '../network/_mac';
import { compressIPv6 } from './network';

const list = (s: string) => cidrsOf(mergeRanges(parseList(s))).map(fmtCidr);
const run = async (slug: string, input: Record<string, string>, opt: Record<string, unknown> = {}) => {
  const mode = findEntry(slug)!.mode!;
  const r = await runMode(mode, { input, opt, files: {} }, [], api, new AbortController().signal);
  if (r.error) throw new Error(r.error);
  return r.output!;
};
const part = (o: Output, i: number) => (o.kind === 'multi' ? o.parts[i].output : o);

describe('CIDR lists', () => {
  it('merges neighbours and drops nested prefixes (route summarisation)', () => {
    expect(list('10.0.0.0/24\n10.0.1.0/24\n10.0.2.0/23\n10.0.1.128/25')).toEqual(['10.0.0.0/22']);
    expect(list('192.168.5.10, 192.168.5.11 192.168.5.12')).toEqual(['192.168.5.10/31', '192.168.5.12/32']);
    expect(list('2001:db8::/64\n2001:db8:0:1::/64')).toEqual(['2001:db8::/63']);
  });
  it('reads masks, ranges, comments and host bits', () => {
    expect(list('10.0.0.0 255.255.255.0  # office')).toEqual(['10.0.0.0/24']);
    expect(list('192.168.1.10-192.168.1.20')).toEqual(['192.168.1.10/31', '192.168.1.12/30', '192.168.1.16/30', '192.168.1.20/32']);
    expect(parseRange('10.0.0.5/24').note).toMatch(/10\.0\.0\.0\/24/);
    expect(() => parseRange('10.0.0.0/33')).toThrow(/longer than 32/);
    expect(() => parseRange('10.0.0.1-2001:db8::1')).toThrow(/mixes/);
  });
  it('range to prefixes matches the classic 0.0.0.0 - 255.255.255.255 and IPv6 cases', () => {
    expect(rangeToCidrs(4, 0n, 0xffffffffn).map(fmtCidr)).toEqual(['0.0.0.0/0']);
    expect(rangeToCidrs(6, 1n, 2n).map(fmtCidr)).toEqual(['::1/128', '::2/128']);
  });
  it('excludes RFC 1918 space from 0.0.0.0/0 (the well-known "public IPv4" list)', () => {
    const out = cidrsOf(excludeRanges(parseList('0.0.0.0/0'), parseList('10.0.0.0/8\n172.16.0.0/12\n192.168.0.0/16'))).map(fmtCidr);
    expect(out.slice(0, 4)).toEqual(['0.0.0.0/5', '8.0.0.0/7', '11.0.0.0/8', '12.0.0.0/6']);
    expect(out).toContain('172.0.0.0/12');
    expect(out).toContain('172.32.0.0/11');
    expect(out).toContain('192.169.0.0/16');
    expect(out).not.toContain('10.0.0.0/8');
    // Sizes add up: 2^32 minus the three private blocks.
    const total = excludeRanges(parseList('0.0.0.0/0'), parseList('10.0.0.0/8\n172.16.0.0/12\n192.168.0.0/16')).reduce((n, r) => n + r.hi - r.lo + 1n, 0n);
    expect(total).toBe(2n ** 32n - 2n ** 24n - 2n ** 20n - 2n ** 16n);
  });
  it('finds the supernet', () => {
    expect(fmtCidr(supernet(4, parseList('10.1.0.0/24\n10.1.3.0/24'))!)).toBe('10.1.0.0/22');
    expect(fmtCidr(supernet(6, parseList('2001:db8::/48\n2001:db8:ff::/48'))!)).toBe('2001:db8::/40');
  });
  it('reports duplicates, nesting and partial range overlaps with line numbers', () => {
    const { pairs } = findOverlaps(parseList('10.1.0.0/16\n10.1.20.0/24\n10.2.0.0/16\n10.2.0.0/16\n192.168.1.0/24\n192.168.1.100-192.168.2.20'));
    const k = pairs.map((p) => `${p.a.line}-${p.b.line}:${p.kind}`);
    expect(k).toEqual(expect.arrayContaining(['1-2:contains', '3-4:duplicate', '5-6:overlaps']));
    expect(pairs.find((p) => p.kind === 'overlaps')!.shared).toBe(156n);
    expect(findOverlaps(parseList('10.0.0.0/25\n10.0.0.128/25'), true).pairs[0].kind).toBe('adjacent');
  });
  it('longest-prefix match', () => {
    const r = lookup(parseList('10.20.30.40\n10.99.0.1\n172.16.0.1'), parseList('10.0.0.0/8\n10.20.0.0/16\n10.20.30.0/24'));
    expect(r.map((x) => x.best?.text ?? null)).toEqual(['10.20.30.0/24', '10.0.0.0/8', null]);
    expect(r[0].all).toHaveLength(3);
  });
});

describe('VLSM', () => {
  it('allocates largest first on natural boundaries (192.168.10.0/24 worked example)', () => {
    const { allocs, free } = vlsm(0xc0a80a00, 24, [{ name: 'B', hosts: 50 }, { name: 'A', hosts: 100 }, { name: 'C', hosts: 20 }, { name: 'W', hosts: 2 }]);
    expect(allocs.map((a) => `${a.name} ${a.net.toString(16)}/${a.prefix}`)).toEqual(['A c0a80a00/25', 'B c0a80a80/26', 'C c0a80ac0/27', 'W c0a80ae0/31']);
    expect(free.map(fmtCidr)).toEqual(['192.168.10.226/31', '192.168.10.228/30', '192.168.10.232/29', '192.168.10.240/28']);
    expect(vlsm(0xc0a80a00, 24, [{ name: 'W', hosts: 2 }], false).allocs[0].prefix).toBe(30);
  });
  it('says when the plan does not fit', () => {
    expect(() => vlsm(0x0a000000, 24, [{ name: 'A', hosts: 200 }, { name: 'B', hosts: 100 }])).toThrow(/do not fit/);
  });
  it('runs as a mode with its sample', async () => {
    const o = await run('vlsm-planner', { src: findEntry('vlsm-planner')!.mode!.inputs![0].kind === 'code' ? 'Sales 120\nWAN 2' : '' }, { network: '10.20.0.0/24' });
    const t = part(o, 0);
    expect(t.kind === 'table' && t.rows.map((r) => r[2])).toEqual(['10.20.0.0/25', '10.20.0.128/31']);
  });
});

describe('EUI-64 and address lists', () => {
  it('RFC 4291 Appendix A: FFFE in the middle and the universal/local bit inverted', () => {
    const iid = eui64(parseMac('34-56-78-9A-BC-DE'));
    expect(iid.toString(16)).toBe('365678fffe9abcde');
    expect(macFromEui64(iid)).toBe(parseMac('34:56:78:9a:bc:de'));
    expect(macFromEui64(0x1234567890abcdefn)).toBeNull();
  });
  it('gives link-local, SLAAC and solicited-node addresses', async () => {
    const o = await run('ipv6-eui64', {}, { mac: '00:1a:2b:3c:4d:5e', prefix: '2001:db8:1::/64' });
    expect(o.kind === 'kv' && Object.fromEntries(o.rows.map((r) => [r.label, r.value]))).toMatchObject({
      'Link-local address': 'fe80::21a:2bff:fe3c:4d5e', 'SLAAC address': '2001:db8:1:0:21a:2bff:fe3c:4d5e', 'Solicited-node multicast': 'ff02::1:ff3c:4d5e',
    });
    const back = await run('ipv6-eui64', {}, { mac: 'fe80::21a:2bff:fe3c:4d5e' });
    expect(back.kind === 'kv' && back.rows[0].value).toBe('00:1a:2b:3c:4d:5e');
  });
  it('reverse DNS names (RFC 1035 3.5, RFC 3596 2.5)', () => {
    expect(ptrName(4, 0xc0000280n)).toBe('128.2.0.192.in-addr.arpa');
    expect(ptrName(6, 0x20010db8000000000000000000000567n)).toBe('7.6.5.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.8.b.d.0.1.0.0.2.ip6.arpa');
  });
  it('RFC 5952 shortest form in bulk', async () => {
    const o = await run('ip-address-list', { src: '2001:0db8:0000:0000:0000:ff00:0042:8329\n2001:db8:0:0:1:0:0:1\nnot-an-ip' }, { out: 'short' });
    const l = part(o, 1);
    expect(l.kind === 'code' && l.value.split('\n')).toEqual(['2001:db8::ff00:42:8329', '2001:db8::1:0:0:1', '# invalid: not-an-ip']);
    expect(compressIPv6(0x20010db8000000010000000000000001n)).toBe('2001:db8:0:1::1');
  });
});
