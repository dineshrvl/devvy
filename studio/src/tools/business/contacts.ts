import { defineTool, Idle, type KvRow, type Output } from '~/core/types';
import { fmt, text } from '~/tools/_shared/files';
import { COUNTRIES, regionOption, useRegion } from '~/tools/_shared/regions';
import { columnList, toCsv, type Table } from '~/tools/data/_csv';
import { parseCsvAsync } from '~/tools/data/_parse';
import { checkEmail, companyDomain, duplicateGroups, emailStatus, findColumns, hashInput, phoneLib, sha256Hex, splitName, toE164 } from './_contacts';

export const CONTACTS_SAMPLE = `Name,Email,Phone,Company
"Smith, John",John.Smith@Acme.com,(415) 555-2671,Acme
Dr. Priya Raman,priya.raman@gmial.com,+91 98765 43210,
MARIA VAN DER BERG,info@bergtrading.nl,0031 20 123 4567,Berg Trading
john smith,john.smith@acme.com,415-555-2671,Acme Inc
Kenji Sato,kenji@mailinator.com,+81 3-1234-5678,
Ana Lopez,ana.lopez@example,555 1234,`;

/** Countries offered as the default for numbers written without a country code. */
const PHONE_REGIONS = Object.values(COUNTRIES).sort((a, b) => a.name.localeCompare(b.name)).map((c) => c.code);
const phoneCountry = (opt: Record<string, any>) => {
  const other = String(opt.otherCountry ?? '').trim().toUpperCase();
  return opt.country === 'other' && /^[A-Z]{2}$/.test(other) ? other : useRegion(opt, PHONE_REGIONS, 'country');
};
const countryOpt = regionOption(PHONE_REGIONS, { id: 'country', label: 'Default country for phone numbers', help: 'Used for numbers written without a + country code. Starts on the region you picked last time, or the one in your browser\'s language settings.', extra: [{ value: 'other', label: 'Other (enter the code)' }] });
const otherOpt = { id: 'otherCountry', label: 'Country code (2 letters)', kind: 'text' as const, default: '', placeholder: 'e.g. KE', showIf: (o: Record<string, any>) => o.country === 'other' };

type Ctx = { input: Record<string, string>; files?: Record<string, File[]>; opt: Record<string, any>; signal?: AbortSignal };
async function readTable(ctx: Ctx): Promise<Table> {
  const t = await parseCsvAsync(ctx.files?.file?.[0] ?? text(ctx as any), { signal: ctx.signal });
  if (!t.columns.length || !t.rows.length) throw new Idle();
  return t;
}
const lines = (ctx: Ctx) => text(ctx as any).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
const csvInputs = [
  { id: 'src', kind: 'code' as const, language: 'csv', label: 'Contacts (CSV)', sample: CONTACTS_SAMPLE },
  { id: 'file', kind: 'file' as const, label: 'Or a CSV file', accept: '.csv,.tsv,.txt,text/csv,text/plain', hint: 'An export from your CRM, email tool or spreadsheet. A file here is used instead of the text above.' },
];
const PRIVATE = 'Everything runs on this device: no address or number is sent anywhere, and nothing is checked against a mail server.';
const pick = (t: Table, ref: unknown, found: number) => (String(ref ?? '').trim() ? columnList(t, String(ref))[0] : found);

export interface CleanOptions { country: string; split: boolean; domain: boolean; dedupe: 'off' | 'email' | 'phone' | 'either'; dropInvalid: boolean; columns?: { email?: string; phone?: string; name?: string } }
/** Clean a contact table. Exported for tests. */
export async function cleanContacts(t: Table, o: CleanOptions) {
  const L = await phoneLib();
  const found = findColumns(t.columns, t.rows);
  const emailCol = pick(t, o.columns?.email, found.email);
  const phoneCols = String(o.columns?.phone ?? '').trim() ? columnList(t, String(o.columns!.phone)) : found.phones;
  const nameCol = pick(t, o.columns?.name, found.name);
  const issues: (string | number)[][] = [];
  const counts = { invalidEmail: 0, typo: 0, role: 0, disposable: 0, phones: 0, badPhones: 0 };
  const added: string[] = [];
  if (emailCol >= 0) added.push('Email status');
  if (o.split && nameCol >= 0) added.push('First name', 'Middle name', 'Last name');
  if (o.domain && emailCol >= 0) added.push('Company domain');
  phoneCols.forEach((c) => added.push(`${t.columns[c]} status`));
  const columns = [...t.columns, ...added];
  const rows: string[][] = [];
  const keys: string[][] = [];
  t.rows.forEach((r, i) => {
    const row = [...r];
    const extra: string[] = [];
    const key: string[] = [];
    let drop = false;
    if (emailCol >= 0) {
      const c = checkEmail(r[emailCol] ?? '');
      row[emailCol] = c.email;
      const st = emailStatus(c);
      extra.push(st);
      if (c.email && !c.valid) { counts.invalidEmail++; drop = o.dropInvalid; }
      if (c.suggestion) counts.typo++;
      if (c.role) counts.role++;
      if (c.disposable) counts.disposable++;
      if (st && st !== 'OK') issues.push([i + 2, t.columns[emailCol], r[emailCol] ?? '', st]);
      if (c.valid && (o.dedupe === 'email' || o.dedupe === 'either')) key.push(`e:${c.email}`);
      if (o.split && nameCol >= 0) { const n = splitName(r[nameCol] ?? ''); extra.push(n.first, n.middle, n.last); }
      if (o.domain) extra.push(companyDomain(c));
    } else if (o.split && nameCol >= 0) { const n = splitName(r[nameCol] ?? ''); extra.push(n.first, n.middle, n.last); }
    for (const pc of phoneCols) {
      const p = toE164(L, r[pc] ?? '', o.country);
      if (p.input) counts.phones++;
      if (p.e164) row[pc] = p.e164;
      if (p.input && !p.valid) { counts.badPhones++; issues.push([i + 2, t.columns[pc], p.input, p.status]); }
      extra.push(p.status);
      if (p.valid && (o.dedupe === 'phone' || o.dedupe === 'either')) key.push(`p:${p.e164}`);
    }
    rows.push(drop ? [] : [...row, ...extra]);
    keys.push(drop ? [] : key);
  });
  // De-duplicate: keep the first row of each group and fill its blanks from the later rows.
  const group = o.dedupe === 'off' ? rows.map((_, i) => i) : duplicateGroups(keys);
  const kept: string[][] = [];
  const at = new Map<number, string[]>();
  let merged = 0;
  rows.forEach((r, i) => {
    if (!r.length) return;
    const g = group[i];
    const first = at.get(g);
    if (!first) { at.set(g, r); kept.push(r); return; }
    merged++;
    r.forEach((v, k) => { if (!first[k] && v) first[k] = v; });
    issues.push([i + 2, 'Duplicate', r[emailCol] || phoneCols.map((c) => r[c]).find(Boolean) || '', `Merged into row ${g + 2}`]);
  });
  return { table: { columns, rows: kept }, issues: issues.sort((a, b) => Number(a[0]) - Number(b[0])), counts, merged, dropped: rows.filter((r) => !r.length).length, emailCol, phoneCols, nameCol };
}

export default defineTool({
  id: 'contact-cleaner', name: 'Contact List Cleaner', category: 'business', icon: 'ContactRound',
  description: 'Clean a contact CSV on this device: phone numbers to E.164, email checks (syntax, typo domains, role and disposable addresses), first and last name split, company domain from email, duplicate merging and SHA-256 hashing for ad audiences.',
  keywords: ['contacts', 'crm', 'lead list', 'mailing list', 'data cleaning', 'csv', 'customer list'],
  modes: [
    { id: 'contact-list-cleaner', name: 'Clean a contact list', description: 'Normalise phones and emails, split names, add company domains and merge duplicates in one pass.',
      keywords: ['clean contact list', 'crm data cleaning', 'dedupe contacts', 'remove duplicate contacts', 'clean lead list', 'normalize phone numbers csv', 'mailing list cleaner', 'hubspot import cleanup', 'salesforce import cleanup'],
      inputs: csvInputs,
      options: [countryOpt, otherOpt,
        { id: 'dedupe', label: 'Merge duplicates', kind: 'select', default: 'either', choices: [{ value: 'either', label: 'Same email or same phone' }, { value: 'email', label: 'Same email' }, { value: 'phone', label: 'Same phone' }, { value: 'off', label: 'Keep every row' }] },
        { id: 'split', label: 'Add first, middle and last name', kind: 'toggle', default: true },
        { id: 'domain', label: 'Add company domain from work emails', kind: 'toggle', default: true },
        { id: 'dropInvalid', label: 'Remove rows with an invalid email', kind: 'toggle', default: false },
        { id: 'emailCol', label: 'Email column', kind: 'text', default: '', placeholder: 'Found automatically' },
        { id: 'phoneCol', label: 'Phone columns', kind: 'text', default: '', placeholder: 'Found automatically', help: 'Names or numbers, separated by commas.' },
        { id: 'nameCol', label: 'Full name column', kind: 'text', default: '', placeholder: 'Found automatically' }],
      help: {
        summary: 'Paste or open a contact CSV. Phone numbers become E.164 (+14155552671), emails are lower-cased and checked, names are split into first, middle and last, and rows with the same email or phone are merged (blanks in the first row are filled from the later ones). The original columns are kept; status columns are added.',
        steps: ['Paste the CSV or choose the export.', 'Pick the country most numbers without a +code belong to.', 'Check the Issues list, then copy or download the cleaned CSV.'],
        example: { input: '"Smith, John", John.Smith@Acme.com, (415) 555-2671 and "john smith", john.smith@acme.com, 415-555-2671 (US)', output: 'One row: John Smith, john.smith@acme.com, +14155552671, company domain acme.com' },
        notes: [
          'Email checks are offline: syntax, likely typos of popular providers (gmial.com), role addresses (info@, sales@) and a short list of disposable services. They cannot tell whether a mailbox exists.',
          'Phone numbers are checked with libphonenumber-js (Google\'s numbering data, minimal set): it knows each country\'s lengths and prefixes but not whether a number is in service.',
          PRIVATE,
        ],
      },
      run: async (ctx) => {
        const t = await readTable(ctx);
        const r = await cleanContacts(t, { country: phoneCountry(ctx.opt), split: ctx.opt.split !== false, domain: ctx.opt.domain !== false, dedupe: ctx.opt.dedupe ?? 'either', dropInvalid: !!ctx.opt.dropInvalid, columns: { email: ctx.opt.emailCol, phone: ctx.opt.phoneCol, name: ctx.opt.nameCol } });
        const kv: KvRow[] = [
          { label: 'Contacts after cleaning', value: fmt(r.table.rows.length, 0), hint: `${fmt(t.rows.length, 0)} rows in` },
          { label: 'Duplicates merged', value: fmt(r.merged, 0) },
          { label: 'Columns used', value: [r.emailCol >= 0 && `email: ${t.columns[r.emailCol]}`, r.phoneCols.length && `phone: ${r.phoneCols.map((c) => t.columns[c]).join(', ')}`, r.nameCol >= 0 && `name: ${t.columns[r.nameCol]}`].filter(Boolean).join('; ') || 'None found: name the columns in the options' },
          { label: 'Invalid emails', value: fmt(r.counts.invalidEmail, 0), hint: r.dropped ? `${r.dropped} rows removed` : undefined },
          { label: 'Possible email typos', value: fmt(r.counts.typo, 0) },
          { label: 'Role and disposable addresses', value: `${r.counts.role} role, ${r.counts.disposable} disposable` },
          { label: 'Phone numbers', value: `${fmt(r.counts.phones - r.counts.badPhones, 0)} valid of ${fmt(r.counts.phones, 0)}`, hint: `Default country ${phoneCountry(ctx.opt)}` },
        ];
        const parts: { title: string; output: Output }[] = [
          { title: 'Summary', output: { kind: 'kv', hero: true, rows: kv } },
          { title: 'Cleaned CSV', output: { kind: 'code', language: 'csv', value: toCsv(r.table), filename: 'contacts-clean.csv' } },
        ];
        if (r.issues.length) parts.push({ title: `Issues (${r.issues.length})`, output: { kind: 'table', columns: ['Row', 'Column', 'Value', 'Issue'], rows: r.issues, filename: 'contact-issues.csv' } });
        return { kind: 'multi', parts };
      } },
    { id: 'phone-to-e164', name: 'Phone numbers to E.164', description: 'Format a list of phone numbers as +countrycode numbers and check them.',
      keywords: ['phone number formatter', 'e164 format', 'e.164 converter', 'international phone format', 'normalize phone numbers', 'add country code to phone numbers', 'whatsapp number format'],
      inputs: [{ id: 'src', kind: 'code', label: 'Phone numbers, one per line', sample: '(415) 555-2671\n+44 20 7946 0958\n0044 20 7946 0958\n98765 43210\n555 1234' }],
      options: [countryOpt, otherOpt],
      help: {
        summary: 'E.164 is the international format used by SMS, WhatsApp and ad platforms: a + then the country code and number, with no spaces (+14155552671). Numbers without a + use the default country.',
        example: { input: '(415) 555-2671 with country United States', output: '+14155552671' },
        notes: ['A leading 00 is read as the international prefix (0044... becomes +44...).', 'Valid means the number fits the country\'s numbering plan, not that it is in service.', PRIVATE],
      },
      run: async (ctx) => {
        const L = await phoneLib();
        const cc = phoneCountry(ctx.opt);
        const rows = lines(ctx).map((l) => { const p = toE164(L, l, cc); return [p.input, p.e164, p.country, p.status]; });
        return { kind: 'table', columns: ['Input', 'E.164', 'Country', 'Status'], rows, filename: 'phones-e164.csv' };
      } },
    { id: 'email-list-checker', name: 'Email list checker', description: 'Flag invalid syntax, typo domains, role and disposable addresses in a list of emails.',
      keywords: ['email list checker', 'email syntax check', 'email typo checker', 'role based email', 'disposable email check', 'bulk email validator offline'],
      inputs: [{ id: 'src', kind: 'code', label: 'Email addresses, one per line', sample: 'jane.doe@gmail.com\nsales@acme.com\nraj@gmial.com\nkenji@mailinator.com\nana.lopez@example\nbob@@corp.com' }],
      help: {
        summary: 'Checks each address on this device: syntax, likely typos of popular domains (gmial.com, hotmail.con), role addresses (info@, sales@) that reach a team rather than a person, and well-known disposable services.',
        example: { input: 'raj@gmial.com', output: 'Possible typo (did you mean raj@gmail.com?)' },
        notes: ['This cannot tell whether a mailbox exists; that needs a mail server check, which would send the addresses elsewhere.', 'The disposable list is short and built in; new services appear all the time.', PRIVATE],
      },
      run: (ctx) => {
        const rows = lines(ctx).map((l) => { const c = checkEmail(l); return [l, c.valid ? 'Yes' : 'No', emailStatus(c), c.suggestion ?? '', c.free ? 'Free provider' : c.valid ? companyDomain(c) : '']; });
        return { kind: 'table', columns: ['Email', 'Valid syntax', 'Status', 'Suggestion', 'Company domain'], rows, filename: 'email-check.csv' };
      } },
    { id: 'name-splitter', name: 'Split full names', description: 'Split full names into title, first, middle, last and suffix.',
      keywords: ['split full name', 'first and last name splitter', 'separate first and last name', 'name parser', 'split names in excel'],
      inputs: [{ id: 'src', kind: 'code', label: 'Full names, one per line', sample: 'Smith, John\nDr. Priya Raman\nMARIA VAN DER BERG\nMartin Luther King Jr.\nmary-jane o\'neil' }],
      options: [{ id: 'fixCase', label: 'Fix ALL CAPS and lower-case names', kind: 'toggle', default: true }],
      help: {
        summary: 'Splits each name into title, first, middle, last and suffix. "Last, First" is turned round, titles (Dr, Mrs, Shri) and suffixes (Jr, PhD) are set apart, and surname particles stay with the surname (van der Berg, de la Cruz, bin Ahmad).',
        example: { input: 'MARIA VAN DER BERG', output: 'First Maria, Last van der Berg' },
        notes: ['Names do not always follow a first-last order (for example many East Asian names are written family name first). Check the result for names from cultures with other conventions.'],
      },
      run: (ctx) => ({ kind: 'table', columns: ['Name', 'Title', 'First', 'Middle', 'Last', 'Suffix'], filename: 'names.csv',
        rows: lines(ctx).map((l) => { const n = splitName(l, ctx.opt.fixCase !== false); return [l, n.title, n.first, n.middle, n.last, n.suffix]; }) }) },
    { id: 'hash-column-sha256', name: 'Hash a column (SHA-256)', description: 'SHA-256 hash email or phone columns for customer-match and custom audience uploads.',
      keywords: ['sha256 hash csv column', 'hash emails for facebook', 'customer match hashing', 'meta custom audience hash', 'google ads customer match sha256', 'hash phone numbers'],
      inputs: csvInputs,
      options: [
        { id: 'columns', label: 'Columns to hash', kind: 'text', default: 'Email', help: 'Names or numbers, separated by commas.' },
        { id: 'normalise', label: 'Normalise before hashing', kind: 'select', default: 'email', choices: [{ value: 'email', label: 'Email: trim and lower case' }, { value: 'phone-plus', label: 'Phone: E.164 with + (Google Ads)' }, { value: 'phone-digits', label: 'Phone: digits with country code, no + (Meta)' }, { value: 'trim', label: 'Trim spaces only' }, { value: 'raw', label: 'Nothing: hash exactly as written' }] },
        { ...countryOpt, showIf: (o) => String(o.normalise ?? '').startsWith('phone') }, { ...otherOpt, showIf: (o) => String(o.normalise ?? '').startsWith('phone') && o.country === 'other' },
        { id: 'keep', label: 'Keep the original columns', kind: 'toggle', default: false, help: 'Off: the values are replaced by their hashes, so the file can be uploaded as it is.' },
      ],
      help: {
        summary: 'Replaces each value in the chosen columns with its SHA-256 hash (64 hex characters), after normalising it the way ad platforms ask, so that the hashes match theirs. Empty cells stay empty.',
        example: { input: ' John.Smith@Acme.com (email normalising)', output: 'SHA-256 of "john.smith@acme.com"' },
        notes: ['Hashing is not anonymisation: a known address can be hashed and matched. Upload only lists you have consent to use.', 'Google Ads Customer Match: emails lower case and trimmed; phones in E.164 with +. Meta: emails the same; phones digits only with the country code. Check each platform\'s current guide.', PRIVATE],
      },
      run: async (ctx) => {
        const t = await readTable(ctx);
        const cols = columnList(t, String(ctx.opt.columns ?? ''));
        if (!cols.length) throw new Idle('Enter the columns to hash');
        const kind = ctx.opt.normalise ?? 'email';
        const L = String(kind).startsWith('phone') ? await phoneLib() : undefined;
        const cc = phoneCountry(ctx.opt);
        const phone = L ? (s: string) => toE164(L, s, cc).e164 : undefined;
        const keep = !!ctx.opt.keep;
        const columns = keep ? [...t.columns, ...cols.map((c) => `${t.columns[c]}_sha256`)] : t.columns;
        let blank = 0;
        const rows = await Promise.all(t.rows.map(async (r) => {
          const hashes = await Promise.all(cols.map(async (c) => { const v = hashInput(r[c] ?? '', kind, phone); if (!v && (r[c] ?? '').trim()) blank++; return v ? sha256Hex(v) : ''; }));
          if (keep) return [...r, ...hashes];
          const out = [...r];
          cols.forEach((c, k) => { out[c] = hashes[k]; });
          return out;
        }));
        return { kind: 'multi', parts: [
          { title: 'Hashed CSV', output: { kind: 'code', language: 'csv', value: toCsv({ columns, rows }), filename: 'hashed.csv' } },
          { title: 'Summary', output: { kind: 'kv', rows: [{ label: 'Rows', value: fmt(rows.length, 0) }, { label: 'Columns hashed', value: cols.map((c) => t.columns[c]).join(', ') }, { label: 'Values left empty', value: fmt(blank, 0), hint: blank ? 'Could not be normalised (for example a phone number that is not valid)' : undefined }] } },
        ] };
      } },
  ],
});
