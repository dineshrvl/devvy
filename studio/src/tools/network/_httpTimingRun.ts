/** HTTP Timing (http-timing.ts): curl on this computer through the engine, the command to run yourself, and reading its output. */
import { Idle, type KvRow, type Output, type RunContext } from '~/core/types';
import { chartOutput, type Series } from './_chart';
import {
  buildCurlCommand, fmtBytes, fmtMs, fmtRate, MEASURES, parseCurlOutput, phasesOf, runFailed, runUrl, summarize, urlList, waterfallSvg,
  type CurlRun, type CommandOptions,
} from './_curlTiming';

const opts = (o: RunContext['opt']) => ({
  method: (o.method === 'HEAD' ? 'HEAD' : 'GET') as 'GET' | 'HEAD',
  follow: o.follow !== false,
  http: (['1.1', '2', '3'].includes(String(o.http)) ? String(o.http) : 'default') as CommandOptions['http'],
});

export function runCommand(ctx: RunContext): Output {
  const urls = urlList(String(ctx.opt.urls ?? ''), 5);
  if (!urls.length) throw new Idle('Enter a URL');
  const cmd = buildCurlCommand({ urls, repeats: Number(ctx.opt.repeats) || 10, shell: ctx.opt.shell === 'powershell' ? 'powershell' : 'bash', format: ctx.opt.format === 'json' ? 'json' : 'lines', ...opts(ctx.opt) });
  return { kind: 'code', value: cmd, language: ctx.opt.shell === 'powershell' ? 'powershell' : 'shell', filename: ctx.opt.shell === 'powershell' ? 'curl-timing.ps1' : 'curl-timing.sh' };
}

export function runParse(ctx: RunContext): Output {
  const text = ctx.input.src ?? '';
  if (!text.trim()) throw new Idle();
  const runs = parseCurlOutput(text);
  if (!runs.length) throw new Error('No curl timings found. Paste the output of curl -w with %{json} or name=value lines that include time_total (see "Build the curl command").');
  return timingOutput(runs);
}

interface EngineRun { url: string; output: string; exitCode: number | null; stderr: string; timedOut: boolean }
export async function runEngine(ctx: RunContext): Promise<Output> {
  const urls = urlList(String(ctx.opt.urls ?? ''), 5);
  if (!urls.length) throw new Idle('Enter a URL');
  const r = await ctx.api.json<{ curlVersion: string; runs: EngineRun[]; stopped?: string }>('POST', '/studio/net/curl', {
    urls, repeats: Math.max(1, Math.min(50, Math.round(Number(ctx.opt.repeats) || 10))), maxTime: Math.max(1, Math.min(120, Number(ctx.opt.maxTime) || 30)), ...opts(ctx.opt),
  }, ctx.signal);
  const runs: CurlRun[] = r.runs.map((x) => {
    const got = parseCurlOutput(x.output)[0];
    const err = (x.stderr || '').trim().split('\n').pop() || (x.timedOut ? 'Took too long' : '');
    return { ...(got ?? { time_total: 0, http_code: 0 }), url: x.url, exitcode: x.exitCode ?? -1, ...(err ? { errormsg: err } : {}) };
  });
  return timingOutput(runs, [`curl ${r.curlVersion}`, ...(r.stopped ? [r.stopped] : [])]);
}

/* ---------- the result ---------- */

const html = (body: string) => `<!doctype html><html><head><meta charset="utf-8"><style>:root{color-scheme:light dark}body{margin:12px 16px;font:13px system-ui,sans-serif;color:CanvasText;background:Canvas}p{opacity:.7}</style></head><body>${body}</body></html>`;

export function timingOutput(runs: CurlRun[], about: string[] = []): Output {
  const groups = summarize(runs);
  const ok = groups.filter((g) => g.phases.length);
  const rows: KvRow[] = [];
  if (groups.length === 1) {
    const g = groups[0], s = g.stats, last = g.runs.filter((r) => !runFailed(r)).pop() ?? g.runs[g.runs.length - 1];
    rows.push(
      { label: 'Total (median)', value: fmtMs(s.total.median), hint: `${g.phases.length} run${g.phases.length === 1 ? '' : 's'} of ${g.url}` },
      { label: 'Time to first byte (median)', value: fmtMs(s.ttfb.median) },
      { label: 'Total: min, p95, max', value: `${fmtMs(s.total.min)}, ${fmtMs(s.total.p95)}, ${fmtMs(s.total.max)}` },
      { label: 'Jitter (total)', value: fmtMs(s.total.jitter), hint: `Mean |difference| between consecutive runs. Standard deviation ${fmtMs(s.total.stddev)}.` },
    );
    if (g.failed) rows.push({ label: 'Failed runs', value: `${g.failed} of ${g.runs.length}`, hint: String(g.runs.find(runFailed)?.errormsg ?? 'HTTP code 000: no response') });
    const add = (label: string, v: unknown, f = (x: unknown) => String(x)) => { if (v !== undefined && v !== '') rows.push({ label, value: f(v) }); };
    add('HTTP status', last.http_code ?? last.response_code);
    add('HTTP version', last.http_version, (v) => `HTTP/${v}`);
    add('Remote address', last.remote_ip, (v) => `${v}${last.remote_port ? ` port ${last.remote_port}` : ''}`);
    add('Final URL', last.url_effective !== g.url ? last.url_effective : undefined);
    add('Redirects', last.num_redirects || undefined);
    add('Connections opened', last.num_connects);
    add('Downloaded', last.size_download, (v) => `${fmtBytes(Number(v))}${last.size_header ? ` + ${fmtBytes(Number(last.size_header))} headers` : ''}`);
    add('Download speed', last.speed_download, (v) => fmtRate(Number(v)));
  } else {
    for (const g of groups) rows.push({ label: g.url, value: g.phases.length ? `${fmtMs(g.stats.total.median)} total, ${fmtMs(g.stats.ttfb.median)} to first byte` : 'every run failed', hint: `${g.phases.length} runs, jitter ${fmtMs(g.stats.total.jitter)}${g.failed ? `, ${g.failed} failed` : ''}` });
  }
  for (const a of about) rows.push({ label: 'Measured with', value: a });
  const many = groups.length > 1;
  const statCols = ['Min', 'Average', 'Median', '95th percentile', 'Max', 'Std deviation', 'Jitter'].map((c) => `${c} (ms)`);
  const r2 = (v: number) => (isFinite(v) ? Math.round(v * 100) / 100 : '');
  const statRows = ok.flatMap((g) => MEASURES.map((m) => { const s = g.stats[m.id]; return [...(many ? [g.url] : []), m.name, r2(s.min), r2(s.avg), r2(s.median), r2(s.p95), r2(s.max), r2(s.stddev), r2(s.jitter)]; }));
  const series: Series[] = many
    ? ok.map((g) => ({ name: g.url, points: g.phases.map((p, i) => [i + 1, p.total] as [number, number]) }))
    : ok.flatMap((g) => [{ name: 'Total', points: g.phases.map((p, i) => [i + 1, p.total] as [number, number]) }, { name: 'Time to first byte', points: g.phases.map((p, i) => [i + 1, p.ttfb] as [number, number]) }]);
  const note = runs.some((r) => Number(r.time_redirect) > 0) ? '<p>Redirects were followed: everything before the final request is drawn as "Redirects" (curl adds up DNS and connect times over every hop).</p>' : '';
  return { kind: 'multi', parts: [
    { title: 'Summary', output: { kind: 'kv', hero: true, rows } },
    ...(ok.length ? [
      { title: 'Waterfall (median)', output: { kind: 'html' as const, html: html(waterfallSvg(ok.map((g) => ({ label: g.url, phases: g.median }))) + note), filename: 'waterfall.html' } },
      { title: 'Statistics', output: { kind: 'table' as const, filename: 'http-timing-stats.csv', columns: [...(many ? ['URL'] : []), 'Measure', ...statCols], rows: statRows } },
      { title: 'Chart', output: chartOutput([{ title: many ? 'Total time per run' : 'Time per run', x: 'run', y: 'ms', series }], 'http-timing.html') },
    ] : []),
    { title: 'Runs', output: { kind: 'table', filename: 'http-timing-runs.csv',
      columns: ['Run', 'URL', 'HTTP code', 'HTTP version', 'Remote IP', 'DNS (ms)', 'Connect (ms)', 'TLS (ms)', 'TTFB (ms)', 'Transfer (ms)', 'Total (ms)', 'Size (bytes)', 'Note'],
      rows: runs.map((r, i) => { const p = phasesOf(r); return [i + 1, runUrl(r), String(r.http_code ?? r.response_code ?? ''), String(r.http_version ?? ''), String(r.remote_ip ?? ''), p.dns, p.connect, p.tls, p.ttfb, p.transfer, p.total, Number(r.size_download ?? 0), runFailed(r) ? String(r.errormsg || 'failed') : '']; }) } },
  ] };
}
