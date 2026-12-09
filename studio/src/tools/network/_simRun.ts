/** Queueing formulas, a bottleneck link simulation and the impairment profile builder (network-simulators.ts). */
import { Idle, type KvRow, type Output, type RunContext } from '~/core/types';
import { chartOutput, type Series } from './_chart';
import { RATE_UNITS, fmtRate, fmtTime, mathis, pos, sig } from './_linkRun';
import { stats } from './_resultsRun';

/* ---------- queueing theory ---------- */
/** M/M/1 (Kleinrock, Queueing Systems Vol. 1, 1975, ch. 3): ρ = λ/μ, L = ρ/(1−ρ), W = 1/(μ−λ), Lq = ρ²/(1−ρ), Wq = ρ/(μ−λ). */
export function mm1(lambda: number, mu: number) {
  const rho = lambda / mu;
  if (rho >= 1) return { rho, L: Infinity, Lq: Infinity, W: Infinity, Wq: Infinity };
  return { rho, L: rho / (1 - rho), Lq: (rho * rho) / (1 - rho), W: 1 / (mu - lambda), Wq: rho / (mu - lambda) };
}
/** M/D/1 by the Pollaczek-Khinchine formula with zero service-time variance: Lq = ρ²/(2(1−ρ)), Wq = ρ/(2μ(1−ρ)). */
export function md1(lambda: number, mu: number) {
  const rho = lambda / mu;
  if (rho >= 1) return { rho, L: Infinity, Lq: Infinity, W: Infinity, Wq: Infinity };
  const Lq = (rho * rho) / (2 * (1 - rho)), Wq = rho / (2 * mu * (1 - rho));
  return { rho, Lq, Wq, W: Wq + 1 / mu, L: Lq + rho };
}
/** M/M/1/K: at most K packets in the system (queue plus the one in service). Blocking P_K = (1−ρ)ρ^K / (1−ρ^(K+1)). */
export function mm1k(lambda: number, mu: number, K: number) {
  const rho = lambda / mu;
  let L: number, pK: number;
  if (Math.abs(rho - 1) < 1e-12) { pK = 1 / (K + 1); L = K / 2; }
  else {
    pK = ((1 - rho) * rho ** K) / (1 - rho ** (K + 1));
    L = rho / (1 - rho) - ((K + 1) * rho ** (K + 1)) / (1 - rho ** (K + 1));
  }
  const lambdaEff = lambda * (1 - pK), W = L / lambdaEff;
  return { rho, pK, L, W, Wq: W - 1 / mu, throughput: lambdaEff };
}

const kv = (rows: KvRow[], hero = true): Output => ({ kind: 'kv', hero, rows });
const rateOpt = (o: Record<string, unknown>, id: string, label: string) => pos(o[id], label) * (RATE_UNITS[String(o[`${id}Unit`] ?? 'mbps')] ?? 1e6);

export function runQueue(ctx: RunContext): Output {
  const o = ctx.opt;
  const C = rateOpt(o, 'rate', 'the link rate'), size = pos(o.size, 'the mean packet size');
  const mu = C / (size * 8);
  const lambda = o.by === 'pps' ? pos(o.pps, 'the arrival rate') : rateOpt(o, 'load', 'the offered load') / (size * 8);
  const K = Math.max(1, Math.round(pos(o.buffer, 'the buffer')));
  const a = mm1(lambda, mu), d = md1(lambda, mu), k = mm1k(lambda, mu, K);
  const ms = (s: number) => (isFinite(s) ? fmtTime(s) : 'Unbounded (load ≥ capacity)');
  const pts = (f: (l: number, m: number) => { W: number }) => Array.from({ length: 99 }, (_, i) => { const r = (i + 1) / 100; return [r * 100, f(r * mu, mu).W * 1000] as [number, number]; });
  return { kind: 'multi', parts: [
    { title: 'Result', output: kv([
      { label: 'Utilisation ρ', value: `${sig(a.rho * 100)} %`, hint: `λ = ${sig(lambda)} packets/s, μ = ${sig(mu)} packets/s` },
      { label: 'Mean delay, M/M/1', value: ms(a.W), hint: 'Random (exponential) packet sizes: W = 1/(μ − λ)' },
      { label: 'Mean delay, M/D/1', value: ms(d.W), hint: 'Fixed packet size: Pollaczek-Khinchine, Wq = ρ/(2μ(1 − ρ))' },
      { label: 'Mean queue wait, M/M/1 / M/D/1', value: `${ms(a.Wq)} / ${ms(d.Wq)}` },
      { label: 'Mean packets queued, M/M/1 / M/D/1', value: `${sig(a.Lq)} / ${sig(d.Lq)}` },
      { label: `Loss with a ${K}-packet buffer (M/M/1/K)`, value: `${sig(k.pK * 100)} %`, hint: `Mean delay ${fmtTime(k.W)}, carried ${fmtRate(k.throughput * size * 8)}` },
      { label: 'Transmission time per packet', value: fmtTime(1 / mu) },
    ]) },
    { title: 'Delay vs load', output: chartOutput([{ title: 'Mean delay through the link against utilisation', x: 'utilisation, %', y: 'ms', series: [{ name: 'M/M/1', points: pts(mm1) }, { name: 'M/D/1', points: pts(md1) }], markers: a.rho < 1 ? [{ x: a.rho * 100, label: 'Your load' }] : [] }], 'queue.html') },
  ] };
}

/* ---------- bottleneck simulation ---------- */
/** Mulberry32: a small seeded PRNG so a run can be repeated exactly. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

/** Binary min-heap of events by time; events at the same time come out in the order they were pushed (so a burst keeps its order). */
class Heap<T extends { t: number }> {
  private a: { e: T; k: number }[] = [];
  private n = 0;
  private less = (x: { e: T; k: number }, y: { e: T; k: number }) => x.e.t < y.e.t || (x.e.t === y.e.t && x.k < y.k);
  push(e: T) {
    const a = this.a, x = { e, k: this.n++ };
    let i = a.length;
    a.push(x);
    while (i > 0) { const p = (i - 1) >> 1; if (!this.less(x, a[p])) break; a[i] = a[p]; i = p; }
    a[i] = x;
  }
  pop(): T | undefined {
    const a = this.a, top = a[0], last = a.pop();
    if (!a.length || !last) return top?.e;
    let i = 0;
    for (;;) {
      const l = 2 * i + 1, r = l + 1;
      let m = i, best = last;
      if (l < a.length && this.less(a[l], best)) { m = l; best = a[l]; }
      if (r < a.length && this.less(a[r], best)) m = r;
      if (m === i) break;
      a[i] = a[m]; i = m;
    }
    a[i] = last;
    return top.e;
  }
  get size() { return this.a.length; }
}

export interface SimParams {
  rateBps: number; baseRttS: number; lossP: number; jitterS: number; bufferBytes: number; durationS: number;
  flows: number; kind: 'tcp' | 'udp'; udpBps?: number; mss: number; rwndPkts?: number; seed: number; noReorder: boolean; binS: number;
}
export interface SimResult {
  bins: { t: number; goodput: number; queueMs: number; rtt: number | null; cwnd: number | null }[];
  delivered: number; sent: number; dropsQueue: number; dropsRandom: number; rtts: number[]; retrans: number; timeouts: number; maxQueue: number;
}

type Ev = { t: number; k: 0 | 1 | 2 | 3 | 4; f: number; seq: number; sentAt: number; size: number };
// k: 0 = arrives at the bottleneck, 1 = leaves it, 2 = reaches the receiver, 3 = ACK reaches the sender, 4 = timer (UDP send or RTO check)

export function simulate(p: SimParams): SimResult {
  const r = rng(p.seed);
  const hdr = 40, pkt = p.mss + hdr;
  const svc = (pkt * 8) / p.rateBps;
  const ev = new Heap<Ev>();
  const nb = Math.max(1, Math.ceil(p.durationS / p.binS));
  const bins = Array.from({ length: nb }, (_, i) => ({ t: (i + 0.5) * p.binS, bytes: 0, qSum: 0, qN: 0, rtts: [] as number[], cwnd: null as number | null }));
  const binOf = (t: number) => Math.min(nb - 1, Math.floor(t / p.binS));
  const res: SimResult = { bins: [], delivered: 0, sent: 0, dropsQueue: 0, dropsRandom: 0, rtts: [], retrans: 0, timeouts: 0, maxQueue: 0 };
  // Bottleneck queue (bytes waiting, including the packet in service).
  let qBytes = 0, busyUntil = 0;
  const lastArrival: number[] = Array(p.flows).fill(0);
  // TCP state per flow.
  const F = Array.from({ length: p.flows }, () => ({ cwnd: 10, ssth: Infinity, next: 0, outstanding: new Map<number, { t: number; idx: number }>(), sendIdx: 0, highIdx: -1, recover: -1, srtt: 0, rttvar: 0, rto: 1, lastProgress: 0, lost: [] as number[], received: new Set<number>(), retx: new Set<number>() }));
  const enqueue = (t: number, f: number, seq: number, sentAt: number) => { ev.push({ t, k: 0, f, seq, sentAt, size: pkt }); res.sent++; };
  const trySend = (t: number, f: number) => {
    const s = F[f];
    const limit = Math.min(s.cwnd, p.rwndPkts ?? Infinity);
    while (s.outstanding.size < Math.floor(limit)) {
      let seq: number;
      if (s.lost.length) { seq = s.lost.shift()!; s.retx.add(seq); res.retrans++; } else seq = s.next++;
      s.outstanding.set(seq, { t, idx: s.sendIdx++ });
      enqueue(t, f, seq, t);
    }
  };
  if (p.kind === 'tcp') for (let f = 0; f < p.flows; f++) { const t0 = (f * p.baseRttS) / Math.max(1, p.flows); ev.push({ t: t0, k: 4, f, seq: 0, sentAt: 0, size: 0 }); F[f].lastProgress = t0; }
  else ev.push({ t: 0, k: 4, f: 0, seq: 0, sentAt: 0, size: 0 });
  let udpSeq = 0;
  const udpGap = p.kind === 'udp' ? (pkt * 8) / (p.udpBps ?? p.rateBps) : 0;
  let guard = 0;
  while (ev.size) {
    const e = ev.pop()!;
    if (e.t > p.durationS) break;
    if (++guard > 40_000_000) throw new Error('The simulation is too large: shorten it or lower the rate.');
    const b = bins[binOf(e.t)];
    if (e.k === 0) {
      if (qBytes + e.size > p.bufferBytes + pkt) { res.dropsQueue++; continue; }
      qBytes += e.size;
      res.maxQueue = Math.max(res.maxQueue, qBytes);
      const start = Math.max(e.t, busyUntil);
      busyUntil = start + svc;
      ev.push({ ...e, t: busyUntil, k: 1 });
    } else if (e.k === 1) {
      qBytes -= e.size;
      b.qSum += (qBytes * 8) / p.rateBps; b.qN++;
      if (r() < p.lossP) { res.dropsRandom++; continue; }
      let at = e.t + p.baseRttS / 2 + (p.jitterS > 0 ? Math.abs(gauss(r)) * p.jitterS : 0);
      if (p.noReorder) { at = Math.max(at, lastArrival[e.f]); lastArrival[e.f] = at; }
      ev.push({ ...e, t: at, k: 2 });
    } else if (e.k === 2) {
      if (p.kind === 'udp') { res.delivered++; b.bytes += p.mss; b.rtts.push((e.t - e.sentAt) * 1000); continue; }
      const s = F[e.f];
      if (!s.received.has(e.seq)) { s.received.add(e.seq); res.delivered++; b.bytes += p.mss; }
      ev.push({ ...e, t: e.t + p.baseRttS / 2, k: 3 });
    } else if (e.k === 3) {
      const s = F[e.f];
      if (!s.outstanding.has(e.seq)) continue;
      const { t: sent, idx } = s.outstanding.get(e.seq)!;
      s.outstanding.delete(e.seq);
      s.lastProgress = e.t;
      if (!s.retx.has(e.seq)) {
        // RFC 6298 RTT estimator.
        const m = e.t - sent;
        if (!s.srtt) { s.srtt = m; s.rttvar = m / 2; } else { s.rttvar = 0.75 * s.rttvar + 0.25 * Math.abs(s.srtt - m); s.srtt = 0.875 * s.srtt + 0.125 * m; }
        s.rto = Math.max(0.2, s.srtt + 4 * s.rttvar);
        b.rtts.push(m * 1000); res.rtts.push(m * 1000);
      }
      if (idx > s.highIdx) s.highIdx = idx;
      // Loss detection by later deliveries, as SACK with a duplicate threshold of 3 does (RFC 6675): a packet is lost
      // once three packets sent after it have been acknowledged. Counting by send order, not sequence number, so a
      // retransmission is judged by what was sent after it. The map keeps send order, so stop at the first one still in time.
      let lossNow = false;
      for (const [q, o] of s.outstanding) {
        if (o.idx >= s.highIdx - 2) break;
        s.outstanding.delete(q); s.lost.push(q); lossNow = true;
      }
      if (lossNow) {
        s.lost.sort((x, y) => x - y);
        const first = s.lost[0];
        if (first > s.recover) { s.ssth = Math.max(s.cwnd / 2, 2); s.cwnd = s.ssth; s.recover = s.next - 1; }
      } else if (e.seq > s.recover) s.cwnd += s.cwnd < s.ssth ? 1 : 1 / s.cwnd;
      if (e.f === 0) b.cwnd = s.cwnd;
      trySend(e.t, e.f);
    } else {
      if (p.kind === 'udp') {
        enqueue(e.t, 0, udpSeq++, e.t);
        ev.push({ ...e, t: e.t + udpGap });
        continue;
      }
      const s = F[e.f];
      // Retransmission timeout (RFC 6298): everything outstanding is taken as lost, start again from one packet.
      if (s.outstanding.size && e.t - s.lastProgress >= s.rto) {
        res.timeouts++;
        for (const [q] of s.outstanding) s.lost.push(q);
        s.outstanding.clear(); s.lost.sort((x, y) => x - y);
        s.ssth = Math.max(s.cwnd / 2, 2); s.cwnd = 1; s.recover = s.next - 1; s.rto = Math.min(60, s.rto * 2); s.lastProgress = e.t;
      }
      trySend(e.t, e.f);
      ev.push({ ...e, t: e.t + Math.max(0.01, s.rto / 4) });
    }
  }
  res.bins = bins.map((x) => ({ t: x.t, goodput: (x.bytes * 8) / p.binS, queueMs: x.qN ? (x.qSum / x.qN) * 1000 : 0, rtt: x.rtts.length ? x.rtts.reduce((a, c) => a + c, 0) / x.rtts.length : null, cwnd: x.cwnd }));
  // Carry the last known cwnd across bins with no ACK.
  let last: number | null = null;
  for (const x of res.bins) { if (x.cwnd === null) x.cwnd = last; else last = x.cwnd; }
  return res;
}

export function runSim(ctx: RunContext): Output {
  const o = ctx.opt;
  const rate = rateOpt(o, 'rate', 'the bottleneck rate'), rtt = pos(o.rtt, 'the base RTT', true) / 1000, dur = pos(o.duration, 'the duration');
  const mss = 1460, pkt = 1500;
  const bufBytes = o.bufUnit === 'ms' ? (rate * pos(o.buffer, 'the buffer', true)) / 1000 / 8 : pos(o.buffer, 'the buffer', true) * pkt;
  const kind = o.traffic === 'udp' ? 'udp' : 'tcp';
  const udpBps = kind === 'udp' ? rateOpt(o, 'udpRate', 'the UDP send rate') : undefined;
  const packets = ((kind === 'udp' ? Math.max(udpBps!, rate) : rate) * dur) / (pkt * 8);
  if (packets > 3_000_000) throw new Error(`That is about ${Math.round(packets / 1e6)} million packets. Shorten the run to ${sig((3_000_000 * pkt * 8) / rate, 2)} s or less at this rate.`);
  const flows = Math.max(1, Math.min(16, Math.round(Number(o.flows) || 1)));
  const lossP = pos(o.loss, 'the loss rate', true) / 100;
  const params: SimParams = { rateBps: rate, baseRttS: rtt, lossP, jitterS: pos(o.jitter, 'the jitter', true) / 1000, bufferBytes: bufBytes, durationS: dur, flows, kind, udpBps, mss,
    rwndPkts: o.rwnd ? Math.max(1, Math.floor((pos(o.rwnd, 'the receive window') * 1024) / mss)) : undefined, seed: Math.round(Number(o.seed) || 1), noReorder: o.reorder !== true, binS: Math.max(dur / 200, 0.001) };
  const s = simulate(params);
  const goodput = (s.delivered * mss * 8) / dur;
  const st = stats(s.rtts.length ? s.rtts : s.bins.filter((b) => b.rtt !== null).map((b) => b.rtt as number));
  const bdpPk = (rate * rtt) / 8 / pkt;
  const series = (f: (b: SimResult['bins'][number]) => number | null): Series['points'] => s.bins.map((b) => [b.t, f(b)]);
  const charts = [
    { title: 'Goodput', x: 'time, s', y: 'Mbit/s', series: [{ name: 'Goodput', points: series((b) => b.goodput / 1e6) }] },
    { title: kind === 'tcp' ? 'Round-trip time seen by the sender' : 'One-way delay seen by the receiver', x: 'time, s', y: 'ms', series: [{ name: 'Delay', points: series((b) => b.rtt) }] },
    { title: 'Queueing delay at the bottleneck', x: 'time, s', y: 'ms', series: [{ name: 'Queue', points: series((b) => b.queueMs) }] },
    ...(kind === 'tcp' ? [{ title: 'Congestion window of flow 1', x: 'time, s', y: 'packets', series: [{ name: 'cwnd', points: series((b) => b.cwnd) }] }] : []),
  ];
  return { kind: 'multi', parts: [
    { title: 'Result', output: kv([
      { label: 'Goodput', value: fmtRate(goodput), hint: `${sig((100 * goodput) / ((rate * mss) / pkt))} % of the most the link can carry (${fmtRate((rate * mss) / pkt)} after headers)` },
      { label: kind === 'tcp' ? 'RTT: median, 95th percentile' : 'Delay: median, 95th percentile', value: `${sig(st.p50)} ms, ${sig(st.p95)} ms`, hint: `Base ${sig(rtt * 1000)} ms; the rest is queuing and jitter` },
      { label: 'Packets dropped at the full buffer', value: s.dropsQueue.toLocaleString('en-US') },
      { label: 'Packets lost at random', value: s.dropsRandom.toLocaleString('en-US') },
      ...(kind === 'tcp' ? [{ label: 'Retransmissions, timeouts', value: `${s.retrans.toLocaleString('en-US')}, ${s.timeouts}` }] : []),
      { label: 'Largest queue', value: `${sig(s.maxQueue / pkt)} packets (${fmtTime((s.maxQueue * 8) / rate)})`, hint: `The buffer holds ${sig(bufBytes / pkt)} packets; one BDP is ${sig(bdpPk)} packets` },
      ...(kind === 'tcp' && lossP > 0 ? [{ label: 'Mathis prediction for one flow', value: fmtRate(Math.min(mathis(mss, rtt, lossP) * flows, (rate * mss) / pkt)), hint: 'For comparison; counts random loss only' }] : []),
      { label: 'Model', value: kind === 'tcp' ? `${flows} Reno-style TCP flow${flows > 1 ? 's' : ''}, 1500-byte packets, seed ${params.seed}` : `UDP at ${fmtRate(udpBps!)}, seed ${params.seed}` },
    ]) },
    { title: 'Charts', output: chartOutput(charts, 'bottleneck.html', 'Simulated: a discrete-event model, not a measurement.') },
    { title: 'Time series', output: { kind: 'table', filename: 'bottleneck.csv', columns: ['Time (s)', 'Goodput (Mbit/s)', 'Delay (ms)', 'Queue delay (ms)', 'cwnd (packets)'],
      rows: s.bins.map((b) => [+b.t.toFixed(4), +(b.goodput / 1e6).toFixed(3), b.rtt === null ? '' : +b.rtt.toFixed(3), +b.queueMs.toFixed(3), b.cwnd === null ? '' : +b.cwnd.toFixed(2)]) } },
  ] };
}

/* ---------- impairment profiles ---------- */
const IFACE = /^[A-Za-z0-9_.:-]{1,15}$/;
const PREFIX4 = /^(\d{1,3}\.){3}\d{1,3}(\/(\d|[12]\d|3[0-2]))?$/;
const PREFIX6 = /^[0-9a-fA-F:]+(\/(\d|\d\d|1[01]\d|12[0-8]))?$/;
const num = (v: unknown) => { const n = Number(v); return isFinite(n) && n > 0 ? n : 0; };
const pc = (n: number) => `${+n.toFixed(4)}%`;

export interface Impairment { delayMs: number; jitterMs: number; delayCorr: number; dist: string; loss: number; lossCorr: number; dup: number; reorder: number; reorderCorr: number; corrupt: number; rateMbps: number; limit: number }

/** The netem part of a tc command (tc-netem(8)). */
export function netemArgs(x: Impairment): string {
  const a: string[] = [];
  if (x.delayMs || x.reorder) {
    a.push(`delay ${+x.delayMs.toFixed(3)}ms`);
    if (x.jitterMs) { a.push(`${+x.jitterMs.toFixed(3)}ms`); if (x.delayCorr) a.push(pc(x.delayCorr)); if (x.dist !== 'uniform') a.push(`distribution ${x.dist}`); }
  }
  if (x.loss) { a.push(`loss random ${pc(x.loss)}`); if (x.lossCorr) a.push(pc(x.lossCorr)); }
  if (x.dup) a.push(`duplicate ${pc(x.dup)}`);
  if (x.reorder) { a.push(`reorder ${pc(x.reorder)}`); if (x.reorderCorr) a.push(pc(x.reorderCorr)); }
  if (x.corrupt) a.push(`corrupt ${pc(x.corrupt)}`);
  if (x.rateMbps) a.push(`rate ${+(x.rateMbps * 1000).toFixed(3)}kbit`);
  a.push(`limit ${x.limit}`);
  return a.join(' ');
}

/** Packets netem must hold: those in the delay line at line rate, with room to spare. */
export function netemLimit(lineMbps: number, delayMs: number, jitterMs: number, pktBytes = 1500): number {
  const need = ((lineMbps * 1e6) * ((delayMs + 2 * jitterMs) / 1000)) / (pktBytes * 8);
  return Math.max(1000, Math.ceil(need * 1.5));
}

export function runNetem(ctx: RunContext): Output {
  const o = ctx.opt;
  const dev = String(o.iface ?? '').trim();
  if (!dev) throw new Idle('Enter the network interface, such as eth0');
  if (!IFACE.test(dev)) throw new Error('An interface name is 1 to 15 letters, digits, dots, dashes, colons or underscores.');
  const match = String(o.match ?? '').trim();
  if (match && !PREFIX4.test(match) && !PREFIX6.test(match)) throw new Error('"Only traffic to" must be an IP address or prefix, such as 198.51.100.0/24.');
  const port = Math.round(num(o.port));
  if (port > 65535) throw new Error('A port is 1 to 65535.');
  const x: Impairment = {
    delayMs: num(o.delay), jitterMs: num(o.jitter), delayCorr: Math.min(100, num(o.delayCorr)), dist: ['normal', 'pareto', 'paretonormal', 'uniform'].includes(String(o.dist)) ? String(o.dist) : 'normal',
    loss: Math.min(100, num(o.loss)), lossCorr: Math.min(100, num(o.lossCorr)), dup: Math.min(100, num(o.dup)), reorder: Math.min(100, num(o.reorder)), reorderCorr: Math.min(100, num(o.reorderCorr)),
    corrupt: Math.min(100, num(o.corrupt)), rateMbps: num(o.rate), limit: 0,
  };
  x.limit = netemLimit(x.rateMbps || num(o.line) || 1000, x.delayMs, x.jitterMs);
  const args = netemArgs(x);
  const dir = String(o.direction ?? 'egress');
  const v6 = match.includes(':');
  const filterMatch = (d: string) => `${v6 ? 'ip6' : 'ip'} ${d} ${match.includes('/') ? match : `${match}/${v6 ? 128 : 32}`}${port ? ` match ${v6 ? 'ip6' : 'ip'} dport ${port} 0xffff` : ''}`;
  const lines: string[] = ['# Linux tc/netem (run as root). Review before running: nothing here is executed for you.', ''];
  const shape = (d: string, matchDir: 'dst' | 'src') => {
    if (!match) return [`tc qdisc replace dev ${d} root netem ${args}`];
    return [
      `tc qdisc replace dev ${d} root handle 1: prio bands 4 priomap 1 2 2 2 1 2 0 0 1 1 1 1 1 1 1 1`,
      `tc qdisc add dev ${d} parent 1:4 handle 40: netem ${args}`,
      `tc filter add dev ${d} parent 1:0 protocol ${v6 ? 'ipv6' : 'ip'} prio 1 u32 match ${filterMatch(matchDir)} flowid 1:4`,
    ];
  };
  if (dir === 'egress' || dir === 'both') { lines.push(`# Outgoing traffic on ${dev}${match ? ` to ${match}${port ? ` port ${port}` : ''}` : ''}`, ...shape(dev, 'dst'), ''); }
  if (dir === 'ingress' || dir === 'both') {
    lines.push(`# Incoming traffic on ${dev}${match ? ` from ${match}` : ''}: redirected through an ifb device, because netem only shapes outgoing queues`,
      'modprobe ifb numifbs=1', 'ip link set dev ifb0 up', `tc qdisc replace dev ${dev} handle ffff: ingress`,
      `tc filter add dev ${dev} parent ffff: protocol all u32 match u32 0 0 action mirred egress redirect dev ifb0`, ...shape('ifb0', 'src'), '');
  }
  lines.push('# Check', `tc -s qdisc show dev ${dev}`, '', '# Remove', ...(dir !== 'ingress' ? [`tc qdisc del dev ${dev} root`] : []), ...(dir !== 'egress' ? [`tc qdisc del dev ${dev} ingress`, 'tc qdisc del dev ifb0 root'] : []));
  const mac = [
    '# macOS: dummynet through pf (no jitter, duplication, reordering or corruption in dummynet)',
    `(cat /etc/pf.conf; echo 'dummynet-anchor "netsim"'; echo 'anchor "netsim"') | sudo pfctl -f -`,
    `echo 'dummynet ${dir === 'ingress' ? 'in' : 'out'} quick proto { tcp udp icmp } from any to ${dir === 'ingress' || !match ? 'any' : match} pipe 1' | sudo pfctl -a netsim -f -`,
    `sudo dnctl pipe 1 config${x.rateMbps ? ` bw ${x.rateMbps}Mbit/s` : ''}${x.delayMs ? ` delay ${Math.round(x.delayMs)}` : ''}${x.loss ? ` plr ${+(x.loss / 100).toFixed(6)}` : ''}`,
    'sudo pfctl -E',
    '# Remove: sudo dnctl -q flush; sudo pfctl -f /etc/pf.conf',
  ];
  const win = [
    'Windows has no built-in equivalent of netem. Two common tools (install them yourself):',
    '',
    'clumsy (open source, uses WinDivert):',
    `  Filter: ${dir === 'ingress' ? 'inbound' : dir === 'both' ? '(inbound or outbound)' : 'outbound'}${match ? ` and ${v6 ? 'ipv6' : 'ip'}.${dir === 'ingress' ? 'SrcAddr' : 'DstAddr'} == ${match.split('/')[0]}` : ''}${port ? ` and (tcp.DstPort == ${port} or udp.DstPort == ${port})` : ''}`,
    ...(x.delayMs ? [`  Lag: on, ${Math.round(x.delayMs)} ms${x.jitterMs ? ' (clumsy has no jitter setting: the delay is fixed)' : ''}`] : []),
    ...(x.loss ? [`  Drop: on, ${+x.loss.toFixed(2)} %`] : []),
    ...(x.dup ? [`  Duplicate: on, ${+x.dup.toFixed(2)} %`] : []),
    ...(x.reorder ? [`  Out of order: on, ${+x.reorder.toFixed(2)} %`] : []),
    ...(x.corrupt ? [`  Tamper: on, ${+x.corrupt.toFixed(2)} %`] : []),
    ...(x.rateMbps ? ['  Bandwidth (newer versions) or Throttle: clumsy limits by holding packets, which is not an accurate rate limit; use NetLimiter for rates.'] : []),
    ...(match.includes('/') ? ['  WinDivert filters match one address, not a prefix: add one condition per address, or filter by port.'] : []),
    '',
    ...(x.rateMbps ? ['NetLimiter (commercial): add a limit rule for the application or the filter above:', `  Limit: ${+(x.rateMbps * 125).toFixed(1)} kB/s (${x.rateMbps} Mbit/s)`, ''] : []),
    'Notes: both apply on this computer only. Lag in clumsy adds to every packet in the filter, in the direction chosen.',
  ];
  const onePath = dir === 'both' ? 2 : 1;
  return { kind: 'multi', parts: [
    { title: 'Linux tc / netem', output: { kind: 'code', language: 'shell', value: lines.join('\n'), filename: 'netem.sh' } },
    { title: 'macOS', output: { kind: 'code', language: 'shell', value: mac.join('\n'), filename: 'dummynet.sh' } },
    { title: 'Windows', output: { kind: 'code', value: win.join('\n'), filename: 'windows-impairment.txt' } },
    { title: 'What it does', output: kv([
      { label: 'Added round-trip delay', value: `${sig(x.delayMs * onePath)} ms`, hint: dir === 'both' ? 'Delay is added in both directions' : 'Delay is added in one direction only: the RTT grows by the one-way delay' },
      { label: 'Delay range', value: x.jitterMs ? `about ${sig(Math.max(0, x.delayMs - 2 * x.jitterMs))} to ${sig(x.delayMs + 2 * x.jitterMs)} ms (±2σ, ${x.dist})` : 'Fixed' },
      { label: 'netem queue limit', value: `${x.limit} packets`, hint: 'netem holds delayed packets in its queue; the default 1000 drops packets once rate × delay needs more. Worked out from the line rate.' },
      ...(x.jitterMs && !x.reorder ? [{ label: 'Reordering', value: 'Jitter reorders packets in netem', hint: 'netem sends each packet at its own delayed time, so with jitter a later packet can overtake an earlier one (tc-netem(8)). To keep order, add a pfifo child: tc qdisc add dev <dev> parent <netem handle>:1 pfifo limit <n>.' }] : []),
      { label: 'Loss', value: x.loss ? `${x.loss} %${x.lossCorr ? `, ${x.lossCorr} % correlated` : ''}` : 'None' },
    ], false) },
  ] };
}
