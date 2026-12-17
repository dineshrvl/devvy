/**
 * Availability: the arithmetic on its own, then each mode. Nothing here touches the network — the
 * tool has no backend mode at all — so every figure below is checkable by hand.
 */
import { describe, expect, it } from 'vitest';
import { Idle, ToolError, type Mode, type Output, type RunContext } from '~/core/types';
import tool from './availability';
import {
  availabilityFrom, budget, choose, creditFor, DAY, downtimePerYear, failuresPerYear, fmtPct,
  fromOutages, HOUR, humanDuration, kOfN, mergedSeconds, MINUTE, nines, ninesLabel, parallelIdeal,
  parallelWith, parseAvailability, parseDuration, parseOutages, parseParts, parseTiers, parseWhen,
  requiredMtbf, requiredMttr, seriesAvailability, YEAR,
} from './_availabilityStats';

const mode = (id: string): Mode => {
  const m = (tool.modes ?? []).find((x) => x.id === id);
  if (!m) throw new Error(`no mode ${id}`);
  return m;
};
const defaults = (m: Mode) => Object.fromEntries((m.options ?? []).map((o) => [o.id, (o as { default?: unknown }).default]));

function go(id: string, input: Record<string, string> = {}, opt: Record<string, any> = {}): Promise<Output> {
  const m = mode(id);
  const ctx = { input, files: {}, opt: { ...defaults(m), ...opt }, api: {} as never, signal: new AbortController().signal } as RunContext;
  return Promise.resolve(m.run(ctx));
}
const flat = (o: Output) => JSON.stringify(o);
const MONTH = 30 * DAY;

// ------------------------------------------------------------------ reading what people type

describe('reading durations', () => {
  it('reads the shapes people actually write', () => {
    expect(parseDuration('90m')).toBe(5400);
    expect(parseDuration('2h 15m')).toBe(8100);
    expect(parseDuration('2h15m')).toBe(8100);
    expect(parseDuration('1:30')).toBe(5400);
    expect(parseDuration('1:30:30')).toBe(5430);
    expect(parseDuration('3d')).toBe(3 * DAY);
    expect(parseDuration('1y')).toBe(YEAR);
    expect(parseDuration('4H')).toBe(4 * HOUR);
  });

  it('reads a bare number as minutes, because that is how outages are written down', () => {
    expect(parseDuration('45')).toBe(45 * MINUTE);
    expect(parseDuration('0.5')).toBe(30);
  });

  it('refuses what it cannot read rather than guessing', () => {
    expect(parseDuration('')).toBeNull();
    expect(parseDuration('ages')).toBeNull();
    expect(parseDuration('90m banana')).toBeNull();
    expect(parseDuration('2 fortnights')).toBeNull();
    expect(parseDuration('1:75')).toBeNull();
  });

  it('reads a date on its own as the start of that day, in local time', () => {
    const d = parseWhen('2026-01-03');
    expect(d?.getHours()).toBe(0);
    expect(d?.getDate()).toBe(3);
    expect(parseWhen('2026-01-03 14:30')?.getHours()).toBe(14);
    expect(parseWhen('2026-01-03 14:30:15')?.getSeconds()).toBe(15);
    expect(parseWhen('not a date')).toBeNull();
  });
});

describe('reading an outage list', () => {
  it('takes lengths, ranges, labels and comments', () => {
    const { outages, errors } = parseOutages([
      '# the January outages',
      '2026-01-03 14:00 to 2026-01-03 15:30 # modem swap',
      '45m # beam handover',
      '',
      '2h',
    ].join('\n'));
    expect(errors).toEqual([]);
    expect(outages.map((o) => o.seconds)).toEqual([5400, 2700, 7200]);
    expect(outages[0].label).toBe('modem swap');
    expect(outages[2].label).toBe('2h');
    expect(outages[0].start).toBeInstanceOf(Date);
  });

  it('accepts the other ways people write a range', () => {
    for (const joiner of ['to', '->', '=>', '..']) {
      const { outages } = parseOutages(`2026-01-03 14:00 ${joiner} 2026-01-03 15:00`);
      expect(outages[0]?.seconds, joiner).toBe(3600);
    }
  });

  it('reports a line it cannot read instead of dropping it', () => {
    const { outages, errors } = parseOutages('45m\nsomething went wrong on Tuesday\n30m');
    expect(outages).toHaveLength(2);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('something went wrong on Tuesday');
  });

  it('catches an end before its start', () => {
    const { outages, errors } = parseOutages('2026-01-03 15:00 to 2026-01-03 14:00');
    expect(outages).toHaveLength(0);
    expect(errors[0]).toContain('end is before the start');
  });
});

describe('counting overlapping outages once', () => {
  it('merges ranges that overlap', () => {
    const { outages } = parseOutages('2026-01-03 14:00 to 2026-01-03 16:00\n2026-01-03 15:00 to 2026-01-03 17:00');
    const m = mergedSeconds(outages);
    expect(m.seconds).toBe(3 * HOUR);
    expect(m.overlapSeconds).toBe(HOUR);
  });

  it('leaves ranges that merely touch alone', () => {
    const { outages } = parseOutages('2026-01-03 14:00 to 2026-01-03 15:00\n2026-01-03 15:00 to 2026-01-03 16:00');
    expect(mergedSeconds(outages).seconds).toBe(2 * HOUR);
    expect(mergedSeconds(outages).overlapSeconds).toBe(0);
  });

  it('adds plain lengths as written, because they cannot be checked', () => {
    const { outages } = parseOutages('1h\n1h');
    expect(mergedSeconds(outages).seconds).toBe(2 * HOUR);
    expect(mergedSeconds(outages).overlapSeconds).toBe(0);
  });
});

// ------------------------------------------------------------------ the core sums

describe('availability from outages', () => {
  it('works out the month', () => {
    const { outages } = parseOutages('1h30m\n45m\n2h');
    const u = fromOutages(MONTH, outages);
    expect(u.downSeconds).toBe(15300);
    expect(u.availability).toBeCloseTo(1 - 15300 / MONTH, 10);
    expect(u.count).toBe(3);
    expect(u.mttrSeconds).toBe(5100);
    expect(u.longestSeconds).toBe(7200);
  });

  it('takes excluded time out of the period rather than calling it uptime', () => {
    const { outages } = parseOutages('1h');
    const plain = fromOutages(MONTH, outages);
    const excl = fromOutages(MONTH, outages, 4 * HOUR);
    expect(excl.measuredSeconds).toBe(MONTH - 4 * HOUR);
    // A shorter measured period makes the same hour of downtime a bigger share, not a smaller one.
    expect(excl.availability).toBeLessThan(plain.availability);
  });

  it('says so when the outages are longer than the period', () => {
    const { outages } = parseOutages('40d');
    const u = fromOutages(MONTH, outages);
    expect(u.cappedToPeriod).toBe(true);
    expect(u.availability).toBe(0);
  });

  it('calls a period with no outages perfect, with no time between failures to report', () => {
    const u = fromOutages(MONTH, []);
    expect(u.availability).toBe(1);
    expect(u.mtbfSeconds).toBe(Infinity);
    expect(u.mttrSeconds).toBe(0);
  });
});

describe('nines and formatting', () => {
  it('counts nines', () => {
    expect(nines(0.9)).toBeCloseTo(1, 10);
    expect(nines(0.999)).toBeCloseTo(3, 10);
    expect(nines(1)).toBe(Infinity);
    expect(nines(0)).toBe(0);
  });

  it('names them', () => {
    expect(ninesLabel(0.999)).toContain('three nines');
    expect(ninesLabel(0.5)).toContain('below one nine');
    expect(ninesLabel(1)).toContain('no downtime');
  });

  it('keeps enough decimals to tell four nines from five', () => {
    expect(fmtPct(0.9999)).toBe('99.99%');
    expect(fmtPct(0.99999)).toBe('99.999%');
    expect(fmtPct(0.995)).toBe('99.50%');
    expect(fmtPct(1)).toBe('100%');
    expect(fmtPct(0)).toBe('0%');
  });

  it('writes durations the way a person would say them', () => {
    expect(humanDuration(12960)).toBe('3h 36m');
    expect(humanDuration(2592)).toBe('43m 12s');
    expect(humanDuration(0)).toBe('none');
    expect(humanDuration(Infinity)).toBe('never');
    expect(humanDuration(90000)).toBe('1d 1h');
  });
});

describe('downtime budgets', () => {
  it('turns a target into minutes', () => {
    expect(budget(0.999, MONTH, 0).allowedSeconds).toBeCloseTo(2592, 6);
    expect(humanDuration(budget(0.995, MONTH, 0).allowedSeconds)).toBe('3h 36m');
  });

  it('tracks what is left', () => {
    const b = budget(0.999, MONTH, 20 * MINUTE);
    expect(b.met).toBe(true);
    expect(Math.round(b.usedShare * 100)).toBe(46);
    expect(humanDuration(b.leftSeconds)).toBe('23m 12s');
  });

  it('knows when the target is already gone', () => {
    const b = budget(0.999, MONTH, 2 * HOUR);
    expect(b.met).toBe(false);
    expect(b.leftSeconds).toBeLessThan(0);
  });
});

describe('MTBF and MTTR', () => {
  it('goes from the pair to availability', () => {
    expect(availabilityFrom(2000 * HOUR, 4 * HOUR)).toBeCloseTo(2000 / 2004, 10);
    expect(availabilityFrom(0, 0)).toBe(1);
  });

  it('goes back the other way', () => {
    const mtbf = 2000 * HOUR;
    expect(requiredMttr(0.999, mtbf)).toBeCloseTo((mtbf * 0.001) / 0.999, 6);
    expect(requiredMtbf(0.999, 4 * HOUR)).toBeCloseTo((4 * HOUR * 0.999) / 0.001, 6);
    // The answers are consistent: ask for the repair time a target needs, and you get that target back.
    expect(availabilityFrom(mtbf, requiredMttr(0.999, mtbf))).toBeCloseTo(0.999, 10);
  });

  it('counts failures a year', () => {
    expect(failuresPerYear(YEAR)).toBeCloseTo(1, 10);
    expect(failuresPerYear(0)).toBe(0);
  });
});

// ------------------------------------------------------------------ putting parts together

describe('reading parts', () => {
  it('reads percentages, shares and an MTBF/MTTR pair alike', () => {
    expect(parseAvailability('99.9')).toBeCloseTo(0.999, 10);
    expect(parseAvailability('99.9%')).toBeCloseTo(0.999, 10);
    expect(parseAvailability('0.999')).toBeCloseTo(0.999, 10);
    expect(parseAvailability('2000h / 4h')).toBeCloseTo(2000 / 2004, 10);
    expect(parseAvailability('101')).toBeNull();
    expect(parseAvailability('lots')).toBeNull();
  });

  it('reads a list, and names the lines it could not', () => {
    const { parts, errors } = parseParts('Antenna, 99.95%\n# a comment\nModem, 2000h / 4h\nrubbish');
    expect(parts.map((p) => p.name)).toEqual(['Antenna', 'Modem']);
    expect(parts[1].availability).toBeCloseTo(2000 / 2004, 10);
    expect(errors).toHaveLength(1);
  });
});

describe('chains and spares', () => {
  it('makes a chain worse than its worst part', () => {
    const a = seriesAvailability([0.9995, 0.999, 0.9999, 0.9995, 0.999]);
    expect(a).toBeCloseTo(0.99690356, 7);
    expect(a).toBeLessThan(0.999);
  });

  it('makes a spare better than its best part', () => {
    expect(parallelIdeal([0.99, 0.99])).toBeCloseTo(0.9999, 10);
    expect(parallelIdeal([0.99, 0.99])).toBeGreaterThan(0.99);
  });

  it('scales what a spare is worth by how often the changeover works', () => {
    expect(parallelWith([0.99, 0.99], 1)).toBeCloseTo(0.9999, 10);
    expect(parallelWith([0.99, 0.99], 0)).toBeCloseTo(0.99, 10);
    expect(parallelWith([0.99, 0.99], 0.95)).toBeCloseTo(0.99 + 0.95 * 0.0099, 10);
    // Out-of-range coverage is held at the ends rather than producing nonsense.
    expect(parallelWith([0.99, 0.99], 5)).toBeCloseTo(0.9999, 10);
    expect(parallelWith([0.99, 0.99], -1)).toBeCloseTo(0.99, 10);
  });

  it('counts combinations', () => {
    expect(choose(50, 2)).toBe(1225);
    expect(choose(5, 0)).toBe(1);
    expect(choose(5, 6)).toBe(0);
  });

  it('works out how much of a fleet is up', () => {
    expect(kOfN(0.995, 50, 50)).toBeCloseTo(0.995 ** 50, 10);
    expect(kOfN(0.995, 48, 50)).toBeCloseTo(0.99798, 4);
    expect(kOfN(0.995, 0, 50)).toBe(1);
    expect(kOfN(0.995, 51, 50)).toBe(0);
    // Asking for fewer can never be less likely than asking for more.
    for (let k = 1; k < 10; k++) expect(kOfN(0.9, k, 10)).toBeGreaterThanOrEqual(kOfN(0.9, k + 1, 10));
  });

  it('turns an availability into hours a year', () => {
    expect(downtimePerYear(0.999)).toBeCloseTo(YEAR * 0.001, 6);
  });
});

describe('SLA credits', () => {
  const table = '99.9, 10\n99.0, 25\n95.0, 100';

  it('reads the table and sorts it', () => {
    const { tiers, errors } = parseTiers(table);
    expect(errors).toEqual([]);
    expect(tiers.map((t) => t.creditPercent)).toEqual([10, 25, 100]);
    expect(tiers[0].below).toBeCloseTo(0.999, 10);
  });

  it('owes the largest credit that applies, not the sum of them', () => {
    const { tiers } = parseTiers(table);
    expect(creditFor(0.994, tiers).creditPercent).toBe(10);
    expect(creditFor(0.98, tiers).creditPercent).toBe(25);
    expect(creditFor(0.5, tiers).creditPercent).toBe(100);
    expect(creditFor(0.9999, tiers).creditPercent).toBe(0);
  });
});

// ------------------------------------------------------------------ the modes

describe('the modes', () => {
  it('waits rather than erroring when there is nothing typed in yet', async () => {
    await expect(go('uptime-from-outages', { outages: '' })).rejects.toBeInstanceOf(Idle);
    await expect(go('combine-parts', { parts: '  ' })).rejects.toBeInstanceOf(Idle);
    await expect(go('sla-credit', { tiers: '' })).rejects.toBeInstanceOf(Idle);
  });

  it('reports the month from an outage list', async () => {
    const out = await go('uptime-from-outages',
      { outages: '2026-01-03 14:00 to 2026-01-03 15:30 # modem swap\n45m # beam handover\n2h' },
      { period: 'month', target: 99.5 });
    const s = flat(out);
    expect(s).toContain('99.41%');
    expect(s).toContain('Misses 99.50%');
    expect(s).toContain('modem swap');
    expect(s).toContain('3 outages');
  });

  it('refuses an excluded window it cannot read', async () => {
    await expect(go('uptime-from-outages', { outages: '1h' }, { excluded: 'a while' })).rejects.toBeInstanceOf(ToolError);
  });

  it('uses a number of hours in place of the named period', async () => {
    const out = await go('uptime-from-outages', { outages: '1h' }, { customHours: 10 });
    expect(flat(out)).toContain('90.00%');
  });

  it('notes overlapping outages in the result', async () => {
    const out = await go('uptime-from-outages',
      { outages: '2026-01-03 14:00 to 2026-01-03 16:00\n2026-01-03 15:00 to 2026-01-03 17:00' });
    expect(flat(out)).toContain('counted once, not twice');
  });

  it('lists the lines it could not read', async () => {
    const out = await go('uptime-from-outages', { outages: '1h\nTuesday was bad' });
    expect(flat(out)).toContain('Tuesday was bad');
  });

  it('turns a target into an allowance and a table', async () => {
    const out = await go('downtime-budget', {}, { target: 99.9, period: 'month', used: '20m' });
    const s = flat(out);
    expect(s).toContain('43m 12s');
    expect(s).toContain('23m 12s left');
    expect(s).toContain('99.999%'); // the five-nines row of the comparison table
  });

  it('goes from MTBF and MTTR to availability and back to what a target needs', async () => {
    const out = await go('mtbf-mttr', {}, { mtbf: '2000h', mttr: '4h', target: 99.9 });
    const s = flat(out);
    expect(s).toContain('99.80%');
    expect(s).toContain('2h'); // the repair time 99.9% would need
    expect(s).toContain('Repair time');
  });

  it('will not guess an availability from a repair time alone', async () => {
    await expect(go('mtbf-mttr', {}, { mtbf: '', mttr: '4h' })).rejects.toBeInstanceOf(ToolError);
    await expect(go('mtbf-mttr', {}, { mtbf: '', mttr: '' })).rejects.toBeInstanceOf(Idle);
  });

  it('chains parts and names the weakest', async () => {
    const out = await go('combine-parts',
      { parts: 'Antenna, 99.95%\nModem, 99.9%\nSatellite, 99.99%\nTeleport, 99.95%\nBackhaul, 99.9%' },
      { shape: 'series' });
    const s = flat(out);
    expect(s).toContain('99.69%');
    expect(s).toContain('Weakest part');
  });

  it('shows what an imperfect changeover costs a spare', async () => {
    const ideal = flat(await go('combine-parts', { parts: 'A, 99%\nB, 99%' }, { shape: 'parallel', coverage: 100 }));
    const real = flat(await go('combine-parts', { parts: 'A, 99%\nB, 99%' }, { shape: 'parallel', coverage: 95 }));
    expect(ideal).toContain('99.99%');
    expect(real).toContain('95% changeover coverage');
    expect(real).toContain('Best single part');
  });

  it('answers a fleet question', async () => {
    const out = await go('fleet-k-of-n', {}, { each: '99.5%', n: 50, k: 48 });
    const s = flat(out);
    expect(s).toContain('at least 48 of the 50');
    expect(s).toContain('77.83%'); // all fifty at once
    expect(s).toContain('independently');
  });

  it('refuses a fleet availability it cannot read', async () => {
    await expect(go('fleet-k-of-n', {}, { each: 'most of them' })).rejects.toBeInstanceOf(ToolError);
  });

  it('works out the credit and the money', async () => {
    const out = await go('sla-credit', { tiers: '99.9, 10\n99.0, 25\n95.0, 100' }, { measured: '99.4%', fee: 12500, currency: 'USD' });
    const s = flat(out);
    expect(s).toContain('10% credit');
    expect(s).toContain('1,250 USD');
    expect(s).toContain('12,500 USD');
  });

  it('owes nothing when every tier is met', async () => {
    const out = await go('sla-credit', { tiers: '99.9, 10' }, { measured: '99.95%', fee: 0 });
    expect(flat(out)).toContain('No credit owed');
  });
});

describe('the tool itself', () => {
  it('runs entirely on the device: no mode needs the engine', () => {
    expect(tool.needsBackend).toBeFalsy();
    for (const m of tool.modes ?? []) expect(m.runsOn ?? 'client', m.id).toBe('client');
  });

  it('documents every mode', () => {
    for (const m of tool.modes ?? []) {
      expect(m.help?.summary?.length, m.id).toBeGreaterThan(40);
      expect(m.description?.length, m.id).toBeGreaterThan(10);
    }
  });
});
