/** The capture viewer (pcap-viewer.ts): read, decode, filter and summarise a pcap or pcapng file. */
import { Idle, type Output, type RunContext } from '~/core/types';
import { decode, type Summary } from './_packet';
import { LINKTYPES, readCapture, type CaptureInfo } from './_pcap';
import { chartOutput, niceTicks } from './_chart';
import { fmtBytes, fmtRate, sig } from './_linkRun';

export const MAX_FILE = 512 * 1024 * 1024;
export const MAX_PACKETS = 2_000_000;
const MAX_ROWS = 200_000;
const MAX_HINTS = 20_000;

/* ---------- filter ---------- */
type Pred = (s: Summary) => boolean;
function ipToNum(t: string): number | null { const m = t.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/); return m ? ((+m[1] << 24) | (+m[2] << 16) | (+m[3] << 8) | +m[4]) >>> 0 : null; }

/**
 * A small subset of capture-filter words, all of which must match: tcp, udp, icmp, icmpv6, arp, dns, http,
 * tls, gtp, vxlan, gre, esp, ipv4, ipv6; host X; port N; src/dst [host] X; src/dst port N; net A.B.C.D/N; "not" before any of them.
 */
export function parseFilter(src: string): Pred {
  const t = src.trim().toLowerCase().split(/\s+/).filter((w) => w && w !== 'and' && w !== '&&');
  if (!t.length) return () => true;
  const preds: Pred[] = [];
  for (let i = 0; i < t.length; i++) {
    let neg = false;
    if (t[i] === 'not' || t[i] === '!') { neg = true; i++; }
    const w = t[i];
    if (w === undefined) throw new Error('"not" needs something after it.');
    let p: Pred;
    const arg = () => { const a = t[++i]; if (a === undefined) throw new Error(`"${w}" needs a value after it.`); return a; };
    const has = (name: string): Pred => (s) => s.layers.some((l) => l.toLowerCase().replace(/^inner /, '') === name) || s.app.toLowerCase() === name;
    // tcpdump style: "src host X", "dst port N"; a bare "src X" means a host.
    const dir = w === 'src' || w === 'dst' ? w : null;
    const kind = dir ? (['host', 'port'].includes(t[i + 1]) ? t[++i] : 'host') : w;
    if (kind === 'host' && (dir || w === 'host')) { const a = arg(); p = dir === 'src' ? (s) => s.src === a : dir === 'dst' ? (s) => s.dst === a : (s) => s.src === a || s.dst === a; }
    else if (kind === 'port') {
      const n = Number(arg());
      if (!Number.isInteger(n)) throw new Error('"port" needs a number.');
      p = dir === 'src' ? (s) => s.sport === n : dir === 'dst' ? (s) => s.dport === n : (s) => s.sport === n || s.dport === n;
    }
    else if (w === 'net') {
      const [a, l] = arg().split('/'), base = ipToNum(a), len = Number(l ?? 32);
      if (base === null || !(len >= 0 && len <= 32)) throw new Error('"net" needs an IPv4 prefix such as 10.0.0.0/8.');
      const mask = len === 0 ? 0 : (0xffffffff << (32 - len)) >>> 0;
      const inNet = (x?: string) => { const n = x ? ipToNum(x) : null; return n !== null && ((n & mask) >>> 0) === ((base & mask) >>> 0); };
      p = (s) => inNet(s.src) || inNet(s.dst);
    } else if (['tcp', 'udp', 'icmp', 'icmpv6', 'arp', 'dns', 'http', 'tls', 'gre', 'esp', 'vxlan', 'ipv4', 'ipv6', 'mpls', 'sctp'].includes(w)) p = has(w);
    else if (w === 'gtp' || w === 'gtpu' || w === 'gtp-u') p = has('gtp-u');
    else if (w === 'vlan') p = has('802.1q');
    else throw new Error(`"${w}" is not understood. Use words such as: tcp, udp, dns, host 10.0.0.1, port 443, net 10.0.0.0/8, not arp.`);
    preds.push(neg ? (s) => !p(s) : p);
  }
  return (s) => preds.every((p) => p(s));
}

/* ---------- TCP analysis ---------- */
interface Dir { base?: number; maxEnd?: number; holes: { lo: number; hi: number; t: number }[]; lastAck?: number; lastWin?: number; dup: number }
export interface Flow {
  key: string; proto: string; a: string; b: string; pktsAB: number; bytesAB: number; pktsBA: number; bytesBA: number; first: number; last: number;
  retrans: number; ooo: number; lost: number; dupAcks: number; zeroWin: number; synT?: number; synAckT?: number; irtt?: number; dirs: [Dir, Dir];
}
export interface Hint { n: number; t: number; flow: string; kind: string; detail: string }

const ep = (addr?: string, port?: number) => (port === undefined ? addr ?? '?' : addr?.includes(':') ? `[${addr}]:${port}` : `${addr}:${port}`);

export function flowKey(s: Summary): { key: string; dir: 0 | 1; a: string; b: string; proto: string } {
  const proto = s.tcp ? 'TCP' : s.layers.includes('UDP') ? 'UDP' : s.proto;
  const x = ep(s.src, s.sport), y = ep(s.dst, s.dport);
  return x <= y ? { key: `${proto} ${x} ${y}`, dir: 0, a: x, b: y, proto } : { key: `${proto} ${y} ${x}`, dir: 1, a: y, b: x, proto };
}

function tcpTrack(f: Flow, dir: 0 | 1, s: Summary, n: number, t: number, hint: (h: Hint) => void) {
  const tcp = s.tcp!;
  const d = f.dirs[dir], rev = f.dirs[1 - dir];
  const SYN = tcp.flags & 2, FIN = tcp.flags & 1, RST = tcp.flags & 4, ACK = tcp.flags & 16;
  if (SYN && !ACK) f.synT ??= t;
  if (SYN && ACK && f.synT !== undefined) f.synAckT ??= t;
  if (!SYN && ACK && f.synAckT !== undefined && f.irtt === undefined && f.synT !== undefined) f.irtt = t - f.synT;
  if (d.base === undefined || SYN) d.base = tcp.seq;
  const rel = (tcp.seq - d.base + 4294967296) % 4294967296;
  const len = tcp.payload + (SYN ? 1 : 0) + (FIN ? 1 : 0);
  if (len > 0 && !RST) {
    const end = rel + len;
    if (d.maxEnd === undefined || SYN) d.maxEnd = end;
    else if (rel > d.maxEnd) {
      f.lost++;
      hint({ n, t, flow: f.key, kind: 'Previous segment not captured', detail: `${rel - d.maxEnd} bytes missing before seq ${tcp.seq}: lost before the capture point, or dropped by the capture` });
      d.holes.push({ lo: d.maxEnd, hi: rel, t });
      if (d.holes.length > 256) d.holes.shift();
      d.maxEnd = end;
    } else if (rel === d.maxEnd) d.maxEnd = end;
    else {
      const hole = d.holes.findIndex((h) => rel < h.hi && end > h.lo);
      // Filled soon after the gap: reordered on the way. Filled later: a retransmission of a segment lost upstream.
      const threshold = Math.max(0.003, f.irtt ?? 0);
      if (hole >= 0 && t - d.holes[hole].t < threshold) { f.ooo++; hint({ n, t, flow: f.key, kind: 'Out of order', detail: `seq ${tcp.seq}, ${tcp.payload} bytes, arrived ${sig((t - d.holes[hole].t) * 1000, 3)} ms after later data` }); }
      else { f.retrans++; hint({ n, t, flow: f.key, kind: hole >= 0 ? 'Retransmission (of a segment lost before the capture point)' : 'Retransmission', detail: `seq ${tcp.seq}, ${tcp.payload} bytes` }); }
      if (hole >= 0) {
        const h = d.holes[hole];
        const keep = [] as typeof d.holes;
        if (rel > h.lo) keep.push({ lo: h.lo, hi: rel, t: h.t });
        if (end < h.hi) keep.push({ lo: end, hi: h.hi, t: h.t });
        d.holes.splice(hole, 1, ...keep);
      }
      if (end > d.maxEnd) d.maxEnd = end;
    }
  }
  // Duplicate ACK: a pure ACK repeating the last ACK number and window (RFC 5681 2).
  if (ACK && !SYN && !FIN && !RST && tcp.payload === 0) {
    if (d.lastAck === tcp.ack && d.lastWin === tcp.win && rev.maxEnd !== undefined && rev.base !== undefined && (tcp.ack - rev.base + 4294967296) % 4294967296 < rev.maxEnd) {
      d.dup++; f.dupAcks++;
      hint({ n, t, flow: f.key, kind: d.dup >= 3 ? 'Duplicate ACK (3 or more: fast retransmit expected)' : 'Duplicate ACK', detail: `#${d.dup} ack ${tcp.ack}` });
    } else d.dup = 0;
  }
  if (ACK) { d.lastAck = tcp.ack; d.lastWin = tcp.win; }
  if (tcp.win === 0 && !RST && !SYN) { f.zeroWin++; hint({ n, t, flow: f.key, kind: 'Zero window', detail: 'The receiver has no buffer space: the sender must stop' }); }
}

export interface Analysis {
  cap: CaptureInfo; total: number; shown: number; bytes: number; first: number; last: number;
  rows: (string | number)[][]; flows: Map<string, Flow>; protocols: Map<string, { pkts: number; bytes: number }>; hints: Hint[]; errors: number; errorKinds: Map<string, number>;
  times: number[]; sizes: number[]; flowOf: string[]; truncatedPackets: number;
}

export function analyse(cap: CaptureInfo, filter: Pred): Analysis {
  const flows = new Map<string, Flow>(), protocols = new Map<string, { pkts: number; bytes: number }>(), errorKinds = new Map<string, number>();
  const rows: (string | number)[][] = [], hints: Hint[] = [], times: number[] = [], sizes: number[] = [], flowOf: string[] = [];
  let shown = 0, bytes = 0, errors = 0, truncatedPackets = 0, prevTs = 0;
  const t0 = cap.packets.find((p) => isFinite(p.ts))?.ts ?? 0;
  let first = Infinity, last = -Infinity;
  for (const p of cap.packets) {
    const ts = isFinite(p.ts) ? p.ts : prevTs;
    prevTs = ts;
    const lt = LINKTYPES[p.linktype];
    const s = lt ? decode(p.data, lt.start, false).summary : { layers: [`Link type ${p.linktype}`], proto: `Link type ${p.linktype}`, app: '', info: 'Link type not supported', errors: [] } as Summary;
    if (!filter(s)) continue;
    shown++; bytes += p.len;
    if (p.caplen < p.len) truncatedPackets++;
    const t = ts - t0;
    if (t < first) first = t;
    if (t > last) last = t;
    const path = s.layers.filter((l) => !/^Link type/.test(l)).join(' / ') || s.proto;
    const pr = protocols.get(path) ?? { pkts: 0, bytes: 0 };
    pr.pkts++; pr.bytes += p.len; protocols.set(path, pr);
    // Only the first problem of each packet counts towards the error total.
    const realErrors = s.errors.filter((e) => !/checksum offload/.test(e));
    if (realErrors.length) { errors++; for (const e of realErrors) { const k = e.replace(/\d+/g, 'N'); errorKinds.set(k, (errorKinds.get(k) ?? 0) + 1); } }
    let key = '';
    if (s.src !== undefined && s.ipVersion !== undefined) {
      const fk = flowKey(s);
      key = fk.key;
      let f = flows.get(fk.key);
      if (!f) { f = { key: fk.key, proto: fk.proto, a: fk.a, b: fk.b, pktsAB: 0, bytesAB: 0, pktsBA: 0, bytesBA: 0, first: t, last: t, retrans: 0, ooo: 0, lost: 0, dupAcks: 0, zeroWin: 0, dirs: [{ holes: [], dup: 0 }, { holes: [], dup: 0 }] }; flows.set(fk.key, f); }
      if (fk.dir === 0) { f.pktsAB++; f.bytesAB += p.len; } else { f.pktsBA++; f.bytesBA += p.len; }
      f.last = t;
      if (s.tcp) tcpTrack(f, fk.dir, s, p.n, t, (h) => { if (hints.length < MAX_HINTS) hints.push(h); });
    }
    times.push(t); sizes.push(p.len); flowOf.push(key);
    if (rows.length < MAX_ROWS) rows.push([p.n, +t.toFixed(6), s.src ?? '', s.dst ?? '', s.app || s.proto, p.len, s.info + (realErrors.length ? `  [${realErrors[0]}]` : '')]);
  }
  return { cap, total: cap.packets.length, shown, bytes, first: isFinite(first) ? first : 0, last: isFinite(last) ? last : 0, rows, flows, protocols, hints, errors, errorKinds, times, sizes, flowOf, truncatedPackets };
}

function binSize(duration: number, choice: string): number {
  if (choice !== 'auto') return Number(choice);
  const raw = Math.max(duration / 120, 0.001);
  return niceTicks(0, raw * 5, 5)[1] || raw;
}

export function throughputSeries(a: Analysis, bin: number, top = 5) {
  const nb = Math.min(5000, Math.max(1, Math.ceil((a.last - a.first) / bin + 1e-9)));
  const best = [...a.flows.values()].sort((x, y) => (y.bytesAB + y.bytesBA) - (x.bytesAB + x.bytesBA)).slice(0, top).map((f) => f.key);
  const idx = new Map(best.map((k, i) => [k, i]));
  const sums = Array.from({ length: best.length + 1 }, () => new Float64Array(nb));
  for (let i = 0; i < a.times.length; i++) {
    const b = Math.min(nb - 1, Math.floor((a.times[i] - a.first) / bin));
    sums[0][b] += a.sizes[i];
    const fi = idx.get(a.flowOf[i]);
    if (fi !== undefined) sums[fi + 1][b] += a.sizes[i];
  }
  const toPts = (arr: Float64Array) => Array.from(arr, (v, i) => [a.first + i * bin, (v * 8) / bin / 1e6] as [number, number]);
  return [{ name: 'All shown traffic', points: toPts(sums[0]) }, ...best.map((k, i) => ({ name: k, points: toPts(sums[i + 1]) }))];
}

export async function runPcap(ctx: RunContext): Promise<Output> {
  const file = ctx.files.file?.[0];
  if (!file) throw new Idle('Choose a pcap or pcapng file');
  if (file.size > MAX_FILE) throw new Error(`The file is ${fmtBytes(file.size)}; the viewer reads up to ${fmtBytes(MAX_FILE)}. Cut it first, for example: editcap -c 1000000 in.pcapng out.pcapng, or filter it with tshark.`);
  const cap = readCapture(await file.arrayBuffer(), MAX_PACKETS);
  const a = analyse(cap, parseFilter(String(ctx.opt.filter ?? '')));
  const dur = a.last - a.first;
  const bin = binSize(dur, String(ctx.opt.bin ?? 'auto'));
  const flows = [...a.flows.values()].sort((x, y) => (y.bytesAB + y.bytesBA) - (x.bytesAB + x.bytesBA));
  const tcpProblems = flows.reduce((n, f) => n + f.retrans + f.ooo + f.lost, 0);
  const csvName = file.name.replace(/\.[^.]+$/, '');
  return { kind: 'multi', parts: [
    { title: 'Summary', output: { kind: 'kv', rows: [
      { label: 'Packets', value: `${a.shown.toLocaleString('en-US')}${a.shown !== a.total ? ` of ${a.total.toLocaleString('en-US')} (filtered)` : ''}`, hint: a.total >= MAX_PACKETS ? `Only the first ${MAX_PACKETS.toLocaleString('en-US')} packets were read.` : undefined },
      { label: 'Bytes (on the wire)', value: fmtBytes(a.bytes) },
      { label: 'Duration', value: `${sig(dur, 6)} s` },
      { label: 'Average rate', value: dur > 0 ? fmtRate((a.bytes * 8) / dur) : '-', hint: dur > 0 ? `${sig(a.shown / dur)} packets/s` : undefined },
      { label: 'Conversations', value: String(a.flows.size) },
      { label: 'TCP retransmissions, out of order, gaps', value: `${flows.reduce((n, f) => n + f.retrans, 0)}, ${flows.reduce((n, f) => n + f.ooo, 0)}, ${flows.reduce((n, f) => n + f.lost, 0)}`, hint: tcpProblems ? 'See the TCP hints tab' : 'None seen' },
      { label: 'File', value: `${cap.format}${cap.nanos ? ' (nanosecond)' : ''}, ${cap.linktypes.map((l) => LINKTYPES[l]?.name ?? `link type ${l}`).join(', ')}`, hint: cap.truncatedFile ? 'The file ends in the middle of a packet: it was cut short.' : undefined },
      ...(a.truncatedPackets ? [{ label: 'Packets cut by the snap length', value: a.truncatedPackets.toLocaleString('en-US'), hint: 'Payloads are incomplete; checksums of those packets are not checked.' }] : []),
      ...(a.errors ? [{ label: 'Packets with decoding problems', value: a.errors.toLocaleString('en-US'), hint: [...a.errorKinds].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k, n]) => `${k} (${n})`).join('; ') }] : []),
    ] } },
    { title: 'Packets', output: { kind: 'table', filename: `${csvName}-packets.csv`, columns: ['No.', 'Time (s)', 'Source', 'Destination', 'Protocol', 'Length', 'Info'], rows: a.rows } },
    { title: 'Conversations', output: { kind: 'table', filename: `${csvName}-conversations.csv`,
      columns: ['Protocol', 'Endpoint A', 'Endpoint B', 'Packets A→B', 'Bytes A→B', 'Packets B→A', 'Bytes B→A', 'Start (s)', 'Duration (s)', 'Mbit/s A→B', 'Mbit/s B→A', 'Handshake RTT (ms)', 'Retransmissions', 'Out of order', 'Gaps', 'Dup ACKs', 'Zero windows'],
      rows: flows.map((f) => { const d = f.last - f.first; const r = (x: number) => (d > 0 ? +((x * 8) / d / 1e6).toFixed(3) : ''); return [f.proto, f.a, f.b, f.pktsAB, f.bytesAB, f.pktsBA, f.bytesBA, +f.first.toFixed(6), +d.toFixed(6), r(f.bytesAB), r(f.bytesBA), f.irtt !== undefined ? +(f.irtt * 1000).toFixed(3) : '', f.retrans, f.ooo, f.lost, f.dupAcks, f.zeroWin]; }) } },
    { title: 'Protocols', output: { kind: 'table', filename: `${csvName}-protocols.csv`, columns: ['Layers', 'Packets', '% of packets', 'Bytes', '% of bytes'],
      rows: [...a.protocols].sort((x, y) => y[1].bytes - x[1].bytes).map(([k, v]) => [k, v.pkts, +((100 * v.pkts) / Math.max(1, a.shown)).toFixed(2), v.bytes, +((100 * v.bytes) / Math.max(1, a.bytes)).toFixed(2)]) } },
    { title: 'Throughput', output: chartOutput([{ title: `Throughput over time (${sig(bin * 1000, 3)} ms bins), the five largest conversations`, x: 'time, s', y: 'Mbit/s', series: throughputSeries(a, bin) }], `${csvName}-throughput.html`) },
    { title: `TCP hints (${a.hints.length})`, output: { kind: 'table', filename: `${csvName}-tcp-hints.csv`, columns: ['No.', 'Time (s)', 'Conversation', 'Hint', 'Detail'], rows: a.hints.map((h) => [h.n, +h.t.toFixed(6), h.flow, h.kind, h.detail]) } },
  ] };
}
