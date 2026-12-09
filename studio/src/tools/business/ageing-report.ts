import { defineTool, Idle, type Output } from '~/core/types';
import { fmt } from '~/tools/_shared/files';
import { ageing } from '~/tools/data/_ageing';
import { isoDay, parseDay, today } from '~/tools/data/_values';
import { readSideTable, workbook } from '~/tools/data/_sheets';

/** Sample invoices dated relative to today, so the buckets are filled whenever the tool is opened. */
function sample(): string {
  const t = today();
  const d = (ago: number) => isoDay(t - ago);
  return `Customer,Invoice,Invoice date,Due date,Amount,Paid
Acme Ltd,INV-1001,${d(130)},${d(100)},4200.00,0
Acme Ltd,INV-1042,${d(50)},${d(20)},1850.50,850.50
Globex,INV-1050,${d(80)},${d(50)},3100.00,0
Globex,INV-1077,${d(10)},${d(-20)},990.00,0
Initech,INV-1063,${d(95)},${d(65)},620.00,0
Initech,INV-1081,${d(35)},${d(5)},2400.00,2400.00
Umbrella,CN-0007,${d(40)},${d(40)},-150.00,0`;
}

export default defineTool({
  id: 'ageing-report', name: 'AR & AP Ageing', category: 'business', icon: 'CalendarClock',
  description: 'Receivables or payables ageing from an invoice list: 0-30, 31-60, 61-90 and over 90 days (or your own buckets) per customer or vendor, as of any date.',
  keywords: ['ageing report', 'aging report', 'ar aging', 'ar ageing', 'ap aging', 'ap ageing', 'accounts receivable aging', 'accounts payable aging', 'debtors ageing', 'creditors ageing', 'overdue invoices', 'collections', 'days past due', 'aging buckets'],
  modes: [
    { id: 'ageing-report', name: 'AR & AP Ageing',
      help: {
        summary: 'Turns a list of open invoices into an ageing report: how much each customer (or vendor) owes, split into buckets by days past due or since the invoice date, as of the date you choose. Use it for collections priority, month-end reporting and bad-debt reviews.',
        steps: [
          'Paste or choose the open invoice list (CSV or Excel) with customer, invoice date, due date and open amount. Columns are found from their names.',
          'If there is no open-amount column, name it as "Amount - Paid".',
          'Choose the as-of date (empty is today) and whether to age from the due date or the invoice date.',
          'Change the bucket edges if you use others (30, 60, 90, 120). Download the workbook.',
        ],
        example: { input: 'Acme Ltd, due 100 days ago, 4200.00', output: 'Acme Ltd: Over 90 = 4200.00' },
        notes: [
          'Without a due date column, the due date is the invoice date plus the credit days you enter.',
          'Credit notes (negative amounts) reduce the bucket they fall in. Rows with a zero amount are left out.',
          'Amounts with a decimal comma or point, currency signs and brackets, and dates day first, month first or ISO are all read; set them if detection guesses wrong.',
          'Read on this device; nothing is uploaded.',
        ] },
      inputs: [
        { id: 'src', kind: 'code', language: 'csv', label: 'Invoices (CSV)', sample: sample() },
        { id: 'file', kind: 'file', label: 'Or a CSV or Excel file', accept: '.csv,.tsv,.tab,.txt,.xlsx,.xlsm,.xlsb,.xls,.ods,text/csv', hint: 'Used instead of the text above.' },
      ],
      options: [
        { id: 'asOf', label: 'As of', kind: 'date', default: '', help: 'Empty: today.' },
        { id: 'basis', label: 'Age from', kind: 'select', default: 'due', choices: [{ value: 'due', label: 'Due date (days overdue)' }, { value: 'invoice', label: 'Invoice date (age of the invoice)' }] },
        { id: 'buckets', label: 'Bucket edges', kind: 'text', default: '30, 60, 90', help: 'Upper edge of each bucket in days. 30, 60, 90 gives 0-30, 31-60, 61-90 and Over 90.' },
        { id: 'party', label: 'Customer or vendor column', kind: 'text', default: '', placeholder: 'found from the headers' },
        { id: 'amount', label: 'Open amount column', kind: 'text', default: 'Amount - Paid', placeholder: 'found from the headers', help: 'One column, or several with spaces around + and -. Empty: found from the headers.' },
        { id: 'date', label: 'Invoice date column', kind: 'text', default: '', placeholder: 'found from the headers' },
        { id: 'due', label: 'Due date column', kind: 'text', default: '', placeholder: 'found from the headers', help: '"-" to use the invoice date plus the credit days below.' },
        { id: 'terms', label: 'Credit days when there is no due date', kind: 'number', default: 30, min: 0, max: 365, unit: 'days' },
        { id: 'doc', label: 'Invoice number column', kind: 'text', default: '', placeholder: 'found from the headers' },
        { id: 'decimal', label: 'Decimal separator', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Detect' }, { value: 'point', label: 'Point (1,234.56)' }, { value: 'comma', label: 'Comma (1.234,56)' }] },
        { id: 'dateOrder', label: 'Dates with slashes or dots', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Detect' }, { value: 'dmy', label: 'Day first (31/03/2024)' }, { value: 'mdy', label: 'Month first (03/31/2024)' }] },
        { id: 'sheet', label: 'Sheet in an Excel file', kind: 'text', default: '', placeholder: 'first sheet' },
      ],
      run: async (ctx) => {
        const t = await readSideTable(ctx, 'src', 'file', String(ctx.opt.sheet ?? ''));
        if (!t) throw new Idle();
        const asOfText = String(ctx.opt.asOf ?? '').trim();
        const asOf = asOfText ? parseDay(asOfText.slice(0, 10)) : today();
        if (Number.isNaN(asOf)) throw new Error(`"${asOfText}" is not a date.`);
        const out = ageing({
          t, asOf, party: ctx.opt.party, date: ctx.opt.date, due: ctx.opt.due, doc: ctx.opt.doc, terms: Number(ctx.opt.terms ?? 30),
          amount: String(ctx.opt.amount ?? '').trim() && amountFits(t.columns, String(ctx.opt.amount)) ? String(ctx.opt.amount) : '',
          basis: ctx.opt.basis === 'invoice' ? 'invoice' : 'due', buckets: String(ctx.opt.buckets ?? '30, 60, 90'), decimal: ctx.opt.decimal, dateOrder: ctx.opt.dateOrder,
        });
        const { byParty, detail, skipped } = out.sheets;
        const xlsx = await workbook([byParty, detail, ...(skipped.rows.length ? [skipped] : [])], out.summary);
        const parts: { title: string; output: Output }[] = [
          { title: 'Summary', output: { kind: 'kv', hero: true, rows: out.summary.map((r) => (r.hint ? r : { label: r.label, value: r.value })) } },
          { title: `By ${byParty.columns[0].toLowerCase()} (${fmt(byParty.rows.length - 2)})`, output: { kind: 'table', columns: byParty.columns, rows: byParty.rows.slice(0, 2000), filename: 'ageing-by-party.csv' } },
          { title: `Invoices (${fmt(detail.rows.length)})`, output: { kind: 'table', columns: detail.columns, rows: detail.rows.slice(0, 2000), filename: 'ageing-invoices.csv' } },
          ...(skipped.rows.length ? [{ title: `Skipped (${fmt(skipped.rows.length)})`, output: { kind: 'table' as const, columns: skipped.columns, rows: skipped.rows } }] : []),
          { title: 'Download', output: { kind: 'files', files: [{ blob: xlsx, filename: `ageing-${isoDay(asOf)}.xlsx` }] } },
        ];
        return { kind: 'multi', parts };
      } },
  ],
});

/** The default "Amount - Paid" applies only when the file has those columns; otherwise the amount is found from the headers. */
function amountFits(columns: string[], expr: string): boolean {
  const names = expr.split(/\s+[+-]\s+/).map((s) => s.trim().toLowerCase());
  const have = new Set(columns.map((c) => c.toLowerCase()));
  return names.every((n) => have.has(n) || (/^\d+$/.test(n) && +n >= 1 && +n <= columns.length));
}
