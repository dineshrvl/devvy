// Run functions of email.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type KvRow, type Output, type RunContext } from '~/core/types';
import { formatBytes } from '~/lib/util';
import { analyzeHeaders, decodeWords, formatDelay, headerValue, isCompoundFile, parseMime, parseMsg, readBinary, safeEmailHtml, type Finding, type ParsedEmail } from './_email';
import { buildDkim, buildDmarc, buildSpf, checkDkim, checkDmarc, checkRecord, checkSpf, generateDkimKey, parseDmarcReport, publicKeyFromPem, reportXmls, rowPasses, splitTxt, SPF_PROVIDERS, type DmarcReport, type RecordCheck } from './_mailauth';

const LEVEL: Record<Finding['level'], string> = { fail: 'Problem', warn: 'Warning', info: 'Note', ok: 'OK' };
const SEVERITY: Record<string, string> = { error: 'Error', warning: 'Warning', info: 'Note' };
const iso = (d: Date | null) => (d ? d.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC') : '');

function checkOutput(c: RecordCheck, extra: KvRow[] = []): Output {
  const errors = c.issues.filter((i) => i.severity === 'error').length, warnings = c.issues.filter((i) => i.severity === 'warning').length;
  const verdict = errors ? `${errors} ${errors === 1 ? 'error' : 'errors'}` : warnings ? `Valid, ${warnings} ${warnings === 1 ? 'warning' : 'warnings'}` : 'Valid';
  const parts: { title: string; output: Output }[] = [
    { title: 'Result', output: { kind: 'kv', hero: true, rows: [{ label: 'Check', value: verdict, hint: `${c.kind === 'unknown' ? 'Unknown record' : c.kind.toUpperCase()} syntax, checked on this device without DNS lookups` }, ...extra,
      ...(c.lookups !== undefined ? [{ label: 'DNS lookups in this record', value: `${c.lookups} of 10` }] : [])] } },
  ];
  if (c.issues.length) parts.push({ title: 'Findings', output: { kind: 'table', columns: ['Level', 'Finding'], rows: c.issues.map((i) => [SEVERITY[i.severity], i.message]) } });
  if (c.terms.length) parts.push({ title: 'Parts of the record', output: { kind: 'table', columns: ['Term', 'Meaning'], rows: c.terms.map((t) => [t.term, t.meaning]) } });
  return { kind: 'multi', parts };
}

function emailOutput(m: ParsedEmail & { recipients?: { name: string; address: string }[] }, kind: string): Output {
  const h = (n: string) => decodeWords(headerValue(m.headers, n) ?? '');
  const files = m.attachments.filter((a) => a.data.length);
  const parts: { title: string; output: Output }[] = [
    { title: 'Message', output: { kind: 'kv', rows: [
      { label: 'Subject', value: h('Subject') || '(no subject)' }, { label: 'From', value: h('From') }, { label: 'To', value: h('To') || (m.recipients ?? []).map((r) => r.address || r.name).join(', ') },
      ...(h('Cc') ? [{ label: 'Cc', value: h('Cc') }] : []), ...(h('Date') ? [{ label: 'Date', value: h('Date') }] : []),
      { label: 'Attachments', value: m.attachments.length ? m.attachments.map((a) => `${a.filename} (${formatBytes(a.size)})`).join(', ') : 'None' },
      { label: 'Format', value: kind }] } },
  ];
  if (m.html) parts.push({ title: 'HTML body', output: { kind: 'html', html: safeEmailHtml(m.html, m.attachments), source: m.html, filename: 'message.html' } });
  if (m.text) parts.push({ title: 'Text body', output: { kind: 'code', value: m.text, filename: 'message.txt' } });
  if (files.length) parts.push({ title: `Attachments (${files.length})`, output: { kind: 'files', files: files.map((a) => ({ blob: new Blob([a.data as BlobPart], { type: a.type || 'application/octet-stream' }), filename: a.filename.replace(/[\\/:*?"<>|]+/g, '_') })) } });
  if (m.headers.length) parts.push({ title: 'Headers', output: { kind: 'table', columns: ['Header', 'Value'], rows: m.headers.map((x) => [x.name, decodeWords(x.value)]) } });
  return { kind: 'multi', parts };
}

function reportOutput(reports: DmarcReport[]): Output {
  const rows = reports.flatMap((r) => r.rows.map((x) => ({ ...x, org: r.org })));
  const total = rows.reduce((n, r) => n + r.count, 0);
  const passed = rows.filter(rowPasses).reduce((n, r) => n + r.count, 0);
  const begin = reports.map((r) => r.begin).filter(Boolean).sort((a, b) => a!.getTime() - b!.getTime())[0] ?? null;
  const end = reports.map((r) => r.end).filter(Boolean).sort((a, b) => b!.getTime() - a!.getTime())[0] ?? null;
  const bySource = new Map<string, { count: number; pass: number; from: Set<string> }>();
  for (const r of rows) { const s = bySource.get(r.sourceIp) ?? { count: 0, pass: 0, from: new Set() }; s.count += r.count; if (rowPasses(r)) s.pass += r.count; s.from.add(r.headerFrom); bySource.set(r.sourceIp, s); }
  const failing = [...bySource].filter(([, s]) => s.pass < s.count).sort((a, b) => (b[1].count - b[1].pass) - (a[1].count - a[1].pass));
  return { kind: 'multi', parts: [
    { title: 'Summary', output: { kind: 'kv', hero: true, rows: [
      { label: 'DMARC pass rate', value: total ? `${((passed / total) * 100).toFixed(1)}%` : '-', hint: `${passed.toLocaleString()} of ${total.toLocaleString()} messages passed DKIM or SPF with alignment` },
      { label: 'Messages failing', value: (total - passed).toLocaleString() },
      { label: 'Domain', value: [...new Set(reports.map((r) => r.domain))].join(', ') },
      { label: 'Published policy', value: [...new Set(reports.map((r) => r.policy))].join(' | ') },
      { label: 'Reported by', value: [...new Set(reports.map((r) => r.org))].join(', ') },
      { label: 'Period', value: begin && end ? `${iso(begin)} to ${iso(end)}` : '' },
      { label: 'Reports', value: String(reports.length) },
      { label: 'Sending sources', value: String(bySource.size) }] } },
    { title: `Failing sources (${failing.length})`, output: { kind: 'table', filename: 'dmarc-failing-sources.csv', columns: ['Source IP', 'Messages', 'Failed', 'Header From'],
      rows: failing.map(([ip, s]) => [ip, s.count, s.count - s.pass, [...s.from].join(', ')]) } },
    { title: `Records (${rows.length})`, output: { kind: 'table', filename: 'dmarc-records.csv', columns: ['Reporter', 'Source IP', 'Messages', 'Disposition', 'DKIM', 'SPF', 'Header From', 'Envelope From', 'DKIM results', 'SPF results'],
      rows: rows.map((r) => [r.org, r.sourceIp, r.count, r.disposition, r.dkim, r.spf, r.headerFrom, r.envelopeFrom, r.dkimAuth, r.spfAuth]) } },
  ] };
}

export function runEmailHeaderAnalyzer({ input }: RunContext): Output | Promise<Output> {
  const src = input.src ?? '';
  if (!src.trim()) throw new Idle();
  const a = analyzeHeaders(src);
  const s = a.summary;
  const bad = a.findings.filter((f) => f.level === 'fail').length, warn = a.findings.filter((f) => f.level === 'warn').length;
  const verdict = bad ? `${bad} ${bad === 1 ? 'problem' : 'problems'} found` : warn ? `${warn} ${warn === 1 ? 'warning' : 'warnings'}` : 'No problems found';
  const r = (x: string) => x || 'not found';
  return { kind: 'multi', parts: [
    { title: 'Summary', output: { kind: 'kv', hero: true, rows: [
      { label: 'Verdict', value: verdict, hint: 'From the authentication results and the header checks below' },
      { label: 'SPF / DKIM / DMARC', value: `${r(s.spf)} / ${r(s.dkim)} / ${r(s.dmarc)}` },
      { label: 'From', value: s.from }, { label: 'Return-Path', value: s.returnPath }, ...(s.replyTo ? [{ label: 'Reply-To', value: s.replyTo }] : []),
      { label: 'To', value: s.to }, { label: 'Subject', value: s.subject }, { label: 'Date', value: s.date ? iso(s.date) : '' },
      { label: 'Hops', value: String(a.hops.length) }, { label: 'Total delivery time', value: formatDelay(s.totalDelay) || '-', hint: 'From the first to the last Received time' },
      { label: 'Message-ID', value: s.messageId }] } },
    { title: `Findings (${a.findings.length})`, output: { kind: 'table', columns: ['Level', 'Finding'], rows: a.findings.map((f) => [LEVEL[f.level], f.message]) } },
    { title: `Hops (${a.hops.length})`, output: { kind: 'table', filename: 'email-hops.csv', columns: ['#', 'From', 'By', 'With', 'Time (UTC)', 'Delay'], rows: a.hops.map((h) => [h.index, h.from, h.by, h.with, iso(h.date), formatDelay(h.delay)]) } },
    { title: 'Authentication', output: { kind: 'table', columns: ['Check', 'Result', 'Details', 'From header'], rows: [
      ...a.auth.map((x) => [x.method.toUpperCase(), x.result, [Object.entries(x.props).map(([k, v]) => `${k}=${v}`).join(' '), x.comment].filter(Boolean).join(' · '), x.source]),
      ...a.dkim.map((d) => ['DKIM signature', `d=${d.d}`, `selector ${d.s}, ${d.a}`, 'DKIM-Signature'])] } },
    { title: `All headers (${a.headers.length})`, output: { kind: 'table', columns: ['Header', 'Value'], rows: a.headers.map((h) => [h.name, decodeWords(h.value)]) } },
  ] };
}

export async function runEmlViewer(ctx: RunContext): Promise<Output> {
  const f = ctx.files.file?.[0];
  if (!f && !(ctx.input.src ?? '').trim()) throw new Idle('Choose an .eml or .msg file');
  if (f) {
    const head = new Uint8Array(await f.slice(0, 8).arrayBuffer());
    if (isCompoundFile(head)) return emailOutput(await parseMsg(new Uint8Array(await f.arrayBuffer())), 'Outlook .msg');
    return emailOutput(parseMime(await readBinary(f)), 'MIME (.eml)');
  }
  // Pasted text is already characters: hand the MIME reader UTF-8 bytes as a binary string.
  const bytes = new TextEncoder().encode(ctx.input.src);
  let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return emailOutput(parseMime(bin), 'MIME (pasted)');
}

export function runSpfRecordBuilder({ opt }: RunContext): Output | Promise<Output> {
  const inc = [...SPF_PROVIDERS.filter((_, i) => opt[`p${i}`]).map((p) => p.include), String(opt.includes ?? '')].join(' ');
  const rec = buildSpf({ includes: inc, ip4: opt.ip4, ip6: opt.ip6, a: !!opt.a, mx: !!opt.mx, all: opt.all });
  return checkOutput(checkSpf(rec), [{ label: 'TXT record', value: rec }, { label: 'Host', value: `@ (${String(opt.domain || 'your domain')})` }, ...(rec.length > 255 ? [{ label: 'As quoted strings', value: splitTxt(rec) }] : [])]);
}

export async function runDkimRecordBuilder({ opt }: RunContext): Promise<Output> {
  const host = `${String(opt.selector || 's1').trim()}._domainkey.${String(opt.domain || 'example.com').trim()}`;
  let pub: string, priv = '';
  if (opt.source === 'paste') {
    if (!String(opt.publicKey ?? '').trim()) throw new Idle('Paste the public key');
    pub = publicKeyFromPem(String(opt.publicKey));
  } else ({ publicKey: pub, privatePem: priv } = await generateDkimKey(Number(opt.bits) || 2048));
  const rec = buildDkim(pub, { testing: !!opt.testing });
  const out = checkOutput(checkDkim(rec), [{ label: 'Host', value: host }, { label: 'TXT record', value: rec }, ...(rec.length > 255 ? [{ label: 'As quoted strings', value: splitTxt(rec) }] : [])]);
  if (priv && out.kind === 'multi') out.parts.splice(1, 0, { title: 'Private key', output: { kind: 'code', value: priv, filename: `${String(opt.selector || 's1')}.private.pem` } });
  return out;
}

export function runDmarcRecordBuilder({ opt }: RunContext): Output | Promise<Output> {
  const rec = buildDmarc({ policy: opt.policy, sp: opt.sp, pct: Number(opt.pct), rua: opt.rua, ruf: opt.ruf, adkim: opt.adkim, aspf: opt.aspf, fo: opt.fo });
  return checkOutput(checkDmarc(rec), [{ label: 'TXT record', value: rec }, { label: 'Host', value: `_dmarc.${String(opt.domain || 'example.com').trim()}` }]);
}

export function runEmailRecordChecker({ input }: RunContext): Output | Promise<Output> {
  if (!(input.src ?? '').trim()) throw new Idle();
  return checkOutput(checkRecord(input.src));
}

export async function runDmarcReportReader(ctx: RunContext): Promise<Output> {
  const files = ctx.files.files ?? [];
  const docs = files.length ? (await Promise.all(files.map((f) => reportXmls(f)))).flat() : (ctx.input.src ?? '').trim() ? [{ name: 'pasted', xml: ctx.input.src }] : [];
  if (!docs.length) throw new Idle();
  const reports = docs.map((d) => { try { return parseDmarcReport(d.xml); } catch (e) { throw new Error(`${d.name}: ${(e as Error).message}`); } });
  return reportOutput(reports);
}
