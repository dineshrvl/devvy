/** Reconcile & Match presets: the names of the two files and the header names tried for each column. Kept apart from the engine (_reconcile.ts) so the tool's options can show the labels without loading it. */
export type PresetId = 'generic' | 'bank' | 'vendor' | 'gstr2b' | 'stock' | 'marketplace';

export interface Preset {
  id: PresetId;
  /** What each file is called in the results. */
  labels: [string, string];
  /** Header names tried, in order, when a column option is left empty. A key may have several parts (GSTIN + invoice number). */
  key: string[][];
  amount: string[]; debit: string[]; credit: string[]; date: string[]; text: string[];
  /** Region the preset belongs to, shown in its name. */
  region?: string;
}

const DATE = ['date', 'transaction date', 'txn date', 'tran date', 'posting date', 'post date', 'booking date', 'value date', 'entry date', 'posted', 'posted date', 'document date', 'doc date', 'invoice date', 'bill date', 'datum', 'buchungstag', 'fecha', 'data'];
const AMOUNT = ['amount', 'transaction amount', 'amt', 'net amount', 'value', 'total', 'betrag', 'importe', 'montant', 'importo', 'bedrag'];
const DEBIT = ['debit', 'debits', 'debit amount', 'withdrawal', 'withdrawals', 'withdrawal amt', 'withdrawal amount', 'paid out', 'money out', 'outflow', 'dr', 'debit amt', 'soll', 'debe'];
const CREDIT = ['credit', 'credits', 'credit amount', 'deposit', 'deposits', 'deposit amt', 'deposit amount', 'paid in', 'money in', 'inflow', 'cr', 'credit amt', 'haben', 'haber'];
const TEXT = ['description', 'narration', 'details', 'transaction details', 'particulars', 'memo', 'payee', 'remarks', 'reference', 'ref', 'cheque no', 'check number', 'chq no', 'name', 'text', 'verwendungszweck', 'concepto', 'libellé', 'libelle'];
const INVOICE = ['invoice number', 'invoice no', 'invoice no.', 'invoice #', 'inv no', 'invoice', 'bill no', 'bill number', 'document number', 'document no', 'doc no', 'doc number', 'document', 'doc', 'reference', 'ref', 'ref no', 'your reference', 'our reference'];

export const PRESETS: Record<PresetId, Preset> = {
  generic: { id: 'generic', labels: ['A', 'B'], key: [['id', 'key', 'reference', 'ref']], amount: AMOUNT, debit: DEBIT, credit: CREDIT, date: DATE, text: TEXT },
  bank: { id: 'bank', labels: ['Bank', 'Books'], key: [], amount: AMOUNT, debit: DEBIT, credit: CREDIT, date: DATE, text: TEXT },
  vendor: { id: 'vendor', labels: ['Statement', 'Ledger'], key: [INVOICE], amount: ['amount', 'invoice amount', 'invoice value', 'balance', 'open amount', 'outstanding', 'total', 'value', 'net amount'], debit: DEBIT, credit: CREDIT, date: DATE, text: TEXT },
  gstr2b: {
    id: 'gstr2b', labels: ['GSTR-2B', 'Register'], region: 'India',
    key: [['gstin of supplier', 'supplier gstin', 'gstin/uin of supplier', 'gstin of the supplier', 'gstin', 'gstin/uin', 'vendor gstin', 'party gstin'],
      ['invoice number', 'invoice no', 'invoice no.', 'inv no', 'bill no', 'bill number', 'document number', 'doc no', 'invoice']],
    amount: ['integrated tax + central tax + state/ut tax', 'igst + cgst + sgst', 'igst amount + cgst amount + sgst amount', 'total tax', 'tax amount', 'total gst', 'gst amount', 'itc available', 'invoice value', 'taxable value'],
    debit: [], credit: [], date: ['invoice date', 'document date', 'bill date', 'date'], text: ['trade/legal name', 'trade name', 'legal name', 'supplier name', 'vendor name', 'party name', 'name'],
  },
  stock: { id: 'stock', labels: ['Count', 'System'], key: [['sku', 'item code', 'item', 'product code', 'article', 'part number', 'part no', 'barcode', 'ean', 'code']], amount: ['quantity', 'qty', 'counted', 'count', 'on hand', 'stock', 'balance', 'units', 'menge', 'cantidad'], debit: [], credit: [], date: [], text: ['description', 'name', 'item name', 'product name'] },
  marketplace: { id: 'marketplace', labels: ['Settlement', 'Orders'], key: [['order id', 'order number', 'order no', 'order', 'amazon order id', 'order_id', 'ordernumber']], amount: ['net amount', 'net payout', 'payout', 'total', 'amount', 'order total', 'grand total', 'net', 'value'], debit: [], credit: [], date: ['date', 'order date', 'settlement date', 'posted date', 'date/time'], text: ['sku', 'description', 'product'] },
};
