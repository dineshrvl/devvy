// Freight mode comparison: CBM and chargeable weight of a packing list under each mode's usual rule.
// The rules below are published defaults; carriers and contracts can differ. Reviewed on RULES_DATE.
const RULES_DATE = '2026-12-01';
const RULES = [
  { mode: 'Air freight', rule: '6000 cm³ per kg (IATA; 1 CBM = 166.67 kg)', divisor: 6000 },
  { mode: 'Express courier', rule: '5000 cm³ per kg (DHL Express, FedEx and UPS international)', divisor: 5000 },
  { mode: 'US domestic parcel', rule: '139 in³ per lb (UPS and FedEx daily rates)', divisor: 139 * 16.387064 / 0.45359237 },
  { mode: 'Road freight (Europe)', rule: '1 CBM = 333 kg', divisor: 1e6 / 333 },
  { mode: 'Sea freight (LCL)', rule: '1 CBM = 1000 kg (weight or measure)', divisor: 1000 },
];
const TO_CM = { cm: 1, mm: 0.1, m: 100, in: 2.54, inch: 2.54, '"': 2.54, ft: 30.48 };
const TO_KG = { kg: 1, kgs: 1, g: 0.001, lb: 0.45359237, lbs: 0.45359237, t: 1000 };

const round = (n, d) => { const f = Math.pow(10, d); return Math.round(n * f) / f; };
const num = (s) => Number(String(s).replace(',', '.'));
const defUnit = String(options.unit || 'cm').trim().toLowerCase();
const defWeight = String(options.weightUnit || 'kg').trim().toLowerCase();
if (!TO_CM[defUnit]) throw new Error('Size unit "' + options.unit + '" is not known. Use cm, mm, m, in or ft.');
if (!TO_KG[defWeight]) throw new Error('Weight unit "' + options.weightUnit + '" is not known. Use kg, g, lb or t.');

// One line: 60x40x40 [unit] [x qty] [@ weight [unit] [each|total]]   (x, × or * between numbers)
const LINE = /^\s*([\d.,]+)\s*[x×*]\s*([\d.,]+)\s*[x×*]\s*([\d.,]+)\s*(cm|mm|m|inch|in|ft|")?\s*(?:[x×*]\s*(\d+)\s*(?:pcs?|ctns?|cartons?|boxes|box)?)?\s*(?:@\s*([\d.,]+)\s*(kgs?|g|lbs?|t)?\s*(each|total)?)?\s*(?:#.*)?$/i;
const items = [];
input.split('\n').forEach((raw, i) => {
  const line = raw.trim();
  if (!line || line.startsWith('#')) return;
  const m = LINE.exec(line);
  if (!m) throw new Error('Line ' + (i + 1) + ' is not understood: "' + line + '". Write it like 60x40x40 cm x 10 @ 12 kg');
  const k = TO_CM[(m[4] || defUnit).toLowerCase()];
  const l = num(m[1]) * k, w = num(m[2]) * k, h = num(m[3]) * k;
  const qty = m[5] ? parseInt(m[5], 10) : 1;
  if (![l, w, h].every((x) => x > 0) || qty < 1) throw new Error('Line ' + (i + 1) + ': sizes and quantity must be more than zero.');
  let kg = 0;
  if (m[6]) { kg = num(m[6]) * TO_KG[(m[7] || defWeight).toLowerCase()]; if ((m[8] || 'each').toLowerCase() === 'each') kg *= qty; }
  items.push({ line: i + 1, l, w, h, qty, cm3: l * w * h * qty, kg });
});
if (!items.length) return '';

const cm3 = items.reduce((n, x) => n + x.cm3, 0);
const actual = items.reduce((n, x) => n + x.kg, 0);
const cbm = cm3 / 1e6;

if (options.lines) {
  const rows = items.map((x) => [x.line, round(x.l, 1) + ' × ' + round(x.w, 1) + ' × ' + round(x.h, 1), x.qty, round(x.cm3 / 1e6, 4), round(x.kg, 2)]);
  rows.push(['Total', '', items.reduce((n, x) => n + x.qty, 0), round(cbm, 4), round(actual, 2)]);
  return { $output: 'table', columns: ['Line', 'Size (cm)', 'Quantity', 'Volume (CBM)', 'Actual weight (kg)'], rows, filename: 'packing-list.csv' };
}

const rules = RULES.slice();
if (Number(options.divisor) > 0) rules.unshift({ mode: 'Your divisor', rule: round(Number(options.divisor), 2) + ' cm³ per kg', divisor: Number(options.divisor) });
const rows = rules.map((r) => {
  const vol = cm3 / r.divisor;
  return [r.mode, r.rule, round(cbm, 4), round(actual, 2), round(vol, 2), round(Math.max(vol, actual), 2), vol > actual ? 'volume' : 'weight'];
});
return {
  $output: 'table',
  columns: ['Mode', 'Rule (as of ' + RULES_DATE + ')', 'Volume (CBM)', 'Actual (kg)', 'Volumetric (kg)', 'Chargeable (kg)', 'Charged by'],
  rows, filename: 'freight-modes.csv',
};
