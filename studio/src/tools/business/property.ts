import { defineTool, type KvRow, type OptionSpec, type Output } from '~/core/types';
import { COUNTRIES, ratesRows, regionOption, resolveRegion, useRegion } from '~/tools/_shared/regions';
import {
  AFFORD_PRESETS, AFFORD_REGIONS, DELHI_SOURCES, NSW_SOURCES, PROPERTY_AS_OF, SDLT_SOURCES, STAMP_REGIONS, VIC_SOURCES,
  delhiDuty, nswDuty, sdlt, vicDuty, type SdltBuyer,
} from '~/tools/_shared/regions/property';
import { formatNumber } from '~/tools/utilities/_format';
import { monthlyPayment } from '~/tools/utilities/finance';
import { fixed, num } from '~/tools/_shared/files';

const pct = (n: number, d = 2) => (isFinite(n) ? `${formatNumber(n, d, 'plain')}%` : '-');
const money = (n: number) => fixed(n, 2);
/** Money in a region's own symbol and digit grouping. */
const moneyIn = (code: string) => (n: number, digits = 0) => {
  const c = COUNTRIES[code];
  return isFinite(n) ? `${n < 0 ? '-' : ''}${c?.symbol ?? ''}${formatNumber(Math.abs(n), digits, c?.numfmt ?? 'intl')}` : '-';
};

/** Loan a payment repays: the present value of `months` payments at a yearly rate. */
export function loanForPayment(payment: number, annualPct: number, months: number): number {
  if (!(payment > 0) || !(months > 0)) return 0;
  const r = annualPct / 1200;
  return r === 0 ? payment * months : (payment * (1 - (1 + r) ** -months)) / r;
}

// ---- Rental deal analyser -----------------------------------------------------------------------------------

export interface RentalInput {
  price: number; closing: number; repairs: number; downPct: number; ratePct: number; years: number;
  rent: number; otherIncome: number; vacancyPct: number; maintenancePct: number; capexPct: number; managementPct: number;
  tax: number; insurance: number; hoa: number; utilities: number;
}
/**
 * Yearly figures for a rental. Vacancy, maintenance and capex are shares of the gross scheduled rent; management
 * is a share of the rent actually collected. Net operating income (NOI) leaves out the loan.
 */
export function rentalDeal(i: RentalInput) {
  const gross = (i.rent + i.otherIncome) * 12;
  const vacancy = (gross * i.vacancyPct) / 100;
  const effective = gross - vacancy;
  const maintenance = (gross * i.maintenancePct) / 100;
  const capex = (gross * i.capexPct) / 100;
  const management = (effective * i.managementPct) / 100;
  const fixedCosts = i.tax + i.insurance + i.hoa * 12 + i.utilities * 12;
  const opex = maintenance + capex + management + fixedCosts;
  const noi = effective - opex;
  const loan = (i.price * (100 - i.downPct)) / 100;
  const payment = loan > 0 ? monthlyPayment(loan, i.ratePct, Math.round(i.years * 12)) : 0;
  const debt = payment * 12;
  const cashFlow = noi - debt;
  const cashIn = i.price - loan + i.closing + i.repairs;
  const allIn = i.price + i.closing + i.repairs;
  return {
    gross, vacancy, effective, maintenance, capex, management, fixedCosts, opex, noi, loan, payment, debt, cashFlow, cashIn, allIn,
    grossYield: (i.rent * 12 / i.price) * 100,
    netYield: (noi / allIn) * 100,
    capRate: (noi / i.price) * 100,
    cashOnCash: cashIn > 0 ? (cashFlow / cashIn) * 100 : NaN,
    dscr: debt > 0 ? noi / debt : NaN,
    grm: i.rent > 0 ? i.price / (i.rent * 12) : NaN,
    onePercent: (i.rent / i.price) * 100,
    breakEvenOccupancy: gross > 0 ? ((opex + debt) / gross) * 100 : NaN,
    expenseRatio: effective > 0 ? (opex / effective) * 100 : NaN,
  };
}

// ---- Affordability -----------------------------------------------------------------------------------------

export interface AffordInput {
  rule: 'dti' | 'multiple' | 'foir';
  /** Gross monthly income (DTI, multiple) or net monthly income (FOIR). */
  income: number; debts: number; ratePct: number; years: number; housing: number; down: number;
  front?: number; back?: number; multiple?: number; foir?: number; buffer?: number; floor?: number; ltv?: [number, number][];
}
export function affordability(a: AffordInput) {
  const months = Math.round(a.years * 12);
  const tested = Math.max(a.ratePct + (a.buffer ?? 0), a.floor ?? 0);
  let maxPayment = 0, limitBy = '', frontCap = NaN, backCap = NaN;
  if (a.rule === 'dti') {
    frontCap = (a.income * (a.front ?? 0)) / 100 - a.housing;
    backCap = (a.income * (a.back ?? 0)) / 100 - a.debts - a.housing;
    maxPayment = Math.min(frontCap, backCap);
    limitBy = frontCap <= backCap ? 'housing-cost ratio' : 'total-debt ratio';
  } else if (a.rule === 'foir') {
    maxPayment = (a.income * (a.foir ?? 0)) / 100 - a.debts;
    limitBy = 'FOIR';
  }
  maxPayment = Math.max(0, maxPayment);
  let loan = a.rule === 'multiple' ? Math.max(0, a.income * 12 * (a.multiple ?? 0)) : loanForPayment(maxPayment, tested, months);
  if (a.rule === 'multiple') limitBy = 'income multiple';
  let price = loan + a.down, ltvCap: number | undefined;
  if (a.ltv && loan > 0) {
    // The LTV limit depends on the loan size: find the largest loan whose own tier allows it with this deposit.
    const allowed = Math.max(...a.ltv.map(([upTo, max], k) => {
      const lower = k === 0 ? 0 : a.ltv![k - 1][0];
      const byDeposit = (a.down * max) / (100 - max);
      const top = Math.min(upTo, byDeposit, loan);
      return top > lower || k === 0 ? top : 0;
    }));
    if (allowed < loan) { ltvCap = allowed; loan = allowed; limitBy = 'loan-to-value limit (deposit too small)'; price = loan + a.down; }
  }
  const payment = loan > 0 ? monthlyPayment(loan, a.ratePct, months) : 0;
  const testedPayment = loan > 0 ? monthlyPayment(loan, tested, months) : 0;
  return { tested, maxPayment, loan, price, payment, testedPayment, limitBy, frontCap, backCap, ltvCap,
    frontRatio: a.income > 0 ? ((payment + a.housing) / a.income) * 100 : NaN,
    backRatio: a.income > 0 ? ((payment + a.housing + a.debts) / a.income) * 100 : NaN };
}

// ---- Seller net sheet ---------------------------------------------------------------------------------------

export interface SellerInput { price: number; commissionPct: number; closingPct: number; closingFixed: number; transferPct: number; payoff: number; liens: number; credits: number; repairs: number; prorations: number }
export function sellerNet(s: SellerInput) {
  const commission = (s.price * s.commissionPct) / 100;
  const closingShare = (s.price * s.closingPct) / 100;
  const transfer = (s.price * s.transferPct) / 100;
  const costs = commission + closingShare + s.closingFixed + transfer + s.credits + s.repairs + s.prorations;
  const debt = s.payoff + s.liens;
  return { commission, closingShare, transfer, costs, debt, net: s.price - costs - debt, costPct: s.price > 0 ? (costs / s.price) * 100 : NaN };
}

// ---- Construction and materials -----------------------------------------------------------------------------

const M_PER_FT = 0.3048;
const SQFT_PER_M2 = 1 / (M_PER_FT * M_PER_FT);
/** 1:1.5:3 nominal mix (about M20), dry volume = wet volume × 1.54. A 50 kg bag of cement is 0.0347 m³ at 1440 kg/m³. */
export const MIX = { parts: [1, 1.5, 3], dry: 1.54, bag: 0.0347 };

export function concrete(volumeM3: number, mix = MIX.parts, dry = MIX.dry) {
  const total = mix[0] + mix[1] + mix[2];
  const dryVol = volumeM3 * dry;
  const cementM3 = (dryVol * mix[0]) / total;
  return { cementBags: cementM3 / MIX.bag, sandM3: (dryVol * mix[1]) / total, aggregateM3: (dryVol * mix[2]) / total };
}
/** Bricks in a wall face: area ÷ (brick length + joint) × (brick height + joint), times the number of leaves. */
export function bricks(wallM2: number, lengthMm: number, heightMm: number, jointMm: number, leaves = 1) {
  const face = ((lengthMm + jointMm) / 1000) * ((heightMm + jointMm) / 1000);
  return (wallM2 / face) * leaves;
}
export function tiles(areaM2: number, tileLengthMm: number, tileWidthMm: number) {
  return areaM2 / ((tileLengthMm / 1000) * (tileWidthMm / 1000));
}
export const paintLitres = (areaM2: number, coats: number, coverageM2PerL: number) => (areaM2 * coats) / coverageM2PerL;

// ---- Screen -------------------------------------------------------------------------------------------------

const opt = (id: string, label: string, def: number, extra: Partial<{ unit: string; help: string; step: number; min: number; max: number; showIf: (o: Record<string, any>) => boolean }> = {}): OptionSpec =>
  ({ id, label, kind: 'number', default: def, min: extra.min ?? 0, ...extra }) as OptionSpec;

const affordRegion = (o: Record<string, any>) => resolveRegion(o.region, AFFORD_REGIONS);
const stampRegion = (o: Record<string, any>) => resolveRegion(o.region, STAMP_REGIONS);
const isMetric = (o: Record<string, any>) => o.units !== 'imperial';

export default defineTool({
  id: 'property-calculators', name: 'Property Calculators', category: 'business', icon: 'House',
  description: 'Rental deal analyser (yield, cap rate, cash-on-cash, DSCR, GRM), home-loan affordability with DTI, FOIR and income-multiple rules by country, seller net sheet, construction cost and materials estimate, and stamp duty for England, Delhi, New South Wales and Victoria.',
  keywords: ['real estate', 'property', 'landlord', 'investment property', 'housing'],
  modes: [
    { id: 'rental-property-calculator', name: 'Rental deal analyser', description: 'Gross and net yield, cap rate, cash-on-cash return, DSCR, GRM and monthly cash flow of a rental property.',
      keywords: ['cap rate calculator', 'rental yield calculator', 'dscr calculator', 'cash on cash return', 'grm', 'gross rent multiplier', 'rental property analysis', 'noi', 'net operating income', '1% rule', 'buy to let'],
      help: {
        summary: 'Works out whether a rental property pays: net operating income (NOI), yields, cap rate, cash-on-cash return, debt service coverage (DSCR), gross rent multiplier (GRM) and the monthly cash flow after the loan.',
        steps: ['Enter the price, closing costs and any repairs before letting.', 'Enter the loan: deposit share, rate and term. A 100% deposit means a cash purchase.', 'Enter the rent and the running costs. Percentages are of the rent.'],
        example: { input: 'Price 200,000, closing 5,000, 25% down at 7% for 30 years, rent 1,800 a month, vacancy 5%, maintenance 5%, capex 5%, management 8%, tax 2,400, insurance 1,200', output: 'Cap rate 6.56% · NOI 13,118.40 · cash flow about 1,143 a year · DSCR 1.10 · GRM 9.26' },
        notes: [
          'Formulas: gross yield = yearly rent ÷ price. NOI = rent collected − operating costs (not the loan). Cap rate = NOI ÷ price. Net yield = NOI ÷ (price + closing + repairs). Cash-on-cash = (NOI − loan payments) ÷ cash put in. DSCR = NOI ÷ loan payments. GRM = price ÷ yearly gross rent.',
          'Vacancy, maintenance and capital reserves are taken as shares of the gross rent; management as a share of the rent collected.',
          'Lenders on rental loans often ask for a DSCR of 1.20 to 1.25 or more. The 1% rule (monthly rent at least 1% of the price) is a quick screen, not a verdict.',
          'Before tax and before any rise in value. Amounts have no currency: enter all in the same one.',
        ] },
      options: [
        opt('price', 'Purchase price', 200000), opt('closing', 'Closing costs', 5000, { help: 'Stamp duty, legal and lender fees paid at purchase.' }), opt('repairs', 'Repairs before letting', 0),
        opt('downPct', 'Deposit (down payment)', 25, { unit: '%', max: 100 }), opt('ratePct', 'Interest rate', 7, { unit: '%/yr', step: 0.05 }), opt('years', 'Loan term', 30, { unit: 'years' }),
        opt('rent', 'Rent', 1800, { unit: '/month' }), opt('otherIncome', 'Other income', 0, { unit: '/month', help: 'Parking, laundry, storage.' }),
        opt('vacancyPct', 'Vacancy', 5, { unit: '% of rent' }), opt('maintenancePct', 'Maintenance and repairs', 5, { unit: '% of rent' }),
        opt('capexPct', 'Capital reserves (roof, boiler)', 5, { unit: '% of rent' }), opt('managementPct', 'Property management', 8, { unit: '% of rent collected' }),
        opt('tax', 'Property tax', 2400, { unit: '/yr' }), opt('insurance', 'Insurance', 1200, { unit: '/yr' }),
        opt('hoa', 'Service charge or HOA', 0, { unit: '/month' }), opt('utilities', 'Utilities paid by the owner', 0, { unit: '/month' }),
      ],
      run: ({ opt: o }) => {
        const price = num(o.price, 'the purchase price');
        if (!(price > 0)) throw new Error('The purchase price must be greater than zero.');
        const i: RentalInput = {
          price, closing: num(o.closing, 'the closing costs'), repairs: num(o.repairs, 'the repairs'), downPct: Math.min(100, num(o.downPct, 'the deposit')),
          ratePct: num(o.ratePct, 'the interest rate'), years: num(o.years, 'the loan term'), rent: num(o.rent, 'the rent'), otherIncome: num(o.otherIncome, 'other income'),
          vacancyPct: num(o.vacancyPct, 'the vacancy'), maintenancePct: num(o.maintenancePct, 'maintenance'), capexPct: num(o.capexPct, 'capital reserves'),
          managementPct: num(o.managementPct, 'management'), tax: num(o.tax, 'the property tax'), insurance: num(o.insurance, 'insurance'), hoa: num(o.hoa, 'the service charge'), utilities: num(o.utilities, 'utilities'),
        };
        if (i.downPct < 100 && !(i.years > 0)) throw new Error('The loan term must be greater than zero.');
        const r = rentalDeal(i);
        const summary: KvRow[] = [
          { label: 'Cap rate', value: pct(r.capRate), hint: 'NOI ÷ price' },
          { label: 'Monthly cash flow', value: money(r.cashFlow / 12), hint: `${money(r.cashFlow)} a year after the loan` },
          { label: 'Cash-on-cash return', value: pct(r.cashOnCash), hint: `Cash flow ÷ ${money(r.cashIn)} put in` },
          { label: 'Gross yield', value: pct(r.grossYield), hint: 'Yearly rent ÷ price' },
          { label: 'Net yield', value: pct(r.netYield), hint: 'NOI ÷ price, closing and repairs' },
          { label: 'Net operating income (NOI)', value: money(r.noi), hint: 'Per year, before the loan' },
          { label: 'Debt service coverage (DSCR)', value: isFinite(r.dscr) ? formatNumber(r.dscr, 2, 'plain') : 'No loan', hint: isFinite(r.dscr) ? (r.dscr >= 1.25 ? 'At or above the 1.25 many lenders ask for' : r.dscr >= 1 ? 'Covers the loan, below the 1.25 many lenders ask for' : 'NOI does not cover the loan payments') : undefined },
          { label: 'Gross rent multiplier (GRM)', value: formatNumber(r.grm, 2, 'plain'), hint: 'Price ÷ yearly gross rent' },
          { label: '1% rule', value: `${formatNumber(r.onePercent, 2, 'plain')}% of the price a month`, hint: r.onePercent >= 1 ? 'Passes' : 'Below 1%' },
          { label: 'Break-even occupancy', value: pct(r.breakEvenOccupancy), hint: 'Share of the year let to cover costs and the loan' },
          { label: 'Loan payment', value: money(r.payment), hint: `${money(r.loan)} borrowed` },
        ];
        const lines: (string | number)[][] = [
          ['Gross scheduled rent', money(r.gross / 12), money(r.gross)], ['Vacancy', money(-r.vacancy / 12), money(-r.vacancy)], ['Rent collected', money(r.effective / 12), money(r.effective)],
          ['Maintenance and repairs', money(-r.maintenance / 12), money(-r.maintenance)], ['Capital reserves', money(-r.capex / 12), money(-r.capex)],
          ['Property management', money(-r.management / 12), money(-r.management)], ['Tax, insurance, service charge, utilities', money(-r.fixedCosts / 12), money(-r.fixedCosts)],
          ['Net operating income', money(r.noi / 12), money(r.noi)], ['Loan payments', money(-r.debt / 12), money(-r.debt)], ['Cash flow', money(r.cashFlow / 12), money(r.cashFlow)],
        ];
        return { kind: 'multi', parts: [
          { title: 'Deal', output: { kind: 'kv', hero: true, rows: summary } },
          { title: 'Income and costs', output: { kind: 'table', columns: ['Line', 'Per month', 'Per year'], rows: lines, filename: 'rental-cash-flow.csv' } },
        ] };
      } },

    { id: 'home-loan-affordability', name: 'Home loan affordability', description: 'How much you can borrow and what home price that buys, from income and debts, with each country\'s usual lender rule (DTI, GDS/TDS, FOIR, income multiple).',
      keywords: ['home loan eligibility', 'mortgage affordability', 'how much house can i afford', 'foir calculator', 'dti calculator', 'debt to income', 'gds tds', 'borrowing power', 'loan eligibility'],
      help: {
        summary: 'Estimates the largest loan a lender is likely to offer, and the home price it buys with your deposit. Pick the region for its usual rule: debt-to-income in the US (28/36), GDS and TDS with the stress test in Canada (39/44), an income multiple in the UK (4.5 times), repayments as a share of income with a 3-point buffer in Australia, and FOIR with the RBI loan-to-value limits in India.',
        example: { input: 'United States, gross income 8,000 a month, other debts 500, tax and insurance 400, 6.5% for 30 years, deposit 60,000', output: 'Largest loan about 291,000 · Home price about 351,000', note: '28% of 8,000 = 2,240 for housing; 36% = 2,880 less 500 of debts = 2,380. The lower, 2,240, less 400 of tax and insurance leaves 1,840 for the loan payment.' },
        notes: [
          'These are typical lender rules, not law. Every lender sets its own limits; change any limit to match an offer you have.',
          'US, Canada and Australia use gross (before-tax) income. India\'s FOIR uses net take-home income.',
          'The result is an estimate before credit score, employment checks and fees.',
        ] },
      options: [
        regionOption(AFFORD_REGIONS, { help: 'Picks the lender rule usually used there. Starts on the region you picked last time, or the one in your browser\'s language settings.' }),
        opt('income', 'Monthly income', 8000, { help: 'Gross (before tax) for the US, Canada, UK and Australia; net take-home pay for India. Add co-borrowers\' income.' }),
        opt('debts', 'Other monthly debt payments', 500, { help: 'Car loans, card minimums, student loans, other EMIs.' }),
        opt('housing', 'Property tax, insurance and heating', 400, { unit: '/month', help: 'Counted with the loan payment in housing-cost ratios. Leave at 0 for India and the UK.', showIf: (o) => AFFORD_PRESETS[affordRegion(o)].rule === 'dti' }),
        opt('ratePct', 'Interest rate', 6.5, { unit: '%/yr', step: 0.05 }), opt('years', 'Loan term', 30, { unit: 'years' }),
        opt('down', 'Deposit (down payment)', 60000),
        opt('front', 'Housing costs at most', 28, { unit: '% of income', showIf: (o) => AFFORD_PRESETS[affordRegion(o)].rule === 'dti', help: 'Front-end ratio (GDS in Canada). Defaults to the region\'s usual figure when you change region.' }),
        opt('back', 'All debts at most', 36, { unit: '% of income', showIf: (o) => AFFORD_PRESETS[affordRegion(o)].rule === 'dti', help: 'Back-end ratio (TDS in Canada).' }),
        opt('multiple', 'Income multiple', 4.5, { step: 0.1, unit: '× yearly income', showIf: (o) => AFFORD_PRESETS[affordRegion(o)].rule === 'multiple' }),
        opt('foir', 'FOIR', 50, { unit: '% of net income', showIf: (o) => AFFORD_PRESETS[affordRegion(o)].rule === 'foir' }),
        { id: 'custom', label: 'Use my own limits', kind: 'toggle', help: 'Off: the region\'s usual limits are used, whatever the fields above say. On: the figures above are used.' },
      ],
      run: ({ opt: o }) => {
        const code = useRegion(o, AFFORD_REGIONS);
        const p = AFFORD_PRESETS[code];
        const m = moneyIn(code);
        const own = !!o.custom;
        const years = num(o.years, 'the loan term');
        if (!(years > 0)) throw new Error('The loan term must be greater than zero.');
        const a = affordability({
          rule: p.rule, income: num(o.income, 'your income'), debts: num(o.debts, 'your debts'), ratePct: num(o.ratePct, 'the interest rate'), years,
          housing: p.rule === 'dti' ? num(o.housing ?? 0, 'housing costs') : 0, down: num(o.down, 'the deposit'),
          front: own ? num(o.front, 'the housing limit') : p.front, back: own ? num(o.back, 'the debt limit') : p.back,
          multiple: own ? num(o.multiple, 'the income multiple') : p.multiple, foir: own ? num(o.foir, 'the FOIR') : p.foir,
          buffer: p.buffer, floor: p.floor, ltv: p.ltv,
        });
        const rows: KvRow[] = [
          { label: 'Largest loan', value: m(a.loan), hint: `Limited by the ${a.limitBy}` },
          { label: 'Home price with your deposit', value: m(a.price) },
          { label: 'Monthly loan payment', value: m(a.payment, 2), hint: `At ${pct(Number(o.ratePct))} over ${formatNumber(years, 0, 'plain')} years` },
        ];
        if (a.tested !== Number(o.ratePct)) rows.push({ label: 'Rate the lender tests', value: pct(a.tested), hint: `Payment at that rate ${m(a.testedPayment, 2)}` });
        if (p.rule === 'dti') rows.push(
          { label: 'Housing-cost ratio', value: pct(a.frontRatio, 1), hint: `Limit ${own ? o.front : p.front}%` },
          { label: 'Total-debt ratio', value: pct(a.backRatio, 1), hint: `Limit ${own ? o.back : p.back}%` });
        if (p.rule === 'foir') rows.push({ label: 'EMIs as a share of net income', value: pct(((a.payment + Number(o.debts)) / Number(o.income)) * 100, 1), hint: `Limit ${own ? o.foir : p.foir}%` });
        if (a.ltvCap !== undefined) rows.push({ label: 'Loan-to-value', value: pct((a.loan / a.price) * 100, 1), hint: 'The deposit is too small for a larger loan under the RBI limits' });
        rows.push({ label: 'Rule', value: `${p.terms}${own ? ' (your limits)' : ''}` }, ...p.notes.map((n) => ({ label: 'Note', value: n })),
          { label: 'Note', value: 'Typical lender rules, not law. Lenders apply their own limits and checks.' });
        return { kind: 'multi', parts: [
          { title: 'Affordability', output: { kind: 'kv', hero: true, rows } },
          { title: 'Sources', output: { kind: 'kv', rows: ratesRows(PROPERTY_AS_OF, p.sources, { code, chosen: o.region }) } },
        ] };
      } },

    { id: 'seller-net-sheet', name: 'Seller net sheet', description: 'What a seller walks away with after agent commission, closing costs, transfer tax and paying off the mortgage.',
      keywords: ['seller net proceeds', 'net sheet', 'home sale proceeds', 'closing costs seller', 'how much will i make selling my house', 'estate agent fees'],
      help: {
        summary: 'Takes the sale price and subtracts every cost of selling: agent commission, closing or conveyancing costs, any transfer tax the seller pays, credits and repairs agreed with the buyer, and the mortgage and other loans paid off at completion.',
        example: { input: 'Price 450,000, commission 5%, closing 1%, title and legal 1,500, payoff 260,000', output: 'Net to seller 161,500 · Selling costs 28,500 (6.33% of the price)' },
        notes: ['Who pays transfer tax and closing costs differs by country, state and contract. Enter only what you pay.', 'Capital gains tax on the sale is not included.'],
      },
      options: [
        opt('price', 'Sale price', 450000), opt('commissionPct', 'Agent commission', 5, { unit: '%', step: 0.1 }),
        opt('closingPct', 'Closing costs', 1, { unit: '% of price', step: 0.1 }), opt('closingFixed', 'Fixed fees (title, escrow, legal)', 1500),
        opt('transferPct', 'Transfer tax paid by the seller', 0, { unit: '%', step: 0.01 }),
        opt('payoff', 'Mortgage payoff', 260000), opt('liens', 'Other loans and liens', 0),
        opt('credits', 'Credits to the buyer', 0), opt('repairs', 'Repairs before sale', 0), opt('prorations', 'Prorated tax and charges owed', 0),
      ],
      run: ({ opt: o }) => {
        const s: SellerInput = { price: num(o.price, 'the sale price'), commissionPct: num(o.commissionPct, 'the commission'), closingPct: num(o.closingPct, 'closing costs'), closingFixed: num(o.closingFixed, 'fixed fees'),
          transferPct: num(o.transferPct, 'transfer tax'), payoff: num(o.payoff, 'the payoff'), liens: num(o.liens, 'other loans'), credits: num(o.credits, 'credits'), repairs: num(o.repairs, 'repairs'), prorations: num(o.prorations, 'prorations') };
        const r = sellerNet(s);
        return { kind: 'multi', parts: [
          { title: 'Net sheet', output: { kind: 'kv', hero: true, rows: [
            { label: 'Net to seller', value: money(r.net), hint: r.net < 0 ? 'The sale does not cover the costs and loans: you would bring money to closing' : undefined },
            { label: 'Selling costs', value: money(r.costs), hint: `${pct(r.costPct)} of the price` },
            { label: 'Loans paid off', value: money(r.debt) },
          ] } },
          { title: 'Breakdown', output: { kind: 'table', columns: ['Line', 'Amount'], filename: 'seller-net-sheet.csv', rows: [
            ['Sale price', money(s.price)], ['Agent commission', money(-r.commission)], ['Closing costs (percentage)', money(-r.closingShare)], ['Fixed fees', money(-s.closingFixed)],
            ['Transfer tax', money(-r.transfer)], ['Credits to the buyer', money(-s.credits)], ['Repairs', money(-s.repairs)], ['Prorations', money(-s.prorations)],
            ['Mortgage payoff', money(-s.payoff)], ['Other loans and liens', money(-s.liens)], ['Net to seller', money(r.net)],
          ] } },
        ] };
      } },

    { id: 'construction-cost-estimator', name: 'Construction cost and materials', description: 'Building cost from the floor area and a rate, with concrete, cement, bricks, tiles and paint quantities, in metric or imperial units.',
      keywords: ['construction cost calculator', 'house construction cost', 'building cost estimator', 'material calculator', 'brick calculator', 'cement calculator', 'concrete calculator', 'tile calculator', 'paint calculator', 'renovation cost'],
      help: {
        summary: 'Multiplies the built-up area by a cost rate for a first budget, then estimates the main materials: concrete for a slab with cement bags, sand and aggregate; bricks for the walls; floor tiles; and wall paint. Every rate, size and price can be changed.',
        steps: ['Choose metric or imperial units.', 'Enter the built-up area and your local cost per square metre or foot.', 'Enter the slab, wall, floor and paint areas, and the price of each material. Leave an area at 0 to skip that material.'],
        example: { input: 'Metric: slab 100 m² × 0.15 m, 1:1.5:3 mix; walls 120 m² of 190 × 90 mm bricks with 10 mm joints; 80 m² of 600 × 600 mm tiles; 300 m² painted twice at 10 m²/L; 5% waste', output: 'Concrete 15.75 m³ · cement 128 bags · bricks 6,300 · tiles 234 · paint 63 L' },
        notes: [
          'Concrete: dry volume = wet volume × 1.54, split by the mix (1:1.5:3 by default, about M20). A 50 kg cement bag is 0.0347 m³. In imperial units the slab volume is shown in cubic yards and the same mix is used.',
          'Bricks: wall face area ÷ ((brick length + joint) × (brick height + joint)), times the number of leaves (1 for a half-brick wall, 2 for a full-brick wall).',
          'Tiles: floor area ÷ tile area. Paint: area × coats ÷ coverage (about 10 m² per litre or 350 to 400 sq ft per US gallon a coat).',
          'Waste is added to every material. A first estimate, not a quantity survey: openings, lintels, reinforcement steel and finishes are not included.',
        ] },
      options: [
        { id: 'units', label: 'Units', kind: 'select', default: 'metric', choices: [{ value: 'metric', label: 'Metric (m, m², mm)' }, { value: 'imperial', label: 'Imperial (ft, sq ft, in)' }] },
        opt('area', 'Built-up area', 100, { help: 'In m² or sq ft.' }), opt('rate', 'Building cost per m² or sq ft', 1500, { help: 'Your local rate for the finish you want.' }),
        opt('waste', 'Waste allowance', 5, { unit: '%' }),
        opt('slabArea', 'Slab area', 100, { help: 'In m² or sq ft. 0 skips concrete.' }), opt('slabThick', 'Slab thickness', 150, { help: 'In mm or inches.', showIf: isMetric }),
        opt('slabThickIn', 'Slab thickness (inches)', 6, { showIf: (o) => !isMetric(o) }),
        { id: 'mix', label: 'Concrete mix (cement:sand:aggregate)', kind: 'select', default: '1:1.5:3', choices: [{ value: '1:1:2', label: '1:1:2 (about M25)' }, { value: '1:1.5:3', label: '1:1.5:3 (about M20)' }, { value: '1:2:4', label: '1:2:4 (about M15)' }, { value: '1:3:6', label: '1:3:6 (lean concrete)' }] },
        opt('cementPrice', 'Cement price per 50 kg bag', 8), opt('concretePrice', 'Ready-mix price per m³ or yd³ (optional)', 0, { help: 'Shows the cost if you buy ready-mixed concrete instead.' }),
        opt('wallArea', 'Brick wall area (one face)', 120, { help: 'In m² or sq ft. 0 skips bricks.' }),
        opt('brickL', 'Brick length', 190, { help: 'mm in metric (190 Indian modular, 215 UK), inches in imperial (7.625 US modular).', step: 0.125 }),
        opt('brickH', 'Brick height', 90, { help: 'mm in metric (90 Indian modular, 65 UK), inches in imperial (2.25 US modular).', step: 0.125 }),
        opt('joint', 'Mortar joint', 10, { help: 'mm in metric, inches in imperial (0.375).', step: 0.125 }),
        opt('leaves', 'Leaves (wall thickness in bricks)', 1, { step: 1, min: 1 }), opt('brickPrice', 'Price per brick', 0.15),
        opt('floorArea', 'Tiled floor area', 80, { help: 'In m² or sq ft. 0 skips tiles.' }),
        opt('tileL', 'Tile length', 600, { help: 'mm or inches.' }), opt('tileW', 'Tile width', 600, { help: 'mm or inches.' }), opt('tilePrice', 'Price per tile', 4),
        opt('paintArea', 'Painted area', 300, { help: 'In m² or sq ft. 0 skips paint.' }), opt('coats', 'Coats', 2, { step: 1, min: 1 }),
        opt('coverage', 'Coverage per coat', 10, { help: 'm² per litre in metric, sq ft per US gallon in imperial (about 350 to 400).' }), opt('paintPrice', 'Paint price per litre or gallon', 6),
      ],
      run: ({ opt: o }) => {
        const metric = isMetric(o);
        const waste = 1 + num(o.waste, 'the waste allowance') / 100;
        const toM2 = (v: number) => (metric ? v : v / SQFT_PER_M2);
        const toMm = (v: number) => (metric ? v : v * 25.4);
        const areaU = metric ? 'm²' : 'sq ft';
        const area = num(o.area, 'the built-up area'), rate = num(o.rate, 'the cost rate');
        const rows: (string | number)[][] = [];
        let materials = 0;
        const add = (item: string, qty: number, unit: string, price: number, note: string) => {
          const cost = qty * price; materials += cost;
          rows.push([item, formatNumber(qty, qty < 100 ? 2 : 0, 'intl'), unit, money(price), money(cost), note]);
        };
        const slab = toM2(num(o.slabArea, 'the slab area'));
        let volume = 0;
        if (slab > 0) {
          const thickM = metric ? num(o.slabThick, 'the slab thickness') / 1000 : (num(o.slabThickIn, 'the slab thickness') * 25.4) / 1000;
          volume = slab * thickM;
          const mix = String(o.mix ?? '1:1.5:3').split(':').map(Number);
          const c = concrete(volume * waste, mix);
          const volOut = metric ? volume * waste : (volume * waste) / 0.764554858;
          rows.push(['Concrete', formatNumber(volOut, 2, 'intl'), metric ? 'm³' : 'yd³', Number(o.concretePrice) > 0 ? money(Number(o.concretePrice)) : '', Number(o.concretePrice) > 0 ? money(volOut * Number(o.concretePrice)) : '', 'Ready-mix alternative; not added to the total']);
          add('Cement', Math.ceil(c.cementBags), '50 kg bags', num(o.cementPrice, 'the cement price'), `Mix ${o.mix}`);
          rows.push(['Sand', formatNumber(metric ? c.sandM3 : c.sandM3 / 0.764554858, 2, 'intl'), metric ? 'm³' : 'yd³', '', '', 'Price not included'],
            ['Aggregate', formatNumber(metric ? c.aggregateM3 : c.aggregateM3 / 0.764554858, 2, 'intl'), metric ? 'm³' : 'yd³', '', '', 'Price not included']);
        }
        const wall = toM2(num(o.wallArea, 'the wall area'));
        if (wall > 0) add('Bricks', Math.ceil(bricks(wall, toMm(num(o.brickL, 'the brick length')), toMm(num(o.brickH, 'the brick height')), toMm(num(o.joint, 'the joint')), Math.max(1, Math.round(num(o.leaves, 'the leaves')))) * waste), 'bricks', num(o.brickPrice, 'the brick price'), `${o.leaves} leaf, ${o.joint} joints`);
        const floor = toM2(num(o.floorArea, 'the floor area'));
        if (floor > 0) add('Floor tiles', Math.ceil(tiles(floor, toMm(num(o.tileL, 'the tile length')), toMm(num(o.tileW, 'the tile width'))) * waste), 'tiles', num(o.tilePrice, 'the tile price'), `${o.tileL} × ${o.tileW}`);
        const paintA = num(o.paintArea, 'the painted area');
        if (paintA > 0) {
          const cov = num(o.coverage, 'the coverage');
          if (!(cov > 0)) throw new Error('The paint coverage must be greater than zero.');
          add('Paint', Math.ceil(paintLitres(paintA, num(o.coats, 'the coats'), cov) * waste * 10) / 10, metric ? 'litres' : 'US gallons', num(o.paintPrice, 'the paint price'), `${o.coats} coats`);
        }
        return { kind: 'multi', parts: [
          { title: 'Estimate', output: { kind: 'kv', hero: true, rows: [
            { label: 'Building cost', value: money(area * rate), hint: `${formatNumber(area, 0, 'intl')} ${areaU} × ${money(rate)}` },
            { label: 'Materials listed', value: money(materials), hint: 'Cement, bricks, tiles and paint at your prices, with waste' },
            ...(volume > 0 ? [{ label: 'Slab concrete', value: metric ? `${formatNumber(volume * waste, 2, 'intl')} m³` : `${formatNumber((volume * waste) / 0.764554858, 2, 'intl')} yd³`, hint: 'Including waste' }] : []),
          ] } },
          { title: 'Materials', output: { kind: 'table', columns: ['Material', 'Quantity', 'Unit', 'Price each', 'Cost', 'Note'], rows, filename: 'materials.csv' } },
        ] };
      } },

    { id: 'stamp-duty-calculator', name: 'Stamp duty and transfer tax', description: 'Stamp duty on a home purchase: SDLT in England and Northern Ireland, Delhi stamp duty and registration, and transfer duty in New South Wales and Victoria.',
      keywords: ['stamp duty calculator', 'sdlt calculator', 'stamp duty land tax', 'transfer duty calculator', 'land transfer duty', 'property registration charges', 'delhi stamp duty', 'nsw stamp duty', 'victoria stamp duty', 'first time buyer stamp duty'],
      help: {
        summary: 'Works out the tax a buyer pays on a property purchase from the official rate tables: Stamp Duty Land Tax in England and Northern Ireland (first-time buyer relief, the 5% surcharge on additional homes and the 2% non-resident surcharge), stamp duty and registration fee in Delhi, and transfer duty in New South Wales and Victoria.',
        example: { input: 'United Kingdom, £295,000, standard purchase', output: 'SDLT £4,750', note: '0% on the first £125,000, 2% on the next £125,000 (£2,500) and 5% on the last £45,000 (£2,250).' },
        notes: [
          'Covered so far: England and Northern Ireland, Delhi, New South Wales and Victoria. Other Indian states, Scotland, Wales, other Australian states and US transfer taxes are not included because their official rate tables could not be checked.',
          'Residential purchases by individuals. Company purchases, exemptions, first home buyer grants and foreign buyer surcharges in Australia are not applied.',
          'Every result shows the date the rates were checked and the official source. Check it before you exchange contracts.',
        ] },
      options: [
        regionOption(STAMP_REGIONS),
        opt('price', 'Purchase price', 295000),
        { id: 'buyer', label: 'Buyer', kind: 'select', default: 'standard', showIf: (o) => stampRegion(o) === 'GB',
          choices: [{ value: 'standard', label: 'Moving home or other purchase' }, { value: 'first-time', label: 'First-time buyer' }, { value: 'additional', label: 'Additional property (second home, buy-to-let)' }] },
        { id: 'nonResident', label: 'Buyer is not a UK resident', kind: 'toggle', showIf: (o) => stampRegion(o) === 'GB', help: 'Not in the UK for at least 183 days in the 12 months before buying.' },
        { id: 'inState', label: 'State', kind: 'select', default: 'DL', choices: [{ value: 'DL', label: 'Delhi' }], showIf: (o) => stampRegion(o) === 'IN', help: 'Other states are added once their official rates are checked.' },
        { id: 'gender', label: 'Buyer', kind: 'select', default: 'male', choices: [{ value: 'male', label: 'Man' }, { value: 'female', label: 'Woman' }], showIf: (o) => stampRegion(o) === 'IN' },
        opt('circle', 'Circle rate value', 0, { help: 'The government value of the property. Duty is charged on the higher of this and the price.', showIf: (o) => stampRegion(o) === 'IN' }),
        { id: 'auState', label: 'State', kind: 'select', default: 'NSW', choices: [{ value: 'NSW', label: 'New South Wales' }, { value: 'VIC', label: 'Victoria' }], showIf: (o) => stampRegion(o) === 'AU' },
        { id: 'ppr', label: 'Principal place of residence (Victoria)', kind: 'toggle', showIf: (o) => stampRegion(o) === 'AU' && o.auState === 'VIC', help: 'The concession applies to homes up to $550,000 that you will live in.' },
        { id: 'residential', label: 'Residential land', kind: 'toggle', default: true, showIf: (o) => stampRegion(o) === 'AU' && o.auState !== 'VIC', help: 'Premium property duty above $3.87 million applies to residential land only.' },
      ],
      run: ({ opt: o }) => {
        const code = useRegion(o, STAMP_REGIONS);
        const m = moneyIn(code);
        const price = num(o.price, 'the purchase price');
        if (price < 0) throw new Error('The price cannot be negative.');
        let rows: KvRow[] = [], table: Output | null = null, sources = SDLT_SOURCES;
        if (code === 'GB') {
          const r = sdlt(price, (['standard', 'first-time', 'additional'].includes(o.buyer) ? o.buyer : 'standard') as SdltBuyer, !!o.nonResident);
          rows = [
            { label: 'Stamp Duty Land Tax', value: m(r.tax), hint: price > 0 ? `${pct((r.tax / price) * 100)} of the price` : undefined },
            ...(r.firstTimeRelief ? [{ label: 'First-time buyer relief', value: `Saves ${m(sdlt(price, 'standard', !!o.nonResident).tax - r.tax)}` }] : []),
            ...(r.reliefLost ? [{ label: 'First-time buyer relief', value: 'Not available', hint: 'The price is over £500,000, so standard rates apply' }] : []),
            ...(r.surcharge ? [{ label: 'Surcharge on every band', value: `${r.surcharge} points` }] : []),
            { label: 'Covers', value: 'England and Northern Ireland' },
          ];
          table = { kind: 'table', columns: ['Part of the price', 'Rate', 'Tax'], filename: 'sdlt.csv',
            rows: r.rows.map((x) => [`${m(x.band.from)} to ${isFinite(x.band.to) ? m(x.band.to) : 'above'}`, `${x.band.rate}%`, m(x.tax)]) };
        } else if (code === 'IN') {
          const r = delhiDuty(price, num(o.circle ?? 0, 'the circle rate value'), o.gender === 'female' ? 'female' : 'male');
          sources = DELHI_SOURCES;
          rows = [
            { label: 'Stamp duty and registration', value: m(r.total) },
            { label: 'Stamp duty', value: m(r.duty), hint: `${r.rate}% of ${m(r.base)}` },
            { label: 'Registration fee', value: m(r.registration), hint: '1% plus ₹100 pasting fee' },
            { label: 'Charged on', value: m(r.base), hint: 'The higher of the price and the circle rate value' },
            { label: 'Covers', value: 'Delhi (sale, conveyance or gift deed)' },
          ];
        } else {
          const vic = o.auState === 'VIC';
          sources = vic ? VIC_SOURCES : NSW_SOURCES;
          const r = vic ? vicDuty(price, !!o.ppr) : nswDuty(price, o.residential !== false);
          const b = r.band;
          rows = [
            { label: 'Transfer duty', value: m(Math.round(r.duty)), hint: price > 0 ? `${pct((r.duty / price) * 100)} of the price` : undefined },
            { label: 'Band', value: b.whole ? `${b.rate}% of the whole value` : `${m(b.base)} + ${b.rate}% of the value over ${m(b.over)}` },
            ...('concession' in r && o.ppr ? [{ label: 'Principal place of residence concession', value: r.concession ? 'Applied' : 'Not available above $550,000' }] : []),
            { label: 'Covers', value: vic ? 'Victoria' : 'New South Wales, 2026-27 rates' },
          ];
        }
        return { kind: 'multi', parts: [
          { title: 'Duty', output: { kind: 'kv', hero: true, rows } },
          ...(table ? [{ title: 'Bands', output: table }] : []),
          { title: 'Sources', output: { kind: 'kv', rows: ratesRows(PROPERTY_AS_OF, sources, { code, chosen: o.region }) } },
        ] };
      } },
  ],
});
