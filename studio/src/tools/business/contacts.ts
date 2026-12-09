import { defineTool } from '~/core/types';
import { COUNTRIES, regionOption } from '~/tools/_shared/regions';

export const CONTACTS_SAMPLE = `Name,Email,Phone,Company
"Smith, John",John.Smith@Acme.com,(415) 555-2671,Acme
Dr. Priya Raman,priya.raman@gmial.com,+91 98765 43210,
MARIA VAN DER BERG,info@bergtrading.nl,0031 20 123 4567,Berg Trading
john smith,john.smith@acme.com,415-555-2671,Acme Inc
Kenji Sato,kenji@mailinator.com,+81 3-1234-5678,
Ana Lopez,ana.lopez@example,555 1234,`;

/** Countries offered as the default for numbers written without a country code. */
export const PHONE_REGIONS = Object.values(COUNTRIES).sort((a, b) => a.name.localeCompare(b.name)).map((c) => c.code);
export const countryOpt = regionOption(PHONE_REGIONS, { id: 'country', label: 'Default country for phone numbers', help: 'Used for numbers written without a + country code. Starts on the region you picked last time, or the one in your browser\'s language settings.', extra: [{ value: 'other', label: 'Other (enter the code)' }] });
export const otherOpt = { id: 'otherCountry', label: 'Country code (2 letters)', kind: 'text' as const, default: '', placeholder: 'e.g. KE', showIf: (o: Record<string, any>) => o.country === 'other' };
export const csvInputs = [
  { id: 'src', kind: 'code' as const, language: 'csv', label: 'Contacts (CSV)', sample: CONTACTS_SAMPLE },
  { id: 'file', kind: 'file' as const, label: 'Or a CSV file', accept: '.csv,.tsv,.txt,text/csv,text/plain', hint: 'An export from your CRM, email tool or spreadsheet. A file here is used instead of the text above.' },
];
export const PRIVATE = 'Everything runs on this device: no address or number is sent anywhere, and nothing is checked against a mail server.';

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
      run: async (ctx) => (await import('./_contactsRun')).runContactListCleaner(ctx) },
    { id: 'phone-to-e164', name: 'Phone numbers to E.164', description: 'Format a list of phone numbers as +countrycode numbers and check them.',
      keywords: ['phone number formatter', 'e164 format', 'e.164 converter', 'international phone format', 'normalize phone numbers', 'add country code to phone numbers', 'whatsapp number format'],
      inputs: [{ id: 'src', kind: 'code', label: 'Phone numbers, one per line', sample: '(415) 555-2671\n+44 20 7946 0958\n0044 20 7946 0958\n98765 43210\n555 1234' }],
      options: [countryOpt, otherOpt],
      help: {
        summary: 'E.164 is the international format used by SMS, WhatsApp and ad platforms: a + then the country code and number, with no spaces (+14155552671). Numbers without a + use the default country.',
        example: { input: '(415) 555-2671 with country United States', output: '+14155552671' },
        notes: ['A leading 00 is read as the international prefix (0044... becomes +44...).', 'Valid means the number fits the country\'s numbering plan, not that it is in service.', PRIVATE],
      },
      run: async (ctx) => (await import('./_contactsRun')).runPhoneToE164(ctx) },
    { id: 'email-list-checker', name: 'Email list checker', description: 'Flag invalid syntax, typo domains, role and disposable addresses in a list of emails.',
      keywords: ['email list checker', 'email syntax check', 'email typo checker', 'role based email', 'disposable email check', 'bulk email validator offline'],
      inputs: [{ id: 'src', kind: 'code', label: 'Email addresses, one per line', sample: 'jane.doe@gmail.com\nsales@acme.com\nraj@gmial.com\nkenji@mailinator.com\nana.lopez@example\nbob@@corp.com' }],
      help: {
        summary: 'Checks each address on this device: syntax, likely typos of popular domains (gmial.com, hotmail.con), role addresses (info@, sales@) that reach a team rather than a person, and well-known disposable services.',
        example: { input: 'raj@gmial.com', output: 'Possible typo (did you mean raj@gmail.com?)' },
        notes: ['This cannot tell whether a mailbox exists; that needs a mail server check, which would send the addresses elsewhere.', 'The disposable list is short and built in; new services appear all the time.', PRIVATE],
      },
      run: async (ctx) => (await import('./_contactsRun')).runEmailListChecker(ctx) },
    { id: 'name-splitter', name: 'Split full names', description: 'Split full names into title, first, middle, last and suffix.',
      keywords: ['split full name', 'first and last name splitter', 'separate first and last name', 'name parser', 'split names in excel'],
      inputs: [{ id: 'src', kind: 'code', label: 'Full names, one per line', sample: 'Smith, John\nDr. Priya Raman\nMARIA VAN DER BERG\nMartin Luther King Jr.\nmary-jane o\'neil' }],
      options: [{ id: 'fixCase', label: 'Fix ALL CAPS and lower-case names', kind: 'toggle', default: true }],
      help: {
        summary: 'Splits each name into title, first, middle, last and suffix. "Last, First" is turned round, titles (Dr, Mrs, Shri) and suffixes (Jr, PhD) are set apart, and surname particles stay with the surname (van der Berg, de la Cruz, bin Ahmad).',
        example: { input: 'MARIA VAN DER BERG', output: 'First Maria, Last van der Berg' },
        notes: ['Names do not always follow a first-last order (for example many East Asian names are written family name first). Check the result for names from cultures with other conventions.'],
      },
      run: async (ctx) => (await import('./_contactsRun')).runNameSplitter(ctx) },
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
      run: async (ctx) => (await import('./_contactsRun')).runHashColumnSha256(ctx) },
  ],
});
