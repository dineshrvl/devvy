/**
 * Payment cards, IBANs and national ID numbers: how to recognise them, check them and mask them.
 * Shared by the ID and Card Checker, the text redactor and the column anonymiser. Everything runs
 * on the device.
 *
 * Only formats with a public description are here. Where the issuer publishes a check digit (or
 * it is a published standard such as ISO 7064), the check digit is verified; otherwise only the
 * shape is checked and `checksum` is false. See the notes on each entry for the source.
 */

// ---- check digit algorithms -------------------------------------------------------------------

/** Luhn (ISO/IEC 7812-1) over a string of digits, check digit last. */
export function luhnValid(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  let sum = 0, alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (alt) { d *= 2; if (d > 9) d -= 9; }
    sum += d; alt = !alt;
  }
  return sum % 10 === 0;
}

const V_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6], [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1], [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4], [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]];
const V_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2], [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1], [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8]];
/** Verhoeff over a string of digits, check digit last (used by Aadhaar). */
export function verhoeffValid(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  let c = 0;
  for (let i = 0; i < digits.length; i++) c = V_D[c][V_P[i % 8][digits.charCodeAt(digits.length - 1 - i) - 48]];
  return c === 0;
}

/** Remainder of a long decimal string divided by m, without big integers. */
export function modString(digits: string, m: number): number {
  let r = 0;
  for (let i = 0; i < digits.length; i++) r = (r * 10 + (digits.charCodeAt(i) - 48)) % m;
  return r;
}

/** ISO 7064 MOD 11,10 (German tax ID). */
function mod1110Valid(digits: string): boolean {
  let p = 10;
  for (let i = 0; i < digits.length - 1; i++) {
    let s = (+digits[i] + p) % 10;
    if (s === 0) s = 10;
    p = (2 * s) % 11;
  }
  return (11 - p) % 10 === +digits[digits.length - 1];
}

const weighted = (digits: string, weights: number[]) => weights.reduce((s, w, i) => s + w * (digits.charCodeAt(i) - 48), 0);

function validDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}

// ---- payment cards ----------------------------------------------------------------------------

export interface CardNetwork { name: string; lengths: number[] }
const inRange = (d: string, lo: number, hi: number) => { const n = +d.slice(0, String(lo).length); return n >= lo && n <= hi; };
/**
 * The card network from the first digits (the issuer identification number), most specific first.
 * Ranges follow the networks' published IIN ranges as collected in ISO/IEC 7812 references.
 */
const NETWORKS: { name: string; lengths: number[]; test: (d: string) => boolean }[] = [
  { name: 'RuPay', lengths: [16], test: (d) => inRange(d, 508500, 508999) || inRange(d, 606985, 607984) || inRange(d, 608001, 608500) || inRange(d, 652150, 653149) },
  { name: 'Verve', lengths: [16, 18, 19], test: (d) => inRange(d, 506099, 506198) || inRange(d, 650002, 650027) || inRange(d, 507865, 507964) },
  { name: 'Discover (UnionPay co-brand)', lengths: [16, 17, 18, 19], test: (d) => inRange(d, 622126, 622925) },
  { name: 'UnionPay', lengths: [16, 17, 18, 19], test: (d) => d.startsWith('62') },
  { name: 'Discover', lengths: [16, 17, 18, 19], test: (d) => d.startsWith('6011') || inRange(d, 644, 649) || d.startsWith('65') },
  { name: 'Mir', lengths: [16, 17, 18, 19], test: (d) => inRange(d, 2200, 2204) },
  { name: 'Mastercard', lengths: [16], test: (d) => inRange(d, 2221, 2720) || inRange(d, 51, 55) },
  { name: 'Maestro', lengths: [12, 13, 14, 15, 16, 17, 18, 19], test: (d) => ['5018', '5020', '5038', '5893', '6304', '6759', '6761', '6762', '6763'].some((p) => d.startsWith(p)) },
  { name: 'American Express', lengths: [15], test: (d) => d.startsWith('34') || d.startsWith('37') },
  { name: 'JCB', lengths: [16, 17, 18, 19], test: (d) => inRange(d, 3528, 3589) },
  { name: 'Diners Club', lengths: [14, 15, 16, 17, 18, 19], test: (d) => inRange(d, 300, 305) || d.startsWith('3095') || d.startsWith('36') || d.startsWith('38') || d.startsWith('39') },
  { name: 'RuPay', lengths: [16], test: (d) => d.startsWith('60') || d.startsWith('81') || d.startsWith('82') || d.startsWith('508') },
  { name: 'Visa', lengths: [13, 16, 19], test: (d) => d.startsWith('4') },
];
export function cardNetwork(digits: string): CardNetwork | null {
  const n = NETWORKS.find((x) => x.test(digits));
  return n ? { name: n.name, lengths: n.lengths } : null;
}
export interface CardCheck { digits: string; network: string; luhn: boolean; lengthOk: boolean; valid: boolean; masked: string; problem?: string }
export function checkCard(raw: string): CardCheck {
  const digits = raw.replace(/[\s.-]/g, '');
  const masked = /^\d+$/.test(digits) ? maskKeep(digits, 6, 4) : raw;
  if (!/^\d+$/.test(digits)) return { digits, network: '', luhn: false, lengthOk: false, valid: false, masked, problem: 'Only digits, spaces and dashes are allowed.' };
  const net = cardNetwork(digits);
  const luhn = luhnValid(digits);
  const lengthOk = digits.length >= 12 && digits.length <= 19 && (!net || net.lengths.includes(digits.length));
  const problem = !lengthOk ? (net ? `${net.name} numbers have ${listOr(net.lengths)} digits; this has ${digits.length}.` : `Card numbers have 12 to 19 digits; this has ${digits.length}.`)
    : !luhn ? 'The check digit (Luhn) does not match: a digit is wrong or two are swapped.' : undefined;
  return { digits, network: net?.name ?? 'Unknown', luhn, lengthOk, valid: lengthOk && luhn, masked, problem };
}
const listOr = (n: number[]) => (n.length === 1 ? String(n[0]) : `${n.slice(0, -1).join(', ')} or ${n[n.length - 1]}`);

// ---- IBAN -------------------------------------------------------------------------------------

/** BBAN structure per country, from the SWIFT IBAN registry: n digits, a letters, c letters or digits. */
const IBAN_BBAN: Record<string, string> = {
  AD: '4!n4!n12!c', AE: '3!n16!n', AL: '8!n16!c', AT: '5!n11!n', AZ: '4!a20!c', BA: '3!n3!n8!n2!n', BE: '3!n7!n2!n', BG: '4!a4!n2!n8!c', BH: '4!a14!c',
  BI: '5!n5!n11!n2!n', BR: '8!n5!n10!n1!a1!c', BY: '4!c4!n16!c', CH: '5!n12!c', CR: '4!n14!n', CY: '3!n5!n16!c', CZ: '4!n16!n', DE: '8!n10!n', DJ: '5!n5!n11!n2!n',
  DK: '4!n9!n1!n', DO: '4!c20!n', EE: '2!n14!n', EG: '4!n4!n17!n', ES: '4!n4!n1!n1!n10!n', FI: '3!n11!n', FK: '2!a12!n', FO: '4!n9!n1!n', FR: '5!n5!n11!c2!n',
  GB: '4!a6!n8!n', GE: '2!a16!n', GI: '4!a15!c', GL: '4!n9!n1!n', GR: '3!n4!n16!c', GT: '4!c20!c', HN: '4!a20!n', HR: '7!n10!n', HU: '3!n4!n1!n15!n1!n',
  IE: '4!a6!n8!n', IL: '3!n3!n13!n', IQ: '4!a3!n12!n', IS: '4!n2!n6!n10!n', IT: '1!a5!n5!n12!c', JO: '4!a4!n18!c', KW: '4!a22!c', KZ: '3!n13!c', LB: '4!n20!c',
  LC: '4!a24!c', LI: '5!n12!c', LT: '5!n11!n', LU: '3!n13!c', LV: '4!a13!c', LY: '3!n3!n15!n', MC: '5!n5!n11!c2!n', MD: '2!c18!c', ME: '3!n13!n2!n',
  MK: '3!n10!c2!n', MN: '4!n12!n', MR: '5!n5!n11!n2!n', MT: '4!a5!n18!c', MU: '4!a2!n2!n12!n3!n3!a', NI: '4!a20!n', NL: '4!a10!n', NO: '4!n6!n1!n',
  OM: '3!n16!c', PK: '4!a16!c', PL: '8!n16!n', PS: '4!a21!c', PT: '4!n4!n11!n2!n', QA: '4!a21!c', RO: '4!a16!c', RS: '3!n13!n2!n', RU: '9!n5!n15!c',
  SA: '2!n18!c', SC: '4!a2!n2!n16!n3!a', SD: '2!n12!n', SE: '3!n16!n1!n', SI: '5!n8!n2!n', SK: '4!n6!n10!n', SM: '1!a5!n5!n12!c', SO: '4!n3!n12!n',
  ST: '4!n4!n11!n2!n', SV: '4!a20!n', TL: '3!n14!n2!n', TN: '2!n3!n13!n2!n', TR: '5!n1!n16!c', UA: '6!n19!c', VA: '3!n15!n', VG: '4!a16!n', XK: '4!n10!n2!n', YE: '4!a4!n18!c',
};
const bbanRegex = new Map<string, RegExp>();
function bbanRe(cc: string): RegExp | null {
  const spec = IBAN_BBAN[cc];
  if (!spec) return null;
  let re = bbanRegex.get(cc);
  if (!re) {
    re = new RegExp(`^${[...spec.matchAll(/(\d+)!([nac])/g)].map(([, n, t]) => `${t === 'n' ? '\\d' : t === 'a' ? '[A-Z]' : '[A-Z0-9]'}{${n}}`).join('')}$`);
    bbanRegex.set(cc, re);
  }
  return re;
}
export const ibanLength = (cc: string): number | null => (IBAN_BBAN[cc] ? 4 + [...IBAN_BBAN[cc].matchAll(/(\d+)!/g)].reduce((s, m) => s + +m[1], 0) : null);
export interface IbanCheck { iban: string; country: string; valid: boolean; masked: string; problem?: string }
export function checkIban(raw: string): IbanCheck {
  const iban = raw.replace(/[\s-]/g, '').toUpperCase();
  const masked = maskKeep(iban, 2, 4);
  const cc = iban.slice(0, 2);
  const fail = (problem: string): IbanCheck => ({ iban, country: cc, valid: false, masked, problem });
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(iban)) return fail('An IBAN starts with a two-letter country code and two check digits.');
  const len = ibanLength(cc);
  if (!len) return fail(`${cc} is not a country in the IBAN registry.`);
  if (iban.length !== len) return fail(`${cc} IBANs have ${len} characters; this has ${iban.length}.`);
  if (!bbanRe(cc)!.test(iban.slice(4))) return fail(`The account part does not have the ${cc} layout.`);
  const moved = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));
  if (modString(moved, 97) !== 1) return fail('The check digits (ISO 7064 MOD 97-10) do not match.');
  return { iban, country: cc, valid: true, masked };
}

// ---- masking ----------------------------------------------------------------------------------

/**
 * Hide every letter and digit except the first `first` and the last `last` of them. Spaces, dashes,
 * dots and other separators stay, so the result keeps its familiar shape: 4111 11•• •••• 1111.
 * When fewer characters would be hidden than kept, everything except the last `last` is hidden,
 * so a short value is never shown in full.
 */
export function maskKeep(value: string, first: number, last: number, ch = '•'): string {
  const chars = Array.from(value);
  const isAlnum = (c: string) => /[\p{L}\p{N}]/u.test(c);
  const total = chars.filter(isAlnum).length;
  let f = Math.max(0, first), l = Math.max(0, last);
  if (f + l >= total) { f = 0; l = Math.min(l, Math.floor(total / 2)); }
  let i = 0;
  return chars.map((c) => {
    if (!isAlnum(c)) return c;
    const pos = i++;
    return pos < f || pos >= total - l ? c : ch;
  }).join('');
}

// ---- national ID numbers ----------------------------------------------------------------------

export interface IdResult { valid: boolean; problem?: string }
export interface IdType {
  /** Stable id: country code and short name ("in-aadhaar"). */
  id: string;
  /** ISO 3166 country code. */
  cc: string;
  country: string;
  name: string;
  /** Upper-case label for redaction placeholders ("AADHAAR"). */
  tag: string;
  /** A made-up value that passes the check, for help text and tests. */
  example: string;
  /** True when a published check digit is verified; false when only the shape is checked. */
  checksum: boolean;
  /** Regular expression source that finds candidates in running text. */
  find: string;
  /** Distinctive enough to look for in any text. The others (bare 9 or 10 digit numbers) are only looked for when their country is chosen. */
  anywhere: boolean;
  /** What a masked value keeps visible: first and last letters or digits. */
  keep: [number, number];
  check(compact: string): IdResult;
  /** The dash is part of the value (Finland's century sign), so it is not removed before checking. */
  keepDash?: boolean;
  /** Where the rules come from. */
  source: string;
}

const ok: IdResult = { valid: true };
const bad = (problem: string): IdResult => ({ valid: false, problem });
const CHECK = 'The check digit does not match: a character is wrong or two are swapped.';

const CF_ODD = [1, 0, 5, 7, 9, 13, 15, 17, 19, 21, 2, 4, 18, 20, 11, 3, 6, 8, 12, 14, 16, 10, 22, 25, 24, 23];
const cfValue = (c: string, odd: boolean) => {
  const i = /\d/.test(c) ? +c : c.charCodeAt(0) - 65;
  return odd ? CF_ODD[i] : i;
};
const CURP_ALPHA = '0123456789ABCDEFGHIJKLMN&OPQRSTUVWXYZ';
const CURP_STATES = new Set('AS BC BS CC CH CL CM CS DF DG GR GT HG JC MC MN MS NE NL NT OC PL QR QT SL SP SR TC TL TS VZ YN ZS'.split(' '));

export const ID_TYPES: IdType[] = [
  { id: 'in-aadhaar', cc: 'IN', country: 'India', name: 'Aadhaar number', tag: 'AADHAAR', example: '2341 2341 2346', checksum: true, anywhere: true, keep: [0, 4],
    find: '(?<![\\d-])[2-9]\\d{3}[ -]?\\d{4}[ -]?\\d{4}(?![\\d-])', source: 'UIDAI: 12 digits, not starting with 0 or 1, Verhoeff check digit. UIDAI\'s masked Aadhaar shows only the last 4 digits.',
    check: (n) => (!/^[2-9]\d{11}$/.test(n) ? bad('An Aadhaar number has 12 digits and does not start with 0 or 1.') : verhoeffValid(n) ? ok : bad(CHECK)) },
  { id: 'in-pan', cc: 'IN', country: 'India', name: 'PAN (Permanent Account Number)', tag: 'PAN', example: 'ACUPA7085R', checksum: false, anywhere: true, keep: [0, 4],
    find: '\\b[A-Z]{3}[ABCFGHJLPT][A-Z]\\d{4}[A-Z]\\b', source: 'Income Tax Department: 5 letters, 4 digits, 1 letter; the 4th letter is the holder type. The check letter\'s rule is not published.',
    check: (n) => (/^[A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z]$/.test(n) && !/^.{5}0000/.test(n) ? ok : bad('A PAN is 5 letters, 4 digits and a letter, and the 4th letter is P, C, H, F, A, T, B, L, J or G.')) },
  { id: 'us-ssn', cc: 'US', country: 'United States', name: 'Social Security number (SSN)', tag: 'SSN', example: '536-90-4399', checksum: false, anywhere: true, keep: [0, 4],
    find: '(?<![\\d-])\\d{3}([- ])\\d{2}\\1\\d{4}(?![\\d-])', source: 'Social Security Administration: area 001-899 except 666, group 01-99, serial 0001-9999. There is no check digit. Unseparated numbers are only found when the United States is chosen.',
    check: (n) => {
      if (!/^\d{9}$/.test(n)) return bad('An SSN has 9 digits: 123-45-6789.');
      const a = n.slice(0, 3);
      if (a === '000' || a === '666' || a[0] === '9') return bad('The first three digits (area) are never 000, 666 or 900 to 999.');
      if (n.slice(3, 5) === '00') return bad('The middle two digits (group) are never 00.');
      if (n.slice(5) === '0000') return bad('The last four digits (serial) are never 0000.');
      return ok;
    } },
  { id: 'us-itin', cc: 'US', country: 'United States', name: 'Individual Taxpayer Identification Number (ITIN)', tag: 'ITIN', example: '912-70-1234', checksum: false, anywhere: true, keep: [0, 4],
    find: '(?<![\\d-])9\\d{2}([- ])\\d{2}\\1\\d{4}(?![\\d-])', source: 'IRS: 9 digits starting with 9, with 50-65, 70-88, 90-92 or 94-99 as the 4th and 5th digits.',
    check: (n) => {
      if (!/^9\d{8}$/.test(n)) return bad('An ITIN has 9 digits and starts with 9.');
      const g = +n.slice(3, 5);
      return (g >= 50 && g <= 65) || (g >= 70 && g <= 88) || (g >= 90 && g <= 92) || g >= 94 ? ok : bad('The 4th and 5th digits must be 50-65, 70-88, 90-92 or 94-99.');
    } },
  { id: 'gb-nino', cc: 'GB', country: 'United Kingdom', name: 'National Insurance number', tag: 'NINO', example: 'AB 12 34 56 C', checksum: false, anywhere: true, keep: [2, 1],
    find: '\\b[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z] ?\\d{2} ?\\d{2} ?\\d{2} ?[A-D]\\b', source: 'HMRC National Insurance Manual NIM39110: two prefix letters, six digits, suffix A-D. D, F, I, Q, U and V are never prefix letters (O never second), and BG, GB, KN, NK, NT, TN and ZZ are not used. There is no check digit.',
    check: (n) => (!/^[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z]\d{6}[A-D]$/.test(n) ? bad('A National Insurance number is two letters, six digits and A, B, C or D.')
      : ['BG', 'GB', 'KN', 'NK', 'NT', 'TN', 'ZZ'].includes(n.slice(0, 2)) ? bad(`The prefix ${n.slice(0, 2)} is not used.`) : ok) },
  { id: 'gb-nhs', cc: 'GB', country: 'United Kingdom', name: 'NHS number', tag: 'NHS', example: '943 476 5870', checksum: true, anywhere: false, keep: [0, 4],
    find: '(?<![\\d-])\\d{3}[ -]?\\d{3}[ -]?\\d{4}(?![\\d-])', source: 'NHS Data Dictionary: 10 digits, modulus 11 check digit with weights 10 to 2.',
    check: (n) => {
      if (!/^\d{10}$/.test(n)) return bad('An NHS number has 10 digits.');
      const r = 11 - (weighted(n, [10, 9, 8, 7, 6, 5, 4, 3, 2]) % 11);
      const c = r === 11 ? 0 : r;
      return c !== 10 && c === +n[9] ? ok : bad(CHECK);
    } },
  { id: 'ca-sin', cc: 'CA', country: 'Canada', name: 'Social Insurance Number (SIN)', tag: 'SIN', example: '123 456 782', checksum: true, anywhere: false, keep: [0, 3],
    find: '(?<![\\d-])\\d{3}[ -]?\\d{3}[ -]?\\d{3}(?![\\d-])', source: 'Employment and Social Development Canada: 9 digits with a Luhn check digit; 0 and 8 are not used as the first digit.',
    check: (n) => (!/^\d{9}$/.test(n) ? bad('A SIN has 9 digits.') : /^[08]/.test(n) ? bad('A SIN never starts with 0 or 8.') : luhnValid(n) ? ok : bad(CHECK)) },
  { id: 'br-cpf', cc: 'BR', country: 'Brazil', name: 'CPF', tag: 'CPF', example: '390.533.447-05', checksum: true, anywhere: true, keep: [0, 2],
    find: '(?<![\\d./-])\\d{3}\\.?\\d{3}\\.?\\d{3}-?\\d{2}(?![\\d./-])', source: 'Receita Federal: 11 digits, two modulus 11 check digits.',
    check: (n) => {
      if (!/^\d{11}$/.test(n)) return bad('A CPF has 11 digits.');
      if (/^(\d)\1{10}$/.test(n)) return bad('A CPF is never one digit repeated.');
      const d = (len: number) => { const s = weighted(n, Array.from({ length: len }, (_, i) => len + 1 - i)); return ((s * 10) % 11) % 10; };
      return d(9) === +n[9] && d(10) === +n[10] ? ok : bad(CHECK);
    } },
  { id: 'br-cnpj', cc: 'BR', country: 'Brazil', name: 'CNPJ (company number)', tag: 'CNPJ', example: '16.727.230/0001-97', checksum: true, anywhere: true, keep: [0, 2],
    find: '(?<![\\w./-])[\\dA-Z]{2}\\.?[\\dA-Z]{3}\\.?[\\dA-Z]{3}/?[\\dA-Z]{4}-?\\d{2}(?![\\w./-])', source: 'Receita Federal: 14 characters, two modulus 11 check digits. From July 2026 the first 12 may be letters (each counts as its character code minus 48).',
    check: (n) => {
      if (!/^[\dA-Z]{12}\d{2}$/.test(n)) return bad('A CNPJ has 12 letters or digits and two check digits.');
      if (/^0{12}/.test(n)) return bad('A CNPJ never starts with twelve zeros.');
      const val = (c: string) => c.charCodeAt(0) - 48;
      const d = (w: number[]) => { const s = w.reduce((a, x, i) => a + x * val(n[i]), 0) % 11; return s < 2 ? 0 : 11 - s; };
      return d([5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === +n[12] && d([6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === +n[13] ? ok : bad(CHECK);
    } },
  { id: 'za-id', cc: 'ZA', country: 'South Africa', name: 'ID number', tag: 'ZA_ID', example: '7503305044089', checksum: true, anywhere: true, keep: [0, 3],
    find: '(?<![\\d-])\\d{6} ?\\d{4} ?\\d{2} ?\\d(?![\\d-])', source: 'Department of Home Affairs: YYMMDD date of birth, 4 sequence digits, citizenship (0, 1 or 2), one digit, Luhn check digit.',
    check: (n) => {
      if (!/^\d{13}$/.test(n)) return bad('A South African ID number has 13 digits.');
      if (!validDate(2000 + +n.slice(0, 2), +n.slice(2, 4), +n.slice(4, 6))) return bad('The first six digits are not a date (YYMMDD).');
      if (!'012'.includes(n[10])) return bad('The 11th digit (citizenship) is 0, 1 or 2.');
      return luhnValid(n) ? ok : bad(CHECK);
    } },
  { id: 'sg-nric', cc: 'SG', country: 'Singapore', name: 'NRIC or FIN', tag: 'NRIC', example: 'S1234567D', checksum: true, anywhere: true, keep: [1, 4],
    find: '\\b[STFGM]\\d{7}[A-Z]\\b', source: 'A letter (S, T, F, G or M), 7 digits and a check letter. The check letter rule for S, T, F and G is widely documented (weights 2, 7, 6, 5, 4, 3, 2); ICA does not publish it, and the M series is checked for shape only.',
    check: (n) => {
      if (!/^[STFGM]\d{7}[A-Z]$/.test(n)) return bad('An NRIC or FIN is S, T, F, G or M, 7 digits and a letter.');
      if (n[0] === 'M') return ok;
      const s = weighted(n.slice(1, 8), [2, 7, 6, 5, 4, 3, 2]) + (n[0] === 'T' || n[0] === 'G' ? 4 : 0);
      const table = n[0] === 'S' || n[0] === 'T' ? 'JZIHGFEDCBA' : 'XWUTRQPNMLK';
      return table[s % 11] === n[8] ? ok : bad(CHECK);
    } },
  { id: 'es-dni', cc: 'ES', country: 'Spain', name: 'DNI', tag: 'DNI', example: '54362315-K', checksum: true, anywhere: true, keep: [0, 4],
    find: '(?<![\\w-])\\d{8}-?[A-Z](?![\\w-])', source: 'Ministerio del Interior: 8 digits and a check letter, TRWAGMYFPDXBNJZSQVHLCKE indexed by the number modulo 23.',
    check: (n) => (!/^\d{8}[A-Z]$/.test(n) ? bad('A DNI is 8 digits and a letter.') : 'TRWAGMYFPDXBNJZSQVHLCKE'[+n.slice(0, 8) % 23] === n[8] ? ok : bad(CHECK)) },
  { id: 'es-nie', cc: 'ES', country: 'Spain', name: 'NIE (foreigner number)', tag: 'NIE', example: 'X-2482300-W', checksum: true, anywhere: true, keep: [1, 4],
    find: '(?<![\\w-])[XYZ]-?\\d{7}-?[A-Z](?![\\w-])', source: 'Ministerio del Interior: X, Y or Z (read as 0, 1, 2), 7 digits and the DNI check letter.',
    check: (n) => (!/^[XYZ]\d{7}[A-Z]$/.test(n) ? bad('An NIE is X, Y or Z, 7 digits and a letter.') : 'TRWAGMYFPDXBNJZSQVHLCKE'[+('XYZ'.indexOf(n[0]) + n.slice(1, 8)) % 23] === n[8] ? ok : bad(CHECK)) },
  { id: 'it-cf', cc: 'IT', country: 'Italy', name: 'Codice fiscale', tag: 'CODICE_FISCALE', example: 'RCCMNL83S18D969H', checksum: true, anywhere: true, keep: [0, 4],
    find: '\\b[A-Z]{6}[\\dLMNP-V]{2}[ABCDEHLMPRST][\\dLMNP-V]{2}[A-Z][\\dLMNP-V]{3}[A-Z]\\b', source: 'Ministero delle Finanze (DM 23/12/1976): 16 characters with a check letter from odd and even position tables.',
    check: (n) => {
      if (!/^[A-Z]{6}[\dLMNP-V]{2}[ABCDEHLMPRST][\dLMNP-V]{2}[A-Z][\dLMNP-V]{3}[A-Z]$/.test(n)) return bad('A codice fiscale has 16 letters and digits in a fixed pattern.');
      let s = 0;
      for (let i = 0; i < 15; i++) s += cfValue(n[i], i % 2 === 0);
      return String.fromCharCode(65 + (s % 26)) === n[15] ? ok : bad(CHECK);
    } },
  { id: 'nl-bsn', cc: 'NL', country: 'Netherlands', name: 'BSN (citizen service number)', tag: 'BSN', example: '111222333', checksum: true, anywhere: false, keep: [0, 3],
    find: '(?<![\\d.-])\\d{4}\\.?\\d{2}\\.?\\d{3}(?![\\d.-])', source: 'Rijksoverheid: 9 digits passing the "11-proef" (weights 9 to 2, and -1 for the last digit).',
    check: (n) => {
      if (!/^\d{9}$/.test(n)) return bad('A BSN has 9 digits.');
      const s = weighted(n, [9, 8, 7, 6, 5, 4, 3, 2]) - +n[8];
      return s > 0 && s % 11 === 0 ? ok : bad(CHECK);
    } },
  { id: 'be-nn', cc: 'BE', country: 'Belgium', name: 'National register number', tag: 'BE_NN', example: '85.07.30-033.28', checksum: true, anywhere: true, keep: [0, 2],
    find: '(?<![\\d.-])\\d{2}\\.?\\d{2}\\.?\\d{2}-?\\d{3}\\.?\\d{2}(?![\\d.-])', source: 'Rijksregister / Registre national: YYMMDD, 3 sequence digits, check number 97 - (first 9 digits mod 97), with a 2 in front for people born from 2000.',
    check: (n) => {
      if (!/^\d{11}$/.test(n)) return bad('A national register number has 11 digits.');
      const c = +n.slice(9);
      if (97 - modString(n.slice(0, 9), 97) !== c && 97 - modString(`2${n.slice(0, 9)}`, 97) !== c) return bad(CHECK);
      return +n.slice(2, 4) % 20 > 12 ? bad('The month part is not a month.') : ok;
    } },
  { id: 'fr-nir', cc: 'FR', country: 'France', name: 'Social security number (NIR)', tag: 'NIR', example: '2 95 10 99 126 111 93', checksum: true, anywhere: true, keep: [0, 2],
    find: '(?<![\\w-])[12] ?\\d{2} ?\\d{2} ?(?:\\d{2}|2[AB]) ?\\d{3} ?\\d{3} ?\\d{2}(?![\\w-])', source: 'INSEE: 13 characters plus a 2-digit key, 97 - (number mod 97); Corsica 2A and 2B count as 19 and 18.',
    check: (n) => {
      if (!/^[12]\d{4}(?:\d{2}|2[AB])\d{8}$/.test(n)) return bad('A NIR has 15 characters and starts with 1 or 2.');
      const body = n.slice(0, 13).replace('2A', '19').replace('2B', '18');
      return 97 - modString(body, 97) === +n.slice(13) ? ok : bad(CHECK);
    } },
  { id: 'pl-pesel', cc: 'PL', country: 'Poland', name: 'PESEL', tag: 'PESEL', example: '44051401359', checksum: true, anywhere: true, keep: [0, 2],
    find: '(?<![\\d-])\\d{11}(?![\\d-])', source: 'Ministry of Digital Affairs: date of birth (the month carries the century), 4 digits, check digit with weights 1, 3, 7, 9.',
    check: (n) => {
      if (!/^\d{11}$/.test(n)) return bad('A PESEL has 11 digits.');
      const m = +n.slice(2, 4), century = [1900, 2000, 2100, 2200, 1800][Math.floor(m / 20)];
      if (!validDate(century + +n.slice(0, 2), m % 20, +n.slice(4, 6))) return bad('The first six digits are not a date of birth.');
      return (10 - (weighted(n, [1, 3, 7, 9, 1, 3, 7, 9, 1, 3]) % 10)) % 10 === +n[10] ? ok : bad(CHECK);
    } },
  { id: 'se-pnr', cc: 'SE', country: 'Sweden', name: 'Personnummer', tag: 'PERSONNUMMER', example: '880320-0016', checksum: true, anywhere: false, keep: [0, 4],
    find: '(?<![\\d-])(?:\\d{2})?\\d{6}[-+]?\\d{4}(?![\\d-])', source: 'Skatteverket: YYMMDD (day + 60 for a coordination number), 3 digits and a Luhn check digit over the last 10 digits.',
    check: (n) => {
      const d = n.replace(/[-+]/g, '');
      if (!/^(\d{2})?\d{10}$/.test(d)) return bad('A personnummer has 10 or 12 digits.');
      const t = d.slice(-10), day = +t.slice(4, 6) > 60 ? +t.slice(4, 6) - 60 : +t.slice(4, 6);
      if (!validDate(2000 + +t.slice(0, 2), +t.slice(2, 4), day)) return bad('The first digits are not a date of birth.');
      return luhnValid(t) ? ok : bad(CHECK);
    } },
  { id: 'fi-hetu', keepDash: true, cc: 'FI', country: 'Finland', name: 'Personal identity code (HETU)', tag: 'HETU', example: '131052-308T', checksum: true, anywhere: true, keep: [0, 4],
    find: '\\b\\d{6}[-+A-FU-Y]\\d{3}[0-9A-Y]\\b', source: 'Digital and Population Data Services Agency: DDMMYY, a century sign, 3 digits, check character 0123456789ABCDEFHJKLMNPRSTUVWXY indexed by the 9-digit number mod 31.',
    check: (n) => {
      const m = /^(\d{2})(\d{2})(\d{2})([-+A-FU-Y])(\d{3})([0-9A-Y])$/.exec(n);
      if (!m) return bad('A HETU is DDMMYY, a century sign, 3 digits and a check character.');
      const century = m[4] === '+' ? 1800 : 'ABCDEF'.includes(m[4]) ? 2000 : 1900;
      if (!validDate(century + +m[3], +m[2], +m[1])) return bad('The first six digits are not a date of birth.');
      return '0123456789ABCDEFHJKLMNPRSTUVWXY'[+(m[1] + m[2] + m[3] + m[5]) % 31] === m[6] ? ok : bad(CHECK);
    } },
  { id: 'de-idnr', cc: 'DE', country: 'Germany', name: 'Tax ID (Steuer-ID)', tag: 'STEUER_ID', example: '36 574 261 809', checksum: true, anywhere: false, keep: [0, 3],
    find: '(?<![\\d-])\\d{2} ?\\d{3} ?\\d{3} ?\\d{3}(?![\\d-])', source: 'Bundeszentralamt für Steuern: 11 digits, not starting with 0, ISO 7064 MOD 11,10 check digit.',
    check: (n) => (!/^[1-9]\d{10}$/.test(n) ? bad('A Steuer-ID has 11 digits and does not start with 0.') : mod1110Valid(n) ? ok : bad(CHECK)) },
  { id: 'pt-nif', cc: 'PT', country: 'Portugal', name: 'NIF (tax number)', tag: 'NIF', example: '501 964 843', checksum: true, anywhere: false, keep: [0, 3],
    find: '(?<![\\d-])\\d{3} ?\\d{3} ?\\d{3}(?![\\d-])', source: 'Autoridade Tributária: 9 digits, modulus 11 check digit with weights 9 to 2.',
    check: (n) => {
      if (!/^\d{9}$/.test(n)) return bad('A NIF has 9 digits.');
      const r = 11 - (weighted(n, [9, 8, 7, 6, 5, 4, 3, 2]) % 11);
      return (r >= 10 ? 0 : r) === +n[8] ? ok : bad(CHECK);
    } },
  { id: 'ie-pps', cc: 'IE', country: 'Ireland', name: 'PPS number', tag: 'PPSN', example: '6433435OA', checksum: true, anywhere: true, keep: [0, 2],
    find: '\\b\\d{7}[A-W][ABHTWXZ]?\\b', source: 'Department of Social Protection: 7 digits, a check letter (weights 8 to 2, mod 23) and an optional second letter (A, B or H counted with weight 9).',
    check: (n) => {
      if (!/^\d{7}[A-W][ABHTWXZ]?$/.test(n)) return bad('A PPS number is 7 digits and one or two letters.');
      const alpha = 'WABCDEFGHIJKLMNOPQRSTUV';
      const second = n.length === 9 && 'ABH'.includes(n[8]) ? alpha.indexOf(n[8]) : 0;
      return alpha[(weighted(n, [8, 7, 6, 5, 4, 3, 2]) + 9 * second) % 23] === n[7] ? ok : bad(CHECK);
    } },
  { id: 'no-fnr', cc: 'NO', country: 'Norway', name: 'Fødselsnummer', tag: 'FODSELSNUMMER', example: '151086 95088', checksum: true, anywhere: true, keep: [0, 2],
    find: '(?<![\\d-])\\d{6} ?\\d{5}(?![\\d-])', source: 'Skatteetaten: DDMMYY (day + 40 for a D-number) and 5 digits, two modulus 11 check digits.',
    check: (n) => {
      if (!/^\d{11}$/.test(n)) return bad('A fødselsnummer has 11 digits.');
      const c1 = (11 - (weighted(n, [3, 7, 6, 1, 8, 9, 4, 5, 2]) % 11)) % 11, c2 = (11 - (weighted(n, [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]) % 11)) % 11;
      if (c1 !== +n[9] || c2 !== +n[10]) return bad(CHECK);
      const day = +n.slice(0, 2) > 40 ? +n.slice(0, 2) - 40 : +n.slice(0, 2), month = +n.slice(2, 4) > 40 ? +n.slice(2, 4) - 40 : +n.slice(2, 4);
      return validDate(2000, month, day) ? ok : bad('The first six digits are not a date of birth.');
    } },
  { id: 'cn-ric', cc: 'CN', country: 'China', name: 'Resident identity card number', tag: 'CN_ID', example: '360426199101010071', checksum: true, anywhere: true, keep: [0, 4],
    find: '(?<![\\d-])\\d{17}[\\dX](?![\\w-])', source: 'GB 11643-1999: 6-digit region, YYYYMMDD, 3 digits, ISO 7064 MOD 11-2 check character (X for 10).',
    check: (n) => {
      if (!/^\d{17}[\dX]$/.test(n)) return bad('A resident ID number has 17 digits and a digit or X.');
      if (!validDate(+n.slice(6, 10), +n.slice(10, 12), +n.slice(12, 14))) return bad('Digits 7 to 14 are not a date of birth.');
      const s = weighted(n, [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2]);
      return '10X98765432'[s % 11] === n[17] ? ok : bad(CHECK);
    } },
  { id: 'jp-mynumber', cc: 'JP', country: 'Japan', name: 'Individual Number (My Number)', tag: 'MY_NUMBER', example: '6214 9832 0257', checksum: true, anywhere: false, keep: [0, 4],
    find: '(?<![\\d-])\\d{4}[ -]?\\d{4}[ -]?\\d{4}(?![\\d-])', source: 'Ministry of Internal Affairs and Communications ordinance: 12 digits, modulus 11 check digit (weights 6, 5, 4, 3, 2, 7, 6, 5, 4, 3, 2).',
    check: (n) => {
      if (!/^\d{12}$/.test(n)) return bad('An Individual Number has 12 digits.');
      const r = weighted(n, [6, 5, 4, 3, 2, 7, 6, 5, 4, 3, 2]) % 11;
      return (r <= 1 ? 0 : 11 - r) === +n[11] ? ok : bad(CHECK);
    } },
  { id: 'kr-rrn', cc: 'KR', country: 'South Korea', name: 'Resident registration number', tag: 'RRN', example: '971013-9019902', checksum: false, anywhere: true, keep: [0, 0],
    find: '(?<![\\d-])\\d{6}-\\d{7}(?![\\d-])', source: 'YYMMDD, a digit for sex and century, 6 more digits. Numbers issued since October 2020 have no check digit, so only the date and shape are checked.',
    check: (n) => {
      if (!/^\d{13}$/.test(n)) return bad('A resident registration number is 6 digits, a dash and 7 digits.');
      const century = '1256'.includes(n[6]) ? 1900 : '3478'.includes(n[6]) ? 2000 : 1800;
      return validDate(century + +n.slice(0, 2), +n.slice(2, 4), +n.slice(4, 6)) ? ok : bad('The first six digits are not a date of birth.');
    } },
  { id: 'mx-curp', cc: 'MX', country: 'Mexico', name: 'CURP', tag: 'CURP', example: 'BOXW310820HNERXN09', checksum: true, anywhere: true, keep: [0, 2],
    find: '\\b[A-Z]{4}\\d{6}[HMX][A-Z]{5}[\\dA-Z]\\d\\b', source: 'RENAPO: 4 letters, YYMMDD, sex, state code, 3 consonants, a character and a check digit (weights 18 to 2, mod 10).',
    check: (n) => {
      if (!/^[A-Z]{4}\d{6}[HMX][A-Z]{5}[\dA-Z]\d$/.test(n)) return bad('A CURP has 18 letters and digits in a fixed pattern.');
      if (!CURP_STATES.has(n.slice(11, 13))) return bad(`${n.slice(11, 13)} is not a state code.`);
      const s = Array.from(n.slice(0, 17)).reduce((a, c, i) => a + CURP_ALPHA.indexOf(c) * (18 - i), 0);
      return (10 - (s % 10)) % 10 === +n[17] ? ok : bad(CHECK);
    } },
  { id: 'cl-rut', cc: 'CL', country: 'Chile', name: 'RUT / RUN', tag: 'RUT', example: '12.531.909-2', checksum: true, anywhere: true, keep: [0, 1],
    find: '(?<![\\d.-])\\d{1,2}\\.?\\d{3}\\.?\\d{3}-[\\dK](?![\\w.-])', source: 'Servicio de Impuestos Internos: up to 8 digits and a modulus 11 check character (weights 2 to 7 from the right; 10 is K).',
    check: (n) => {
      if (!/^\d{7,8}[\dK]$/.test(n)) return bad('A RUT is 7 or 8 digits and a check digit or K.');
      const body = n.slice(0, -1);
      let s = 0;
      for (let i = 0; i < body.length; i++) s += +body[body.length - 1 - i] * (2 + (i % 6));
      const r = 11 - (s % 11);
      return (r === 11 ? '0' : r === 10 ? 'K' : String(r)) === n.slice(-1) ? ok : bad(CHECK);
    } },
  { id: 'ar-cuit', cc: 'AR', country: 'Argentina', name: 'CUIT / CUIL', tag: 'CUIT', example: '20-05536168-2', checksum: true, anywhere: true, keep: [2, 1],
    find: '(?<![\\d-])(?:20|23|24|27|30|33|34)-?\\d{8}-?\\d(?![\\d-])', source: 'AFIP / ARCA: type prefix, 8-digit document number, modulus 11 check digit (weights 5, 4, 3, 2, 7, 6, 5, 4, 3, 2).',
    check: (n) => {
      if (!/^(?:20|23|24|27|30|33|34)\d{9}$/.test(n)) return bad('A CUIT has 11 digits and starts with 20, 23, 24, 27, 30, 33 or 34.');
      const r = 11 - (weighted(n, [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]) % 11);
      return (r === 11 ? 0 : r === 10 ? -1 : r) === +n[10] ? ok : bad(CHECK);
    } },
  { id: 'il-id', cc: 'IL', country: 'Israel', name: 'Identity number (Teudat Zehut)', tag: 'IL_ID', example: '039337423', checksum: true, anywhere: false, keep: [0, 3],
    find: '(?<![\\d-])\\d{8}-?\\d(?![\\d-])', source: 'Population and Immigration Authority: 9 digits (shorter numbers padded with zeros) with a Luhn-style check digit.',
    check: (n) => {
      const d = n.padStart(9, '0');
      return !/^\d{9}$/.test(d) ? bad('An Israeli ID number has up to 9 digits.') : luhnValid(d) && +d > 0 ? ok : bad(CHECK);
    } },
  { id: 'tr-tckn', cc: 'TR', country: 'Türkiye', name: 'T.C. Kimlik No', tag: 'TCKN', example: '17291716060', checksum: true, anywhere: true, keep: [0, 2],
    find: '(?<![\\d-])[1-9]\\d{10}(?![\\d-])', source: 'Nüfus ve Vatandaşlık İşleri: 11 digits, not starting with 0, two check digits from the odd and even position sums.',
    check: (n) => {
      if (!/^[1-9]\d{10}$/.test(n)) return bad('A T.C. Kimlik No has 11 digits and does not start with 0.');
      const d = Array.from(n, Number);
      const c1 = (((d[0] + d[2] + d[4] + d[6] + d[8]) * 7 - (d[1] + d[3] + d[5] + d[7])) % 10 + 10) % 10;
      const c2 = d.slice(0, 10).reduce((a, b) => a + b, 0) % 10;
      return c1 === d[9] && c2 === d[10] ? ok : bad(CHECK);
    } },
  { id: 'ae-eid', cc: 'AE', country: 'United Arab Emirates', name: 'Emirates ID number', tag: 'EMIRATES_ID', example: '784-1990-1234567-1', checksum: false, anywhere: true, keep: [3, 1],
    find: '(?<![\\d-])784-?\\d{4}-?\\d{7}-?\\d(?![\\d-])', source: '15 digits: 784 (the UAE country code), year of birth, 7 digits and a final digit. The rule for the final digit is not published, so only the shape is checked.',
    check: (n) => (/^784(19|20)\d{10}$/.test(n) ? ok : bad('An Emirates ID number is 784, a year of birth and 8 more digits.')) },
];

export const ID_BY_ID = new Map(ID_TYPES.map((t) => [t.id, t]));
/** Countries with at least one ID type, for pickers: [code, name], by name. */
export const ID_COUNTRIES: [string, string][] = [...new Map(ID_TYPES.map((t) => [t.cc, t.country]))].sort((a, b) => a[1].localeCompare(b[1]));

/** Letters and digits only, upper case: how the check functions want a value. */
export const compactId = (raw: string, type?: IdType) => raw.replace(type?.keepDash ? /[\s./]/g : /[\s./-]/g, '').toUpperCase();
/** Check a value as written against one type. */
export const checkAs = (type: IdType, raw: string): IdResult => type.check(compactId(raw, type));

export interface IdMatch { type: IdType; valid: boolean; problem?: string }
/**
 * Check a value against one ID type (by id), one country's types (by country code), or all of them
 * ('auto'). With 'auto' only the types it is valid for are returned.
 */
export function checkId(raw: string, typeId = 'auto'): IdMatch[] {
  const one = ID_BY_ID.get(typeId);
  const list = one ? [one] : typeId === 'auto' ? ID_TYPES : ID_TYPES.filter((x) => x.cc === typeId.toUpperCase());
  const results = list.map((type) => ({ type, ...checkAs(type, raw) }));
  return typeId === 'auto' ? results.filter((m) => m.valid) : results;
}

/** The ID types to look for in text: every distinctive one ('all'), one country's ('IN'), or none ('off'). */
export function idTypesFor(choice: string | undefined): IdType[] {
  if (!choice || choice === 'off') return [];
  if (choice === 'all') return ID_TYPES.filter((t) => t.anywhere);
  return ID_TYPES.filter((t) => t.cc === choice.toUpperCase());
}
