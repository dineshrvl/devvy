/**
 * Link and transport calculators (link-calculators.ts). Pure functions first, then the mode runs.
 * Sources are cited next to each formula and in the tests.
 */
import { Idle, type KvRow, type Output, type RunContext } from '~/core/types';

export const C = 299_792_458; // m/s, exact (SI)

/* ---------- formatting ---------- */
export function fmtRate(bps: number): string {
  if (!isFinite(bps)) return '-';
  const a = Math.abs(bps);
  const [d, u] = a >= 1e12 ? [1e12, 'Tbit/s'] : a >= 1e9 ? [1e9, 'Gbit/s'] : a >= 1e6 ? [1e6, 'Mbit/s'] : a >= 1e3 ? [1e3, 'kbit/s'] : [1, 'bit/s'];
  return `${sig(bps / d)} ${u}`;
}
export function fmtBytes(b: number): string {
  if (!isFinite(b)) return '-';
  const a = Math.abs(b);
  const [d, u] = a >= 1e12 ? [1e12, 'TB'] : a >= 1e9 ? [1e9, 'GB'] : a >= 1e6 ? [1e6, 'MB'] : a >= 1e3 ? [1e3, 'kB'] : [1, 'bytes'];
  return d === 1 ? `${Math.round(b).toLocaleString('en-US')} bytes` : `${sig(b / d)} ${u} (${Math.round(b).toLocaleString('en-US')} bytes)`;
}
export function fmtTime(s: number): string {
  if (!isFinite(s)) return '-';
  const a = Math.abs(s);
  if (a < 1e-6) return `${sig(s * 1e9)} ns`;
  if (a < 1e-3) return `${sig(s * 1e6)} µs`;
  if (a < 1) return `${sig(s * 1e3)} ms`;
  if (a < 120) return `${sig(s)} s`;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return `${h ? `${h} h ` : ''}${m} min ${sec.toFixed(0)} s (${sig(s)} s)`;
}
export const sig = (n: number, p = 4) => (isFinite(n) ? (+n.toPrecision(p)).toLocaleString('en-US', { maximumFractionDigits: 12 }) : '-');

/** Number option with a unit select next to it: value × factor. */
export const RATE_UNITS: Record<string, number> = { bps: 1, kbps: 1e3, mbps: 1e6, gbps: 1e9 };
export const SIZE_UNITS: Record<string, number> = { b: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4 };

export function pos(v: unknown, label: string, allowZero = false): number {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  if (!isFinite(n)) throw new Idle(`Enter ${label}`);
  if (n < 0 || (!allowZero && n === 0)) throw new Error(`${label[0].toUpperCase()}${label.slice(1)} must be more than 0.`);
  return n;
}
export const rateOf = (o: Record<string, unknown>, id = 'rate') => pos(o[id], 'the link rate') * (RATE_UNITS[String(o[`${id}Unit`] ?? 'mbps')] ?? 1e6);

/* ---------- TCP ---------- */
/** Bandwidth-delay product in bits (RFC 6349 3.3.1: BDP = RTT × bottleneck bandwidth). */
export const bdpBits = (rateBps: number, rttS: number) => rateBps * rttS;
/** Smallest window scale shift so that 65,535 × 2^shift holds `bytes` (RFC 7323 2.3; at most 14). */
export function windowScale(bytes: number): number {
  let s = 0;
  while (s < 14 && 65535 * 2 ** s < bytes) s++;
  return s;
}
/** Window-limited throughput (RFC 6349 3.3.1): window × 8 / RTT. */
export const windowThroughput = (windowBytes: number, rttS: number) => (windowBytes * 8) / rttS;
/**
 * Mathis, Semke, Mahdavi, Ott (1997), "The Macroscopic Behavior of the TCP Congestion Avoidance
 * Algorithm", CCR 27(3): BW = (MSS / RTT) × C / sqrt(p), C = sqrt(3 / (2b)); b = 1 (every segment
 * ACKed) gives C ≈ 1.22, b = 2 (delayed ACKs) gives C ≈ 0.87.
 */
export const mathis = (mssBytes: number, rttS: number, p: number, b = 1) => ((mssBytes * 8) / rttS) * Math.sqrt(3 / (2 * b)) / Math.sqrt(p);
/**
 * Padhye, Firoiu, Towsley, Kurose (1998), "Modeling TCP Throughput: A Simple Model and its
 * Empirical Validation", SIGCOMM, approximate model (their eq. 32), in segments/s:
 * B = min(Wmax / RTT, 1 / (RTT·sqrt(2bp/3) + T0·min(1, 3·sqrt(3bp/8))·p·(1 + 32p²))).
 */
export function padhye(mssBytes: number, rttS: number, p: number, rtoS: number, wmaxSegments: number, b = 1): number {
  const denom = rttS * Math.sqrt((2 * b * p) / 3) + rtoS * Math.min(1, 3 * Math.sqrt((3 * b * p) / 8)) * p * (1 + 32 * p * p);
  return Math.min(wmaxSegments / rttS, 1 / denom) * mssBytes * 8;
}
/**
 * Highest TCP goodput a link can carry with full-size segments (RFC 6349 4.1.1):
 * frames/s = rate / (frame bytes on the wire × 8); goodput = frames/s × MSS × 8.
 * On Ethernet each 1500-byte IP packet takes 1538 bytes on the wire (14 header + 4 FCS + 8 preamble/SFD + 12 gap).
 */
export function linkGoodput(rateBps: number, mtu: number, l2WireBytes: number, ipTcpHeaders: number): { fps: number; goodput: number; mss: number } {
  const fps = rateBps / ((mtu + l2WireBytes) * 8), mss = mtu - ipTcpHeaders;
  return { fps, goodput: fps * mss * 8, mss };
}

/** Ideal loss-free TCP transfer: handshake RTTs, slow start from `iw` segments doubling each RTT, then window- or link-limited. */
export function transferTime(bytes: number, rateBps: number, rttS: number, opts: { mss: number; iw?: number; windowBytes?: number; setupRtts?: number }): { time: number; rounds: number; steady: number; ramp: number; setup: number } {
  const steadyRate = Math.min(rateBps, opts.windowBytes ? windowThroughput(opts.windowBytes, rttS) : Infinity);
  const setup = (opts.setupRtts ?? 0) * rttS;
  if (rttS === 0) return { time: setup + (bytes * 8) / steadyRate, rounds: 0, steady: steadyRate, ramp: 0, setup };
  const fullWindow = (steadyRate * rttS) / 8; // bytes per RTT at the steady rate
  let cwnd = (opts.iw ?? 10) * opts.mss, sent = 0, t = 0, rounds = 0;
  while (cwnd < fullWindow && sent < bytes) {
    const chunk = Math.min(cwnd, bytes - sent);
    sent += chunk; rounds++;
    // The last round only needs the time to send its data plus one-way delivery; count a full RTT for earlier rounds.
    t += sent >= bytes ? (chunk * 8) / steadyRate + rttS / 2 : rttS;
    cwnd *= 2;
  }
  const ramp = t;
  if (sent < bytes) t += ((bytes - sent) * 8) / steadyRate + rttS / 2;
  return { time: setup + t, rounds, steady: steadyRate, ramp, setup };
}

/* ---------- Delay ---------- */
export const MEDIA: Record<string, { label: string; factor: number }> = {
  fibre: { label: 'Optical fibre (n ≈ 1.468, about 4.9 µs/km)', factor: 1 / 1.468 },
  copper: { label: 'Twisted pair copper (about 0.64 c)', factor: 0.64 },
  coax: { label: 'Coaxial cable (about 0.66 c)', factor: 0.66 },
  radio: { label: 'Radio or free space (c)', factor: 1 },
};
export const serialization = (bytes: number, rateBps: number) => (bytes * 8) / rateBps;
export const propagation = (metres: number, velocityFactor: number) => metres / (C * velocityFactor);

/* ---------- Protocol stacks ---------- */
export interface Layer {
  id: string; name: string; source: string;
  /** Counts against the IP MTU of the outer link (false for Ethernet header, VLAN tags and wire extras). */
  inMtu: boolean;
  /** Total length once this layer wraps `inner` bytes. */
  wrap(inner: number): number;
  /** Starts a new IP packet: the next layer up's MTU is measured here. */
  ip?: boolean;
  /** Transport header of the innermost TCP, for the MSS. */
  tcp?: boolean;
}
const fixed = (id: string, name: string, bytes: number, source: string, extra: Partial<Layer> = {}): Layer => ({ id, name, source, inMtu: true, wrap: (n) => n + bytes, ...extra });
const pad = (n: number, to: number) => Math.ceil(n / to) * to;
export const LAYERS: Record<string, Layer> = {
  eth: fixed('eth', 'Ethernet II header + FCS', 18, 'IEEE 802.3: 14-byte header, 4-byte FCS', { inMtu: false }),
  vlan: fixed('vlan', '802.1Q VLAN tag', 4, 'IEEE 802.1Q', { inMtu: false }),
  qinq: fixed('qinq', '802.1ad QinQ (two tags)', 8, 'IEEE 802.1ad', { inMtu: false }),
  mpls: fixed('mpls', 'MPLS label', 4, 'RFC 3032'),
  pppoe: fixed('pppoe', 'PPPoE + PPP', 8, 'RFC 2516: 6-byte PPPoE header, 2-byte PPP protocol'),
  ipv4: fixed('ipv4', 'IPv4 header', 20, 'RFC 791 (no options)', { ip: true }),
  ipv6: fixed('ipv6', 'IPv6 header', 40, 'RFC 8200 (no extension headers)', { ip: true }),
  udp: fixed('udp', 'UDP header', 8, 'RFC 768'),
  tcp: fixed('tcp', 'TCP header', 20, 'RFC 9293 (no options)', { tcp: true }),
  tcpts: fixed('tcpts', 'TCP header + timestamps', 32, 'RFC 9293 + RFC 7323 timestamps (12 bytes with padding)', { tcp: true }),
  gre: fixed('gre', 'GRE header', 4, 'RFC 2784'),
  grekey: fixed('grekey', 'GRE header + key', 8, 'RFC 2890'),
  vxlan: fixed('vxlan', 'VXLAN header', 8, 'RFC 7348'),
  ethi: fixed('ethi', 'Inner Ethernet header (no FCS)', 14, 'RFC 7348: the inner frame is carried without its FCS'),
  gtpu: fixed('gtpu', 'GTP-U header', 8, '3GPP TS 29.281: 8-byte mandatory header'),
  gtpu5g: fixed('gtpu5g', 'GTP-U + PDU session container', 16, '3GPP TS 29.281 + TS 38.415: 8 + 4 optional fields + 4-byte container'),
  'esp-gcm': { id: 'esp-gcm', name: 'IPsec ESP, AES-GCM-16', source: 'RFC 4303 + RFC 4106: SPI 4, sequence 4, IV 8, pad to 4 with 2 trailer bytes, ICV 16', inMtu: true,
    wrap: (n) => 8 + 8 + pad(n + 2, 4) + 16 },
  'esp-cbc-sha1': { id: 'esp-cbc-sha1', name: 'IPsec ESP, AES-CBC + HMAC-SHA1-96', source: 'RFC 4303 + RFC 3602 (IV 16, 16-byte blocks) + RFC 2404 (ICV 12)', inMtu: true,
    wrap: (n) => 8 + 16 + pad(n + 2, 16) + 12 },
  'esp-cbc-sha256': { id: 'esp-cbc-sha256', name: 'IPsec ESP, AES-CBC + HMAC-SHA-256-128', source: 'RFC 4303 + RFC 3602 + RFC 4868 (ICV 16)', inMtu: true,
    wrap: (n) => 8 + 16 + pad(n + 2, 16) + 16 },
  wireguard: { id: 'wireguard', name: 'WireGuard data message', source: 'WireGuard protocol paper, 5.4.6: 16-byte header, plaintext padded to 16, 16-byte tag', inMtu: true,
    wrap: (n) => 16 + pad(n, 16) + 16 },
};
/** Bytes per frame on Ethernet wire beyond the frame itself: 7 preamble + 1 SFD + 12 inter-frame gap. */
export const ETH_WIRE_EXTRA = 20;

export const STACK_PRESETS: { value: string; label: string; stack: string }[] = [
  { value: 'tcp4', label: 'TCP / IPv4 / Ethernet', stack: 'eth ipv4 tcp' },
  { value: 'tcp4ts', label: 'TCP with timestamps / IPv4 / Ethernet', stack: 'eth ipv4 tcpts' },
  { value: 'tcp6', label: 'TCP / IPv6 / Ethernet', stack: 'eth ipv6 tcp' },
  { value: 'udp4vlan', label: 'UDP / IPv4 / VLAN / Ethernet', stack: 'eth vlan ipv4 udp' },
  { value: 'gtpu', label: 'GTP-U tunnel (4G S1-U, S5): TCP / IPv4 in GTP-U / UDP / IPv4', stack: 'eth ipv4 udp gtpu ipv4 tcp' },
  { value: 'gtpu5g', label: 'GTP-U tunnel (5G N3) with PDU session container', stack: 'eth ipv4 udp gtpu5g ipv4 tcp' },
  { value: 'vxlan', label: 'VXLAN: TCP / IPv4 / Ethernet in VXLAN / UDP / IPv4', stack: 'eth ipv4 udp vxlan ethi ipv4 tcp' },
  { value: 'ipsec', label: 'IPsec tunnel, AES-GCM: TCP / IPv4 in ESP / IPv4', stack: 'eth ipv4 esp-gcm ipv4 tcp' },
  { value: 'ipsecnat', label: 'IPsec tunnel with NAT traversal (UDP 4500)', stack: 'eth ipv4 udp esp-gcm ipv4 tcp' },
  { value: 'ipseccbc', label: 'IPsec tunnel, AES-CBC + SHA-1', stack: 'eth ipv4 esp-cbc-sha1 ipv4 tcp' },
  { value: 'gre', label: 'GRE: TCP / IPv4 in GRE / IPv4', stack: 'eth ipv4 gre ipv4 tcp' },
  { value: 'wireguard', label: 'WireGuard: TCP / IPv4 in WireGuard / UDP / IPv4', stack: 'eth ipv4 udp wireguard ipv4 tcp' },
  { value: 'mpls', label: 'MPLS L3VPN (two labels): TCP / IPv4', stack: 'eth mpls mpls ipv4 tcp' },
  { value: 'pppoe', label: 'PPPoE: TCP / IPv4', stack: 'eth pppoe ipv4 tcp' },
  { value: 'custom', label: 'Custom', stack: '' },
];

export function parseStack(s: string): Layer[] {
  const ids = s.toLowerCase().split(/[\s,/>]+/).filter(Boolean);
  if (!ids.length) throw new Idle('Enter a protocol stack, outermost first, such as: eth ipv4 udp gtpu ipv4 tcp');
  return ids.map((id) => {
    const l = LAYERS[id];
    if (!l) throw new Error(`"${id}" is not a known layer. Use: ${Object.keys(LAYERS).join(', ')}.`);
    return l;
  });
}

export interface StackResult { payload: number; total: number; inMtuLen: number; wire: number; perLayer: { layer: Layer; bytes: number; lengthHere: number }[]; innerIpLen?: number }

/** Wrap `payload` bytes in the stack (outermost first). `wireExtra` adds Ethernet preamble and gap when the stack starts with eth. */
export function encapsulate(stack: Layer[], payload: number, wireExtra = true): StackResult {
  let len = payload;
  const perLayer: StackResult['perLayer'] = [];
  let inMtuLen = 0, innerIpLen: number | undefined;
  for (let i = stack.length - 1; i >= 0; i--) {
    const next = stack[i].wrap(len);
    perLayer.unshift({ layer: stack[i], bytes: next - len, lengthHere: next });
    len = next;
    if (stack[i].ip && innerIpLen === undefined) innerIpLen = len;
    if (stack[i].inMtu && (i === 0 || !stack[i - 1].inMtu)) inMtuLen = len;
  }
  if (!inMtuLen) inMtuLen = len;
  const wire = len + (wireExtra && stack[0]?.id === 'eth' ? ETH_WIRE_EXTRA : 0);
  return { payload, total: len, inMtuLen, wire, perLayer, innerIpLen };
}

/** The largest payload whose packet fits the MTU (the MTU counts from the first layer inside the Ethernet header). */
export function maxPayload(stack: Layer[], mtu: number): number {
  let lo = 0, hi = mtu;
  if (encapsulate(stack, 0).inMtuLen > mtu) return -1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (encapsulate(stack, mid).inMtuLen <= mtu) lo = mid; else hi = mid - 1;
  }
  return lo;
}

/* ---------- IP fragmentation ---------- */
export interface Fragment { n: number; offsetUnits: number; offsetBytes: number; data: number; total: number; mf: boolean }
/** RFC 791 3.2 (IPv4) and RFC 8200 4.5 (IPv6): every fragment but the last carries a multiple of 8 data bytes. */
export function fragment(dataBytes: number, headerBytes: number, mtu: number, perFragmentExtra = 0): Fragment[] {
  const room = Math.floor((mtu - headerBytes - perFragmentExtra) / 8) * 8;
  if (room <= 0) throw new Error(`An MTU of ${mtu} bytes leaves no room for data after ${headerBytes + perFragmentExtra} bytes of headers.`);
  const out: Fragment[] = [];
  for (let off = 0, n = 1; off < dataBytes || (dataBytes === 0 && n === 1); n++) {
    const data = Math.min(room, dataBytes - off);
    out.push({ n, offsetUnits: off / 8, offsetBytes: off, data, total: headerBytes + perFragmentExtra + data, mf: off + data < dataBytes });
    off += data;
    if (dataBytes === 0) break;
  }
  return out;
}

/* ---------- runs ---------- */
const kv = (rows: KvRow[], hero = true): Output => ({ kind: 'kv', hero, rows });

export function runBdp(ctx: RunContext): Output {
  const rate = rateOf(ctx.opt), rtt = pos(ctx.opt.rtt, 'the round-trip time') / 1000;
  const bits = bdpBits(rate, rtt), bytes = bits / 8, ws = windowScale(bytes);
  return kv([
    { label: 'Bandwidth-delay product', value: fmtBytes(bytes), hint: `${Math.round(bits).toLocaleString('en-US')} bits` },
    { label: 'Minimum TCP window to fill the link', value: fmtBytes(bytes), hint: 'RFC 6349 3.3.1: minimum RWND = BDP / 8' },
    { label: 'Window scale shift needed', value: String(ws), hint: ws ? `RFC 7323: 65,535 × 2^${ws} = ${(65535 * 2 ** ws).toLocaleString('en-US')} bytes` : 'None: the window fits in 64 KiB without scaling' },
    { label: 'Packets in flight (1500-byte)', value: sig(bytes / 1500) },
    { label: 'Throughput with a 64 KiB window (no scaling)', value: fmtRate(Math.min(rate, windowThroughput(65535, rtt))) },
    { label: 'Buffer for one BDP at the bottleneck', value: fmtBytes(bytes), hint: 'The classic rule of thumb for a router buffer with few flows' },
  ]);
}

export function runTcpThroughput(ctx: RunContext): Output {
  const o = ctx.opt;
  const rate = rateOf(o), rtt = pos(o.rtt, 'the round-trip time') / 1000, mtu = pos(o.mtu, 'the MTU');
  const ts = !!o.timestamps, v6 = o.ip === 'ipv6';
  const hdr = (v6 ? 40 : 20) + (ts ? 32 : 20), mss = mtu - hdr;
  if (mss <= 0) throw new Error('The MTU is too small for the IP and TCP headers.');
  const win = pos(o.window, 'the window') * (o.windowUnit === 'kib' ? 1024 : o.windowUnit === 'mib' ? 1024 ** 2 : o.windowUnit === 'kb' ? 1e3 : o.windowUnit === 'mb' ? 1e6 : 1);
  const lossPct = pos(o.loss, 'the loss rate', true), p = lossPct / 100;
  const b = o.delayedAck ? 2 : 1, rto = pos(o.rto, 'the retransmission timeout') / 1000;
  const link = linkGoodput(rate, mtu, o.l2 === 'none' ? 0 : 38, hdr);
  const winRate = windowThroughput(win, rtt);
  const mat = p > 0 ? mathis(mss, rtt, p, b) : Infinity;
  const pad = p > 0 ? padhye(mss, rtt, p, rto, win / mss, b) : Infinity;
  const limits: [string, number][] = [['the link', link.goodput], ['the window', winRate], ['packet loss (Padhye model)', pad]];
  const best = limits.reduce((a, x) => (x[1] < a[1] ? x : a));
  return kv([
    { label: 'Expected TCP throughput', value: fmtRate(best[1]), hint: `Limited by ${best[0]}` },
    { label: 'Link limit (full-size segments)', value: fmtRate(link.goodput), hint: o.l2 === 'none' ? 'No layer-2 overhead counted' : `RFC 6349 4.1.1: ${sig(link.fps)} frames/s × ${mss} bytes; ${mtu + 38} bytes per frame on Ethernet wire` },
    { label: 'Window limit', value: fmtRate(winRate), hint: 'Window × 8 / RTT (RFC 6349 3.3.1)' },
    { label: 'Loss limit, Mathis et al. 1997', value: p > 0 ? fmtRate(mat) : 'No loss', hint: p > 0 ? `(MSS / RTT) × ${Math.sqrt(3 / (2 * b)).toFixed(3)} / √p; ignores timeouts and the window` : undefined },
    { label: 'Loss limit, Padhye et al. 1998', value: p > 0 ? fmtRate(pad) : 'No loss', hint: p > 0 ? 'Includes retransmission timeouts and the window limit' : undefined },
    { label: 'MSS', value: `${mss} bytes`, hint: `MTU ${mtu} − ${v6 ? 40 : 20} IP − ${ts ? 32 : 20} TCP` },
    { label: 'Window needed for the link rate', value: fmtBytes((link.goodput * rtt) / 8) },
    { label: 'Loss rate the link rate tolerates (Mathis)', value: `${sig(100 * ((mss * 8 * Math.sqrt(3 / (2 * b))) / (rtt * link.goodput)) ** 2)} %`, hint: 'Above this, loss and not the link sets the rate' },
  ]);
}

export function runWindow(ctx: RunContext): Output {
  const o = ctx.opt;
  const target = rateOf(o, 'target'), rtt = pos(o.rtt, 'the round-trip time') / 1000;
  const bytes = (target * rtt) / 8, ws = windowScale(bytes);
  const mss = pos(o.mss, 'the MSS');
  return kv([
    { label: 'Window needed', value: fmtBytes(bytes), hint: 'Target rate × RTT / 8 (RFC 6349 3.3.1)' },
    { label: 'In KiB', value: `${sig(bytes / 1024)} KiB` },
    { label: 'Window scale shift', value: String(ws), hint: `RFC 7323; at most 14 (1 GiB windows). Largest window with this shift: ${(65535 * 2 ** ws).toLocaleString('en-US')} bytes` },
    { label: 'Segments in flight', value: sig(bytes / mss), hint: `At ${mss}-byte segments` },
    { label: 'Linux sysctl hint', value: `net.ipv4.tcp_rmem = 4096 131072 ${Math.max(6291456, Math.ceil(bytes * 2))}`, hint: 'The maximum is set to twice the window: Linux counts buffer overhead against it (tcp_adv_win_scale).' },
    { label: 'Loss rate that still allows this (Mathis)', value: `${sig(100 * ((mss * 8 * Math.sqrt(1.5)) / (rtt * target)) ** 2)} %` },
  ]);
}

export function runDelay(ctx: RunContext): Output {
  const o = ctx.opt;
  const rate = rateOf(o), size = pos(o.size, 'the packet size');
  const km = pos(o.distance, 'the distance', true);
  const medium = MEDIA[String(o.medium ?? 'fibre')] ?? MEDIA.fibre;
  const vf = o.medium === 'custom' ? pos(o.vf, 'the velocity factor') : medium.factor;
  if (vf > 1) throw new Error('The velocity factor cannot be more than 1.');
  const queued = pos(o.queue, 'the queue', true), hops = Math.max(1, Math.round(pos(o.hops, 'the number of links'))), proc = pos(o.proc, 'the processing delay', true) / 1e6;
  const ser = serialization(size, rate), prop = propagation(km * 1000, vf), q = serialization(queued, rate);
  // Store-and-forward: each link serialises the packet again.
  const oneWay = hops * ser + prop + q + hops * proc;
  return kv([
    { label: 'One-way delay', value: fmtTime(oneWay), hint: `${hops} × serialisation + propagation + queuing + ${hops} × processing` },
    { label: 'Round trip (same packet back)', value: fmtTime(2 * oneWay) },
    { label: 'Serialisation per link', value: fmtTime(ser), hint: `${size} bytes × 8 / ${fmtRate(rate)}` },
    { label: 'Propagation', value: fmtTime(prop), hint: `${sig(km)} km at ${sig(vf, 3)} c = ${sig((C * vf) / 1000)} km/s` },
    { label: 'Queuing', value: fmtTime(q), hint: `${queued.toLocaleString('en-US')} bytes ahead, drained at the link rate` },
    { label: 'Propagation per 1,000 km', value: fmtTime(propagation(1e6, vf)) },
    { label: 'Packets per second at line rate', value: sig(1 / ser) },
  ]);
}

export function runTransfer(ctx: RunContext): Output {
  const o = ctx.opt;
  const bytes = pos(o.size, 'the file size') * (SIZE_UNITS[String(o.sizeUnit ?? 'mb')] ?? 1e6);
  const rate = rateOf(o), rtt = pos(o.rtt, 'the round-trip time', true) / 1000;
  const eff = pos(o.efficiency, 'the efficiency') / 100;
  if (eff > 1) throw new Error('Efficiency cannot be more than 100 %.');
  const win = o.window ? pos(o.window, 'the window') * 1024 : undefined;
  const setupRtts = o.setup === 'tls13' ? 2 : o.setup === 'tls12' ? 3 : o.setup === 'tcp' ? 1 : 0;
  const t = transferTime(bytes, rate * eff, rtt, { mss: 1460, iw: 10, windowBytes: win, setupRtts });
  const ideal = (bytes * 8) / (rate * eff);
  return kv([
    { label: 'Transfer time', value: fmtTime(t.time), hint: 'Loss-free TCP: connection set-up, slow start, then the steady rate' },
    { label: 'At the steady rate alone', value: fmtTime(ideal), hint: `Size × 8 / (${fmtRate(rate)} × ${sig(eff * 100)} %). RFC 6349 4.1.2 calls this the ideal transfer time` },
    { label: 'Steady rate', value: fmtRate(t.steady), hint: win && t.steady < rate * eff ? 'Limited by the window' : 'Link rate × efficiency' },
    { label: 'Connection set-up', value: fmtTime(t.setup), hint: `${setupRtts} RTT${setupRtts === 1 ? '' : 's'} before data` },
    { label: 'Slow start', value: `${t.rounds} round trips, ${fmtTime(t.ramp)}`, hint: 'Initial window of 10 segments (RFC 6928), doubling each RTT' },
    { label: 'Data', value: fmtBytes(bytes) },
    { label: 'Per day at the steady rate', value: fmtBytes((t.steady / 8) * 86400) },
  ]);
}

export function runOverhead(ctx: RunContext): Output {
  const o = ctx.opt;
  const preset = STACK_PRESETS.find((p) => p.value === o.preset);
  const stack = parseStack(preset && preset.value !== 'custom' ? preset.stack : String(o.stack ?? ''));
  const mtu = pos(o.mtu, 'the MTU'), rate = rateOf(o), wire = o.wire !== false;
  const max = maxPayload(stack, mtu);
  if (max < 0) throw new Error(`The headers alone are more than the ${mtu}-byte MTU.`);
  const full = encapsulate(stack, max, wire);
  const tcpIdx = stack.findIndex((l) => l.tcp);
  const innerIp = [...stack].map((l, i) => ({ l, i })).filter((x) => x.l.ip).pop();
  const lenAt = (i: number) => full.perLayer[i].lengthHere;
  const mss = tcpIdx >= 0 ? max : undefined;
  const fps = rate / (full.wire * 8);
  const small = Math.max(0, Math.round(pos(o.payload, 'the payload size', true)));
  const sm = encapsulate(stack, small, wire);
  if (sm.inMtuLen > mtu) throw new Error(`A ${small}-byte payload does not fit in one packet: the largest is ${max} bytes.`);
  const rows: (string | number)[][] = full.perLayer.map((p) => [p.layer.name, p.bytes, p.lengthHere, p.layer.inMtu ? 'yes' : 'no', p.layer.source]);
  if (wire && stack[0].id === 'eth') rows.unshift(['Preamble, SFD and inter-frame gap', ETH_WIRE_EXTRA, full.wire, 'no', 'IEEE 802.3: 8 + 12 bytes per frame on the wire']);
  return { kind: 'multi', parts: [
    { title: 'Summary', output: kv([
      { label: 'Largest payload per packet', value: `${max} bytes`, hint: mss !== undefined ? 'This is the TCP MSS to clamp to' : 'Application bytes inside the innermost layer' },
      { label: 'Efficiency at full size', value: `${sig((100 * max) / full.wire)} %`, hint: `${max} payload bytes per ${full.wire} bytes ${wire && stack[0].id === 'eth' ? 'on the wire' : 'per frame'}` },
      { label: 'Goodput at full size', value: fmtRate(fps * max * 8), hint: `${sig(fps)} packets/s at ${fmtRate(rate)}` },
      ...(innerIp && stack.filter((l) => l.ip).length > 1 ? [{ label: 'Inner (tunnel) MTU', value: `${lenAt(innerIp.i)} bytes`, hint: 'Set this as the MTU of the tunnel interface, or clamp the MSS' }] : []),
      { label: 'Overhead per full packet', value: `${full.wire - max} bytes` },
      { label: `Efficiency with ${small}-byte payloads`, value: `${sig((100 * small) / sm.wire)} %`, hint: `${sm.wire} bytes each; goodput ${fmtRate((rate / (sm.wire * 8)) * small * 8)}, ${sig(rate / (sm.wire * 8))} packets/s` },
      { label: 'Packet inside the MTU', value: `${full.inMtuLen} of ${mtu} bytes`, hint: full.inMtuLen < mtu ? 'Padding to a cipher block leaves a few bytes unused' : undefined },
    ]) },
    { title: 'Layers', output: { kind: 'table', filename: 'overhead.csv', columns: ['Layer (outer first)', 'Adds bytes', 'Length here', 'Counts against MTU', 'Source'], rows } },
  ] };
}

export function runFragmentation(ctx: RunContext): Output {
  const o = ctx.opt;
  const v6 = o.ip === 'ipv6';
  const total = Math.round(pos(o.length, 'the packet length'));
  const mtu = Math.round(pos(o.mtu, 'the MTU'));
  const hdr = v6 ? 40 + Math.round(pos(o.ext ?? 0, 'the extension headers', true)) : Math.round(pos(o.ihl ?? 20, 'the header length'));
  if (!v6 && (hdr < 20 || hdr > 60 || hdr % 4)) throw new Error('The IPv4 header length must be 20 to 60 bytes, a multiple of 4.');
  if (total <= hdr) throw new Error('The packet must be longer than its header.');
  if (v6 && mtu < 1280) throw new Error('IPv6 needs an MTU of at least 1280 bytes (RFC 8200 5).');
  if (!v6 && mtu < 68) throw new Error('IPv4 needs an MTU of at least 68 bytes (RFC 791).');
  if (total <= mtu) return kv([{ label: 'Fragments', value: '1 (fits)', hint: `${total} ≤ ${mtu}` }]);
  if (!v6 && o.df) return kv([{ label: 'Result', value: 'Dropped: Don\'t Fragment is set', hint: `The router sends ICMP Destination Unreachable, Fragmentation Needed (type 3, code 4) with next-hop MTU ${mtu} (RFC 1191).` }]);
  const frags = fragment(total - hdr, hdr, mtu, v6 ? 8 : 0);
  const wireBytes = frags.reduce((n, f) => n + f.total, 0);
  return { kind: 'multi', parts: [
    { title: `${frags.length} fragments`, output: { kind: 'table', filename: 'fragments.csv', columns: ['#', 'Offset (8-byte units)', 'Offset (bytes)', 'Data bytes', v6 ? 'Packet bytes (incl. fragment header)' : 'Total length', 'More fragments'],
      rows: frags.map((f) => [f.n, f.offsetUnits, f.offsetBytes, f.data, f.total, f.mf ? 1 : 0]) } },
    { title: 'Summary', output: kv([
      { label: 'Fragments', value: String(frags.length) },
      { label: 'Bytes sent', value: `${wireBytes} (${wireBytes - total} more than the original)` },
      { label: 'Data per full fragment', value: `${frags[0].data} bytes`, hint: v6 ? 'MTU − 40 − extension headers − 8-byte fragment header, rounded down to 8' : 'MTU − header, rounded down to a multiple of 8' },
      ...(v6 ? [{ label: 'Note', value: 'Only the sender fragments in IPv6', hint: 'Routers drop a too-big packet and send ICMPv6 Packet Too Big (RFC 8201).' }] : []),
    ], false) },
  ] };
}
