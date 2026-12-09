import { defineTool } from '~/core/types';
import { ID_COUNTRIES, ID_META } from '~/tools/_shared/idMeta';
import { ID_CHOICES, redactInputs } from '~/tools/text/_redactModes';

export const CARD_SAMPLE = `4111 1111 1111 1111
5555-5555-5555-4444
3782 822463 10005
6011 1111 1111 1117
3530 1113 3330 0000
6522 0000 0000 0000
4111 1111 1111 1112`;
export const ID_SAMPLE = ID_META.filter((t) => ['in-aadhaar', 'us-ssn', 'gb-nino', 'br-cpf', 'za-id', 'sg-nric', 'es-dni', 'cn-ric', 'mx-curp'].includes(t.id)).map((t) => t.example).join('\n') + '\n1234 5678';
export const MASK_SAMPLE = `Customer: Ada Lovelace
Card: 4111 1111 1111 1111 (exp 12/29)
IBAN: GB82 WEST 1234 5698 7654 32
Aadhaar: 2341 2341 2346
SSN: 536-90-4399
Account no. 0012345678901`;
export const typeChoices = [{ value: 'auto', label: 'Any country (find the type)' },
  ...ID_COUNTRIES.flatMap(([cc, country]) => ID_META.filter((t) => t.cc === cc).map((t) => ({ value: t.id, label: `${country}: ${t.name}` })))];

export default defineTool({
  id: 'id-card-checker', name: 'ID and Card Checker', category: 'security', icon: 'IdCard',
  description: 'Check card numbers (Luhn and network) and national ID numbers from many countries, and mask card, account and ID numbers so only the last digits show.',
  keywords: ['luhn', 'card number', 'credit card validator', 'visa', 'mastercard', 'amex', 'rupay', 'unionpay', 'jcb', 'discover', 'national id', 'aadhaar', 'ssn', 'nino', 'sin', 'cpf', 'cnpj', 'nric', 'iban', 'mask', 'keep last 4', 'pii', 'mask pii', 'gdpr', 'kyc'],
  modes: [
    { id: 'card-number-checker', name: 'Check card numbers', inputs: [{ id: 'src', kind: 'code', label: 'Card numbers, one per line', sample: CARD_SAMPLE }],
      keywords: ['luhn check', 'credit card', 'debit card', 'card network', 'bin', 'visa', 'mastercard', 'american express', 'rupay', 'unionpay', 'jcb', 'discover', 'diners', 'mir', 'maestro', 'verve'],
      help: {
        summary: 'Checks payment card numbers: the Luhn check digit, the card network from the first digits (Visa, Mastercard, American Express, RuPay, Discover, JCB, UnionPay, Diners Club, Mir, Maestro, Verve) and whether the length suits that network. Use it to catch typing mistakes before a number goes into a form or a file.',
        steps: ['Paste card numbers, one per line. Spaces and dashes are fine.', 'Read the Valid column; the Problem column says what is wrong.'],
        example: { input: '4111 1111 1111 1111', output: 'Visa, 16 digits, Luhn passes: valid. Shown as 411111••••••1111.' },
        notes: [
          'A valid number is one that could exist. It does not mean the card is real, active or has funds: only the issuer can say that.',
          'Numbers are shown with the first 6 and last 4 digits, the most PCI DSS allows on screen, unless "Show full numbers" is on.',
          'Networks are told apart by their published number ranges. Co-branded cards (RuPay with JCB, Discover with UnionPay) are named after the range they fall in.',
          'Nothing is uploaded or stored.',
        ] },
      options: [{ id: 'full', label: 'Show full numbers', kind: 'toggle', default: false }],
      run: async (ctx) => (await import('./_idCheckerRun')).runCardNumberChecker(ctx) },
    { id: 'national-id-checker', name: 'Check national ID numbers', inputs: [{ id: 'src', kind: 'code', label: 'ID numbers, one per line', sample: ID_SAMPLE }],
      keywords: ['aadhaar', 'verhoeff', 'pan', 'ssn', 'itin', 'national insurance number', 'nino', 'nhs number', 'sin', 'cpf', 'cnpj', 'south africa id', 'nric', 'fin', 'dni', 'nie', 'codice fiscale', 'bsn', 'nir', 'pesel', 'personnummer', 'hetu', 'steuer-id', 'nif', 'pps', 'fodselsnummer', 'resident id', 'my number', 'rrn', 'curp', 'rut', 'cuit', 'tc kimlik', 'emirates id', 'validator'],
      help: {
        summary: 'Checks national ID and tax numbers from 28 countries against their published rules: the check digit where one is published, and the exact format otherwise. Leave the type on "Any country" to find which formats a number fits, or pick one to see why a number fails.',
        steps: ['Paste numbers, one per line. Spaces, dots and dashes are fine.', 'Pick the ID type, or leave "Any country".', 'The Formats tab lists every supported type, its rule and where the rule comes from.'],
        example: { input: '2341 2341 2346', output: 'India, Aadhaar number: valid (check digit verified). Shown masked as ••••••••2346.' },
        notes: [
          'A valid number is one that could have been issued. It does not mean it was issued, or to whom.',
          'Some formats have no published check digit (US SSN and ITIN, UK National Insurance number, India PAN, South Korea since 2020, UAE): only the format is checked, so many mistyped numbers still look valid.',
          'With "Any country" a short number can fit several formats (9 digits can be a Canadian SIN and a Dutch BSN); each one it fits is listed.',
          'Left out because no public rule could be confirmed: Australia TFN and Medicare, Saudi national ID and Iqama, Nigeria NIN, Indonesia NIK, Philippines, passport numbers and driving licences.',
          'Numbers are shown masked unless "Show full numbers" is on. Nothing is uploaded or stored.',
        ] },
      options: [
        { id: 'type', label: 'ID type', kind: 'select', default: 'auto', choices: typeChoices },
        { id: 'full', label: 'Show full numbers', kind: 'toggle', default: false },
      ],
      run: async (ctx) => (await import('./_idCheckerRun')).runNationalIdChecker(ctx) },
    { id: 'mask-account-numbers', name: 'Mask card, account and ID numbers', inputs: redactInputs(MASK_SAMPLE),
      keywords: ['keep last 4', 'last four digits', 'mask card number', 'mask aadhaar', 'masked aadhaar', 'mask ssn', 'mask iban', 'mask account number', 'pci', 'truncate', 'mask pii'],
      description: 'Finds card numbers, IBANs, national ID numbers and other long numbers in a text and masks them, keeping only the last digits.',
      help: {
        summary: 'Masks card numbers, IBANs, national ID numbers and other account numbers in a text so only the last few characters show, the way banks and UIDAI\'s masked Aadhaar show them: XXXX XXXX 2346. Use it before sharing statements, tickets or exports.',
        steps: ['Paste the text or choose a file.', 'Choose a preset: the last 4, the first 6 and last 4 (cards), or your own counts.', 'Check the result: only numbers that pass their checks are masked, except under "Other long numbers".'],
        example: { input: 'Card: 4111 1111 1111 1111, Aadhaar: 2341 2341 2346', output: 'Card: XXXX XXXX XXXX 1111, Aadhaar: XXXX XXXX 2346' },
        notes: [
          'Spaces and dashes stay where they were, so a masked number keeps its familiar shape.',
          'Short values are never shown in full: at least half of the characters are always hidden.',
          '"Other long numbers" masks any run of 8 or more digits (account numbers, policy numbers). It does not check them, so dates written without separators and order numbers are masked too.',
          'For names, emails and phone numbers as well, use Redact private details. Nothing is uploaded.',
        ] },
      options: [
        { id: 'preset', label: 'Show', kind: 'select', default: 'last4', choices: [
          { value: 'last4', label: 'The last 4 (masked Aadhaar, SSN, accounts)' }, { value: 'pci', label: 'The first 6 and last 4 (cards, PCI DSS)' },
          { value: 'last2', label: 'The last 2' }, { value: 'none', label: 'Nothing' }, { value: 'custom', label: 'My own counts' }] },
        { id: 'keepFirst', label: 'Keep first', kind: 'number', default: 0, min: 0, max: 12, showIf: (o) => o.preset === 'custom' },
        { id: 'keepLast', label: 'Keep last', kind: 'number', default: 4, min: 0, max: 12, showIf: (o) => o.preset === 'custom' },
        { id: 'maskChar', label: 'Mask character', kind: 'text', default: 'X' },
        { id: 'cards', label: 'Card numbers', kind: 'toggle', default: true },
        { id: 'ibans', label: 'IBANs', kind: 'toggle', default: true },
        { id: 'ids', label: 'National ID numbers', kind: 'select', default: 'all', choices: ID_CHOICES },
        { id: 'numbers', label: 'Other long numbers', kind: 'toggle', default: false, help: 'Any run of 8 or more digits, checked or not.' },
      ],
      run: async (ctx) => (await import('./_idCheckerRun')).runMaskAccountNumbers(ctx) },
  ],
});

