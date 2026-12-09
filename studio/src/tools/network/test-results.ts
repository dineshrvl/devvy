import { defineTool, type RunContext } from '~/core/types';

const run = (name: 'runPing' | 'runTraceroute' | 'runMtr' | 'runIperf') =>
  async (ctx: RunContext) => (await import('./_resultsRun'))[name](ctx);

const PING = `PING 192.0.2.1 (192.0.2.1) 56(84) bytes of data.
64 bytes from 192.0.2.1: icmp_seq=1 ttl=57 time=21.4 ms
64 bytes from 192.0.2.1: icmp_seq=2 ttl=57 time=19.8 ms
64 bytes from 192.0.2.1: icmp_seq=3 ttl=57 time=35.2 ms
64 bytes from 192.0.2.1: icmp_seq=5 ttl=57 time=20.1 ms
64 bytes from 192.0.2.1: icmp_seq=6 ttl=57 time=22.9 ms
64 bytes from 192.0.2.1: icmp_seq=7 ttl=57 time=20.4 ms
64 bytes from 192.0.2.1: icmp_seq=8 ttl=57 time=48.7 ms
64 bytes from 192.0.2.1: icmp_seq=9 ttl=57 time=20.0 ms
64 bytes from 192.0.2.1: icmp_seq=10 ttl=57 time=19.9 ms

--- 192.0.2.1 ping statistics ---
10 packets transmitted, 9 received, 10% packet loss, time 9012ms
rtt min/avg/max/mdev = 19.800/25.378/48.700/9.375 ms`;

const TRACE = `traceroute to example.net (198.51.100.7), 30 hops max, 60 byte packets
 1  _gateway (192.168.1.1)  0.512 ms  0.470 ms  0.455 ms
 2  10.10.0.1 (10.10.0.1)  8.123 ms  8.001 ms  7.980 ms
 3  * * *
 4  core1.example.net (203.0.113.5)  12.104 ms core2.example.net (203.0.113.9)  12.312 ms  12.200 ms
 5  sat-gw.example.net (203.0.113.33)  598.1 ms  601.7 ms  599.4 ms
 6  198.51.100.7 (198.51.100.7)  603.0 ms  602.2 ms  604.9 ms`;

const MTR = `Start: 2026-03-02T10:00:00+0000
HOST: probe-1                     Loss%   Snt   Last   Avg  Best  Wrst StDev
  1.|-- 192.168.1.1                0.0%    20    0.5   0.6   0.4   0.9   0.1
  2.|-- 10.10.0.1                  0.0%    20    8.2   8.4   7.9  10.1   0.5
  3.|-- 203.0.113.5               15.0%    20   12.3  12.5  12.0  14.2   0.6
  4.|-- 203.0.113.33               0.0%    20  599.0 600.8 597.9 640.2   9.1
  5.|-- 198.51.100.7               5.0%    20  603.1 604.0 601.0 650.3  11.2`;

const IPERF = JSON.stringify({
  start: { connected: [{ socket: 5, local_host: '192.0.2.10', local_port: 50412, remote_host: '198.51.100.7', remote_port: 5201 }], test_start: { protocol: 'TCP', num_streams: 1, blksize: 131072, omit: 0, duration: 5, reverse: 0 } },
  intervals: [[0, 1, 5.9e6, 112, 812], [1, 2, 6.2e6, 3, 1012], [2, 3, 6.0e6, 0, 1100], [3, 4, 4.1e6, 41, 640], [4, 5, 6.1e6, 0, 980]].map(([s, e, bytes, rtx, cwnd]) => {
    const st = { socket: 5, start: s, end: e, seconds: 1, bytes, bits_per_second: bytes * 8, retransmits: rtx, snd_cwnd: cwnd * 1024, rtt: 612000 + rtx * 300, rttvar: 9000, omitted: false, sender: true };
    return { streams: [st], sum: { start: s, end: e, seconds: 1, bytes, bits_per_second: bytes * 8, retransmits: rtx, omitted: false, sender: true } };
  }),
  end: { sum_sent: { start: 0, end: 5, seconds: 5, bytes: 28.3e6, bits_per_second: 45.28e6, retransmits: 156 }, sum_received: { start: 0, end: 5.6, seconds: 5.6, bytes: 27.9e6, bits_per_second: 39.86e6 },
    cpu_utilization_percent: { host_total: 6.1, remote_total: 3.4 }, sender_tcp_congestion: 'cubic', receiver_tcp_congestion: 'cubic' },
}, null, 1);

export default defineTool({
  id: 'network-test-results', name: 'Network Test Results', category: 'devops', icon: 'Activity',
  description: 'Turn ping, traceroute, tracert, mtr and iperf3 output into latency, jitter, loss and throughput statistics with charts.',
  keywords: ['network', 'networking', 'latency', 'jitter', 'packet loss', 'speed test', 'throughput test', 'connectivity'],
  modes: [
    { id: 'ping-output-parser', name: 'Ping output',
      description: 'Latency, jitter and loss statistics and a chart from pasted ping output (Linux, macOS, Windows).',
      help: {
        summary: 'Reads the output of ping as printed by Linux, macOS or Windows and works out loss, the longest run of losses, minimum, average, maximum, standard deviation, percentiles and two kinds of jitter, with a chart of every probe. Losses are found from gaps in the sequence numbers too, so plain Linux output (which prints nothing for a lost reply) works.',
        notes: [
          'Jitter (mean delay variation) is the mean absolute difference between consecutive replies (RFC 3393 delay variation between neighbours). The RFC 3550 figure is the smoothed estimator RTP receivers report: J += (|D| − J)/16.',
          'Standard deviation is the population form, which is what ping\'s mdev and stddev report, so the numbers can be compared.',
          'Windows prints "time<1ms" for fast replies; those count as 0.5 ms.',
          'Linux -D timestamps and -O "no answer yet" lines are understood. English output only.',
        ],
      },
      keywords: ['ping statistics', 'ping jitter', 'packet loss calculator', 'latency statistics', 'rtt', 'ping parser', 'ping chart'],
      inputs: [{ id: 'src', kind: 'code', label: 'Output of ping', sample: PING }],
      run: run('runPing') },
    { id: 'traceroute-parser', name: 'Traceroute output',
      description: 'A hop table with loss and best, average and worst delay from traceroute or Windows tracert output.',
      help: {
        summary: 'Reads traceroute (Linux, macOS) or tracert (Windows) output into a table of hops with each hop\'s addresses, lost probes and delays, a chart of delay by hop, the biggest step in delay along the path, and a warning for loss that does not continue to later hops.',
        notes: ['A hop that loses probes while later hops do not is usually a router that limits the ICMP replies it sends, not a problem on the path.', 'When different routers answer at one hop (load balancing), all are listed.', '!H, !N, !X and similar marks are kept in Notes.'],
      },
      keywords: ['tracert', 'traceroute parser', 'hop latency', 'path analysis', 'route trace'],
      inputs: [{ id: 'src', kind: 'code', label: 'Output of traceroute or tracert', sample: TRACE }],
      run: run('runTraceroute') },
    { id: 'mtr-parser', name: 'mtr report',
      description: 'Loss and delay per hop, with charts, from mtr --report, --csv or --json output.',
      help: {
        summary: 'Reads an mtr report (mtr -r or -rw), mtr --csv or mtr --json and shows the loss and delay to the destination, where persistent loss starts, hops whose loss does not carry on (ICMP rate limiting), and charts of delay and loss by hop.',
        notes: ['Only loss that continues to the last hop affects traffic. Loss at one middle hop alone is that router deprioritising replies to probes.', 'WinMTR and pathping output are not read.'],
      },
      keywords: ['mtr', 'my traceroute', 'mtr report', 'path loss', 'hop loss'],
      inputs: [{ id: 'src', kind: 'code', label: 'mtr output', sample: MTR }],
      run: run('runMtr') },
    { id: 'iperf3-reader', name: 'iperf3 results',
      description: 'Summary, interval table and charts (throughput, retransmissions, RTT, cwnd, UDP jitter and loss) from iperf3 -J output.',
      help: {
        summary: 'Reads the JSON that iperf3 writes with -J (or --json-stream) and shows the sent and received rates, retransmissions or UDP loss and jitter, CPU use, how steady the rate was, and charts per interval: throughput per stream, TCP retransmissions, the sender\'s smoothed RTT and congestion window, or UDP jitter and loss.',
        steps: ['Run the test with -J, for example: iperf3 -c server -t 30 -J > result.json', 'Paste the file\'s contents.'],
        notes: ['The received rate is what arrived; on TCP it is the one to quote. On long-delay links the received figure covers a slightly longer time than the sent one.', 'Omitted (warm-up, -O) intervals are listed but left out of the statistics.', 'RTT and congestion window come from the sender\'s TCP_INFO: they are only present when the sending side ran on Linux (or another OS that reports them).'],
      },
      keywords: ['iperf', 'iperf3 json', 'bandwidth test', 'throughput chart', 'tcp test', 'udp test'],
      inputs: [{ id: 'src', kind: 'code', label: 'iperf3 JSON', language: 'json', sample: IPERF }],
      run: run('runIperf') },
  ],
});
