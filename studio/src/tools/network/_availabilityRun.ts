/**
 * Availability runs (tools/network/availability.ts).
 *
 * Nothing here measures anything: it is arithmetic over figures you already have, so every mode runs
 * on the device, offline, on the website as readily as in the desktop app. The maths is in
 * _availabilityStats.ts and has no input handling in it; this file reads the options and lays the
 * answers out.
 */
import { Idle, ToolError, type KvRow, type Output, type RunContext } from '~/core/types';
import {
  availabilityFrom, budget, COMMON_TARGETS, creditFor, downtimePerYear, failuresPerYear, fmtPct,
  fromOutages, HOUR, humanDuration, kOfN, nines, ninesLabel, parallelIdeal, parallelWith,
  parseAvailability, parseDuration, parseOutages, parseParts, parseTiers, PERIODS,
  requiredMtbf, requiredMttr, seriesAvailability, YEAR,
} from './_availabilityStats';

/** A target typed as a percentage. Held just below 1, because a target of exactly 100% has no meaning. */
function target(opt: Record<string, any>, id = 'target'): number {
  const n = Number(opt[id]);
  if (!isFinite(n)) return 0.999;
  return Math.min(0.9999999, Math.max(0, n / 100));
}

/** The period in seconds: the named one, unless a number of hours was typed instead. */
function period(opt: Record<string, any>): { seconds: number; name: string } {
  const custom = Math.max(0, Number(opt.customHours) || 0);
  if (custom > 0) return { seconds: custom * HOUR, name: `${humanDuration(custom * HOUR)}` };
  const id = String(opt.period ?? 'month');
  const def = PERIODS.find((p) => p.id === id) ?? PERIODS[2];
  return { seconds: def.seconds, name: def.name };
}

function duration(opt: Record<string, any>, id: string, what: string): number {
  const text = String(opt[id] ?? '').trim();
  if (!text) return 0;
  const d = parseDuration(text);
  if (d === null) throw new ToolError(`Could not read ${what} ("${text}") as a length of time. Try 4h, 90m or 1:30.`);
  return d;
}

const errorPart = (errors: string[], title = 'Lines that could not be read') =>
  (errors.length
    ? [{ title, output: { kind: 'kv' as const, rows: errors.map((e) => ({ label: 'Skipped', value: e })) } }]
    : []);

// ---------------------------------------------------------------- availability from an outage list

export function runFromOutages(ctx: RunContext): Output {
  const text = ctx.input.outages ?? '';
  if (!text.trim()) throw new Idle('List the outages, one a line: a length like 90m, or a start and an end.');

  const { outages, errors } = parseOutages(text);
  const p = period(ctx.opt);
  const excluded = duration(ctx.opt, 'excluded', 'the excluded time');
  const u = fromOutages(p.seconds, outages, excluded);
  const t = target(ctx.opt);
  const b = budget(t, u.measuredSeconds, u.downSeconds);

  const rows: KvRow[] = [
    { label: fmtPct(u.availability), value: ninesLabel(u.availability),
      hint: `${humanDuration(u.downSeconds)} down out of ${humanDuration(u.measuredSeconds)}${u.excludedSeconds ? ` (${humanDuration(u.excludedSeconds)} excluded from the period)` : ''}.` },
    { label: b.met ? `Meets ${fmtPct(t)}` : `Misses ${fmtPct(t)}`,
      value: b.met
        ? `${humanDuration(Math.max(0, b.leftSeconds))} of allowance left`
        : `${humanDuration(-b.leftSeconds)} over the ${humanDuration(b.allowedSeconds)} allowed`,
      hint: isFinite(b.usedShare) ? `${Math.round(b.usedShare * 100)}% of the downtime allowance used.` : 'The target allows no downtime at all over this period.' },
  ];
  if (u.count) {
    rows.push({ label: `${u.count} outage${u.count === 1 ? '' : 's'}`,
      value: `${humanDuration(u.mttrSeconds)} each on average, ${humanDuration(u.mtbfSeconds)} of working time between them`,
      hint: 'Mean time to repair, and mean time between failures over this period alone. A period with one outage gives a figure that means very little.' });
    rows.push({ label: 'Longest single outage', value: `${humanDuration(u.longestSeconds)}${u.longest?.label ? ` — ${u.longest.label}` : ''}`,
      hint: 'Often the one the customer remembers, whatever the monthly figure says.' });
  }
  if (u.overlapSeconds > 0) {
    rows.push({ label: 'Overlapping outages', value: `${humanDuration(u.overlapSeconds)} counted once, not twice`,
      hint: 'Rows given as a start and an end were merged where they overlapped. Rows given only as a length cannot be checked, so they are added as written.' });
  }
  if (u.cappedToPeriod) {
    rows.push({ label: 'More downtime than period', value: 'The outages add up to longer than the period, so the figure is held at 0%',
      hint: 'Either the period is wrong, or the list covers a longer stretch than the one selected.' });
  }

  const table = outages.map((o, i) => [
    i + 1,
    o.label,
    humanDuration(o.seconds),
    o.start ? o.start.toLocaleString() : '—',
    o.end ? o.end.toLocaleString() : '—',
    u.measuredSeconds > 0 ? `${((o.seconds / u.measuredSeconds) * 100).toFixed(3)}%` : '—',
  ]);

  return { kind: 'multi', parts: [
    { title: 'Availability', output: { kind: 'kv', hero: true, rows } },
    { title: 'Each outage', output: {
      kind: 'table', columns: ['#', 'What', 'Length', 'Start', 'End', 'Share of the period'],
      rows: table, filename: 'outages.csv' } },
    ...errorPart(errors),
  ] };
}

// ---------------------------------------------------------------- the downtime a target allows

export function runBudget(ctx: RunContext): Output {
  const t = target(ctx.opt);
  const p = period(ctx.opt);
  const used = duration(ctx.opt, 'used', 'the downtime already used');
  const b = budget(t, p.seconds, used);

  const rows: KvRow[] = [
    { label: humanDuration(b.allowedSeconds), value: `is all the downtime ${fmtPct(t)} allows in ${p.name}`,
      hint: `${ninesLabel(t)}. Over a year that is ${humanDuration(downtimePerYear(t))}.` },
  ];
  if (used > 0) {
    rows.push({ label: b.met ? `${humanDuration(Math.max(0, b.leftSeconds))} left` : `${humanDuration(-b.leftSeconds)} over`,
      value: `${humanDuration(used)} used so far`,
      hint: isFinite(b.usedShare) ? `${Math.round(b.usedShare * 100)}% of the allowance is gone.` : 'This target allows no downtime at all.' });
    rows.push({ label: 'Where that leaves the period', value: fmtPct(Math.max(0, (p.seconds - used) / p.seconds)),
      hint: 'The availability for the whole period if nothing else goes wrong between now and the end of it.' });
  }

  return { kind: 'multi', parts: [
    { title: 'Allowance', output: { kind: 'kv', hero: true, rows } },
    { title: `What ${fmtPct(t)} allows`, output: {
      kind: 'table', columns: ['Period', 'Downtime allowed'],
      rows: PERIODS.map((d) => [d.name, humanDuration(d.seconds * (1 - t))]), filename: 'allowance.csv' } },
    { title: 'The usual targets, side by side', output: {
      kind: 'table',
      columns: ['Target', 'Nines', ...PERIODS.map((d) => d.name)],
      rows: COMMON_TARGETS.map((a) => [fmtPct(a), nines(a).toFixed(1), ...PERIODS.map((d) => humanDuration(d.seconds * (1 - a)))]),
      filename: 'availability-targets.csv' } },
  ] };
}

// ---------------------------------------------------------------- MTBF and MTTR

export function runMtbf(ctx: RunContext): Output {
  const mtbf = duration(ctx.opt, 'mtbf', 'the mean time between failures');
  const mttr = duration(ctx.opt, 'mttr', 'the mean time to repair');
  if (!mtbf && !mttr) throw new Idle('Put in how long it runs between failures, and how long a repair takes.');
  if (!mtbf) throw new ToolError('Put in the mean time between failures as well: with only a repair time there is nothing to work out.');

  const a = availabilityFrom(mtbf, mttr);
  const t = target(ctx.opt);
  const needMttr = requiredMttr(t, mtbf);
  const needMtbf = requiredMtbf(t, mttr);
  const perYear = failuresPerYear(mtbf + mttr);

  const rows: KvRow[] = [
    { label: fmtPct(a), value: ninesLabel(a),
      hint: `${humanDuration(mtbf)} working, then ${humanDuration(mttr)} to fix, over and over.` },
    { label: `${humanDuration(downtimePerYear(a))} down a year`, value: `across about ${perYear < 1 ? perYear.toFixed(2) : perYear.toFixed(1)} failure${perYear === 1 ? '' : 's'}`,
      hint: 'Spread evenly, which real failures are not: expect quiet months and a bad one.' },
    { label: `To reach ${fmtPct(t)}`, value: a >= t
      ? 'Already there — no change needed.'
      : `fix it within ${humanDuration(needMttr)} instead of ${humanDuration(mttr)}, or keep it running ${humanDuration(needMtbf)} between failures instead of ${humanDuration(mtbf)}`,
      hint: 'Two ways to the same place: break less often, or repair faster. On a link at sea or in the air the second is usually the expensive one, which is what makes a spare worth the money.' },
  ];

  const table: (string | number)[][] = [];
  for (const mult of [0.25, 0.5, 1, 2, 4]) {
    const r = mttr * mult;
    table.push([`${humanDuration(r)} to repair`, fmtPct(availabilityFrom(mtbf, r)), humanDuration(downtimePerYear(availabilityFrom(mtbf, r)))]);
  }

  return { kind: 'multi', parts: [
    { title: 'Availability', output: { kind: 'kv', hero: true, rows } },
    { title: 'What a faster or slower repair is worth', output: {
      kind: 'table', columns: ['Repair time', 'Availability', 'Downtime a year'], rows: table, filename: 'repair-time.csv' } },
  ] };
}

// ---------------------------------------------------------------- parts in a chain, or a spare

export function runCombine(ctx: RunContext): Output {
  const text = ctx.input.parts ?? '';
  if (!text.trim()) throw new Idle('List the parts, one a line: a name, a comma, then the availability.');
  const { parts, errors } = parseParts(text);
  if (!parts.length) {
    return { kind: 'multi', parts: [
      { title: 'Nothing to combine', output: { kind: 'kv', rows: [{ label: 'No readable parts', value: 'Each line needs a name, a comma and an availability, like: Modem, 99.9%' }] } },
      ...errorPart(errors),
    ] };
  }

  const values = parts.map((p) => p.availability);
  const shape = String(ctx.opt.shape ?? 'series');
  const coverage = Math.min(1, Math.max(0, (Number(ctx.opt.coverage) ?? 100) / 100));
  const combined = shape === 'parallel' ? parallelWith(values, coverage) : seriesAvailability(values);
  const ideal = parallelIdeal(values);
  const weakest = parts.reduce((w, p) => (p.availability < w.availability ? p : w), parts[0]);

  const rows: KvRow[] = [
    { label: fmtPct(combined), value: ninesLabel(combined),
      hint: shape === 'parallel'
        ? `Any one of these ${parts.length} being up is enough. ${humanDuration(downtimePerYear(combined))} down a year.`
        : `All ${parts.length} have to be up at once. ${humanDuration(downtimePerYear(combined))} down a year.` },
  ];
  if (shape === 'series') {
    rows.push({ label: 'Weakest part', value: `${weakest.name} at ${fmtPct(weakest.availability)}`,
      hint: 'A chain cannot be better than its worst part, and adding a part to a chain always makes it worse. If the answer is not good enough, this is the one to fix or to double up.' });
    const best = seriesAvailability(values.filter((_, i) => parts[i] !== weakest));
    rows.push({ label: 'If that one were perfect', value: fmtPct(best),
      hint: 'The ceiling on fixing the weakest part alone, which says whether it is worth doing.' });
  } else {
    rows.push({ label: 'With a changeover that never fails', value: fmtPct(ideal),
      hint: coverage >= 1
        ? 'This is the figure quoted here, because the changeover is set to catch every failure. Few do.'
        : `The textbook answer. At ${Math.round(coverage * 100)}% changeover coverage you get ${fmtPct(combined)} instead, because the failures the switch misses take the whole thing down however many spares there are.` });
    rows.push({ label: 'Best single part', value: fmtPct(Math.max(...values)),
      hint: 'What you already had. The gap between this and the figure above is what the spare actually buys.' });
  }

  const share = (a: number) => {
    const lost = 1 - combined;
    return lost > 0 ? `${Math.min(100, ((1 - a) / (1 - combined)) * 100).toFixed(0)}%` : '—';
  };
  return { kind: 'multi', parts: [
    { title: 'Combined', output: { kind: 'kv', hero: true, rows } },
    { title: 'Each part', output: {
      kind: 'table',
      columns: ['Part', 'Availability', 'Downtime a year', ...(shape === 'series' ? ['Share of the lost time'] : [])],
      rows: parts.map((p) => [p.name, fmtPct(p.availability), humanDuration(downtimePerYear(p.availability)),
        ...(shape === 'series' ? [share(p.availability)] : [])]),
      filename: 'parts.csv' } },
    ...errorPart(errors),
  ] };
}

// ---------------------------------------------------------------- how much of a fleet is up

export function runFleet(ctx: RunContext): Output {
  const each = parseAvailability(String(ctx.opt.each ?? ''));
  if (each === null) throw new ToolError('Could not read the availability of one unit. Try 99.5%, 0.995, or a pair like 2000h / 4h.');
  const n = Math.max(1, Math.round(Number(ctx.opt.n) || 1));
  const k = Math.min(n, Math.max(0, Math.round(Number(ctx.opt.k) || 1)));

  const atLeastK = kOfN(each, k, n);
  const allUp = each ** n;
  const noneUp = (1 - each) ** n;
  const expected = n * each;

  const rows: KvRow[] = [
    { label: fmtPct(atLeastK), value: `of the time at least ${k} of the ${n} are up`,
      hint: `Which is ${humanDuration(downtimePerYear(atLeastK))} a year with fewer than ${k} working.` },
    { label: `${expected.toFixed(1)} up on average`, value: `out of ${n}`,
      hint: 'The long-run average. On any given day it will be above or below.' },
    { label: 'All of them at once', value: `${fmtPct(allUp)} of the time`,
      hint: `${humanDuration(downtimePerYear(allUp))} a year with at least one of them down. This is why a fleet figure and a per-unit figure sound so different.` },
    { label: 'None of them', value: `${fmtPct(1 - noneUp)} of the time at least one is up`,
      hint: noneUp > 0 ? `All ${n} down together about ${humanDuration(noneUp * YEAR)} a year, if they fail independently.` : 'Effectively never, if they fail independently.' },
    { label: 'The assumption to check', value: 'They are treated as failing independently of each other',
      hint: 'A shared teleport, a shared satellite beam or one bad software release breaks that assumption, and the real figure is then much worse than this one. Model anything shared as a part in a chain instead.' },
  ];

  const table: (string | number)[][] = [];
  for (let i = n; i >= 1; i--) {
    const p = kOfN(each, i, n);
    table.push([`at least ${i} of ${n}`, fmtPct(p), humanDuration(downtimePerYear(p))]);
  }

  return { kind: 'multi', parts: [
    { title: 'The fleet', output: { kind: 'kv', hero: true, rows } },
    { title: 'How many are up at once', output: {
      kind: 'table', columns: ['How many working', 'Share of the time', 'Time a year below it'], rows: table, filename: 'fleet.csv' } },
  ] };
}

// ---------------------------------------------------------------- what the SLA owes

export function runCredit(ctx: RunContext): Output {
  const text = ctx.input.tiers ?? '';
  if (!text.trim()) throw new Idle('List the credit tiers, one a line: the availability, a comma, then the credit.');
  const measured = parseAvailability(String(ctx.opt.measured ?? ''));
  if (measured === null) throw new ToolError('Could not read the measured availability. Try 99.4%, or 0.994.');

  const { tiers, errors } = parseTiers(text);
  const { creditPercent, tier } = creditFor(measured, tiers);
  const fee = Math.max(0, Number(ctx.opt.fee) || 0);
  const currency = String(ctx.opt.currency ?? '').trim();
  const money = (fee * creditPercent) / 100;
  const fmtMoney = (n: number) => `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n)}${currency ? ` ${currency}` : ''}`;

  const rows: KvRow[] = [
    { label: creditPercent > 0 ? `${creditPercent}% credit` : 'No credit owed',
      value: tier ? `Availability of ${fmtPct(measured)} is below the ${fmtPct(tier.below)} tier` : `Availability of ${fmtPct(measured)} meets every tier in the table`,
      hint: 'Where more than one tier applies the largest credit is the one owed, not the sum of them.' },
  ];
  if (fee > 0) {
    rows.push({ label: fmtMoney(money), value: `off a charge of ${fmtMoney(fee)}`,
      hint: 'Most contracts cap the credit at the charge for the period and require the customer to claim it within a set time. Neither is worked out here.' });
  }
  rows.push({ label: 'Distance to the next tier up',
    value: (() => {
      const above = tiers.filter((t) => t.below > measured).sort((a, b) => a.below - b.below)[0];
      if (!above) return 'Already above every tier in the table.';
      const worse = tiers.filter((t) => t.below <= measured).sort((a, b) => b.below - a.below)[0];
      return worse ? `${fmtPct(above.below - measured)} more availability clears the ${fmtPct(above.below)} tier` : `${fmtPct(above.below - measured)} more availability clears it`;
    })(),
    hint: 'Over a 30-day month, one percentage point is about 7 hours 12 minutes.' });

  return { kind: 'multi', parts: [
    { title: 'Credit', output: { kind: 'kv', hero: true, rows } },
    { title: 'The table', output: {
      kind: 'table',
      columns: ['Below', 'Credit', 'Applies?', 'Downtime a month that puts you here'],
      rows: tiers.map((t) => [fmtPct(t.below), `${t.creditPercent}%`, measured < t.below ? 'yes' : 'no',
        `more than ${humanDuration(30 * 24 * HOUR * (1 - t.below))}`]),
      filename: 'sla-credits.csv' } },
    ...errorPart(errors),
  ] };
}
