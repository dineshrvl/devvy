// Run functions of har.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type RunContext, type Output } from '~/core/types';
import { formatBytes } from '~/lib/util';
import { harRows, parseHar, REDACTED, sanitizeHar, sensitiveCounts, waterfallHtml } from './_har';
async function readHar(ctx: RunContext) {
  const f = ctx.files.file?.[0];
  const src = f ? await f.text() : ctx.input.src ?? '';
  if (!src.trim()) throw new Idle();
  return { har: parseHar(src), name: f?.name ?? 'session.har' };
}

export async function runHarViewer(ctx: RunContext): Promise<Output> {
  const { har } = await readHar(ctx);
  const rows = harRows(har);
  const s = sensitiveCounts(har);
  const errors = rows.filter((r) => r.status >= 400 || r.status === 0).length;
  const slowest = [...rows].sort((a, b) => b.time - a.time)[0];
  const span = rows.length ? Math.max(...rows.map((r) => r.start + r.time)) : 0;
  const secrets = s.cookies + s.authHeaders + s.tokens;
  return { kind: 'multi', parts: [
    { title: 'Summary', output: { kind: 'kv', hero: true, rows: [
      { label: 'Requests', value: rows.length.toLocaleString(), hint: errors ? `${errors} failed (status 400 or above, or no response)` : 'None failed' },
      { label: 'Transferred', value: formatBytes(rows.reduce((n, r) => n + r.size, 0)) },
      { label: 'From first request to last response', value: `${Math.round(span).toLocaleString()} ms` },
      ...(slowest ? [{ label: 'Slowest request', value: `${Math.round(slowest.time)} ms`, hint: `${slowest.method} ${slowest.url.slice(0, 120)}` }] : []),
      { label: 'Hosts', value: String(new Set(rows.map((r) => r.host)).size) },
      { label: 'Sensitive data', value: secrets ? `${s.cookies} cookies, ${s.authHeaders} auth headers, ${s.tokens} tokens or secret fields` : 'None found',
        hint: secrets ? 'Use the HAR sanitiser mode before sharing this file' : undefined },
      { label: 'Recorded by', value: [har.log.creator?.name, har.log.creator?.version].filter(Boolean).join(' ') || 'unknown' }] } },
    { title: `Requests (${rows.length})`, output: { kind: 'table', filename: 'har-requests.csv', columns: ['#', 'Method', 'Status', 'Type', 'Size', 'Time (ms)', 'Wait (ms)', 'Start (ms)', 'URL'],
      rows: rows.map((r) => [r.index, r.method, r.status, r.type, r.size, Math.round(r.time), Math.round(r.wait), Math.round(r.start), r.url]) } },
    { title: 'Waterfall', output: { kind: 'html', html: waterfallHtml(rows) } },
  ] };
}

export async function runHarSanitizer(ctx: RunContext): Promise<Output> {
  const { har, name } = await readHar(ctx);
  const { har: clean, report } = sanitizeHar(har, ctx.opt);
  const total = report.cookies + report.headers + report.query + report.bodyFields + report.tokens;
  const text = JSON.stringify(clean, null, 2);
  const filename = name.replace(/(\.har|\.json)?$/i, '.sanitized.har');
  return { kind: 'multi', parts: [
    { title: 'Summary', output: { kind: 'kv', hero: true, rows: [
      { label: 'Values redacted', value: total.toLocaleString(), hint: `Each replaced with ${REDACTED}` },
      { label: 'Cookies', value: String(report.cookies) }, { label: 'Auth and key headers', value: String(report.headers) },
      { label: 'URL parameters', value: String(report.query) }, { label: 'Body fields', value: String(report.bodyFields) }, { label: 'Tokens found in other text', value: String(report.tokens) },
      ...(report.responseBodies ? [{ label: 'Response bodies removed', value: String(report.responseBodies) }] : []),
      ...(report.postBodies ? [{ label: 'Request bodies removed', value: String(report.postBodies) }] : [])] } },
    { title: 'Sanitised HAR', output: text.length > 1_500_000 ? { kind: 'files', files: [{ blob: new Blob([text], { type: 'application/json' }), filename }] } : { kind: 'code', language: 'json', value: text, filename } },
    ...(report.names.size ? [{ title: 'Names redacted', output: { kind: 'table' as const, columns: ['Name', 'Times'], rows: [...report.names].sort((a, b) => b[1] - a[1]).map(([n, c]) => [n, c]) } }] : []),
  ] };
}
