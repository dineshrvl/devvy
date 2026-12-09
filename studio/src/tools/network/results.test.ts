/** ping, traceroute, mtr and iperf3 parsers, with output samples in each system's own format. */
import { describe, expect, it } from 'vitest';
import type { Output, RunContext } from '~/core/types';
import { ipdvMean, parseIperf, parseMtr, parsePing, parseTraceroute, rfc3550Jitter, runIperf, runPing, stats } from './_resultsRun';

const ctx = (src: string) => ({ input: { src }, files: {}, opt: {}, api: {} as never, signal: new AbortController().signal }) as RunContext;
const kvValue = (o: Output, label: RegExp) => {
  const parts = o.kind === 'multi' ? o.parts.map((p) => p.output) : [o];
  for (const p of parts) if (p.kind === 'kv') { const r = p.rows.find((x) => label.test(x.label)); if (r) return r.value; }
  return undefined;
};

const LINUX = `PING example.com (93.184.215.14) 56(84) bytes of data.
64 bytes from 93.184.215.14: icmp_seq=1 ttl=56 time=10.1 ms
64 bytes from 93.184.215.14: icmp_seq=2 ttl=56 time=12.3 ms
64 bytes from 93.184.215.14: icmp_seq=3 ttl=56 time=11.0 ms
64 bytes from 93.184.215.14: icmp_seq=5 ttl=56 time=10.6 ms

--- example.com ping statistics ---
5 packets transmitted, 4 received, 20% packet loss, time 4006ms
rtt min/avg/max/mdev = 10.100/11.000/12.300/0.836 ms`;

const MACOS = `PING example.com (93.184.215.14): 56 data bytes
64 bytes from 93.184.215.14: icmp_seq=0 ttl=56 time=20.512 ms
Request timeout for icmp_seq 1
64 bytes from 93.184.215.14: icmp_seq=2 ttl=56 time=22.104 ms
64 bytes from 93.184.215.14: icmp_seq=2 ttl=56 time=22.300 ms (DUP!)

--- example.com ping statistics ---
3 packets transmitted, 2 packets received, +1 duplicates, 33.3% packet loss
round-trip min/avg/max/stddev = 20.512/21.308/22.104/0.796 ms`;

const WINDOWS = `\r
Pinging example.com [93.184.215.14] with 32 bytes of data:\r
Reply from 93.184.215.14: bytes=32 time=31ms TTL=56\r
Request timed out.\r
Reply from 93.184.215.14: bytes=32 time<1ms TTL=56\r
Reply from 93.184.215.14: bytes=32 time=33ms TTL=56\r
\r
Ping statistics for 93.184.215.14:\r
    Packets: Sent = 4, Received = 3, Lost = 1 (25% loss),\r
Approximate round trip times in milli-seconds:\r
    Minimum = 0ms, Maximum = 33ms, Average = 21ms\r
`;

describe('ping', () => {
  it('Linux: fills in the missing seq 4 as lost and matches the summary', () => {
    const r = parsePing(LINUX);
    expect(r.os).toBe('linux');
    expect(r.samples.map((s) => s.rtt)).toEqual([10.1, 12.3, 11.0, null, 10.6]);
    expect(r.summary).toEqual({ sent: 5, received: 4, lossPct: 20 });
    expect(r.reported?.dev).toBe(0.836);
    expect(kvValue(runPing(ctx(LINUX)), /loss/i)).toMatch(/20/);
  });
  it('macOS: counts from 0, reads timeouts and keeps a duplicate apart', () => {
    const r = parsePing(MACOS);
    expect(r.os).toBe('macos');
    expect(r.samples.filter((s) => !s.dup).map((s) => s.rtt)).toEqual([20.512, null, 22.104]);
    expect(r.samples.filter((s) => s.dup)).toHaveLength(1);
    expect(r.summary?.lossPct).toBeCloseTo(33.3, 1);
  });
  it('Windows: CRLF, "time<1ms" as 0.5 ms, timeouts in order', () => {
    const r = parsePing(WINDOWS);
    expect(r.os).toBe('windows');
    expect(r.target).toBe('example.com');
    expect(r.samples.map((s) => s.rtt)).toEqual([31, null, 0.5, 33]);
    expect(r.summary).toEqual({ sent: 4, received: 3, lossPct: 25 });
  });
  it('jitter: mean |IPDV| (RFC 3393 style) and the RFC 3550 estimator J += (|D| − J)/16', () => {
    expect(ipdvMean([10, 12, 11, 15])).toBeCloseTo((2 + 1 + 4) / 3, 9);
    // J1 = 2/16 = 0.125; J2 = 0.125 + (1 − 0.125)/16 = 0.1796875.
    expect(rfc3550Jitter([10, 12, 11])).toBeCloseTo(0.1796875, 9);
  });
  it('percentiles by nearest rank', () => {
    const s = stats([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(s.p50).toBe(5); expect(s.p90).toBe(9); expect(s.mean).toBe(5.5);
  });
});

const TRACE_LINUX = `traceroute to example.com (93.184.215.14), 30 hops max, 60 byte packets
 1  _gateway (192.168.1.1)  1.123 ms  1.045 ms  0.998 ms
 2  * * *
 3  10.10.0.1 (10.10.0.1)  612.4 ms  598.1 ms 10.10.0.2 (10.10.0.2)  605.0 ms
 4  edge.example.net (203.0.113.9)  620.2 ms !H  * 621.0 ms`;

const TRACE_WINDOWS = `\r
Tracing route to example.com [93.184.215.14]\r
over a maximum of 30 hops:\r
\r
  1    <1 ms    <1 ms    <1 ms  192.168.1.1\r
  2     *        *        *     Request timed out.\r
  3   601 ms   598 ms   600 ms  sat-gw.example.net [10.10.0.1]\r
  4    15 ms     *       16 ms  93.184.215.14\r
\r
Trace complete.\r
`;

describe('traceroute', () => {
  it('Linux: names, all-star hops, a second address on one hop and !H annotations', () => {
    const r = parseTraceroute(TRACE_LINUX);
    expect(r.windows).toBe(false);
    expect(r.target).toBe('example.com (93.184.215.14)');
    expect(r.hops.map((h) => h.hop)).toEqual([1, 2, 3, 4]);
    expect(r.hops[0].probes.map((p) => p.rtt)).toEqual([1.123, 1.045, 0.998]);
    expect(r.hops[1].probes.every((p) => p.rtt === null)).toBe(true);
    expect(r.hops[2].probes.map((p) => p.ip)).toEqual(['10.10.0.1', '10.10.0.1', '10.10.0.2']);
    expect(r.hops[3].probes[0].note).toBe('!H');
  });
  it('Windows tracert: <1 ms, timeouts and the host after the times', () => {
    const r = parseTraceroute(TRACE_WINDOWS);
    expect(r.windows).toBe(true);
    expect(r.hops).toHaveLength(4);
    expect(r.hops[0].probes.map((p) => p.rtt)).toEqual([0.5, 0.5, 0.5]);
    expect(r.hops[1].probes.every((p) => p.rtt === null)).toBe(true);
    expect(r.hops[2].probes[0]).toMatchObject({ host: 'sat-gw.example.net', ip: '10.10.0.1', rtt: 601 });
    expect(r.hops[3].probes.map((p) => p.rtt)).toEqual([15, null, 16]);
  });
});

const MTR_REPORT = `Start: 2026-03-01T10:00:00+0000
HOST: probe                       Loss%   Snt   Last   Avg  Best  Wrst StDev
  1.|-- 192.168.1.1                0.0%    10    0.8   0.9   0.7   1.2   0.1
  2.|-- 10.10.0.1                 30.0%    10  601.2 605.3 598.0 640.1  12.4
  3.|-- ???                       100.0    10    0.0   0.0   0.0   0.0   0.0
  4.|-- 93.184.215.14              0.0%    10  612.0 615.5 609.9 650.2  11.0`;

const MTR_JSON = JSON.stringify({ report: { mtr: { dst: 'example.com' }, hubs: [
  { count: 1, host: '192.168.1.1', 'Loss%': 0, Snt: 10, Last: 0.8, Avg: 0.9, Best: 0.7, Wrst: 1.2, StDev: 0.1 },
  { count: 2, host: '93.184.215.14', 'Loss%': 10, Snt: 10, Last: 15, Avg: 16, Best: 14, Wrst: 20, StDev: 1.5 },
] } });

const MTR_CSV = `Mtr_Version,Start_Time,Status,Host,Hop,Ip,Loss%,Snt, ,Last,Avg,Best,Wrst,StDev,
MTR.0.95,1700000000,OK,example.com,1,192.168.1.1,0.00,10,0,0.80,0.90,0.70,1.20,0.10,
MTR.0.95,1700000000,OK,example.com,2,93.184.215.14,10.00,10,0,15.00,16.00,14.00,20.00,1.50,`;

describe('mtr', () => {
  it('report (-r -w): loss and averages per hop, including a 100 % hop without a % sign', () => {
    const h = parseMtr(MTR_REPORT);
    expect(h.map((x) => x.hop)).toEqual([1, 2, 3, 4]);
    expect(h[1]).toMatchObject({ host: '10.10.0.1', loss: 30, sent: 10, avg: 605.3, worst: 640.1, stdev: 12.4 });
    expect(h[2].loss).toBe(100);
  });
  it('JSON (--json)', () => {
    const h = parseMtr(MTR_JSON);
    expect(h[1]).toMatchObject({ hop: 2, host: '93.184.215.14', loss: 10, avg: 16 });
  });
  it('CSV (--csv)', () => {
    const h = parseMtr(MTR_CSV);
    expect(h).toHaveLength(2);
    expect(h[1]).toMatchObject({ hop: 2, host: '93.184.215.14', loss: 10, avg: 16, worst: 20 });
  });
});

const iv = (start: number, bps: number, extra: Record<string, number> = {}) => ({
  streams: [{ socket: 5, start, end: start + 1, seconds: 1, bytes: bps / 8, bits_per_second: bps, ...extra }],
  sum: { start, end: start + 1, seconds: 1, bytes: bps / 8, bits_per_second: bps, omitted: false, ...extra },
});
const IPERF_TCP = JSON.stringify({
  start: { test_start: { protocol: 'TCP', num_streams: 1, duration: 3 } },
  intervals: [iv(0, 90e6, { retransmits: 3, snd_cwnd: 1_000_000, rtt: 600_000 }), iv(1, 95e6, { retransmits: 0, snd_cwnd: 1_200_000, rtt: 610_000 }), iv(2, 94e6, { retransmits: 1, snd_cwnd: 1_100_000, rtt: 605_000 })],
  end: { sum_sent: { seconds: 3, bytes: 34_875_000, bits_per_second: 93e6, retransmits: 4 }, sum_received: { seconds: 3, bytes: 34_500_000, bits_per_second: 92e6 } },
});
const IPERF_UDP = JSON.stringify({
  start: { test_start: { protocol: 'UDP', num_streams: 1, duration: 2 } },
  intervals: [iv(0, 10e6, { packets: 860, lost_packets: 0 }), iv(1, 10e6, { packets: 860, lost_packets: 9 })],
  end: { sum: { seconds: 2, bytes: 2_500_000, bits_per_second: 10e6, jitter_ms: 0.42, lost_packets: 9, packets: 1720, lost_percent: 0.523 } },
});
const IPERF_STREAM = [
  { event: 'start', data: { test_start: { protocol: 'TCP', num_streams: 1 } } },
  { event: 'interval', data: iv(0, 50e6) },
  { event: 'interval', data: iv(1, 60e6) },
  { event: 'end', data: { sum_sent: { seconds: 2, bytes: 13_750_000, bits_per_second: 55e6 }, sum_received: { seconds: 2, bytes: 13_700_000, bits_per_second: 54.8e6 } } },
].map((x) => JSON.stringify(x)).join('\n');

describe('iperf3', () => {
  it('TCP (-J): throughput and retransmits', () => {
    const out = runIperf(ctx(IPERF_TCP));
    expect(kvValue(out, /Received throughput/)).toMatch(/92/);
    expect(JSON.stringify(out)).toMatch(/Retransmi/);
  });
  it('UDP: jitter and loss from the end summary', () => {
    const out = JSON.stringify(runIperf(ctx(IPERF_UDP)));
    expect(out).toMatch(/0\.42/);
    expect(out).toMatch(/0\.523|0\.52/);
  });
  it('--json-stream (one event per line)', () => {
    const j = parseIperf(IPERF_STREAM);
    expect(j.intervals).toHaveLength(2);
    expect(j.end.sum_received.bits_per_second).toBe(54.8e6);
    expect(kvValue(runIperf(ctx(IPERF_STREAM)), /Received throughput/)).toMatch(/54\.8/);
  });
  it('reports iperf3 errors and refuses text that is not JSON', () => {
    expect(() => runIperf(ctx('{"error": "unable to connect to server: Connection refused"}'))).toThrow(/Connection refused/);
    expect(() => runIperf(ctx('Connecting to host 10.0.0.1, port 5201'))).toThrow(/not iperf3 JSON/);
  });
});
