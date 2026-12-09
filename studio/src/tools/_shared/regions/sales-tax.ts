/**
 * VAT, GST and sales tax rates by country, for the VAT / GST / Sales tax calculator.
 *
 * Checked on 9 December 2026. Each country lists where its figures come from and how they were checked
 * (regions/index.ts `Source`). Rates change with budgets: re-check this file at least once a year, and
 * update `asOf` for every country you re-check.
 */
import { countryName, EU27, type Source } from './index';

export interface TaxRate { rate: number; label: string }
/** A state or province with its own rate on top of (or instead of) the national one. */
export interface SubRegion { code: string; name: string; rates: TaxRate[]; /** How the combined rate splits, for display. */ parts?: { name: string; rate: number }[] }
export interface SalesTaxCountry {
  code: string;
  /** What the tax is called there. */
  tax: string;
  rates: TaxRate[];
  asOf: string;
  sources: Source[];
  notes?: string[];
  sub?: { label: string; list: SubRegion[] };
  /** Search words in the country's own terms. */
  terms?: string[];
}

const CHECKED = '2026-12-09';
const r = (rate: number, label: string): TaxRate => ({ rate, label });

// ---- EU-27: the Commission's Your Europe table (page "last checked 13/07/2026") ----------------------------
const EU_SOURCE: Source = { label: 'European Commission, Your Europe: VAT rates', url: 'https://europa.eu/youreurope/business/taxation/vat/vat-rules-rates/index_en.htm', checked: 'official',
  note: 'The Commission\'s table was last checked by the Commission on 13 July 2026. Regional rates (Canary Islands, Azores, Madeira and others) are not included' };
/** [standard, reduced..., super-reduced?, parking?] as listed by the Commission. */
const EU_TABLE: Record<string, { std: number; reduced: number[]; superReduced?: number; parking?: number; tax?: string; terms?: string[] }> = {
  AT: { std: 20, reduced: [10, 13], parking: 13, tax: 'USt (VAT)', terms: ['mehrwertsteuer', 'umsatzsteuer', 'mwst', 'ust'] },
  BE: { std: 21, reduced: [6, 12], parking: 12, tax: 'TVA / BTW (VAT)', terms: ['tva', 'btw'] },
  BG: { std: 20, reduced: [9], tax: 'ДДС (VAT)', terms: ['dds'] },
  CY: { std: 19, reduced: [5, 9], superReduced: 3, tax: 'ΦΠΑ (VAT)', terms: ['fpa'] },
  CZ: { std: 21, reduced: [12, 0], tax: 'DPH (VAT)', terms: ['dph'] },
  DE: { std: 19, reduced: [7], tax: 'Mehrwertsteuer (VAT)', terms: ['mehrwertsteuer', 'mwst', 'umsatzsteuer', 'ust', 'mehrwertsteuer rechner', 'brutto netto'] },
  DK: { std: 25, reduced: [0], tax: 'Moms (VAT)', terms: ['moms'] },
  EE: { std: 24, reduced: [9], tax: 'Käibemaks (VAT)', terms: ['käibemaks'] },
  GR: { std: 24, reduced: [6, 13, 17], superReduced: 4, tax: 'ΦΠΑ (VAT)', terms: ['fpa'] },
  ES: { std: 21, reduced: [10], superReduced: 4, tax: 'IVA (VAT)', terms: ['iva', 'calculadora iva'] },
  FI: { std: 25.5, reduced: [10, 13.5], tax: 'ALV (VAT)', terms: ['alv', 'arvonlisävero'] },
  FR: { std: 20, reduced: [5.5, 10], superReduced: 2.1, tax: 'TVA (VAT)', terms: ['tva', 'calcul tva', 'ht ttc'] },
  HR: { std: 25, reduced: [5, 13], tax: 'PDV (VAT)', terms: ['pdv'] },
  HU: { std: 27, reduced: [5, 18], tax: 'ÁFA (VAT)', terms: ['afa', 'áfa'] },
  IE: { std: 23, reduced: [9, 13.5], tax: 'VAT' },
  IT: { std: 22, reduced: [5, 10], superReduced: 4, tax: 'IVA (VAT)', terms: ['iva', 'scorporo iva'] },
  LT: { std: 21, reduced: [5, 12], tax: 'PVM (VAT)', terms: ['pvm'] },
  LU: { std: 17, reduced: [8], superReduced: 3, parking: 14, tax: 'TVA (VAT)', terms: ['tva'] },
  LV: { std: 21, reduced: [5, 12], tax: 'PVN (VAT)', terms: ['pvn'] },
  MT: { std: 18, reduced: [5, 7], parking: 12, tax: 'VAT' },
  NL: { std: 21, reduced: [9], tax: 'BTW (VAT)', terms: ['btw', 'btw berekenen'] },
  PL: { std: 23, reduced: [5, 8], tax: 'VAT (podatek VAT)', terms: ['podatek vat', 'kalkulator vat', 'brutto netto'] },
  PT: { std: 23, reduced: [6, 13], parking: 13, tax: 'IVA (VAT)', terms: ['iva'] },
  RO: { std: 21, reduced: [11], tax: 'TVA (VAT)', terms: ['tva'] },
  SE: { std: 25, reduced: [6, 12], tax: 'Moms (VAT)', terms: ['moms'] },
  SI: { std: 22, reduced: [5, 9.5], tax: 'DDV (VAT)', terms: ['ddv'] },
  SK: { std: 23, reduced: [5, 19], tax: 'DPH (VAT)', terms: ['dph'] },
};

function euCountry(code: string): SalesTaxCountry {
  const e = EU_TABLE[code];
  const rates = [r(e.std, 'Standard'), ...e.reduced.map((x) => r(x, x === 0 ? 'Zero' : 'Reduced')),
    ...(e.superReduced !== undefined ? [r(e.superReduced, 'Super-reduced')] : []), ...(e.parking !== undefined && !e.reduced.includes(e.parking) ? [r(e.parking, 'Parking')] : [])];
  return { code, tax: e.tax ?? 'VAT', rates, asOf: CHECKED, sources: [EU_SOURCE], terms: e.terms };
}

// ---- United States: state rates only ---------------------------------------------------------------------
// Tax Foundation, "State and Local Sales Tax Rates, 2026" (data as of 1 January 2026), which compiles the
// rates published by each state's department of revenue. Local (county and city) rates are added on top.
const US_STATES: [string, string, number][] = [
  ['AL', 'Alabama', 4], ['AK', 'Alaska', 0], ['AZ', 'Arizona', 5.6], ['AR', 'Arkansas', 6.5], ['CA', 'California', 7.25], ['CO', 'Colorado', 2.9],
  ['CT', 'Connecticut', 6.35], ['DE', 'Delaware', 0], ['DC', 'District of Columbia', 6], ['FL', 'Florida', 6], ['GA', 'Georgia', 4], ['HI', 'Hawaii', 4],
  ['ID', 'Idaho', 6], ['IL', 'Illinois', 6.25], ['IN', 'Indiana', 7], ['IA', 'Iowa', 6], ['KS', 'Kansas', 6.5], ['KY', 'Kentucky', 6], ['LA', 'Louisiana', 5],
  ['ME', 'Maine', 5.5], ['MD', 'Maryland', 6], ['MA', 'Massachusetts', 6.25], ['MI', 'Michigan', 6], ['MN', 'Minnesota', 6.875], ['MS', 'Mississippi', 7],
  ['MO', 'Missouri', 4.225], ['MT', 'Montana', 0], ['NE', 'Nebraska', 5.5], ['NV', 'Nevada', 6.85], ['NH', 'New Hampshire', 0], ['NJ', 'New Jersey', 6.625],
  ['NM', 'New Mexico', 4.875], ['NY', 'New York', 4], ['NC', 'North Carolina', 4.75], ['ND', 'North Dakota', 5], ['OH', 'Ohio', 5.75], ['OK', 'Oklahoma', 4.5],
  ['OR', 'Oregon', 0], ['PA', 'Pennsylvania', 6], ['RI', 'Rhode Island', 7], ['SC', 'South Carolina', 6], ['SD', 'South Dakota', 4.2], ['TN', 'Tennessee', 7],
  ['TX', 'Texas', 6.25], ['UT', 'Utah', 6.1], ['VT', 'Vermont', 6], ['VA', 'Virginia', 5.3], ['WA', 'Washington', 6.5], ['WV', 'West Virginia', 6],
  ['WI', 'Wisconsin', 5], ['WY', 'Wyoming', 4],
];

// ---- Canada: GST/HST from the CRA; PST, RST and QST from the provinces ------------------------------------
const CA_PROVINCES: SubRegion[] = [
  { code: 'AB', name: 'Alberta', rates: [r(5, 'GST')], parts: [{ name: 'GST', rate: 5 }] },
  { code: 'BC', name: 'British Columbia', rates: [r(12, 'GST + PST')], parts: [{ name: 'GST', rate: 5 }, { name: 'PST', rate: 7 }] },
  { code: 'MB', name: 'Manitoba', rates: [r(12, 'GST + RST')], parts: [{ name: 'GST', rate: 5 }, { name: 'RST', rate: 7 }] },
  { code: 'NB', name: 'New Brunswick', rates: [r(15, 'HST')], parts: [{ name: 'HST, federal part', rate: 5 }, { name: 'HST, provincial part', rate: 10 }] },
  { code: 'NL', name: 'Newfoundland and Labrador', rates: [r(15, 'HST')], parts: [{ name: 'HST, federal part', rate: 5 }, { name: 'HST, provincial part', rate: 10 }] },
  { code: 'NT', name: 'Northwest Territories', rates: [r(5, 'GST')], parts: [{ name: 'GST', rate: 5 }] },
  { code: 'NS', name: 'Nova Scotia', rates: [r(14, 'HST')], parts: [{ name: 'HST, federal part', rate: 5 }, { name: 'HST, provincial part', rate: 9 }] },
  { code: 'NU', name: 'Nunavut', rates: [r(5, 'GST')], parts: [{ name: 'GST', rate: 5 }] },
  { code: 'ON', name: 'Ontario', rates: [r(13, 'HST')], parts: [{ name: 'HST, federal part', rate: 5 }, { name: 'HST, provincial part', rate: 8 }] },
  { code: 'PE', name: 'Prince Edward Island', rates: [r(15, 'HST')], parts: [{ name: 'HST, federal part', rate: 5 }, { name: 'HST, provincial part', rate: 10 }] },
  { code: 'QC', name: 'Quebec', rates: [r(14.975, 'GST + QST')], parts: [{ name: 'GST', rate: 5 }, { name: 'QST', rate: 9.975 }] },
  { code: 'SK', name: 'Saskatchewan', rates: [r(11, 'GST + PST')], parts: [{ name: 'GST', rate: 5 }, { name: 'PST', rate: 6 }] },
  { code: 'YT', name: 'Yukon', rates: [r(5, 'GST')], parts: [{ name: 'GST', rate: 5 }] },
];

const PWC: Source = { label: 'PwC Worldwide Tax Summaries, VAT rates', url: 'https://taxsummaries.pwc.com/quick-charts/value-added-tax-vat-rates', checked: 'secondary' };

export const SALES_TAX: Record<string, SalesTaxCountry> = {
  IN: { code: 'IN', tax: 'GST', asOf: CHECKED, terms: ['gst', 'gst calculator', 'reverse gst', 'gst inclusive', 'cgst', 'sgst', 'igst', 'utgst'],
    rates: [r(18, 'Standard'), r(5, 'Merit'), r(40, 'Special (luxury and sin goods)'), r(3, 'Gold, silver and jewellery'), r(0.25, 'Rough precious stones'), r(0, 'Nil')],
    sources: [
      { label: 'PIB / GST Council: FAQs on the 56th GST Council decisions', url: 'https://gstcouncil.gov.in/sites/default/files/2025-09/faq.pdf', checked: 'official',
        note: 'Two main rates (5% and 18%) and a special 40% rate from 22 September 2025. Tobacco moved to 40% on 1 February 2026 when compensation cess ended (news reports of the 31 December 2025 notification)' },
      { label: 'CBIC GST rate notifications', url: 'https://cbic-gst.gov.in/gst-goods-services-rates.html', checked: 'unverified', note: 'The 3% and 0.25% rates are carried over from the earlier schedule and were not re-checked' },
    ],
    notes: ['Within one state (intra-state), GST is split equally into CGST and SGST (UTGST in a union territory without a legislature). Between states, and on imports and exports, the whole amount is IGST.',
      'The rate depends on the HSN or SAC code of the goods or service. The 12% and 28% rates were removed on 22 September 2025; use a custom rate for an older invoice.'] },
  GB: { code: 'GB', tax: 'VAT', asOf: CHECKED, rates: [r(20, 'Standard'), r(5, 'Reduced'), r(0, 'Zero')], terms: ['vat calculator uk', 'hmrc vat', 'add vat', 'remove vat', 'reverse vat'],
    sources: [{ label: 'GOV.UK: VAT rates', url: 'https://www.gov.uk/vat-rates', checked: 'official' },
      { label: 'GOV.UK: Rates of VAT on different goods and services (updated 10 July 2026)', url: 'https://www.gov.uk/guidance/rates-of-vat-on-different-goods-and-services', checked: 'official' }] },
  CH: { code: 'CH', tax: 'MWST / TVA (VAT)', asOf: CHECKED, rates: [r(8.1, 'Normal'), r(3.8, 'Accommodation'), r(2.6, 'Reduced')], terms: ['mwst', 'mehrwertsteuer schweiz', 'tva suisse'],
    sources: [{ label: 'Swiss Federal Tax Administration: VAT rates', url: 'https://www.estv.admin.ch/estv/en/home/value-added-tax/vat-rates-switzerland.html', checked: 'official' }] },
  NO: { code: 'NO', tax: 'MVA (VAT)', asOf: CHECKED, rates: [r(25, 'General'), r(15, 'Food'), r(12, 'Low'), r(0, 'Zero')], terms: ['mva', 'merverdiavgift'],
    sources: [{ label: 'Skatteetaten: VAT rates', url: 'https://www.skatteetaten.no/en/rates/value-added-tax/', checked: 'official' }] },
  AU: { code: 'AU', tax: 'GST', asOf: CHECKED, rates: [r(10, 'Standard'), r(0, 'GST-free')], terms: ['gst calculator australia', 'ato gst'],
    sources: [{ label: 'Australian Taxation Office: GST', url: 'https://www.ato.gov.au/businesses-and-organisations/gst-excise-and-indirect-taxes/gst', checked: 'unverified' }, PWC] },
  NZ: { code: 'NZ', tax: 'GST', asOf: CHECKED, rates: [r(15, 'Standard'), r(0, 'Zero-rated')], terms: ['gst calculator nz', 'ird gst'],
    sources: [{ label: 'Inland Revenue: GST', url: 'https://www.ird.govt.nz/gst', checked: 'unverified' }, PWC] },
  SG: { code: 'SG', tax: 'GST', asOf: CHECKED, rates: [r(9, 'Standard'), r(0, 'Zero-rated')], terms: ['gst singapore', 'iras gst'],
    sources: [{ label: 'IRAS: prevailing GST rate (9% from 1 January 2024)', url: 'https://www.iras.gov.sg/taxes/goods-services-tax-(gst)/charging-gst-(output-tax)/when-to-charge-goods-and-services-tax-(gst)/prevailing-rate-of-9', checked: 'official' }] },
  CA: { code: 'CA', tax: 'GST / HST / PST', asOf: CHECKED, rates: [r(5, 'GST only')], terms: ['hst calculator', 'gst hst', 'pst', 'qst', 'tps tvq'],
    sub: { label: 'Province or territory', list: CA_PROVINCES },
    sources: [{ label: 'Canada Revenue Agency: GST/HST rates by province (HST 14% in Nova Scotia from 1 April 2025)', url: 'https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/gst-hst-businesses/charge-collect-which-rate/calculator.html', checked: 'official' },
      { label: 'Provincial sales tax rates (BC PST 7%, Manitoba RST 7%, Saskatchewan PST 6%, Quebec QST 9.975%)', url: 'https://www.revenuquebec.ca/en/businesses/consumption-taxes/gsthst-and-qst/', checked: 'unverified', note: 'PST, RST and QST rates were not re-checked on each province\'s site' }],
    notes: ['PST, RST and QST are charged on the price before GST, as the provinces do today, so the combined rate is the sum of the parts.'] },
  US: { code: 'US', tax: 'Sales tax (state rate)', asOf: '2026-01-01', rates: [], terms: ['sales tax calculator', 'state sales tax'],
    sub: { label: 'State', list: US_STATES.map(([code, name, rate]) => ({ code, name, rates: [r(rate, rate ? 'State rate' : 'No state sales tax')] })) },
    sources: [{ label: 'Tax Foundation: State and Local Sales Tax Rates, 2026 (as of 1 January 2026)', url: 'https://taxfoundation.org/data/all/state/sales-tax-rates/', checked: 'secondary', note: 'Each state\'s department of revenue publishes its own rate' }],
    notes: ['State base rate only: local rates vary. Counties, cities and districts add their own sales tax on top, so the rate at the till is often higher. Look up the full rate for an address on the state\'s revenue site.'] },
  AE: { code: 'AE', tax: 'VAT', asOf: CHECKED, rates: [r(5, 'Standard'), r(0, 'Zero')], terms: ['uae vat', 'vat calculator uae'],
    sources: [{ label: 'UAE Federal Tax Authority', url: 'https://tax.gov.ae/en/taxes/Vat/vat.topics/vat.rates.aspx', checked: 'unverified' }, PWC] },
  SA: { code: 'SA', tax: 'VAT', asOf: CHECKED, rates: [r(15, 'Standard'), r(0, 'Zero')], terms: ['ksa vat', 'zatca vat'],
    sources: [{ label: 'ZATCA: VAT', url: 'https://zatca.gov.sa/en/RulesRegulations/Taxes/Pages/default.aspx', checked: 'unverified' }, PWC] },
  ZA: { code: 'ZA', tax: 'VAT', asOf: CHECKED, rates: [r(15, 'Standard'), r(0, 'Zero')], terms: ['sars vat', 'vat calculator south africa'],
    sources: [{ label: 'SARS: VAT', url: 'https://www.sars.gov.za/types-of-tax/value-added-tax/', checked: 'unverified' }, PWC] },
  JP: { code: 'JP', tax: 'Consumption tax', asOf: CHECKED, rates: [r(10, 'Standard'), r(8, 'Reduced (food, newspapers)')], terms: ['consumption tax', 'shohizei', '消費税'],
    sources: [{ label: 'National Tax Agency: consumption tax', url: 'https://www.nta.go.jp/english/taxes/consumption_tax/01.htm', checked: 'unverified' }, PWC],
    notes: ['Each rate includes local consumption tax (10% is 7.8% national plus 2.2% local).'] },
  KR: { code: 'KR', tax: 'VAT', asOf: CHECKED, rates: [r(10, 'Standard'), r(0, 'Zero')], terms: ['부가가치세', 'korea vat'],
    sources: [{ label: 'National Tax Service: VAT', url: 'https://www.nts.go.kr/english/main.do', checked: 'unverified' }, PWC] },
  BR: { code: 'BR', tax: 'Indirect taxes (simplified)', asOf: CHECKED, rates: [r(18, 'ICMS, a typical state rate'), r(9.25, 'PIS + COFINS, non-cumulative'), r(3.65, 'PIS + COFINS, cumulative'), r(5, 'ISS, a typical municipal rate')], terms: ['icms', 'pis cofins', 'iss', 'imposto'],
    sources: [PWC, { label: 'Receita Federal', url: 'https://www.gov.br/receitafederal/', checked: 'unverified' }],
    notes: ['Simplified. Brazil has no single VAT: federal PIS and COFINS, state ICMS (normally 17% to 20%, 4%, 7% or 12% between states), municipal ISS on services (2% to 5%) and IPI on manufactured goods can all apply, partly calculated "por dentro" (inside the price). Pick one tax at a time. The CBS and IBS that replace them from 2026 to 2033 are not modelled.'] },
  MX: { code: 'MX', tax: 'IVA (VAT)', asOf: CHECKED, rates: [r(16, 'General'), r(8, 'Northern and southern border region'), r(0, 'Zero')], terms: ['iva', 'calculadora iva mexico'],
    sources: [{ label: 'SAT', url: 'https://www.sat.gob.mx/', checked: 'unverified' }, PWC] },
  PH: { code: 'PH', tax: 'VAT', asOf: CHECKED, rates: [r(12, 'Standard'), r(0, 'Zero')], terms: ['bir vat'],
    sources: [{ label: 'Bureau of Internal Revenue: VAT', url: 'https://www.bir.gov.ph/value-added-tax', checked: 'unverified' }, PWC] },
  ID: { code: 'ID', tax: 'PPN (VAT)', asOf: CHECKED, rates: [r(11, 'Effective rate on most goods and services (12% × 11/12)'), r(12, 'Luxury goods')], terms: ['ppn', 'pajak pertambahan nilai'],
    sources: [{ label: 'Direktorat Jenderal Pajak: PMK 131/2024', url: 'https://pajak.go.id/en/node/113453', checked: 'official' }, PWC],
    notes: ['Since 2025 the rate is 12%, but for goods and services that are not luxury goods it is charged on 11/12 of the price, which is 11% of the price.'] },
  MY: { code: 'MY', tax: 'SST', asOf: CHECKED, rates: [r(10, 'Sales tax, standard'), r(5, 'Sales tax, reduced'), r(8, 'Service tax'), r(6, 'Service tax, reduced (food and beverage, telecoms, parking, logistics)')], terms: ['sst', 'sales and service tax'],
    sources: [{ label: 'Royal Malaysian Customs Department: MySST', url: 'https://mysst.customs.gov.my/', checked: 'unverified' }, PWC],
    notes: ['Malaysia charges sales tax on goods and a separate service tax; which one, and at what rate, depends on the item. The list of services at 6% changed on 1 January 2026.'] },
  TH: { code: 'TH', tax: 'VAT', asOf: CHECKED, rates: [r(7, 'Standard (reduced from 10% until 30 September 2027)'), r(0, 'Zero')], terms: ['thai vat'],
    sources: [{ label: 'Revenue Department', url: 'https://www.rd.go.th/english/', checked: 'unverified' }, PWC,
      { label: 'Royal Decree No. 807 (extension to 30 September 2027), news reports', url: 'https://www.forvismazars.com/th/en/insights/doing-business-in-thailand/tax/thailand-maintains-7-vat-rate-for-another-year', checked: 'secondary' }] },
  VN: { code: 'VN', tax: 'VAT', asOf: CHECKED, rates: [r(10, 'Standard'), r(8, 'Temporary reduced rate (until 31 December 2026)'), r(5, 'Reduced'), r(0, 'Zero')], terms: ['thue gtgt', 'vietnam vat'],
    sources: [PWC, { label: 'Decree 174/2025/ND-CP: 8% rate until 31 December 2026', url: 'https://www.dfdl.com/insights/legal-and-tax-updates/vietnam-extension-of-the-reduced-8-vat-rate-to-31-december-2026/', checked: 'secondary' }],
    notes: ['The 8% rate applies to most goods and services normally at 10%, but not to telecoms, finance, insurance, real estate, metals and a few others. It ends on 31 December 2026 unless extended again.'] },
  ...Object.fromEntries(EU27.map((c) => [c, euCountry(c)])),
};

/** Every country the calculator offers, India and the largest first, then by name. */
export const SALES_TAX_REGIONS = ['IN', 'US', 'GB', 'DE', 'FR', 'CA', 'AU', ...Object.keys(SALES_TAX).filter((c) => !['IN', 'US', 'GB', 'DE', 'FR', 'CA', 'AU'].includes(c)).sort((a, b) => countryName(a).localeCompare(countryName(b)))];

/** The rates on offer for a country, or for one of its states or provinces. */
export function ratesFor(code: string, sub?: string): { rates: TaxRate[]; subRegion?: SubRegion } {
  const c = SALES_TAX[code];
  if (!c) return { rates: [] };
  if (c.sub) {
    const s = c.sub.list.find((x) => x.code === sub) ?? c.sub.list[0];
    return { rates: s.rates, subRegion: s };
  }
  return { rates: c.rates };
}

export type TaxDirection = 'net' | 'gross' | 'tax';
/** Price before tax, the tax and the price with tax, from an amount that is one of the three. `rate` in percent. */
export function splitTax(amount: number, ratePct: number, dir: TaxDirection): { net: number; tax: number; gross: number } {
  const r = ratePct / 100;
  if (dir === 'tax') {
    if (!(r > 0)) throw new Error('At a rate of 0% there is no tax to work back from. Choose a rate above zero.');
    const net = amount / r;
    return { net, tax: amount, gross: net + amount };
  }
  const net = dir === 'gross' ? amount / (1 + r) : amount;
  const tax = net * r;
  return { net, tax, gross: net + tax };
}

/** India: GST on a supply inside one state splits equally into CGST and SGST (UTGST in a union territory); between states it is all IGST. */
export function gstSplit(tax: number, supply: string): { name: string; amount: number }[] {
  if (supply === 'inter') return [{ name: 'IGST', amount: tax }];
  return [{ name: 'CGST', amount: tax / 2 }, { name: supply === 'ut' ? 'UTGST' : 'SGST', amount: tax / 2 }];
}

export interface InvoiceLine { description: string; qty: number; price: number; rate: number; discount: number }
/** "Description, qty, unit price, rate %[, discount %]" per line (commas or tabs). Lines starting with # are comments. */
export function parseInvoiceLines(src: string, defaultRate: number): InvoiceLine[] {
  const out: InvoiceLine[] = [];
  String(src ?? '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const parts = (line.includes('\t') ? line.split('\t') : line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)).map((p) => p.trim().replace(/^"|"$/g, ''));
    const n = (s: string | undefined, label: string, fallback?: number) => {
      if (s === undefined || s === '') { if (fallback !== undefined) return fallback; throw new Error(`Line ${i + 1}: enter ${label}.`); }
      const v = Number(s.replace(/%$/, '').replace(/[\s_]/g, ''));
      if (!isFinite(v)) throw new Error(`Line ${i + 1}: "${s}" is not a number (${label}).`);
      return v;
    };
    if (parts.length < 3) throw new Error(`Line ${i + 1}: write "description, quantity, unit price, tax rate".`);
    out.push({ description: parts[0], qty: n(parts[1], 'a quantity'), price: n(parts[2], 'a unit price'), rate: n(parts[3], 'a tax rate', defaultRate), discount: n(parts[4], 'a discount', 0) });
  });
  return out;
}
