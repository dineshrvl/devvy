/** The extension host's transports against local servers: the self-host script for the speed test, and a tiny HTTP server for timing. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import * as http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { phasesOf, summarize } from '../../studio/src/tools/network/_curlTiming';
import { measureSpeed, SELF_HOST_NODE } from '../../studio/src/tools/network/_speed';
import { curlRunArgs, curlVersion, timeWithCurl, timeWithNode } from '../src/httpTiming';
import { nodeTransport } from '../src/speedNode';
import { urlAt } from '../src/urlAt';

vi.mock('vscode', () => ({}));
process.env.NO_PROXY = process.env.no_proxy = '127.0.0.1,localhost';

describe('the URL under the cursor', () => {
  it('finds the URL the cursor is in, else the first on the line, without trailing punctuation', () => {
    const line = 'see https://a.example/x, then (http://b.example:8080/y?z=1).';
    expect(urlAt(line, 10)).toBe('https://a.example/x');
    expect(urlAt(line, 40)).toBe('http://b.example:8080/y?z=1');
    expect(urlAt(line, 0)).toBe('https://a.example/x');
    expect(urlAt('fetch("https://api.example/v1")', 12)).toBe('https://api.example/v1');
    expect(urlAt('no links here', 3)).toBeUndefined();
  });

  it('shows the last result in the status bar', async () => {
    const { statusText } = await import('../src/extension');
    expect(statusText({ downloadMbps: 245.4, uploadMbps: 38.21, idle: { median: 12.4 } as never })).toBe('$(dashboard) ↓ 245 ↑ 38.2 Mbit/s · 12 ms');
    expect(statusText({ downloadMbps: 5, uploadMbps: NaN, idle: { median: NaN } as never })).toBe('$(dashboard) ↓ 5.00 Mbit/s');
  });
});

describe('HTTP timing', () => {
  let srv: http.Server, base = '';
  beforeAll(async () => {
    srv = http.createServer((q, s) => {
      if (q.url === '/redirect') { s.writeHead(302, { location: '/ok' }); s.end(); return; }
      setTimeout(() => { s.writeHead(200, { 'content-type': 'text/plain' }); s.end('x'.repeat(10_000)); }, 20);
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  });
  afterAll(() => { srv.close(); });

  it('times with Node: curl\'s variables, phases that add up, redirects followed', async () => {
    const r = await timeWithNode(`${base}/ok`, { follow: true, timeoutSeconds: 5 });
    expect(r).toMatchObject({ http_code: 200, http_version: '1.1', remote_ip: '127.0.0.1', size_download: 10_000, num_redirects: 0, exitcode: 0 });
    const p = phasesOf(r);
    expect(p.wait).toBeGreaterThanOrEqual(15);
    expect(p.dns + p.connect + p.tls + p.request + p.wait + p.transfer).toBeCloseTo(p.total, 1);
    const red = await timeWithNode(`${base}/redirect`, { follow: true, timeoutSeconds: 5 });
    expect(red).toMatchObject({ http_code: 200, num_redirects: 1, url_effective: `${base}/ok` });
    expect(Number(red.time_redirect)).toBeGreaterThan(0);
    const bad = await timeWithNode('http://127.0.0.1:1/', { follow: true, timeoutSeconds: 2 });
    expect(bad).toMatchObject({ http_code: 0, exitcode: 1 });
    expect(summarize([r, r, bad])[0]).toMatchObject({ failed: 0 });
  });

  it('times with the system curl, without a shell, and reads its output', async () => {
    const args = curlRunArgs('https://example.com', { follow: true, timeoutSeconds: 10 });
    expect(args[0]).toBe('-q');
    expect(args.slice(-2)).toEqual(['--url', 'https://example.com']);
    expect(() => curlRunArgs('file:///etc/passwd', { follow: true, timeoutSeconds: 10 })).toThrow();
    if (!(await curlVersion())) return;
    const r = await timeWithCurl(`${base}/redirect`, { follow: true, timeoutSeconds: 10 });
    expect(r).toMatchObject({ http_code: 200, num_redirects: 1, size_download: 10_000, exitcode: 0, url: `${base}/redirect` });
    expect(phasesOf(r).total).toBeGreaterThan(15);
  });
});

describe('speed test against the self-host script', () => {
  let child: ChildProcess;
  beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'netperf-'));
    // The script from the screen, on a free port.
    writeFileSync(join(dir, 'speed-server.js'), SELF_HOST_NODE.replace('.listen(8080)', '.listen(18080, "127.0.0.1", () => console.log("up"))'));
    child = spawn(process.execPath, [join(dir, 'speed-server.js')], { stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise<void>((r) => child.stdout!.once('data', () => r()));
  });
  afterAll(() => { child.kill(); });

  it('downloads, uploads and measures latency over Node\'s HTTP client', async () => {
    const t = nodeTransport({ label: 'local', down: 'http://127.0.0.1:18080/down?bytes={bytes}', up: 'http://127.0.0.1:18080/up' });
    try {
      const phases: string[] = [];
      const r = await measureSpeed(t, { durationMs: 1500, streams: 3, pings: 5, sampleMs: 50 }, (p) => { if (phases[phases.length - 1] !== p.phase) phases.push(p.phase); }, new AbortController().signal, 'local');
      expect(phases).toEqual(['latency', 'download', 'upload', 'done']);
      expect(r.downloadMbps).toBeGreaterThan(10);
      expect(r.uploadMbps).toBeGreaterThan(10);
      expect(r.bytesDown).toBeGreaterThan(1e6);
      expect(r.idle.n).toBe(5);
      expect(r.idle.lost).toBe(0);
      // A local server: a generous bound, because CI machines are busy building other things at the same time.
      expect(r.idle.median).toBeLessThan(1000);
    } finally { t.close(); }
  });
});
