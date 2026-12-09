/**
 * Property rules by region: stamp duty and transfer tax bands, and the lender rules of thumb the home-loan
 * affordability calculator starts from.
 *
 * Checked on 9 December 2026. Transfer taxes are law and are listed only where the official page was read:
 * England and Northern Ireland (SDLT, GOV.UK), Delhi (Revenue Department), New South Wales (Revenue NSW) and
 * Victoria (State Revenue Office). Affordability limits are lender practice, not law: each is labelled with
 * where it comes from, and every limit stays editable in the calculator.
 *
 * Left out because no official rate table could be read: Maharashtra, Karnataka, Tamil Nadu and the other
 * Indian states (secondary sites disagree on metro cess and local body tax), Scotland (LBTT) and Wales (LTT),
 * Queensland, Western Australia, South Australia, and US state and county transfer taxes.
 */
import type { Source } from './index';

export const PROPERTY_AS_OF = '2026-12-09';

/** A slice of the price taxed at one rate: from `from` (exclusive) up to `to` (inclusive). */
export interface Band { from: number; to: number; rate: number }

/** Tax on `price` by slices: each band's rate applies only to the part of the price inside it. */
export function sliced(price: number, bands: Band[]): { tax: number; rows: { band: Band; taxed: number; tax: number }[] } {
  const rows = bands.map((band) => {
    const taxed = Math.max(0, Math.min(price, band.to) - band.from);
    return { band, taxed, tax: (taxed * band.rate) / 100 };
  }).filter((r) => r.taxed > 0);
  return { tax: rows.reduce((s, r) => s + r.tax, 0), rows };
}

// ---- England and Northern Ireland: Stamp Duty Land Tax (residential) -------------------------------------
export const SDLT_SOURCES: Source[] = [
  { label: 'GOV.UK: Stamp Duty Land Tax, residential property rates', url: 'https://www.gov.uk/stamp-duty-land-tax/residential-property-rates', checked: 'official',
    note: 'Rates for completions from 1 April 2025. Scotland (LBTT) and Wales (LTT) have their own taxes and are not covered' },
];
export const SDLT_STANDARD: Band[] = [
  { from: 0, to: 125_000, rate: 0 }, { from: 125_000, to: 250_000, rate: 2 }, { from: 250_000, to: 925_000, rate: 5 },
  { from: 925_000, to: 1_500_000, rate: 10 }, { from: 1_500_000, to: Infinity, rate: 12 },
];
/** First-time buyer relief: only when the price is £500,000 or less. */
export const SDLT_FIRST_TIME: Band[] = [{ from: 0, to: 300_000, rate: 0 }, { from: 300_000, to: 500_000, rate: 5 }];
export const SDLT_FTB_LIMIT = 500_000;
/** Higher rates for additional dwellings: 5 points on every band. Not charged below £40,000. */
export const SDLT_ADDITIONAL = 5;
export const SDLT_ADDITIONAL_MIN = 40_000;
/** Non-UK resident surcharge: 2 points on every band. */
export const SDLT_NON_RESIDENT = 2;

export type SdltBuyer = 'standard' | 'first-time' | 'additional';
export function sdlt(price: number, buyer: SdltBuyer, nonResident = false) {
  const ftb = buyer === 'first-time' && price <= SDLT_FTB_LIMIT;
  const surcharge = (buyer === 'additional' && price >= SDLT_ADDITIONAL_MIN ? SDLT_ADDITIONAL : 0) + (nonResident ? SDLT_NON_RESIDENT : 0);
  const bands = (ftb ? SDLT_FIRST_TIME : SDLT_STANDARD).map((b) => ({ ...b, rate: b.rate + surcharge }));
  return { ...sliced(price, bands), firstTimeRelief: ftb, reliefLost: buyer === 'first-time' && !ftb, surcharge };
}

// ---- India: Delhi -------------------------------------------------------------------------------------------
export const DELHI_SOURCES: Source[] = [
  { label: 'Revenue Department, Government of NCT of Delhi: registration of property', url: 'https://revenue.delhi.gov.in/revenue/important-information-regarding-registration-property', checked: 'official',
    note: 'Sale, conveyance or gift deed: 6% for a man, 4% for a woman, on the consideration or the circle rate, whichever is higher. Registration fee 1% plus a ₹100 pasting fee. The page gives no joint-ownership rate' },
];
export const DELHI_DUTY = { male: 6, female: 4 } as const;
export const DELHI_REGISTRATION = 1;
export const DELHI_PASTING_FEE = 100;
export function delhiDuty(price: number, circleValue: number, buyer: 'male' | 'female') {
  const base = Math.max(price, circleValue);
  const duty = (base * DELHI_DUTY[buyer]) / 100;
  const registration = (base * DELHI_REGISTRATION) / 100 + DELHI_PASTING_FEE;
  return { base, rate: DELHI_DUTY[buyer], duty, registration, total: duty + registration };
}

// ---- Australia: New South Wales and Victoria ---------------------------------------------------------------
/** Duty = base + rate% of the value above `over`, in the band that holds the value. */
export interface StepBand { upTo: number; base: number; rate: number; over: number; /** Rate applies to the whole value (Victoria $960,001 to $2m). */ whole?: boolean }
export function stepped(value: number, bands: StepBand[]): { duty: number; band: StepBand } {
  const band = bands.find((b) => value <= b.upTo) ?? bands[bands.length - 1];
  const duty = band.whole ? (value * band.rate) / 100 : band.base + ((value - band.over) * band.rate) / 100;
  return { duty: Math.max(0, duty), band };
}

export const NSW_SOURCES: Source[] = [
  { label: 'Revenue NSW: current thresholds and rates (transfer duty)', url: 'https://www.revenue.nsw.gov.au/_resources/duties-links/current-thresholds-and-rates', checked: 'official',
    note: '2026-27 financial year, set by the contract date. First home buyer exemptions and the foreign purchaser surcharge are not applied' },
];
export const NSW_BANDS: StepBand[] = [
  { upTo: 18_000, base: 0, rate: 1.25, over: 0 },
  { upTo: 38_000, base: 225, rate: 1.5, over: 18_000 },
  { upTo: 103_000, base: 525, rate: 1.75, over: 38_000 },
  { upTo: 387_000, base: 1_662, rate: 3.5, over: 103_000 },
  { upTo: 1_290_000, base: 11_602, rate: 4.5, over: 387_000 },
  { upTo: Infinity, base: 52_237, rate: 5.5, over: 1_290_000 },
];
/** Premium property duty, residential land only. */
export const NSW_PREMIUM: StepBand = { upTo: Infinity, base: 194_137, rate: 7, over: 3_870_000 };
export const NSW_MIN_DUTY = 20;
export function nswDuty(value: number, residential = true) {
  const r = residential && value > NSW_PREMIUM.over ? { duty: NSW_PREMIUM.base + ((value - NSW_PREMIUM.over) * NSW_PREMIUM.rate) / 100, band: NSW_PREMIUM } : stepped(value, NSW_BANDS);
  return { ...r, duty: value > 0 ? Math.max(NSW_MIN_DUTY, r.duty) : 0 };
}

export const VIC_SOURCES: Source[] = [
  { label: 'State Revenue Office Victoria: general land transfer duty, current rates', url: 'https://www.sro.vic.gov.au/rates-taxes-duties-and-levies/general-land-transfer-duty-property-current-rates', checked: 'official',
    note: 'Contracts from 1 July 2021' },
  { label: 'State Revenue Office Victoria: principal place of residence rates', url: 'https://www.sro.vic.gov.au/rates-taxes-duties-and-levies/principal-place-residence-current-rates', checked: 'official',
    note: 'The concession applies up to $550,000. First home buyer exemptions and the foreign purchaser additional duty are not applied' },
];
export const VIC_GENERAL: StepBand[] = [
  { upTo: 25_000, base: 0, rate: 1.4, over: 0 },
  { upTo: 130_000, base: 350, rate: 2.4, over: 25_000 },
  { upTo: 960_000, base: 2_870, rate: 6, over: 130_000 },
  { upTo: 2_000_000, base: 0, rate: 5.5, over: 0, whole: true },
  { upTo: Infinity, base: 110_000, rate: 6.5, over: 2_000_000 },
];
export const VIC_PPR: StepBand[] = [
  { upTo: 25_000, base: 0, rate: 1.4, over: 0 },
  { upTo: 130_000, base: 350, rate: 2.4, over: 25_000 },
  { upTo: 440_000, base: 2_870, rate: 5, over: 130_000 },
  { upTo: 550_000, base: 18_370, rate: 6, over: 440_000 },
];
export const VIC_PPR_LIMIT = 550_000;
export function vicDuty(value: number, ppr = false) {
  const concession = ppr && value <= VIC_PPR_LIMIT;
  return { ...stepped(value, concession ? VIC_PPR : VIC_GENERAL), concession };
}

export const STAMP_REGIONS = ['GB', 'IN', 'AU'];

// ---- Home-loan affordability: typical lender rules ---------------------------------------------------------
export type AffordRule = 'dti' | 'multiple' | 'foir';
export interface AffordPreset {
  code: string;
  rule: AffordRule;
  /** What the limits are called there. */
  terms: string;
  /** Housing-cost share of gross income (front-end), percent. */
  front?: number;
  /** All-debt share of gross income (back-end), percent. */
  back?: number;
  /** Loan as a multiple of yearly gross income. */
  multiple?: number;
  /** Share of net monthly income all EMIs may take, percent. */
  foir?: number;
  /** Points added to the interest rate to test affordability (stress test). */
  buffer?: number;
  /** Floor for the tested rate, percent. */
  floor?: number;
  /** Highest loan-to-value by loan size: [loan up to, max LTV %]. */
  ltv?: [number, number][];
  sources: Source[];
  notes: string[];
}

export const AFFORD_PRESETS: Record<string, AffordPreset> = {
  US: { code: 'US', rule: 'dti', terms: 'Front-end and back-end debt-to-income (DTI) ratios', front: 28, back: 36,
    sources: [{ label: 'Consumer Financial Protection Bureau: what is a debt-to-income ratio', url: 'https://www.consumerfinance.gov/ask-cfpb/what-is-a-debt-to-income-ratio-en-1791/', checked: 'secondary',
      note: '28% of gross income for housing and 36% for all debts is a common lender rule of thumb. Lenders approve higher ratios (often up to 43% to 50% back-end) depending on the loan program' }],
    notes: ['28/36 is a rule of thumb used by many US lenders, not a legal limit.'] },
  CA: { code: 'CA', rule: 'dti', terms: 'Gross debt service (GDS) and total debt service (TDS)', front: 39, back: 44, buffer: 2, floor: 5.25,
    sources: [
      { label: 'CMHC: calculating GDS and TDS', url: 'https://www.cmhc-schl.gc.ca/en/professionals/project-funding-and-mortgage-financing/mortgage-loan-insurance/calculating-gds-tds', checked: 'official',
        note: 'Limits of 39% GDS and 44% TDS for insured homeowner loans. Housing costs include principal, interest, property tax and heating (and half of condo fees)' },
      { label: 'OSFI: minimum qualifying rate for uninsured mortgages', url: 'https://www.osfi-bsif.gc.ca/en/supervision/financial-institutions/banks/minimum-qualifying-rate-uninsured-mortgages', checked: 'official',
        note: 'Borrowers are tested at the higher of the contract rate plus 2 points or 5.25%' },
    ],
    notes: ['The payment is tested at the qualifying (stress-test) rate, not the rate you will pay.'] },
  GB: { code: 'GB', rule: 'multiple', terms: 'Loan-to-income multiple', multiple: 4.5,
    sources: [{ label: 'Bank of England, Financial Policy Committee: loan-to-income flow limit', url: 'https://www.bankofengland.co.uk/financial-stability', checked: 'secondary',
      note: 'Lenders may make at most 15% of new mortgages at 4.5 times income or more, so 4 to 4.5 times household income is the usual ceiling. Lenders also run their own affordability test on spending' }],
    notes: ['An income multiple is a lender\'s first check. Each lender then runs its own affordability assessment on your spending.'] },
  AU: { code: 'AU', rule: 'dti', terms: 'Repayments as a share of gross income, at the assessed rate', front: 30, back: 40, buffer: 3,
    sources: [{ label: 'APRA: letter to ADIs on the serviceability buffer (October 2021), kept at 3 points in later updates', url: 'https://www.apra.gov.au/sites/default/files/2021-10/Letter%20to%20ADIs_Strengthening%20residential%20mortgage%20lending%20assessment.pdf', checked: 'secondary',
      note: 'Banks assess a loan at the contract rate plus at least 3 points. The 30% of gross income figure is the common "mortgage stress" rule of thumb, not an APRA limit' }],
    notes: ['Australian banks assess living expenses (HEM) as well; this is a simpler income-share test.'] },
  IN: { code: 'IN', rule: 'foir', terms: 'Fixed obligations to income ratio (FOIR)', foir: 50,
    ltv: [[3_000_000, 90], [7_500_000, 80], [Infinity, 75]],
    sources: [
      { label: 'RBI Master Circular, Housing Finance (1 April 2025): loan-to-value limits', url: 'https://www.rbi.org.in/Scripts/BS_ViewMasCirculardetails.aspx?id=12824', checked: 'official',
        note: 'Loans up to ₹30 lakh: 90%; above ₹30 lakh to ₹75 lakh: 80%; above ₹75 lakh: 75% of the property value' },
    ],
    notes: ['FOIR is each bank\'s own policy, not an RBI rule: banks commonly let all EMIs take 40% to 60% of net monthly income, more for higher incomes. 50% is a middle value.'] },
};
export const AFFORD_REGIONS = Object.keys(AFFORD_PRESETS);
