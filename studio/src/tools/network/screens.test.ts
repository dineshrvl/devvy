/** Every mode of the networking screens runs with its sample and default options, and the diagnostics screen talks to the engine as expected. */
import { describe, expect, it, vi } from 'vitest';
import { Idle, type Mode, type Output, type RunContext, type Tool } from '~/core/types';
import { DESKTOP_ONLY, reachOf } from '~/core/reach';
import linkCalculators from './link-calculators';
import networkDiagnostics from './network-diagnostics';
import networkSimulators from './network-simulators';
import packetTools from './packet-tools';
import pcapViewer from './pcap-viewer';
import rfLink from './rf-link';
import testResults from './test-results';
import { writePcap } from './_pcap';
import { cleanHost } from './_diagRun';
import networkCalc from '../devkit/network';

const defaults = (m: Mode) => Object.fromEntries((m.options ?? []).map((o) => [o.id, (o as { default?: unknown }).default]));
const ctxFor = (m: Mode, over: Partial<RunContext> = {}): RunContext => ({
  input: Object.fromEntries((m.inputs ?? []).filter((i) => i.kind === 'code').map((i) => [i.id, (i as { sample?: string }).sample ?? ''])),
  files: {}, opt: defaults(m), api: {} as never, signal: new AbortController().signal, ...over,
});
const text = (o: Output): string => JSON.stringify(o);

const CLIENT: Tool[] = [linkCalculators, rfLink, packetTools, testResults, networkSimulators, networkCalc];

describe('networking screens run with their samples and defaults', () => {
  for (const tool of CLIENT) {
    for (const m of tool.modes ?? []) {
      if (m.runsOn === 'backend') continue;
      it(`${tool.id} / ${m.id}`, async () => {
        const out = await m.run(ctxFor(m));
        expect(out).toBeTruthy();
        expect(text(out)).not.toMatch(/NaN|undefined/);
      });
    }
  }
  it('every run module is loaded lazily (the screen modules do not import them)', async () => {
    for (const t of [linkCalculators, rfLink, packetTools, testResults, networkSimulators, pcapViewer, networkDiagnostics]) {
      for (const m of t.modes ?? []) expect(String(m.run)).toMatch(/import/i); // import() (vite rewrites it in tests)
    }
  });
});

describe('pcap viewer', () => {
  const mode = pcapViewer.modes![0];
  it('is idle without a file', async () => {
    await expect(mode.run(ctxFor(mode))).rejects.toBeInstanceOf(Idle);
  });
  it('shows a capture', async () => {
    const pkt = new Uint8Array(60);
    pkt.set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 0x08, 0x06]); // ARP
    const file = new File([writePcap([{ ts: 1, data: pkt }, { ts: 2, data: pkt }]) as BlobPart], 'arp.pcap');
    const out = await mode.run(ctxFor(mode, { files: { file: [file] } }));
    expect(out.kind).toBe('multi');
    expect(text(out)).toMatch(/ARP/);
  });
});

describe('impairment builder', () => {
  const m = networkSimulators.modes!.find((x) => x.id === 'netem-builder')!;
  const run = (opt: Record<string, unknown>) => m.run(ctxFor(m, { opt: { ...defaults(m), ...opt } }));
  it('writes egress, ingress (ifb) and teardown commands', async () => {
    const out = text(await run({ direction: 'both', match: '198.51.100.0/24', port: 443 }));
    expect(out).toMatch(/tc qdisc replace dev eth0 root handle 1: prio/);
    expect(out).toMatch(/match ip dst 198.51.100.0\/24 match ip dport 443 0xffff/);
    expect(out).toMatch(/action mirred egress redirect dev ifb0/);
    expect(out).toMatch(/match ip src 198.51.100.0\/24/);
    expect(out).toMatch(/tc qdisc del dev eth0 root/);
    expect(out).toMatch(/clumsy/);
  });
  it('refuses interface names and prefixes that could carry shell syntax', async () => {
    await expect(run({ iface: 'eth0; rm -rf /' })).rejects.toThrow(/interface name/);
    await expect(run({ iface: '$(id)' })).rejects.toThrow(/interface name/);
    await expect(run({ match: '10.0.0.0/8 && reboot' })).rejects.toThrow(/IP address or prefix/);
    await expect(run({ iface: '' })).rejects.toBeInstanceOf(Idle);
  });
});

describe('network diagnostics', () => {
  it('is desktop-only and needs the engine', () => {
    expect(DESKTOP_ONLY.has('network-diagnostics')).toBe(true);
    expect(reachOf(networkDiagnostics)).toBe('desktop');
    expect(networkDiagnostics.modes!.every((m) => m.runsOn === 'backend')).toBe(true);
  });
  it('checks host names before calling the engine', () => {
    expect(cleanHost('https://example.com/path')).toBe('example.com');
    expect(cleanHost('[2001:db8::1]')).toBe('2001:db8::1');
    expect(() => cleanHost('-oProxyCommand=x')).toThrow();
    expect(() => cleanHost('a;b')).toThrow();
    expect(() => cleanHost('')).toThrow(Idle);
  });
  const byId = (id: string) => networkDiagnostics.modes!.find((m) => m.id === id)!;
  const withApi = (id: string, answer: unknown, opt: Record<string, unknown> = {}) => {
    const json = vi.fn(async () => answer);
    const m = byId(id);
    return { json, run: () => m.run(ctxFor(m, { api: { json } as never, opt: { ...defaults(m), ...opt } })) };
  };
  it('ping parses the engine\'s output', async () => {
    const { json, run } = withApi('ping-host', { command: 'ping -c 2 example.com', stdout: 'PING example.com (192.0.2.1) 56(84) bytes of data.\n64 bytes from 192.0.2.1: icmp_seq=1 ttl=56 time=10.0 ms\n64 bytes from 192.0.2.1: icmp_seq=2 ttl=56 time=14.0 ms\n\n--- example.com ping statistics ---\n2 packets transmitted, 2 received, 0% packet loss, time 1001ms', stderr: '', exitCode: 0, timedOut: false, durationMs: 1001 });
    const out = text(await run());
    expect(json).toHaveBeenCalledWith('POST', '/studio/net/ping', { host: 'example.com', count: 10, family: 'any' }, expect.anything());
    expect(out).toMatch(/12 ms|12\.0|12</);
  });
  it('DNS, TCP and TLS results are laid out', async () => {
    expect(text(await withApi('dns-lookup', { name: 'example.com', type: 'MX', server: '9.9.9.9', answers: [{ name: 'example.com.', type: 'MX', ttl: 300, value: '10 mail.example.com.' }], durationMs: 12 }).run())).toMatch(/mail\.example\.com/);
    expect(text(await withApi('tcp-port-check', { open: false, dnsMs: 1, tried: [{ address: '192.0.2.1', error: 'Refused' }], error: 'Refused' }).run())).toMatch(/Not reachable/);
    const cert = { subject: 'CN=example.com', issuer: 'CN=Test CA', serial: '1', notBefore: '2026-01-01T00:00:00+00:00', notAfter: '2027-01-01T00:00:00+00:00', daysLeft: 30, names: ['example.com'], key: 'EC secp256r1', signature: 'ecdsa-with-SHA256', sha256: 'AA', selfSigned: false };
    expect(text(await withApi('tls-certificate-check', { verified: true, protocol: 'TLSv1.3', cipher: 'TLS_AES_128_GCM_SHA256', address: '192.0.2.1', connectMs: 10, handshakeMs: 20, certificate: cert, chain: [] }).run())).toMatch(/2027-01-01/);
  });
});
