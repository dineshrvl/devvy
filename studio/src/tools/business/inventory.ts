import { defineTool } from '~/core/types';

// ---- Shipping -----------------------------------------------------------------------------------------------
/** Volumetric divisors: cubic length per unit of weight, in the units the carrier states them. */
export const DIVISORS: Record<string, { label: string; value: number; len: 'cm' | 'in'; wt: 'kg' | 'lb'; source: string }> = {
  'cm-5000': { label: '5000 cm³/kg: express (DHL Express, FedEx, UPS international)', value: 5000, len: 'cm', wt: 'kg', source: 'FedEx: dimensional factor 5,000 cm³/kg (fedex.com)' },
  'cm-6000': { label: '6000 cm³/kg: air freight (IATA) and many domestic couriers', value: 6000, len: 'cm', wt: 'kg', source: 'IATA air cargo volume ratio 1:6000 (industry standard; not checked on iata.org)' },
  'cm-4000': { label: '4000 cm³/kg: some road and economy services', value: 4000, len: 'cm', wt: 'kg', source: 'Carrier-specific; check your rate card' },
  'in-139': { label: '139 in³/lb: FedEx and UPS in the US (daily rates)', value: 139, len: 'in', wt: 'lb', source: 'FedEx: 139 in³/lb; UPS: 139 for daily rates (ups.com developer support)' },
  'in-166': { label: '166 in³/lb: UPS retail rates, USPS', value: 166, len: 'in', wt: 'lb', source: 'UPS: 166 for retail rates (ups.com developer support); USPS not checked' },
};

export const LEN_CHOICES = [{ value: 'cm', label: 'cm' }, { value: 'in', label: 'inches' }];
export const WT_CHOICES = [{ value: 'kg', label: 'kg' }, { value: 'lb', label: 'lb' }];
const CARRIER = (o: Record<string, unknown>) => o.carrier === 'ups' || o.carrier === 'fedex';
const GENERIC = (o: Record<string, unknown>) => !CARRIER(o);
export const SERVICE = [90, 95, 97.5, 98, 99, 99.5, 99.9].map((v) => ({ value: String(v), label: `${v}%` }));

export default defineTool({
  id: 'inventory-shipping', name: 'Inventory and Shipping Calculators', category: 'business', icon: 'PackageSearch',
  description: 'Reorder point, safety stock, economic order quantity (EOQ), volumetric and chargeable weight for courier divisors, UPS and FedEx billable weight with handling triggers, an LTL freight class estimate from density, the EU packaging empty-space check, and CBM with a container fill estimate for 20 ft, 40 ft and 40 ft high cube.',
  keywords: ['inventory', 'stock', 'shipping', 'freight', 'logistics', 'warehouse', 'parcel', 'packaging'],
  modes: [
    { id: 'reorder-point', name: 'Reorder point', description: 'Stock level at which to place the next order.',
      keywords: ['reorder point calculator', 'rop', 'reorder level', 'when to reorder', 'min stock level'],
      help: {
        summary: 'Reorder point = average daily demand × lead time in days + safety stock. When stock on hand (plus anything already on order) falls to this level, place the next order.',
        example: { input: 'Demand 20 a day, lead time 5 days, safety stock 33', output: 'Reorder point 133 units' },
        notes: ['Use the Safety stock mode to work out the safety stock from a service level.', 'Use the same unit of time for demand and lead time.'],
      },
      options: [
        { id: 'demand', label: 'Average demand per day', kind: 'number', default: 20, min: 0, unit: 'units' },
        { id: 'lead', label: 'Lead time', kind: 'number', default: 5, min: 0, unit: 'days' },
        { id: 'safety', label: 'Safety stock', kind: 'number', default: 33, min: 0, unit: 'units' },
        { id: 'onhand', label: 'Stock on hand and on order (optional)', kind: 'number', min: 0, unit: 'units' },
      ],
      run: async (ctx) => (await import('./_inventoryRun')).runReorderPoint(ctx) },
    { id: 'safety-stock', name: 'Safety stock', description: 'Buffer stock for a target service level (z-score), from demand and lead-time variability.',
      keywords: ['safety stock formula', 'safety stock calculator', 'service level', 'z score inventory', 'buffer stock'],
      help: {
        summary: 'Safety stock covers demand above average during the lead time. With demand variability only: z × σ(daily demand) × √(lead time). With lead time variability too: z × √(lead time × σd² + average demand² × σL²). The z-score comes from the service level: the chance of not running out in a cycle (95% is z = 1.645).',
        example: { input: '95% service level, σ of daily demand 10, lead time 4 days', output: 'Safety stock 33 units (z 1.645 × 10 × √4 = 32.9)' },
        notes: ['The formulas assume demand is roughly normally distributed and days are independent. For lumpy or seasonal demand, treat the result as a starting point.', 'The max-minus-average method needs no statistics: (maximum daily demand × longest lead time) − (average daily demand × average lead time).'],
      },
      options: [
        { id: 'method', label: 'Method', kind: 'select', default: 'demand', choices: [{ value: 'demand', label: 'Demand varies (z × σd × √L)' }, { value: 'both', label: 'Demand and lead time vary' }, { value: 'maxavg', label: 'Max minus average (no statistics)' }] },
        { id: 'service', label: 'Service level', kind: 'select', default: '95', choices: SERVICE, showIf: (o) => o.method !== 'maxavg' },
        { id: 'demand', label: 'Average demand per day', kind: 'number', default: 20, min: 0, unit: 'units' },
        { id: 'demandSd', label: 'Standard deviation of daily demand', kind: 'number', default: 10, min: 0, unit: 'units', showIf: (o) => o.method !== 'maxavg' },
        { id: 'lead', label: 'Average lead time', kind: 'number', default: 4, min: 0, unit: 'days' },
        { id: 'leadSd', label: 'Standard deviation of lead time', kind: 'number', default: 1, min: 0, unit: 'days', showIf: (o) => o.method === 'both' },
        { id: 'maxDemand', label: 'Maximum daily demand', kind: 'number', default: 35, min: 0, unit: 'units', showIf: (o) => o.method === 'maxavg' },
        { id: 'maxLead', label: 'Longest lead time', kind: 'number', default: 6, min: 0, unit: 'days', showIf: (o) => o.method === 'maxavg' },
      ],
      run: async (ctx) => (await import('./_inventoryRun')).runSafetyStock(ctx) },
    { id: 'eoq-calculator', name: 'Economic order quantity (EOQ)', description: 'Order size that minimises ordering plus holding cost.',
      keywords: ['eoq calculator', 'eoq formula', 'economic order quantity', 'optimal order quantity', 'wilson formula'],
      help: {
        summary: 'EOQ = √(2 × annual demand × cost per order ÷ holding cost per unit per year). At this order size the yearly cost of placing orders equals the yearly cost of holding stock, and their total is lowest.',
        example: { input: 'Annual demand 1000, cost per order 10, holding cost 0.50 per unit a year', output: 'EOQ 200 units, 5 orders a year, total cost 100.00' },
        notes: ['Holding cost can be entered as a percentage of the unit cost (often 20 to 30% a year: storage, capital, insurance, shrinkage).', 'EOQ assumes steady demand, a fixed cost per order and no quantity discounts.'],
      },
      options: [
        { id: 'demand', label: 'Annual demand', kind: 'number', default: 1000, min: 0, unit: 'units' },
        { id: 'order', label: 'Cost per order', kind: 'number', default: 10, min: 0 },
        { id: 'holdBy', label: 'Holding cost given as', kind: 'select', default: 'amount', choices: [{ value: 'amount', label: 'Amount per unit per year' }, { value: 'pct', label: 'Percentage of unit cost per year' }] },
        { id: 'hold', label: 'Holding cost per unit per year', kind: 'number', default: 0.5, min: 0, showIf: (o) => o.holdBy !== 'pct' },
        { id: 'unitCost', label: 'Unit cost', kind: 'number', default: 2.5, min: 0, showIf: (o) => o.holdBy === 'pct' },
        { id: 'holdPct', label: 'Holding cost', kind: 'number', default: 20, min: 0, unit: '% a year', showIf: (o) => o.holdBy === 'pct' },
      ],
      run: async (ctx) => (await import('./_inventoryRun')).runEoqCalculator(ctx) },
    { id: 'volumetric-weight', name: 'Volumetric and chargeable weight', description: 'Dimensional weight for courier divisors (5000, 6000, 139, 166) and the weight you are charged for. For UPS and FedEx: billable weight with the Additional Handling, Large Package and Oversize triggers and the minimum billable weight they bring.',
      keywords: ['volumetric weight calculator', 'dimensional weight calculator', 'dim weight', 'volumetric', 'chargeable weight', 'billable weight', 'courier weight', 'dhl volumetric weight', 'fedex dimensional weight', 'ups dim weight', 'air freight chargeable weight', 'AHS', 'additional handling surcharge', 'large package surcharge', 'oversize charge', 'minimum billable weight', 'length plus girth'],
      help: {
        summary: 'Couriers charge for the greater of the actual weight and the volumetric (dimensional) weight. Volumetric weight = length × width × height ÷ divisor. Express services use 5000 cm³/kg, air freight 6000, and US domestic services 139 or 166 in³/lb. Choose UPS or FedEx to round the sides as the carrier does, see every handling and size trigger the package trips with the measured value against the limit, and apply the minimum billable weight a size trigger brings.',
        example: { input: '60 × 40 × 40 cm, 12 kg, divisor 5000', output: 'Chargeable weight 19.5 kg (volumetric 19.2 kg, rounded up to the next 0.5 kg)' },
        notes: ['Divisors differ by carrier, service and contract. Check your rate card; choose Custom to enter yours.', 'Measure the longest points of the box, including bulges. Carriers round each dimension up to the next whole cm or inch.', 'The divisor works in its own units: dimensions in inches with a cm divisor (or the reverse) are converted first.',
          'UPS and FedEx (U.S. domestic package services): a 50 × 10 × 8 in box of 12 lb with UPS on 20 December 2026 has dimensional weight 29 lb (4,000 in³ ÷ 139). Its longest side, 50 in over the 48 in limit, trips Additional Handling, so the 40 lb minimum billable weight applies: billable weight 40 lb. Trimming the longest side by 2 in avoids it.',
          'The carrier rules are dated tables: the ship date picks the version in force that day, so an older quote still gives the same answer. Each result names the version, its source and how it was checked. A change that could not be read on the carrier\'s own page is shown as reported and not applied.',
          'It shows triggers and billable weight, not prices: surcharge amounts, zones and contract terms are in your rate card. Not affiliated with UPS or FedEx.'],
      },
      options: [
        { id: 'carrier', label: 'Carrier rules', kind: 'select', default: 'generic', choices: [{ value: 'generic', label: 'Any carrier: divisor only' }, { value: 'ups', label: 'UPS, U.S. domestic: with handling and size triggers' }, { value: 'fedex', label: 'FedEx, U.S. domestic: with handling and size triggers' }] },
        { id: 'len', label: 'Dimensions in', kind: 'select', default: 'cm', choices: LEN_CHOICES },
        { id: 'l', label: 'Length', kind: 'number', default: 60, min: 0 },
        { id: 'w', label: 'Width', kind: 'number', default: 40, min: 0 },
        { id: 'h', label: 'Height', kind: 'number', default: 40, min: 0 },
        { id: 'wt', label: 'Weight in', kind: 'select', default: 'kg', choices: WT_CHOICES },
        { id: 'actual', label: 'Actual weight per box', kind: 'number', default: 12, min: 0 },
        { id: 'ship', label: 'Ship date', kind: 'date', docDefault: 'today', showIf: CARRIER, help: 'Picks the rule version in force that day. Blank means today.' },
        { id: 'ownDivisor', label: 'Dimensional divisor', kind: 'number', default: 139, min: 1, unit: 'in³/lb', showIf: CARRIER, help: '139 is the published divisor of both carriers. Change it only if your contract has another.' },
        { id: 'boxes', label: 'Boxes', kind: 'number', default: 1, min: 1, step: 1, showIf: GENERIC },
        { id: 'divisor', label: 'Divisor', kind: 'select', default: 'cm-5000', showIf: GENERIC, choices: [...Object.entries(DIVISORS).map(([value, d]) => ({ value, label: d.label })), { value: 'custom', label: 'Custom' }] },
        { id: 'custom', label: 'Custom divisor', kind: 'number', default: 5000, min: 1, showIf: (o) => GENERIC(o) && o.divisor === 'custom', help: 'In cm³ per kg when dimensions are in cm, in³ per lb when in inches.' },
        { id: 'round', label: 'Round up to', kind: 'select', default: '0.5', showIf: GENERIC, choices: [{ value: '0', label: 'No rounding' }, { value: '0.5', label: 'Next 0.5 (kg or lb)' }, { value: '1', label: 'Next whole kg or lb' }] },
      ],
      run: async (ctx) => (CARRIER(ctx.opt) ? (await import('./_logisticsRun')).runParcelCarrier(ctx) : (await import('./_inventoryRun')).runVolumetricWeight(ctx)) },
    { id: 'freight-class-density', name: 'Freight class (density estimate)', description: 'Density of LTL handling units in pounds per cubic foot and the class the NMFC density scale gives for it: an estimate, since the NMFC item for the commodity governs.',
      keywords: ['freight class calculator', 'NMFC', 'nmfc class', 'ltl freight class', 'density calculator', 'pcf', 'pounds per cubic foot', 'freight density', 'ltl density class', 'class 50', 'class 92.5', 'pallet density'],
      help: {
        summary: 'Density = weight ÷ cubic feet, where cubic feet = length × width × height in inches ÷ 1,728. The density is looked up, unrounded, on the NMFC density scale in force on the ship date (13 subs from 19 July 2025). The result is a density-based estimate, not the shipment\'s NMFC class.',
        example: { input: '48 × 40 × 45 in, 450 lb, one handling unit', output: 'Density 9 lb/ft³, class 100 (density-based estimate)' },
        notes: ['The density scale settles the class only for commodities whose NMFC item uses that scale. Handling, stowability, liability or provisions of the commodity\'s own item can give a different class, so this does not replace an NMFC item lookup.',
          'Measure the finished handling unit as tendered: greatest length, width and height including the pallet, packaging and anything that sticks out, and weight including the pallet and packaging.',
          'A density exactly on a breakpoint takes the denser sub: 10 lb/ft³ is class 92.5, 35 is class 55 and 50 is class 50.',
          'The scale is a dated table with its source; a ship date before 19 July 2025 uses the earlier 11-sub scale. Not affiliated with NMFTA.'],
      },
      options: [
        { id: 'len', label: 'Dimensions in', kind: 'select', default: 'in', choices: [...LEN_CHOICES].reverse() },
        { id: 'wt', label: 'Weight in', kind: 'select', default: 'lb', choices: [...WT_CHOICES].reverse() },
        { id: 'units', label: 'Handling units', kind: 'text', multiline: true, default: '48 x 40 x 45, 450, 1', placeholder: '48 x 40 x 45, 450, 2', help: 'One per line: length x width x height, weight of one unit, count. Include the pallet, packaging and projections.' },
        { id: 'date', label: 'Ship date', kind: 'date', docDefault: 'today', help: 'Picks the version of the scale in force that day. Blank means today.' },
      ],
      run: async (ctx) => (await import('./_logisticsRun')).runFreightClass(ctx) },
    { id: 'packaging-empty-space', name: 'EU packaging empty space (PPWR)', description: 'Empty space ratio of grouped, transport or e-commerce packaging against the 50% maximum of Regulation (EU) 2025/40, Article 24, with void fill counted as empty space.',
      keywords: ['PPWR', 'empty space ratio', 'packaging and packaging waste regulation', 'regulation 2025/40', 'article 24', 'void fill', 'e-commerce packaging', 'excessive packaging', 'box fill', 'right-size packaging', 'packaging minimisation'],
      help: {
        summary: 'Empty space = total volume of the packaging − volume of the sales packaging inside it. Empty space ratio = empty space ÷ total volume of the packaging. Article 24(1) of Regulation (EU) 2025/40 sets a maximum of 50% for grouped, transport and e-commerce packaging.',
        example: { input: 'Box 40 × 30 × 20 cm holding two items of 20 × 15 × 10 cm', output: 'Empty space ratio 75%: fail against the 50% maximum' },
        notes: ['Void fill counts as empty space (Article 24(3)): paper cuttings, air cushions, bubble wraps, sponge and foam fillers, wood wool, polystyrene or Styrofoam chips. List only the sales packaging, not the fill.',
          'The maximum applies by 1 January 2030, or 3 years after the implementing act on the calculation method enters into force, whichever is the latest. The Commission is to adopt that act by 12 February 2028.',
          'Sales packaging used as e-commerce packaging and reusable packaging within a system of re-use are exempt (Article 24(5)).',
          'A calculation aid, not legal advice: the implementing act may define how the volumes are measured, with allowances for irregular shapes, several items, liquids, fragile contents and label space.'],
      },
      options: [
        { id: 'len', label: 'Dimensions in', kind: 'select', default: 'cm', choices: [...LEN_CHOICES, { value: 'mm', label: 'mm' }] },
        { id: 'l', label: 'Packaging length', kind: 'number', default: 40, min: 0 },
        { id: 'w', label: 'Packaging width', kind: 'number', default: 30, min: 0 },
        { id: 'h', label: 'Packaging height', kind: 'number', default: 20, min: 0 },
        { id: 'contents', label: 'Sales packaging inside', kind: 'text', multiline: true, default: '20 x 15 x 10, 2', placeholder: '20 x 15 x 10, 2', help: 'One per line: length x width x height, quantity. Leave out void fill: it counts as empty space.' },
      ],
      run: async (ctx) => (await import('./_logisticsRun')).runEmptySpace(ctx) },
    { id: 'cbm-calculator', name: 'CBM and container load', description: 'Cubic metres of a shipment and how many cartons fit a 20 ft, 40 ft or 40 ft high cube container.',
      keywords: ['cbm calculator', 'container load calculator', 'cubic meter calculator', 'how many cartons in a container', '20ft container cbm', '40ft container', 'lcl', 'freight cbm'],
      help: {
        summary: 'CBM (cubic metres) = length × width × height in metres × number of cartons. The container estimate shows how full a 20 ft, 40 ft and 40 ft high cube would be, and how many of these cartons fit by straight stacking in the best orientation.',
        example: { input: '500 cartons of 60 × 40 × 40 cm, 12 kg each', output: 'Total 48 CBM, 6,000 kg. 20 ft: does not fit (33.2 m³). 40 ft: 71% full by volume' },
        notes: [
          'Container sizes are typical inside dimensions of ISO dry containers; each shipping line\'s spec differs slightly. Payload limits vary too, and road weight limits can be lower.',
          'Real loads rarely use more than 85 to 90% of the volume because of gaps, pallets and dunnage; the fill estimate shows the volume share and the stacking count side by side.',
          'Sea freight LCL is charged per revenue ton: the greater of CBM and tonnes (1 CBM = 1,000 kg).',
        ],
      },
      options: [
        { id: 'len', label: 'Dimensions in', kind: 'select', default: 'cm', choices: [...LEN_CHOICES, { value: 'm', label: 'metres' }] },
        { id: 'l', label: 'Carton length', kind: 'number', default: 60, min: 0 },
        { id: 'w', label: 'Carton width', kind: 'number', default: 40, min: 0 },
        { id: 'h', label: 'Carton height', kind: 'number', default: 40, min: 0 },
        { id: 'qty', label: 'Cartons', kind: 'number', default: 500, min: 1, step: 1 },
        { id: 'wt', label: 'Weight in', kind: 'select', default: 'kg', choices: WT_CHOICES },
        { id: 'weight', label: 'Weight per carton', kind: 'number', default: 12, min: 0 },
        { id: 'upright', label: 'Keep cartons upright (this side up)', kind: 'toggle', default: false },
      ],
      run: async (ctx) => (await import('./_inventoryRun')).runCbmCalculator(ctx) },
  ],
});
