/** Network diagnostics from this computer (network-diagnostics.ts), through the local engine (backend/studio/net_routes.py). */
import { Idle, type KvRow, type Output, type RunContext } from '~/core/types';
import { runPing, runTraceroute } from './_resultsRun';

/** Same rules as the engine (net_routes.check_host): an IP address, or a host name made of RFC 1123 labels. Checked here too for a clear message. */
const LABEL = /^(?!-)[A-Za-z0-9_-]{1,63}(?<!-)$/;
export function cleanHost(raw: unknown, what = 'a host name or IP address'): string {
  let h = String(raw ?? '').trim();
  if (!h) throw new Idle(`Enter ${what}`);
  h = h.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/\/.*$/, '');
  if (/^\[.*\]$/.test(h)) h = h.slice(1, -1);
  if (/^[0-9a-f:.]+$/i.test(h) && h.includes(':')) return h;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return h;
  const name = h.replace(/\.$/, '');
  if (name.length > 253 || !name.split('.').every((p) => LABEL.test(p))) throw new Error(`"${String(raw).slice(0, 80)}" is not a host name or IP address.`);
  return name;
}

interface RunResult { command: string; stdout: string; stderr: string; exitCode: number | null; timedOut: boolean; durationMs: number }

const raw = (r: RunResult): Output => ({ kind: 'code', value: [`$ ${r.command}`, r.stdout.trimEnd(), r.stderr.trim() ? `\n${r.stderr.trim()}` : '', r.timedOut ? '\n(stopped: took too long)' : ''].filter(Boolean).join('\n') });

export async function runPingHost(ctx: RunContext): Promise<Output> {
  const host = cleanHost(ctx.opt.host);
  const r = await ctx.api.json<RunResult>('POST', '/studio/net/ping', { host, count: Math.round(Number(ctx.opt.count) || 4), family: String(ctx.opt.family ?? 'any') }, ctx.signal);
  let parsed: Output | null = null;
  try { parsed = runPing({ ...ctx, input: { src: r.stdout } }); } catch { parsed = null; }
  return { kind: 'multi', parts: [...(parsed ? [{ title: 'Result', output: parsed }] : []), { title: 'Output', output: raw(r) }] };
}

export async function runTraceHost(ctx: RunContext): Promise<Output> {
  const host = cleanHost(ctx.opt.host);
  const r = await ctx.api.json<RunResult>('POST', '/studio/net/traceroute', { host, maxHops: Math.round(Number(ctx.opt.maxHops) || 30), family: String(ctx.opt.family ?? 'any') }, ctx.signal);
  let parsed: Output | null = null;
  try { parsed = runTraceroute({ ...ctx, input: { src: r.stdout } }); } catch { parsed = null; }
  return { kind: 'multi', parts: [...(parsed ? [{ title: 'Result', output: parsed }] : []), { title: 'Output', output: raw(r) }] };
}

interface DnsAnswer { name: string; type: string; ttl: number | null; value: string }
export async function runDns(ctx: RunContext): Promise<Output> {
  const type = String(ctx.opt.type ?? 'A');
  const nameRaw = String(ctx.opt.name ?? '').trim();
  if (!nameRaw) throw new Idle('Enter a name to look up');
  const name = type === 'PTR' && /^[0-9a-f:.]+$/i.test(nameRaw) ? nameRaw : cleanHost(nameRaw, 'a name');
  const server = String(ctx.opt.server ?? '').trim();
  if (server && !/^[0-9a-f:.]+$/i.test(server)) throw new Error('The DNS server must be an IP address, such as 9.9.9.9.');
  const r = await ctx.api.json<{ name: string; type: string; server: string; answers: DnsAnswer[]; error?: string; canonicalName?: string; durationMs: number }>(
    'POST', '/studio/net/dns', { name, type, server: server || null }, ctx.signal);
  const info: KvRow[] = [
    { label: 'Query', value: `${r.name} ${r.type}` },
    { label: 'Server', value: r.server },
    { label: 'Time', value: `${r.durationMs} ms` },
    ...(r.canonicalName ? [{ label: 'Canonical name', value: r.canonicalName }] : []),
    ...(r.error ? [{ label: 'Result', value: r.error }] : []),
  ];
  return { kind: 'multi', parts: [
    ...(r.answers.length ? [{ title: 'Answers', output: { kind: 'table' as const, filename: 'dns.csv', columns: ['Name', 'Type', 'TTL', 'Value'], rows: r.answers.map((a) => [a.name, a.type, a.ttl ?? '', a.value]) } }] : []),
    { title: 'Query', output: { kind: 'kv', rows: info } },
  ] };
}

export async function runTcp(ctx: RunContext): Promise<Output> {
  const host = cleanHost(ctx.opt.host);
  const port = Math.round(Number(ctx.opt.port));
  if (!(port >= 1 && port <= 65535)) throw new Error('A port is 1 to 65535.');
  const r = await ctx.api.json<{ open: boolean; address?: string; connectMs?: number; dnsMs?: number; error?: string; tried?: { address: string; error: string }[] }>(
    'POST', '/studio/net/tcp', { host, port, timeout: Math.min(30, Math.max(0.5, Number(ctx.opt.timeout) || 5)) }, ctx.signal);
  const rows: KvRow[] = [
    { label: `${host} port ${port}`, value: r.open ? 'Open' : 'Not reachable', hint: r.open ? `Connected to ${r.address}` : r.error },
    ...(r.connectMs !== undefined ? [{ label: 'TCP connect time', value: `${r.connectMs} ms`, hint: 'About one round trip (SYN to SYN-ACK)' }] : []),
    ...(r.dnsMs !== undefined ? [{ label: 'Name lookup', value: `${r.dnsMs} ms` }] : []),
    ...(r.tried ?? []).map((t) => ({ label: `Tried ${t.address}`, value: t.error })),
  ];
  return { kind: 'kv', hero: true, rows };
}

interface Cert { subject: string; issuer: string; serial: string; notBefore: string; notAfter: string; daysLeft: number; names: string[]; key: string; signature: string; sha256: string; selfSigned: boolean }
export async function runTls(ctx: RunContext): Promise<Output> {
  const host = cleanHost(ctx.opt.host);
  const port = Math.round(Number(ctx.opt.port) || 443);
  const sni = String(ctx.opt.sni ?? '').trim();
  const r = await ctx.api.json<{ error?: string; verified?: boolean; verifyError?: string | null; protocol?: string; cipher?: string; alpn?: string | null; address?: string; connectMs?: number; handshakeMs?: number; certificate?: Cert; chain?: Cert[] }>(
    'POST', '/studio/net/tls', { host, port, sni: sni ? cleanHost(sni, 'a server name') : null }, ctx.signal);
  if (r.error && !r.certificate) throw new Error(`${host}:${port}: ${r.error}${r.verifyError ? ` (certificate: ${r.verifyError})` : ''}`);
  const c = r.certificate!;
  const rows: KvRow[] = [
    { label: 'Trusted', value: r.verified ? 'Yes' : 'No', hint: r.verified ? 'Valid chain to a trusted root, name matches' : r.verifyError ?? undefined },
    { label: 'Expires', value: c.notAfter.slice(0, 10), hint: c.daysLeft < 0 ? `Expired ${-c.daysLeft} days ago` : `${c.daysLeft} days left` },
    { label: 'Subject', value: c.subject },
    { label: 'Issuer', value: c.issuer, hint: c.selfSigned ? 'Self-signed' : undefined },
    { label: 'Names', value: c.names.join(', ') || '(none: no subject alternative names)' },
    { label: 'Valid from', value: c.notBefore.slice(0, 19).replace('T', ' ') },
    { label: 'Key, signature', value: `${c.key}, ${c.signature}` },
    { label: 'Serial', value: c.serial },
    { label: 'SHA-256 fingerprint', value: c.sha256 },
    { label: 'Protocol, cipher', value: `${r.protocol}, ${r.cipher}${r.alpn ? `, ALPN ${r.alpn}` : ''}` },
    { label: 'Connected to', value: `${r.address}: TCP ${r.connectMs} ms, TLS handshake ${r.handshakeMs} ms` },
  ];
  const parts: { title: string; output: Output }[] = [{ title: 'Certificate', output: { kind: 'kv', hero: true, rows } }];
  if (r.chain?.length) parts.push({ title: 'Chain sent by the server', output: { kind: 'table', columns: ['Subject', 'Issuer', 'Expires', 'Key'], rows: r.chain.map((x) => [x.subject, x.issuer, x.notAfter.slice(0, 10), x.key]) } });
  return { kind: 'multi', parts };
}

export async function runInterfaces(ctx: RunContext): Promise<Output> {
  const r = await ctx.api.json<{ interfaces: { name: string; up: boolean | null; mtu: number | null; speedMbps: number | null; mac: string | null; addresses: string[] }[] }>('GET', '/studio/net/interfaces', undefined, ctx.signal);
  return { kind: 'table', filename: 'interfaces.csv', columns: ['Interface', 'State', 'MTU', 'Speed (Mbit/s)', 'MAC', 'Addresses'],
    rows: r.interfaces.map((i) => [i.name, i.up === null ? '' : i.up ? 'up' : 'down', i.mtu ?? '', i.speedMbps ?? '', i.mac ?? '', i.addresses.join(', ')]) };
}
