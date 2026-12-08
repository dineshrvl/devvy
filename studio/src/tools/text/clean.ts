import { defineTool } from '~/core/types';
import { fmt, text } from '~/tools/_shared/files';
import { withoutPage } from '~/platform/page';
import { htmlDecode } from '~/tools/developer/encoders';

const SAMPLE = `<p>Hello   "world" &amp; welcome -- it's a  <b>test</b>...</p>

Contact Ada at ada.lovelace@example.com or +1 (415) 555-0132.
Card on file: 4111 1111 1111 1111, server 192.168.10.24.
See https://example.com/docs?id=7 for more.`;
const src = [{ id: 'src', kind: 'code' as const, label: 'Text', sample: SAMPLE }];

export const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function toCurly(s: string, o: { dashes?: boolean; ellipsis?: boolean } = {}): string {
  let r = s
    .replace(/(^|[\s([{<—–-])"/g, '$1“').replace(/"/g, '”')
    .replace(/(\d)'(\d\d)?s\b/g, '$1’$2s')
    .replace(/(^|[\s([{<—–“-])'(?=\S)/g, '$1‘').replace(/'/g, '’')
    .replace(/‘(\d\ds?\b|em\b|tis\b|twas\b|til\b|cause\b|n’)/gi, '’$1');
  if (o.dashes) r = r.replace(/---/g, '—').replace(/--/g, '—');
  if (o.ellipsis) r = r.replace(/\.{3}/g, '…');
  return r;
}
export function toStraight(s: string, o: { dashes?: boolean; ellipsis?: boolean } = {}): string {
  let r = s.replace(/[‘’‚‛′]/g, "'").replace(/[“”„‟″«»]/g, '"');
  if (o.dashes) r = r.replace(/—/g, '--').replace(/–/g, '-');
  if (o.ellipsis) r = r.replace(/…/g, '...');
  return r;
}

const BLOCK = 'address,article,aside,blockquote,dd,div,dl,dt,fieldset,figcaption,figure,footer,form,h1,h2,h3,h4,h5,h6,header,hr,li,main,nav,ol,p,pre,section,table,tr,ul';
/** Plain text from HTML: tags removed, entities decoded, scripts and styles dropped. */
export function stripHtml(html: string, keepBreaks = true): string {
  const t = (withoutPage() ? stripHtmlWithoutPage(html) : stripHtmlWithPage(html)).replace(/\u00A0/g, ' ');
  return keepBreaks
    ? t.split('\n').map((l) => l.replace(/[ \t]+$/g, '').replace(/^[ \t]+/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim()
    : t.replace(/\s+/g, ' ').trim();
}

function stripHtmlWithPage(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,noscript,template,head').forEach((n) => n.remove());
  doc.querySelectorAll('br').forEach((n) => n.replaceWith(doc.createTextNode('\n')));
  doc.querySelectorAll('td,th').forEach((n) => n.append(doc.createTextNode('\t')));
  doc.querySelectorAll(BLOCK).forEach((n) => { n.before(doc.createTextNode('\n')); n.after(doc.createTextNode('\n')); });
  return doc.body?.textContent ?? '';
}
/**
 * The same without a page (scheduled and command-line runs): the result is plain text, never
 * rendered, so removing tags by pattern is safe here.
 */
function stripHtmlWithoutPage(html: string): string {
  const block = BLOCK.split(',').join('|');
  return htmlDecode(html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|template|head)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<br\b[^>]*>/gi, '\n')
    .replace(/<\/(td|th)\s*>/gi, '\t$&')
    .replace(new RegExp(`</?(${block})\\b[^>]*>`, 'gi'), '\n')
    .replace(/<[^>]*>/g, ''));
}

export interface CleanOptions {
  html?: boolean; invisible?: boolean; quotes?: boolean; nfkc?: boolean; accents?: boolean; emoji?: boolean; urls?: boolean;
  spaces?: boolean; trim?: boolean; emptyLines?: boolean; lineBreaks?: boolean;
}
export function cleanText(input: string, o: CleanOptions): string {
  let s = input.replace(/\r\n?/g, '\n');
  if (o.html) s = stripHtml(s);
  if (o.invisible) s = s.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF\u00AD]/g, '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ');
  if (o.nfkc) s = s.normalize('NFKC');
  if (o.quotes) s = toStraight(s, { dashes: true, ellipsis: true });
  if (o.accents) s = s.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC');
  if (o.emoji) s = s.replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\uFE0F\u200D\u20E3]/gu, '');
  if (o.urls) s = s.replace(/\b(?:https?:\/\/|www\.)[^\s<>"')]+/gi, '');
  if (o.lineBreaks) s = s.replace(/([^\n])\n(?!\n)/g, '$1 ');
  if (o.spaces) s = s.replace(/[ \t]{2,}/g, ' ');
  if (o.trim) s = s.split('\n').map((l) => l.trim()).join('\n');
  if (o.emptyLines) s = s.split('\n').filter((l) => l.trim()).join('\n');
  return o.trim ? s.trim() : s;
}

export interface ReplaceOptions { regex?: boolean; caseSensitive?: boolean; wholeWord?: boolean; escapes?: boolean }
export function buildFinder(find: string, o: ReplaceOptions): RegExp {
  let pattern = o.regex ? find : escapeRegExp(find);
  if (o.wholeWord) pattern = `(?<![\\p{L}\\p{N}_])(?:${pattern})(?![\\p{L}\\p{N}_])`;
  try { return new RegExp(pattern, `gmu${o.caseSensitive ? '' : 'i'}`); }
  catch (e) { throw new Error(`The search pattern is not a valid regular expression: ${(e as Error).message.replace(/^Invalid regular expression: /, '')}`); }
}
const unescape = (s: string) => s.replace(/\\(n|t|r|\\)/g, (_, c) => ({ n: '\n', t: '\t', r: '\r', '\\': '\\' } as Record<string, string>)[c]);
export function findReplace(input: string, find: string, replacement: string, o: ReplaceOptions = {}): { value: string; count: number } {
  const re = buildFinder(find, o);
  const count = [...input.matchAll(re)].filter((m) => m[0] !== '' || o.regex).length;
  let rep = o.escapes ? unescape(replacement) : replacement;
  if (!o.regex) rep = rep.replace(/\$/g, '$$$$');
  return { value: input.replace(re, rep), count };
}

export function luhn(digits: string): boolean {
  let sum = 0, alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (alt) { d *= 2; if (d > 9) d -= 9; }
    sum += d; alt = !alt;
  }
  return digits.length >= 12 && sum % 10 === 0;
}

export const PATTERNS = {
  email: /[A-Za-z0-9][A-Za-z0-9._%+-]*@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,}/g,
  url: /\b(?:(?:https?|ftp):\/\/|www\.)[^\s<>"'`]*[^\s<>"'`.,;:!?)\]}]/gi,
  card: /\b\d(?:[ -]?\d){11,18}\b/g,
  phone: /(?<![\w.])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{1,4}\)[\s.-]?)?\d{2,5}(?:[\s.-]\d{2,5}){1,4}(?!\w)|(?<![\w.])\+?\d{8,15}(?!\w)/g,
  ip: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g,
};
const digitCount = (s: string) => s.replace(/\D/g, '').length;
export const isPhone = (m: string) => { const n = digitCount(m); return n >= 7 && n <= 15 && !/^\d{4}-\d{2}-\d{2}$/.test(m.trim()); };

export interface RedactOptions { emails?: boolean; phones?: boolean; cards?: boolean; ips?: boolean; urls?: boolean; custom?: string; style?: 'label' | 'block' | 'text'; replacement?: string }
export function redact(input: string, o: RedactOptions): { value: string; counts: Record<string, number> } {
  const counts: Record<string, number> = {};
  const mask = (label: string, m: string) => {
    counts[label] = (counts[label] ?? 0) + 1;
    return o.style === 'block' ? m.replace(/\S/g, '█') : o.style === 'text' ? (o.replacement ?? '') : `[${label.toUpperCase()}]`;
  };
  let s = input;
  // Order matters: URLs and emails first so their digits are not taken for phone numbers.
  if (o.urls) s = s.replace(PATTERNS.url, (m) => mask('url', m));
  if (o.emails) s = s.replace(PATTERNS.email, (m) => mask('email', m));
  if (o.cards) s = s.replace(PATTERNS.card, (m) => (luhn(m.replace(/\D/g, '')) ? mask('card', m) : m));
  if (o.ips) s = s.replace(PATTERNS.ip, (m) => mask('ip', m));
  if (o.phones) s = s.replace(PATTERNS.phone, (m) => (isPhone(m) && !/[\[█]/.test(m) ? mask('phone', m) : m));
  for (const line of (o.custom ?? '').split('\n').map((l) => l.trim()).filter(Boolean)) {
    const asRegex = line.match(/^\/(.+)\/([a-z]*)$/);
    let re: RegExp;
    try { re = asRegex ? new RegExp(asRegex[1], [...new Set(`${asRegex[2]}g`)].join('')) : new RegExp(escapeRegExp(line), 'gi'); }
    catch (e) { throw new Error(`Custom pattern ${line} is not valid: ${(e as Error).message}`); }
    s = s.replace(re, (m) => (m ? mask('custom', m) : m));
  }
  return { value: s, counts };
}

export default defineTool({
  id: 'clean-replace', name: 'Clean and Replace', category: 'text', icon: 'Eraser',
  description: 'Clean up messy text, find and replace, fix quotes, strip HTML and redact private details.',
  modes: [
    { id: 'text-cleaner', name: 'Clean text', inputs: src, keywords: ['tidy', 'normalise', 'sanitize'],
      help: {
        summary: 'Cleans up text copied from a web page, PDF, email or chat: removes HTML tags, hidden characters and stray spaces, with optional extra steps. Turn on only the steps you need.',
        example: { input: '<p>Hello   "world" &amp; welcome</p>', output: 'Hello "world" & welcome' },
        notes: [
          'Leave "Remove HTML tags" off for text that is not HTML but contains < and > signs, such as code or maths. Anything that looks like a tag is deleted.',
          'Invisible characters are a common cause of text that looks right but fails in a search, a password field or a program. Removing them also splits emoji that are built from several joined parts.',
          '"Remove accents" turns é into e and ü into u. Letters that are not a base letter plus an accent, such as ø or ß, are kept.',
          '"Join wrapped lines" turns every single line break into a space, including those in lists and addresses. Only empty lines between paragraphs are kept.',
          '"Remove links" deletes addresses that start with http://, https:// or www.',
        ] },
      options: [
        { id: 'html', label: 'Remove HTML tags', kind: 'toggle', default: true },
        { id: 'invisible', label: 'Remove invisible characters', kind: 'toggle', default: true, help: 'Zero-width characters, control codes and non-breaking spaces.' },
        { id: 'spaces', label: 'Collapse repeated spaces', kind: 'toggle', default: true },
        { id: 'trim', label: 'Trim each line', kind: 'toggle', default: true },
        { id: 'emptyLines', label: 'Remove empty lines', kind: 'toggle' },
        { id: 'lineBreaks', label: 'Join wrapped lines', kind: 'toggle', help: 'Single line breaks become spaces. Paragraph breaks stay.' },
        { id: 'quotes', label: 'Straighten quotes and dashes', kind: 'toggle', help: 'Curly quotes become \' and ", long dashes become hyphens and the single ellipsis character becomes three full stops.' },
        { id: 'nfkc', label: 'Normalise Unicode (NFKC)', kind: 'toggle', help: 'Turns look-alike and styled characters into their plain form.' },
        { id: 'accents', label: 'Remove accents', kind: 'toggle' },
        { id: 'emoji', label: 'Remove emoji', kind: 'toggle' },
        { id: 'urls', label: 'Remove links', kind: 'toggle' },
      ],
      run: (ctx) => ({ kind: 'code', value: cleanText(text(ctx), ctx.opt) }) },
    { id: 'find-replace', name: 'Find and replace', inputs: src, keywords: ['regex', 'substitute', 'search'],
      help: {
        summary: 'Replaces every occurrence of a word, phrase or pattern in a text with something else, and reports how many were changed. Leave the replacement empty to delete the matches.',
        steps: [
          'Paste the text.',
          'Type what to look for in Find and the new text in Replace with.',
          'Check the count in the Result tab title, then copy the result.',
        ],
        example: { input: 'Hello world. Hello World.   (Find: world, Replace with: there)', output: 'Hello there. Hello there.', note: 'Capital letters are ignored unless "Match case" is on.' },
        notes: [
          'All matches are replaced at once. There is no step-by-step confirmation.',
          'A regular expression is a pattern language for text. For example, with it turned on, Find (\\d+)-(\\d+)-(\\d+) and Replace with $3/$2/$1 turns 2024-05-01 into 01/05/2024.',
          'In regular expression mode ^ and $ match the start and end of each line, and a $ in the replacement has a special meaning. Write $$ for a real dollar sign.',
          'With "Regular expression" off, the Find text is matched exactly as typed. It cannot contain a line break.',
        ] },
      options: [
        { id: 'find', label: 'Find', kind: 'text', default: 'world', placeholder: 'Text or pattern' },
        { id: 'replace', label: 'Replace with', kind: 'text', default: 'there', placeholder: 'Leave empty to delete matches' },
        { id: 'regex', label: 'Regular expression', kind: 'toggle', help: 'Use $1, $2 or $<name> in the replacement for captured groups.' },
        { id: 'cs', label: 'Match case', kind: 'toggle' },
        { id: 'word', label: 'Whole words only', kind: 'toggle', help: 'Skips matches inside a longer word, so "cat" does not match in "category".' },
        { id: 'escapes', label: 'Read \\n and \\t in the replacement', kind: 'toggle', default: true, help: 'Typing \\n in "Replace with" inserts a line break and \\t a tab. Turn it off to insert those characters as typed.' },
      ],
      run: (ctx) => {
        const s = text(ctx), o = ctx.opt;
        if (!o.find) return { kind: 'code', value: s };
        const r = findReplace(s, String(o.find), String(o.replace ?? ''), { regex: o.regex, caseSensitive: o.cs, wholeWord: o.word, escapes: o.escapes });
        return { kind: 'multi', parts: [
          { title: `Result (${fmt(r.count)} replaced)`, output: { kind: 'code', value: r.value } },
          { title: 'Summary', output: { kind: 'kv', hero: true, rows: [{ label: 'Replacements', value: fmt(r.count) }, { label: 'Length before', value: `${fmt(s.length)} characters` }, { label: 'Length after', value: `${fmt(r.value.length)} characters` }] } },
        ] };
      } },
    { id: 'smart-quotes', name: 'Smart quotes', inputs: src, keywords: ['curly quotes', 'typographic', 'straight quotes'],
      help: {
        summary: 'Switches between straight quotes, as typed on a keyboard, and curly "typographic" quotes, as used in print. Go curly for text to be published; go straight for code, data files and systems that reject special characters.',
        example: { input: "\"It's a test\" -- he said...", output: '\u201CIt\u2019s a test\u201D \u2014 he said\u2026' },
        notes: [
          'Opening and closing quotes are chosen from the spaces and brackets around them. Unusual cases can come out wrong, so check quotes inside quotes and measurements such as 5\' 10".',
          'Leading apostrophes in years and a few short forms (\'90s, \'em, \'tis, \'til, \'cause, rock \'n\' roll) are handled. Others may get an opening quote instead.',
          'Going straight also converts low and angled quotes («», „“) and prime marks.',
          'With dashes on, going curly turns -- and --- into an em dash. Going straight turns an em dash into -- and an en dash into a single hyphen.',
          'Do not use the curly direction on code, HTML or JSON. It breaks the quotes those formats rely on.',
        ] },
      options: [
        { id: 'dir', label: 'Convert to', kind: 'select', default: 'curly', choices: [{ value: 'curly', label: 'Curly' }, { value: 'straight', label: 'Straight' }] },
        { id: 'dashes', label: 'Convert dashes too', kind: 'toggle', default: true, help: 'Two hyphens become an em dash, or the reverse.' },
        { id: 'ellipsis', label: 'Convert ellipses too', kind: 'toggle', default: true },
      ],
      run: (ctx) => ({ kind: 'code', value: (ctx.opt.dir === 'straight' ? toStraight : toCurly)(text(ctx), { dashes: ctx.opt.dashes, ellipsis: ctx.opt.ellipsis }) }) },
    { id: 'strip-html-tags', name: 'Strip HTML tags', inputs: [{ id: 'src', kind: 'code', language: 'html', label: 'HTML', sample: '<article>\n  <h1>Release notes</h1>\n  <p>Version 2 is <strong>faster</strong> &amp; smaller.</p>\n  <ul><li>New editor</li><li>Dark theme</li></ul>\n  <script>track()</script>\n</article>' }],
      description: 'Removes tags, scripts and styles and decodes entities such as &amp;.',
      help: {
        summary: 'Takes the tags out of HTML and leaves the readable text. Use it to get the wording of a web page or an HTML email without the markup.',
        example: { input: '<h1>Release notes</h1>\n<p>Version 2 is <strong>faster</strong> &amp; smaller.</p>\n<script>track()</script>', output: 'Release notes\n\nVersion 2 is faster & smaller.' },
        notes: [
          'Scripts, style sheets and the page head are removed completely, not only their tags.',
          'Link addresses and picture descriptions are lost. Only the visible link text stays.',
          'Table cells are separated by tabs, so a table can be pasted into a spreadsheet.',
          'With "Keep line breaks between blocks" off, the whole text comes out as one line.',
          'To keep headings, lists and links in a readable form, use HTML to Markdown instead.',
        ] },
      options: [{ id: 'breaks', label: 'Keep line breaks between blocks', kind: 'toggle', default: true }],
      run: (ctx) => ({ kind: 'code', value: stripHtml(text(ctx), !!ctx.opt.breaks) }) },
    { id: 'text-redactor', name: 'Redact private details', inputs: src, keywords: ['mask', 'anonymise', 'pii', 'censor'],
      description: 'Checked on this device. Review the result before sharing: unusual formats can be missed.',
      help: {
        summary: 'Hides private details in a text before you share it: email addresses, phone numbers, payment card numbers, IP addresses and anything else you list. Use it on logs, support tickets and screenshots of text.',
        steps: [
          'Paste the text.',
          'Choose what to hide. Add names, account numbers or other words under "Also redact", one per line.',
          'Read the whole result before sharing it. The Summary tab counts what was hidden, not what was missed.',
        ],
        example: { input: 'Contact Ada at ada.lovelace@example.com or +1 (415) 555-0132.\nCard on file: 4111 1111 1111 1111, server 192.168.10.24.', output: 'Contact Ada at [EMAIL] or [PHONE].\nCard on file: [CARD], server [IP].', note: 'The name "Ada" is not hidden. Add it under "Also redact".' },
        notes: [
          'Matching is by pattern only. Names, postal addresses, dates of birth, national ID numbers and passwords are not recognised unless you list them.',
          'Phone numbers are found in common formats with 7 to 15 digits. Other grouped numbers of that length can be hidden as phone numbers too.',
          'Only IPv4 addresses (four numbers separated by dots) are found. IPv6 addresses are not.',
          'Words under "Also redact" are matched anywhere, ignoring capital letters, including inside longer words. For a pattern, write a regular expression between slashes, for example /ID-\\d+/.',
          '"Solid blocks" keeps the length and spacing of what was hidden, which can give away its size. A label hides the length as well.',
          'The original text is not changed or stored. Keep it safe, because redaction here cannot be undone from the result.',
        ] },
      options: [
        { id: 'emails', label: 'Email addresses', kind: 'toggle', default: true },
        { id: 'phones', label: 'Phone numbers', kind: 'toggle', default: true },
        { id: 'cards', label: 'Card numbers', kind: 'toggle', default: true, help: 'Only numbers that pass the card checksum.' },
        { id: 'ips', label: 'IP addresses', kind: 'toggle', default: true },
        { id: 'urls', label: 'Links', kind: 'toggle' },
        { id: 'custom', label: 'Also redact', kind: 'text', multiline: true, placeholder: 'One word or phrase per line.\nWrap a pattern in slashes: /ID-\\d+/' },
        { id: 'style', label: 'Replace with', kind: 'select', default: 'label', choices: [{ value: 'label', label: 'A label such as [EMAIL]' }, { value: 'block', label: 'Solid blocks' }, { value: 'text', label: 'My own text' }] },
        { id: 'replacement', label: 'My text', kind: 'text', default: '[REDACTED]', showIf: (o) => o.style === 'text' },
      ],
      run: (ctx) => {
        const r = redact(text(ctx), ctx.opt);
        const total = Object.values(r.counts).reduce((a, b) => a + b, 0);
        const names: Record<string, string> = { email: 'Email addresses', phone: 'Phone numbers', card: 'Card numbers', ip: 'IP addresses', url: 'Links', custom: 'Custom matches' };
        return { kind: 'multi', parts: [
          { title: `Redacted (${fmt(total)})`, output: { kind: 'code', value: r.value } },
          { title: 'Summary', output: { kind: 'kv', hero: true, rows: [{ label: 'Items redacted', value: fmt(total) }, ...Object.entries(r.counts).map(([k, n]) => ({ label: names[k] ?? k, value: fmt(n) }))] } },
        ] };
      } },
  ],
});
