/** The Redact private details and Find secrets and tokens modes of Clean and Replace (clean.ts). */
import { Idle, type InputSpec, type Mode, type OptionSpec, type Output, type RunContext } from '~/core/types';
import { fmt } from '~/tools/_shared/files';
import { ID_COUNTRIES, maskKeep } from '~/tools/_shared/ids';
import { redactFile, Redactor, type Finding, type RedactOptions } from './_redact';

const SAMPLE = `2026-03-04 10:12:09 INFO login ok user=ada.lovelace@example.com ip=192.168.10.24
2026-03-04 10:12:10 DEBUG Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJhZGEifQ.c2lnbmF0dXJlLXNpZ25hdHVyZQ
2026-03-04 10:12:11 WARN retry with AWS key AKIAIOSFODNN7EXAMPLE, password=hunter2!
2026-03-04 10:12:12 INFO card 4111 1111 1111 1111, call +1 (415) 555-0132
2026-03-04 10:12:13 INFO refund to DE89 3704 0044 0532 0130 00 for ada.lovelace@example.com
2026-03-04 10:12:14 INFO KYC Aadhaar 2341 2341 2346, SSN 536-90-4399, NINO AB 12 34 56 C`;

export const TEXT_FILE_ACCEPT = '.log,.txt,.text,.out,.csv,.tsv,.json,.jsonl,.ndjson,.xml,.yaml,.yml,.env,.ini,.conf,.cfg,.properties,.md,.sql,.har,text/*';
export const redactInputs = (sample = SAMPLE): InputSpec[] => [
  { id: 'src', kind: 'code', label: 'Text', sample },
  { id: 'file', kind: 'file', label: 'Or a log or text file', accept: TEXT_FILE_ACCEPT,
    hint: 'For large logs (tens of MB): read in slices on this device, so the page stays responsive. A file here is used instead of the text above.' },
];

export const ID_CHOICES = [{ value: 'off', label: 'None' }, { value: 'all', label: 'All countries (distinctive formats)' }, ...ID_COUNTRIES.map(([cc, name]) => ({ value: cc, label: name }))];
const idsOpt: OptionSpec = { id: 'ids', label: 'National ID numbers', kind: 'select', default: 'all', choices: ID_CHOICES,
  help: 'Only numbers that pass the country\'s check digit or format rules. "All countries" skips bare 9 and 10 digit numbers (Canada SIN, Netherlands BSN, UK NHS number and others), which look like any other number: choose the country to find those.' };

export const STYLE_CHOICES = [
  { value: 'label', label: 'A label such as [EMAIL]' },
  { value: 'pseudonym', label: 'A numbered placeholder such as <EMAIL_1>' },
  { value: 'keep', label: 'Mask, keeping the last digits' },
  { value: 'block', label: 'Solid blocks' },
  { value: 'text', label: 'My own text' },
];
export const keepOptions = (show: (o: Record<string, any>) => boolean): OptionSpec[] => [
  { id: 'keepLast', label: 'Keep last', kind: 'number', default: 4, min: 0, max: 12, unit: 'characters', showIf: show, help: 'Letters and digits left visible at the end: 4 gives •••• •••• 2346. Spaces and dashes stay where they are.' },
  { id: 'keepFirst', label: 'Keep first', kind: 'number', default: 0, min: 0, max: 12, unit: 'characters', showIf: show, help: 'Card numbers are often shown with the first 6 and last 4 (the PCI DSS limit).' },
  { id: 'maskChar', label: 'Mask character', kind: 'text', default: '•', showIf: show },
];

const NAMES: Record<string, string> = { email: 'Email addresses', phone: 'Phone numbers', card: 'Card numbers', iban: 'IBANs', id: 'National ID numbers', ip: 'IP addresses', url: 'Links', secret: 'Secrets and tokens', entropy: 'Random-looking strings', custom: 'Custom matches' };

/** Results too large for the on-screen editor are offered as a file, with a preview. */
const BIG = 1_500_000;
const PREVIEW = 100_000;

function options(o: Record<string, any>): RedactOptions {
  return { ...o, keepFirst: Number(o.keepFirst ?? 0), keepLast: Number(o.keepLast ?? 4) } as RedactOptions;
}

/** Run over the chosen file (in slices) or the text. */
async function runOn(ctx: RunContext, o: RedactOptions): Promise<{ r: Redactor; text?: string; blob?: Blob; name: string }> {
  const f = ctx.files.file?.[0];
  if (f) {
    const { parts, redactor } = await redactFile(f, o, { signal: ctx.signal });
    const blob = new Blob(parts, { type: 'text/plain;charset=utf-8' });
    const dot = f.name.lastIndexOf('.');
    const name = dot > 0 ? `${f.name.slice(0, dot)}-redacted${f.name.slice(dot)}` : `${f.name}-redacted.txt`;
    return { r: redactor, blob, text: blob.size <= BIG ? parts.join('') : undefined, name };
  }
  const s = ctx.input.src ?? '';
  if (!s.trim()) throw new Idle();
  const r = new Redactor(o);
  return { r, text: r.run(s), name: 'redacted.txt' };
}

function resultParts(res: { r: Redactor; text?: string; blob?: Blob; name: string }, title: string): { title: string; output: Output }[] {
  if (res.text !== undefined) return [{ title, output: { kind: 'code', value: res.text, filename: res.name } }];
  return [
    { title: `${title} file`, output: { kind: 'files', files: [{ blob: res.blob!, filename: res.name }] } },
    { title: 'Preview', output: { kind: 'code', value: '', filename: res.name } },
  ];
}
async function withPreview(parts: { title: string; output: Output }[], blob?: Blob) {
  const p = parts.find((x) => x.title === 'Preview');
  if (p && blob) (p.output as { value: string }).value = `${await blob.slice(0, PREVIEW).text()}\n\n… (the rest is in the file)`;
  return parts;
}

function summary(r: Redactor, extra: { label: string; value: string }[] = []): Output {
  const tagRows = Object.entries(r.byTag).filter(([tag]) => !['EMAIL', 'PHONE', 'CARD', 'IBAN', 'IP', 'URL', 'CUSTOM'].includes(tag))
    .map(([tag, n]) => ({ label: r.names.get(tag) ?? tag, value: fmt(n) }));
  return { kind: 'kv', hero: true, rows: [
    { label: 'Items redacted', value: fmt(r.total) },
    ...Object.entries(r.counts).map(([k, n]) => ({ label: NAMES[k] ?? k, value: fmt(n) })),
    ...tagRows, ...extra,
  ] };
}

/** A finding as shown in a table: secrets keep only a few characters at each end, and a key block only its first line. */
export function shownValue(f: Finding): string {
  const v = f.tag === 'PRIVATE_KEY' ? f.value.split('\n')[0] : f.value.replace(/\s+/g, ' ');
  const masked = f.kind === 'secret' || f.kind === 'entropy' ? (f.tag === 'PRIVATE_KEY' ? v : maskKeep(v, 4, 4)) : maskKeep(v, 0, 4);
  return masked.length > 80 ? `${masked.slice(0, 77)}...` : masked;
}

export const REDACTOR_MODES: Mode[] = [
  { id: 'text-redactor', name: 'Redact private details', inputs: redactInputs(),
    keywords: ['mask', 'anonymise', 'anonymize', 'pseudonymise', 'pseudonymize', 'pii', 'mask pii', 'censor', 'gdpr', 'hipaa de-identify', 'secret scanner', 'api key', 'token', 'jwt', 'log', 'aadhaar', 'ssn', 'national id', 'iban', 'keep last 4'],
    description: 'Checked on this device. Review the result before sharing: unusual formats can be missed.',
    help: {
      summary: 'Hides private details in a text or log file before you share it: email addresses, phone numbers, card numbers, IBANs, national ID numbers from many countries, API keys, tokens and passwords, and anything else you list. Use it on logs, support tickets and exports.',
      steps: [
        'Paste the text, or choose a log file (large files are read in slices on this device).',
        'Choose what to hide, and how: a label, a numbered placeholder that stays the same for the same value, or a mask that keeps the last digits.',
        'Read the whole result before sharing it. The Summary tab counts what was hidden, not what was missed.',
      ],
      example: { input: 'user=ada@example.com key=AKIAIOSFODNN7EXAMPLE Aadhaar 2341 2341 2346', output: 'user=<EMAIL_1> key=<AWS_KEY_1> Aadhaar <AADHAAR_1>', note: 'With "A numbered placeholder". The same address gets the same placeholder everywhere in the text, so you can still follow who did what.' },
      notes: [
        'Matching is by pattern. Names and postal addresses are not recognised unless you list them under "Also redact".',
        'Card numbers must pass the Luhn check and have a length their network uses. IBANs must pass the MOD 97 check. National ID numbers must pass their country\'s check digit where one is published, or match its exact format where none is (US SSN, UK National Insurance number, India PAN, Korea, UAE).',
        'National ID formats: India (Aadhaar, PAN), United States (SSN, ITIN), United Kingdom (National Insurance, NHS), Canada (SIN), Brazil (CPF, CNPJ), South Africa, Singapore (NRIC, FIN), Spain (DNI, NIE), Italy (codice fiscale), Netherlands (BSN), Belgium, France (NIR), Poland (PESEL), Sweden, Finland, Germany (Steuer-ID), Portugal (NIF), Ireland (PPS), Norway, China, Japan (My Number), South Korea, Mexico (CURP), Chile (RUT), Argentina (CUIT), Israel, Türkiye and the UAE.',
        'Secrets: private key blocks, JSON Web Tokens, AWS access keys (and secret keys next to their setting name), Google Cloud API keys and OAuth secrets, Azure storage keys, SAS signatures and Entra client secrets, GitHub, GitLab, Slack and Stripe tokens, Slack webhooks, Bearer tokens, passwords in links and values of settings such as password=, api_key= and token=.',
        '"Random-looking strings" also hides long mixed strings that no rule names, such as unknown API keys. It can hide IDs that are not secret; hex strings such as hashes and commit ids are left alone.',
        'Phone numbers are found in common formats with 7 to 15 digits. Other grouped numbers of that length can be hidden as phone numbers too. Only IPv4 addresses are found.',
        'Words under "Also redact" are matched anywhere, ignoring capital letters. For a pattern, write a regular expression between slashes, for example /ID-\\d+/.',
        '"Solid blocks" and "Mask" keep the length and spacing of what was hidden, which can give away its size. A label or placeholder hides the length as well.',
        'Nothing is uploaded. The original is not changed or stored, and redaction cannot be undone from the result.',
      ] },
    options: [
      { id: 'emails', label: 'Email addresses', kind: 'toggle', default: true },
      { id: 'phones', label: 'Phone numbers', kind: 'toggle', default: true },
      { id: 'cards', label: 'Card numbers', kind: 'toggle', default: true, help: 'Only numbers that pass the card checksum.' },
      { id: 'ibans', label: 'IBANs', kind: 'toggle', default: true, help: 'Only account numbers that pass the IBAN check.' },
      idsOpt,
      { id: 'secrets', label: 'Secrets, keys and tokens', kind: 'toggle', default: true, help: 'API keys, tokens, private keys and passwords in settings and links.' },
      { id: 'entropy', label: 'Random-looking strings', kind: 'toggle', default: false, help: 'Long mixed strings no rule names, such as unknown keys. Can hide harmless IDs too.' },
      { id: 'ips', label: 'IP addresses', kind: 'toggle', default: true },
      { id: 'urls', label: 'Links', kind: 'toggle' },
      { id: 'custom', label: 'Also redact', kind: 'text', multiline: true, placeholder: 'One word or phrase per line.\nWrap a pattern in slashes: /ID-\\d+/' },
      { id: 'style', label: 'Replace with', kind: 'select', default: 'label', choices: STYLE_CHOICES },
      ...keepOptions((o) => o.style === 'keep'),
      { id: 'replacement', label: 'My text', kind: 'text', default: '[REDACTED]', showIf: (o) => o.style === 'text' },
      { id: 'showMap', label: 'List the placeholders and what they replace', kind: 'toggle', showIf: (o) => o.style === 'pseudonym', help: 'A separate tab, for your own use: do not share it with the redacted text.' },
    ],
    run: async (ctx) => {
      const res = await runOn(ctx, options(ctx.opt));
      const parts = await withPreview(resultParts(res, `Redacted (${fmt(res.r.total)})`), res.blob);
      parts.push({ title: 'Summary', output: summary(res.r) });
      if (ctx.opt.style === 'pseudonym' && ctx.opt.showMap) {
        parts.push({ title: 'Placeholders', output: { kind: 'table', columns: ['Placeholder', 'Original'], rows: [...res.r.originals], filename: 'placeholders.csv' } });
      }
      return { kind: 'multi', parts };
    } },
  { id: 'secret-scanner', name: 'Find secrets and tokens', inputs: redactInputs(),
    keywords: ['secret scanner', 'leaked keys', 'api key', 'token', 'jwt', 'aws key', 'github token', 'private key', 'credentials', 'log', 'scan'],
    description: 'Lists every key, token and password found in a text or log, with its line. Checked on this device.',
    help: {
      summary: 'Scans a text, config file or log for secrets before it is shared or committed: API keys, tokens, private keys and passwords, and optionally personal data. Lists each one with its line number and a masked preview, and gives a redacted copy.',
      steps: ['Paste the text or choose a file.', 'Read the Found tab: each row is one secret, with its line.', 'Rotate any real key that was found: removing it from a file does not make it safe if it was already shared.'],
      example: { input: 'aws_access_key_id = AKIAIOSFODNN7EXAMPLE', output: 'Line 1, AWS access key ID, AKIA••••••••••••MPLE' },
      notes: [
        'The rules are the same as in Redact private details. A rule needs a recognisable shape, so keys without one are only found with "Random-looking strings" on.',
        'Values are masked in the list so the list itself can be shared. Up to 5,000 findings are listed; the counts include all of them.',
        'Nothing is uploaded.',
      ] },
    options: [
      { id: 'entropy', label: 'Random-looking strings', kind: 'toggle', default: true, help: 'Long mixed strings no rule names. Can list harmless IDs too.' },
      { id: 'personal', label: 'Personal data too', kind: 'toggle', default: false, help: 'Email addresses, card numbers, IBANs and national ID numbers.' },
    ],
    run: async (ctx) => {
      const p = !!ctx.opt.personal;
      const o: RedactOptions = { secrets: true, entropy: ctx.opt.entropy !== false, emails: p, cards: p, ibans: p, ids: p ? 'all' : 'off', style: 'label' };
      const res = await runOn(ctx, o);
      const rows = res.r.findings.map((f) => [f.line, f.name, shownValue(f)]);
      const parts: { title: string; output: Output }[] = [
        { title: `Found (${fmt(res.r.total)})`, output: rows.length ? { kind: 'table', columns: ['Line', 'What', 'Value (masked)'], rows, filename: 'secrets-found.csv' } : { kind: 'kv', rows: [{ label: 'Found', value: 'Nothing that looks like a secret' }] } },
        ...await withPreview(resultParts(res, 'Redacted'), res.blob),
        { title: 'Summary', output: summary(res.r) },
      ];
      return { kind: 'multi', parts };
    } },
];
