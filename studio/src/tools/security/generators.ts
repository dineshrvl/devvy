import { defineTool, type KvRow, type Output } from '~/core/types';

/** Uniform random integer in [0, max) from the system's secure generator, without modulo bias. */
export function randomInt(max: number): number {
  if (!(max >= 1)) throw new Error('Nothing to choose from.');
  if (max === 1) return 0;
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  const buf = new Uint32Array(1);
  for (;;) { crypto.getRandomValues(buf); if (buf[0] < limit) return buf[0] % max; }
}
export function randomBytes(n: number): Uint8Array { const b = new Uint8Array(n); crypto.getRandomValues(b); return b; }
type Rnd = (max: number) => number;

export const LOWER = 'abcdefghijklmnopqrstuvwxyz', UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', DIGITS = '0123456789', SYMBOLS = '!@#$%^&*()-_=+[]{};:,.?/~';
/** Characters that are easy to mix up when read or typed. */
export const AMBIGUOUS = 'Il1|O0oS5B8Z2`\'".,;:';

export interface PasswordOptions {
  length: number; lower?: boolean; upper?: boolean; digits?: boolean; symbols?: boolean; noAmbiguous?: boolean; exclude?: string; requireEach?: boolean;
  /** Only these symbols instead of the built-in set, for sites that accept a short list. */
  symbolSet?: string;
  /** No character twice in a row. */
  noRepeat?: boolean;
  /** No run of three neighbours such as abc, cba or 123. */
  noSequence?: boolean;
  /** The first character is a letter. */
  startLetter?: boolean;
}

/** The character classes in use after exclusions. Empty classes are dropped. */
export function passwordClasses(o: PasswordOptions): string[] {
  const drop = new Set([...(o.noAmbiguous ? AMBIGUOUS : ''), ...(o.exclude ?? '')]);
  return [o.lower && LOWER, o.upper && UPPER, o.digits && DIGITS, o.symbols && ([...new Set((o.symbolSet ?? '').replace(/[\sA-Za-z0-9]/g, ''))].join('') || SYMBOLS)]
    .filter((c): c is string => !!c).map((c) => [...c].filter((ch) => !drop.has(ch)).join('')).filter(Boolean);
}
/** True when a password breaks one of the pattern rules that are switched on. */
export function breaksRules(p: string, o: Pick<PasswordOptions, 'noRepeat' | 'noSequence' | 'startLetter'>): boolean {
  if (o.startLetter && !/^[A-Za-z]/.test(p)) return true;
  for (let i = 1; i < p.length; i++) {
    if (o.noRepeat && p[i] === p[i - 1]) return true;
    if (o.noSequence && i >= 2) {
      const a = p.charCodeAt(i - 2), b = p.charCodeAt(i - 1), c = p.charCodeAt(i);
      const alnum = /^[a-z0-9]{3}$/i.test(p.slice(i - 2, i + 1));
      if (alnum && ((b - a === 1 && c - b === 1) || (a - b === 1 && b - c === 1))) return true;
    }
  }
  return false;
}
function onePassword(o: PasswordOptions, rnd: Rnd): string {
  const classes = passwordClasses(o);
  if (!classes.length) throw new Error('Turn on at least one kind of character.');
  const pool = classes.join('');
  const length = Math.max(1, Math.round(o.length));
  const out: string[] = [];
  if (o.requireEach !== false && length >= classes.length) for (const c of classes) out.push(c[rnd(c.length)]);
  while (out.length < length) out.push(pool[rnd(pool.length)]);
  for (let i = out.length - 1; i > 0; i--) { const j = rnd(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out.join('');
}
export function generatePassword(o: PasswordOptions, rnd: Rnd = randomInt): string {
  const ruled = o.noRepeat || o.noSequence || o.startLetter;
  if (!ruled) return onePassword(o, rnd);
  if (o.startLetter && !o.lower && !o.upper) throw new Error('To start with a letter, turn on lower or upper case letters.');
  if (o.noRepeat && passwordClasses(o).join('').length < 2) throw new Error('With one character to choose from, repeats cannot be avoided.');
  // Whole candidates are drawn and thrown away until one passes, so every allowed password stays equally likely.
  for (let tries = 0; tries < 5000; tries++) { const p = onePassword(o, rnd); if (!breaksRules(p, o)) return p; }
  throw new Error('These rules leave too few possible passwords. Relax a rule or allow more kinds of character.');
}

const CONSONANTS = 'bcdfghjklmnprstvwz', VOWELS = 'aeiou';
/** Consonants that can close a syllable. */
const CODAS = 'klmnrst';
export interface Pronounceable { value: string; bits: number }
/**
 * A password made of speakable syllables (consonant, vowel, sometimes a closing consonant), which is
 * much easier to read out and type. The chosen extras are added in fixed places: a capital on some
 * syllables, two digits and a symbol at the end. `bits` is the exact entropy of the choices made.
 */
export function generatePronounceable(o: PasswordOptions, rnd: Rnd = randomInt): Pronounceable {
  const drop = new Set([...(o.noAmbiguous ? AMBIGUOUS : ''), ...(o.exclude ?? '')]);
  const keep = (set: string) => [...set].filter((c) => !drop.has(c));
  const cons = keep(CONSONANTS), vow = keep(VOWELS), coda = keep(CODAS), digits = keep(DIGITS);
  const symbols = keep([...new Set((o.symbolSet ?? '').replace(/[\sA-Za-z0-9]/g, ''))].join('') || '!@#$%&*-_+=?');
  if (!cons.length || !vow.length) throw new Error('The exclusions leave no letters to build syllables from.');
  const length = Math.max(4, Math.round(o.length));
  const tailDigits = o.digits && digits.length ? Math.min(2, Math.max(0, length - 4)) : 0;
  const tailSymbol = o.symbols && symbols.length && length - tailDigits > 4 ? 1 : 0;
  const letters = length - tailDigits - tailSymbol;
  let bits = 0, value = '';
  while (value.length < letters) {
    const left = letters - value.length;
    // Syllables are two or three letters. The last ones are sized to land exactly on the length.
    const size = left === 2 || left === 4 || !coda.length ? 2 : left === 3 ? 3 : 2 + rnd(2);
    if (left > 4 && coda.length) bits += 1;
    let syl = cons[rnd(cons.length)] + vow[rnd(vow.length)];
    bits += Math.log2(cons.length) + Math.log2(vow.length);
    if (size === 3 && left >= 3) { syl += coda[rnd(coda.length)]; bits += Math.log2(coda.length); }
    else if (left === 1) syl = vow[rnd(vow.length)];
    if (o.upper) { if (rnd(2)) syl = syl[0].toUpperCase() + syl.slice(1); bits += 1; }
    value += syl.slice(0, left);
  }
  for (let i = 0; i < tailDigits; i++) { value += digits[rnd(digits.length)]; bits += Math.log2(digits.length); }
  if (tailSymbol) { value += symbols[rnd(symbols.length)]; bits += Math.log2(symbols.length); }
  return { value, bits };
}
export const passwordEntropy = (o: PasswordOptions) => Math.max(1, Math.round(o.length)) * Math.log2(Math.max(1, passwordClasses(o).join('').length));

export function strength(bits: number): string {
  if (bits < 40) return 'Weak';
  if (bits < 60) return 'Fair';
  if (bits < 80) return 'Good';
  if (bits < 110) return 'Strong';
  return 'Very strong';
}
/** Average time to guess at a number of tries a second. The default, ten billion, is a fast offline attack on a weakly hashed password. */
export function crackTime(bits: number, perSecond = 1e10): string {
  const seconds = Math.pow(2, bits - 1) / perSecond;
  const units: [number, string][] = [[31557600e9, 'billion years'], [31557600e6, 'million years'], [31557600, 'years'], [86400, 'days'], [3600, 'hours'], [60, 'minutes'], [1, 'seconds']];
  if (seconds < 1) return 'Under a second';
  if (seconds > 31557600e9 * 1e6) return 'Longer than the age of the universe many times over';
  for (const [size, name] of units) if (seconds >= size) { const v = seconds / size; return `About ${v >= 100 ? Math.round(v).toLocaleString() : v.toFixed(1).replace(/\.0$/, '')} ${name}`; }
  return 'Under a second';
}
/** The attack models used by common strength meters, from a rate-limited login form to a stolen, weakly hashed database. */
export const ATTACKS: { label: string; perSecond: number; hint: string }[] = [
  { label: 'Online, rate limited', perSecond: 100 / 3600, hint: '100 tries an hour against a login form' },
  { label: 'Online, no limit', perSecond: 10, hint: '10 tries a second' },
  { label: 'Stolen database, slow hash', perSecond: 1e4, hint: '10,000 tries a second against bcrypt, scrypt or Argon2' },
  { label: 'Stolen database, fast hash', perSecond: 1e10, hint: '10 billion tries a second against unsalted MD5 or SHA-1' },
];

export interface PassphraseOptions { words: number; separator?: string; capitalize?: boolean; number?: boolean; symbol?: boolean }
export function generatePassphrase(list: string[], o: PassphraseOptions, rnd: Rnd = randomInt): string {
  const n = Math.max(1, Math.round(o.words));
  const picked = Array.from({ length: n }, () => { const w = list[rnd(list.length)]; return o.capitalize ? w[0].toUpperCase() + w.slice(1) : w; });
  if (o.number) { const i = rnd(n); picked[i] += String(rnd(10)); }
  if (o.symbol) { const i = rnd(n); picked[i] += PHRASE_SYMBOLS[rnd(PHRASE_SYMBOLS.length)]; }
  return picked.join(o.separator ?? '-');
}
const PHRASE_SYMBOLS = '!@#$%&*?';
export const passphraseEntropy = (listSize: number, o: PassphraseOptions) => Math.round(o.words) * Math.log2(listSize) + (o.number ? Math.log2(10 * Math.round(o.words)) : 0) + (o.symbol ? Math.log2(PHRASE_SYMBOLS.length * Math.round(o.words)) : 0);
/** Words of the list that pass the length limits and do not start with an excluded letter. */
export function filterWords(list: string[], min = 0, max = 99, exclude = ''): string[] {
  const banned = new Set(exclude.toLowerCase().split(/[\s,]+/).filter(Boolean));
  return list.filter((w) => w.length >= min && w.length <= max && !banned.has(w));
}

/** PINs people pick most: one repeated digit, straight runs, repeated pairs, and years. */
export function isWeakPin(pin: string): boolean {
  if (pin.length < 3) return false;
  const d = [...pin].map(Number);
  if (d.every((x) => x === d[0])) return true;
  if (d.every((x, i) => i === 0 || x === (d[i - 1] + 1) % 10) || d.every((x, i) => i === 0 || x === (d[i - 1] + 9) % 10)) return true;
  if (pin.length % 2 === 0 && pin.length >= 4 && pin === pin.slice(0, 2).repeat(pin.length / 2)) return true;
  if (pin.length % 2 === 0 && pin.slice(0, pin.length / 2) === pin.slice(pin.length / 2)) return true;
  if (pin === [...pin].reverse().join('') && pin.length === 4) return true;
  if (pin.length === 4 && /^(19[3-9]\d|20[0-3]\d)$/.test(pin)) return true;
  return false;
}
export function generatePin(length: number, avoidWeak = true, rnd: Rnd = randomInt): string {
  const n = Math.max(1, Math.round(length));
  for (let tries = 0; tries < 1000; tries++) {
    const pin = Array.from({ length: n }, () => rnd(10)).join('');
    if (!avoidWeak || !isWeakPin(pin)) return pin;
  }
  throw new Error('Could not find a PIN that passes the weak-pattern check.');
}

export const toHex = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, '0'); return s; };
export function toBase64(b: Uint8Array): string { let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s); }
export const toBase64Url = (b: Uint8Array) => toBase64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const count = { id: 'count', label: 'How many', kind: 'number' as const, default: 1, min: 1, max: 1000, step: 1, help: 'More than one gives a list, one per line, that can be downloaded as a text file.' };
const howMany = (v: unknown) => Math.min(1000, Math.max(1, Math.round(Number(v) || 1)));
const AGAIN = 'Press Cmd or Ctrl + Enter for a new one.';
const bitsRow = (bits: number): KvRow[] => [
  { label: 'Entropy', value: `${bits.toFixed(1)} bits`, hint: 'How many yes-or-no guesses it takes to cover every possibility' },
  { label: 'Strength', value: strength(bits) },
  ...ATTACKS.map((a) => ({ label: `Time to guess: ${a.label.toLowerCase()}`, value: crackTime(bits, a.perSecond), hint: `On average, at ${a.hint}` })),
];
/** One value as a headline, or a list when several were asked for. */
function result(values: string[], label: string, extra: KvRow[], filename: string): Output {
  if (values.length === 1) return { kind: 'kv', hero: true, rows: [{ label, value: values[0] }, ...extra] };
  return { kind: 'multi', parts: [{ title: `${values.length} generated`, output: { kind: 'code', value: values.join('\n'), filename } }, { title: 'Details', output: { kind: 'kv', rows: extra } }] };
}

export default defineTool({
  id: 'secure-generators', name: 'Password and Key Generators', category: 'security', icon: 'KeyRound',
  description: 'Generate passwords, passphrases, PINs and random keys with the system secure random source. Nothing is stored or sent.',
  keywords: ['random', 'secure', 'secret', 'token', 'key'],
  modes: [
    { id: 'password-generator', name: 'Password', description: `Random or pronounceable passwords from the character kinds you choose, with entropy in bits and time-to-guess estimates. ${AGAIN}`,
      keywords: ['strong password', 'random password', 'pronounceable password', 'bulk passwords'],
      help: {
        summary: 'Makes a random password from the kinds of character you allow, and shows how hard it would be to guess. Use it whenever a site asks you to create a password, ideally together with a password manager so you do not have to remember it.',
        example: { output: 'ZM_1^t4QZVg4Z3FI_zWm\nEntropy 128.9 bits, Very strong', note: 'Random each time.' },
        steps: [
          'Set the length. Longer is stronger; 16 to 20 characters is plenty for most accounts.',
          'Turn off any kind of character the site does not accept, or list the symbols it does accept under "Only these symbols".',
          'Copy the password. Press Cmd or Ctrl + Enter for a different one.',
        ],
        notes: [
          'Entropy, in bits, measures how many possibilities an attacker has to try. Each extra bit doubles the work. Around 80 bits or more is a sound choice for an important account.',
          'The time-to-guess rows are averages for four kinds of attack, from a login form that limits tries to a stolen database with weak protection. They assume the attacker knows your settings but not the password.',
          'Pronounceable passwords are built from syllables with digits and a symbol at the end, which makes them easier to read out and type but weaker than random characters of the same length. The result shows both figures; add length to compensate.',
          'The pattern rules (start with a letter, no repeats, no runs) exist for sites that demand them. They make a password very slightly weaker, not stronger.',
          'The randomness comes from the secure generator built into the browser or operating system, the same source used for encryption keys.',
          'Nothing is saved. Copy the result into a password manager straight away; it is gone when the tool runs again.',
        ] },
      options: [
        { id: 'style', label: 'Style', kind: 'select', default: 'random', choices: [{ value: 'random', label: 'Random characters (strongest per character)' }, { value: 'pronounceable', label: 'Pronounceable syllables (easier to say and type)' }] },
        { id: 'length', label: 'Length', kind: 'range', default: 20, min: 4, max: 128, unit: ' characters' },
        { id: 'lower', label: 'Lower case (a-z)', kind: 'toggle', default: true, showIf: (o) => o.style !== 'pronounceable' },
        { id: 'upper', label: 'Upper case (A-Z)', kind: 'toggle', default: true },
        { id: 'digits', label: 'Digits (0-9)', kind: 'toggle', default: true },
        { id: 'symbols', label: 'Symbols (!@#$...)', kind: 'toggle', default: true },
        { id: 'symbolSet', label: 'Only these symbols', kind: 'text', placeholder: 'For example !@#-_', help: 'For sites that accept a short list of symbols. Leave empty for the full set.', showIf: (o) => !!o.symbols },
        { id: 'noAmbiguous', label: 'Leave out look-alike characters', kind: 'toggle', help: 'Skips I l 1 | O 0 o S 5 B 8 Z 2 and quote marks.' },
        { id: 'exclude', label: 'Never use these characters', kind: 'text', placeholder: 'For example {}[]', help: 'Type the characters one after another with no separator. Use it when a site rejects particular characters.' },
        { id: 'requireEach', label: 'Include every chosen kind', kind: 'toggle', default: true, help: 'Guarantees at least one character of each kind.', showIf: (o) => o.style !== 'pronounceable' },
        { id: 'startLetter', label: 'Start with a letter', kind: 'toggle', help: 'Some systems reject passwords that begin with a digit or symbol.', showIf: (o) => o.style !== 'pronounceable' },
        { id: 'noRepeat', label: 'No character twice in a row', kind: 'toggle', help: 'Rules out pairs such as "aa" or "77". The same character may still appear elsewhere in the password.', showIf: (o) => o.style !== 'pronounceable' },
        { id: 'noSequence', label: 'No runs such as abc or 123', kind: 'toggle', help: 'Rules out three neighbouring letters or digits in a row, forwards or backwards, such as abc, cba or 321.', showIf: (o) => o.style !== 'pronounceable' },
        count,
      ],
      run: ({ opt }) => {
        const o = opt as PasswordOptions;
        const n = howMany(opt.count);
        if (opt.style === 'pronounceable') {
          const made = Array.from({ length: n }, () => generatePronounceable(o));
          // Syllable sizes vary a little between passwords: the lowest figure is the one to rely on.
          const bits = Math.min(...made.map((m) => m.bits));
          return result(made.map((m) => m.value), 'Password', [...bitsRow(bits), { label: 'Built from', value: 'Consonant and vowel syllables' + (o.upper ? ', random capitals' : '') + (o.digits ? ', two digits' : '') + (o.symbols ? ', one symbol' : '') },
            { label: 'Compared with random characters', value: `${passwordEntropy({ ...o, lower: true }).toFixed(1)} bits at the same length`, hint: 'Pronounceable passwords trade strength for ease. Add length to make up for it.' },
            { label: 'Length', value: `${made[0].value.length} characters` }], 'passwords.txt');
        }
        const values = Array.from({ length: n }, () => generatePassword(o));
        const pool = passwordClasses(o).join('').length;
        const ruled = o.noRepeat || o.noSequence || o.startLetter;
        const rows = bitsRow(passwordEntropy(o));
        if (ruled) rows[0] = { ...rows[0], hint: 'Upper bound. The pattern rules rule out a small share of passwords, which costs a fraction of a bit.' };
        return result(values, 'Password', [...rows, { label: 'Character pool', value: `${pool} different characters` }, { label: 'Length', value: `${Math.round(o.length)} characters` }], 'passwords.txt');
      } },
    { id: 'passphrase-generator', name: 'Passphrase', description: `Random words that are easier to remember and type than a password, with entropy in bits and time-to-guess estimates. ${AGAIN}`,
      keywords: ['diceware', 'word password', 'memorable password', 'bulk passphrases'],
      help: {
        summary: 'Makes a passphrase: several unrelated random words in a row, joined by hyphens or spaces. A passphrase is as strong as a random password but far easier to remember and type. Use it for the few secrets you must keep in your head, such as a password manager or a computer login.',
        example: { output: 'cider-crew-roll-parcel-absorb-tell\nEntropy 67.6 bits, Good', note: 'Random each time: six words from a list of 7,776.' },
        steps: [
          'Choose the number of words. Six is a good default; use more for something that must stay safe for many years.',
          'Pick what goes between the words.',
          'If the site insists on a capital, digit or symbol, turn on the matching option.',
          'Copy the passphrase. Press Cmd or Ctrl + Enter for a different one.',
        ],
        notes: [
          'The strength comes from the words being picked at random, not from the words themselves. Do not swap words for ones you like better, and do not make up your own phrase: both are much easier to guess.',
          'Entropy, in bits, measures how many possibilities an attacker has to try. Each extra bit doubles the work. Around 80 bits or more is a sound choice for an important account.',
          'The words are common English words of 3 to 9 letters. Narrowing the word length shrinks the list, and each word then adds less strength. The tool refuses to run with fewer than 256 usable words.',
          'A digit or symbol is added to the end of one randomly chosen word. It adds little strength and is there to satisfy site rules.',
          'Nothing is saved. Copy the result into a password manager straight away; it is gone when the tool runs again.',
        ] },
      options: [
        { id: 'words', label: 'Words', kind: 'range', default: 6, min: 3, max: 12 },
        { id: 'separator', label: 'Between words', kind: 'select', default: '-', choices: [{ value: '-', label: 'Hyphen' }, { value: ' ', label: 'Space' }, { value: '.', label: 'Dot' }, { value: '_', label: 'Underscore' }, { value: '', label: 'Nothing' }] },
        { id: 'capitalize', label: 'Capitalise each word', kind: 'toggle' },
        { id: 'number', label: 'Add a digit to one word', kind: 'toggle', help: 'For sites that insist on a number.' },
        { id: 'symbol', label: 'Add a symbol to one word', kind: 'toggle', help: 'For sites that insist on a symbol.' },
        { id: 'minLen', label: 'Shortest word', kind: 'number', default: 3, min: 3, max: 9, step: 1, unit: 'letters' },
        { id: 'maxLen', label: 'Longest word', kind: 'number', default: 9, min: 3, max: 9, step: 1, unit: 'letters', help: 'Shorter words are quicker to type but leave a smaller list, so each word adds fewer bits. The entropy shown accounts for this.' },
        { id: 'excludeWords', label: 'Never use these words', kind: 'text', placeholder: 'Words separated by spaces or commas', help: 'Takes whole words out of the list, for example ones you find hard to spell.' },
        count,
      ],
      run: async ({ opt }) => {
        const { WORDS } = await import('./_words');
        const o = opt as PassphraseOptions;
        const list = filterWords(WORDS, Number(opt.minLen) || 3, Number(opt.maxLen) || 9, String(opt.excludeWords ?? ''));
        if (list.length < 256) throw new Error(`Only ${list.length} words fit those limits, too few for a safe passphrase. Widen the word length range.`);
        const values = Array.from({ length: howMany(opt.count) }, () => generatePassphrase(list, o));
        const bits = passphraseEntropy(list.length, o);
        return result(values, 'Passphrase', [...bitsRow(bits), { label: 'Word list', value: `${list.length.toLocaleString()} words, ${Math.log2(list.length).toFixed(2)} bits per word` },
          { label: 'Length', value: `${values[0].length} characters` }], 'passphrases.txt');
      } },
    { id: 'pin-generator', name: 'PIN', description: `Random numeric PINs. ${AGAIN}`,
      keywords: ['pin code', 'numeric code'],
      help: {
        summary: 'Makes a random PIN, a short code made only of digits, for a phone lock, a bank card, a door code or a voicemail box. A random PIN avoids the birthdays and patterns that people choose and thieves try first.',
        example: { output: '347415\n1,000,000 possible PINs (19.9 bits)', note: 'Random each time; easily guessed PINs such as 123456 are skipped when that option is on.' },
        notes: [
          'A PIN is short, so it is only safe where wrong guesses are limited, for example a card that locks after three tries. Never use a PIN where unlimited guessing is possible; use a password or passphrase there.',
          'With "Skip easy-to-guess PINs" on, the tool rejects one digit repeated (0000), straight runs up or down (1234, 9876), repeated halves (1212, 123123), four-digit codes that read the same backwards (1221) and four-digit years from 1930 to 2039.',
          '"Possible PINs" counts every code of that length, including the easy ones that were skipped.',
          'Nothing is saved. Memorise the PIN or store it in a password manager; it is gone when the tool runs again.',
        ] },
      options: [
        { id: 'length', label: 'Digits', kind: 'range', default: 6, min: 3, max: 16 },
        { id: 'avoidWeak', label: 'Skip easy-to-guess PINs', kind: 'toggle', default: true, help: 'Avoids repeated digits, runs such as 1234, repeated pairs and years.' },
        count,
      ],
      run: ({ opt }) => {
        const n = Math.round(opt.length);
        const values = Array.from({ length: howMany(opt.count) }, () => generatePin(n, !!opt.avoidWeak));
        const bits = n * Math.log2(10);
        return result(values, 'PIN', [{ label: 'Entropy', value: `${bits.toFixed(1)} bits` }, { label: 'Possible PINs', value: Math.pow(10, n).toLocaleString() },
          { label: 'Note', value: 'A PIN is only safe where wrong guesses are limited, such as a card or a phone lock.' }], 'pins.txt');
      } },
    { id: 'random-hex', name: 'Random hex', description: `Secure random bytes written as hexadecimal, for keys, salts and tokens. ${AGAIN}`,
      keywords: ['hex key', 'secret key', 'random bytes', 'token'],
      help: {
        summary: 'Makes random data and writes it in hexadecimal, the digits 0 to 9 and letters a to f, two characters for each byte. Developers use it for encryption keys, salts, API tokens and session secrets in configuration files.',
        notes: [
          'The text is twice as long as the number of bytes: 32 bytes give 64 characters and 256 bits of randomness.',
          'Common sizes: 16 bytes for a salt or an AES-128 key, 32 bytes for an AES-256 key or a signing secret.',
          '"Start with 0x" is ignored when the bytes are grouped with spaces or colons.',
          'The bytes come from the secure generator built into the browser or operating system. Nothing is saved, so copy the value before running again.',
        ] },
      options: [
        { id: 'bytes', label: 'Bytes', kind: 'number', default: 32, min: 1, max: 4096, step: 1, help: '16 bytes = 128 bits, 32 bytes = 256 bits.' },
        { id: 'upper', label: 'Upper case', kind: 'toggle' },
        { id: 'prefix', label: 'Start with 0x', kind: 'toggle' },
        { id: 'group', label: 'Group', kind: 'select', default: 'none', help: 'Puts a space or colon between each byte, as in "3f 9a 1c" or "3f:9a:1c".', choices: [{ value: 'none', label: 'None' }, { value: 'space', label: 'Spaces' }, { value: 'colon', label: 'Colons' }] },
        count,
      ],
      run: ({ opt }) => {
        const n = Math.min(4096, Math.max(1, Math.round(Number(opt.bytes) || 32)));
        const values = Array.from({ length: howMany(opt.count) }, () => {
          let h = toHex(randomBytes(n));
          if (opt.upper) h = h.toUpperCase();
          if (opt.group !== 'none') h = (h.match(/../g) ?? []).join(opt.group === 'colon' ? ':' : ' ');
          return (opt.prefix && opt.group === 'none' ? '0x' : '') + h;
        });
        return result(values, 'Hex', [{ label: 'Size', value: `${n} bytes, ${n * 8} bits` }, { label: 'Length', value: `${values[0].length} characters` }], 'random-hex.txt');
      } },
    { id: 'random-base64', name: 'Random Base64', description: `Secure random bytes as Base64, URL-safe Base64 and hex. ${AGAIN}`,
      keywords: ['base64 key', 'base64url', 'secret', 'api key'],
      help: {
        summary: 'Makes random data and writes it as Base64, a compact way of writing bytes with letters, digits and two symbols. Developers use it for secrets and API keys in configuration files, where it is about a third shorter than hexadecimal.',
        notes: [
          'When making one value, the same bytes are shown three ways: Base64, Base64URL and hex. Use whichever form your software asks for.',
          'Base64URL replaces + and / with - and _ and drops the = padding, so the value is safe in web addresses and file names.',
          'When making several, each line is a different random value in the single format you choose.',
          '32 bytes give a 256-bit secret, written as 44 Base64 characters.',
          'The bytes come from the secure generator built into the browser or operating system. Nothing is saved, so copy the value before running again.',
        ] },
      options: [
        { id: 'bytes', label: 'Bytes', kind: 'number', default: 32, min: 1, max: 4096, step: 1, help: '32 bytes gives a 256-bit secret.' },
        { id: 'format', label: 'Format when making several', kind: 'select', default: 'base64', choices: [{ value: 'base64', label: 'Base64' }, { value: 'base64url', label: 'Base64URL' }, { value: 'hex', label: 'Hex' }], showIf: (o) => Number(o.count) > 1 },
        count,
      ],
      run: ({ opt }) => {
        const n = Math.min(4096, Math.max(1, Math.round(Number(opt.bytes) || 32)));
        const many = howMany(opt.count);
        if (many > 1) {
          const f = opt.format === 'hex' ? toHex : opt.format === 'base64url' ? toBase64Url : toBase64;
          return result(Array.from({ length: many }, () => f(randomBytes(n))), 'Base64', [{ label: 'Size of each', value: `${n} bytes, ${n * 8} bits` }], 'random-base64.txt');
        }
        const b = randomBytes(n);
        return { kind: 'kv', hero: true, rows: [
          { label: 'Base64', value: toBase64(b) },
          { label: 'Base64URL', value: toBase64Url(b), hint: 'Safe in URLs and file names, no padding' },
          { label: 'Hex', value: toHex(b) },
          { label: 'Size', value: `${n} bytes, ${n * 8} bits` },
        ] };
      } },
  ],
});
