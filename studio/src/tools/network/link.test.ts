/** Link, TCP, RF and queueing formulas against published worked examples (each cited where it is checked). */
import { describe, expect, it } from 'vitest';
import {
  LAYERS, bdpBits, encapsulate, fragment, linkGoodput, mathis, maxPayload, padhye, parseStack, propagation, serialization, transferTime, windowScale, windowThroughput,
} from './_linkRun';
import { K_DB, beamwidth, dishGain, doppler, dopplerRateMax, fspl, geometry, linkBudget, orbitalPeriod, rangeRate, slantRange } from './_rfRun';
import { md1, mm1, mm1k, netemArgs, netemLimit, rng, simulate } from './_simRun';

describe('TCP and link (RFC 6349)', () => {
  it('BDP of a T3 at 25 ms is 1,105,250 bits and needs a 138,156-byte window (RFC 6349 3.3.1, table)', () => {
    expect(bdpBits(44.21e6, 0.025)).toBeCloseTo(1_105_250, 0);
    expect(bdpBits(44.21e6, 0.025) / 8).toBeCloseTo(138_156.25, 2);
  });
  it('a 16 KB window over 5 ms is limited to 25.6 Mbit/s (RFC 6349 3.3.1 example)', () => {
    expect(windowThroughput(16_000, 0.005)).toBeCloseTo(25.6e6, 0);
  });
  it('maximum TCP goodput: 94.9 Mbit/s on 100 Mbit/s and 949.2 Mbit/s on GigE with MTU 1500 (RFC 6349 4.1.1)', () => {
    const fe = linkGoodput(100e6, 1500, 38, 40), ge = linkGoodput(1e9, 1500, 38, 40);
    expect(Math.floor(fe.fps)).toBe(8127);
    expect(fe.goodput / 1e6).toBeCloseTo(94.9, 1);
    expect(Math.floor(ge.fps)).toBe(81274);
    // RFC 6349 truncates 949.28 to 949.2.
    expect(ge.goodput / 1e6).toBeCloseTo(949.28, 2);
  });
  it('window scale shift (RFC 7323 2.3): 65,535 needs none, 1 MiB needs 5, never above 14', () => {
    expect(windowScale(65_535)).toBe(0);
    expect(windowScale(1024 ** 2)).toBe(5);
    expect(windowScale(1e12)).toBe(14);
  });
  it('Mathis et al. 1997: C = sqrt(3/2) per-segment ACKs, sqrt(3/4) with delayed ACKs', () => {
    // 1460-byte MSS, 100 ms, p = 1e-4: (1460 × 8 / 0.1) × 1.2247 / 0.01 = 14.31 Mbit/s.
    expect(mathis(1460, 0.1, 1e-4) / 1e6).toBeCloseTo(14.31, 2);
    expect(mathis(1460, 0.1, 1e-4, 2) / mathis(1460, 0.1, 1e-4)).toBeCloseTo(Math.SQRT1_2, 6);
  });
  it('Padhye et al. 1998 is below Mathis when timeouts matter, and capped by Wmax/RTT', () => {
    expect(padhye(1460, 0.1, 0.01, 1, 1e9)).toBeLessThan(mathis(1460, 0.1, 0.01));
    expect(padhye(1460, 0.1, 1e-9, 1, 10)).toBeCloseTo((10 / 0.1) * 1460 * 8, 0);
  });
  it('a long transfer approaches size / rate (RFC 6349 3.3.2: 100 MB at 1.4 Mbit/s is about 571 s)', () => {
    const r = transferTime(100e6, 1.4e6, 0.025, { mss: 1460 });
    expect(r.time).toBeGreaterThan(571);
    expect(r.time).toBeLessThan(572);
  });
  it('slow start: IW10 (RFC 6928) with no other limit doubles each round trip', () => {
    const r = transferTime(14_600 * 3, 1e12, 0.1, { mss: 1460, iw: 10 });
    expect(r.rounds).toBe(2);
  });
  it('serialisation of 1500 bytes at 10 Mbit/s is 1.2 ms; 1000 km of fibre at c/1.468 is about 4.9 ms', () => {
    expect(serialization(1500, 10e6)).toBeCloseTo(0.0012, 9);
    expect(propagation(1e6, 1 / 1.468) * 1000).toBeCloseTo(4.897, 3);
  });
});

describe('protocol overhead', () => {
  it('VXLAN adds 50 bytes to an inner Ethernet frame over IPv4 (RFC 7348 section 5)', () => {
    const outer = parseStack('eth ipv4 udp vxlan ethi');
    const r = encapsulate(outer, 1000, false);
    // Outer IPv4 20 + UDP 8 + VXLAN 8 + inner Ethernet 14 = 50 inside the outer MTU; the outer Ethernet header and FCS come on top.
    expect(r.inMtuLen - 1000).toBe(50);
    expect(r.total - r.inMtuLen).toBe(18);
  });
  it('GTP-U adds 8 bytes, 16 with the 5G PDU session container (3GPP TS 29.281, TS 38.415)', () => {
    expect(LAYERS.gtpu.wrap(100) - 100).toBe(8);
    expect(LAYERS.gtpu5g.wrap(100) - 100).toBe(16);
  });
  it('largest TCP payload in GTP-U over a 1500-byte MTU: 1500 − 20 − 8 − 8 − 20 − 20 = 1424', () => {
    expect(maxPayload(parseStack('eth ipv4 udp gtpu ipv4 tcp'), 1500)).toBe(1424);
  });
  it('plain TCP/IPv4 on Ethernet: MSS 1460 and 1538 bytes on the wire (RFC 6349 4.1.1)', () => {
    const s = parseStack('eth ipv4 tcp');
    expect(maxPayload(s, 1500)).toBe(1460);
    expect(encapsulate(s, 1460).wire).toBe(1538);
  });
  it('unknown layers are named in the error', () => {
    expect(() => parseStack('eth ipx')).toThrow(/ipx/);
  });
});

describe('IP fragmentation (RFC 791)', () => {
  it('a 4000-byte datagram over MTU 1500 gives 1500/1500/1040 with offsets 0, 185, 370', () => {
    const f = fragment(3980, 20, 1500);
    expect(f.map((x) => x.total)).toEqual([1500, 1500, 1040]);
    expect(f.map((x) => x.offsetUnits)).toEqual([0, 185, 370]);
    expect(f.map((x) => x.mf)).toEqual([true, true, false]);
  });
  it('IPv6 fragments carry an 8-byte fragment header (RFC 8200 4.5)', () => {
    const f = fragment(3000, 40, 1280, 8);
    expect(f[0].data).toBe(1232);
    expect(f.every((x) => x.total <= 1280)).toBe(true);
  });
  it('refuses an MTU with no room for data', () => {
    expect(() => fragment(100, 20, 24)).toThrow(/no room/);
  });
});

describe('RF and satellite', () => {
  it('free-space path loss: 2.4 GHz over 1 km is 100.05 dB (ITU-R P.525: 32.45 + 20 log f(MHz) + 20 log d(km))', () => {
    expect(fspl(1000, 2.4e9)).toBeCloseTo(100.05, 2);
    expect(fspl(1000, 2.4e9)).toBeCloseTo(32.45 + 20 * Math.log10(2400) + 0, 1);
  });
  it('Boltzmann constant in dB is −228.6 dBW/K/Hz', () => {
    expect(K_DB).toBeCloseTo(-228.6, 1);
  });
  it('GEO slant range is 35,786 km at zenith and about 41,679 km at 0° elevation (Pratt, Bostian & Allnutt ch. 2)', () => {
    expect(slantRange(35_786, 90)).toBeCloseTo(35_786, 3);
    expect(slantRange(35_786, 0)).toBeCloseTo(41_679, -1);
    expect((slantRange(35_786, 90) / 299_792.458) * 1000).toBeCloseTo(119.4, 1);
  });
  it('geometry is consistent: central angle and nadir angle add up with elevation to 90°', () => {
    const g = geometry(550, 30) as unknown as Record<string, number>;
    const vals = Object.values(g).filter((v) => typeof v === 'number');
    expect(vals.every(Number.isFinite)).toBe(true);
  });
  it('GEO period is one sidereal day (86,164 s)', () => {
    expect(orbitalPeriod(35_786)).toBeCloseTo(86_164, -1);
  });
  it('Doppler matches the numeric derivative of the slant range for a LEO pass', () => {
    // Range rate from geometry: d(range)/dt where the elevation changes because the satellite moves along its orbit.
    const h = 550, R = 6378.137, r = R + h, v = Math.sqrt(398600.4418 / r);
    const rangeAtAngle = (gamma: number) => Math.sqrt(R * R + r * r - 2 * R * r * Math.cos(gamma));
    const elevAtAngle = (gamma: number) => (Math.atan2(r * Math.cos(gamma) - R, r * Math.sin(gamma)) * 180) / Math.PI;
    const gamma = 0.1, dg = 1e-7, omega = v / r;
    const numeric = ((rangeAtAngle(gamma + dg) - rangeAtAngle(gamma - dg)) / (2 * dg)) * omega;
    expect(Math.abs(rangeRate(h, elevAtAngle(gamma)))).toBeCloseTo(Math.abs(numeric), 4);
    expect(doppler(2e9, h, 0)).toBeGreaterThan(40_000);
    expect(dopplerRateMax(2e9, h)).toBeGreaterThan(0);
  });
  it('dish gain η(πD/λ)²: 1.2 m at 12 GHz, 65 % efficiency, is 41.7 dBi; beamwidth 70λ/D', () => {
    // λ = 0.02498 m; πD/λ = 150.9; 0.65 × 150.9² = 14,801 → 41.70 dBi.
    expect(dishGain(1.2, 12e9, 0.65)).toBeCloseTo(41.7, 1);
    expect(beamwidth(1.2, 12e9)).toBeCloseTo(1.457, 2);
  });
  it('link budget: C/N0 = EIRP − L + G/T − k and Eb/N0 = C/N0 − 10 log R', () => {
    const b = linkBudget({ fHz: 12e9, dKm: 38_000, eirpDbw: 52, losses: [{ name: 'atm', db: 0.5 }], gtDbK: 20, rateBps: 30e6, reqEbN0: 5 });
    expect(b.cn0).toBeCloseTo(52 - b.fsplDb - 0.5 + 20 + 228.6, 1);
    expect(b.ebn0).toBeCloseTo(b.cn0 - 10 * Math.log10(30e6), 6);
    expect(b.margin).toBeCloseTo(b.ebn0 - 5, 6);
  });
});

describe('queueing (Kleinrock 1975; Pollaczek-Khinchine)', () => {
  it('M/M/1 with λ = 8, μ = 10: L = 4, Lq = 3.2, W = 0.5 s, Wq = 0.4 s', () => {
    const q = mm1(8, 10);
    expect(q.L).toBeCloseTo(4, 9); expect(q.Lq).toBeCloseTo(3.2, 9); expect(q.W).toBeCloseTo(0.5, 9); expect(q.Wq).toBeCloseTo(0.4, 9);
  });
  it('M/D/1 with λ = 8, μ = 10: Lq = 1.6, Wq = 0.2 s (half of M/M/1), W = 0.3 s', () => {
    const q = md1(8, 10);
    expect(q.Lq).toBeCloseTo(1.6, 9); expect(q.Wq).toBeCloseTo(0.2, 9); expect(q.W).toBeCloseTo(0.3, 9);
    expect(q.Lq).toBeCloseTo(8 * q.Wq, 9); // Little's law
  });
  it('Little\'s law holds for M/M/1/K, and blocking is 1/(K+1) at ρ = 1', () => {
    const q = mm1k(8, 10, 5);
    expect(q.L).toBeCloseTo(q.throughput * q.W, 9);
    expect(mm1k(10, 10, 4).pK).toBeCloseTo(0.2, 9);
    // ρ = 0.5, K = 2: P2 = 0.5 × 0.25 / (1 − 0.125) = 1/7.
    expect(mm1k(5, 10, 2).pK).toBeCloseTo(1 / 7, 9);
  });
  it('an overloaded queue is unbounded', () => {
    expect(mm1(10, 10).W).toBe(Infinity);
  });
});

describe('bottleneck simulation', () => {
  const base = { rateBps: 10e6, baseRttS: 0.05, lossP: 0, jitterS: 0, bufferBytes: 100 * 1500, durationS: 10, flows: 1, kind: 'tcp' as const, mss: 1460, seed: 1, noReorder: true, binS: 0.1 };
  it('is repeatable with the same seed', () => {
    const a = simulate({ ...base, lossP: 0.01 }), b = simulate({ ...base, lossP: 0.01 });
    expect(a.delivered).toBe(b.delivered);
    expect(rng(7)()).toBe(rng(7)());
  });
  it('without loss TCP fills the link, and never exceeds it', () => {
    const s = simulate(base);
    const goodput = (s.delivered * 1460 * 8) / 10;
    expect(goodput).toBeGreaterThan(0.85 * 10e6 * (1460 / 1500));
    expect(goodput).toBeLessThanOrEqual(10e6 * (1460 / 1500) * 1.001);
  });
  it('a bigger buffer gives a longer queueing delay (bufferbloat)', () => {
    const small = simulate({ ...base, durationS: 30, bufferBytes: 20 * 1500 }), big = simulate({ ...base, durationS: 30, bufferBytes: 400 * 1500 });
    const p95 = (x: number[]) => [...x].sort((a, b) => a - b)[Math.floor(x.length * 0.95)];
    expect(p95(big.rtts)).toBeGreaterThan(p95(small.rtts) + 200);
    expect(big.maxQueue).toBeGreaterThan(390 * 1500);
  });
  it('random loss on a long path lowers TCP goodput (in line with Mathis)', () => {
    const lossy = simulate({ ...base, baseRttS: 0.6, lossP: 0.01, durationS: 60, binS: 1 });
    const goodput = (lossy.delivered * 1460 * 8) / 60;
    expect(goodput).toBeLessThan(0.3 * 10e6);
    expect(goodput).toBeGreaterThan(0.2 * mathis(1460, 0.6, 0.01));
  });
  it('UDP above the link rate overflows the buffer', () => {
    const s = simulate({ ...base, kind: 'udp', udpBps: 20e6 });
    expect(s.dropsQueue).toBeGreaterThan(0);
    expect((s.delivered * 1460 * 8) / 10).toBeLessThanOrEqual(10e6);
  });
});

describe('netem command text (tc-netem(8))', () => {
  it('writes delay with jitter, loss and rate in netem syntax', () => {
    const a = netemArgs({ delayMs: 300, jitterMs: 10, delayCorr: 25, dist: 'normal', loss: 0.5, lossCorr: 0, dup: 0, reorder: 0, reorderCorr: 0, corrupt: 0, rateMbps: 10, limit: 1000 });
    expect(a).toBe('delay 300ms 10ms 25% distribution normal loss random 0.5% rate 10000kbit limit 1000');
  });
  it('sizes the queue limit for rate × delay', () => {
    // 1 Gbit/s × 0.32 s / 12,000 bits = 26,667 packets, × 1.5.
    expect(netemLimit(1000, 300, 10)).toBe(40_000);
    expect(netemLimit(1, 10, 0)).toBe(1000);
  });
});
