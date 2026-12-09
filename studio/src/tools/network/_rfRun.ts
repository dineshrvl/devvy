/**
 * RF and satellite link calculators (rf-link.ts). Formulas are cited where they are used and in the tests.
 */
import { Idle, type KvRow, type Output, type RunContext } from '~/core/types';
import { C, RATE_UNITS, fmtRate, fmtTime, pos, sig } from './_linkRun';
import { chartOutput } from './_chart';

/** WGS 84 equatorial radius, km. */
export const R_E = 6378.137;
/** Earth's gravitational parameter, km³/s² (IERS / WGS 84). */
export const MU = 398600.4418;
/** Boltzmann's constant in dB: 10·log10(1.380649e-23 J/K) = -228.6 dBW/K/Hz. */
export const K_DB = 10 * Math.log10(1.380649e-23);

export const db = (x: number) => 10 * Math.log10(x);
export const undb = (x: number) => 10 ** (x / 10);

/** Free-space path loss (ITU-R P.525-4 eq. 6 in its exact form): 20·log10(4π·d·f / c). d in m, f in Hz. */
export const fspl = (dM: number, fHz: number) => 20 * Math.log10((4 * Math.PI * dM * fHz) / C);
/** Parabolic antenna gain: G = η·(π·D·f / c)² (e.g. Pratt, Bostian & Allnutt, Satellite Communications, ch. 4). */
export const dishGain = (diameterM: number, fHz: number, eff: number) => db(eff * ((Math.PI * diameterM * fHz) / C) ** 2);
/** Half-power beamwidth of a parabolic dish, the usual ≈ 70·λ/D degrees. */
export const beamwidth = (diameterM: number, fHz: number) => (70 * (C / fHz)) / diameterM;

/**
 * Slant range from a ground station to a satellite at altitude h seen at elevation ε (spherical Earth):
 * d = R·[√(((R + h)/R)² − cos²ε) − sin ε]  (spherical-Earth geometry, as in Pratt, Bostian & Allnutt, Satellite Communications, ch. 2).
 */
export function slantRange(hKm: number, elevDeg: number, re = R_E): number {
  const e = (elevDeg * Math.PI) / 180, k = (re + hKm) / re;
  return re * (Math.sqrt(k * k - Math.cos(e) ** 2) - Math.sin(e));
}
/** Nadir angle at the satellite and Earth central angle, degrees (law of sines on the Earth-centre, station, satellite triangle). */
export function geometry(hKm: number, elevDeg: number, re = R_E) {
  const e = (elevDeg * Math.PI) / 180;
  const nadir = Math.asin((re * Math.cos(e)) / (re + hKm));
  const central = Math.PI / 2 - e - nadir;
  return { nadirDeg: (nadir * 180) / Math.PI, centralDeg: (central * 180) / Math.PI, groundKm: re * central };
}
export const orbitalSpeed = (hKm: number) => Math.sqrt(MU / (R_E + hKm)); // km/s, circular orbit
export const orbitalPeriod = (hKm: number) => 2 * Math.PI * Math.sqrt((R_E + hKm) ** 3 / MU); // s
/**
 * Range rate of a satellite in a circular orbit, for a pass through the zenith, ignoring Earth's rotation:
 * ṙ = v·R·cos ε / (R + h). (From d·ḋ = R·r·sin γ·γ̇ with γ̇ = v / r and sin γ / d = cos ε / r.) km/s.
 */
export const rangeRate = (hKm: number, elevDeg: number) => (orbitalSpeed(hKm) * R_E * Math.cos((elevDeg * Math.PI) / 180)) / (R_E + hKm);
/** Doppler shift f·ṙ/c, Hz (first order; ṙ ≪ c). */
export const doppler = (fHz: number, hKm: number, elevDeg: number) => (fHz * rangeRate(hKm, elevDeg) * 1000) / C;
/** Largest Doppler rate, at the zenith: f/c · R·v² / (r·h), Hz/s. */
export const dopplerRateMax = (fHz: number, hKm: number) => (fHz / C) * ((R_E * orbitalSpeed(hKm) ** 2) / ((R_E + hKm) * hKm)) * 1000;

const kv = (rows: KvRow[], hero = true): Output => ({ kind: 'kv', hero, rows });
const FREQ_UNITS: Record<string, number> = { mhz: 1e6, ghz: 1e9, khz: 1e3, hz: 1 };
const freqOf = (o: Record<string, unknown>) => pos(o.freq, 'the frequency') * (FREQ_UNITS[String(o.freqUnit ?? 'ghz')] ?? 1e9);
const DIST_UNITS: Record<string, number> = { m: 1, km: 1e3, mi: 1609.344, nmi: 1852 };
export const altitudeOf = (o: Record<string, unknown>) => (o.orbit && o.orbit !== 'custom' ? Number(o.orbit) : pos(o.altitude, 'the altitude'));

export function runFspl(ctx: RunContext): Output {
  const f = freqOf(ctx.opt), d = pos(ctx.opt.distance, 'the distance') * (DIST_UNITS[String(ctx.opt.distUnit ?? 'km')] ?? 1e3);
  const L = fspl(d, f);
  return kv([
    { label: 'Free-space path loss', value: `${L.toFixed(2)} dB`, hint: '20·log10(4π·d·f / c), ITU-R P.525' },
    { label: 'Wavelength', value: `${sig((C / f) * 100)} cm` },
    { label: 'Per doubling of distance', value: '+6.02 dB' },
    { label: 'Received power at 0 dBi with 1 W (30 dBm) sent', value: `${sig(30 - L)} dBm`, hint: 'Isotropic antennas both ends' },
    { label: 'First Fresnel zone radius at mid-path', value: `${sig(Math.sqrt((C / f) * d / 4))} m`, hint: 'r = √(λ·d1·d2 / (d1 + d2)); keep 60 % of it clear of obstacles' },
  ]);
}

export function runDb(ctx: RunContext): Output {
  const o = ctx.opt;
  const op = String(o.op ?? 'power');
  if (op === 'power') {
    const v = Number(o.value);
    if (!isFinite(v)) throw new Idle('Enter a value');
    const unit = String(o.unit ?? 'dbm');
    const mw = unit === 'dbm' ? undb(v) : unit === 'dbw' ? undb(v) * 1000 : unit === 'mw' ? v : unit === 'w' ? v * 1000 : unit === 'uw' ? v / 1000 : NaN;
    if (!(mw > 0)) throw new Error('Power must be more than 0 to be written in dB.');
    const dbm = db(mw), r = Number(o.ohms) || 50;
    return kv([
      { label: 'dBm', value: sig(dbm, 6) }, { label: 'dBW', value: sig(dbm - 30, 6) },
      { label: 'Milliwatts', value: `${sig(mw, 6)} mW` }, { label: 'Watts', value: `${sig(mw / 1000, 6)} W` },
      { label: `Voltage across ${r} Ω (RMS)`, value: `${sig(Math.sqrt((mw / 1000) * r), 5)} V`, hint: `${sig(dbm + 90 + db(r), 5)} dBµV` },
    ]);
  }
  if (op === 'sum') {
    const vals = String(o.list ?? '').split(/[\s,;]+/).filter(Boolean).map(Number);
    if (!vals.length) throw new Idle('Enter powers in dBm');
    if (vals.some((x) => !isFinite(x))) throw new Error('Enter numbers in dBm separated by spaces or commas.');
    const sum = db(vals.reduce((n, x) => n + undb(x), 0));
    return kv([
      { label: 'Total power', value: `${sig(sum, 5)} dBm`, hint: '10·log10(Σ 10^(Pi/10)): powers of uncorrelated signals add in milliwatts' },
      { label: 'Largest single', value: `${Math.max(...vals)} dBm`, hint: `Two equal powers add to +3.01 dB` },
      { label: 'Total in mW', value: `${sig(undb(sum), 5)} mW` },
    ]);
  }
  if (op === 'ratio') {
    const a = pos(o.a, 'the first value'), b = pos(o.b, 'the second value');
    return kv([
      { label: 'Power ratio in dB', value: `${sig(db(a / b), 6)} dB`, hint: '10·log10(P1/P2)' },
      { label: 'Voltage or current ratio in dB', value: `${sig(20 * Math.log10(a / b), 6)} dB`, hint: '20·log10(V1/V2), same impedance' },
      { label: `${sig(Number(o.a))} dB as a power ratio`, value: sig(undb(Number(o.a)), 6) },
      { label: `${sig(Number(o.a))} dB as a voltage ratio`, value: sig(10 ** (Number(o.a) / 20), 6) },
    ]);
  }
  // Thermal noise floor: N = k·T·B (Johnson-Nyquist); at 290 K, -174 dBm/Hz.
  const bw = pos(o.bw, 'the bandwidth'), nf = Number(o.nf) || 0, t = Number(o.temp) || 290;
  const n0 = K_DB + db(t) + 30;
  const floor = n0 + db(bw) + nf;
  return kv([
    { label: 'Noise floor', value: `${sig(floor, 5)} dBm`, hint: `k·T·B + noise figure, T = ${t} K` },
    { label: 'Noise density (kT)', value: `${sig(n0, 5)} dBm/Hz` },
    { label: 'Noise temperature of the noise figure', value: `${sig(290 * (undb(nf) - 1), 5)} K`, hint: 'Te = 290·(F − 1)' },
    { label: 'Sensitivity for 10 dB SNR', value: `${sig(floor + 10, 5)} dBm` },
  ]);
}

export interface BudgetIn { fHz: number; dKm: number; eirpDbw: number; losses: { name: string; db: number }[]; gtDbK: number; rateBps: number; bwHz?: number; reqEbN0?: number; rxGainDbi?: number }
export function linkBudget(b: BudgetIn) {
  const L = fspl(b.dKm * 1000, b.fHz);
  const other = b.losses.reduce((n, x) => n + x.db, 0);
  // C/N0 = EIRP − losses + G/T − k (e.g. ITU Handbook on Satellite Communications; Pratt et al. ch. 4).
  const cn0 = b.eirpDbw - L - other + b.gtDbK - K_DB;
  const ebn0 = cn0 - db(b.rateBps);
  return { fsplDb: L, otherDb: other, cn0, ebn0, cn: b.bwHz ? cn0 - db(b.bwHz) : undefined, margin: b.reqEbN0 !== undefined ? ebn0 - b.reqEbN0 : undefined,
    rxDbw: b.rxGainDbi !== undefined ? b.eirpDbw - L - other + b.rxGainDbi : undefined, shannonBps: b.bwHz ? b.bwHz * Math.log2(1 + undb(cn0 - db(b.bwHz))) : undefined };
}

export function runLinkBudget(ctx: RunContext): Output {
  const o = ctx.opt;
  const f = freqOf(o);
  const dKm = o.path === 'geometry' ? slantRange(altitudeOf(o), Number(o.elevation ?? 30)) : pos(o.distance, 'the distance');
  const rows: (string | number)[][] = [];
  let eirp: number;
  if (o.eirpFrom === 'direct') { eirp = Number(o.eirp); rows.push(['EIRP', '', sig(eirp, 5), 'dBW']); }
  else {
    const p = db(pos(o.txPower, 'the transmit power'));
    const g = o.txAntenna === 'dish' ? dishGain(pos(o.txDish, 'the dish diameter'), f, pos(o.txEff, 'the efficiency') / 100) : Number(o.txGain);
    const feed = Number(o.txLoss) || 0;
    eirp = p + g - feed;
    rows.push(['Transmit power', sig(p, 5), '', 'dBW'], ['Transmit antenna gain', sig(g, 5), '', 'dBi'], ['Feeder and line loss', sig(-feed, 5), '', 'dB'], ['EIRP', '', sig(eirp, 5), 'dBW']);
  }
  const losses = [['Atmospheric (gases)', o.atmos], ['Rain', o.rain], ['Pointing', o.pointing], ['Polarisation', o.polar], ['Other', o.otherLoss]]
    .map(([name, v]) => ({ name: String(name), db: Number(v) || 0 }));
  let gt: number, rxGain: number | undefined;
  if (o.gtFrom === 'direct') gt = Number(o.gt);
  else {
    rxGain = o.rxAntenna === 'dish' ? dishGain(pos(o.rxDish, 'the dish diameter'), f, pos(o.rxEff, 'the efficiency') / 100) : Number(o.rxGain);
    const T = pos(o.tsys, 'the system noise temperature');
    gt = rxGain - db(T);
  }
  if (![eirp, gt].every(isFinite)) throw new Idle('Fill in the link');
  const rate = pos(o.rate, 'the data rate') * (RATE_UNITS[String(o.rateUnit ?? 'mbps')] ?? 1e6);
  const bw = o.bw ? pos(o.bw, 'the bandwidth') * 1e6 : undefined;
  const r = linkBudget({ fHz: f, dKm, eirpDbw: eirp, losses, gtDbK: gt, rateBps: rate, bwHz: bw, reqEbN0: o.req === '' || o.req === undefined ? undefined : Number(o.req), rxGainDbi: rxGain });
  rows.push(['Free-space path loss', sig(-r.fsplDb, 5), '', 'dB'], ...losses.filter((l) => l.db).map((l) => [`${l.name} loss`, sig(-l.db, 5), '', 'dB']),
    ['Receive G/T', sig(gt, 5), '', 'dB/K'], ['Boltzmann constant k', sig(-K_DB, 5), '', 'dB(W/K/Hz) subtracted'],
    ['C/N0', '', sig(r.cn0, 5), 'dBHz'], ['Data rate', sig(-db(rate), 5), '', 'dB(bit/s)'], ['Eb/N0', '', sig(r.ebn0, 5), 'dB']);
  if (r.margin !== undefined) rows.push(['Required Eb/N0', sig(-Number(o.req), 5), '', 'dB'], ['Margin', '', sig(r.margin, 4), 'dB']);
  return { kind: 'multi', parts: [
    { title: 'Result', output: kv([
      ...(r.margin !== undefined ? [{ label: 'Link margin', value: `${r.margin.toFixed(2)} dB`, hint: r.margin < 0 ? 'Negative: the link does not close' : r.margin < 3 ? 'Thin: rain and pointing errors can take this away' : 'The link closes' }] : []),
      { label: 'Eb/N0', value: `${r.ebn0.toFixed(2)} dB`, hint: 'C/N0 − 10·log10(bit rate)' },
      { label: 'C/N0', value: `${r.cn0.toFixed(2)} dBHz`, hint: 'EIRP − path loss − other losses + G/T − k, k = −228.6 dBW/K/Hz' },
      ...(r.cn !== undefined ? [{ label: 'C/N in the bandwidth', value: `${r.cn.toFixed(2)} dB` }, { label: 'Shannon capacity at that C/N', value: fmtRate(r.shannonBps!), hint: 'B·log2(1 + C/N): the theoretical upper bound' }] : []),
      { label: 'Path loss', value: `${r.fsplDb.toFixed(2)} dB`, hint: `${sig(dKm)} km at ${sig(f / 1e9)} GHz` },
      { label: 'EIRP', value: `${eirp.toFixed(2)} dBW` }, { label: 'G/T', value: `${gt.toFixed(2)} dB/K` },
      ...(r.rxDbw !== undefined ? [{ label: 'Received carrier power', value: `${r.rxDbw.toFixed(2)} dBW (${(r.rxDbw + 30).toFixed(2)} dBm)` }] : []),
      { label: 'One-way propagation delay', value: fmtTime((dKm * 1000) / C) },
    ]) },
    { title: 'Budget', output: { kind: 'table', filename: 'link-budget.csv', columns: ['Item', 'Adds (dB)', 'Running value', 'Unit'], rows } },
  ] };
}

export function runSlant(ctx: RunContext): Output {
  const o = ctx.opt;
  const h = altitudeOf(o), el = Number(o.elevation ?? 30);
  if (!(el >= 0 && el <= 90)) throw new Error('Elevation must be 0 to 90 degrees.');
  const d = slantRange(h, el), g = geometry(h, el);
  const oneWay = (d * 1000) / C;
  const el2 = o.elevation2 === undefined || o.elevation2 === '' ? el : Number(o.elevation2);
  const d2 = slantRange(h, el2);
  const bent = ((d + d2) * 1000) / C;
  const table = [];
  for (let e = 0; e <= 90; e += 5) { const s = slantRange(h, e); table.push([e, Math.round(s), sig(((s * 1000) / C) * 1000), sig(((4 * s * 1000) / C) * 1000), sig(geometry(h, e).centralDeg)]); }
  return { kind: 'multi', parts: [
    { title: 'Result', output: kv([
      { label: 'Slant range', value: `${sig(d, 6)} km`, hint: 'd = R·[√(((R + h)/R)² − cos²ε) − sin ε], R = 6378.137 km' },
      { label: 'One-way delay, ground to satellite', value: fmtTime(oneWay) },
      { label: 'Ground to ground via the satellite', value: fmtTime(bent), hint: `Bent-pipe: up at ${el}°, down at ${el2}°` },
      { label: 'Round trip via the satellite (4 legs)', value: fmtTime(2 * bent), hint: 'Request and reply both relayed; add processing, queuing and terrestrial backhaul' },
      { label: 'Nadir angle at the satellite', value: `${sig(g.nadirDeg)}°` },
      { label: 'Earth central angle', value: `${sig(g.centralDeg)}°`, hint: `Ground distance to the sub-satellite point ${sig(g.groundKm)} km` },
      { label: 'Orbital speed (circular)', value: `${sig(orbitalSpeed(h))} km/s` },
      { label: 'Orbital period', value: fmtTime(orbitalPeriod(h)) },
    ]) },
    { title: 'By elevation', output: { kind: 'table', filename: 'slant-range.csv', columns: ['Elevation (°)', 'Slant range (km)', 'One-way delay (ms)', 'Round trip via satellite (ms)', 'Central angle (°)'], rows: table } },
    { title: 'Chart', output: chartOutput([{ title: 'Round trip via the satellite by elevation', x: 'elevation, degrees', y: 'ms', yMin: 0,
      series: [{ name: 'Round trip', points: Array.from({ length: 91 }, (_, e) => [e, ((4 * slantRange(h, e) * 1000) / C) * 1000] as [number, number]) }] }], 'slant-range.html') },
  ] };
}

export function runDoppler(ctx: RunContext): Output {
  const o = ctx.opt;
  const h = altitudeOf(o), f = freqOf(o), el = Number(o.elevation ?? 10);
  if (h > 30000) throw new Error('This Doppler model is for low and medium orbits; a geostationary satellite has almost none.');
  const fd = doppler(f, h, el), max = doppler(f, h, 0), rate = dopplerRateMax(f, h);
  const pts: [number, number][] = [];
  for (let e = 0; e <= 180; e += 1) pts.push([e, (doppler(f, h, e <= 90 ? e : 180 - e) / 1000) * (e <= 90 ? 1 : -1)]);
  return { kind: 'multi', parts: [
    { title: 'Result', output: kv([
      { label: `Doppler shift at ${el}° elevation`, value: `±${sig(fd / 1000, 5)} kHz`, hint: '+ while the satellite approaches, − while it moves away' },
      { label: 'Largest shift (at the horizon)', value: `±${sig(max / 1000, 5)} kHz`, hint: `f·v·R·cos ε / ((R + h)·c), v = ${sig(orbitalSpeed(h))} km/s` },
      { label: 'Range rate', value: `${sig(rangeRate(h, el), 5)} km/s` },
      { label: 'Largest Doppler rate (at the zenith)', value: `${sig(rate, 5)} Hz/s`, hint: 'f/c · R·v² / ((R + h)·h)' },
      { label: 'Total swing over a pass', value: `${sig((2 * max) / 1000, 5)} kHz` },
    ]) },
    { title: 'Over a pass', output: chartOutput([{ title: 'Doppler shift through an overhead pass', x: 'position along the pass (0 = rise, 90 = zenith, 180 = set)', y: 'kHz', yMin: -max / 1000, series: [{ name: 'Doppler', points: pts }] }], 'doppler.html') },
  ] };
}
