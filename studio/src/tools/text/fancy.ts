import { defineTool, type HelpDoc, type KvRow } from '~/core/types';
import { text } from '~/tools/_shared/files';

const SAMPLE = 'Hello World 123';
const src = [{ id: 'src', kind: 'code' as const, label: 'Text', sample: SAMPLE }];

interface Alphabet { upper?: number; lower?: number; digit?: number; fix?: Record<string, number> }
/** Unicode code points for the first letter of each styled alphabet. `fix` lists letters that live elsewhere in Unicode. */
const ALPHABETS: Record<string, Alphabet> = {
  bold: { upper: 0x1d400, lower: 0x1d41a, digit: 0x1d7ce },
  italic: { upper: 0x1d434, lower: 0x1d44e, fix: { h: 0x210e } },
  boldItalic: { upper: 0x1d468, lower: 0x1d482 },
  script: { upper: 0x1d49c, lower: 0x1d4b6, fix: { B: 0x212c, E: 0x2130, F: 0x2131, H: 0x210b, I: 0x2110, L: 0x2112, M: 0x2133, R: 0x211b, e: 0x212f, g: 0x210a, o: 0x2134 } },
  boldScript: { upper: 0x1d4d0, lower: 0x1d4ea },
  fraktur: { upper: 0x1d504, lower: 0x1d51e, fix: { C: 0x212d, H: 0x210c, I: 0x2111, R: 0x211c, Z: 0x2128 } },
  boldFraktur: { upper: 0x1d56c, lower: 0x1d586 },
  doubleStruck: { upper: 0x1d538, lower: 0x1d552, digit: 0x1d7d8, fix: { C: 0x2102, H: 0x210d, N: 0x2115, P: 0x2119, Q: 0x211a, R: 0x211d, Z: 0x2124 } },
  sans: { upper: 0x1d5a0, lower: 0x1d5ba, digit: 0x1d7e2 },
  sansBold: { upper: 0x1d5d4, lower: 0x1d5ee, digit: 0x1d7ec },
  sansItalic: { upper: 0x1d608, lower: 0x1d622 },
  sansBoldItalic: { upper: 0x1d63c, lower: 0x1d656 },
  monospace: { upper: 0x1d670, lower: 0x1d68a, digit: 0x1d7f6 },
  circled: { upper: 0x24b6, lower: 0x24d0, digit: 0x245f, fix: { 0: 0x24ea } },
  circledDark: { upper: 0x1f150, lower: 0x1f150, digit: 0x2775, fix: { 0: 0x24ff } },
  squared: { upper: 0x1f130, lower: 0x1f130 },
  squaredDark: { upper: 0x1f170, lower: 0x1f170 },
  fullWidth: { upper: 0xff21, lower: 0xff41, digit: 0xff10, fix: { ' ': 0x3000 } },
};

const SMALL_CAPS = [0x1d00, 0x299, 0x1d04, 0x1d05, 0x1d07, 0xa730, 0x262, 0x29c, 0x26a, 0x1d0a, 0x1d0b, 0x29f, 0x1d0d, 0x274, 0x1d0f, 0x1d18, 0x1eb, 0x280, 0xa731, 0x1d1b, 0x1d1c, 0x1d20, 0x1d21, 0x78, 0x28f, 0x1d22];
const FLIP_LOWER = [0x250, 0x71, 0x254, 0x70, 0x1dd, 0x25f, 0x183, 0x265, 0x1d09, 0x27e, 0x29e, 0x6c, 0x26f, 0x75, 0x6f, 0x64, 0x62, 0x279, 0x73, 0x287, 0x6e, 0x28c, 0x28d, 0x78, 0x28e, 0x7a];
const FLIP_UPPER = [0x2200, 0x10412, 0x186, 0x15e1, 0x18e, 0x2132, 0x2141, 0x48, 0x49, 0x17f, 0x22ca, 0x2142, 0x57, 0x4e, 0x4f, 0x500, 0x38c, 0x1d1a, 0x53, 0x22a5, 0x2229, 0x39b, 0x4d, 0x58, 0x2144, 0x5a];
const FLIP_OTHER: Record<string, number | string> = {
  0: '0', 1: 0x196, 2: 0x1105, 3: 0x190, 4: 0x3123, 5: 0x3db, 6: '9', 7: 0x3125, 8: '8', 9: '6',
  '.': 0x2d9, ',': 0x27, "'": ',', '"': 0x201e, '?': 0xbf, '!': 0xa1, '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '&': 0x214b, _: 0x203e, ';': 0x61b,
};
const cp = (v: number | string) => (typeof v === 'number' ? String.fromCodePoint(v) : v);
const A = 65, a = 97;

export type Style = keyof typeof STYLES;

function mapWith(al: Alphabet): (s: string) => string {
  return (s) => Array.from(s, (ch) => {
    if (al.fix && ch in al.fix) return String.fromCodePoint(al.fix[ch]);
    const c = ch.codePointAt(0)!;
    if (c >= 65 && c <= 90 && al.upper) return String.fromCodePoint(al.upper + c - 65);
    if (c >= 97 && c <= 122 && al.lower) return String.fromCodePoint(al.lower + c - 97);
    if (c >= 48 && c <= 57 && al.digit) return String.fromCodePoint(al.digit + c - 48);
    return ch;
  }).join('');
}
const combine = (mark: number) => (s: string) => Array.from(s, (ch) => (ch === '\n' || ch === '\r' ? ch : ch + String.fromCodePoint(mark))).join('');

export function smallCaps(s: string): string {
  return Array.from(s, (ch) => { const c = ch.charCodeAt(0); return c >= a && c <= 122 ? String.fromCodePoint(SMALL_CAPS[c - a]) : ch; }).join('');
}
function flipChar(ch: string): string {
  const c = ch.charCodeAt(0);
  if (ch.length === 1 && c >= a && c <= 122) return String.fromCodePoint(FLIP_LOWER[c - a]);
  if (ch.length === 1 && c >= A && c <= 90) return String.fromCodePoint(FLIP_UPPER[c - A]);
  return ch in FLIP_OTHER ? cp(FLIP_OTHER[ch]) : ch;
}
/** Each line is turned upside down: letters are swapped for rotated look-alikes and the line is reversed. */
export function upsideDown(s: string): string {
  return s.split('\n').map((line) => Array.from(line, flipChar).reverse().join('')).join('\n');
}

export const STYLES = {
  bold: { name: 'Bold (serif)', fn: mapWith(ALPHABETS.bold) },
  sansBold: { name: 'Bold (sans)', fn: mapWith(ALPHABETS.sansBold) },
  italic: { name: 'Italic (serif)', fn: mapWith(ALPHABETS.italic) },
  sansItalic: { name: 'Italic (sans)', fn: mapWith(ALPHABETS.sansItalic) },
  boldItalic: { name: 'Bold italic (serif)', fn: mapWith(ALPHABETS.boldItalic) },
  sansBoldItalic: { name: 'Bold italic (sans)', fn: mapWith(ALPHABETS.sansBoldItalic) },
  script: { name: 'Cursive', fn: mapWith(ALPHABETS.script) },
  boldScript: { name: 'Cursive bold', fn: mapWith(ALPHABETS.boldScript) },
  fraktur: { name: 'Gothic', fn: mapWith(ALPHABETS.fraktur) },
  boldFraktur: { name: 'Gothic bold', fn: mapWith(ALPHABETS.boldFraktur) },
  doubleStruck: { name: 'Double-struck', fn: mapWith(ALPHABETS.doubleStruck) },
  sans: { name: 'Sans serif', fn: mapWith(ALPHABETS.sans) },
  monospace: { name: 'Monospace', fn: mapWith(ALPHABETS.monospace) },
  circled: { name: 'Bubble', fn: mapWith(ALPHABETS.circled) },
  circledDark: { name: 'Bubble (filled)', fn: mapWith(ALPHABETS.circledDark) },
  squared: { name: 'Squared', fn: mapWith(ALPHABETS.squared) },
  squaredDark: { name: 'Squared (filled)', fn: mapWith(ALPHABETS.squaredDark) },
  fullWidth: { name: 'Full width', fn: mapWith(ALPHABETS.fullWidth) },
  smallCaps: { name: 'Small caps', fn: smallCaps },
  strike: { name: 'Strikethrough', fn: combine(0x336) },
  slash: { name: 'Slashed', fn: combine(0x338) },
  underline: { name: 'Underline', fn: combine(0x332) },
  doubleUnderline: { name: 'Double underline', fn: combine(0x333) },
  upsideDown: { name: 'Upside down', fn: upsideDown },
} satisfies Record<string, { name: string; fn: (s: string) => string }>;

export const stylize = (s: string, style: Style): string => STYLES[style].fn(s);

let reverse: Map<string, string> | null = null;
function reverseMap(): Map<string, string> {
  if (reverse) return reverse;
  reverse = new Map();
  const put = (styled: string, plain: string) => { if (styled !== plain && !reverse!.has(styled)) reverse!.set(styled, plain); };
  for (const al of Object.values(ALPHABETS)) {
    for (let i = 0; i < 26; i++) {
      if (al.upper) put(String.fromCodePoint(al.upper + i), String.fromCharCode(A + i));
      if (al.lower && al.lower !== al.upper) put(String.fromCodePoint(al.lower + i), String.fromCharCode(a + i));
    }
    for (let i = 0; i < 10; i++) if (al.digit) put(String.fromCodePoint(al.digit + i), String(i));
    for (const [plain, code] of Object.entries(al.fix ?? {})) put(String.fromCodePoint(code), plain);
  }
  SMALL_CAPS.forEach((code, i) => put(String.fromCodePoint(code), String.fromCharCode(a + i)));
  return reverse;
}
let unflip: Map<string, string> | null = null;
function unflipMap(): Map<string, string> {
  if (unflip) return unflip;
  unflip = new Map();
  for (const [plain, v] of Object.entries(FLIP_OTHER)) unflip.set(cp(v), plain);
  FLIP_UPPER.forEach((code, i) => unflip!.set(String.fromCodePoint(code), String.fromCharCode(A + i)));
  FLIP_LOWER.forEach((code, i) => unflip!.set(String.fromCodePoint(code), String.fromCharCode(a + i)));
  return unflip;
}
/** Letters that only appear in upside-down text, used to detect it. */
const FLIP_ONLY = new Set([...FLIP_LOWER, ...FLIP_UPPER].filter((c) => c > 0x7f).map((c) => String.fromCodePoint(c)));
export function looksUpsideDown(s: string): boolean {
  const letters = Array.from(s).filter((ch) => /\p{L}|\p{S}/u.test(ch));
  return letters.length > 0 && letters.filter((ch) => FLIP_ONLY.has(ch)).length / letters.length >= 0.1;
}

/** Turn styled Unicode text back into ordinary letters and digits. */
export function toPlain(s: string, flipped: 'auto' | 'yes' | 'no' = 'auto'): string {
  let r = s.replace(/[\u0332\u0333\u0335\u0336\u0337\u0338]/g, '');
  if (flipped === 'yes' || (flipped === 'auto' && looksUpsideDown(r))) {
    const m = unflipMap();
    return r.split('\n').map((line) => Array.from(line, (ch) => m.get(ch) ?? ch).reverse().join('')).join('\n');
  }
  const m = reverseMap();
  r = Array.from(r, (ch) => m.get(ch) ?? ch).join('');
  // Anything left over (other styled forms, ligatures, full-width punctuation) folds to its compatibility form.
  return Array.from(r, (ch) => (/[\u{1D400}-\u{1D7FF}\u{FF01}-\u{FF5E}\u{2460}-\u{24FF}\u{2100}-\u{214F}\u{1F100}-\u{1F1AD}]/u.test(ch) ? ch.normalize('NFKC') : ch)).join('');
}

const pick = (id: string, label: string, styles: Style[]) => ({ id, label, kind: 'select' as const, default: styles[0], choices: styles.map((s) => ({ value: s, label: STYLES[s].name })) });
const NOTE = 'Unicode characters, not formatting: the look survives pasting. Screen readers may not read them well.';
const styled = (id: string, name: string, styles: Style[], help: HelpDoc, keywords?: string[]) => ({
  id, name, keywords, inputs: src, description: NOTE, help,
  options: styles.length > 1 ? [pick('style', 'Style', styles)] : undefined,
  run: (ctx: { input: Record<string, string>; opt: Record<string, any> }) => ({ kind: 'code' as const, value: stylize(text(ctx as any), (ctx.opt.style as Style) ?? styles[0]) }),
});

export default defineTool({
  id: 'fancy-text', name: 'Fancy Text', category: 'text', icon: 'Sparkles',
  description: 'Write in bold, italic, cursive, bubble and other Unicode letter styles, or turn styled text back to plain.',
  keywords: ['unicode', 'font', 'style'],
  modes: [
    { id: 'fancy-text-generator', name: 'All styles', inputs: src, description: 'Every style at once. Hover a row to copy it.',
      help: {
        summary: 'Shows your text in 24 letter styles at once, such as bold, italic, cursive, bubble and upside down. Hover a row to copy that version and paste it where ordinary formatting is not available.',
        notes: [
          'These are separate Unicode characters, not formatting, so the look survives when pasted into a social profile, a post or a chat that has no bold or italic button.',
          'Screen readers may skip the styled letters or read them one at a time, and search does not find them. Avoid them for important information.',
          'Only the English letters A to Z are changed. Accented letters, other alphabets and punctuation stay as they are. Digits change only in the styles that have their own digits.',
          'A device without a font for a style shows empty boxes instead. Check how the text looks where you post it.',
        ] },
      run: (ctx) => { const s = text(ctx); return { kind: 'kv', rows: Object.values(STYLES).map((st): KvRow => ({ label: st.name, value: st.fn(s) })) }; } },
    styled('bold-text-generator', 'Bold', ['sansBold', 'bold', 'sansBoldItalic', 'boldItalic'], {
      summary: 'Writes your text in bold letters that stay bold when pasted into places with no formatting, such as a social media profile or post.',
      example: { input: 'Hello World 123', output: '\u{1D5DB}\u{1D5F2}\u{1D5F9}\u{1D5F9}\u{1D5FC} \u{1D5EA}\u{1D5FC}\u{1D5FF}\u{1D5F9}\u{1D5F1} \u{1D7ED}\u{1D7EE}\u{1D7EF}' },
      notes: [
        'These are separate Unicode characters, not formatting, so the look survives when pasted into a social profile, a post or a chat that has no bold or italic button.',
        'Only the English letters A to Z are changed. Accented letters, other alphabets and punctuation stay as they are.',
        'Digits become bold in the two plain bold styles. The bold italic styles leave digits unchanged.',
        'Screen readers may skip the styled letters or read them one at a time, and search does not find them. Avoid them for important information.',
      ] }),
    styled('italic-text-generator', 'Italic', ['sansItalic', 'italic', 'sansBoldItalic', 'boldItalic'], {
      summary: 'Writes your text in slanted letters that stay italic when pasted into places with no formatting, such as a social media profile or post.',
      example: { input: 'Hello', output: '\u{1D60F}\u{1D626}\u{1D62D}\u{1D62D}\u{1D630}' },
      notes: [
        'These are separate Unicode characters, not formatting, so the look survives when pasted into a social profile, a post or a chat that has no bold or italic button.',
        'Only the English letters A to Z are changed. Accented letters, other alphabets and punctuation stay as they are. Digits are unchanged, because Unicode has no italic digits.',
        'Screen readers may skip the styled letters or read them one at a time, and search does not find them. Avoid them for important information.',
      ] }),
    styled('cursive-text-generator', 'Cursive', ['script', 'boldScript'], {
      summary: 'Writes your text in flowing, handwriting-style letters that can be pasted anywhere text is accepted.',
      example: { input: 'Hello', output: '\u210B\u212F\u{1D4C1}\u{1D4C1}\u2134' },
      notes: [
        'These are separate Unicode characters, not formatting, so the look survives when pasted into a social profile, a post or a chat that has no bold or italic button.',
        'Only the English letters A to Z are changed. Accented letters, other alphabets and punctuation stay as they are. Digits are unchanged.',
        'The letters do not join up as real handwriting does, and they are hard to read in long passages.',
        'Screen readers may skip the styled letters or read them one at a time, and search does not find them. Avoid them for important information.',
      ] }, ['script', 'handwriting']),
    styled('bubble-text', 'Bubble', ['circled', 'circledDark', 'squared', 'squaredDark'], {
      summary: 'Puts each letter inside a circle or a square. Use it for headings and short labels in posts and profiles.',
      example: { input: 'Hello 10', output: '\u24BD\u24D4\u24DB\u24DB\u24DE \u2460\u24EA' },
      notes: [
        'Only the plain Bubble style has lower-case letters. The filled and squared styles turn everything into capitals.',
        'Digits are circled in the two Bubble styles and left as they are in the two Squared styles.',
        'Some apps draw a few of the filled squared letters (A, B, O and P) as coloured emoji.',
        'Only the English letters A to Z are changed. Accented letters, other alphabets and punctuation stay as they are.',
        'Screen readers may skip the styled letters or read them one at a time, and search does not find them. Avoid them for important information.',
      ] }, ['circled letters']),
    styled('small-caps-text', 'Small caps', ['smallCaps'], {
      summary: 'Replaces lower-case letters with small capital letters, the height of a lower-case letter. Capitals and digits stay as typed.',
      example: { input: 'Hello World 123', output: 'H\u1D07\u029F\u029F\u1D0F W\u1D0F\u0280\u029F\u1D05 123' },
      notes: [
        'Unicode has no small capital for x, so it stays an ordinary x, and q uses a look-alike letter.',
        'Turning the text back to plain gives lower-case letters.',
        'These are separate Unicode characters, not formatting, so the look survives when pasted into a social profile, a post or a chat that has no bold or italic button.',
        'Screen readers may skip the styled letters or read them one at a time, and search does not find them. Avoid them for important information.',
      ] }),
    styled('strikethrough-text', 'Strikethrough', ['strike', 'slash', 'underline', 'doubleUnderline'], {
      summary: 'Draws a line through or under your text so it looks crossed out or underlined, even where no formatting is available.',
      example: { input: 'Hello', output: 'H\u0336e\u0336l\u0336l\u0336o\u0336' },
      notes: [
        'The letters stay the same. An invisible "combining" mark is added after every character, spaces included, and draws the line.',
        'The result has twice as many characters as the original, which matters where there is a length limit.',
        'How even the line looks depends on the font. In some apps it is broken or sits off-centre.',
        'Works with any alphabet. Use "Back to plain text" to remove the marks.',
      ] }, ['cross out', 'underline']),
    styled('upside-down-text', 'Upside down', ['upsideDown'], {
      summary: 'Turns text upside down so it reads correctly when the screen is rotated half a turn. Each line is written backwards using look-alike characters for the rotated letters.',
      example: { input: 'Hello World 123', output: '\u0190\u1105\u0196 pl\u0279oM oll\u01DDH' },
      notes: [
        'There are no real upside-down letters in Unicode. Look-alikes from other alphabets are used, so some letters are closer matches than others.',
        'English letters, digits and common punctuation are flipped. Anything else is kept as it is, in its reversed position.',
        'Each line is flipped separately, so the lines stay in the same order from top to bottom.',
        'Screen readers may skip the styled letters or read them one at a time, and search does not find them. Avoid them for important information.',
      ] }, ['flip']),
    { id: 'fancy-to-plain-text', name: 'Back to plain text', keywords: ['remove formatting', 'normalise unicode'],
      inputs: [{ id: 'src', kind: 'code', label: 'Styled text', sample: `${stylize('Hello World', 'boldScript')} ${stylize('in bubbles', 'circled')} ${stylize('and struck out', 'strike')}` }],
      help: {
        summary: 'Turns styled text, such as bold, cursive, bubble or upside-down letters, back into ordinary letters and digits. Use it to make text copied from a social profile searchable, readable by a screen reader or safe to paste into a form.',
        example: { input: '\u{1D4D7}\u{1D4EE}\u{1D4F5}\u{1D4F5}\u{1D4F8} \u{1D4E6}\u{1D4F8}\u{1D4FB}\u{1D4F5}\u{1D4ED} \u24D8\u24DD \u24D1\u24E4\u24D1\u24D1\u24DB\u24D4\u24E2', output: 'Hello World in bubbles' },
        notes: [
          'Strikethrough, slash and underline marks are removed.',
          'Styles that have only capitals (filled bubbles, squared) come back as capitals, and small caps come back as lower case. The original capitalisation cannot be recovered.',
          'Upside-down text is recognised when at least one in ten of its letters is a flipped look-alike. Short or mixed text can be missed; choose "Flip back" to force it.',
          'With "Flip back" every line is reversed, so use it only on text that really is upside down.',
          'Accents, emoji and other alphabets are left alone.',
        ] },
      options: [{ id: 'flipped', label: 'Upside-down text', kind: 'select', default: 'auto', help: 'Detect decides from the text. Flip back always reverses and un-flips it. Leave never does.', choices: [{ value: 'auto', label: 'Detect' }, { value: 'yes', label: 'Flip back' }, { value: 'no', label: 'Leave' }] }],
      run: (ctx) => ({ kind: 'code', value: toPlain(text(ctx), ctx.opt.flipped) }) },
  ],
});
