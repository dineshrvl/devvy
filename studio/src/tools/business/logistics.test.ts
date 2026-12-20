import { describe, expect, it } from 'vitest';
import { withDefaults } from '~/core/runner';
import { searchEntries } from '~/core/registry';
import type { Output } from '~/core/types';
import inventory from './inventory';
import { DENSITY_SCALES, PARCEL_RULES, PPWR_EMPTY_SPACE, pickVersion, type Dated, type Source } from './_logisticsRules';
import { classForDensity, density, emptySpace, isoDate, parcelBillable, parseContents, parseUnits, roundSide, showDate, subRange } from './_logisticsRun';

const run = async (id: string, opt: Record<string, unknown> = {}) => {
  const m = inventory.modes!.find((x) => x.id === id)!;
  return (await m.run({ input: {}, files: {}, opt: { ...withDefaults(m), ...opt }, api: {} as any, signal: new AbortController().signal })) as Output;
};
const kv = (o: Output) => (o.kind === 'kv' ? o.rows : o.kind === 'multi' && o.parts[0].output.kind === 'kv' ? o.parts[0].output.rows : []);
const row = (o: Output, label: string) => kv(o).find((r) => r.label.startsWith(label));
const val = (o: Output, label: string) => row(o, label)?.value;
const ups = (date: string) => pickVersion(PARCEL_RULES.ups, date);
const fedex = (date: string) => pickVersion(PARCEL_RULES.fedex, date);

describe('dated rule tables', () => {
  const v = (effective: string, status: Dated['status'] = 'confirmed'): Dated => ({ effective, status, sources: [] });
  it('picks the version in force on the day: the old rule the day before, the new one on the day', () => {
    const versions = [v('2026-01-01'), v('2027-01-18')];
    expect(pickVersion(versions, '2027-01-17').rule.effective).toBe('2026-01-01');
    expect(pickVersion(versions, '2027-01-18').rule.effective).toBe('2027-01-18');
    expect(pickVersion(versions, '2027-01-17').next?.effective).toBe('2027-01-18');
    expect(pickVersion(versions, '2027-01-18').next).toBeUndefined();
  });
  it('uses the earliest version, flagged, before any rule began', () => {
    const p = pickVersion([v('2026-01-01'), v('2027-01-18')], '2020-06-01');
    expect(p.rule.effective).toBe('2026-01-01');
    expect(p.before).toBe(true);
  });
  it('never applies a reported version: it is listed next to the confirmed one', () => {
    const versions = [v('2026-01-01'), v('2026-12-21', 'reported')];
    const before = pickVersion(versions, '2026-12-20'), on = pickVersion(versions, '2026-12-21');
    expect(before.rule.effective).toBe('2026-01-01');
    expect(before.reported).toEqual([]);
    expect(before.next?.effective).toBe('2026-12-21');
    expect(on.rule.effective).toBe('2026-01-01');
    expect(on.reported.map((x) => x.effective)).toEqual(['2026-12-21']);
  });
  it('gives every value an effective date and a source on the carrier\'s or regulator\'s own site', () => {
    const own = /^https:\/\/([a-z0-9-]+\.)*(ups\.com|fedex\.com|nmfta\.org|europa\.eu)\//;
    const sources: Source[] = [PPWR_EMPTY_SPACE.source];
    for (const r of [...PARCEL_RULES.ups, ...PARCEL_RULES.fedex]) {
      expect(r.effective).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      sources.push(...r.sources, r.roundingSource, ...[...r.handling.triggers, ...r.large.triggers].map((t) => t.source));
      for (const c of [r.handling, r.large]) { if (c.minBillable != null) sources.push(c.minSource!); else expect(c.minNote).toBeTruthy(); }
    }
    for (const s of DENSITY_SCALES) { expect(s.sources.length).toBeGreaterThan(0); sources.push(...s.sources); }
    expect(sources.length).toBeGreaterThan(40);
    for (const s of sources) { expect(s.title).toBeTruthy(); expect(s.url).toMatch(own); expect(['document', 'excerpt', 'press']).toContain(s.checked); }
    // A version is only 'confirmed' when its values were read on the publisher's own page or document.
    for (const r of [...PARCEL_RULES.ups, ...PARCEL_RULES.fedex, ...DENSITY_SCALES]) if (r.status === 'confirmed') expect(r.sources.every((s) => s.checked !== 'press' && !/trade press/.test(s.note ?? ''))).toBe(true);
  });
  it('reads and shows dates', () => {
    expect(isoDate('', 'the date', new Date(2026, 11, 20))).toBe('2026-12-20');
    expect(isoDate('2027-01-18', 'the date')).toBe('2027-01-18');
    expect(() => isoDate('2027-02-30', 'the ship date')).toThrow(/ship date/);
    expect(() => isoDate('next week', 'the ship date')).toThrow(/YYYY-MM-DD/);
    expect(showDate('2025-07-19')).toBe('19 July 2025');
  });
});

describe('parcel billable weight', () => {
  it('rounds each side as the carrier does', () => {
    expect(roundSide(48.1, 'up')).toBe(49);
    expect(roundSide(48, 'up')).toBe(48);
    expect(roundSide(48.49, 'nearest')).toBe(48);
    expect(roundSide(48.5, 'nearest')).toBe(49);
    expect(roundSide(0.2, 'up')).toBe(1);
    expect(roundSide(0.2, 'nearest')).toBe(1);
    expect(roundSide(30.48 / 2.54, 'up')).toBe(12); // 12.000000000000002 in is 12 in, not 13
  });
  it('takes the greater of actual and dimensional weight when nothing is tripped', () => {
    const r = parcelBillable([12, 12, 12], 5, ups('2026-12-20').rule);
    expect(r.dimensional).toBe(13); // 1,728 ÷ 139 = 12.43, up to 13
    expect(r.billable).toBe(13);
    expect(r.basis).toBe('dimensional');
    expect(r.minimum).toBeNull();
    expect(r.triggers.some((t) => t.tripped)).toBe(false);
    expect(parcelBillable([12, 12, 12], 20.2, ups('2026-12-20').rule)).toMatchObject({ actual: 21, billable: 21, basis: 'actual' });
  });
  it('applies the minimum billable weight when a size trigger is tripped', () => {
    const r = parcelBillable([8, 50, 10], 12, ups('2026-12-20').rule);
    expect(r.dims).toEqual([50, 10, 8]);
    expect(r.dimensional).toBe(29);
    expect(r.triggers.filter((t) => t.tripped).map((t) => [t.charge, t.measure, t.value, t.over])).toEqual([['Additional Handling', 'longest', 50, 48]]);
    expect(r).toMatchObject({ minimum: 40, minimumFrom: 'Additional Handling', billable: 40, basis: 'minimum', handling: true, large: false });
    expect(r.triggers.find((t) => t.tripped)!.avoid).toMatch(/down by 2 in, to 48 in or less/);
  });
  it('trips exactly above each limit, not on it', () => {
    const rules = ups('2026-12-20').rule;
    const tripped = (sides: [number, number, number], lb = 10) => parcelBillable(sides, lb, rules).triggers.filter((t) => t.tripped).map((t) => `${t.charge}:${t.measure}`);
    expect(tripped([48, 10, 10])).toEqual([]);
    expect(tripped([48.01, 10, 10])).toEqual(['Additional Handling:longest']); // rounds up to 49
    expect(tripped([40, 30, 2])).toEqual([]);
    expect(tripped([38, 31, 1])).toEqual(['Additional Handling:second']);
    expect(tripped([45, 20, 10])).toEqual([]); // length plus girth 105
    expect(tripped([45, 20, 11])).toEqual(['Additional Handling:lengthGirth']); // 107
    expect(tripped([36, 18, 16])).toEqual([]); // 10,368 in³ exactly, length plus girth 104
    expect(tripped([35, 18, 17])).toEqual(['Additional Handling:cubic']); // 10,710 in³, length plus girth 105
    expect(tripped([20, 20, 20], 50)).toEqual([]);
    expect(tripped([20, 20, 20], 50.1)).toEqual(['Additional Handling:weight']);
  });
  it('brings no minimum for a weight trigger alone', () => {
    const r = parcelBillable([20, 20, 20], 60, ups('2026-12-20').rule);
    expect(r).toMatchObject({ handling: true, minimum: null, billable: 60 });
  });
  it('replaces Additional Handling by the Large Package Surcharge and its 90 lb minimum (UPS)', () => {
    const r = parcelBillable([100, 12, 12], 30, ups('2026-12-20').rule);
    expect(r).toMatchObject({ large: true, handling: false, minimum: 90, minimumFrom: 'Large Package Surcharge', billable: 104 }); // 14,400 ÷ 139 = 103.6
    expect(parcelBillable([97, 6, 6], 30, ups('2026-12-20').rule)).toMatchObject({ large: true, dimensional: 26, billable: 90, basis: 'minimum' });
  });
  it('gives the 2025 UPS rules for an older ship date, so an old quote still reproduces', () => {
    expect(ups('2025-06-01').rule).toMatchObject({ effective: '2024-12-23', rounding: 'nearest' });
    expect(ups('2026-01-25').rule.effective).toBe('2024-12-23');
    expect(ups('2026-01-26').rule).toMatchObject({ effective: '2026-01-26', rounding: 'up' });
    // 48.4 in rounded to the nearest inch is 48 (not tripped); rounded up it is 49 (tripped).
    expect(parcelBillable([48.4, 10, 8], 12, ups('2025-06-01').rule)).toMatchObject({ dims: [48, 10, 8], minimum: null, billable: 28 });
    expect(parcelBillable([48.4, 10, 8], 12, ups('2026-06-01').rule)).toMatchObject({ dims: [49, 10, 8], minimum: 40, billable: 40 });
    // No cubic size trigger in the 2025 guide.
    expect(parcelBillable([35, 18, 17], 10, ups('2025-06-01').rule).triggers.filter((t) => t.tripped)).toEqual([]);
    expect(ups('2024-01-01').before).toBe(true);
  });
  it('keeps the reported UPS 50 lb minimum out of the result and shows it beside it', async () => {
    const before = ups('2026-12-20'), on = ups('2026-12-21');
    expect(before.rule.handling.minBillable).toBe(40);
    expect(before.reported).toEqual([]);
    expect(before.next).toMatchObject({ effective: '2026-12-21', status: 'reported' });
    expect(on.rule.handling.minBillable).toBe(40);
    expect(on.reported.map((v) => [v.effective, v.handling.minBillable])).toEqual([['2026-12-21', 50]]);
    const box = { carrier: 'ups', len: 'in', l: 50, w: 10, h: 8, wt: 'lb', actual: 12 };
    const day = await run('volumetric-weight', { ...box, ship: '2026-12-20' });
    expect(val(day, 'Billable weight')).toBe('40 lb');
    expect(row(day, 'Reported from')).toBeUndefined();
    expect(val(day, 'Next change')).toBe('21 December 2026');
    const next = await run('volumetric-weight', { ...box, ship: '2026-12-21' });
    expect(val(next, 'Billable weight')).toBe('40 lb');
    expect(val(next, 'Reported from 21 December 2026, not applied')).toBe('Billable weight would be 50 lb');
  });
  it('moves the FedEx minimum from 40 lb to 50 lb on 18 January 2027', async () => {
    expect(fedex('2027-01-17').rule.handling.minBillable).toBe(40);
    expect(fedex('2027-01-18').rule.handling.minBillable).toBe(50);
    const box = { carrier: 'fedex', len: 'in', l: 50, w: 10, h: 8, wt: 'lb', actual: 12 };
    expect(val(await run('volumetric-weight', { ...box, ship: '2027-01-17' }), 'Billable weight')).toBe('40 lb');
    const o = await run('volumetric-weight', { ...box, ship: '2027-01-18' });
    expect(val(o, 'Billable weight')).toBe('50 lb');
    expect(val(o, 'FedEx rules used')).toBe('In force from 18 January 2027');
    expect(val(o, 'Minimum billable weight')).toBe('50 lb');
  });
  it('says so when the FedEx Oversize minimum is not held', async () => {
    const r = parcelBillable([100, 12, 12], 30, fedex('2026-12-20').rule);
    expect(r).toMatchObject({ large: true, minimumUnknown: true });
    const o = await run('volumetric-weight', { carrier: 'fedex', len: 'in', l: 100, w: 12, h: 12, wt: 'lb', actual: 30, ship: '2026-12-20' });
    expect(val(o, 'Billable weight, at least')).toBe('104 lb');
    expect(val(o, 'Minimum billable weight')).toBe('40 lb');
    expect(val(o, 'Oversize Charge: minimum billable weight')).toBe('Not held');
  });
  it('shows the measured value against the limit, the way to avoid it, the version and that it is not a price', async () => {
    const o = await run('volumetric-weight', { carrier: 'ups', len: 'cm', l: 127, w: 25.4, h: 20.32, wt: 'kg', actual: 5.4, ship: '2026-12-20' });
    expect(val(o, 'Billable weight')).toBe('40 lb');
    expect(val(o, 'Dimensions as UPS rounds them')).toBe('50 × 10 × 8 in');
    expect(val(o, 'Dimensional weight')).toBe('29 lb');
    expect(val(o, 'Actual weight')).toBe('12 lb');
    expect(val(o, 'Additional Handling: longest side')).toBe('50 in, over the 48 in limit');
    expect(row(o, 'Additional Handling: longest side')!.hint).toMatch(/To avoid it: Bring the longest side down by 2 in/);
    expect(row(o, 'Triggers not tripped')!.hint).toMatch(/length plus girth: 86 of 105 in/);
    expect(val(o, 'Minimum billable weight')).toBe('40 lb');
    expect(val(o, 'UPS rules used')).toBe('In force from 26 January 2026');
    expect(val(o, 'Source')).toMatch(/^UPS 2026 Rate and Service Guide/);
    expect(row(o, 'Source')!.hint).toMatch(/ups\.com/);
    expect(val(o, 'What this shows')).toBe('Triggers and billable weight, not prices');
    expect(row(o, 'What this shows')!.hint).toMatch(/Not affiliated with UPS or FedEx/);
  });
  it('validates its input and keeps the divisor-only mode as it was', async () => {
    await expect(run('volumetric-weight', { carrier: 'ups', l: 0 })).rejects.toThrow(/above zero/);
    await expect(run('volumetric-weight', { carrier: 'ups', actual: 0 })).rejects.toThrow(/weight above zero/);
    await expect(run('volumetric-weight', { carrier: 'ups', ship: '2026-13-01' })).rejects.toThrow(/ship date/);
    expect(val(await run('volumetric-weight', { carrier: 'ups', len: 'in', l: 12, w: 12, h: 12, wt: 'lb', actual: 5, ownDivisor: 166, ship: '2026-12-20' }), 'Dimensional weight')).toBe('11 lb');
    expect(val(await run('volumetric-weight'), 'Chargeable weight')).toBe('19.5 kg');
  });
});

describe('freight class density estimate', () => {
  const now = pickVersion(DENSITY_SCALES, '2026-12-20').rule;
  const cls = (pcf: number, scale = now) => classForDensity(scale, pcf).cls;
  it('holds the 13-sub scale from 19 July 2025 and the 11-sub scale before it', () => {
    expect(pickVersion(DENSITY_SCALES, '2025-07-18').rule.subs).toHaveLength(11);
    expect(pickVersion(DENSITY_SCALES, '2025-07-19').rule.subs).toHaveLength(13);
    expect(now.effective).toBe('2025-07-19');
    expect(now.subs.map((s) => [s.min, s.cls])).toEqual([[0, 400], [1, 300], [2, 250], [4, 175], [6, 125], [8, 100], [10, 92.5], [12, 85], [15, 70], [22.5, 65], [30, 60], [35, 55], [50, 50]]);
    const old = pickVersion(DENSITY_SCALES, '2025-07-18').rule;
    expect([cls(34.9, old), cls(35, old), cls(60, old)]).toEqual([60, 60, 60]);
    expect([cls(34.9), cls(35), cls(60)]).toEqual([60, 55, 50]);
  });
  it('classes the breakpoints at 10, 35 and 50 lb/ft³ and just either side', () => {
    expect([cls(9.9999), cls(10), cls(10.0001)]).toEqual([100, 92.5, 92.5]);
    expect([cls(34.9999), cls(35), cls(35.0001)]).toEqual([60, 55, 55]);
    expect([cls(49.9999), cls(50), cls(50.0001)]).toEqual([55, 50, 50]);
  });
  it('classes the ends of the scale and every other breakpoint', () => {
    expect([cls(0), cls(0.5), cls(0.9999), cls(1)]).toEqual([400, 400, 400, 300]);
    expect([cls(50), cls(500), cls(1e6)]).toEqual([50, 50, 50]);
    for (const [i, s] of now.subs.entries()) {
      expect(cls(s.min)).toBe(s.cls);
      if (i) expect(cls(s.min - 1e-6)).toBe(now.subs[i - 1].cls);
    }
    expect(() => classForDensity(now, -1)).toThrow();
    expect(() => classForDensity(now, NaN)).toThrow();
    expect(subRange(0, 1)).toBe('Less than 1');
    expect(subRange(10, 12)).toBe('10 but less than 12');
    expect(subRange(50, null)).toBe('50 or greater');
  });
  it('keeps the density unrounded for the lookup', () => {
    // 9.99996 lb/ft³ shows as 10.0000 to four places but is still below the breakpoint: class 100.
    const d = density([{ l: 12, w: 12, h: 12, weight: 9.99996, count: 1 }]);
    expect(d.pcf.toFixed(4)).toBe('10.0000');
    expect(classForDensity(now, d.pcf).cls).toBe(100);
    expect(classForDensity(now, density([{ l: 12, w: 12, h: 12, weight: 10, count: 1 }]).pcf).cls).toBe(92.5);
  });
  it('works out density from the handling unit, as in NMFTA\'s example', () => {
    // 48 × 40 × 45 in = 86,400 in³ = 50 ft³; 450 lb ÷ 50 = 9 lb/ft³.
    expect(density([{ l: 48, w: 40, h: 45, weight: 450, count: 1 }])).toEqual({ cubicFeet: 50, weight: 450, pcf: 9 });
    expect(density([{ l: 48, w: 40, h: 45, weight: 450, count: 3 }]).pcf).toBe(9);
    expect(density([{ l: 48, w: 40, h: 36, weight: 400, count: 1 }]).pcf).toBe(10); // exactly on the breakpoint
  });
  it('reads handling units and refuses what it cannot read', () => {
    expect(parseUnits('48 x 40 x 45, 450, 2\n\n# a note\n48×40×60; 1200')).toEqual([{ l: 48, w: 40, h: 45, weight: 450, count: 2 }, { l: 48, w: 40, h: 60, weight: 1200, count: 1 }]);
    expect(() => parseUnits('48 x 40 x 45, 1,200')).toThrow(/Write 1200, not 1,200/); // not read as weight 1, count 200
    expect(parseUnits('48 x 40 x 45, 1, 200')[0]).toMatchObject({ weight: 1, count: 200 });
    expect(() => parseUnits('48 x 40, 450')).toThrow(/Line 1/);
    expect(() => parseUnits('48 x 40 x 45')).toThrow(/Line 1/);
    expect(() => parseUnits('48 x 40 x 0, 450')).toThrow(/above zero/);
    expect(() => parseUnits('48 x 40 x 45, 450, 1.5')).toThrow(/whole number/);
    expect(() => parseUnits('48 x 40 x 45, -5')).toThrow(/Line 1/);
  });
  it('labels the result an estimate and says the NMFC item governs', async () => {
    const o = await run('freight-class-density', { date: '2026-12-20' });
    expect(kv(o)[0]).toMatchObject({ label: 'Density-based class estimate', value: 'Class 100' });
    expect(kv(o)[0].hint).toMatch(/not the shipment's NMFC class/);
    expect(kv(o).find((r) => r.label === 'Density')!.value).toBe('9 lb/ft³');
    expect(val(o, 'Scale position')).toBe('Sub 6: 8 but less than 10 lb/ft³');
    expect(val(o, 'Next breakpoint')).toBe('10 lb/ft³ (Class 92.5)');
    expect(row(o, 'Next breakpoint')!.hint).toMatch(/50 lb more at this size, or 5 ft³ \(10%\) less space/);
    expect(row(o, 'The NMFC item governs')!.hint).toMatch(/Handling, stowability, liability/);
    expect(row(o, 'The NMFC item governs')!.hint).toMatch(/does not replace an NMFC item lookup/);
    expect(val(o, 'Measure the finished handling unit')).toBe('Pallet, packaging and projections included');
    expect(val(o, 'Scale used')).toBe('13-sub density scale (Docket 2025-1), in force from 19 July 2025');
    expect(row(o, 'Source')!.hint).toMatch(/help\.nmfta\.org/);
    expect(o.kind === 'multi' && o.parts.map((p) => p.title)).toEqual(['Estimate', 'Handling units', 'Scale']);
  });
  it('works in metric and with several handling units', async () => {
    // 121.92 × 101.6 × 91.44 cm is 48 × 40 × 36 in; 181.436948 kg is 400 lb: exactly 10 lb/ft³.
    const metric = await run('freight-class-density', { len: 'cm', wt: 'kg', units: '121.92 x 101.6 x 91.44, 181.436948', date: '2026-12-20' });
    expect(kv(metric)[0].value).toBe('Class 92.5');
    const mixed = await run('freight-class-density', { units: '48 x 40 x 45, 450, 2\n48 x 40 x 20, 900', date: '2026-12-20' });
    expect(kv(mixed)[0].value).toBe('Classes 55, 100 by handling unit');
    expect(val(mixed, 'Shipment')).toMatch(/^3 handling units, 1,800 lb/);
    expect(val(mixed, 'On total weight and total cube')).toBe('Class 85'); // 1,800 lb ÷ 122.22 ft³ = 14.7
    const old = await run('freight-class-density', { units: '12 x 12 x 12, 40', date: '2025-07-18' });
    expect(kv(old)[0].value).toBe('Class 60');
    expect(val(old, 'Scale used')).toBe('11-sub density scale, before 19 July 2025');
    expect(kv(await run('freight-class-density', { units: '12 x 12 x 12, 40', date: '2025-07-19' }))[0].value).toBe('Class 55');
    await expect(run('freight-class-density', { units: '' })).rejects.toThrow();
  });
});

describe('EU packaging empty space', () => {
  it('holds the 50% maximum with its article and dates', () => {
    expect(PPWR_EMPTY_SPACE).toMatchObject({ max: 0.5, appliesFrom: '2030-01-01', methodDue: '2028-02-12' });
    expect(PPWR_EMPTY_SPACE.article).toBe('Regulation (EU) 2025/40, Article 24(1) and (3)');
    expect(PPWR_EMPTY_SPACE.source.url).toBe('https://eur-lex.europa.eu/eli/reg/2025/40/oj');
  });
  it('works out the ratio and passes at exactly 50%', () => {
    expect(emptySpace(24000, 6000)).toMatchObject({ empty: 18000, ratio: 0.75, within: false, maxPackagingVolume: 12000 });
    expect(emptySpace(1000, 500)).toMatchObject({ ratio: 0.5, within: true });
    expect(emptySpace(1000, 499.9).within).toBe(false);
    expect(emptySpace(1000, 500.1).within).toBe(true);
    expect(emptySpace(1000, 1000)).toMatchObject({ ratio: 0, within: true });
    expect(emptySpace(1000, 0)).toMatchObject({ ratio: 1, within: false });
    expect(() => emptySpace(1000, 1001)).toThrow(/larger than the packaging/);
    expect(() => emptySpace(0, 0)).toThrow(/above zero/);
  });
  it('reads the list of sales packaging', () => {
    expect(parseContents('20 x 15 x 10, 2\n10 x 10 x 10\n5 x 5 x 4 x 3')).toMatchObject({ volume: 6000 + 1000 + 300, items: 6 });
    expect(() => parseContents('20 x 15, 2')).toThrow(/Line 1/);
    expect(() => parseContents('20 x 15 x 10, 0')).toThrow(/whole number/);
    expect(() => parseContents('20 x 15 x 0')).toThrow(/above zero/);
  });
  it('shows the ratio, pass or fail, the article and the date it applies from', async () => {
    const o = await run('packaging-empty-space');
    expect(kv(o)[0]).toMatchObject({ label: 'Empty space ratio', value: '75%' });
    expect(val(o, 'Against the 50% maximum')).toBe('Fail');
    expect(row(o, 'Against the 50% maximum')!.hint).toMatch(/Regulation \(EU\) 2025\/40, Article 24\(1\) and \(3\)\. Applies from 1 January 2030, or 3 years after/);
    expect(val(o, 'Packaging volume')).toBe('24 L');
    expect(val(o, 'Sales packaging inside')).toBe('6 L');
    expect(val(o, 'Void fill')).toBe('Counted as empty space');
    expect(val(o, 'To reach 50%')).toBe('Packaging of 12 L or less');
    expect(row(o, 'To reach 50%')!.hint).toMatch(/a height of 10 cm or less/);
    expect(val(o, 'Applies from')).toBe('1 January 2030 at the earliest');
    expect(val(o, 'Calculation aid, not legal advice')).toMatch(/implementing act/);
    expect(row(o, 'Source')!.hint).toMatch(/eur-lex\.europa\.eu/);
  });
  it('passes a well-filled box, in inches too, and validates its input', async () => {
    const o = await run('packaging-empty-space', { l: 30, w: 20, h: 12, contents: '20 x 15 x 10, 2' });
    expect(kv(o)[0].value).toBe('16.7%');
    expect(val(o, 'Against the 50% maximum')).toBe('Pass');
    expect(val(o, 'Head room')).toBe('33.3 points under the maximum');
    const inches = await run('packaging-empty-space', { len: 'in', l: 10, w: 10, h: 10, contents: '10 x 10 x 5' });
    expect(kv(inches)[0].value).toBe('50%');
    expect(val(inches, 'Against the 50% maximum')).toBe('Pass');
    expect(val(inches, 'Packaging volume')).toBe('16.39 L');
    await expect(run('packaging-empty-space', { contents: '50 x 40 x 30' })).rejects.toThrow(/larger than the packaging/);
    await expect(run('packaging-empty-space', { h: 0 })).rejects.toThrow(/above zero/);
    await expect(run('packaging-empty-space', { contents: '' })).rejects.toThrow();
  });
});

describe('search', () => {
  it('finds the logistics tools by the words people use', () => {
    const ids = (q: string) => searchEntries(q, 8).map((e) => e.slug);
    for (const q of ['dim weight', 'volumetric', 'AHS', 'additional handling']) expect(ids(q), q).toContain('volumetric-weight');
    for (const q of ['NMFC', 'freight class']) expect(ids(q), q).toContain('freight-class-density');
    for (const q of ['PPWR', 'empty space ratio']) expect(ids(q), q).toContain('packaging-empty-space');
  });
});
