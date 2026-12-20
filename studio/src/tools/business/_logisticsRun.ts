// Parcel billable weight with carrier triggers, the LTL density class estimate and the EU packaging
// empty-space check. Pure functions first, then the run functions of the modes in inventory.ts.
// Loaded on first use with the rule tables (docs/perf/tool-load.md). No network.
import { Idle, type KvRow, type Output, type RunContext } from '~/core/types';
import { fmt, num } from '~/tools/_shared/files';
import { DENSITY_SCALES, NMFTA_DENSITY, PARCEL_RULES, PPWR_EMPTY_SPACE, pickVersion, type Charge, type Dated, type DensityScale, type Measure, type ParcelRules, type Source, type Trigger } from './_logisticsRules';

const CM_PER_IN = 2.54, KG_PER_LB = 0.45359237, IN3_PER_FT3 = 1728;
/** Float noise only (30.48 cm is 12.000000000000002 in): far below anything a tape or scale can show. */
const EPS = 1e-9;
const LEN_TO_IN: Record<string, number> = { in: 1, cm: 1 / CM_PER_IN, mm: 0.1 / CM_PER_IN, m: 100 / CM_PER_IN, ft: 12 };
const lenUnit = (u: unknown) => (typeof u === 'string' && u in LEN_TO_IN ? u : 'cm');
const wtUnit = (u: unknown) => (u === 'lb' ? 'lb' : 'kg');

// ---- Dates ----------------------------------------------------------------------------------------------------
export function todayIso(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
/** An option's date ('' = today) as YYYY-MM-DD. */
export function isoDate(v: unknown, label: string, now?: Date): string {
  const s = String(v ?? '').trim().slice(0, 10);
  if (!s) return todayIso(now);
  const d = new Date(`${s}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw new Error(`Enter ${label} as a date (YYYY-MM-DD).`);
  return s;
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const showDate = (iso: string) => (iso ? `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : 'an earlier date');
const CHECKED: Record<Source['checked'], string> = {
  document: 'read in the document itself',
  excerpt: 'read as a search excerpt of the page, which refuses automated reading: check it before relying on it',
  press: 'from trade press only',
};
const sourceLine = (s: Source) => `${s.title}: ${s.url} (${CHECKED[s.checked]})${s.note ? ` ${s.note}` : ''}`;
const sourceRows = (v: Dated): KvRow[] => v.sources.map((s, i) => ({ label: i ? 'Source (also)' : 'Source', value: s.title, hint: `${s.url} · ${CHECKED[s.checked]}${s.note ? ` · ${s.note}` : ''}` }));

// ---- Parcel billable weight -----------------------------------------------------------------------------------
const MEASURE: Record<Measure, { name: string; unit: string }> = {
  longest: { name: 'longest side', unit: 'in' },
  second: { name: 'second-longest side', unit: 'in' },
  lengthGirth: { name: 'length plus girth', unit: 'in' },
  cubic: { name: 'cubic size', unit: 'in³' },
  weight: { name: 'actual weight', unit: 'lb' },
};
export interface TriggerResult { charge: string; measure: Measure; value: number; over: number; tripped: boolean; dimension: boolean; avoid?: string; source: Source }
export interface ParcelResult {
  /** Whole inches as the carrier rounds them, longest first. */
  dims: [number, number, number];
  cubic: number; lengthGirth: number;
  actual: number; dimensional: number; divisor: number;
  triggers: TriggerResult[];
  /** The charge category that applies: the large-package one replaces handling where the guide says so. */
  large: boolean; handling: boolean;
  /** Minimum billable weight applied, with the charge it comes from. */
  minimum: number | null; minimumFrom?: string;
  /** A large-package minimum applies but its value is not held. */
  minimumUnknown: boolean;
  billable: number;
  basis: 'actual' | 'dimensional' | 'minimum';
}

/** One side in whole inches as the carrier measures it (never under 1 inch). */
export function roundSide(inches: number, how: 'up' | 'nearest'): number {
  return Math.max(1, how === 'up' ? Math.ceil(inches - EPS) : Math.floor(inches + 0.5 + EPS));
}
const wholeUp = (v: number) => Math.ceil(v - EPS);

/** Billable weight and the triggers a package trips, for dimensions in inches and weight in pounds as measured. */
export function parcelBillable(sidesIn: [number, number, number], weightLb: number, rules: ParcelRules, divisor = rules.divisor): ParcelResult {
  if (sidesIn.some((s) => !(s > 0))) throw new Error('Enter a length, width and height above zero.');
  if (!(weightLb > 0)) throw new Error('Enter a weight above zero.');
  if (!(divisor > 0)) throw new Error('The divisor must be greater than zero.');
  const dims = sidesIn.map((s) => roundSide(s, rules.rounding)).sort((a, b) => b - a) as [number, number, number];
  const [l, w, h] = dims;
  const cubic = l * w * h, lengthGirth = l + 2 * w + 2 * h;
  const actual = wholeUp(weightLb), dimensional = wholeUp(cubic / divisor);
  const measured: Record<Measure, number> = { longest: l, second: w, lengthGirth, cubic, weight: actual };
  const avoid = (tr: Trigger): string => {
    const excess = measured[tr.measure] - tr.over;
    switch (tr.measure) {
      case 'longest': return `Bring the longest side down by ${fmt(excess, 0)} in, to ${fmt(tr.over, 0)} in or less as rounded.`;
      case 'second': return `Bring the second-longest side down by ${fmt(excess, 0)} in, to ${fmt(tr.over, 0)} in or less as rounded.`;
      case 'lengthGirth': return `Take ${fmt(excess, 0)} in off length plus girth: 1 in off the length saves 1 in, 1 in off the width or height saves 2 in.`;
      case 'cubic': { const max = Math.floor(tr.over / (w * h) + EPS); return max >= w ? `With the other two sides unchanged, the longest side can be at most ${fmt(max, 0)} in (${fmt(l - max, 0)} in less).` : `Reduce the cubic size by ${fmt(excess, 0)} in³.`; }
      default: return `${fmt(excess, 0)} lb over: split the contents into two packages or lighten this one.`;
    }
  };
  const check = (c: Charge): TriggerResult[] => c.triggers.map((tr) => {
    const tripped = measured[tr.measure] > tr.over;
    return { charge: c.name, measure: tr.measure, value: measured[tr.measure], over: tr.over, tripped, dimension: tr.dimension, source: tr.source, ...(tripped ? { avoid: avoid(tr) } : {}) };
  });
  const largeHits = check(rules.large), handlingHits = check(rules.handling);
  const large = largeHits.some((x) => x.tripped);
  const handling = handlingHits.some((x) => x.tripped) && !(large && rules.largeReplacesHandling);
  let minimum: number | null = null, minimumFrom: string | undefined;
  if (large && rules.large.minBillable != null) { minimum = rules.large.minBillable; minimumFrom = rules.large.name; }
  else if (handlingHits.some((x) => x.tripped && x.dimension) && rules.handling.minBillable != null && !(large && rules.largeReplacesHandling)) { minimum = rules.handling.minBillable; minimumFrom = rules.handling.name; }
  const billable = Math.max(actual, dimensional, minimum ?? 0);
  const basis = minimum != null && minimum > Math.max(actual, dimensional) ? 'minimum' : dimensional > actual ? 'dimensional' : 'actual';
  return { dims, cubic, lengthGirth, actual, dimensional, divisor, triggers: [...largeHits, ...handlingHits], large, handling, minimum, minimumFrom, minimumUnknown: large && rules.large.minBillable == null, billable, basis };
}

const CARRIER = { ups: 'UPS', fedex: 'FedEx' } as const;
const lbKg = (lb: number) => `${fmt(lb, 0)} lb`;
const kgHint = (lb: number) => `${fmt(lb * KG_PER_LB, 1)} kg`;
const measureValue = (m: Measure, v: number) => `${fmt(v, 0)} ${MEASURE[m].unit}`;

/** The carrier part of the Volumetric and chargeable weight mode (inventory.ts). */
export function runParcelCarrier({ opt }: RunContext): Output {
  const carrier = opt.carrier === 'fedex' ? 'fedex' : 'ups';
  const unit = opt.len === 'in' ? 'in' : 'cm', wu = wtUnit(opt.wt);
  const entered = [num(opt.l, 'the length'), num(opt.w, 'the width'), num(opt.h, 'the height')];
  const sides = entered.map((v) => v * LEN_TO_IN[unit]) as [number, number, number];
  const weightEntered = num(opt.actual, 'the actual weight');
  const date = isoDate(opt.ship, 'the ship date');
  const picked = pickVersion(PARCEL_RULES[carrier], date), rules = picked.rule;
  const entry = opt.ownDivisor === '' || opt.ownDivisor == null ? rules.divisor : num(opt.ownDivisor, 'the divisor');
  const own = entry !== rules.divisor ? entry : undefined;
  const r = parcelBillable(sides, wu === 'lb' ? weightEntered : weightEntered / KG_PER_LB, rules, own);
  const name = CARRIER[carrier];
  const why = r.basis === 'minimum' ? `Minimum billable weight for ${r.minimumFrom} applies: actual ${lbKg(r.actual)}, dimensional ${lbKg(r.dimensional)}`
    : r.basis === 'dimensional' ? 'Dimensional weight is higher than actual weight' : 'Actual weight is higher than dimensional weight';
  const rows: KvRow[] = [
    { label: `Billable weight${r.minimumUnknown ? ', at least' : ''}`, value: lbKg(r.billable), hint: `${why} · ${kgHint(r.billable)}` },
    { label: `Dimensions as ${name} rounds them`, value: `${r.dims.join(' × ')} in`,
      hint: `${rules.rounding === 'up' ? 'Each side rounded up to the next whole inch' : 'Each side rounded to the nearest whole inch'}, longest first${unit === 'cm' ? `; entered ${entered.join(' × ')} cm` : ''}` },
    { label: 'Dimensional weight', value: lbKg(r.dimensional), hint: `${fmt(r.cubic, 0)} in³ ÷ ${fmt(r.divisor, 0)}, rounded up to the next whole pound${own ? ' (your divisor)' : ''}` },
    { label: 'Actual weight', value: lbKg(r.actual), hint: `Rounded up to the next whole pound${wu === 'kg' ? `; entered ${fmt(weightEntered, 2)} kg` : ''}` },
  ];
  const tripped = r.triggers.filter((x) => x.tripped);
  for (const x of tripped) {
    const replaced = x.charge === rules.handling.name && r.large && rules.largeReplacesHandling;
    rows.push({ label: `${x.charge}: ${MEASURE[x.measure].name}`, value: `${measureValue(x.measure, x.value)}, over the ${measureValue(x.measure, x.over)} limit`,
      hint: replaced ? `Not charged as well: ${name} does not assess ${rules.handling.name} when the ${rules.large.name} applies.` : `To avoid it: ${x.avoid}` });
  }
  const clear = r.triggers.filter((x) => !x.tripped);
  if (clear.length) rows.push({ label: tripped.length ? 'Triggers not tripped' : 'Handling and size triggers', value: tripped.length ? `${clear.length} of ${r.triggers.length}` : 'None tripped',
    hint: clear.map((x) => `${x.charge}, ${MEASURE[x.measure].name}: ${fmt(x.value, 0)} of ${measureValue(x.measure, x.over)}`).join(' · ') });
  const charge = r.minimumFrom === rules.large.name ? rules.large : rules.handling;
  rows.push(r.minimum != null
    ? { label: 'Minimum billable weight', value: lbKg(r.minimum), hint: `Applies because a size trigger of the ${r.minimumFrom} is tripped${charge.minNote ? `. ${charge.minNote}` : '.'}${charge.minSource ? ` Source: ${charge.minSource.title}` : ''}` }
    : { label: 'Minimum billable weight', value: 'None applies', hint: tripped.length ? 'A weight trigger alone brings no minimum billable weight.' : 'No size trigger is tripped.' });
  if (r.minimumUnknown) rows.push({ label: `${rules.large.name}: minimum billable weight`, value: 'Not held', hint: `${rules.large.minNote} The billable weight above is a lower bound.` });
  if (carrier === 'fedex' && r.large && tripped.some((x) => x.charge === rules.handling.name)) rows.push({ label: 'Both charges tripped', value: 'See the Service Guide', hint: 'Which single charge FedEx assesses when a package meets both sets of criteria was not read: the Service Guide decides.' });
  for (const v of picked.reported) {
    const alt = parcelBillable(sides, wu === 'lb' ? weightEntered : weightEntered / KG_PER_LB, v, own);
    rows.push({ label: `Reported from ${showDate(v.effective)}, not applied`, value: `Billable weight would be ${lbKg(alt.billable)}`,
      hint: `${v.note ?? ''} Not confirmed on ${name}'s own page, so the result above uses the rules of ${showDate(rules.effective)}. ${v.sources.map(sourceLine).join(' ')}`.trim() });
  }
  rows.push({ label: `${name} rules used`, value: `In force from ${showDate(rules.effective)}`,
    hint: `${picked.before ? `The ship date ${showDate(date)} is before the earliest rules held, so these are a guide only. ` : `Ship date ${showDate(date)}. `}${rules.note ?? ''}`.trim() });
  if (picked.next) rows.push({ label: 'Next change', value: showDate(picked.next.effective), hint: `${picked.next.note ?? ''}${picked.next.status === 'reported' ? ' Reported, not confirmed.' : ''}`.trim() });
  rows.push(...sourceRows(rules));
  rows.push({ label: 'What this shows', value: 'Triggers and billable weight, not prices', hint: `U.S. domestic package services at the ${fmt(rules.divisor, 0)} in³/lb divisor. Surcharge amounts, zones, fuel and your contract terms are in your rate card, and the carrier's own measurement decides. Not affiliated with UPS or FedEx.` });
  return { kind: 'kv', hero: true, rows };
}

// ---- Freight class: density estimate --------------------------------------------------------------------------
export interface HandlingUnit { l: number; w: number; h: number; weight: number; count: number }
/** Cubic feet and density (pounds per cubic foot, unrounded) of handling units measured in inches and pounds. */
export function density(units: HandlingUnit[]): { cubicFeet: number; weight: number; pcf: number } {
  let cubicInches = 0, weight = 0;
  for (const u of units) { cubicInches += u.l * u.w * u.h * u.count; weight += u.weight * u.count; }
  // weight × 1728 ÷ cubic inches: one division, so whole-number inputs give an exact density at the breakpoints.
  return { cubicFeet: cubicInches / IN3_PER_FT3, weight, pcf: (weight * IN3_PER_FT3) / cubicInches };
}
/** The sub of the scale a density falls in. The lookup uses the density as computed, never a rounded one. */
export function classForDensity(scale: DensityScale, pcf: number) {
  if (!(pcf >= 0) || !isFinite(pcf)) throw new Error('The density must be a number of zero or more.');
  let i = 0;
  while (i + 1 < scale.subs.length && pcf + EPS >= scale.subs[i + 1].min) i++;
  const s = scale.subs[i], next = scale.subs[i + 1];
  return { sub: s.sub, cls: s.cls, min: s.min, max: next?.min ?? null, next: next ?? null };
}
export const subRange = (min: number, max: number | null) => (max == null ? `${min} or greater` : min === 0 ? `Less than ${max}` : `${min} but less than ${max}`);

/** Splits "48 x 40 x 45, 450, 2" into its dimension part and the fields after it. A thousands separator is refused, not guessed at. */
function fields(line: string): { dims: number[]; rest: number[] } {
  if (/\d,\d{3}(?!\d)/.test(line)) return { dims: [NaN], rest: [] }; // 1,200: a thousands separator or two fields?
  const [first, ...rest] = line.split(/[,;\t]/).map((f) => f.trim());
  const n = (v: string) => (/^\d+(\.\d+)?$/.test(v) ? Number(v) : NaN);
  return { dims: first.split(/[x×*]/i).map((v) => n(v.trim())), rest: rest.map(n) };
}
/** "48 x 40 x 45, 450, 2" (length × width × height, weight, count) per line. */
export function parseUnits(text: string): HandlingUnit[] {
  const out: HandlingUnit[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const { dims, rest } = fields(line);
    const [l, w, h] = dims, [weight, count = 1] = rest;
    if (dims.length !== 3 || rest.length < 1 || rest.length > 2 || [...dims, ...rest].some((v) => !isFinite(v))) throw new Error(`Line ${i + 1}: write length x width x height, weight and an optional count, for example 48 x 40 x 45, 450, 2. Write 1200, not 1,200.`);
    if (!(l > 0 && w > 0 && h > 0 && weight > 0)) throw new Error(`Line ${i + 1}: the dimensions and the weight must be above zero.`);
    if (!(count >= 1) || !Number.isInteger(count)) throw new Error(`Line ${i + 1}: the count must be a whole number of 1 or more.`);
    out.push({ l, w, h, weight, count });
  });
  return out;
}

const clsName = (c: number) => `Class ${c}`;
export function runFreightClass({ opt }: RunContext): Output {
  const lu = lenUnit(opt.len ?? 'in'), wu = opt.wt === 'kg' ? 'kg' : 'lb';
  const toIn = LEN_TO_IN[lu], toLb = wu === 'kg' ? 1 / KG_PER_LB : 1;
  const entered = parseUnits(String(opt.units ?? ''));
  if (!entered.length) throw new Idle('Enter at least one handling unit');
  const units = entered.map((u) => ({ l: u.l * toIn, w: u.w * toIn, h: u.h * toIn, weight: u.weight * toLb, count: u.count }));
  const date = isoDate(opt.date, 'the ship date');
  const picked = pickVersion(DENSITY_SCALES, date), scale = picked.rule;
  const total = density(units), overall = classForDensity(scale, total.pcf);
  const each = units.map((u) => { const d = density([{ ...u, count: 1 }]); return { d, c: classForDensity(scale, d.pcf) }; });
  const classes = [...new Set(each.map((x) => x.c.cls))].sort((a, b) => a - b);
  const pieces = units.reduce((n, u) => n + u.count, 0);
  const rows: KvRow[] = [
    { label: 'Density-based class estimate', value: classes.length === 1 ? clsName(classes[0]) : `Classes ${classes.join(', ')} by handling unit`,
      hint: 'An estimate from density alone, not the shipment\'s NMFC class: the NMFC item for the commodity governs.' },
    { label: 'Density', value: `${fmt(total.pcf, 4)} lb/ft³`, hint: `${fmt(total.pcf * 16.01846337, 2)} kg/m³ · ${fmt(total.weight, 2)} lb ÷ ${fmt(total.cubicFeet, 4)} ft³ · the class lookup uses the unrounded value` },
    { label: 'Scale position', value: `Sub ${overall.sub}: ${subRange(overall.min, overall.max)} lb/ft³`, hint: `${clsName(overall.cls)} on the ${scale.name}` },
  ];
  if (classes.length > 1) rows.push({ label: 'On total weight and total cube', value: clsName(overall.cls), hint: 'Density is worked out on each handling unit; total weight over total cube is used only where the shipping papers show one total weight (NMFC Item 110, Sec. 8(d), as quoted by NMFTA).' });
  if (overall.next) {
    const moreLb = overall.next.min * total.cubicFeet - total.weight, lessFt3 = total.cubicFeet - total.weight / overall.next.min;
    rows.push({ label: 'Next breakpoint', value: `${overall.next.min} lb/ft³ (${clsName(overall.next.cls)})`,
      hint: `${fmt(overall.next.min - total.pcf, 4)} lb/ft³ away: ${fmt(moreLb, 1)} lb more at this size, or ${fmt(lessFt3, 2)} ft³ (${fmt((lessFt3 / total.cubicFeet) * 100, 1)}%) less space at this weight.` });
  }
  rows.push(
    { label: 'Shipment', value: `${pieces} handling ${pieces === 1 ? 'unit' : 'units'}, ${fmt(total.weight, 1)} lb, ${fmt(total.cubicFeet, 2)} ft³`, hint: `${fmt(total.weight * KG_PER_LB, 1)} kg, ${fmt(total.cubicFeet * 0.028316846592, 3)} m³` },
    { label: 'The NMFC item governs', value: 'Look the commodity up before you ship', hint: 'The density scale settles the class only for commodities whose NMFC item uses that scale. Handling, stowability, liability or provisions of the commodity\'s own item can give a different class. This estimate does not replace an NMFC item lookup (ClassIT+) or the carrier\'s tariff.' },
    { label: 'Measure the finished handling unit', value: 'Pallet, packaging and projections included', hint: `Greatest straight-line length, width and height as tendered, including the pallet and anything that sticks out; weight including the pallet and packaging. Dimensions are used as entered, not rounded. Method: ${NMFTA_DENSITY.title} (${NMFTA_DENSITY.url}).` },
    { label: 'Scale used', value: `${scale.name}${scale.effective ? `, in force from ${showDate(scale.effective)}` : `, before ${showDate(picked.next?.effective ?? '')}`}`, hint: `Ship date ${showDate(date)}.${scale.note ? ` ${scale.note}` : ''}` },
    ...sourceRows(scale),
    { label: 'Not affiliated', value: 'Independent calculation aid', hint: 'Devvy is not affiliated with NMFTA. NMFC and ClassIT+ are NMFTA\'s; the class a carrier bills is decided by the NMFC item and the carrier\'s inspection.' },
  );
  const unitTable: Output = { kind: 'table', filename: 'handling-units.csv',
    columns: ['#', `L (${lu})`, `W (${lu})`, `H (${lu})`, `Weight each (${wu})`, 'Count', 'ft³ each', 'Density lb/ft³', 'Sub', 'Class estimate'],
    rows: entered.map((u, i) => [i + 1, u.l, u.w, u.h, u.weight, u.count, Number(each[i].d.cubicFeet.toFixed(4)), Number(each[i].d.pcf.toFixed(4)), each[i].c.sub, each[i].c.cls]) };
  const scaleTable: Output = { kind: 'table', filename: 'density-scale.csv', columns: ['Sub', 'Density lb/ft³', 'Class'], rows: scale.subs.map((s, i) => [s.sub, subRange(s.min, scale.subs[i + 1]?.min ?? null), s.cls]) };
  return { kind: 'multi', parts: [{ title: 'Estimate', output: { kind: 'kv', hero: true, rows } }, { title: 'Handling units', output: unitTable }, { title: 'Scale', output: scaleTable }] };
}

// ---- EU packaging: empty space ratio --------------------------------------------------------------------------
/** Article 24(3): empty space = packaging volume − volume of the sales packaging in it; ratio = empty space ÷ packaging volume. */
export function emptySpace(packagingVolume: number, contentsVolume: number, max = PPWR_EMPTY_SPACE.max) {
  if (!(packagingVolume > 0)) throw new Error('The packaging volume must be above zero.');
  if (!(contentsVolume >= 0)) throw new Error('The contents volume cannot be negative.');
  if (contentsVolume > packagingVolume * (1 + EPS)) throw new Error('The contents are larger than the packaging: check the dimensions and units.');
  const empty = Math.max(0, packagingVolume - contentsVolume), ratio = empty / packagingVolume;
  return { empty, ratio, within: ratio <= max + EPS, maxPackagingVolume: contentsVolume / (1 - max) };
}
/** "20 x 15 x 10, 2" (length × width × height, quantity; "20 x 15 x 10 x 2" also works) per line; returns the total volume. */
export function parseContents(text: string): { volume: number; items: number; lines: { volume: number; qty: number }[] } {
  const lines: { volume: number; qty: number }[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const { dims, rest } = fields(line);
    const qty = dims.length === 4 && !rest.length ? dims[3] : rest[0] ?? 1;
    const sides = dims.slice(0, 3);
    if (dims.length < 3 || dims.length > 4 || rest.length > 1 || (dims.length === 4 && rest.length) || [...dims, ...rest].some((v) => !isFinite(v))) throw new Error(`Line ${i + 1}: write length x width x height and an optional quantity, for example 20 x 15 x 10, 2. Write 1200, not 1,200.`);
    if (sides.some((v) => !(v > 0))) throw new Error(`Line ${i + 1}: the dimensions must be above zero.`);
    if (!(qty >= 1) || !Number.isInteger(qty)) throw new Error(`Line ${i + 1}: the quantity must be a whole number of 1 or more.`);
    lines.push({ volume: sides[0] * sides[1] * sides[2], qty });
  });
  return { lines, items: lines.reduce((s, x) => s + x.qty, 0), volume: lines.reduce((s, x) => s + x.volume * x.qty, 0) };
}

export function runEmptySpace({ opt }: RunContext): Output {
  const u = lenUnit(opt.len);
  const dims = [num(opt.l, 'the length'), num(opt.w, 'the width'), num(opt.h, 'the height')];
  if (dims.some((d) => !(d > 0))) throw new Error('Enter a packaging length, width and height above zero.');
  const contents = parseContents(String(opt.contents ?? ''));
  if (!contents.lines.length) throw new Idle('Enter what is packed');
  const packaging = dims[0] * dims[1] * dims[2];
  const r = emptySpace(packaging, contents.volume);
  const litres = (v: number) => (v * (LEN_TO_IN[u] * CM_PER_IN) ** 3) / 1000;
  const vol = (v: number) => `${fmt(litres(v), 2)} L`;
  const pct = (x: number) => `${fmt(x * 100, 1)}%`;
  const P = PPWR_EMPTY_SPACE;
  const rows: KvRow[] = [
    { label: 'Empty space ratio', value: pct(r.ratio), hint: r.within ? `Within the ${pct(P.max)} maximum` : `Over the ${pct(P.max)} maximum by ${fmt((r.ratio - P.max) * 100, 1)} points` },
    { label: `Against the ${pct(P.max)} maximum`, value: r.within ? 'Pass' : 'Fail', hint: `${P.article}. Applies from ${P.appliesText}.` },
    { label: 'Packaging volume', value: vol(packaging), hint: `${dims.join(' × ')} ${u}` },
    { label: 'Sales packaging inside', value: vol(contents.volume), hint: `${contents.items} ${contents.items === 1 ? 'item' : 'items'}: ${pct(contents.volume / packaging)} of the packaging` },
    { label: 'Empty space', value: vol(r.empty), hint: 'Packaging volume minus the volume of the sales packaging in it (Article 24(3)(a)).' },
    { label: 'Void fill', value: 'Counted as empty space', hint: 'Article 24(3): space filled by filling materials such as paper cuttings, air cushions, bubble wraps, sponge fillers, foam fillers, wood wool, polystyrene or Styrofoam chips is considered empty space. Do not add fill to what is packed.' },
  ];
  if (!r.within) {
    const maxH = r.maxPackagingVolume / (dims[0] * dims[1]);
    rows.push({ label: `To reach ${pct(P.max)}`, value: `Packaging of ${vol(r.maxPackagingVolume)} or less`, hint: `${vol(packaging - r.maxPackagingVolume)} smaller. With the same length and width, a height of ${fmt(maxH, 1)} ${u} or less${maxH < Math.min(...dims) ? ' (below the smallest side now: choose another format)' : ''}.` });
  } else {
    rows.push({ label: 'Head room', value: `${fmt((P.max - r.ratio) * 100, 1)} points under the maximum`, hint: `The same contents would still pass in packaging of up to ${vol(r.maxPackagingVolume)}.` });
  }
  rows.push(
    { label: 'Who it applies to', value: 'Grouped, transport and e-commerce packaging', hint: 'Article 24(1): economic operators who fill grouped packaging, transport packaging or e-commerce packaging. Article 24(5) exempts sales packaging used as e-commerce packaging and reusable packaging within a system of re-use.' },
    { label: 'Applies from', value: showDate(P.appliesFrom) + ' at the earliest', hint: `${P.appliesText}. The Commission is to adopt that method by ${showDate(P.methodDue)} (Article 24(2)); no adopted method is held here.` },
    { label: 'Calculation aid, not legal advice', value: 'The implementing act may define the method differently', hint: 'The regulation says "total volume" of the packaging and "volume of sales packaging" without a measuring method. The method is to take account of irregular shapes, several items in one pack, liquids, fragile contents and space for shipment labels (Article 24(2)). Outside dimensions give the higher, more cautious ratio.' },
    { label: 'Source', value: P.source.title, hint: `${P.source.url} · ${CHECKED[P.source.checked]}` },
  );
  return { kind: 'kv', hero: true, rows };
}
