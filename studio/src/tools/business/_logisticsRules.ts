// Dated rule tables for the logistics calculators (parcel billable weight, freight class estimate, EU
// packaging empty space). Loaded with _logisticsRun on first use, so the tool list stays small.
//
// Every value carries the date it applies from and the carrier's or regulator's own document it comes
// from. A change is a new version with its own date: nothing is edited in place, so a quote for an
// older ship date still gives the result it gave then. `checked` says how the value was read:
//   'document'  the text of the document itself was read
//   'excerpt'   the carrier's own page, as quoted by a search index (ups.com and fedex.com refuse
//               automated reading); check the linked guide before relying on it
//   'press'     trade press only
// A version whose value or date could not be read on the carrier's own page has status 'reported': it is
// shown next to the result and never applied to it.
// Rules last reviewed 2026-12-20. Devvy is not affiliated with UPS, FedEx, NMFTA or the European Union.

export interface Source { title: string; url: string; checked: 'document' | 'excerpt' | 'press'; note?: string }
export interface Dated {
  /** ISO date the version applies from. '' = the version before the first dated one. */
  effective: string;
  status: 'confirmed' | 'reported';
  sources: Source[];
  note?: string;
}

/** The version in force on `date` (the latest confirmed one that has started), reported versions that
 *  would also have started, and the next change after `date`. Before the first version the earliest
 *  one is returned with `before` set. */
export function pickVersion<T extends Dated>(versions: readonly T[], date: string): { rule: T; before: boolean; reported: T[]; next?: T } {
  const sorted = [...versions].sort((a, b) => a.effective.localeCompare(b.effective));
  const confirmed = sorted.filter((v) => v.status === 'confirmed');
  if (!confirmed.length) throw new Error('No confirmed rule version is held.');
  const started = confirmed.filter((v) => v.effective <= date);
  const rule = started[started.length - 1] ?? confirmed[0];
  return {
    rule, before: !started.length,
    reported: sorted.filter((v) => v.status === 'reported' && v.effective <= date && v.effective > rule.effective),
    next: sorted.find((v) => v.effective > date && v.effective > rule.effective),
  };
}

// ---- Parcel carriers (U.S. domestic package services) ----------------------------------------------------------
export type Measure = 'longest' | 'second' | 'lengthGirth' | 'cubic' | 'weight';
export interface Trigger {
  measure: Measure;
  /** Tripped when the measured value is greater than this (inches, cubic inches or pounds). */
  over: number;
  /** A size trigger: brings the minimum billable weight. Weight triggers do not. */
  dimension: boolean;
  source: Source;
}
export interface Charge {
  name: string;
  triggers: Trigger[];
  /** Pounds, for packages that trip a size trigger. null = not held: see `minNote`. */
  minBillable: number | null;
  minSource?: Source;
  minNote?: string;
}
export interface ParcelRules extends Dated {
  carrier: 'ups' | 'fedex';
  /** Cubic inches per pound. */
  divisor: number;
  /** How each measured side becomes whole inches. */
  rounding: 'up' | 'nearest';
  roundingSource: Source;
  handling: Charge;
  large: Charge;
  /** The carrier's guide says the handling charge is not assessed when the large-package one applies. */
  largeReplacesHandling: boolean;
}

const UPS_2025: Source = { title: 'UPS 2025 Rate & Service Guide, U.S. 48, Alaska & Hawaii, Daily Rates (updated 31 March 2025)', url: 'https://www.ups.com/assets/resources/webcontent/en_US/daily_rates.pdf', checked: 'document' };
const UPS_2025_CHARGES: Source = { title: 'UPS Revised Rates for Value-Added Services and Other Charges, effective 23 December 2024', url: 'https://filexfer.ups.com/assets/resources/webcontent/en_US/Accessorial_Preview.pdf', checked: 'document', note: 'Lists the 40 lb minimum as effective 21 October 2024.' };
const UPS_2026: Source = { title: 'UPS 2026 Rate and Service Guide, U.S. 48, Alaska & Hawaii, Daily Rates (updated 7 September 2026)', url: 'https://assets.ups.com/adobe/assets/urn:aaid:aem:356d938a-4f0a-4c71-b50e-bdd890f50b47/original/as/daily-rates-us-en.pdf', checked: 'excerpt' };
const UPS_2026_SB: Source = { title: 'UPS 2026 Rate Guide, Small Business Rates (updated 26 January 2026)', url: 'https://assets.ups.com/adobe/assets/urn:aaid:aem:bbf2553c-15e5-4b2d-abcd-b7445b13daa0/original/as/small-business-rate-guide-us-en.pdf', checked: 'excerpt' };
const UPS_2027: Source = { title: 'UPS Shipping Zones and Rates: 2027 UPS Daily Rates Information', url: 'https://www.ups.com/us/en/support/shipping-support/shipping-costs-rates', checked: 'excerpt', note: 'The page states the change from 40 lb to 50 lb. The date, 21 December 2026, is from trade press reports of the UPS notice and was not read on ups.com.' };
const FEDEX_2026: Source = { title: 'FedEx Service Guide, effective 5 January 2026 (updated 11 September 2026)', url: 'https://www.fedex.com/content/dam/fedex/us-united-states/services/Service_Guide_2026.pdf', checked: 'excerpt' };
const FEDEX_CHANGES: Source = { title: 'FedEx Shipping Rate Changes', url: 'https://www.fedex.com/en-us/shipping/rate-changes.html', checked: 'excerpt' };

const t = (measure: Measure, over: number, source: Source, dimension = measure !== 'weight'): Trigger => ({ measure, over, dimension, source });

const UPS_HANDLING_2025: Trigger[] = [t('weight', 50, UPS_2025), t('lengthGirth', 105, UPS_2025), t('longest', 48, UPS_2025), t('second', 30, UPS_2025)];
const UPS_HANDLING_2026: Trigger[] = [...UPS_HANDLING_2025, t('cubic', 10368, UPS_2026)];
const UPS_LARGE_2025: Trigger[] = [t('lengthGirth', 130, UPS_2025), t('longest', 96, UPS_2025)];
const UPS_LARGE_2026: Trigger[] = [...UPS_LARGE_2025, t('weight', 110, UPS_2026), t('cubic', 17280, UPS_2026)];
const UPS_EXCEPT = 'UPS Ground with Freight Pricing packages are excepted.';

const ups = (v: Pick<ParcelRules, 'effective' | 'status' | 'sources' | 'note' | 'rounding' | 'roundingSource'> & { handling: Trigger[]; large: Trigger[]; min: number; minSource: Source }): ParcelRules => ({
  carrier: 'ups', divisor: 139, largeReplacesHandling: true,
  effective: v.effective, status: v.status, sources: v.sources, note: v.note, rounding: v.rounding, roundingSource: v.roundingSource,
  handling: { name: 'Additional Handling', triggers: v.handling, minBillable: v.min, minSource: v.minSource, minNote: UPS_EXCEPT },
  large: { name: 'Large Package Surcharge', triggers: v.large, minBillable: 90, minSource: UPS_2025, minNote: UPS_EXCEPT },
});

export const PARCEL_RULES: Record<'ups' | 'fedex', ParcelRules[]> = {
  ups: [
    ups({ effective: '2024-12-23', status: 'confirmed', sources: [UPS_2025, UPS_2025_CHARGES], rounding: 'nearest', roundingSource: UPS_2025,
      handling: UPS_HANDLING_2025, large: UPS_LARGE_2025, min: 40, minSource: UPS_2025,
      note: 'The 2025 guide: each side rounded to the nearest whole inch, no cubic size trigger.' }),
    ups({ effective: '2026-01-26', status: 'confirmed', sources: [UPS_2026, UPS_2026_SB], rounding: 'up', roundingSource: UPS_2026,
      handling: UPS_HANDLING_2026, large: UPS_LARGE_2026, min: 40, minSource: UPS_2026,
      note: 'First seen in UPS guides dated 26 January 2026 (cubic size) and 7 September 2026 (rounding up, Large Package weight and cubic size). The day each rule began was not found, so a ship date between 23 December 2024 and 25 January 2026 may have been under these rules already.' }),
    ups({ effective: '2026-12-21', status: 'reported', sources: [UPS_2027], rounding: 'up', roundingSource: UPS_2026,
      handling: UPS_HANDLING_2026, large: UPS_LARGE_2026, min: 50, minSource: UPS_2027,
      note: 'Minimum billable weight for Additional Handling by size rises from 40 lb to 50 lb.' }),
  ],
  fedex: [40, 50].map((min, i): ParcelRules => ({
    carrier: 'fedex', divisor: 139, rounding: 'up', roundingSource: FEDEX_2026, largeReplacesHandling: false, status: 'confirmed',
    effective: i ? '2027-01-18' : '2026-01-12',
    sources: i ? [FEDEX_CHANGES, FEDEX_2026] : [FEDEX_2026, FEDEX_CHANGES],
    note: i ? 'Additional Handling Surcharge (Dimension) minimum billable weight rises from 40 lb to 50 lb.'
      : 'The cubic volume trigger applies from 12 January 2026; no earlier FedEx version is held.',
    handling: { name: 'Additional Handling Surcharge', minBillable: min, minSource: i ? FEDEX_CHANGES : FEDEX_2026,
      triggers: [t('weight', 50, FEDEX_2026), t('longest', 48, FEDEX_2026), t('second', 30, FEDEX_2026), t('lengthGirth', 105, FEDEX_2026), t('cubic', 10368, FEDEX_2026)] },
    large: { name: 'Oversize Charge', minBillable: null, minNote: 'The minimum billable weight for Oversize packages, and the Oversize cubic volume and weight triggers, could not be read for U.S. services and are not held: see the FedEx Service Guide.',
      triggers: [t('longest', 96, FEDEX_2026), t('lengthGirth', 130, FEDEX_2026)] },
  })),
};

// ---- LTL freight: the density scale ---------------------------------------------------------------------------
export interface DensityScale extends Dated {
  name: string;
  /** `min` is the lowest density (pounds per cubic foot) of the sub: it runs up to, not including, the next one's. */
  subs: { sub: number; min: number; cls: number }[];
}
const NMFTA_SCALE: Source = { title: 'NMFTA help centre: ClassIT+ API Methods, ArticleById (FCDC 13-Sub Full Scale Density)', url: 'https://help.nmfta.org/hc/en-us/articles/34251115623963-ClassIT-API-Methods-ArticleById', checked: 'document' };
const NMFTA_DATE: Source = { title: 'NMFTA help centre: Early Access to Data Updates Using the ClassIT+ API (Docket 2025-1 effective 19 July 2025)', url: 'https://help.nmfta.org/hc/en-us/articles/36043462948891-Early-Access-to-Data-Updates-Using-the-ClassIT-API', checked: 'document' };
const NMFTA_CHANGE: Source = { title: 'NMFTA help centre: density and class breaks for the new 13 sub-structure', url: 'https://help.nmfta.org/hc/en-us/articles/38932132157979-NMFC-Changes-FAQ-Can-you-share-with-us-the-density-and-class-breaks-for-the-new-13-sub-structure', checked: 'document' };
export const NMFTA_DENSITY: Source = { title: 'NMFTA help centre: Calculating Density Best Practices', url: 'https://help.nmfta.org/hc/en-us/articles/38932065434011-Classification-FAQ-Calculating-Density-Best-Practices', checked: 'document' };

const SUBS_1_TO_10: [number, number][] = [[0, 400], [1, 300], [2, 250], [4, 175], [6, 125], [8, 100], [10, 92.5], [12, 85], [15, 70], [22.5, 65]];
const subs = (rows: [number, number][]) => rows.map(([min, cls], i) => ({ sub: i + 1, min, cls }));
export const DENSITY_SCALES: DensityScale[] = [
  { effective: '', status: 'confirmed', name: '11-sub density scale', sources: [NMFTA_CHANGE],
    note: 'As NMFTA describes the scale before the change: subs 1 to 10 as now, sub 11 at 30 pcf or greater, class 60. Its start date is not held.',
    subs: subs([...SUBS_1_TO_10, [30, 60]]) },
  { effective: '2025-07-19', status: 'confirmed', name: '13-sub density scale (Docket 2025-1)', sources: [NMFTA_SCALE, NMFTA_DATE],
    subs: subs([...SUBS_1_TO_10, [30, 60], [35, 55], [50, 50]]) },
];

// ---- EU packaging: empty space ratio --------------------------------------------------------------------------
export const PPWR_EMPTY_SPACE = {
  /** Maximum empty space ratio. */
  max: 0.5,
  article: 'Regulation (EU) 2025/40, Article 24(1) and (3)',
  /** Article 24(1). */
  appliesFrom: '2030-01-01',
  appliesText: '1 January 2030, or 3 years after the implementing act on the calculation method enters into force, whichever is the latest (Article 24(1))',
  /** Article 24(2). */
  methodDue: '2028-02-12',
  source: { title: 'Regulation (EU) 2025/40 on packaging and packaging waste, OJ L, 2025/40, 22.1.2025', url: 'https://eur-lex.europa.eu/eli/reg/2025/40/oj', checked: 'document' } as Source,
};
