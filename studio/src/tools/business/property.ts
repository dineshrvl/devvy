import { defineTool, type OptionSpec } from '~/core/types';
import { regionOption, resolveRegion } from '~/tools/_shared/regions';
import { AFFORD_PRESETS, AFFORD_REGIONS, STAMP_REGIONS } from '~/tools/_shared/regions/property';

// ---- Screen -------------------------------------------------------------------------------------------------

export const opt = (id: string, label: string, def: number, extra: Partial<{ unit: string; help: string; step: number; min: number; max: number; showIf: (o: Record<string, any>) => boolean }> = {}): OptionSpec =>
  ({ id, label, kind: 'number', default: def, min: extra.min ?? 0, ...extra }) as OptionSpec;

export const affordRegion = (o: Record<string, any>) => resolveRegion(o.region, AFFORD_REGIONS);
export const stampRegion = (o: Record<string, any>) => resolveRegion(o.region, STAMP_REGIONS);
export const isMetric = (o: Record<string, any>) => o.units !== 'imperial';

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
      run: async (ctx) => (await import('./_propertyRun')).runRentalPropertyCalculator(ctx) },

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
      run: async (ctx) => (await import('./_propertyRun')).runHomeLoanAffordability(ctx) },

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
      run: async (ctx) => (await import('./_propertyRun')).runSellerNetSheet(ctx) },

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
      run: async (ctx) => (await import('./_propertyRun')).runConstructionCostEstimator(ctx) },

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
      run: async (ctx) => (await import('./_propertyRun')).runStampDutyCalculator(ctx) },
  ],
});
