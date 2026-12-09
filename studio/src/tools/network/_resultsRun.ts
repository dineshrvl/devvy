/**
 * Readers for network test output (test-results.ts): ping (Linux iputils, macOS/BSD, Windows),
 * traceroute and Windows tracert, mtr (report, CSV and JSON) and iperf3 (-J and --json-stream).
 */
import { Idle, type Output, type RunContext } from '~/core/types';
import { chartOutput, type Series } from './_chart';
import { fmtBytes, fmtRate, sig } from './_linkRun';

/* ---------- statistics ---------- */
export function stats(x: number[]) {
  const n = x.length;
  if (!n) return { n, min: NaN, max: NaN, mean: NaN, sd: NaN, p50: NaN, p90: NaN, p95: NaN, p99: NaN };
  const s = [...x].sort((a, b) => a - b), mean = x.reduce((a, b) => a + b, 0) / n;
  // Population standard deviation: what ping's mdev and stddev report.
  const sd = Math.sqrt(Math.max(0, x.reduce((a, b) => a + b * b, 0) / n - mean * mean));
  // Nearest-rank percentile.
  const p = (q: number) => s[Math.min(n - 1, Math.max(0, Math.ceil((q / 100) * n) - 1))];
  return { n, min: s[0], max: s[n - 1], mean, sd, p50: p(50), p90: p(90), p95: p(95), p99: p(99) };
}
/** Mean absolute difference of consecutive delays: the mean IP delay variation of RFC 3393 / ITU-T Y.1540 between neighbours. */
export function ipdvMean(x: number[]): number {
  if (x.length < 2) return NaN;
  let s = 0;
  for (let i = 1; i < x.length; i++) s += Math.abs(x[i] - x[i - 1]);
  return s / (x.length - 1);
}
/** RFC 3550 6.4.1 interarrival jitter estimator, J += (|D| − J) / 16, run over the samples in order. */
export function rfc3550Jitter(x: number[]): number {
  if (x.length < 2) return NaN;
  let j = 0;
  for (let i = 1; i < x.length; i++) j += (Math.abs(x[i] - x[i - 1]) - j) / 16;
  return j;
}

/* ---------- ping ---------- */
export interface PingSample { seq: number; rtt: number | null; ttl?: number; dup?: boolean; error?: string; ts?: number }
export interface PingResult { os: 'linux' | 'macos' | 'windows' | 'unknown'; target?: string; samples: PingSample[]; summary?: { sent: number; received: number; lossPct?: number }; reported?: { min: number; avg: number; max: number; dev?: number } }

export function parsePing(text: string): PingResult {
  const r: PingResult = { os: 'unknown', samples: [] };
  let idx = 0, lastSeq = -1, wraps = 0;
  const unwrap = (s: number) => { if (lastSeq >= 0 && s < lastSeq - 30000) wraps++; lastSeq = s; return s + wraps * 65536; };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^PING\s+(\S+)/)) || (m = line.match(/^Pinging\s+(\S+)/i))) { r.target = m[1]; if (/^Pinging/i.test(line)) r.os = 'windows'; continue; }
    const ts = line.match(/^\[(\d+\.\d+)\]\s*/);
    const body = ts ? line.slice(ts[0].length) : line;
    // Linux and macOS reply.
    if ((m = body.match(/^\d+ bytes from .*?icmp_seq[= ](\d+).*?(?:ttl|hlim)=(\d+).*?time[=<]\s*([\d.]+)\s*ms(.*)$/i))) {
      if (r.os === 'unknown') r.os = /icmp_seq=0\b/.test(body) || /hlim=/.test(body) ? 'macos' : 'linux';
      r.samples.push({ seq: unwrap(+m[1]), rtt: +m[3], ttl: +m[2], dup: /DUP!/.test(m[4]), ts: ts ? +ts[1] : undefined });
      continue;
    }
    if ((m = body.match(/^Request timeout for icmp_seq (\d+)/i))) { r.os = 'macos'; r.samples.push({ seq: unwrap(+m[1]), rtt: null, error: 'timeout' }); continue; }
    if ((m = body.match(/^no answer yet for icmp_seq=(\d+)/i))) { r.os = 'linux'; r.samples.push({ seq: unwrap(+m[1]), rtt: null, error: 'timeout', ts: ts ? +ts[1] : undefined }); continue; }
    if ((m = body.match(/^From (\S+).*?icmp_seq=(\d+)\s+(.*)$/i))) { r.samples.push({ seq: unwrap(+m[2]), rtt: null, error: `${m[3]} (from ${m[1]})` }); continue; }
    // Windows.
    if ((m = body.match(/^Reply from (\S+?):\s*(?:bytes=\d+\s+)?time([=<])(\d+)ms(?:\s+TTL=(\d+))?/i))) {
      r.os = 'windows';
      // "time<1ms" means under a millisecond: counted as 0.5 ms (the middle of the interval).
      r.samples.push({ seq: ++idx, rtt: m[2] === '<' ? +m[3] / 2 : +m[3], ttl: m[4] ? +m[4] : undefined });
      continue;
    }
    if ((m = body.match(/^Reply from (\S+?):\s*(Destination .*unreachable\.?|TTL expired.*)$/i))) { r.os = 'windows'; r.samples.push({ seq: ++idx, rtt: null, error: m[2] }); continue; }
    if (/^(Request timed out\.|General failure\.|Transmit failed.*|PING: transmit failed.*)$/i.test(body)) { r.os = 'windows'; r.samples.push({ seq: ++idx, rtt: null, error: body.replace(/\.$/, '') }); continue; }
    // Summaries.
    if ((m = body.match(/(\d+) packets transmitted, (\d+) (?:packets )?received.*?([\d.]+)% packet loss/i))) { r.summary = { sent: +m[1], received: +m[2], lossPct: +m[3] }; continue; }
    if ((m = body.match(/Packets: Sent = (\d+), Received = (\d+), Lost = \d+ \((\d+)% loss\)/i))) { r.summary = { sent: +m[1], received: +m[2], lossPct: +m[3] }; continue; }
    if ((m = body.match(/(?:rtt|round-trip) min\/avg\/max\/(?:mdev|stddev) = ([\d.]+)\/([\d.]+)\/([\d.]+)\/([\d.]+)/i))) { r.reported = { min: +m[1], avg: +m[2], max: +m[3], dev: +m[4] }; continue; }
    if ((m = body.match(/Minimum = (\d+)ms, Maximum = (\d+)ms, Average = (\d+)ms/i))) { r.reported = { min: +m[1], avg: +m[3], max: +m[2] }; continue; }
  }
  // Linux without -O prints nothing for a lost reply: fill the missing sequence numbers in.
  const seen = new Map<number, PingSample>();
  for (const s of r.samples) if (!s.dup && (!seen.has(s.seq) || seen.get(s.seq)!.rtt === null)) seen.set(s.seq, s);
  if (r.os !== 'windows' && seen.size) {
    const seqs = [...seen.keys()];
    const lo = Math.min(...seqs), hi = Math.max(...seqs);
    let end = hi;
    if (r.summary && r.summary.sent > hi - lo + 1) end = lo + r.summary.sent - 1;
    for (let q = lo; q <= end && q - lo < 1_000_000; q++) if (!seen.has(q)) seen.set(q, { seq: q, rtt: null, error: 'no reply' });
  }
  const dups = r.samples.filter((s) => s.dup);
  r.samples = [...[...seen.values()].sort((a, b) => a.seq - b.seq), ...dups];
  return r;
}

const chartPart = (title: string, charts: Parameters<typeof chartOutput>[0], file: string) => ({ title, output: chartOutput(charts, file) });

export function runPing(ctx: RunContext): Output {
  const text = ctx.input.src ?? '';
  if (!text.trim()) throw new Idle();
  const r = parsePing(text);
  const main = r.samples.filter((s) => !s.dup);
  if (!main.length) throw new Error('No ping replies or timeouts were found. Paste the output of ping as printed by Linux, macOS or Windows.');
  const rtts = main.filter((s) => s.rtt !== null).map((s) => s.rtt as number);
  const st = stats(rtts);
  const sent = main.length, lost = main.filter((s) => s.rtt === null).length;
  let burst = 0, run = 0;
  for (const s of main) { if (s.rtt === null) { run++; burst = Math.max(burst, run); } else run = 0; }
  const ms = (v: number) => (isFinite(v) ? `${sig(v, 4)} ms` : '-');
  const consistent = r.summary ? r.summary.sent === sent && r.summary.received === sent - lost : undefined;
  const series: Series[] = [{ name: 'Round-trip time', points: main.map((s) => [s.seq, s.rtt]) }];
  return { kind: 'multi', parts: [
    { title: 'Statistics', output: { kind: 'kv', hero: true, rows: [
      { label: 'Packet loss', value: `${sig((100 * lost) / sent, 4)} % (${lost} of ${sent})`, hint: burst > 1 ? `Longest run of losses: ${burst}` : undefined },
      { label: 'Average RTT', value: ms(st.mean) }, { label: 'Minimum', value: ms(st.min) }, { label: 'Maximum', value: ms(st.max) },
      { label: 'Standard deviation', value: ms(st.sd), hint: 'Population standard deviation, as ping\'s mdev / stddev' },
      { label: 'Jitter (mean delay variation)', value: ms(ipdvMean(rtts)), hint: 'Mean |difference| between consecutive replies (RFC 3393 IPDV between neighbours)' },
      { label: 'Jitter (RFC 3550 estimator)', value: ms(rfc3550Jitter(rtts)), hint: 'J += (|D| − J)/16, as RTP receivers report it' },
      { label: 'Median, 90th, 95th, 99th percentile', value: `${ms(st.p50)}, ${ms(st.p90)}, ${ms(st.p95)}, ${ms(st.p99)}` },
      ...(r.samples.some((s) => s.dup) ? [{ label: 'Duplicate replies', value: String(r.samples.filter((s) => s.dup).length) }] : []),
      { label: 'Format', value: `${{ linux: 'Linux (iputils)', macos: 'macOS / BSD', windows: 'Windows', unknown: 'Unknown' }[r.os]}${r.target ? `, to ${r.target}` : ''}` },
      ...(r.reported ? [{ label: 'Ping\'s own summary', value: `min ${r.reported.min}, avg ${r.reported.avg}, max ${r.reported.max}${r.reported.dev !== undefined ? `, dev ${r.reported.dev}` : ''} ms`, hint: consistent === false ? 'The summary counts differ from the lines pasted: part of the output may be missing.' : undefined }] : []),
      ...(r.os === 'windows' && text.includes('<1ms') ? [{ label: 'Note', value: 'Windows writes "<1ms" for fast replies; they count as 0.5 ms here.' }] : []),
    ] } },
    chartPart('Chart', [{ title: 'Round-trip time per probe (dotted lines mark losses)', x: 'sequence', y: 'ms', series, markers: main.filter((s) => s.rtt === null).slice(0, 500).map((s) => ({ x: s.seq, label: `seq ${s.seq}: ${s.error ?? 'lost'}` })) }], 'ping.html'),
    { title: 'Probes', output: { kind: 'table', filename: 'ping.csv', columns: ['Sequence', 'RTT (ms)', 'TTL', 'Result'], rows: r.samples.map((s) => [s.seq, s.rtt ?? '', s.ttl ?? '', s.dup ? 'duplicate' : s.rtt === null ? s.error ?? 'lost' : 'reply']) } },
  ] };
}

/* ---------- traceroute ---------- */
export interface Hop { hop: number; probes: { host?: string; ip?: string; rtt: number | null; note?: string }[] }
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/, IPV6 = /^[0-9a-f:]+:[0-9a-f:.]*$/i, HOSTNAME = /^[a-z0-9_]([a-z0-9_.-]*[a-z0-9_])?$/i;

export function parseTraceroute(text: string): { hops: Hop[]; target?: string; windows: boolean } {
  const hops: Hop[] = [];
  let target: string | undefined, windows = false;
  for (const raw of text.split(/\r?\n/)) {
    let m = raw.match(/^\s*(?:traceroute6?|Tracing route) to (\S+)(?:\s+[([](\S+?)[)\]])?/i);
    if (m) { target = m[2] ? `${m[1]} (${m[2]})` : m[1]; if (/Tracing/i.test(raw)) windows = true; continue; }
    m = raw.match(/^\s*(\d+)\s+(.*)$/);
    if (!m) continue;
    const hop: Hop = { hop: +m[1], probes: [] };
    let rest = m[2];
    let lineNote: string | undefined;
    rest = rest.replace(/Request timed out\.?|Destination (host|net|network) unreachable\.?|Transmit error.*$/gi, (x) => { lineNote = x.replace(/\.$/, ''); return ' '; });
    if (/^\s*\d+\s*ms\s|<\d+\s*ms/.test(rest)) windows = true;
    let host: string | undefined, ip: string | undefined;
    const pending: Hop['probes'] = [];
    const re = /(\*)|(<?)(\d+(?:\.\d+)?)\s*ms|(![A-Za-z0-9<>]*)|([^\s()[\]]+)\s+[([]([^)\]]+)[)\]]|([^\s()[\]]+)/g;
    let t: RegExpExecArray | null;
    while ((t = re.exec(rest))) {
      if (t[1]) pending.push({ host, ip, rtt: null });
      else if (t[3] !== undefined) pending.push({ host, ip, rtt: t[2] ? +t[3] / 2 : +t[3] });
      else if (t[4]) { const last = pending[pending.length - 1] ?? hop.probes[hop.probes.length - 1]; if (last) last.note = t[4]; }
      else if (t[5]) { host = t[5]; ip = t[6]; for (const p of pending) if (!p.ip && p.rtt !== null && windows) { p.host = host; p.ip = ip; } }
      else if (t[7] && (IPV4.test(t[7]) || IPV6.test(t[7]) || HOSTNAME.test(t[7]))) {
        host = t[7]; ip = IPV4.test(t[7]) || IPV6.test(t[7]) ? t[7] : undefined;
        if (windows) for (const p of pending) if (!p.ip && p.rtt !== null) { p.host = host; p.ip = ip; }
      }
      if (pending.length && !windows) { hop.probes.push(...pending.map((p) => ({ ...p, host: p.host ?? host, ip: p.ip ?? ip }))); pending.length = 0; }
    }
    hop.probes.push(...pending);
    if (lineNote && hop.probes.every((p) => p.rtt === null)) for (const p of hop.probes) p.note ??= lineNote;
    if (hop.probes.length) hops.push(hop);
  }
  return { hops, target, windows };
}

function hopRows(hops: Hop[]) {
  return hops.map((h) => {
    const r = h.probes.filter((p) => p.rtt !== null).map((p) => p.rtt as number), st = stats(r);
    const who = [...new Set(h.probes.filter((p) => p.host || p.ip).map((p) => (p.ip && p.host && p.host !== p.ip ? `${p.host} (${p.ip})` : p.ip ?? p.host!)))];
    return { hop: h.hop, who: who.join(', ') || '*', sent: h.probes.length, lost: h.probes.length - r.length, st, notes: [...new Set(h.probes.map((p) => p.note).filter(Boolean))].join(' ') };
  });
}

export function runTraceroute(ctx: RunContext): Output {
  const text = ctx.input.src ?? '';
  if (!text.trim()) throw new Idle();
  const { hops, target, windows } = parseTraceroute(text);
  if (!hops.length) throw new Error('No hops were found. Paste the output of traceroute (Linux, macOS) or tracert (Windows).');
  const rows = hopRows(hops);
  const f = (v: number) => (isFinite(v) ? +v.toFixed(3) : '');
  const last = rows[rows.length - 1];
  const reached = last.lost < last.sent;
  // Loss that does not carry on to later hops is usually a router limiting ICMP replies, not loss on the path.
  const suspect = rows.filter((r, i) => r.lost && r.lost < r.sent && rows.slice(i + 1).some((x) => x.lost === 0));
  return { kind: 'multi', parts: [
    { title: 'Hops', output: { kind: 'table', filename: 'traceroute.csv', columns: ['Hop', 'Host', 'Probes', 'Lost', 'Loss %', 'Best (ms)', 'Average (ms)', 'Worst (ms)', 'Notes'],
      rows: rows.map((r) => [r.hop, r.who, r.sent, r.lost, +((100 * r.lost) / r.sent).toFixed(1), f(r.st.min), f(r.st.mean), f(r.st.max), r.notes]) } },
    { title: 'Summary', output: { kind: 'kv', rows: [
      { label: 'Target', value: target ?? '(not in the output)' },
      { label: 'Hops', value: String(rows.length), hint: reached ? undefined : 'The last hop did not answer: the target was not reached, or it does not reply to the probes.' },
      { label: 'Round trip to the last answering hop', value: (() => { const r = [...rows].reverse().find((x) => isFinite(x.st.mean)); return r ? `${sig(r.st.mean)} ms (hop ${r.hop})` : '-'; })() },
      { label: 'Biggest step in delay', value: (() => { let best = { d: -Infinity, h: 0 }; let prev: number | undefined; for (const r of rows) { if (!isFinite(r.st.min)) continue; if (prev !== undefined && r.st.min - prev > best.d) best = { d: r.st.min - prev, h: r.hop }; prev = r.st.min; } return isFinite(best.d) ? `+${sig(best.d)} ms into hop ${best.h} (by best times)` : '-'; })(), hint: 'A long-distance link, a satellite hop or a congested queue shows here' },
      ...(suspect.length ? [{ label: 'Loss that does not continue', value: `hops ${suspect.map((r) => r.hop).join(', ')}`, hint: 'Probably ICMP rate limiting on those routers, not loss on the path' }] : []),
      { label: 'Format', value: windows ? 'Windows tracert' : 'traceroute (Linux, macOS)' },
      ...(windows && text.includes('<1 ms') ? [{ label: 'Note', value: '"<1 ms" counts as 0.5 ms.' }] : []),
    ] } },
    chartPart('Chart', [{ title: 'Delay by hop', x: 'hop', y: 'ms', series: [
      { name: 'Best', points: rows.map((r) => [r.hop, isFinite(r.st.min) ? r.st.min : null]) },
      { name: 'Average', points: rows.map((r) => [r.hop, isFinite(r.st.mean) ? r.st.mean : null]) },
      { name: 'Worst', points: rows.map((r) => [r.hop, isFinite(r.st.max) ? r.st.max : null]) },
    ] }], 'traceroute.html'),
  ] };
}

/* ---------- mtr ---------- */
export interface MtrHop { hop: number; host: string; loss: number; sent: number; last?: number; avg: number; best: number; worst: number; stdev?: number }

export function parseMtr(text: string): MtrHop[] {
  const t = text.trim();
  if (t.startsWith('{')) {
    const j = JSON.parse(t);
    const hubs = j?.report?.hubs;
    if (!Array.isArray(hubs)) throw new Error('This JSON has no report.hubs list: is it the output of mtr --json?');
    return hubs.map((h: Record<string, unknown>, i: number) => ({ hop: Number(h.count ?? i + 1), host: String(h.host ?? '???'), loss: Number(h['Loss%'] ?? 0), sent: Number(h.Snt ?? 0), last: Number(h.Last), avg: Number(h.Avg), best: Number(h.Best), worst: Number(h.Wrst), stdev: Number(h.StDev) }));
  }
  const lines = t.split(/\r?\n/);
  if (/^Mtr_Version,/i.test(lines[0])) {
    const head = lines[0].split(',').map((s) => s.trim());
    const col = (n: string) => head.indexOf(n);
    return lines.slice(1).filter((l) => l.trim()).map((l) => {
      const c = l.split(',');
      const num = (n: string) => Number(c[col(n)]);
      return { hop: num('Hop'), host: c[col('Ip')] ?? c[col('Host')], loss: Number(String(c[col('Loss%')]).replace('%', '')), sent: num('Snt'), last: num('Last'), avg: num('Avg'), best: num('Best'), worst: num('Wrst'), stdev: num('StDev') };
    });
  }
  let cols: string[] = [];
  const out: MtrHop[] = [];
  for (const line of lines) {
    if (/\bLoss%/.test(line)) { cols = line.replace(/^.*?(?=Loss%)/, '').trim().split(/\s+/); continue; }
    const m = line.match(/^\s*(\d+)\.\s*(?:\|--|\|`--|`--|\|-)?\s*(.*)$/);
    if (!m || !cols.length) continue;
    const toks = m[2].trim().split(/\s+/);
    const nums = toks.slice(-cols.length);
    const host = toks.slice(0, toks.length - cols.length).join(' ') || '???';
    const v = (name: string) => { const i = cols.indexOf(name); return i < 0 ? NaN : Number(String(nums[i]).replace('%', '')); };
    if (nums.length < cols.length || nums.some((x) => !/^[\d.]+%?$/.test(x))) continue;
    out.push({ hop: +m[1], host, loss: v('Loss%'), sent: v('Snt'), last: v('Last'), avg: v('Avg'), best: v('Best'), worst: v('Wrst'), stdev: v('StDev') });
  }
  return out;
}

export function runMtr(ctx: RunContext): Output {
  const text = ctx.input.src ?? '';
  if (!text.trim()) throw new Idle();
  const hops = parseMtr(text);
  if (!hops.length) throw new Error('No hops were found. Paste the output of mtr --report (or -r -w), mtr --csv or mtr --json.');
  const last = hops[hops.length - 1];
  const suspect = hops.filter((h, i) => h.loss > 0 && h.loss < 100 && hops.slice(i + 1).some((x) => x.loss === 0));
  const f = (v?: number) => (v !== undefined && isFinite(v) ? v : '');
  return { kind: 'multi', parts: [
    { title: 'Summary', output: { kind: 'kv', hero: true, rows: [
      { label: 'Loss to the destination', value: `${sig(last.loss)} %`, hint: `Hop ${last.hop}, ${last.host}, ${last.sent} probes` },
      { label: 'Average RTT to the destination', value: `${sig(last.avg)} ms`, hint: `best ${last.best}, worst ${last.worst}${last.stdev !== undefined && isFinite(last.stdev) ? `, standard deviation ${last.stdev}` : ''} ms` },
      { label: 'Hops', value: String(hops.length) },
      ...(suspect.length ? [{ label: 'Loss that does not continue', value: `hops ${suspect.map((h) => h.hop).join(', ')}`, hint: 'Loss at a hop that later hops do not show is ICMP rate limiting on that router, not path loss' }] : []),
      { label: 'Where loss starts', value: (() => { const h = hops.find((x, i) => x.loss > 0 && hops.slice(i).every((y) => y.loss > 0)); return h ? `hop ${h.hop} (${h.host})` : 'No loss that persists to the end'; })() },
    ] } },
    { title: 'Hops', output: { kind: 'table', filename: 'mtr.csv', columns: ['Hop', 'Host', 'Loss %', 'Sent', 'Last', 'Average', 'Best', 'Worst', 'Std dev'], rows: hops.map((h) => [h.hop, h.host, h.loss, h.sent, f(h.last), f(h.avg), f(h.best), f(h.worst), f(h.stdev)]) } },
    chartPart('Chart', [
      { title: 'Delay by hop', x: 'hop', y: 'ms', series: [{ name: 'Best', points: hops.map((h) => [h.hop, h.loss < 100 ? h.best : null]) }, { name: 'Average', points: hops.map((h) => [h.hop, h.loss < 100 ? h.avg : null]) }, { name: 'Worst', points: hops.map((h) => [h.hop, h.loss < 100 ? h.worst : null]) }] },
      { title: 'Loss by hop', x: 'hop', y: '%', series: [{ name: 'Loss', points: hops.map((h) => [h.hop, h.loss]), step: false }] },
    ], 'mtr.html'),
  ] };
}

/* ---------- iperf3 ---------- */
type J = Record<string, any>;
export function parseIperf(text: string): J {
  const t = text.trim();
  try { return JSON.parse(t); } catch { /* maybe --json-stream */ }
  // --json-stream (iperf 3.17+): one {"event": ..., "data": ...} per line.
  const out: J = { intervals: [] };
  let any = false;
  for (const line of t.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let o: J;
    try { o = JSON.parse(line); } catch { throw new Error('This is not iperf3 JSON. Run iperf3 with -J (or --json-stream) and paste all of the output.'); }
    any = true;
    if (o.event === 'start') out.start = o.data;
    else if (o.event === 'interval') out.intervals.push(o.data);
    else if (o.event === 'end') out.end = o.data;
    else if (o.event === 'error') out.error = o.data;
  }
  if (!any) throw new Idle();
  return out;
}

export function runIperf(ctx: RunContext): Output {
  const text = ctx.input.src ?? '';
  if (!text.trim()) throw new Idle();
  const j = parseIperf(text);
  if (j.error && !j.intervals?.length) throw new Error(`iperf3 reported an error: ${j.error}`);
  const ts = j.start?.test_start ?? {};
  const udp = String(ts.protocol ?? '').toUpperCase() === 'UDP' || !!j.end?.sum?.jitter_ms;
  const ivs: J[] = (j.intervals ?? []).filter((i: J) => i.sum);
  if (!ivs.length) throw new Error('No intervals in this iperf3 output.');
  const mid = (i: J) => i.sum.end;
  const streamIds = [...new Set(ivs.flatMap((i) => (i.streams ?? []).map((s: J) => s.socket)))].slice(0, 8);
  const rates = ivs.filter((i) => !i.sum.omitted).map((i) => i.sum.bits_per_second / 1e6);
  const st = stats(rates);
  const end = j.end ?? {};
  const sent = end.sum_sent ?? end.sum, recv = end.sum_received ?? end.sum;
  const rows: { label: string; value: string; hint?: string }[] = [];
  if (recv) rows.push({ label: 'Received throughput', value: fmtRate(recv.bits_per_second), hint: `${fmtBytes(recv.bytes)} in ${sig(recv.seconds)} s` });
  if (sent && sent !== recv) rows.push({ label: 'Sent throughput', value: fmtRate(sent.bits_per_second), hint: `${fmtBytes(sent.bytes)}` });
  if (!recv) rows.push({ label: 'Average of intervals', value: `${sig(st.mean)} Mbit/s` });
  if (!udp && sent?.retransmits !== undefined) rows.push({ label: 'TCP retransmissions', value: String(sent.retransmits), hint: 'Segments the sender sent again: loss, or heavy reordering, on the path' });
  if (udp && end.sum) rows.push({ label: 'UDP loss', value: `${sig(end.sum.lost_percent ?? 0)} % (${end.sum.lost_packets ?? 0} of ${end.sum.packets ?? '?'})` }, { label: 'UDP jitter', value: `${sig(end.sum.jitter_ms ?? NaN)} ms`, hint: 'Measured by the receiver with the RFC 3550 estimator' });
  rows.push({ label: 'Per-interval rate', value: `mean ${sig(st.mean)}, min ${sig(st.min)}, max ${sig(st.max)}, standard deviation ${sig(st.sd)} Mbit/s`, hint: `${st.n} intervals${ivs.length > st.n ? ` (${ivs.length - st.n} omitted warm-up intervals left out)` : ''}` });
  rows.push({ label: 'Test', value: `${udp ? 'UDP' : 'TCP'}, ${ts.num_streams ?? streamIds.length} stream${(ts.num_streams ?? streamIds.length) === 1 ? '' : 's'}${ts.reverse ? ', reverse (server sends)' : ''}${ts.bidir ? ', bidirectional' : ''}${ts.duration ? `, ${ts.duration} s` : ''}` });
  const conn = j.start?.connected?.[0];
  if (conn) rows.push({ label: 'Connection', value: `${conn.local_host}:${conn.local_port} → ${conn.remote_host}:${conn.remote_port}` });
  if (end.cpu_utilization_percent) rows.push({ label: 'CPU use', value: `local ${sig(end.cpu_utilization_percent.host_total, 3)} %, remote ${sig(end.cpu_utilization_percent.remote_total, 3)} %`, hint: end.cpu_utilization_percent.host_total > 90 || end.cpu_utilization_percent.remote_total > 90 ? 'Near 100 %: the CPU may be the limit, not the network' : undefined });
  if (end.sender_tcp_congestion) rows.push({ label: 'Congestion control', value: `${end.sender_tcp_congestion} (sender), ${end.receiver_tcp_congestion ?? '?'} (receiver)` });
  if (j.error) rows.push({ label: 'Error', value: String(j.error) });

  const tput: Series[] = [{ name: 'Total', points: ivs.map((i) => [mid(i), i.sum.bits_per_second / 1e6]) }];
  if (streamIds.length > 1) for (const id of streamIds) tput.push({ name: `Stream ${id}`, points: ivs.map((i) => { const s = (i.streams ?? []).find((x: J) => x.socket === id && !x.sender === !i.sum.sender); return [mid(i), s ? s.bits_per_second / 1e6 : null]; }) });
  if (ivs.some((i) => i.sum_bidir_reverse)) tput.push({ name: 'Reverse direction', points: ivs.map((i) => [mid(i), i.sum_bidir_reverse ? i.sum_bidir_reverse.bits_per_second / 1e6 : null]) });
  const charts: Parameters<typeof chartOutput>[0] = [{ title: 'Throughput per interval', x: 'time, s', y: 'Mbit/s', series: tput }];
  if (!udp && ivs.some((i) => i.sum.retransmits !== undefined)) charts.push({ title: 'TCP retransmissions per interval', x: 'time, s', y: 'segments', series: [{ name: 'Retransmissions', points: ivs.map((i) => [mid(i), i.sum.retransmits ?? null]) }] });
  const rttPts = ivs.map((i) => { const r = (i.streams ?? []).filter((s: J) => s.rtt !== undefined).map((s: J) => s.rtt / 1000); return [mid(i), r.length ? r.reduce((a: number, b: number) => a + b, 0) / r.length : null] as [number, number | null]; });
  if (rttPts.some((p) => p[1] !== null)) charts.push({ title: 'Smoothed RTT reported by the sender (mean of streams)', x: 'time, s', y: 'ms', series: [{ name: 'RTT', points: rttPts }] });
  const cwnd = ivs.map((i) => { const c = (i.streams ?? []).filter((s: J) => s.snd_cwnd !== undefined).map((s: J) => s.snd_cwnd / 1024); return [mid(i), c.length ? c.reduce((a: number, b: number) => a + b, 0) : null] as [number, number | null]; });
  if (cwnd.some((p) => p[1] !== null)) charts.push({ title: 'Congestion window (sum of streams)', x: 'time, s', y: 'KiB', series: [{ name: 'cwnd', points: cwnd }] });
  if (udp && ivs.some((i) => i.sum.jitter_ms !== undefined)) {
    charts.push({ title: 'UDP jitter per interval', x: 'time, s', y: 'ms', series: [{ name: 'Jitter', points: ivs.map((i) => [mid(i), i.sum.jitter_ms ?? null]) }] });
    charts.push({ title: 'UDP loss per interval', x: 'time, s', y: '%', series: [{ name: 'Loss', points: ivs.map((i) => [mid(i), i.sum.lost_percent ?? null]) }] });
  }
  return { kind: 'multi', parts: [
    { title: 'Summary', output: { kind: 'kv', hero: true, rows } },
    chartPart('Charts', charts, 'iperf3.html'),
    { title: 'Intervals', output: { kind: 'table', filename: 'iperf3-intervals.csv',
      columns: ['Start (s)', 'End (s)', 'Bytes', 'Mbit/s', udp ? 'Jitter (ms)' : 'Retransmits', udp ? 'Lost %' : 'RTT (ms)', 'Omitted'],
      rows: ivs.map((i, k) => [+i.sum.start.toFixed(3), +i.sum.end.toFixed(3), i.sum.bytes, +(i.sum.bits_per_second / 1e6).toFixed(3), udp ? i.sum.jitter_ms ?? '' : i.sum.retransmits ?? '', udp ? i.sum.lost_percent ?? '' : rttPts[k][1] !== null ? +(rttPts[k][1] as number).toFixed(3) : '', i.sum.omitted ? 'yes' : '']) } },
  ] };
}
