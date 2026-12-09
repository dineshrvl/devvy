import { defineTool, type OptionSpec, type RunContext } from '~/core/types';

const run = (name: 'runQueue' | 'runSim' | 'runNetem') => async (ctx: RunContext) => (await import('./_simRun'))[name](ctx);

const RATE_CHOICES = [{ value: 'kbps', label: 'kbit/s' }, { value: 'mbps', label: 'Mbit/s' }, { value: 'gbps', label: 'Gbit/s' }];
const rate = (id: string, label: string, def: number, unit = 'mbps'): OptionSpec[] => [
  { id, label, kind: 'number', default: def, min: 0 },
  { id: `${id}Unit`, label: 'Rate unit', kind: 'select', default: unit, choices: RATE_CHOICES },
];
const pct = (id: string, label: string, def = 0, help?: string): OptionSpec => ({ id, label, kind: 'number', default: def, min: 0, max: 100, step: 0.01, unit: '%', help });

export default defineTool({
  id: 'network-simulators', name: 'Network Simulators', category: 'devops', icon: 'Waypoints',
  description: 'Queueing delay at a link (M/M/1, M/D/1, M/M/1/K), a time-step simulation of TCP or UDP through a bottleneck, and tc/netem impairment commands.',
  keywords: ['network', 'networking', 'simulation', 'emulation', 'queue', 'bufferbloat', 'latency', 'packet loss', 'jitter', 'impairment', 'satellite', 'wan'],
  help: {
    summary: 'Model a link before you build or test it: what queuing adds at a given load, how TCP behaves through a bottleneck with a given buffer, loss and delay, and the commands to reproduce those conditions on a test machine.',
    notes: ['Results here are models, not measurements. Each mode states its assumptions.', 'The impairment builder only writes commands for you to review and run; nothing is executed.'],
  },
  modes: [
    { id: 'queue-calculator', name: 'Queueing delay',
      description: 'Mean delay and queue length at a link from its load, with M/M/1, M/D/1 and a finite buffer (M/M/1/K).',
      help: {
        summary: 'Treats a link as a single server queue: packets arrive at random (Poisson) and are sent one at a time. M/M/1 assumes random packet sizes, M/D/1 fixed sizes (it halves the queue wait), and M/M/1/K adds a buffer of K packets to give the loss rate.',
        example: { input: 'λ = 8 packets/s, μ = 10 packets/s', output: 'ρ = 0.8; M/M/1: W = 0.5 s, Lq = 3.2; M/D/1: Wq = 0.2 s, Lq = 1.6', note: 'Kleinrock, Queueing Systems Vol. 1 (1975), ch. 3; Pollaczek-Khinchine mean-value formula.' },
        notes: [
          'M/M/1: W = 1/(μ − λ), Wq = ρ/(μ − λ), Lq = ρ²/(1 − ρ).',
          'M/D/1 (Pollaczek-Khinchine, zero service variance): Wq = ρ/(2μ(1 − ρ)), Lq = ρ²/(2(1 − ρ)).',
          'M/M/1/K blocking: P_K = (1 − ρ)ρ^K / (1 − ρ^(K+1)), with K counting the packet being sent.',
          'Real traffic is burstier than Poisson (self-similar), so these are lower bounds for delay at a given average load.',
        ],
      },
      keywords: ['m/m/1', 'm/d/1', 'mm1', 'md1', 'queueing theory', 'utilisation', 'utilization', 'kleinrock', 'pollaczek-khinchine', 'little'],
      options: [...rate('rate', 'Link rate', 10),
        { id: 'size', label: 'Mean packet size', kind: 'number', default: 1000, min: 1, unit: 'bytes' },
        { id: 'by', label: 'Load given as', kind: 'select', default: 'rate', choices: [{ value: 'rate', label: 'Offered rate' }, { value: 'pps', label: 'Packets per second' }] },
        ...rate('load', 'Offered load', 8),
        { id: 'pps', label: 'Arrival rate', kind: 'number', default: 1000, min: 0, unit: 'packets/s' },
        { id: 'buffer', label: 'Buffer (for M/M/1/K)', kind: 'number', default: 50, min: 1, unit: 'packets' }],
      run: run('runQueue') },
    { id: 'bottleneck-simulator', name: 'Bottleneck simulation',
      description: 'Simulate TCP or UDP through one bottleneck link with a buffer, delay, jitter and random loss, and chart throughput, delay, queue and congestion window.',
      help: {
        summary: 'A discrete-event simulation of traffic through one bottleneck: a FIFO buffer drained at the link rate, a fixed base round-trip time, random loss and jitter after the queue. TCP flows use Reno-style congestion control (slow start, halving on loss, timeouts per RFC 6298). It shows bufferbloat, the effect of loss on long paths and how buffer size trades delay for throughput.',
        example: { input: '20 Mbit/s, 600 ms RTT, 0.1 % loss, 1 flow', output: 'Goodput well below 20 Mbit/s, limited by loss (compare the Mathis line)' },
        notes: [
          'The model: 1500-byte packets (1460 bytes of payload), drop-tail buffer, loss detected when three later packets are acknowledged (like SACK), RTO with a 200 ms floor. No delayed ACKs, no pacing.',
          'It is Reno-like, not CUBIC or BBR, so it is pessimistic on high-BDP paths. Use it to compare settings, not to predict a figure.',
          'The run is repeatable: the same seed gives the same result. Change the seed to see the spread.',
          'Runs are capped at about 3 million packets.',
        ],
      },
      keywords: ['bufferbloat', 'tcp simulation', 'queue', 'congestion window', 'cwnd', 'discrete event', 'buffer sizing', 'satellite', 'reno'],
      options: [...rate('rate', 'Bottleneck rate', 20),
        { id: 'rtt', label: 'Base round-trip time', kind: 'number', default: 600, min: 0, unit: 'ms' },
        pct('loss', 'Random loss', 0.1),
        { id: 'jitter', label: 'Jitter (σ, one way)', kind: 'number', default: 0, min: 0, unit: 'ms' },
        { id: 'buffer', label: 'Buffer', kind: 'number', default: 100, min: 0 },
        { id: 'bufUnit', label: 'Buffer unit', kind: 'select', default: 'packets', choices: [{ value: 'packets', label: 'packets' }, { value: 'ms', label: 'ms at the link rate' }] },
        { id: 'traffic', label: 'Traffic', kind: 'select', default: 'tcp', choices: [{ value: 'tcp', label: 'TCP (Reno-style)' }, { value: 'udp', label: 'UDP at a fixed rate' }] },
        { id: 'flows', label: 'TCP flows', kind: 'number', default: 1, min: 1, max: 16 },
        { id: 'rwnd', label: 'Receive window (0 = unlimited)', kind: 'number', default: 0, min: 0, unit: 'KiB' },
        ...rate('udpRate', 'UDP send rate', 25),
        { id: 'duration', label: 'Duration', kind: 'number', default: 60, min: 0.1, unit: 's' },
        { id: 'reorder', label: 'Let jitter reorder packets', kind: 'toggle', default: false },
        { id: 'seed', label: 'Random seed', kind: 'number', default: 1, min: 1 }],
      live: false,
      run: run('runSim') },
    { id: 'netem-builder', name: 'Impairment profile (tc/netem)',
      description: 'Build Linux tc/netem commands for delay, jitter, loss, duplication, reordering, corruption and rate, with notes for macOS and Windows.',
      help: {
        summary: 'Writes the tc commands to make a Linux interface behave like a slower or worse link, optionally only for traffic to one address or port, in either direction (ingress goes through an ifb device). Also gives the nearest macOS dummynet commands and settings for clumsy and NetLimiter on Windows. The commands are text for you to review: nothing is run.',
        example: { input: 'eth0, 300 ms ± 10 ms, 0.5 % loss, 10 Mbit/s', output: 'tc qdisc replace dev eth0 root netem delay 300ms 10ms distribution normal loss random 0.5% rate 10000kbit limit …' },
        notes: [
          'Syntax per tc-netem(8). netem delays only outgoing packets; for incoming traffic the commands redirect it through ifb0.',
          'netem\'s queue limit defaults to 1000 packets, which drops traffic once rate × delay needs more; the limit here is worked out from the line rate.',
          'Correlation in netem is a simple autocorrelation and does not give a true burst-loss model; for Gilbert-Elliott loss use "loss gemodel" by hand.',
          'Typical figures for satellite and cellular paths vary widely by system and load; enter your own measurements.',
        ],
      },
      keywords: ['netem', 'tc', 'traffic control', 'network emulation', 'wan emulation', 'clumsy', 'netlimiter', 'dummynet', 'dnctl', 'packet loss', 'latency injection', 'chaos'],
      options: [
        { id: 'iface', label: 'Interface', kind: 'text', default: 'eth0' },
        { id: 'direction', label: 'Direction', kind: 'select', default: 'egress', choices: [{ value: 'egress', label: 'Outgoing' }, { value: 'ingress', label: 'Incoming (via ifb)' }, { value: 'both', label: 'Both' }] },
        { id: 'match', label: 'Only traffic to (address or prefix, optional)', kind: 'text', default: '' },
        { id: 'port', label: 'Only this destination port (optional)', kind: 'number', default: 0, min: 0, max: 65535 },
        { id: 'delay', label: 'Delay', kind: 'number', default: 300, min: 0, unit: 'ms' },
        { id: 'jitter', label: 'Jitter', kind: 'number', default: 10, min: 0, unit: 'ms' },
        pct('delayCorr', 'Delay correlation', 0),
        { id: 'dist', label: 'Jitter distribution', kind: 'select', default: 'normal', choices: [{ value: 'normal', label: 'Normal' }, { value: 'pareto', label: 'Pareto' }, { value: 'paretonormal', label: 'Pareto-normal' }, { value: 'uniform', label: 'Uniform' }] },
        pct('loss', 'Loss', 0.5), pct('lossCorr', 'Loss correlation', 0), pct('dup', 'Duplication', 0), pct('reorder', 'Reordering', 0), pct('reorderCorr', 'Reorder correlation', 0), pct('corrupt', 'Corruption', 0),
        { id: 'rate', label: 'Rate limit (0 = none)', kind: 'number', default: 10, min: 0, unit: 'Mbit/s' },
        { id: 'line', label: 'Interface line rate (for the queue limit)', kind: 'number', default: 1000, min: 1, unit: 'Mbit/s' }],
      run: run('runNetem') },
  ],
});
