import { defineTool, type KvRow } from '~/core/types';
import { fmt, num } from '~/tools/_shared/files';

// ---- Inventory ----------------------------------------------------------------------------------------------
/** Inverse of the standard normal distribution (Acklam's rational approximation, relative error below 1.2e-9). */
export function normInv(p: number): number {
  if (!(p > 0 && p < 1)) throw new Error('The service level must be between 0 and 100%.');
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.383577518672690e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425, hi = 1 - lo;
  if (p < lo) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > hi) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const q = p - 0.5, r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/** Safety stock. `demandSd` per period, `lead` and `leadSd` in the same periods. */
export function safetyStock(o: { method: 'demand' | 'both' | 'maxavg'; service: number; demand: number; demandSd: number; lead: number; leadSd: number; maxDemand: number; maxLead: number }) {
  if (o.method === 'maxavg') return { z: NaN, units: Math.max(0, o.maxDemand * o.maxLead - o.demand * o.lead) };
  const z = normInv(o.service / 100);
  const sigma = o.method === 'both' ? Math.sqrt(o.lead * o.demandSd ** 2 + o.demand ** 2 * o.leadSd ** 2) : o.demandSd * Math.sqrt(o.lead);
  return { z, units: Math.max(0, z * sigma), sigma };
}
export const reorderPoint = (demand: number, lead: number, safety: number) => demand * lead + safety;
export function eoq(annualDemand: number, orderCost: number, holdingCost: number) {
  if (!(holdingCost > 0)) throw new Error('The holding cost must be greater than zero.');
  const q = Math.sqrt((2 * annualDemand * orderCost) / holdingCost);
  const orders = q ? annualDemand / q : 0;
  return { q, orders, ordering: orders * orderCost, holding: (q / 2) * holdingCost, total: orders * orderCost + (q / 2) * holdingCost };
}

// ---- Shipping -----------------------------------------------------------------------------------------------
/** Volumetric divisors: cubic length per unit of weight, in the units the carrier states them. */
export const DIVISORS: Record<string, { label: string; value: number; len: 'cm' | 'in'; wt: 'kg' | 'lb'; source: string }> = {
  'cm-5000': { label: '5000 cm³/kg: express (DHL Express, FedEx, UPS international)', value: 5000, len: 'cm', wt: 'kg', source: 'FedEx: dimensional factor 5,000 cm³/kg (fedex.com)' },
  'cm-6000': { label: '6000 cm³/kg: air freight (IATA) and many domestic couriers', value: 6000, len: 'cm', wt: 'kg', source: 'IATA air cargo volume ratio 1:6000 (industry standard; not checked on iata.org)' },
  'cm-4000': { label: '4000 cm³/kg: some road and economy services', value: 4000, len: 'cm', wt: 'kg', source: 'Carrier-specific; check your rate card' },
  'in-139': { label: '139 in³/lb: FedEx and UPS in the US (daily rates)', value: 139, len: 'in', wt: 'lb', source: 'FedEx: 139 in³/lb; UPS: 139 for daily rates (ups.com developer support)' },
  'in-166': { label: '166 in³/lb: UPS retail rates, USPS', value: 166, len: 'in', wt: 'lb', source: 'UPS: 166 for retail rates (ups.com developer support); USPS not checked' },
};
const CM_PER_IN = 2.54, KG_PER_LB = 0.45359237;
export const toCm = (v: number, unit: string) => (unit === 'in' ? v * CM_PER_IN : unit === 'm' ? v * 100 : v);
export const toKg = (v: number, unit: string) => (unit === 'lb' ? v * KG_PER_LB : v);

/** Volumetric weight in kg for one box (dimensions in cm), with a divisor stated in cm/kg or in/lb. */
export function volumetricKg(l: number, w: number, h: number, divisor: { value: number; len: 'cm' | 'in'; wt: 'kg' | 'lb' }): number {
  if (divisor.len === 'cm') return (l * w * h) / divisor.value;
  const lb = (l / CM_PER_IN) * (w / CM_PER_IN) * (h / CM_PER_IN) / divisor.value;
  return lb * KG_PER_LB;
}
/** Rounds a weight up to the next step (0.5 kg, 1 lb...). */
export const roundUp = (v: number, step: number) => (step > 0 ? Math.ceil(v / step - 1e-9) * step : v);

/** ISO dry containers: typical inside dimensions (m) and payload (kg). Lines and builds vary. */
export const CONTAINERS = [
  { id: '20', name: '20 ft standard', l: 5.898, w: 2.352, h: 2.393, payload: 28200 },
  { id: '40', name: '40 ft standard', l: 12.032, w: 2.352, h: 2.393, payload: 26700 },
  { id: '40hc', name: '40 ft high cube', l: 12.032, w: 2.352, h: 2.698, payload: 26500 },
];
/** Most whole cartons that fit by simple stacking, trying the six orientations (no mixed orientations). */
export function cartonsThatFit(box: [number, number, number], space: [number, number, number], upright = false): number {
  const [a, b, c] = box;
  const orientations: [number, number, number][] = upright ? [[a, b, c], [b, a, c]] : [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]];
  return Math.max(...orientations.map(([x, y, z]) => Math.floor(space[0] / x + 1e-9) * Math.floor(space[1] / y + 1e-9) * Math.floor(space[2] / z + 1e-9)));
}

const LEN_CHOICES = [{ value: 'cm', label: 'cm' }, { value: 'in', label: 'inches' }];
const WT_CHOICES = [{ value: 'kg', label: 'kg' }, { value: 'lb', label: 'lb' }];
const SERVICE = [90, 95, 97.5, 98, 99, 99.5, 99.9].map((v) => ({ value: String(v), label: `${v}%` }));

export default defineTool({
  id: 'inventory-shipping', name: 'Inventory and Shipping Calculators', category: 'business', icon: 'PackageSearch',
  description: 'Reorder point, safety stock, economic order quantity (EOQ), volumetric and chargeable weight for courier divisors, and CBM with a container fill estimate for 20 ft, 40 ft and 40 ft high cube.',
  keywords: ['inventory', 'stock', 'shipping', 'freight', 'logistics', 'warehouse'],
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
      run: ({ opt }) => {
        const demand = num(opt.demand, 'the demand'), lead = num(opt.lead, 'the lead time'), safety = num(opt.safety, 'the safety stock');
        const rop = reorderPoint(demand, lead, safety);
        const rows: KvRow[] = [
          { label: 'Reorder point', value: `${fmt(Math.ceil(rop - 1e-9), 0)} units`, hint: `Exactly ${fmt(rop, 2)}` },
          { label: 'Demand during the lead time', value: `${fmt(demand * lead, 2)} units` },
          { label: 'Safety stock', value: `${fmt(safety, 2)} units` },
        ];
        if (typeof opt.onhand === 'number' && isFinite(opt.onhand)) {
          rows.push({ label: opt.onhand <= rop ? 'Order now' : 'Days until the reorder point', value: opt.onhand <= rop ? 'Stock is at or below the reorder point' : `${fmt(demand ? (opt.onhand - rop) / demand : Infinity, 1)} days` });
        }
        return { kind: 'kv', hero: true, rows };
      } },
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
      run: ({ opt }) => {
        const method = (['demand', 'both', 'maxavg'].includes(opt.method) ? opt.method : 'demand') as 'demand' | 'both' | 'maxavg';
        const demand = num(opt.demand, 'the demand'), lead = num(opt.lead, 'the lead time');
        const r = safetyStock({ method, service: Number(opt.service ?? 95), demand, demandSd: num(opt.demandSd ?? 0, 'the deviation'), lead, leadSd: num(opt.leadSd ?? 0, 'the lead time deviation'), maxDemand: num(opt.maxDemand ?? 0, 'the maximum demand'), maxLead: num(opt.maxLead ?? 0, 'the longest lead time') });
        return { kind: 'kv', hero: true, rows: [
          { label: 'Safety stock', value: `${fmt(Math.ceil(r.units - 1e-9), 0)} units`, hint: `Exactly ${fmt(r.units, 2)}` },
          ...(method !== 'maxavg' ? [{ label: 'z-score', value: fmt(r.z, 3), hint: `${opt.service ?? 95}% service level` }, { label: 'σ of demand over the lead time', value: fmt(r.sigma!, 2) }] : []),
          { label: 'Reorder point with this safety stock', value: `${fmt(Math.ceil(demand * lead + r.units - 1e-9), 0)} units`, hint: 'Average demand × lead time + safety stock' },
        ] };
      } },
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
      run: ({ opt }) => {
        const h = opt.holdBy === 'pct' ? (num(opt.unitCost, 'the unit cost') * num(opt.holdPct, 'the holding percentage')) / 100 : num(opt.hold, 'the holding cost');
        const demand = num(opt.demand, 'the annual demand');
        const r = eoq(demand, num(opt.order, 'the cost per order'), h);
        return { kind: 'kv', hero: true, rows: [
          { label: 'Economic order quantity', value: `${fmt(Math.round(r.q), 0)} units`, hint: `Exactly ${fmt(r.q, 2)}` },
          { label: 'Orders a year', value: fmt(r.orders, 2) },
          { label: 'Days between orders', value: r.orders ? fmt(365 / r.orders, 1) : '-' },
          { label: 'Yearly ordering cost', value: fmt(r.ordering, 2) },
          { label: 'Yearly holding cost', value: fmt(r.holding, 2) },
          { label: 'Total yearly cost', value: fmt(r.total, 2) },
        ] };
      } },
    { id: 'volumetric-weight', name: 'Volumetric and chargeable weight', description: 'Dimensional weight for courier divisors (5000, 6000, 139, 166) and the weight you are charged for.',
      keywords: ['volumetric weight calculator', 'dimensional weight calculator', 'dim weight', 'chargeable weight', 'courier weight', 'dhl volumetric weight', 'fedex dimensional weight', 'ups dim weight', 'air freight chargeable weight'],
      help: {
        summary: 'Couriers charge for the greater of the actual weight and the volumetric (dimensional) weight. Volumetric weight = length × width × height ÷ divisor. Express services use 5000 cm³/kg, air freight 6000, and US domestic services 139 or 166 in³/lb.',
        example: { input: '60 × 40 × 40 cm, 12 kg, divisor 5000', output: 'Chargeable weight 19.5 kg (volumetric 19.2 kg, rounded up to the next 0.5 kg)' },
        notes: ['Divisors differ by carrier, service and contract. Check your rate card; choose Custom to enter yours.', 'Measure the longest points of the box, including bulges. Carriers round each dimension up to the next whole cm or inch.', 'The divisor works in its own units: dimensions in inches with a cm divisor (or the reverse) are converted first.'],
      },
      options: [
        { id: 'len', label: 'Dimensions in', kind: 'select', default: 'cm', choices: LEN_CHOICES },
        { id: 'l', label: 'Length', kind: 'number', default: 60, min: 0 },
        { id: 'w', label: 'Width', kind: 'number', default: 40, min: 0 },
        { id: 'h', label: 'Height', kind: 'number', default: 40, min: 0 },
        { id: 'wt', label: 'Weight in', kind: 'select', default: 'kg', choices: WT_CHOICES },
        { id: 'actual', label: 'Actual weight per box', kind: 'number', default: 12, min: 0 },
        { id: 'boxes', label: 'Boxes', kind: 'number', default: 1, min: 1, step: 1 },
        { id: 'divisor', label: 'Divisor', kind: 'select', default: 'cm-5000', choices: [...Object.entries(DIVISORS).map(([value, d]) => ({ value, label: d.label })), { value: 'custom', label: 'Custom' }] },
        { id: 'custom', label: 'Custom divisor', kind: 'number', default: 5000, min: 1, showIf: (o) => o.divisor === 'custom', help: 'In cm³ per kg when dimensions are in cm, in³ per lb when in inches.' },
        { id: 'round', label: 'Round up to', kind: 'select', default: '0.5', choices: [{ value: '0', label: 'No rounding' }, { value: '0.5', label: 'Next 0.5 (kg or lb)' }, { value: '1', label: 'Next whole kg or lb' }] },
      ],
      run: ({ opt }) => {
        const unit = opt.len === 'in' ? 'in' : 'cm', wu = opt.wt === 'lb' ? 'lb' : 'kg';
        const dims = [num(opt.l, 'the length'), num(opt.w, 'the width'), num(opt.h, 'the height')].map((v) => toCm(v, unit)) as [number, number, number];
        const div = opt.divisor === 'custom' ? { value: num(opt.custom, 'the divisor'), len: unit, wt: wu } as const : DIVISORS[opt.divisor] ?? DIVISORS['cm-5000'];
        if (!(div.value > 0)) throw new Error('The divisor must be greater than zero.');
        const boxes = Math.max(1, Math.round(num(opt.boxes, 'the number of boxes')));
        const volKg = volumetricKg(...dims, div);
        const out = (kg: number) => (wu === 'lb' ? kg / KG_PER_LB : kg);
        const vol = out(volKg), actual = num(opt.actual, 'the actual weight');
        const step = Number(opt.round ?? 0.5);
        const perBox = roundUp(Math.max(vol, actual), step);
        const cm3 = dims[0] * dims[1] * dims[2];
        return { kind: 'kv', hero: true, rows: [
          { label: `Chargeable weight${boxes > 1 ? ` (${boxes} boxes)` : ''}`, value: `${fmt(perBox * boxes, 2)} ${wu}`, hint: vol > actual ? 'Volumetric weight is higher: you pay for the space' : 'Actual weight is higher' },
          { label: 'Volumetric weight per box', value: `${fmt(vol, 2)} ${wu}` },
          { label: 'Actual weight per box', value: `${fmt(actual, 2)} ${wu}` },
          { label: 'Chargeable weight per box', value: `${fmt(perBox, 2)} ${wu}`, hint: step ? `Rounded up to the next ${step} ${wu}` : undefined },
          { label: 'Volume per box', value: `${fmt(cm3 / 1e6, 4)} m³`, hint: `${fmt(cm3 / CM_PER_IN ** 3 / 1728, 3)} ft³` },
          { label: 'Divisor', value: `${div.value} ${div.len}³/${div.wt}`, hint: 'source' in div ? div.source : 'Entered' },
        ] };
      } },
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
      run: ({ opt }) => {
        const unit = String(opt.len ?? 'cm');
        const dims = [num(opt.l, 'the length'), num(opt.w, 'the width'), num(opt.h, 'the height')].map((v) => toCm(v, unit) / 100) as [number, number, number];
        if (dims.some((d) => !(d > 0))) throw new Error('Enter a length, width and height above zero.');
        const qty = Math.max(1, Math.round(num(opt.qty, 'the number of cartons')));
        const kgEach = toKg(num(opt.weight, 'the weight'), opt.wt === 'lb' ? 'lb' : 'kg');
        const cbmEach = dims[0] * dims[1] * dims[2], cbm = cbmEach * qty, kg = kgEach * qty;
        const rows: KvRow[] = [
          { label: 'Total volume', value: `${fmt(cbm, 3)} CBM`, hint: `${fmt(cbm * 35.3146667, 1)} ft³` },
          { label: 'Per carton', value: `${fmt(cbmEach, 4)} CBM` },
          { label: 'Total weight', value: `${fmt(kg, 1)} kg`, hint: `${fmt(kg / KG_PER_LB, 1)} lb` },
          { label: 'LCL revenue tons', value: fmt(Math.max(cbm, kg / 1000), 3), hint: 'Greater of CBM and tonnes' },
        ];
        for (const c of CONTAINERS) {
          const vol = c.l * c.w * c.h;
          const fit = cartonsThatFit(dims, [c.l, c.w, c.h], !!opt.upright);
          const byWeight = kgEach > 0 ? Math.floor(c.payload / kgEach) : Infinity;
          const max = Math.min(fit, byWeight);
          const share = (cbm / vol) * 100;
          rows.push({ label: `${c.name} (${fmt(vol, 1)} m³, ${fmt(c.payload, 0)} kg)`,
            value: qty <= max ? `Fits: ${fmt(share, 0)}% of the volume` : `Does not fit: ${fmt(Math.ceil(qty / Math.max(1, max)), 0)} containers needed`,
            hint: `Up to ${fmt(max, 0)} of these cartons by stacking${byWeight < fit ? ' (limited by weight)' : ''}` });
        }
        return { kind: 'kv', hero: true, rows };
      } },
  ],
});
