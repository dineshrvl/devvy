// @vitest-environment node
/** Speed Test (_speed.ts) and HTTP Timing (_curlTiming.ts, http-timing.ts): arithmetic, reading real curl output, commands, and the test loop with fake streams. */
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import { buildCurlCommand, curlArgs, LINE_TEMPLATE, parseCurlOutput, phasesOf, statsOf, summarize, urlList, waterfallSvg } from './_curlTiming';
import { bloatGrade, downUrl, gaugePos, gaugeSvg, historyCsv, latencyStats, runSpeedTest, serverTimingMs, speedChartSvg, summaryText, throughput, type SpeedTransport } from './_speed';
import { timingOutput } from './_httpTimingRun';
import { findEntry } from '~/core/registry';

/** What the engine's curl (8.5.0) printed for https://example.com, then for http://github.com with one redirect followed. */
const REAL_LINES = 'url_effective=https://example.com/\nhttp_code=200\nhttp_version=2\nscheme=HTTPS\nremote_ip=127.0.0.1\nremote_port=34185\nnum_connects=1\nnum_redirects=0\ntime_namelookup=0.000027\ntime_connect=0.000392\ntime_appconnect=0.060229\ntime_pretransfer=0.060368\ntime_redirect=0.000000\ntime_starttransfer=0.099192\ntime_total=0.099262\nsize_download=577\nsize_header=327\nsize_request=72\nspeed_download=5812\ncontent_type=text/html; charset=utf-8\n\n'
  + 'url_effective=https://github.com/\nhttp_code=400\nhttp_version=1.1\nscheme=HTTPS\nremote_ip=127.0.0.1\nremote_port=34185\nnum_connects=2\nnum_redirects=1\ntime_namelookup=0.014146\ntime_connect=0.014815\ntime_appconnect=0.027350\ntime_pretransfer=0.042021\ntime_redirect=0.108863\ntime_starttransfer=0.138892\ntime_total=0.139005\nsize_download=138\nsize_header=275\nsize_request=146\nspeed_download=992\ncontent_type=application/json; charset=utf-8\n\n';
/** curl 8.5.0 -w '%{json}' for http://example.com (one line). */
const REAL_JSON = '{"certs":"","content_type":"text/html; charset=utf-8","conn_id":0,"errormsg":null,"exitcode":0,"filename_effective":"/dev/null","ftp_entry_path":null,"http_code":200,"http_connect":0,"http_version":"1.1","local_ip":"192.0.2.2","local_port":50112,"method":"GET","num_certs":0,"num_connects":1,"num_headers":11,"num_redirects":0,"proxy_ssl_verify_result":0,"redirect_url":null,"referer":null,"remote_ip":"104.20.23.154","remote_port":80,"response_code":200,"scheme":"HTTP","size_download":577,"size_header":320,"size_request":74,"size_upload":0,"speed_download":7361,"speed_upload":0,"ssl_verify_result":0,"time_appconnect":0.000000,"time_connect":0.016597,"time_namelookup":0.016223,"time_pretransfer":0.016629,"time_redirect":0.000000,"time_starttransfer":0.078305,"time_total":0.078382,"url":"http://example.com","url.scheme":"http","url_effective":"http://example.com/","urlnum":0,"xfer_id":0}';

describe('reading curl -w output', () => {
  it('reads the engine\'s name=value lines, run by run', () => {
    const runs = parseCurlOutput(REAL_LINES);
    expect(runs).toHaveLength(2);
    expect(runs[0]).toMatchObject({ url_effective: 'https://example.com/', http_code: 200, http_version: '2', time_total: 0.099262, content_type: 'text/html; charset=utf-8' });
    const p = phasesOf(runs[0]);
    expect(p).toMatchObject({ redirect: 0, dns: 0.027, connect: 0.365, tls: 59.837, request: 0.139, wait: 38.824, transfer: 0.07, total: 99.262, ttfb: 99.192 });
    const sum = p.redirect + p.dns + p.connect + p.tls + p.request + p.wait + p.transfer;
    expect(sum).toBeCloseTo(p.total, 2);
  });

  it('puts every hop before the final request into Redirects, and still adds up', () => {
    const p = phasesOf(parseCurlOutput(REAL_LINES)[1]);
    expect(p.redirect).toBeCloseTo(108.863, 3);
    expect(p.redirect + p.dns + p.connect + p.tls + p.request + p.wait + p.transfer).toBeCloseTo(139.005, 2);
    expect(Object.values(p).every((v) => v >= 0)).toBe(true);
  });

  it('reads %{json}, one object per line or pretty-printed, and ignores what is not curl\'s', () => {
    const runs = parseCurlOutput(`$ for i in 1 2; do curl ...; done\n${REAL_JSON}\n${JSON.stringify(JSON.parse(REAL_JSON), null, 2)}\n{"other": 1}`);
    expect(runs).toHaveLength(2);
    expect(runs[0]).toMatchObject({ url: 'http://example.com', http_version: '1.1', time_starttransfer: 0.078305, exitcode: 0 });
    expect(runs[0]).not.toHaveProperty('errormsg');
    expect(runs[0]).not.toHaveProperty('certs');
  });

  it('reads a labelled curl-format.txt with seconds units and a rule line', () => {
    const one = '    time_namelookup:  0.004s\n       time_connect:  0.020s\n    time_appconnect:  0.060s\n   time_pretransfer:  0.061s\n      time_redirect:  0.000s\n time_starttransfer:  0.120s\n                    ----------\n         time_total:  0.125s\n';
    const runs = parseCurlOutput(one + one.replace('0.125', '0.135'));
    expect(runs.map((r) => r.time_total)).toEqual([0.125, 0.135]);
    expect(runs[1].time_namelookup).toBe(0.004);
  });

  it('finds nothing in text that is not curl output', () => {
    expect(parseCurlOutput('hello\nworld')).toEqual([]);
    expect(parseCurlOutput('')).toEqual([]);
  });
});

describe('statistics', () => {
  it('min, mean, median, p95, max, population standard deviation and jitter', () => {
    const s = statsOf([10, 20, 10, 40]);
    expect(s).toMatchObject({ n: 4, min: 10, avg: 20, median: 15, max: 40 });
    expect(s.p95).toBeCloseTo(37, 5);
    expect(s.stddev).toBeCloseTo(Math.sqrt(150), 6);
    expect(s.jitter).toBeCloseTo((10 + 10 + 30) / 3, 6);
    expect(statsOf([5]).jitter).toBe(0);
    expect(statsOf([]).n).toBe(0);
  });

  it('groups by URL and leaves failed runs out of the numbers', () => {
    const runs = parseCurlOutput(REAL_LINES + REAL_LINES + 'url_effective=https://example.com/\nhttp_code=000\ntime_total=0.0\n');
    const g = summarize(runs);
    expect(g.map((x) => x.url)).toEqual(['https://example.com/', 'https://github.com/']);
    expect(g[0]).toMatchObject({ failed: 1 });
    expect(g[0].phases).toHaveLength(2);
    expect(g[0].stats.total.median).toBeCloseTo(99.262, 3);
    expect(g[0].stats.total.jitter).toBe(0);
    expect(waterfallSvg(g.map((x) => ({ label: x.url, phases: x.median })))).toMatch(/^<svg[^>]*>.*TLS handshake.*Waiting \(TTFB\).*<\/svg>$/s);
  });

  it('makes the result: summary, waterfall, statistics, chart and runs', () => {
    const out = timingOutput(parseCurlOutput(REAL_LINES).slice(0, 1));
    expect(out.kind).toBe('multi');
    if (out.kind !== 'multi') return;
    expect(out.parts.map((p) => p.title)).toEqual(['Summary', 'Waterfall (median)', 'Statistics', 'Chart', 'Runs']);
    const kv = out.parts[0].output;
    expect(kv.kind === 'kv' && kv.rows[0]).toMatchObject({ label: 'Total (median)', value: '99.3 ms' });
    expect(kv.kind === 'kv' && kv.rows.find((r) => r.label === 'HTTP version')?.value).toBe('HTTP/2');
  });
});

describe('the curl command', () => {
  it('checks URLs and lists them', () => {
    expect(urlList('https://a.example\n# note\n\nhttp://b.example:8080/x?y=1')).toEqual(['https://a.example', 'http://b.example:8080/x?y=1']);
    for (const bad of ['example.com', 'file:///etc/passwd', 'https://a.example/"; rm -rf ~', "https://a.example/'x'", 'https://a b']) expect(() => urlList(bad), bad).toThrow();
    expect(() => urlList(Array(7).fill('https://a.example').join('\n'), 5)).toThrow(/At most 5/);
  });

  it('starts curl with -q and uses curl.exe and NUL on Windows', () => {
    expect(curlArgs({ format: 'lines' }, '/dev/null').slice(0, 2)).toEqual(['-q', '-s']);
    const ps = buildCurlCommand({ urls: ['https://example.com/a?b=1&c=2'], repeats: 5, shell: 'powershell', format: 'json', follow: true, http: '2' });
    expect(ps).toContain('1..5 | ForEach-Object');
    expect(ps).toContain("curl.exe -q -s -S -o NUL -L --max-redirs 10 --http2 --max-time 30 -w '%{json}\\n' $u");
    expect(ps).toContain("'https://example.com/a?b=1&c=2'");
    const sh = buildCurlCommand({ urls: ['https://a.example', 'https://b.example'], repeats: 3, shell: 'bash', format: 'lines' });
    expect(sh).toContain('for i in $(seq 1 3); do');
    expect(sh).toContain("for u in 'https://a.example' 'https://b.example'; do curl -q -s -S -o /dev/null --max-time 30 -w 'url_effective=%{url_effective}\\n");
  });

  it('runs in bash against a local server, and what it prints reads back as runs', async () => {
    let bash = true;
    try { execFileSync('bash', ['-c', 'command -v curl seq']); } catch { bash = false; }
    if (!bash) return;
    const srv = http.createServer((_q, s) => { s.writeHead(200, { 'Content-Type': 'text/plain' }); s.end('hello'); });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}/x`;
    try {
      const cmd = buildCurlCommand({ urls: [url], repeats: 3, shell: 'bash', format: 'lines' }).replace('> timings.txt', '');
      const out = await new Promise<string>((res, rej) => {
        import('node:child_process').then(({ execFile }) => execFile('bash', ['-c', cmd], { env: { ...process.env, NO_PROXY: '*', no_proxy: '*' } }, (e, so) => (e ? rej(e) : res(so))));
      });
      const runs = parseCurlOutput(out);
      expect(runs).toHaveLength(3);
      expect(runs[0]).toMatchObject({ url_effective: url, http_code: 200, size_download: 5 });
      expect(summarize(runs)[0].stats.total.n).toBe(3);
    } finally { srv.close(); }
  });

  it('keeps the line template in step with the variables', () => {
    expect(LINE_TEMPLATE.split('\\n').filter(Boolean)).toHaveLength(20);
  });
});

describe('HTTP Timing screen', () => {
  it('builds the command and reads pasted output through its modes', async () => {
    const tool = findEntry('http-timing')!.tool;
    const cmd = tool.modes!.find((m) => m.id === 'curl-timing-command')!;
    const out = await cmd.run({ input: {}, files: {}, opt: { urls: 'https://example.com', repeats: 4, shell: 'bash', format: 'json' }, api: {} as never, signal: new AbortController().signal });
    expect(out.kind === 'code' && out.value).toContain('seq 1 4');
    const parse = tool.modes!.find((m) => m.id === 'curl-timing-parser')!;
    const res = await parse.run({ input: { src: REAL_LINES }, files: {}, opt: {}, api: {} as never, signal: new AbortController().signal });
    expect(res.kind).toBe('multi');
    await expect(parse.run({ input: { src: 'nothing here' }, files: {}, opt: {}, api: {} as never, signal: new AbortController().signal })).rejects.toThrow(/No curl timings/);
  });

  it('turns engine runs into the same result', async () => {
    const tool = findEntry('http-timing')!.tool;
    const mode = tool.modes!.find((m) => m.id === 'http-timing-run')!;
    let body: any;
    const api = { json: async (_m: string, path: string, b: unknown) => { body = { path, b }; return { curlVersion: '8.5.0', runs: [{ url: 'https://example.com', output: REAL_LINES.split('\n\n')[0], exitCode: 0, stderr: '', timedOut: false }, { url: 'https://example.com', output: '', exitCode: 6, stderr: 'curl: (6) Could not resolve host', timedOut: false }] }; } };
    const out = await mode.run({ input: {}, files: {}, opt: { urls: 'https://example.com', repeats: 2 }, api: api as never, signal: new AbortController().signal });
    expect(body.path).toBe('/studio/net/curl');
    expect(body.b).toMatchObject({ urls: ['https://example.com'], repeats: 2, follow: true, http: 'default', method: 'GET' });
    const kv = out.kind === 'multi' ? out.parts[0].output : null;
    expect(kv?.kind === 'kv' && kv.rows.find((r) => r.label === 'Failed runs')).toMatchObject({ value: '1 of 2', hint: 'curl: (6) Could not resolve host' });
  });
});

/* ---------- speed test ---------- */

/** A link of `mbps` shared by all streams, `rttMs` of latency (plus `bloatMs` while data flows), in real time. */
function fakeLink(mbps: number, rttMs: number, bloatMs = 0, failEvery = 0): SpeedTransport & { busy: number } {
  const bytesPerMs = (mbps * 1e6) / 8 / 1000;
  let pings = 0;
  const t: SpeedTransport & { busy: number } = {
    busy: 0,
    async download(bytes, onBytes, signal) { await move(bytes, onBytes, signal); },
    async upload(bytes, onBytes, signal) { await move(bytes, onBytes, signal); },
    async ping(signal) {
      pings++;
      if (failEvery && pings % failEvery === 0) throw new Error('timed out');
      const ms = rttMs + (t.busy ? bloatMs : 0);
      await new Promise((r) => setTimeout(r, ms));
      if (signal.aborted) throw new Error('aborted');
      return ms;
    },
  };
  async function move(bytes: number, onBytes: (n: number) => void, signal: AbortSignal) {
    t.busy++;
    try {
      let left = bytes;
      while (left > 0 && !signal.aborted) {
        const t0 = Date.now();
        await new Promise((r) => setTimeout(r, 10));
        // The link's rate is shared between the transfers running now.
        const n = Math.min(left, Math.round((bytesPerMs * (Date.now() - t0)) / t.busy));
        left -= n;
        onBytes(n);
      }
    } finally { t.busy--; }
  }
  return t;
}

describe('speed test arithmetic', () => {
  it('takes the 90th percentile of one-second windows after the warm-up', () => {
    // 0-1 s at 10 Mbit/s (slow start), then 100 Mbit/s: samples every 100 ms of total bytes.
    const s: [number, number][] = [];
    let bytes = 0;
    for (let t = 0; t <= 5000; t += 100) { s.push([t, bytes]); bytes += ((t < 1000 ? 10 : 100) * 1e6) / 8 / 10; }
    const r = throughput(s, 1000);
    expect(r.p90).toBeCloseTo(100, 5);
    expect(r.mean).toBeCloseTo(100, 5);
    expect(throughput(s, 0).p90).toBeCloseTo(100, 5);
    expect(throughput(s, 0).rates[0]).toBeLessThan(20);
  });

  it('latency statistics, bufferbloat grades, Server-Timing and the server address', () => {
    expect(latencyStats([10, 12, null, 11])).toMatchObject({ n: 4, median: 11, min: 10, max: 12, lost: 1, jitter: 1.5 });
    expect(bloatGrade(10, 12).grade).toBe('A+');
    expect(bloatGrade(10, 30).grade).toBe('A');
    expect(bloatGrade(10, 50).grade).toBe('B');
    expect(bloatGrade(10, 300)).toEqual({ grade: 'D', addedMs: 290 });
    expect(bloatGrade(10, 150).grade).toBe('C');
    expect(bloatGrade(10, 900).grade).toBe('F');
    expect(serverTimingMs('cfSpeedEdge;dur=6, cfSpeedWorker;dur=22')).toBe(22);
    expect(serverTimingMs('cfL4;desc="?proto=TCP&rtt=12818"')).toBe(0);
    expect(serverTimingMs(null)).toBe(0);
    expect(downUrl('https://speed.cloudflare.com/__down?bytes={bytes}', 100)).toBe('https://speed.cloudflare.com/__down?bytes=100');
    expect(downUrl('http://10.0.0.2:8080/down', 5)).toBe('http://10.0.0.2:8080/down?bytes=5');
    expect(() => downUrl('javascript:alert(1)', 5)).toThrow();
    expect(gaugePos(0)).toBe(0);
    expect(gaugePos(100)).toBeCloseTo(5 / 8, 6);
    expect(gaugePos(5000)).toBe(1);
    expect(gaugeSvg(123.4, 'Download')).toContain('>123<');
  });

  it('runs the whole test over fake streams and gets the link\'s speed, latency and bufferbloat', async () => {
    const link = fakeLink(80, 15, 40);
    const phases = new Set<string>();
    const r = await runSpeedTest(link, { durationMs: 1500, streams: 3, pings: 4, sampleMs: 20, warmup: 0.3, maxChunk: 400_000 }, (p) => phases.add(p.phase), new AbortController().signal, 'fake');
    expect([...phases]).toEqual(['latency', 'download', 'upload', 'done']);
    expect(r.downloadMbps).toBeGreaterThan(60);
    expect(r.downloadMbps).toBeLessThan(100);
    expect(r.uploadMbps).toBeGreaterThan(60);
    expect(r.uploadMbps).toBeLessThan(100);
    expect(r.idle.median).toBe(15);
    expect(r.idle.n).toBe(4);
    expect(r.loadedDown.median).toBe(55);
    expect(bloatGrade(r.idle.median, r.loadedDown.median).grade).toBe('B');
    expect(r.lossPct).toBe(0);
    expect(r.down.length).toBeGreaterThan(10);
    expect(summaryText(r)).toMatch(/Download: \d+(\.\d)? Mbit\/s/);
    expect(historyCsv([r]).split('\n')).toHaveLength(2);
    expect(speedChartSvg(r)).toMatch(/^<svg.*<\/svg>$/s);
  }, 15_000);

  it('counts failed small requests, skips upload when asked, and can be stopped', async () => {
    const r = await runSpeedTest(fakeLink(20, 5, 0, 3), { durationMs: 600, streams: 2, pings: 9, sampleMs: 20, skipUpload: true }, () => undefined, new AbortController().signal);
    expect(r.idle.lost).toBeGreaterThanOrEqual(3);
    expect(r.lossPct).toBeGreaterThan(0);
    expect(r.uploadMbps).toBeNaN();
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 150);
    await expect(runSpeedTest(fakeLink(20, 5), { durationMs: 5000, pings: 3, sampleMs: 20 }, () => undefined, ac.signal)).rejects.toThrow(/stopped/);
  }, 15_000);

  it('says so when the server sends nothing', async () => {
    const dead: SpeedTransport = { download: async () => { throw new Error('CORS'); }, upload: async () => { throw new Error('CORS'); }, ping: async () => 5 };
    await expect(runSpeedTest(dead, { durationMs: 400, pings: 1, sampleMs: 20 }, () => undefined, new AbortController().signal)).rejects.toThrow(/No data could be downloaded/);
  });
});
