/**
 * India: income tax, provident fund, ESI, professional tax, gratuity, HRA and TDS, in one dated file.
 *
 * Checked on 9 December 2026 for tax year (financial year) 2026-27. Every block names its source and how it
 * was checked (official site, secondary source, or not verified). Re-check after each Union Budget
 * (1 February), each EPFO/ESIC wage-ceiling notification and each state's Finance Act.
 */
import type { Source } from './index';

export const INDIA_AS_OF = '2026-12-09';

// ---- Income tax on salary --------------------------------------------------------------------------------
// FY 2026-27 (tax year 2026-27 under the Income-tax Act, 2025), resident individual under 60. Budget 2026
// (1 February 2026) left the slabs, standard deduction, rebate and cess of FY 2025-26 unchanged. The slabs and
// rebates below match incometax.gov.in's page for AY 2026-27 (FY 2025-26); the standard deductions match the
// CBDT's ITR validation rules for AY 2026-27.
export const INDIA_TAX = {
  year: 'FY 2026-27',
  cess: 0.04,
  new: { standardDeduction: 75000, rebateLimit: 1200000, slabs: [[400000, 0], [800000, 0.05], [1200000, 0.10], [1600000, 0.15], [2000000, 0.20], [2400000, 0.25], [Infinity, 0.30]] as [number, number][],
    surcharge: [[5000000, 0], [10000000, 0.10], [20000000, 0.15], [Infinity, 0.25]] as [number, number][] },
  old: { standardDeduction: 50000, rebateLimit: 500000, slabs: [[250000, 0], [500000, 0.05], [1000000, 0.20], [Infinity, 0.30]] as [number, number][],
    surcharge: [[5000000, 0], [10000000, 0.10], [20000000, 0.15], [50000000, 0.25], [Infinity, 0.37]] as [number, number][] },
};
export const INCOME_TAX_SOURCES: Source[] = [
  { label: 'Income Tax Department: tax slabs for AY 2026-27 (new and old regime, 87A rebate, 4% cess)', url: 'https://www.incometax.gov.in/iec/foportal/help/individual/return-applicable-1', checked: 'official',
    note: 'Budget 2026 kept these for FY 2026-27 (reported by Business Today and Bajaj Finserv; not on an official page we could open)' },
  { label: 'CBDT ITR-2 validation rules AY 2026-27: standard deduction 75,000 (new) and 50,000 (old)', url: 'https://www.incometax.gov.in/iec/foportal/sites/default/files/2026-05/CBDT__e-Filing_ITR%202_Validation%20Rules_AY%202026-27_V1.0.pdf', checked: 'official' },
];

function slabTax(income: number, slabs: [number, number][]): number {
  let tax = 0, floor = 0;
  for (const [top, rate] of slabs) {
    if (income <= floor) break;
    tax += (Math.min(income, top) - floor) * rate;
    floor = top;
  }
  return tax;
}

export interface IndiaTax { taxable: number; standardDeduction: number; slab: number; rebate: number; surcharge: number; cess: number; total: number }
/**
 * Income tax on a yearly salary in India. `deductions` are the old-regime deductions and exemptions
 * (80C, 80D, HRA, home-loan interest and so on) beyond the standard deduction; the new regime ignores them.
 * `newRegimeDeductions` are the few the new regime allows (the employer's NPS contribution).
 * Includes the section 87A rebate with marginal relief just above the new-regime limit, surcharge with
 * marginal relief at each threshold, and 4 % health and education cess.
 */
export function indiaTax(gross: number, regime: 'new' | 'old', deductions = 0, newRegimeDeductions = 0): IndiaTax {
  const r = INDIA_TAX[regime];
  const standardDeduction = Math.min(r.standardDeduction, gross);
  const taxable = Math.max(0, gross - standardDeduction - (regime === 'old' ? deductions : newRegimeDeductions));
  const slab = slabTax(taxable, r.slabs);
  let afterRebate = slab;
  if (taxable <= r.rebateLimit) afterRebate = 0;
  // New regime: just above the limit, the tax cannot be more than the income above the limit.
  else if (regime === 'new') afterRebate = Math.min(slab, taxable - r.rebateLimit);
  const taxWithSurcharge = (income: number, base: number) => {
    let floor = 0;
    for (const [top, rate] of r.surcharge) {
      if (income <= top) {
        const plain = base * (1 + rate);
        if (!rate) return plain;
        // Marginal relief: tax plus surcharge cannot exceed the tax at the threshold (with its surcharge) plus the income above it.
        const prevRate = r.surcharge[r.surcharge.findIndex((x) => x[0] === floor)]?.[1] ?? 0;
        const atFloor: number = slabTax(floor, r.slabs) * (1 + prevRate);
        return Math.min(plain, atFloor + (income - floor));
      }
      floor = top;
    }
    return base;
  };
  const withSurcharge = taxWithSurcharge(taxable, afterRebate);
  const surcharge = withSurcharge - afterRebate;
  const cess = withSurcharge * INDIA_TAX.cess;
  return { taxable, standardDeduction, slab, rebate: slab - afterRebate, surcharge, cess, total: withSurcharge + cess };
}

// ---- Provident fund (EPF and EPS) -----------------------------------------------------------------------
export const PF = {
  employeeRate: 0.12,
  employerRate: 0.12,
  /** Of the employer's 12%, this much goes to the pension scheme (EPS), capped at `epsCeiling` wages. */
  epsRate: 0.0833,
  /** Monthly PF wage ceiling from 17 September 2026 (S.O. 5109(E)). */
  ceiling: 25000,
  /** The ceiling before 17 September 2026 (S.O. 2702(E) of 29 May 2026, and earlier notifications since 2014). */
  previousCeiling: 15000,
  ceilingFrom: '2026-09-17',
  /** Pension wages ceiling. Sources disagree on whether S.O. 5109(E) raised it: see the note below. */
  epsCeiling: 15000,
  /** EDLI (0.5%) and administration charges (0.5%), paid by the employer on PF wages. */
  edliRate: 0.005, adminRate: 0.005,
};
export const PF_SOURCES: Source[] = [
  { label: 'Ministry of Labour and Employment, S.O. 5109(E) of 17 September 2026: PF wage ceiling 25,000 a month', url: 'https://www.bdo.in/en-gb/insights/alerts-updates/alert-new-epf-ceiling-hiked', checked: 'secondary',
    note: 'epfindia.gov.in did not respond (HTTP 503) when checked; figures from BDO, TaxGuru and All India Radio reports of the gazette notification' },
  { label: 'EPS pension wage ceiling', url: 'https://taxguru.in/company-law/epf-wage-ceiling-rs-25-000-eps-rs-15-000-understanding-notifications.html', checked: 'unverified',
    note: 'TaxGuru reads G.S.R. 890(E) as keeping pension contributions on wages up to 15,000; BDO reads the 25,000 ceiling as applying to EPS too. The calculator keeps 8.33% of up to 15,000 in EPS and puts the rest of the employer\'s 12% in EPF; the total is the same either way' },
];

// ---- ESI -----------------------------------------------------------------------------------------------------
export const ESI = { employeeRate: 0.0075, employerRate: 0.0325, ceiling: 21000, ceilingDisabled: 25000, exemptDailyWage: 176 };
export const ESI_SOURCES: Source[] = [{ label: 'ESIC: contribution rates (0.75% employee, 3.25% employer from 1 July 2019; wages up to 21,000)', url: 'https://esic.gov.in/contribution', checked: 'official' }];

// ---- Professional tax ---------------------------------------------------------------------------------------
/** Monthly slabs: [upper limit of monthly gross, tax that month]. `feb` is a different amount charged in February. */
export interface PtState { name: string; slabs: [number, number][]; feb?: [number, number][]; /** Women's slabs, where they differ. */ women?: [number, number][]; womenFeb?: [number, number][]; half?: boolean; annual?: boolean; source: Source }
export const PROFESSIONAL_TAX: Record<string, PtState> = {
  MH: { name: 'Maharashtra', slabs: [[7500, 0], [10000, 175], [Infinity, 200]], feb: [[7500, 0], [10000, 175], [Infinity, 300]],
    women: [[25000, 0], [Infinity, 200]], womenFeb: [[25000, 0], [Infinity, 300]],
    source: { label: 'Maharashtra GST Department: rate schedule under the Professions Tax Act, 1975', url: 'https://www.mahagst.gov.in/public/uploads/mvatservices/1761635767Rate%20Schedules%20under%20the%20Professions%20Tax%20Act,%201975%201.pdf', checked: 'official',
      note: 'Men\'s slabs read on the official schedule. The women\'s 25,000 exemption is from the 2023 amendment as reported by payroll providers' } },
  KA: { name: 'Karnataka', slabs: [[24999.99, 0], [Infinity, 200]], feb: [[24999.99, 0], [Infinity, 300]],
    source: { label: 'Karnataka Act 33 of 2025 (from 1 April 2025): 200 a month from 25,000, 300 in February', url: 'https://www.greythr.com/notifications/karnataka-tax-on-profession-trades-callings-and-employments-amendment-act-2025/', checked: 'secondary' } },
  WB: { name: 'West Bengal', slabs: [[10000, 0], [15000, 110], [25000, 130], [40000, 150], [Infinity, 200]],
    source: { label: 'West Bengal profession tax', url: 'https://wbprofessiontax.gov.in/', checked: 'unverified' } },
  TN: { name: 'Tamil Nadu', half: true, slabs: [[21000, 0], [30000, 180], [45000, 425], [60000, 930], [75000, 1025], [Infinity, 1250]],
    source: { label: 'Greater Chennai Corporation profession tax (half-yearly income slabs, revised 2024)', url: 'https://chennaicorporation.gov.in/', checked: 'unverified', note: 'Local bodies set their own rates; Chennai\'s are shown' } },
  GJ: { name: 'Gujarat', slabs: [[11999.99, 0], [Infinity, 200]],
    source: { label: 'Gujarat profession tax', url: 'https://commercialtax.gujarat.gov.in/', checked: 'unverified' } },
  AP: { name: 'Andhra Pradesh', slabs: [[15000, 0], [20000, 150], [Infinity, 200]],
    source: { label: 'Andhra Pradesh profession tax', url: 'https://apct.gov.in/', checked: 'unverified' } },
  TS: { name: 'Telangana', slabs: [[15000, 0], [20000, 150], [Infinity, 200]],
    source: { label: 'Telangana profession tax', url: 'https://www.tgct.gov.in/', checked: 'unverified' } },
  KL: { name: 'Kerala', half: true, slabs: [[11999.99, 0], [17999.99, 320], [29999.99, 450], [44999.99, 600], [99999.99, 750], [124999.99, 1000], [Infinity, 1250]],
    source: { label: 'Kerala local bodies profession tax (half-yearly income slabs)', url: 'https://lsgkerala.gov.in/', checked: 'unverified' } },
  MP: { name: 'Madhya Pradesh', annual: true, slabs: [[225000, 0], [300000, 1500], [400000, 2000], [Infinity, 2500]],
    source: { label: 'Madhya Pradesh profession tax (yearly income slabs)', url: 'https://mptax.mp.gov.in/', checked: 'unverified' } },
};
export const PT_NONE = 'none';

/** Professional tax for one month of gross pay (`month` 1 to 12, 2 is February), worked out from the state's slabs. */
export function professionalTax(state: string, monthlyGross: number, month = 1, woman = false): number {
  const s = PROFESSIONAL_TAX[state];
  if (!s) return 0;
  const pick = (t: [number, number][], g: number) => (t.find(([top]) => g <= top) ?? t[t.length - 1])[1];
  if (s.annual) {
    const year = pick(s.slabs, monthlyGross * 12);
    // Spread over 12 months, the remainder in the last month (March).
    const base = Math.floor(year / 12);
    return month === 3 ? year - base * 11 : base;
  }
  if (s.half) return pick(s.slabs, monthlyGross * 6) / 6;
  const feb = month === 2;
  if (woman && s.women) return pick(feb && s.womenFeb ? s.womenFeb : s.women, monthlyGross);
  return pick(feb && s.feb ? s.feb : s.slabs, monthlyGross);
}
/** Professional tax for a full year at a steady monthly gross. */
export const professionalTaxYear = (state: string, monthlyGross: number, woman = false) =>
  Array.from({ length: 12 }, (_, i) => professionalTax(state, monthlyGross, i + 1, woman)).reduce((a, b) => a + b, 0);

// ---- Gratuity ----------------------------------------------------------------------------------------------
export const GRATUITY = {
  /** 15 days' wages for each completed year, a month counted as 26 working days. */
  days: 15, monthDays: 26,
  /** For employers outside the Act (income tax rule): half a month's average salary per completed year. */
  notCoveredMonthDays: 30,
  /** Maximum gratuity under the Act, and the income tax exemption limit for non-government employees. */
  cap: 2000000,
  minYears: 5,
  /** Fixed-term employees qualify after one year (Code on Social Security, 2020, in force 21 November 2025). */
  fixedTermMinYears: 1,
};
export const GRATUITY_SOURCES: Source[] = [
  { label: 'PIB: the four Labour Codes in force from 21 November 2025 (gratuity for fixed-term employees after one year)', url: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2192463&reg=48&lang=2', checked: 'official' },
  { label: 'Ministry of Labour: FAQs on the Labour Codes (gratuity pro rata for fixed-term employees, from 21.11.2025)', url: 'https://www.labour.gov.in/static/uploads/2026/11/da640b1558a315e81e22ce5ac12f463f.pdf', checked: 'official' },
  { label: 'Gratuity ceiling of 20 lakh and the 15/26 formula', url: 'https://cleartax.in/s/gratuity-calculator', checked: 'secondary', note: 'Ceiling notified under the Payment of Gratuity Act in 2018 and carried into the Code; not re-checked in the gazette' },
];

// ---- HRA exemption --------------------------------------------------------------------------------------
/** Cities where the exemption limit is 50% of salary under the Income-tax Rules, 2026 (rule 279), from 1 April 2026. */
export const HRA_METROS = ['Mumbai', 'Delhi', 'Kolkata', 'Chennai', 'Bengaluru', 'Hyderabad', 'Pune', 'Ahmedabad'];
export const HRA = { metroShare: 0.5, otherShare: 0.4, rentOver: 0.1 };
export const HRA_SOURCES: Source[] = [
  { label: 'Income-tax Rules, 2026 (notified 20 March 2026): 50% for eight cities', url: 'https://www.businesstoday.in/latest/economy/story/simplified-income-tax-law-to-be-effective-from-april-1-50-hra-to-go-beyond-4-metros-heres-what-salaried-employees-will-get-521611-2026-03-20', checked: 'secondary',
    note: 'Reported by Business Today, Moneylife and BDO; the rules themselves were not opened' },
];

/** Leave encashment on leaving: income tax exemption limit for non-government employees (since 1 April 2023). */
export const LEAVE_ENCASHMENT_CAP = 2500000;

// ---- TDS --------------------------------------------------------------------------------------------------
/** A TDS entry: the 1961 Act section people still search by, the 2025 Act reference, the threshold, and the rates. */
export interface TdsRow {
  id: string; section: string; newRef: string; what: string;
  /** Threshold: TDS applies once payments to one payee pass this (per payment and/or per year). */
  single?: number; yearly?: number; monthly?: number; thresholdNote?: string;
  /** Rate in percent for an individual or HUF payee, and for others. */
  rateIndividual: number; rateOther: number;
  /** Rate without a valid PAN; default: the higher of 20% and twice the rate. */
  noPan?: number;
  checked: 'official' | 'secondary';
}
export const TDS: TdsRow[] = [
  { id: '194C', section: '194C', newRef: '393(1) Table 6(i)', what: 'Payment to a contractor or sub-contractor', single: 30000, yearly: 100000, rateIndividual: 1, rateOther: 2, checked: 'official' },
  { id: '194J-prof', section: '194J', newRef: '393(1) Table 6(iii)', what: 'Professional fees, royalty, non-compete fees', yearly: 50000, rateIndividual: 10, rateOther: 10, checked: 'official' },
  { id: '194J-tech', section: '194J', newRef: '393(1) Table 6(iii)', what: 'Fees for technical services, film royalty, call centre', yearly: 50000, rateIndividual: 2, rateOther: 2, checked: 'official' },
  { id: '194J-dir', section: '194J', newRef: '393(1) Table 6(iii)', what: 'Director\'s fees, commission or remuneration (not salary)', rateIndividual: 10, rateOther: 10, thresholdNote: 'No threshold', checked: 'secondary' },
  { id: '194H', section: '194H', newRef: '393(1) Table 1(ii)', what: 'Commission or brokerage', yearly: 20000, rateIndividual: 2, rateOther: 2, checked: 'secondary' },
  { id: '194I-pm', section: '194I', newRef: '393(1) Table 2(ii)', what: 'Rent of plant, machinery or equipment', monthly: 50000, rateIndividual: 2, rateOther: 2, checked: 'official' },
  { id: '194I-lb', section: '194I', newRef: '393(1) Table 2(ii)', what: 'Rent of land, building or furniture', monthly: 50000, rateIndividual: 10, rateOther: 10, checked: 'official' },
  { id: '194IB', section: '194IB', newRef: '393(1) Table 2', what: 'Rent paid by an individual or HUF not liable to audit', monthly: 50000, rateIndividual: 2, rateOther: 2, checked: 'secondary' },
  { id: '194IA', section: '194IA', newRef: '393(1) Table 3', what: 'Purchase of immovable property (other than farm land)', single: 4999999.99, thresholdNote: '50 lakh or more', rateIndividual: 1, rateOther: 1, checked: 'secondary' },
  { id: '194Q', section: '194Q', newRef: '393(1) Table 8', what: 'Purchase of goods (buyer turnover above 10 crore)', yearly: 5000000, rateIndividual: 0.1, rateOther: 0.1, noPan: 5, thresholdNote: 'On the amount above 50 lakh a year', checked: 'secondary' },
  { id: '194O', section: '194O', newRef: '393(1) Table 8', what: 'Sale of goods or services through an e-commerce operator', rateIndividual: 0.1, rateOther: 0.1, noPan: 5, thresholdNote: 'Individual or HUF seller: none up to 5 lakh a year', checked: 'secondary' },
  { id: '194A', section: '194A', newRef: '393(1) Table 5', what: 'Interest other than on securities (non-bank payer)', yearly: 10000, rateIndividual: 10, rateOther: 10, thresholdNote: 'Banks and post offices: 50,000 (1 lakh for senior citizens)', checked: 'secondary' },
  { id: '194', section: '194', newRef: '393(1) Table 7', what: 'Dividend', yearly: 10000, rateIndividual: 10, rateOther: 10, checked: 'secondary' },
  { id: '194D', section: '194D', newRef: '393(1) Table 1(i)', what: 'Insurance commission', yearly: 20000, rateIndividual: 2, rateOther: 10, checked: 'secondary' },
  { id: '194R', section: '194R', newRef: '393(1) Table 8', what: 'Benefit or perquisite of a business or profession', yearly: 20000, rateIndividual: 10, rateOther: 10, checked: 'secondary' },
  { id: '194T', section: '194T', newRef: '393(1) Table 8', what: 'Salary, interest or commission paid by a firm to a partner', yearly: 20000, rateIndividual: 10, rateOther: 10, checked: 'secondary' },
  { id: '194S', section: '194S', newRef: '393(1) Table 8', what: 'Transfer of a virtual digital asset', yearly: 50000, rateIndividual: 1, rateOther: 1, thresholdNote: '50,000 for specified persons, 10,000 for others', checked: 'secondary' },
  { id: '194B', section: '194B', newRef: '393(3)', what: 'Winnings from lottery, crossword puzzle or game show', single: 10000, rateIndividual: 30, rateOther: 30, checked: 'secondary' },
];
export const TDS_SOURCES: Source[] = [
  { label: 'Income Tax Department: TDS rates for tax year 2026-27 under section 393', url: 'https://www.incometaxindia.gov.in/w/tds-rates', checked: 'official',
    note: 'The site refused direct downloads (HTTP 403). The contractor, professional/technical and rent rates were read in the Finance Bill 2026 memorandum and section 393 text through search; the CBDT FAQ says rates and thresholds were carried over unchanged from the 1961 Act' },
  { label: 'TDS chart FY 2026-27 (thresholds as amended by the Finance Act, 2025)', url: 'https://finac.io/tds-rate-chart-2026-27/', checked: 'secondary' },
];
/** Salary TDS (old section 192, now 392) uses the income tax slabs. */
export const TDS_NO_PAN_MIN = 20;

// ---- GST: state codes (first two digits of a GSTIN) --------------------------------------------------------
export const GST_STATES: Record<string, string> = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi',
  '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur',
  '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh', '24': 'Gujarat', '25': 'Daman and Diu (before the 2020 merger)', '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra',
  '28': 'Andhra Pradesh (before 2014)', '29': 'Karnataka', '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh', '97': 'Other Territory', '99': 'Centre Jurisdiction',
};
