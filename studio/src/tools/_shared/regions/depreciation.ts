/**
 * Depreciation rules by region: US MACRS percentage tables and India's Income-tax blocks and Companies Act
 * useful lives. Checked on 9 December 2026.
 */
import type { Source } from './index';

export const DEPRECIATION_AS_OF = '2026-12-09';

// ---- United States: MACRS, General Depreciation System, half-year convention ------------------------------
export const MACRS_SOURCES: Source[] = [
  { label: 'IRS Publication 946 (2025), How To Depreciate Property, Appendix A, Table A-1', url: 'https://www.irs.gov/publications/p946', checked: 'secondary',
    note: 'The table is printed as an image on the IRS page. These percentages match the publication\'s worked example (7-year property: 14.29%, 24.49%, 17.49%) and are recomputed in the tests from 200% (150% for 15 and 20-year) declining balance switching to straight line, half-year convention. Mid-quarter and mid-month conventions, bonus depreciation and section 179 are not applied' },
];
/** Table A-1: yearly percentage of the basis, by recovery period. */
export const MACRS_HALF_YEAR: Record<number, number[]> = {
  3: [33.33, 44.45, 14.81, 7.41],
  5: [20.00, 32.00, 19.20, 11.52, 11.52, 5.76],
  7: [14.29, 24.49, 17.49, 12.49, 8.93, 8.92, 8.93, 4.46],
  10: [10.00, 18.00, 14.40, 11.52, 9.22, 7.37, 6.55, 6.55, 6.56, 6.55, 3.28],
  15: [5.00, 9.50, 8.55, 7.70, 6.93, 6.23, 5.90, 5.90, 5.91, 5.90, 5.91, 5.90, 5.91, 5.90, 5.91, 2.95],
  20: [3.750, 7.219, 6.677, 6.177, 5.713, 5.285, 4.888, 4.522, 4.462, 4.461, 4.462, 4.461, 4.462, 4.461, 4.462, 4.461, 4.462, 4.461, 4.462, 4.461, 2.231],
};
export const MACRS_CLASSES: { years: number; label: string }[] = [
  { years: 3, label: '3-year (tractor units, some tools)' },
  { years: 5, label: '5-year (cars, trucks, computers, office machines)' },
  { years: 7, label: '7-year (office furniture, most machinery)' },
  { years: 10, label: '10-year (vessels, some agricultural structures)' },
  { years: 15, label: '15-year (land improvements, 150% DB)' },
  { years: 20, label: '20-year (farm buildings, utilities, 150% DB)' },
];

/**
 * The MACRS table rebuilt from its rule: declining balance at `factor` ÷ life, switching to straight line over
 * the remaining period when that is larger, with half a year in the first and last year.
 */
export function macrsRates(life: number, factor = life >= 15 ? 1.5 : 2): number[] {
  const rate = factor / life;
  let book = 100;
  const out: number[] = [];
  for (let y = 1; y <= life + 1; y++) {
    let d: number;
    if (y === 1) d = book * rate * 0.5;
    else {
      const remaining = life - y + 1.5; // years of recovery left at the start of this year
      d = remaining <= 1 ? book : Math.max(book * rate, book / remaining);
    }
    d = Math.min(book, d);
    out.push(d);
    book -= d;
  }
  return out;
}

// ---- India -------------------------------------------------------------------------------------------------
export const INDIA_IT_SOURCES: Source[] = [
  { label: 'Income Tax Department: depreciation rates (Appendix I to the Income-tax Rules, as amended from assessment year 2018-19)', url: 'https://incometaxindia.gov.in/w/depreciation-rates', checked: 'secondary',
    note: 'The official page refused automated reading; rates were checked on secondary tax sites. Reports say the Income-tax Act, 2025 (in force from 1 April 2026) keeps these block rates; confirm before filing. Additional depreciation and the 180-day half rate are applied as the Act states' },
];
export interface ItBlock { id: string; label: string; rate: number }
export const INDIA_IT_BLOCKS: ItBlock[] = [
  { id: 'building-res', label: 'Buildings, mainly residential', rate: 5 },
  { id: 'building', label: 'Buildings, other (offices, factories, hotels)', rate: 10 },
  { id: 'building-temp', label: 'Temporary wooden structures', rate: 40 },
  { id: 'furniture', label: 'Furniture and fittings', rate: 10 },
  { id: 'plant', label: 'Plant and machinery, general', rate: 15 },
  { id: 'car', label: 'Motor cars, not used in a hire business', rate: 15 },
  { id: 'vehicle-hire', label: 'Motor vehicles used in a hire business', rate: 30 },
  { id: 'computer', label: 'Computers and computer software', rate: 40 },
  { id: 'books', label: 'Books for a profession, annual publications', rate: 40 },
  { id: 'intangible', label: 'Intangible assets (know-how, patents, copyrights, trademarks, licences)', rate: 25 },
];
/** Assets put to use for less than 180 days in the year of purchase get half the rate that year. */
export const INDIA_HALF_RATE_DAYS = 180;

export const COMPANIES_ACT_SOURCES: Source[] = [
  { label: 'Companies Act, 2013, Schedule II: useful lives of assets', url: 'https://www.mca.gov.in/Ministry/pdf/CompaniesAct2013.pdf', checked: 'secondary',
    note: 'Useful lives from Part C of Schedule II, residual value at most 5% of cost. A company may use a different life or residual value if it discloses the justification' },
];
export interface UsefulLife { id: string; label: string; years: number }
export const COMPANIES_ACT_LIVES: UsefulLife[] = [
  { id: 'building', label: 'Buildings (other than factory), RCC frame', years: 60 },
  { id: 'factory', label: 'Factory buildings', years: 30 },
  { id: 'plant', label: 'Plant and machinery, general', years: 15 },
  { id: 'continuous', label: 'Plant and machinery, continuous process plant', years: 25 },
  { id: 'furniture', label: 'Furniture and fittings', years: 10 },
  { id: 'car', label: 'Motor cars, other than for hire', years: 8 },
  { id: 'vehicle-hire', label: 'Motor buses, lorries and cars for hire', years: 6 },
  { id: 'office', label: 'Office equipment', years: 5 },
  { id: 'computer', label: 'Computers: end-user devices (desktops, laptops)', years: 3 },
  { id: 'server', label: 'Computers: servers and networks', years: 6 },
  { id: 'electrical', label: 'Electrical installations', years: 10 },
];
export const COMPANIES_ACT_RESIDUAL = 5;
/** Written-down-value rate that brings the cost down to the residual value over the life: 1 − (residual ÷ cost)^(1 ÷ life). */
export const wdvRate = (years: number, residualPct = COMPANIES_ACT_RESIDUAL) => (1 - (residualPct / 100) ** (1 / years)) * 100;

export const DEPRECIATION_REGIONS = ['US', 'IN'];
