// Run functions of inventory.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { type KvRow, type Output, type RunContext } from '~/core/types';
import { fmt, num } from '~/tools/_shared/files';
import { DIVISORS } from './inventory';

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

export function runReorderPoint({ opt }: RunContext): Output | Promise<Output> {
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
}

export function runSafetyStock({ opt }: RunContext): Output | Promise<Output> {
  const method = (['demand', 'both', 'maxavg'].includes(opt.method) ? opt.method : 'demand') as 'demand' | 'both' | 'maxavg';
  const demand = num(opt.demand, 'the demand'), lead = num(opt.lead, 'the lead time');
  const r = safetyStock({ method, service: Number(opt.service ?? 95), demand, demandSd: num(opt.demandSd ?? 0, 'the deviation'), lead, leadSd: num(opt.leadSd ?? 0, 'the lead time deviation'), maxDemand: num(opt.maxDemand ?? 0, 'the maximum demand'), maxLead: num(opt.maxLead ?? 0, 'the longest lead time') });
  return { kind: 'kv', hero: true, rows: [
    { label: 'Safety stock', value: `${fmt(Math.ceil(r.units - 1e-9), 0)} units`, hint: `Exactly ${fmt(r.units, 2)}` },
    ...(method !== 'maxavg' ? [{ label: 'z-score', value: fmt(r.z, 3), hint: `${opt.service ?? 95}% service level` }, { label: 'σ of demand over the lead time', value: fmt(r.sigma!, 2) }] : []),
    { label: 'Reorder point with this safety stock', value: `${fmt(Math.ceil(demand * lead + r.units - 1e-9), 0)} units`, hint: 'Average demand × lead time + safety stock' },
  ] };
}

export function runEoqCalculator({ opt }: RunContext): Output | Promise<Output> {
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
}

export function runVolumetricWeight({ opt }: RunContext): Output | Promise<Output> {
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
}

export function runCbmCalculator({ opt }: RunContext): Output | Promise<Output> {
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
}
