/** Pure logic for the Business Documents screen: document types, drafts, totals, money formatting and the preview markup. */
import { pickReadable } from '~/tools/_shared/contrast';

export type DocType = 'invoice-generator' | 'proforma-invoice' | 'quote-generator' | 'purchase-order' | 'receipt-generator'
  | 'credit-note' | 'packing-slip' | 'bill-generator' | 'expense-report' | 'invoice-hours';

export type Layout = 'items' | 'hours' | 'expenses' | 'packing';

export interface DocSpec {
  id: DocType;
  /** Name in pickers. */
  name: string;
  /** Heading printed on the document. */
  title: string;
  prefix: string;
  layout: Layout;
  numberLabel: string;
  sellerLabel: string;
  buyerLabel: string;
  dateLabel: string;
  /** Second date (due, valid until, delivery). Omitted when the document has none. */
  dueLabel?: string;
  dueDays?: number;
  /** Free reference line (PO number, original invoice and so on). */
  refLabel?: string;
  totalLabel: string;
  /** Show the amount paid and the balance. */
  payments?: boolean;
  shipping?: boolean;
  notes: string;
  terms: string;
}

export const DOC_SPECS: DocSpec[] = [
  { id: 'invoice-generator', name: 'Invoice', title: 'Invoice', prefix: 'INV', layout: 'items', numberLabel: 'Invoice no.', sellerLabel: 'From', buyerLabel: 'Bill to',
    dateLabel: 'Issue date', dueLabel: 'Due date', dueDays: 30, refLabel: 'PO number', totalLabel: 'Total', payments: true, shipping: true,
    notes: 'Thank you for your business.', terms: 'Payment is due within 30 days of the issue date.' },
  { id: 'invoice-hours', name: 'Hourly invoice', title: 'Invoice', prefix: 'INV', layout: 'hours', numberLabel: 'Invoice no.', sellerLabel: 'From', buyerLabel: 'Bill to',
    dateLabel: 'Issue date', dueLabel: 'Due date', dueDays: 14, refLabel: 'Project', totalLabel: 'Total', payments: true,
    notes: 'Time is billed at the hourly rate shown for each line.', terms: 'Payment is due within 14 days of the issue date.' },
  { id: 'proforma-invoice', name: 'Proforma invoice', title: 'Proforma Invoice', prefix: 'PF', layout: 'items', numberLabel: 'Proforma no.', sellerLabel: 'From', buyerLabel: 'Prepared for',
    dateLabel: 'Issue date', dueLabel: 'Valid until', dueDays: 30, refLabel: 'Reference', totalLabel: 'Estimated total', shipping: true,
    notes: 'This is not a tax invoice. A final invoice follows on delivery.', terms: 'Prices are valid until the date shown.' },
  { id: 'quote-generator', name: 'Quote', title: 'Quote', prefix: 'QUO', layout: 'items', numberLabel: 'Quote no.', sellerLabel: 'From', buyerLabel: 'Quote for',
    dateLabel: 'Quote date', dueLabel: 'Valid until', dueDays: 30, refLabel: 'Reference', totalLabel: 'Quote total', shipping: true,
    notes: 'We are happy to adjust the scope if your needs change.', terms: 'This quote is valid until the date shown. Work starts on written acceptance.' },
  { id: 'purchase-order', name: 'Purchase order', title: 'Purchase Order', prefix: 'PO', layout: 'items', numberLabel: 'PO number', sellerLabel: 'Buyer', buyerLabel: 'Vendor',
    dateLabel: 'Order date', dueLabel: 'Deliver by', dueDays: 14, refLabel: 'Ship to', totalLabel: 'Order total', shipping: true,
    notes: 'Please quote the PO number on all invoices and deliveries.', terms: 'Goods are subject to inspection on arrival.' },
  { id: 'receipt-generator', name: 'Receipt', title: 'Receipt', prefix: 'RCT', layout: 'items', numberLabel: 'Receipt no.', sellerLabel: 'From', buyerLabel: 'Received from',
    dateLabel: 'Payment date', refLabel: 'Payment method', totalLabel: 'Total paid',
    notes: 'Payment received with thanks.', terms: '' },
  { id: 'credit-note', name: 'Credit note', title: 'Credit Note', prefix: 'CN', layout: 'items', numberLabel: 'Credit note no.', sellerLabel: 'From', buyerLabel: 'Credit to',
    dateLabel: 'Issue date', refLabel: 'Original invoice', totalLabel: 'Total credit',
    notes: 'This amount is credited against the invoice referenced above.', terms: '' },
  { id: 'packing-slip', name: 'Packing slip', title: 'Packing Slip', prefix: 'PS', layout: 'packing', numberLabel: 'Slip no.', sellerLabel: 'From', buyerLabel: 'Ship to',
    dateLabel: 'Ship date', refLabel: 'Order no.', totalLabel: 'Total items',
    notes: 'Please check the contents against this list and report anything missing within 7 days.', terms: '' },
  { id: 'bill-generator', name: 'Bill', title: 'Bill', prefix: 'BILL', layout: 'items', numberLabel: 'Bill no.', sellerLabel: 'From', buyerLabel: 'Bill to',
    dateLabel: 'Date', dueLabel: 'Pay by', dueDays: 7, totalLabel: 'Amount due', payments: true,
    notes: 'Thank you.', terms: '' },
  { id: 'expense-report', name: 'Expense report', title: 'Expense Report', prefix: 'EXP', layout: 'expenses', numberLabel: 'Report no.', sellerLabel: 'Employee', buyerLabel: 'Submitted to',
    dateLabel: 'Report date', refLabel: 'Purpose', totalLabel: 'Total claimed', payments: true,
    notes: 'Receipts are attached for every line.', terms: '' },
];

export const isDocType = (s: unknown): s is DocType => DOC_SPECS.some((d) => d.id === s);
export const specOf = (t: DocType): DocSpec => DOC_SPECS.find((d) => d.id === t)!;

export const EXPENSE_CATEGORIES = ['Travel', 'Lodging', 'Meals', 'Transport', 'Supplies', 'Software', 'Client entertainment', 'Training', 'Other'];

export const CURRENCIES: { code: string; name: string }[] = [
  ['USD', 'US dollar'], ['EUR', 'Euro'], ['GBP', 'Pound sterling'], ['INR', 'Indian rupee'], ['JPY', 'Japanese yen'], ['CAD', 'Canadian dollar'],
  ['AUD', 'Australian dollar'], ['NZD', 'New Zealand dollar'], ['CHF', 'Swiss franc'], ['CNY', 'Chinese yuan'], ['HKD', 'Hong Kong dollar'],
  ['SGD', 'Singapore dollar'], ['AED', 'UAE dirham'], ['SAR', 'Saudi riyal'], ['ZAR', 'South African rand'], ['BRL', 'Brazilian real'],
  ['MXN', 'Mexican peso'], ['SEK', 'Swedish krona'], ['NOK', 'Norwegian krone'], ['DKK', 'Danish krone'], ['PLN', 'Polish zloty'],
  ['TRY', 'Turkish lira'], ['KRW', 'South Korean won'], ['IDR', 'Indonesian rupiah'], ['PHP', 'Philippine peso'], ['THB', 'Thai baht'],
  ['MYR', 'Malaysian ringgit'], ['VND', 'Vietnamese dong'], ['NGN', 'Nigerian naira'], ['KES', 'Kenyan shilling'], ['EGP', 'Egyptian pound'],
  ['PKR', 'Pakistani rupee'], ['BDT', 'Bangladeshi taka'], ['ILS', 'Israeli shekel'],
].map(([code, name]) => ({ code, name }));

export interface LineItem {
  id: string;
  description: string;
  /** Quantity, or hours on an hourly invoice. Fixed at 1 on an expense report. */
  quantity: number;
  /** Unit price, hourly rate, or the expense amount. */
  rate: number;
  /** Percent. */
  tax: number;
  /** Percent. */
  discount: number;
  /** Expense category, the SKU on a packing slip, or the HSN/SAC or product code on other documents. */
  category: string;
  /** Expense date (yyyy-mm-dd). */
  date: string;
}
export interface Party { name: string; address: string; email: string; phone: string; taxId: string }
export interface Logo { data: string; width: number; height: number }
/** A tax charged on the whole taxable amount, on top of the per-line rate. A negative rate is a withholding. */
export interface TaxLine { name: string; rate: number }
export interface Payment {
  /** Bank details or other instructions, free text. */
  details: string;
  /** Payment page (https). */
  link: string;
  /** UPI ID such as name@bank. */
  upi: string;
}
export type Template = 'classic' | 'modern' | 'minimal' | 'ledger';
export const TEMPLATES: { id: Template; name: string }[] = [
  { id: 'classic', name: 'Classic' }, { id: 'modern', name: 'Modern band' }, { id: 'minimal', name: 'Minimal' }, { id: 'ledger', name: 'Ledger grid' },
];
export const ACCENTS = ['#111827', '#2563eb', '#0f766e', '#7c3aed', '#be123c', '#c2410c', '#15803d', '#0369a1'];
export type GstSplit = 'none' | 'cgst-sgst' | 'igst';
export type TermsPreset = 'custom' | 'receipt' | 'net7' | 'net10' | 'net14' | 'net15' | 'net30' | 'net45' | 'net60' | 'net90' | 'eom' | 'eonm';
export const TERMS_PRESETS: { id: TermsPreset; name: string; days?: number }[] = [
  { id: 'custom', name: 'Custom date' }, { id: 'receipt', name: 'Due on receipt', days: 0 }, { id: 'net7', name: 'Net 7', days: 7 }, { id: 'net10', name: 'Net 10', days: 10 },
  { id: 'net14', name: 'Net 14', days: 14 }, { id: 'net15', name: 'Net 15', days: 15 }, { id: 'net30', name: 'Net 30', days: 30 }, { id: 'net45', name: 'Net 45', days: 45 },
  { id: 'net60', name: 'Net 60', days: 60 }, { id: 'net90', name: 'Net 90', days: 90 }, { id: 'eom', name: 'End of month' }, { id: 'eonm', name: 'End of next month' },
];
export const TAX_LABELS = ['Tax', 'VAT', 'GST', 'Sales tax', 'HST', 'IVA', 'MwSt', 'TVA'];
export const TAX_ID_LABELS = ['Tax ID', 'VAT no.', 'GSTIN', 'ABN', 'EIN', 'PAN', 'TRN', 'Company no.'];
/** Number and date conventions. An empty id follows the currency (Indian grouping for INR). */
export const LOCALES: { id: string; name: string }[] = [
  { id: '', name: 'Automatic' }, { id: 'en-US', name: 'English (US) 1,234.56' }, { id: 'en-GB', name: 'English (UK) 1,234.56' }, { id: 'en-IN', name: 'English (India) 1,23,456.78' },
  { id: 'en-AU', name: 'English (Australia)' }, { id: 'en-CA', name: 'English (Canada)' }, { id: 'de-DE', name: 'German 1.234,56' }, { id: 'de-CH', name: 'Swiss 1’234.56' },
  { id: 'fr-FR', name: 'French 1 234,56' }, { id: 'es-ES', name: 'Spanish 1.234,56' }, { id: 'it-IT', name: 'Italian 1.234,56' }, { id: 'nl-NL', name: 'Dutch 1.234,56' },
  { id: 'pt-BR', name: 'Portuguese (Brazil) 1.234,56' }, { id: 'sv-SE', name: 'Swedish 1 234,56' }, { id: 'pl-PL', name: 'Polish 1 234,56' }, { id: 'tr-TR', name: 'Turkish 1.234,56' },
  { id: 'ja-JP', name: 'Japanese 1,234' },
];
export interface Draft {
  type: DocType;
  number: string;
  date: string;
  due: string;
  /** How the due date follows the issue date. */
  termsPreset: TermsPreset;
  reference: string;
  /** Place of supply (GST); printed only when filled in. */
  placeOfSupply: string;
  currency: string;
  /** BCP 47 locale for numbers and dates, or empty to follow the currency. */
  locale: string;
  seller: Party;
  buyer: Party;
  items: LineItem[];
  /** Whole-document discount, applied after line discounts and before tax. */
  discount: number;
  discountType: 'percent' | 'amount';
  shipping: number;
  /** Tax rate on shipping, percent. */
  shippingTax: number;
  paid: number;
  /** Line prices already include tax. */
  taxInclusive: boolean;
  /** Printed name of the per-line tax: Tax, VAT, GST. */
  taxLabel: string;
  /** Printed name of the registration number of both parties: Tax ID, GSTIN, VAT no. */
  taxIdLabel: string;
  /** Indian GST: print each rate as CGST + SGST halves (same state) or as IGST (other state). */
  gstSplit: GstSplit;
  /** Extra taxes on the whole taxable amount. */
  taxes: TaxLine[];
  payment: Payment;
  /** Print the total in words. */
  showWords: boolean;
  template: Template;
  accent: string;
  paper: 'A4' | 'Letter';
  notes: string;
  terms: string;
  logo: Logo | null;
}

let seq = 0;
export const newId = () => `l${Date.now().toString(36)}${(seq++).toString(36)}`;
export const blankItem = (over: Partial<LineItem> = {}): LineItem =>
  ({ id: newId(), description: '', quantity: 1, rate: 0, tax: 0, discount: 0, category: '', date: '', ...over });
const blankParty = (): Party => ({ name: '', address: '', email: '', phone: '', taxId: '' });

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00`);
  if (isNaN(d.getTime())) return '';
  d.setDate(d.getDate() + days);
  return iso(d);
}

/** Due date for a terms preset, or null when the preset leaves the date to the user. */
export function dueFor(date: string, preset: TermsPreset): string | null {
  const t = TERMS_PRESETS.find((x) => x.id === preset);
  if (!t || preset === 'custom') return null;
  if (t.days !== undefined) return addDays(date, t.days);
  const d = new Date(`${date}T12:00:00`);
  if (isNaN(d.getTime())) return '';
  return iso(new Date(d.getFullYear(), d.getMonth() + (preset === 'eonm' ? 2 : 1), 0, 12));
}

export function blankDraft(type: DocType, today = new Date()): Draft {
  const spec = specOf(type);
  const date = iso(today);
  const preset = TERMS_PRESETS.find((t) => t.days !== undefined && t.days === spec.dueDays)?.id ?? 'custom';
  return { type, number: `${spec.prefix}-0001`, date, due: spec.dueLabel ? addDays(date, spec.dueDays ?? 30) : '', termsPreset: spec.dueLabel ? preset : 'custom',
    reference: '', placeOfSupply: '', currency: 'USD', locale: '',
    seller: blankParty(), buyer: blankParty(), items: [blankItem(spec.layout === 'expenses' ? { date } : {})], discount: 0, discountType: 'percent', shipping: 0, shippingTax: 0, paid: 0,
    taxInclusive: false, taxLabel: 'Tax', taxIdLabel: 'Tax ID', gstSplit: 'none', taxes: [], payment: { details: '', link: '', upi: '' }, showWords: false,
    template: 'classic', accent: ACCENTS[0], paper: 'A4', notes: '', terms: '', logo: null };
}

/** A filled-in example so the preview is useful straight away. */
export function sampleDraft(type: DocType, today = new Date()): Draft {
  const spec = specOf(type);
  const d = blankDraft(type, today);
  d.seller = { name: 'Northwind Studio', address: '18 Harbour Lane\nBristol BS1 4QA', email: 'accounts@northwind.example', phone: '+44 117 555 0142', taxId: 'GB 123 4567 89' };
  d.buyer = { name: 'Acme Trading Ltd', address: '240 Market Street\nManchester M1 1PW', email: 'ap@acme.example', phone: '', taxId: '' };
  d.taxLabel = 'VAT'; d.taxIdLabel = 'VAT no.';
  if (spec.payments && spec.layout !== 'expenses') d.payment = { details: 'Bank: Harbour Bank\nAccount name: Northwind Studio\nSort code: 20-00-00  Account: 12345678', link: 'https://pay.northwind.example/i/0001', upi: '' };
  d.notes = spec.notes;
  d.terms = spec.terms;
  if (spec.layout === 'hours') {
    d.reference = 'Website redesign';
    d.items = [blankItem({ description: 'Design workshops', quantity: 6, rate: 95 }), blankItem({ description: 'Front-end development', quantity: 22.5, rate: 85 }), blankItem({ description: 'Project management', quantity: 4, rate: 70 })];
  } else if (spec.layout === 'expenses') {
    d.seller = { name: 'Jordan Reyes', address: 'Sales team', email: 'jordan.reyes@northwind.example', phone: '', taxId: 'Employee 1042' };
    d.buyer = { name: 'Northwind Studio', address: 'Finance department', email: '', phone: '', taxId: '' };
    d.reference = 'Client visit, Manchester';
    d.items = [
      blankItem({ date: addDays(d.date, -3), category: 'Travel', description: 'Return train ticket', rate: 86.4 }),
      blankItem({ date: addDays(d.date, -3), category: 'Lodging', description: 'Hotel, one night', rate: 124, tax: 20 }),
      blankItem({ date: addDays(d.date, -2), category: 'Meals', description: 'Dinner with client', rate: 61.5 }),
      blankItem({ date: addDays(d.date, -2), category: 'Transport', description: 'Taxi to station', rate: 18 }),
    ];
  } else if (spec.layout === 'packing') {
    d.reference = 'SO-2291';
    d.items = [blankItem({ description: 'Ceramic mug, white', category: 'MUG-WH-350', quantity: 24 }), blankItem({ description: 'Gift box, medium', category: 'BOX-M', quantity: 12 }), blankItem({ description: 'Printed care card', category: 'CARD-01', quantity: 24 })];
  } else {
    d.items = [blankItem({ description: 'Brand identity design', quantity: 1, rate: 1800, tax: 20 }), blankItem({ description: 'Printed brochures', quantity: 250, rate: 1.4, tax: 20, discount: 10 }), blankItem({ description: 'Delivery', quantity: 1, rate: 25, tax: 20 })];
    if (type === 'credit-note') { d.reference = 'INV-0042'; d.items = d.items.slice(1, 2); }
    if (type === 'receipt-generator') d.reference = 'Bank transfer';
    if (type === 'purchase-order') d.reference = '18 Harbour Lane, Bristol BS1 4QA';
  }
  return d;
}

const n = (v: unknown): number => { const x = typeof v === 'number' ? v : parseFloat(String(v)); return isFinite(x) ? x : 0; };
const s = (v: unknown, max = 4000): string => (typeof v === 'string' ? v.slice(0, max) : '');

/** Number of minor-unit digits a currency uses (2 for USD, 0 for JPY). */
export function currencyDecimals(currency: string): number {
  try { return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2; }
  catch { return 2; }
}
/** Half-up rounding that does not trip over binary fractions such as 1.005. */
export function roundTo(value: number, decimals = 2): number {
  if (!isFinite(value)) return 0;
  const sign = value < 0 ? -1 : 1;
  const r = Number(`${Math.round(Number(`${Math.abs(value)}e${decimals}`))}e-${decimals}`);
  return isFinite(r) ? sign * r : value;
}

export interface LineTotals { gross: number; discount: number; net: number; tax: number; total: number }
export interface TaxSummary { label: string; rate: number; amount: number }
export interface Totals {
  lines: LineTotals[];
  /** Sum of quantity × rate before any discount. Includes tax when prices are tax-inclusive. */
  subtotal: number;
  lineDiscount: number;
  docDiscount: number;
  /** Amount tax is charged on, after all discounts. */
  taxable: number;
  tax: number;
  /** Per-line tax grouped by rate. */
  taxByRate: { rate: number; amount: number }[];
  /** Every tax as printed: per-line rates (split into CGST and SGST when asked), shipping tax and document taxes. */
  taxLines: TaxSummary[];
  inclusive: boolean;
  shipping: number;
  total: number;
  paid: number;
  balance: number;
  quantity: number;
  byCategory: { category: string; amount: number }[];
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Line discount comes off quantity × rate. The document discount (a percentage or a fixed amount) then comes off every
 * line in proportion, and tax is charged on what is left: each line's own rate plus any document taxes. With
 * tax-inclusive pricing the same taxes are taken out of the prices instead of added. Shipping is added last, with its
 * own tax rate.
 */
export function computeTotals(d: Draft, decimals = currencyDecimals(d.currency)): Totals {
  const spec = specOf(d.type);
  const r = (v: number) => roundTo(v, decimals);
  const inclusive = !!d.taxInclusive;
  const docTaxes = (d.taxes ?? []).map((t) => ({ name: (t.name ?? '').trim() || 'Tax', rate: n(t.rate) })).filter((t) => t.rate !== 0);
  const docTaxSum = docTaxes.reduce((a, t) => a + t.rate, 0);
  const catMap = new Map<string, number>();
  let quantity = 0;
  const pre = d.items.map((it) => {
    const q = spec.layout === 'expenses' ? 1 : n(it.quantity);
    quantity += q;
    if (spec.layout === 'packing') return { gross: 0, discount: 0, net: 0, rate: 0 };
    const gross = r(q * n(it.rate));
    const discount = r(gross * clamp(n(it.discount), 0, 100) / 100);
    return { gross, discount, net: gross - discount, rate: Math.max(0, n(it.tax)) };
  });
  const subtotal = pre.reduce((a, l) => a + l.gross, 0), lineDiscount = pre.reduce((a, l) => a + l.discount, 0), netSum = pre.reduce((a, l) => a + l.net, 0);
  const fixedDisc = d.discountType === 'amount';
  const docDiscount = fixedDisc ? r(clamp(n(d.discount), 0, Math.max(0, netSum))) : r(netSum * clamp(n(d.discount), 0, 100) / 100);
  const docRate = fixedDisc ? (netSum > 0 ? docDiscount / netSum : 0) : clamp(n(d.discount), 0, 100) / 100;

  const rateMap = new Map<number, number>();
  const docRaw = docTaxes.map(() => 0);
  let lineTaxSum = 0;
  const lines = d.items.map((it, i): LineTotals => {
    const l = pre[i];
    if (spec.layout === 'packing') return { gross: 0, discount: 0, net: 0, tax: 0, total: 0 };
    const amount = l.net * (1 - docRate);
    let lineTax: number, total: number;
    if (inclusive) {
      const div = 1 + (l.rate + docTaxSum) / 100;
      const base = div > 0 ? amount / div : amount;
      lineTax = r(base * l.rate / 100);
      docTaxes.forEach((t, k) => { docRaw[k] += base * t.rate / 100; });
      total = r(l.net);
    } else {
      lineTax = r(amount * l.rate / 100);
      total = r(l.net + r(l.net * l.rate / 100));
    }
    lineTaxSum += lineTax;
    if (lineTax !== 0) rateMap.set(l.rate, (rateMap.get(l.rate) ?? 0) + lineTax);
    if (spec.layout === 'expenses') { const c = it.category.trim() || 'Uncategorised'; catMap.set(c, (catMap.get(c) ?? 0) + total); }
    return { gross: l.gross, discount: l.discount, net: r(l.net), tax: lineTax, total };
  });
  const afterDiscount = r(netSum - docDiscount);
  const docAmounts = docTaxes.map((t, k) => (inclusive ? r(docRaw[k]) : r(afterDiscount * t.rate / 100)));
  const docTaxTotal = docAmounts.reduce((a, b) => a + b, 0);
  const taxable = inclusive ? r(afterDiscount - lineTaxSum - docTaxTotal) : afterDiscount;

  const shipping = spec.shipping ? r(Math.max(0, n(d.shipping))) : 0;
  const shipRate = Math.max(0, n(d.shippingTax));
  const shipTax = shipping === 0 || shipRate === 0 ? 0 : inclusive ? r(shipping - shipping / (1 + shipRate / 100)) : r(shipping * shipRate / 100);
  const taxByRate = [...rateMap].sort((a, b) => a[0] - b[0]).map(([rate, amount]) => ({ rate, amount: r(amount) }));

  const withShip = new Map(rateMap);
  if (shipTax !== 0) withShip.set(shipRate, (withShip.get(shipRate) ?? 0) + shipTax);
  const name = (d.taxLabel ?? '').trim() || 'Tax';
  const taxLines: TaxSummary[] = [];
  for (const [rate, raw] of [...withShip].sort((a, b) => a[0] - b[0])) {
    const amount = r(raw);
    if (d.gstSplit === 'cgst-sgst') {
      const half = r(amount / 2);
      taxLines.push({ label: `CGST ${percent(rate / 2)}`, rate: rate / 2, amount: half }, { label: `SGST ${percent(rate / 2)}`, rate: rate / 2, amount: r(amount - half) });
    } else taxLines.push({ label: `${d.gstSplit === 'igst' ? 'IGST' : name} ${percent(rate)}`, rate, amount });
  }
  docTaxes.forEach((t, k) => { if (docAmounts[k] !== 0) taxLines.push({ label: `${t.name} ${percent(t.rate)}`, rate: t.rate, amount: docAmounts[k] }); });

  const tax = r(lineTaxSum + docTaxTotal + shipTax);
  const total = inclusive ? r(afterDiscount + shipping) : r(taxable + tax + shipping);
  const paid = spec.payments ? r(Math.max(0, n(d.paid))) : 0;
  return {
    lines, subtotal: r(subtotal), lineDiscount: r(lineDiscount), docDiscount, taxable, tax, taxByRate, taxLines, inclusive,
    shipping, total, paid, balance: r(total - paid), quantity,
    byCategory: [...catMap].map(([category, amount]) => ({ category, amount: r(amount) })).sort((a, b) => b.amount - a.amount),
  };
}

/** The locale used for numbers: the chosen one, or Indian grouping for rupees and US grouping otherwise. */
export const localeFor = (currency: string, locale = '') => locale || (currency === 'INR' ? 'en-IN' : 'en-US');

/** Characters the built-in (non-Unicode) PDF fonts can draw. */
const PDF_SAFE = /^[\x20-\x7e\xa0-\xff]*$/;
/**
 * Money in the document's locale, for example ₹1,23,456.00 (en-IN) or 1.234,56 € (de-DE).
 * `plain` writes the currency code instead of a symbol the built-in PDF fonts cannot draw.
 */
export function money(value: number, currency: string, plain = false, locale = '', maxDigits?: number): string {
  const digits = currencyDecimals(currency);
  const most = Math.max(digits, maxDigits ?? digits);
  let out: string;
  try { out = new Intl.NumberFormat(localeFor(currency, locale), { style: 'currency', currency, currencyDisplay: 'narrowSymbol', minimumFractionDigits: digits, maximumFractionDigits: most }).format(value); }
  catch { out = `${currency} ${value.toFixed(digits)}`; }
  if (plain && !PDF_SAFE.test(out)) {
    const num = Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: most });
    out = `${value < 0 ? '-' : ''}${currency} ${num}`;
  }
  return out;
}
export function qty(v: number, locale = 'en-US'): string {
  if (!isFinite(v)) return '0';
  try { return v.toLocaleString(locale, { maximumFractionDigits: 3 }); } catch { return v.toLocaleString('en-US', { maximumFractionDigits: 3 }); }
}
export const percent = (v: number) => `${qty(v)}%`;

export function formatDate(isoDate: string, locale = ''): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const d = new Date(`${isoDate}T12:00:00`);
  if (isNaN(d.getTime())) return isoDate;
  try { return d.toLocaleDateString(locale || 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); }
  catch { return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); }
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const under1000 = (v: number): string => {
  const out: string[] = [];
  if (v >= 100) { out.push(`${ONES[Math.floor(v / 100)]} hundred`); v %= 100; }
  if (v >= 20) out.push(TENS[Math.floor(v / 10)] + (v % 10 ? `-${ONES[v % 10]}` : ''));
  else if (v > 0) out.push(ONES[v]);
  return out.join(' ');
};
/** A whole number in English words. `indian` uses lakh and crore. */
export function numberWords(value: number, indian = false): string {
  let v = Math.floor(Math.abs(value));
  if (v === 0) return 'zero';
  const out: string[] = [];
  const scales: [number, string][] = indian ? [[1e7, 'crore'], [1e5, 'lakh'], [1e3, 'thousand']] : [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']];
  for (const [size, word] of scales) {
    const count = Math.floor(v / size);
    if (count > 0) { out.push(`${count >= 1000 ? numberWords(count, indian) : under1000(count)} ${word}`); v -= count * size; }
  }
  if (v > 0) out.push(under1000(v));
  return out.join(' ');
}
const UNITS: Record<string, [string, string, string, string]> = {
  USD: ['dollar', 'dollars', 'cent', 'cents'], CAD: ['dollar', 'dollars', 'cent', 'cents'], AUD: ['dollar', 'dollars', 'cent', 'cents'], NZD: ['dollar', 'dollars', 'cent', 'cents'],
  SGD: ['dollar', 'dollars', 'cent', 'cents'], HKD: ['dollar', 'dollars', 'cent', 'cents'], EUR: ['euro', 'euros', 'cent', 'cents'], GBP: ['pound', 'pounds', 'penny', 'pence'],
  INR: ['rupee', 'rupees', 'paisa', 'paise'], PKR: ['rupee', 'rupees', 'paisa', 'paise'], JPY: ['yen', 'yen', '', ''], CHF: ['franc', 'francs', 'centime', 'centimes'],
  AED: ['dirham', 'dirhams', 'fils', 'fils'], SAR: ['riyal', 'riyals', 'halala', 'halalas'], ZAR: ['rand', 'rand', 'cent', 'cents'], MXN: ['peso', 'pesos', 'centavo', 'centavos'],
  PHP: ['peso', 'pesos', 'centavo', 'centavos'], BRL: ['real', 'reais', 'centavo', 'centavos'], CNY: ['yuan', 'yuan', 'fen', 'fen'],
};
/** "One lakh twenty-three thousand rupees and fifty paise only". Rupee amounts use lakh and crore. */
export function amountInWords(value: number, currency: string, indian = currency === 'INR' || currency === 'PKR' || currency === 'BDT'): string {
  const digits = currencyDecimals(currency);
  const abs = roundTo(Math.abs(value), digits);
  const whole = Math.floor(abs), minor = digits > 0 ? Math.round((abs - whole) * Math.pow(10, digits)) : 0;
  const u = UNITS[currency];
  let out = `${numberWords(whole, indian)} ${u ? (whole === 1 ? u[0] : u[1]) : currency}`;
  if (minor > 0) out += u && u[2] ? ` and ${numberWords(minor, indian)} ${minor === 1 ? u[2] : u[3]}` : ` and ${minor}/${Math.pow(10, digits)}`;
  out = `${value < 0 ? 'minus ' : ''}${out} only`;
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/** The number after `prev`: the last run of digits goes up by one and keeps its zero padding. INV-0099 gives INV-0100. */
export function nextNumber(prev: string, prefix = ''): string {
  const p = prev.trim();
  if (!p) return `${prefix ? `${prefix}-` : ''}0001`;
  const m = /^(.*?)(\d+)(\D*)$/.exec(p);
  if (!m) return `${p}-2`;
  return m[1] + (BigInt(m[2]) + BigInt(1)).toString().padStart(m[2].length, '0') + m[3];
}

/**
 * Turns a document into another type (a quote into an invoice, an invoice into a receipt or credit note). Parties,
 * lines, taxes, currency and design are kept. The dates restart from today and the number is the one given.
 */
export function convertDraft(d: Draft, to: DocType, number: string, today = new Date()): Draft {
  const from = specOf(d.type), spec = specOf(to), base = blankDraft(to, today);
  const out: Draft = { ...d, type: to, number, date: base.date, due: base.due, termsPreset: base.termsPreset,
    seller: { ...d.seller }, buyer: { ...d.buyer }, payment: { ...d.payment }, taxes: d.taxes.map((t) => ({ ...t })),
    items: d.items.map((it) => ({ ...it, id: newId(), date: spec.layout === 'expenses' ? it.date || base.date : it.date })) };
  out.reference = to === 'credit-note' ? d.number : spec.refLabel && spec.refLabel === from.refLabel ? d.reference : '';
  if (!d.notes.trim() || d.notes === from.notes) out.notes = spec.notes;
  if (!d.terms.trim() || d.terms === from.terms) out.terms = spec.terms;
  if (!spec.payments) out.paid = 0;
  if (!spec.shipping) { out.shipping = 0; out.shippingTax = 0; }
  return out;
}

/** What the payment QR code holds: a UPI payment request when a UPI ID is set, otherwise the payment link. Empty when neither is usable. */
export function paymentQrText(d: Draft, t: Totals = computeTotals(d)): string {
  const spec = specOf(d.type);
  if (spec.layout === 'packing' || spec.layout === 'expenses') return '';
  const upi = (d.payment?.upi ?? '').trim();
  if (/^[\w.-]{2,256}@[A-Za-z][\w.-]{1,64}$/.test(upi)) {
    const parts = [`pa=${encodeURIComponent(upi)}`];
    if (d.seller.name.trim()) parts.push(`pn=${encodeURIComponent(d.seller.name.trim())}`);
    const due = spec.payments ? t.balance : t.total;
    if (d.currency === 'INR' && due > 0) parts.push(`am=${due.toFixed(2)}`);
    parts.push('cu=INR');
    if (d.number.trim()) parts.push(`tn=${encodeURIComponent(`${spec.title} ${d.number.trim()}`)}`);
    return `upi://pay?${parts.join('&')}`;
  }
  const link = (d.payment?.link ?? '').trim();
  return /^https?:\/\/[^\s<>"']+$/i.test(link) && link.length <= 1000 ? link : '';
}

/** Accepts a saved file or a stored draft and returns a complete, safe draft. Throws a plain message if it is not one. */
export function parseDraft(raw: unknown, fallbackType?: DocType): Draft {
  let v: any = raw;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { throw new Error('This file is not valid JSON.'); }
  }
  if (v && typeof v === 'object' && v.document && typeof v.document === 'object') v = v.document;
  else if (v && typeof v === 'object' && v.draft && typeof v.draft === 'object') v = v.draft;
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('This file does not contain a saved document.');
  const type: DocType | undefined = isDocType(v.type) ? v.type : fallbackType;
  if (!type || !Array.isArray(v.items)) throw new Error('This file does not contain a saved document.');
  const base = blankDraft(type);
  const logo = v.logo && typeof v.logo.data === 'string' && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(v.logo.data) && n(v.logo.width) > 0 && n(v.logo.height) > 0
    ? { data: v.logo.data as string, width: n(v.logo.width), height: n(v.logo.height) } : null;
  const one = <T extends string>(val: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(val as T) ? (val as T) : fallback);
  return {
    type, number: s(v.number, 60), date: s(v.date, 20) || base.date, due: s(v.due, 20),
    termsPreset: one(v.termsPreset, TERMS_PRESETS.map((t) => t.id), 'custom'),
    reference: s(v.reference, 300), placeOfSupply: s(v.placeOfSupply, 200),
    currency: CURRENCIES.some((c) => c.code === v.currency) ? v.currency : 'USD',
    locale: one(v.locale, LOCALES.map((l) => l.id), ''),
    seller: parseParty(v.seller), buyer: parseParty(v.buyer),
    items: (v.items as any[]).slice(0, 500).map(parseItem),
    discount: n(v.discount), discountType: v.discountType === 'amount' ? 'amount' : 'percent', shipping: n(v.shipping), shippingTax: n(v.shippingTax), paid: n(v.paid),
    taxInclusive: v.taxInclusive === true, taxLabel: s(v.taxLabel, 30) || 'Tax', taxIdLabel: s(v.taxIdLabel, 30) || 'Tax ID',
    gstSplit: one<GstSplit>(v.gstSplit, ['none', 'cgst-sgst', 'igst'], 'none'),
    taxes: Array.isArray(v.taxes) ? (v.taxes as any[]).slice(0, 10).map((t) => ({ name: s(t?.name, 40), rate: n(t?.rate) })) : [],
    payment: { details: s(v.payment?.details, 2000), link: s(v.payment?.link, 1000), upi: s(v.payment?.upi, 300) },
    showWords: v.showWords === true,
    template: one(v.template, TEMPLATES.map((t) => t.id), 'classic'),
    accent: typeof v.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.accent) ? v.accent.toLowerCase() : ACCENTS[0],
    paper: v.paper === 'Letter' ? 'Letter' : 'A4',
    notes: s(v.notes), terms: s(v.terms), logo,
  };
}
export const parseParty = (p: any): Party => ({ name: s(p?.name, 200), address: s(p?.address, 1000), email: s(p?.email, 200), phone: s(p?.phone, 100), taxId: s(p?.taxId, 100) });
export const parseItem = (it: any): LineItem => ({ id: newId(), description: s(it?.description, 1000), quantity: n(it?.quantity), rate: n(it?.rate),
  tax: n(it?.tax), discount: n(it?.discount), category: s(it?.category, 100), date: s(it?.date, 20) });
/** The file type drafts are saved as: JSON with a small envelope. */
export const DOC_FILE_TYPE = { description: 'Devvy document', extensions: ['devvydoc.json', 'json'], mime: 'application/json' };
export const DOC_FILE_APP = 'devvy-business-document';
/** The draft as the text of a document file: { app, version, document }. Line ids are left out; they are made again on opening. */
export function encodeDocFile(d: Draft): string {
  return JSON.stringify({ app: DOC_FILE_APP, version: 1, document: { ...d, items: d.items.map(({ id: _id, ...rest }) => rest) } }, null, 2);
}
/** Reads a document file. Throws a plain message for anything that is not one. */
export function parseDocFile(text: string): Draft {
  let v: any;
  try { v = JSON.parse(text); } catch { throw new Error('This file is not a Devvy document: it is not valid JSON.'); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('This file is not a Devvy document.');
  if (v.app !== undefined && v.app !== DOC_FILE_APP) throw new Error('This JSON file was made by something else, not by Business Documents.');
  if (typeof v.version === 'number' && v.version > 2) throw new Error('This document was saved by a newer version of Devvy and cannot be opened here.');
  const body = v.document ?? v.draft ?? (v.app === undefined ? v : undefined);
  if (!body || typeof body !== 'object' || !isDocType(body.type) || !Array.isArray(body.items)) {
    throw new Error('This JSON file is not a Devvy business document. Open a file saved from this screen.');
  }
  return parseDraft(body);
}
/** File name suggested for a draft, from its number: INV-0007.json. */
export function docFileName(d: Draft): string {
  const base = d.number.trim().replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^[-.]+|[-.]+$/g, '');
  return `${base || fileBase(d)}.json`;
}
export const serializeDraft = encodeDocFile;

export const storageKey = (type: DocType) => `devvy:business-documents:${type}`;

export function fileBase(d: Draft): string {
  const name = `${specOf(d.type).title} ${d.number}`.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return name || 'document';
}

export interface Column { key: 'date' | 'category' | 'description' | 'quantity' | 'rate' | 'discount' | 'tax' | 'amount'; label: string; right?: boolean; width: number }
/** Table columns for a document. Code, discount and tax columns appear only when a line uses them. Widths are fractions of the table width. */
export function columnsFor(d: Draft): Column[] {
  const layout = specOf(d.type).layout;
  if (layout === 'packing') return [{ key: 'description', label: 'Item', width: 0.56 }, { key: 'category', label: 'SKU', width: 0.26 }, { key: 'quantity', label: 'Quantity', right: true, width: 0.18 }];
  const hasDisc = d.items.some((i) => n(i.discount) > 0), hasTax = d.items.some((i) => n(i.tax) > 0);
  const hasCode = layout !== 'expenses' && d.items.some((i) => i.category.trim());
  const cols: Column[] = layout === 'expenses'
    ? [{ key: 'date', label: 'Date', width: 0.15 }, { key: 'category', label: 'Category', width: 0.18 }, { key: 'description', label: 'Description', width: 0 }, { key: 'rate', label: 'Amount', right: true, width: 0.15 }]
    : [{ key: 'description', label: 'Description', width: 0 }, ...(hasCode ? [{ key: 'category', label: codeLabel(d), width: 0.11 } as Column] : []),
      { key: 'quantity', label: layout === 'hours' ? 'Hours' : 'Qty', right: true, width: 0.09 }, { key: 'rate', label: layout === 'hours' ? 'Rate / hour' : 'Unit price', right: true, width: 0.16 }];
  if (hasDisc) cols.push({ key: 'discount', label: 'Disc.', right: true, width: 0.08 });
  if (hasTax) cols.push({ key: 'tax', label: d.gstSplit !== 'none' ? 'GST' : (d.taxLabel || 'Tax').slice(0, 9), right: true, width: 0.09 });
  cols.push({ key: 'amount', label: layout === 'expenses' ? 'Total' : 'Amount', right: true, width: 0.17 });
  const used = cols.reduce((a, c) => a + c.width, 0);
  return cols.map((c) => (c.key === 'description' ? { ...c, width: 1 - used } : c));
}
/** Heading of the per-line code column: HSN/SAC on a GST document, otherwise a plain item code. */
export const codeLabel = (d: Draft) => (d.gstSplit !== 'none' || /gst/i.test(d.taxLabel) ? 'HSN/SAC' : 'Code');
export function cellText(d: Draft, it: LineItem, line: LineTotals, key: Column['key'], plain = false): string {
  switch (key) {
    case 'date': return formatDate(it.date, d.locale);
    case 'category': return it.category;
    case 'description': return it.description;
    case 'quantity': return qty(n(it.quantity), localeFor(d.currency, d.locale));
    // A unit price can be finer than the currency's smallest unit ($0.0125 a request): show it as entered, up to 6 places.
    case 'rate': return money(n(it.rate), d.currency, plain, d.locale, 6);
    case 'discount': return n(it.discount) > 0 ? percent(n(it.discount)) : '';
    case 'tax': return n(it.tax) > 0 ? percent(n(it.tax)) : '';
    case 'amount': return money(specOf(d.type).layout === 'expenses' ? line.total : line.net, d.currency, plain, d.locale);
  }
}

export interface SummaryRow { label: string; value: string; strong?: boolean }
/** The totals block under the table, shared by the preview and the PDF. */
export function summaryRows(d: Draft, t: Totals, plain = false): SummaryRow[] {
  const spec = specOf(d.type);
  const m = (v: number) => money(v, d.currency, plain, d.locale);
  if (spec.layout === 'packing') return [{ label: 'Lines', value: String(d.items.length) }, { label: spec.totalLabel, value: qty(t.quantity), strong: true }];
  const rows: SummaryRow[] = [];
  if (spec.layout === 'hours') rows.push({ label: 'Total hours', value: qty(t.quantity) });
  rows.push({ label: t.inclusive && t.tax !== 0 ? 'Subtotal (tax included)' : 'Subtotal', value: m(t.subtotal) });
  if (t.lineDiscount > 0) rows.push({ label: 'Line discounts', value: m(-t.lineDiscount) });
  if (t.docDiscount > 0) rows.push({ label: d.discountType === 'amount' ? 'Discount' : `Discount (${percent(n(d.discount))})`, value: m(-t.docDiscount) });
  if (t.inclusive) {
    if (t.tax !== 0) rows.push({ label: 'Net of tax', value: m(t.taxable) });
    for (const x of t.taxLines) rows.push({ label: `Includes ${x.label}`, value: m(x.amount) });
  } else {
    if (t.taxLines.length && (t.lineDiscount > 0 || t.docDiscount > 0)) rows.push({ label: 'Taxable amount', value: m(t.taxable) });
    for (const x of t.taxLines) rows.push({ label: x.label, value: m(x.amount) });
  }
  if (t.shipping > 0) rows.push({ label: 'Shipping', value: m(t.shipping) });
  rows.push({ label: spec.totalLabel, value: m(t.total), strong: !spec.payments || t.paid === 0 });
  if (spec.payments && t.paid > 0) {
    rows.push({ label: spec.layout === 'expenses' ? 'Advance received' : 'Amount paid', value: m(-t.paid) });
    rows.push({ label: spec.layout === 'expenses' ? 'Amount to reimburse' : 'Balance due', value: m(t.balance), strong: true });
  }
  return rows;
}

/** Reference lines printed beside the title. */
export function metaRows(d: Draft): [string, string][] {
  const spec = specOf(d.type);
  const meta: [string, string][] = [[spec.numberLabel, d.number], [spec.dateLabel, formatDate(d.date, d.locale)]];
  if (spec.dueLabel && d.due) meta.push([spec.dueLabel, formatDate(d.due, d.locale)]);
  const preset = TERMS_PRESETS.find((p) => p.id === d.termsPreset);
  if (spec.payments && spec.dueLabel && preset && preset.id !== 'custom') meta.push(['Terms', preset.name]);
  if (spec.refLabel && d.reference) meta.push([spec.refLabel, d.reference]);
  if (d.placeOfSupply.trim()) meta.push(['Place of supply', d.placeOfSupply.trim()]);
  return meta.filter(([, v]) => v);
}
/** Whether the payment block is printed, and its lines. */
export function paymentLines(d: Draft): { details: string; upi: string; link: string } | null {
  const layout = specOf(d.type).layout;
  if (layout === 'packing' || layout === 'expenses') return null;
  const details = d.payment.details.trim(), upi = d.payment.upi.trim(), link = d.payment.link.trim();
  return details || upi || link ? { details, upi, link } : null;
}

export const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const multiline = (v: string) => esc(v).replace(/\r?\n/g, '<br>');

export const hexRgb = (hex: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex) ?? ['', '11', '18', '27'];
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
};
/** Black or white, whichever reads better on the accent colour (WCAG relative luminance). */
export function onAccent(hex: string): string {
  return pickReadable(hexRgb(hex), '#111827', '#ffffff');
}

/** A QR code as modules, row by row (the shape `qrcode`'s `create().modules` has). */
export interface QrMatrix { size: number; data: ArrayLike<number | boolean> }
/** Crisp vector QR code with a four-module quiet zone. */
export function qrSvg(qr: QrMatrix): string {
  let path = '';
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      if (!qr.data[y * qr.size + x]) continue;
      let w = 1;
      while (x + w < qr.size && qr.data[y * qr.size + x + w]) w++;
      path += `M${x + 4} ${y + 4}h${w}v1h-${w}z`;
      x += w - 1;
    }
  }
  const side = qr.size + 8;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges"><rect width="${side}" height="${side}" fill="#fff"/><path fill="#000" d="${path}"/></svg>`;
}

export const DOC_CSS = `
.bdoc{--a:#111827;--on:#fff;--pad:48px;box-sizing:border-box;width:100%;background:#fff;color:#1f2937;font:13px/1.5 "Inter","Noto Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;padding:var(--pad);-webkit-print-color-adjust:exact;print-color-adjust:exact}
.bdoc *{box-sizing:border-box}
.bdoc .head{display:flex;justify-content:space-between;align-items:flex-start;gap:24px}
.bdoc .logo{max-height:64px;max-width:200px;display:block}
.bdoc h1{margin:0;font-size:26px;line-height:1.1;font-weight:700;letter-spacing:.02em;text-transform:uppercase;color:var(--a);text-align:right}
.bdoc .meta{margin-top:10px;margin-left:auto;border-collapse:collapse}
.bdoc .meta td{padding:1px 0 1px 16px;text-align:right;vertical-align:top}
.bdoc .meta td:first-child{color:#6b7280}
.bdoc .meta td:last-child{font-weight:600;color:#111827;overflow-wrap:anywhere;max-width:260px}
.bdoc .parties{display:flex;gap:32px;margin-top:28px}
.bdoc .party{flex:1;min-width:0;overflow-wrap:anywhere}
.bdoc .lbl{font-size:10px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#6b7280;margin-bottom:4px}
.bdoc .name{font-weight:600;color:#111827;font-size:14px}
.bdoc .muted{color:#4b5563}
.bdoc table.items{width:100%;border-collapse:collapse;margin-top:28px;table-layout:fixed}
.bdoc table.items thead{display:table-header-group}
.bdoc table.items tr{break-inside:avoid;page-break-inside:avoid}
.bdoc table.items th{font-size:10px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#374151;background:#f3f4f6;padding:8px 10px;text-align:left}
.bdoc table.items td{padding:8px 10px;border-bottom:1px solid #e5e7eb;vertical-align:top;overflow-wrap:anywhere}
.bdoc .r{text-align:right !important;white-space:nowrap;font-variant-numeric:tabular-nums}
.bdoc .below{display:flex;justify-content:space-between;gap:32px;margin-top:20px;break-inside:avoid;page-break-inside:avoid}
.bdoc .cats,.bdoc .left{flex:1;min-width:0}
.bdoc .sum{margin-left:auto;border-collapse:collapse;min-width:250px}
.bdoc .sum td{padding:4px 0 4px 24px;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.bdoc .sum td:first-child{color:#4b5563;text-align:left;padding-left:0;white-space:normal}
.bdoc .sum tr.strong td{font-weight:700;font-size:15px;color:#111827;border-top:2px solid var(--a);padding-top:8px}
.bdoc .words{margin-top:14px;color:#374151;break-inside:avoid;page-break-inside:avoid}
.bdoc .pay{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;margin-top:24px;padding:14px 16px;border:1px solid #e5e7eb;border-radius:8px;break-inside:avoid;page-break-inside:avoid}
.bdoc .pay .txt{min-width:0;overflow-wrap:anywhere}
.bdoc .pay a{color:var(--a);text-decoration:underline;word-break:break-all}
.bdoc .pay .k{color:#6b7280}
.bdoc .qr{flex:none;text-align:center;font-size:10px;color:#6b7280;line-height:1.3}
.bdoc .qr svg{display:block;width:104px;height:104px;margin-bottom:2px}
.bdoc .block{margin-top:24px;white-space:normal;overflow-wrap:anywhere;break-inside:avoid;page-break-inside:avoid}
.bdoc .empty{color:#9ca3af;font-style:italic}

.bdoc.t-modern .head{background:var(--a);color:var(--on);margin:calc(var(--pad) * -1) calc(var(--pad) * -1) 0;padding:34px var(--pad) 30px;align-items:center}
.bdoc.t-modern h1{color:var(--on);font-size:30px;letter-spacing:.04em}
.bdoc.t-modern .meta td:first-child{color:var(--on);opacity:.75}
.bdoc.t-modern .meta td:last-child{color:var(--on)}
.bdoc.t-modern .logo{background:#fff;padding:8px;border-radius:8px;max-height:80px}
.bdoc.t-modern .brand-name{font-size:18px;font-weight:700;color:var(--on)}
.bdoc.t-modern .party{background:#f8fafc;border-left:3px solid var(--a);border-radius:0 6px 6px 0;padding:12px 14px}
.bdoc.t-modern .parties{gap:16px}
.bdoc.t-modern .lbl{color:var(--a)}
.bdoc.t-modern table.items th{background:transparent;color:var(--a);border-bottom:2px solid var(--a)}
.bdoc.t-modern .sum{min-width:270px}
.bdoc.t-modern .sum td{padding:4px 12px}
.bdoc.t-modern .sum td:first-child{padding-left:12px}
.bdoc.t-modern .sum tr.strong td{background:var(--a);color:var(--on);border-top:0;padding:9px 12px}
.bdoc.t-modern .sum tr.strong td:first-child{border-radius:6px 0 0 6px}
.bdoc.t-modern .sum tr.strong td:last-child{border-radius:0 6px 6px 0}
.bdoc.t-modern .pay{background:#f8fafc;border-color:#e2e8f0}

.bdoc.t-minimal{color:#27272a}
.bdoc.t-minimal .head{flex-direction:row-reverse}
.bdoc.t-minimal h1{text-align:left;font-weight:300;font-size:36px;text-transform:none;letter-spacing:-.01em;color:#18181b}
.bdoc.t-minimal .title::after{content:"";display:block;width:44px;height:3px;background:var(--a);margin-top:16px}
.bdoc.t-minimal .meta{margin-left:0;margin-top:12px}
.bdoc.t-minimal .meta td{text-align:left;padding:1px 18px 1px 0}
.bdoc.t-minimal .parties{border-top:1px solid #d4d4d8;padding-top:20px;margin-top:24px}
.bdoc.t-minimal .lbl{color:var(--a);font-weight:500}
.bdoc.t-minimal table.items th{background:transparent;border-bottom:1px solid #18181b;padding-left:0;padding-right:0;font-weight:500}
.bdoc.t-minimal table.items td{padding-left:0;padding-right:0;border-bottom:1px solid #e4e4e7}
.bdoc.t-minimal table.items th + th,.bdoc.t-minimal table.items td + td{padding-left:12px}
.bdoc.t-minimal .sum tr.strong td{border-top:1px solid #18181b;font-weight:600;font-size:16px}
.bdoc.t-minimal .pay{border:0;border-top:1px solid #d4d4d8;border-radius:0;padding:16px 0 0}

.bdoc.t-ledger{font-size:12px}
.bdoc.t-ledger .head{border:1px solid #374151;padding:14px 16px;align-items:center}
.bdoc.t-ledger h1{font-size:20px}
.bdoc.t-ledger .meta{margin-top:6px}
.bdoc.t-ledger .parties{gap:0;margin-top:0}
.bdoc.t-ledger .party{border:1px solid #374151;border-top:0;padding:10px 16px}
.bdoc.t-ledger .party + .party{border-left:0}
.bdoc.t-ledger table.items{margin-top:14px}
.bdoc.t-ledger table.items th{background:var(--a);color:var(--on);border:1px solid #374151;padding:6px 8px}
.bdoc.t-ledger table.items td{border:1px solid #374151;padding:6px}
.bdoc.t-ledger .below{margin-top:14px}
.bdoc.t-ledger .sum{min-width:290px}
.bdoc.t-ledger .sum td,.bdoc.t-ledger .sum td:first-child{border:1px solid #374151;padding:5px 10px}
.bdoc.t-ledger .sum tr.strong td{border-top:1px solid #374151;background:#f3f4f6;font-size:13px;padding-top:6px}
.bdoc.t-ledger .pay{border-color:#374151;border-radius:0}
.bdoc.t-ledger .words{border:1px solid #374151;padding:8px 12px}
`;

export interface RenderOptions { qr?: QrMatrix | null }

/** The document as self-contained markup (all user text escaped). Style it with DOC_CSS. The same markup is previewed, printed and sent to the PDF engine. */
export function renderDocHtml(d: Draft, opts: RenderOptions = {}): string {
  const spec = specOf(d.type);
  const t = computeTotals(d);
  const cols = columnsFor(d);
  const idLabel = spec.layout === 'expenses' ? '' : `${d.taxIdLabel || 'Tax ID'}: `;
  const party = (label: string, p: Party) => `<div class="party"><div class="lbl">${esc(label)}</div>`
    + (p.name ? `<div class="name">${esc(p.name)}</div>` : `<div class="empty">Not set</div>`)
    + (p.address ? `<div class="muted">${multiline(p.address)}</div>` : '')
    + [p.email, p.phone].filter(Boolean).map((x) => `<div class="muted">${esc(x)}</div>`).join('')
    + (p.taxId ? `<div class="muted">${esc(idLabel)}${esc(p.taxId)}</div>` : '') + `</div>`;
  const brand = d.logo ? `<img class="logo" alt="" src="${esc(d.logo.data)}">` : d.template === 'modern' && d.seller.name ? `<div class="brand-name">${esc(d.seller.name)}</div>` : '';
  const head = `<div class="head"><div class="brand">${brand}</div>`
    + `<div class="title"><h1>${esc(spec.title)}</h1><table class="meta">${metaRows(d).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table></div></div>`;
  const rows = d.items.map((it, i) => `<tr>${cols.map((c) => `<td${c.right ? ' class="r"' : ''}>${multiline(cellText(d, it, t.lines[i], c.key))}</td>`).join('')}</tr>`).join('');
  const table = `<table class="items"><colgroup>${cols.map((c) => `<col style="width:${(c.width * 100).toFixed(2)}%">`).join('')}</colgroup>`
    + `<thead><tr>${cols.map((c) => `<th${c.right ? ' class="r"' : ''}>${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;
  const cats = spec.layout === 'expenses' && t.byCategory.length
    ? `<div class="cats"><div class="lbl">By category</div><table class="sum" style="margin-left:0">${t.byCategory.map((c) => `<tr><td>${esc(c.category)}</td><td>${esc(money(c.amount, d.currency, false, d.locale))}</td></tr>`).join('')}</table></div>` : '<div class="left"></div>';
  const sum = `<table class="sum">${summaryRows(d, t).map((r) => `<tr${r.strong ? ' class="strong"' : ''}><td>${esc(r.label)}</td><td>${esc(r.value)}</td></tr>`).join('')}</table>`;
  const words = d.showWords && spec.layout !== 'packing'
    ? `<div class="words"><span class="lbl">Amount in words</span><div>${esc(amountInWords(spec.payments && t.paid > 0 ? t.balance : t.total, d.currency))}</div></div>` : '';
  const p = paymentLines(d);
  let pay = '';
  if (p) {
    const safeLink = /^https?:\/\/[^\s<>"']+$/i.test(p.link);
    pay = `<div class="pay"><div class="txt"><div class="lbl">Payment details</div>`
      + (p.details ? `<div class="muted">${multiline(p.details)}</div>` : '')
      + (p.upi ? `<div class="muted"><span class="k">UPI ID:</span> ${esc(p.upi)}</div>` : '')
      + (p.link ? `<div class="muted"><span class="k">Pay online:</span> ${safeLink ? `<a href="${esc(p.link)}">${esc(p.link)}</a>` : esc(p.link)}</div>` : '')
      + `</div>${opts.qr ? `<div class="qr">${qrSvg(opts.qr)}Scan to pay</div>` : ''}</div>`;
  }
  const block = (label: string, v: string) => (v.trim() ? `<div class="block"><div class="lbl">${label}</div><div class="muted">${multiline(v)}</div></div>` : '');
  const accent = /^#[0-9a-fA-F]{6}$/.test(d.accent) ? d.accent : ACCENTS[0];
  return `<div class="bdoc t-${esc(d.template)}" style="--a:${accent};--on:${onAccent(accent)}">${head}<div class="parties">${party(spec.sellerLabel, d.seller)}${party(spec.buyerLabel, d.buyer)}</div>${table}`
    + `<div class="below">${cats}${sum}</div>${words}${pay}${block('Notes', d.notes)}${block('Terms', d.terms)}</div>`;
}

/**
 * A complete page for printing and for the PDF engine. Page size and margins come from @page: the first page has no
 * top margin so a header band can reach the paper edge, and later pages keep a 12 mm top and bottom margin.
 */
export const printPage = (d: Draft, opts: RenderOptions = {}) => `<!doctype html><html lang="${esc(localeFor(d.currency, d.locale))}"><head><meta charset="utf-8"><title>${esc(`${specOf(d.type).title} ${d.number}`.trim())}</title>`
  + `<style>@page{size:${d.paper === 'Letter' ? 'Letter' : 'A4'};margin:12mm 0}@page:first{margin-top:0}html,body{margin:0;background:#fff}${DOC_CSS}.bdoc{--pad:14mm}</style></head><body>${renderDocHtml(d, opts)}</body></html>`;

/** Swaps common typographic characters for plain ones the built-in PDF fonts can draw. */
export const pdfPlain = (v: string) => v.replace(/[‘’′]/g, "'").replace(/[“”″]/g, '"').replace(/[‐-―−]/g, '-')
  .replace(/…/g, '...').replace(/[•·]/g, '-').replace(/[ -  ]/g, ' ').replace(/\t/g, '  ');
/** Text ready for the built-in PDF fonts: anything they cannot draw becomes "?". */
export const pdfText = (v: string) => pdfPlain(v).replace(/[^\x20-\x7e -ÿ\n]/g, '?');

/** Every piece of user text on the document, for checking what a PDF font can draw. */
export function docText(d: Draft): string {
  return [d.number, d.reference, d.placeOfSupply, d.notes, d.terms, d.taxLabel, d.taxIdLabel, d.payment.details, d.payment.upi, d.payment.link,
    ...d.taxes.map((t) => t.name), ...Object.values(d.seller), ...Object.values(d.buyer), ...d.items.flatMap((i) => [i.description, i.category])].join('\n');
}
/** True when every character can be drawn by the built-in (Western European) PDF fonts. */
export function pdfSafe(d: Draft): boolean {
  return PDF_SAFE.test(pdfPlain(docText(d)).replace(/[\r\n]/g, ''));
}

/* Saved clients, items, business profile and finished documents. All kept in localStorage on this device. */

export interface SavedItem { description: string; rate: number; tax: number; category: string }
export interface HistoryEntry { id: string; savedAt: number; draft: Draft }
export const LIB_KEYS = {
  clients: 'devvy:business-documents:clients', items: 'devvy:business-documents:items',
  seller: 'devvy:business-documents:seller', history: 'devvy:business-documents:history',
} as const;

/** Adds an entry or replaces the one with the same key (ignoring case), newest first, capped. */
export function upsert<T>(list: T[], entry: T, key: (t: T) => string, max = 200): T[] {
  const k = key(entry).trim().toLowerCase();
  return [entry, ...list.filter((x) => key(x).trim().toLowerCase() !== k)].slice(0, max);
}
/** Reads a stored list, dropping anything that does not parse. */
export function parseList<T>(raw: string | null | undefined, parse: (v: any) => T | null): T[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.map((x) => { try { return parse(x); } catch { return null; } }).filter((x): x is T => x !== null) : [];
  } catch { return []; }
}
export const parseClient = (v: any): Party | null => { const p = parseParty(v); return p.name.trim() ? p : null; };
export const parseSavedItem = (v: any): SavedItem | null => {
  const it = parseItem(v);
  return it.description.trim() ? { description: it.description, rate: it.rate, tax: it.tax, category: it.category } : null;
};
export const parseHistory = (v: any): HistoryEntry | null =>
  (v && typeof v.id === 'string' && v.draft ? { id: v.id.slice(0, 40), savedAt: n(v.savedAt), draft: parseDraft(v.draft) } : null);
/** One line for a saved document in a picker. */
export function historyLabel(h: HistoryEntry): string {
  const d = h.draft, t = computeTotals(d);
  const amount = specOf(d.type).layout === 'packing' ? `${qty(t.quantity)} items` : money(t.total, d.currency, false, d.locale);
  return [d.number || specOf(d.type).name, d.buyer.name, amount, formatDate(d.date, d.locale)].filter(Boolean).join(' · ');
}
/** The highest number already used for a document type among saved documents and the open draft, so the next one never repeats. */
export function lastNumber(type: DocType, current: string, history: HistoryEntry[]): string {
  const digits = (v: string) => { const m = /(\d+)\D*$/.exec(v); return m ? Number(m[1]) : -1; };
  return history.filter((h) => h.draft.type === type).map((h) => h.draft.number).reduce((best, v) => (digits(v) > digits(best) ? v : best), current);
}
