/**
 * HTTP timing from the extension host: the system curl when it is there (curl's own numbers, read with
 * the app's parser), else Node's HTTP client timed phase by phase. Both give curl's write-out variables,
 * so the statistics, jitter and waterfall are the same code (studio/src/tools/network/_curlTiming.ts).
 */
import { execFile } from 'node:child_process';
import * as http from 'node:http';
import * as https from 'node:https';
import * as os from 'node:os';
import { performance } from 'node:perf_hooks';
import { checkUrl, curlArgs, parseCurlOutput, type CurlRun } from '../../studio/src/tools/network/_curlTiming';

export interface TimingOptions { follow: boolean; timeoutSeconds: number; method?: 'GET' | 'HEAD' }

const NULL_DEVICE = os.platform() === 'win32' ? 'NUL' : '/dev/null';

/** The installed curl's version, or null when there is none. */
export function curlVersion(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('curl', ['--version'], { timeout: 5000, windowsHide: true }, (err, stdout) => {
      if (err) return resolve(null);
      resolve(String(stdout).split(/\s+/)[1] ?? 'unknown');
    });
  });
}

/** curl's arguments for one run: the app's (-q first, -w template), only http(s), the URL last via --url. No shell. */
export function curlRunArgs(url: string, o: TimingOptions): string[] {
  return [...curlArgs({ format: 'lines', follow: o.follow, method: o.method, maxTime: o.timeoutSeconds }, NULL_DEVICE), '--proto', '=http,https', '--proto-redir', '=http,https', '--url', checkUrl(url)];
}

export function timeWithCurl(url: string, o: TimingOptions, signal?: AbortSignal): Promise<CurlRun> {
  return new Promise((resolve) => {
    execFile('curl', curlRunArgs(url, o), { timeout: (o.timeoutSeconds + 5) * 1000, windowsHide: true, maxBuffer: 1 << 20, signal }, (err, stdout, stderr) => {
      const run = parseCurlOutput(String(stdout))[0] ?? { time_total: 0, http_code: 0 };
      const code = err ? (typeof (err as { code?: unknown }).code === 'number' ? (err as { code: number }).code : -1) : 0;
      const msg = String(stderr).trim().split('\n').pop() || (err ? err.message : '');
      resolve({ ...run, url, exitcode: code, ...(code && msg ? { errormsg: msg } : {}) });
    });
  });
}

/**
 * One run with Node's client, a new connection each time, as curl reports it: times in seconds from the
 * start, the redirect hops (followed by hand) in time_redirect. Node speaks HTTP/1.1 here.
 */
export async function timeWithNode(url: string, o: TimingOptions, signal?: AbortSignal): Promise<CurlRun> {
  const t0 = performance.now();
  const s = (t: number) => Math.max(0, (t - t0) / 1000);
  let current = checkUrl(url), redirects = 0, redirectAt = t0;
  for (;;) {
    let hop: Hop;
    try { hop = await oneRequest(current, o, signal); } catch (e) {
      return { url, url_effective: current, http_code: 0, time_total: s(performance.now()), exitcode: 1, errormsg: (e as Error).message, num_redirects: redirects };
    }
    const loc = hop.location;
    if (o.follow && loc && hop.status >= 300 && hop.status < 400 && redirects < 10) {
      const next = new URL(loc, current).toString();
      if (!/^https?:/i.test(next)) break;
      current = next; redirects++; redirectAt = performance.now();
      continue;
    }
    const r = redirects ? s(redirectAt) : 0;
    return {
      url, url_effective: current, http_code: hop.status, http_version: hop.httpVersion, scheme: current.startsWith('https') ? 'HTTPS' : 'HTTP',
      remote_ip: hop.remoteIp, remote_port: hop.remotePort, num_connects: redirects + 1, num_redirects: redirects,
      time_namelookup: s(hop.dns), time_connect: s(hop.connect), time_appconnect: hop.tls ? s(hop.tls) : 0, time_pretransfer: s(hop.sent),
      time_redirect: r, time_starttransfer: s(hop.first), time_total: s(hop.end),
      size_download: hop.size, size_header: hop.headerSize, speed_download: hop.size / Math.max(1e-6, s(hop.end)), content_type: hop.contentType, exitcode: 0,
    };
  }
  return { url, url_effective: current, http_code: 0, time_total: s(performance.now()), exitcode: 1, errormsg: 'Redirected to a URL that is not http or https.' };
}

interface Hop { status: number; httpVersion: string; location?: string; remoteIp: string; remotePort: number; dns: number; connect: number; tls: number; sent: number; first: number; end: number; size: number; headerSize: number; contentType: string }

function oneRequest(url: string, o: TimingOptions, signal?: AbortSignal): Promise<Hop> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const lib = u.protocol === 'https:' ? https : http;
    const start = performance.now();
    const t = { dns: start, connect: 0, tls: 0, sent: 0 };
    const req = lib.request(u, { method: o.method ?? 'GET', agent: false, signal, timeout: o.timeoutSeconds * 1000, headers: { 'user-agent': 'devvy-net-perf', accept: '*/*' } }, (res) => {
      const first = performance.now();
      let size = 0;
      res.on('data', (c: Buffer) => { size += c.length; });
      res.on('end', () => {
        const sock = res.socket;
        resolve({ status: res.statusCode ?? 0, httpVersion: res.httpVersion, location: res.headers.location, remoteIp: sock?.remoteAddress ?? '', remotePort: sock?.remotePort ?? 0,
          dns: t.dns, connect: t.connect || t.dns, tls: t.tls, sent: Math.max(t.sent, t.tls, t.connect), first, end: performance.now(), size,
          headerSize: res.rawHeaders.reduce((n, h) => n + h.length + 2, 0) + 2, contentType: String(res.headers['content-type'] ?? '') });
      });
      res.on('error', reject);
    });
    req.on('socket', (sock) => {
      sock.once('lookup', () => { t.dns = performance.now(); });
      sock.once('connect', () => { t.connect = performance.now(); });
      sock.once('secureConnect', () => { t.tls = performance.now(); });
    });
    // 'finish' can come before the socket connects (the request waits in its buffer): the later of the two is when it was sent.
    req.on('finish', () => { t.sent = performance.now(); });
    req.on('timeout', () => req.destroy(new Error(`No answer within ${o.timeoutSeconds} s.`)));
    req.on('error', reject);
    req.end();
  });
}
