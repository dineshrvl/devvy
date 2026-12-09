import { defineTool } from '~/core/types';
import { METHODS } from './_anonymiseMethods';

export const SAMPLE = `patient_id,name,email,phone,date_of_birth,age,zip,admitted,discharged,diagnosis,visits
P001,Ada Lovelace,ada@example.com,+44 20 7946 0958,1985-12-10,39,02139,2024-03-01,2024-03-05,Asthma,3
P002,Grace Hopper,grace@example.com,+1 415 555 0132,1956-12-09,68,03601,2024-03-02,2024-03-09,Diabetes,1
P001,Ada Lovelace,ada@example.com,+44 20 7946 0958,1985-12-10,39,02139,2024-04-11,2024-04-12,Asthma,3
P003,Alan Turing,alan@example.com,+44 161 496 0000,1972-06-23,52,10115,2024-03-04,2024-03-06,Asthma,12
P004,Katherine Johnson,kj@example.com,+1 757 555 0100,1931-08-26,93,23681,2024-03-07,2024-03-21,Heart failure,2`;

export default defineTool({
  id: 'anonymise-columns', name: 'Anonymise Columns', category: 'data', icon: 'VenetianMask',
  description: 'Anonymise or pseudonymise a CSV or Excel file column by column: salted hash, mask, made-up values, date shift, age bands, ZIP3 and postcode prefixes, and small-count suppression, with a preview before you export.',
  keywords: ['anonymize', 'anonymise', 'pseudonymize', 'pseudonymise', 'de-identify', 'deidentify', 'hipaa de-identify', 'safe harbor', 'gdpr', 'mask pii', 'pii', 'hash column', 'date shift', 'k-anonymity', 'small cell suppression', 'csv', 'excel', 'xlsx', 'privacy'],
  modes: [
    { id: 'anonymise-columns', name: 'Anonymise Columns',
      inputs: [
        { id: 'src', kind: 'code', language: 'csv', label: 'CSV', sample: SAMPLE },
        { id: 'file', kind: 'file', label: 'Or a CSV or Excel file', accept: '.csv,.tsv,.tab,.txt,.xlsx,.xlsm,.xlsb,.xls,.ods,text/csv',
          hint: 'Read on this device. A file here is used instead of the text above. For Excel, the first row holds the column names.' },
      ],
      help: {
        summary: 'Makes a copy of a table that is safer to share: each column is kept, removed, hashed, masked, replaced with made-up values, date-shifted or generalised, as you choose. Preview the result, then download it as CSV or Excel. Use it before sending patient, staff or customer data to a colleague, a vendor or a public release.',
        steps: [
          'Paste a CSV or choose a CSV or Excel file.',
          'Read the Rules tab: it suggests a method for every column from its name. Copy the rules into Rules and change what you need, one "column: method" per line.',
          'Set a salt if you will anonymise more files the same way: the same salt gives the same hashes, pseudonyms are per run.',
          'Check the Preview and the Summary warnings, then download the file.',
        ],
        example: { input: 'name: pseudonym\nemail: hash\ndate_of_birth: year\nage: band 10 90\nzip: zip3\nadmitted: shift', output: 'Ada Lovelace → Alex Adeyemi, ada@example.com → 3f9a…, 1985-12-10 → 1985, 39 → 30-39, 02139 → 021, 2024-03-01 → 2023-11-17' },
        notes: [
          `Methods: ${METHODS.map(([m, what]) => `${m} (${what})`).join('; ')}.`,
          'Hash is SHA-256 of the salt followed by the value, cut to the length you choose. Keep the salt private: anyone who has it can test guesses such as a list of email addresses. With the Salt box empty, a random salt for this session is used and shown in the summary.',
          'Date shift moves all the dates of one person by the same number of days (up to the limit, either way), so lengths of stay and intervals stay true. Choose the person column; without one, the whole table moves together.',
          'The k-anonymity check groups rows by the columns you list (after the changes) and reports groups smaller than k, where a person could be picked out. It can blank those values or drop those rows.',
          'This helps with GDPR pseudonymisation and HIPAA Safe Harbor style de-identification, but it does not decide whether data is anonymous: free-text columns, rare values and other files can still identify people. Pseudonymised data is still personal data under GDPR.',
          'Nothing is uploaded. The key file of pseudonyms, if you ask for it, can undo the pseudonyms: keep it apart from the data.',
        ] },
      options: [
        { id: 'rules', label: 'Rules', kind: 'text', multiline: true, placeholder: 'Empty: use the suggested rules.\nname: pseudonym\nemail: hash\nphone: mask 0 4\nadmitted: shift\nage: band 10 90',
          help: 'One "column: method" per line. A column is its name or its number from 1. Columns not listed are kept as they are.' },
        { id: 'salt', label: 'Salt', kind: 'text', default: '', placeholder: 'Empty: a random salt for this session', help: 'Used by hash and date shift. The same salt gives the same results on another run or file.' },
        { id: 'hashLength', label: 'Hash length', kind: 'number', default: 16, min: 8, max: 64, unit: 'characters' },
        { id: 'person', label: 'Person column (for date shift)', kind: 'text', default: '', placeholder: 'patient_id', help: 'Rows with the same value here have their dates moved by the same number of days.' },
        { id: 'shiftDays', label: 'Largest date shift', kind: 'number', default: 365, min: 1, max: 3650, unit: 'days' },
        { id: 'dateOrder', label: 'Dates with slashes are', kind: 'select', default: 'dmy', choices: [{ value: 'dmy', label: 'Day first (31/12/2024)' }, { value: 'mdy', label: 'Month first (12/31/2024)' }], help: 'Dates written 2024-12-31 are always read correctly.' },
        { id: 'maskChar', label: 'Mask character', kind: 'text', default: '*' },
        { id: 'kColumns', label: 'k-anonymity check on', kind: 'text', default: '', placeholder: 'age, zip, diagnosis', help: 'Columns that could identify someone in combination (quasi-identifiers), separated by commas.' },
        { id: 'k', label: 'Smallest group (k)', kind: 'number', default: 5, min: 2, max: 100, showIf: (o) => !!String(o.kColumns ?? '').trim() },
        { id: 'kAction', label: 'Rows in smaller groups', kind: 'select', default: 'report', showIf: (o) => !!String(o.kColumns ?? '').trim(),
          choices: [{ value: 'report', label: 'Only report them' }, { value: 'suppress', label: 'Blank those columns (*)' }, { value: 'drop', label: 'Remove the rows' }] },
        { id: 'sheet', label: 'Sheet', kind: 'text', default: '', placeholder: 'first sheet', help: 'For Excel files: the sheet name or its number from 1.' },
        { id: 'format', label: 'Download as', kind: 'select', default: 'same', choices: [{ value: 'same', label: 'Same as the input' }, { value: 'csv', label: 'CSV' }, { value: 'xlsx', label: 'Excel (.xlsx)' }, { value: 'both', label: 'CSV and Excel' }] },
        { id: 'keyFile', label: 'Also download the pseudonym key', kind: 'toggle', default: false, help: 'Original value and its pseudonym, per column. Anyone with it can undo the pseudonyms.' },
      ],
      run: async (ctx) => (await import('./_anonymiseRun')).runAnonymiseColumns(ctx) },
  ],
});
