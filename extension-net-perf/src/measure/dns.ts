/**
 * DNS lookup timing: the system resolver (getaddrinfo, with whatever caching the OS does), the system's
 * DNS servers queried directly, any DNS server over UDP, and DNS-over-HTTPS resolvers (RFC 8484).
 * Each is asked several times; the statistics show how fast and how steady it is.
 */
import * as dns from 'node:dns';
import * as http from 'node:http';
import * as https from 'node:https';
import { performance } from 'node:perf_hooks';
import { fullStats, sleep, type FullStats } from './stats';

export const DEFAULT_DOH = ['https://cloudflare-dns.com/dns-query', 'https://dns.google/dns-query', 'https://dns.quad9.net/dns-query'];

export interface DnsResult { resolver: string; label: string; stats: FullStats; first: number | null; answers: string[]; error?: string }

/** A DNS query message for name/type (A = 1, AAAA = 28), id 0 as RFC 8484 suggests for caching. */
export function dnsQuery(name: string, type = 1): Buffer {
  const labels = name.replace(/\.$/, '').split('.').filter(Boolean);
  const parts: Buffer[] = [Buffer.from([0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0])];
  for (const l of labels) { const b = Buffer.from(l, 'utf8'); if (b.length > 63) throw new Error('A DNS label is longer than 63 bytes.'); parts.push(Buffer.from([b.length]), b); }
  parts.push(Buffer.from([0, type >> 8, type & 255, 0, 1]));
  return Buffer.concat(parts);
}

/** The A/AAAA addresses (and CNAMEs) in a DNS response, and its response code. */
export function parseDnsResponse(buf: Buffer): { rcode: number; answers: string[] } {
  if (buf.length < 12) throw new Error('A DNS answer that is too short.');
  const rcode = buf[3] & 15, qd = buf.readUInt16BE(4), an = buf.readUInt16BE(6);
  let i = 12;
  const skipName = () => { while (i < buf.length) { const l = buf[i]; if (l === 0) { i++; return; } if ((l & 0xc0) === 0xc0) { i += 2; return; } i += l + 1; } };
  const readName = (p: number, depth = 0): string => {
    const out: string[] = [];
    while (p < buf.length && depth < 20) {
      const l = buf[p];
      if (l === 0) break;
      if ((l & 0xc0) === 0xc0) { out.push(readName(((l & 0x3f) << 8) | buf[p + 1], depth + 1)); break; }
      out.push(buf.subarray(p + 1, p + 1 + l).toString('utf8'));
      p += l + 1;
    }
    return out.filter(Boolean).join('.');
  };
  for (let q = 0; q < qd; q++) { skipName(); i += 4; }
  const answers: string[] = [];
  for (let a = 0; a < an && i < buf.length; a++) {
    skipName();
    const type = buf.readUInt16BE(i), len = buf.readUInt16BE(i + 8);
    const data = buf.subarray(i + 10, i + 10 + len);
    if (type === 1 && len === 4) answers.push([...data].join('.'));
    else if (type === 28 && len === 16) answers.push(Array.from({ length: 8 }, (_x, k) => data.readUInt16BE(k * 2).toString(16)).join(':').replace(/(^|:)0(:0)+(:|$)/, '::'));
    else if (type === 5) answers.push(`CNAME ${readName(i + 10)}`);
    i += 10 + len;
  }
  return { rcode, answers };
}

const RCODES = ['NOERROR', 'FORMERR', 'SERVFAIL', 'NXDOMAIN', 'NOTIMP', 'REFUSED'];

/** One DoH query (GET, application/dns-message) on a kept-alive connection. */
export function dohQuery(url: string, name: string, agent: http.Agent, timeoutMs = 5000, type = 1): Promise<{ ms: number; answers: string[] }> {
  return new Promise((resolve, reject) => {
    const q = dnsQuery(name, type).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const u = new URL(url);
    u.searchParams.set('dns', q);
    const lib = u.protocol === 'https:' ? https : http;
    const t0 = performance.now();
    const req = lib.get(u, { agent, timeout: timeoutMs, headers: { accept: 'application/dns-message', 'user-agent': 'devvy-perf' } }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => {
        const ms = performance.now() - t0;
        if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
        try {
          const r = parseDnsResponse(Buffer.concat(chunks));
          if (r.rcode !== 0) return reject(new Error(RCODES[r.rcode] ?? `rcode ${r.rcode}`));
          resolve({ ms, answers: r.answers });
        } catch (e) { reject(e); }
      });
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('Timed out')));
    req.on('error', reject);
  });
}

export interface DnsOptions { name: string; resolvers: string[]; repeats: number; timeoutMs?: number; gapMs?: number; family?: 4 | 6 }

/** Label a resolver spec: "system", "system-direct", "udp:9.9.9.9", or a DoH URL. */
export function resolverLabel(r: string): string {
  if (r === 'system') return 'System resolver (getaddrinfo, OS cache)';
  if (r === 'system-direct') return `System DNS servers, direct (${dns.getServers().slice(0, 2).join(', ')})`;
  if (r.startsWith('udp:')) return `DNS server ${r.slice(4)} (UDP)`;
  try { return `DoH ${new URL(r).host}`; } catch { return r; }
}

export async function measureDns(o: DnsOptions, signal?: AbortSignal, onProgress?: (done: number, total: number) => void): Promise<DnsResult[]> {
  const out: DnsResult[] = [];
  const total = o.resolvers.length * o.repeats;
  let done = 0;
  const timeout = o.timeoutMs ?? 5000;
  const rtype = o.family === 6 ? 28 : 1;
  for (const r of o.resolvers) {
    const samples: (number | null)[] = [];
    let answers: string[] = [], error: string | undefined, first: number | null = null;
    const agent = new https.Agent({ keepAlive: true, maxSockets: 1 });
    const hagent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    const resolver = new dns.promises.Resolver({ timeout, tries: 1 });
    if (r.startsWith('udp:')) resolver.setServers([r.slice(4)]);
    try {
      // DoH: the first query also opens the connection (TLS); it is shown apart and not in the statistics.
      if (/^https?:/.test(r)) {
        try { const f = await dohQuery(r, o.name, r.startsWith('https') ? agent : hagent, timeout, rtype); first = f.ms; answers = f.answers; } catch (e) { error = (e as Error).message; }
      }
      for (let i = 0; i < o.repeats && !signal?.aborted; i++) {
        try {
          const t0 = performance.now();
          if (r === 'system') { const res = await dns.promises.lookup(o.name, { all: true, family: o.family ?? 0 }); answers = res.map((x) => x.address); samples.push(performance.now() - t0); }
          else if (r === 'system-direct' || r.startsWith('udp:')) { const res = o.family === 6 ? await resolver.resolve6(o.name) : await resolver.resolve4(o.name); answers = res; samples.push(performance.now() - t0); }
          else { const res = await dohQuery(r, o.name, r.startsWith('https') ? agent : hagent, timeout, rtype); answers = res.answers; samples.push(res.ms); }
        } catch (e) { samples.push(null); error = (e as Error).message; }
        onProgress?.(++done, total);
        if (o.gapMs) await sleep(o.gapMs, signal);
      }
    } finally { agent.destroy(); hagent.destroy(); }
    out.push({ resolver: r, label: resolverLabel(r), stats: fullStats(samples), first, answers, error: samples.every((s) => s === null) ? error : undefined });
  }
  return out;
}
