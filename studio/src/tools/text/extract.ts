import { defineTool, type Mode, type OptionSpec, type Output } from '~/core/types';
import { fmt, text } from '~/tools/_shared/files';
import { isPhone, PATTERNS } from './clean';

const SAMPLE = `Thanks @maya_dev and @sam.lee for the #launch notes! #v2 #2024goals
Write to hello@example.com, Sales <sales@shop.example.co.uk> or call +44 20 7946 0958 / (415) 555-0132.
Docs: https://example.com/docs/start?ref=mail, mirror at www.example.org.
Order 1,204 units at 19.99 each, minus 5% is -1203.5 total. See [the guide](https://example.com/guide "Guide") and ![logo](img/logo.png).
[changelog]: https://example.com/changelog`;
const src = [{ id: 'src', kind: 'code' as const, label: 'Text', sample: SAMPLE }];

export const extractEmails = (s: string) => s.match(PATTERNS.email) ?? [];
export const extractUrls = (s: string) => s.match(PATTERNS.url) ?? [];
export const extractPhones = (s: string) => (s.replace(PATTERNS.url, ' ').match(PATTERNS.phone) ?? []).map((m) => m.trim()).filter(isPhone);
export const extractHashtags = (s: string) => (s.match(/(?<![\p{L}\p{N}_&/])#[\p{L}\p{N}_]+/gu) ?? []).filter((t) => /[\p{L}_]/u.test(t));
export const extractMentions = (s: string) => s.match(/(?<![\p{L}\p{N}_@.+-])@[A-Za-z0-9_](?:[A-Za-z0-9_.-]*[A-Za-z0-9_])?/gu) ?? [];
export function extractNumbers(s: string, o: { integers?: boolean; thousands?: boolean; negative?: boolean } = {}): string[] {
  const neg = o.negative === false ? '' : '(?:(?<![\\p{L}\\p{N}])-)?';
  const int = o.thousands === false ? '\\d+' : '(?:\\d{1,3}(?:,\\d{3})+(?!\\d)|\\d+)';
  // Always read the whole number, decimals and exponent included, so "Whole numbers only" can skip
  // a decimal as one unit instead of listing the digits on each side of its point.
  const re = new RegExp(`${neg}${int}(?:\\.\\d+)?(?:[eE][+-]?\\d+)?`, 'gu');
  const found = s.match(re) ?? [];
  return o.integers ? found.filter((f) => Number.isInteger(Number(f.replace(/,/g, '')))) : found;
}

export interface MdLink { kind: 'link' | 'image' | 'autolink'; text: string; url: string; title: string }
export async function extractMarkdownLinks(md: string): Promise<MdLink[]> {
  const { marked } = await import('marked');
  const out: MdLink[] = [];
  marked.walkTokens(marked.lexer(md), (t: any) => {
    if (t.type === 'link') out.push({ kind: t.raw?.startsWith('[') ? 'link' : 'autolink', text: t.text ?? '', url: t.href ?? '', title: t.title ?? '' });
    else if (t.type === 'image') out.push({ kind: 'image', text: t.text ?? '', url: t.href ?? '', title: t.title ?? '' });
  });
  return out;
}

const listOptions: OptionSpec[] = [
  { id: 'unique', label: 'Remove duplicates', kind: 'toggle', default: true },
  { id: 'sort', label: 'Sort the list', kind: 'toggle' },
  { id: 'sep', label: 'Separate with', help: 'What goes between the items in the list.', kind: 'select', default: 'line', choices: [{ value: 'line', label: 'New line' }, { value: 'comma', label: 'Comma' }, { value: 'semi', label: 'Semicolon' }] },
];
export function listOutput(found: string[], opt: Record<string, any>, noun: string, ci = false): Output {
  const counts = new Map<string, { value: string; n: number }>();
  for (const f of found) { const k = ci ? f.toLowerCase() : f; const c = counts.get(k); if (c) c.n++; else counts.set(k, { value: f, n: 1 }); }
  let list = opt.unique ? [...counts.values()].map((c) => c.value) : [...found];
  if (opt.sort) list.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  const sep = opt.sep === 'comma' ? ', ' : opt.sep === 'semi' ? '; ' : '\n';
  return { kind: 'multi', parts: [
    { title: `${fmt(list.length)} ${noun}`, output: { kind: 'code', value: list.join(sep) } },
    { title: 'Counts', output: { kind: 'table', columns: ['Value', 'Times found'], filename: `${noun.replace(/\s+/g, '-')}.csv`,
      rows: [...counts.values()].sort((a, b) => b.n - a.n).map((c) => [c.value, c.n]) } },
  ] };
}
const lister = (id: string, name: string, noun: string, fn: (s: string) => string[], extra: Partial<Mode> = {}, ci = false): Mode => ({
  id, name, inputs: src, options: listOptions, ...extra, run: (ctx) => listOutput(fn(text(ctx)), ctx.opt, noun, ci) });

export default defineTool({
  id: 'text-extractors', name: 'Extract from Text', category: 'text', icon: 'Pickaxe',
  description: 'Pull email addresses, links, phone numbers, numbers, hashtags and mentions out of any text.',
  keywords: ['extract', 'find', 'scrape'],
  modes: [
    lister('extract-emails', 'Email addresses', 'email addresses', extractEmails, { help: {
      summary: 'Finds every email address in a block of text and lists them, one per line. Use it to collect addresses from a pasted email thread, a web page or a log.',
      example: { input: 'Write to Ada <ada@example.com> or sales@shop.example.co.uk.', output: 'ada@example.com\nsales@shop.example.co.uk' },
      notes: [
        'Addresses that differ only in capital letters count as one when "Remove duplicates" is on. The first spelling found is kept.',
        'Only the address is taken, not a name written beside it.',
        'An address is matched by its shape. The tool does not check that the mailbox exists.',
        'The Counts tab shows how many times each value was found, and can be downloaded as CSV (a spreadsheet file).',
      ] } }, true),
    lister('extract-urls', 'Links', 'links', extractUrls, { keywords: ['url', 'http'], help: {
      summary: 'Finds every web address (URL) in a block of text and lists them. Use it to pull the links out of an article, an email or a chat export.',
      example: { input: 'Docs: https://example.com/docs?id=7, mirror at www.example.org.', output: 'https://example.com/docs?id=7\nwww.example.org' },
      notes: [
        'A link must start with http://, https://, ftp:// or www. A bare name such as example.com is not picked up.',
        'Punctuation at the very end of a link (full stop, comma, closing bracket) is left off, so an address that really ends in one of those loses it.',
        'Links are compared exactly, so http://Example.com and http://example.com are listed separately.',
        'The Counts tab shows how many times each value was found, and can be downloaded as CSV (a spreadsheet file).',
      ] } }),
    lister('extract-phone-numbers', 'Phone numbers', 'phone numbers', extractPhones, { description: 'Finds numbers with 7 to 15 digits written in common phone formats.', help: {
      summary: 'Finds phone numbers written in common formats: with a country code, an area code in brackets, and spaces, dots or hyphens between the groups. Use it to collect contact numbers from pasted text.',
      example: { input: 'Call +44 20 7946 0958 or (415) 555-0132 by 2024-05-01.', output: '+44 20 7946 0958\n(415) 555-0132' },
      notes: [
        'A match needs 7 to 15 digits in total. Dates written as 2024-05-01 are skipped, and digits inside links are ignored.',
        'This is a pattern match, not a check against real numbering plans. Other long numbers written in groups, such as order or card numbers, can be listed too, and unusual formats can be missed.',
        'Numbers are listed as written. The same number in two formats appears twice.',
      ] } }),
    { id: 'extract-numbers', name: 'Numbers', inputs: src,
      help: {
        summary: 'Lists every number in the text and adds them up. Use it to total the figures in a message or to pull values out of a report.',
        example: { input: 'Order 1,204 units at 19.99 each, minus 5% is -1203.5 total.', output: '1,204\n19.99\n5\n-1203.5', note: 'The Totals tab shows count 4, sum 25.49, smallest -1,203.5 and largest 1,204.' },
        notes: [
          'A full stop is read as the decimal point and a comma as a thousands separator. Numbers written the other way round (1.204,50) are split into pieces.',
          'Scientific notation such as 1.5e3 is read as one number.',
          '"Whole numbers only" lists a number only when it has no fractional part. A decimal such as 19.99 or -1203.5 is skipped as a whole; its digits are not listed as separate numbers.',
          'A minus sign counts only when it is not attached to a letter or digit before it, so the 5 in "item-5" stays positive.',
          'Digits inside words, dates and phone numbers are listed as numbers too.',
          '"Remove duplicates" and "Sort the list" change the list only. The totals always use every number found.',
        ] },
      options: [
        { id: 'integers', label: 'Whole numbers only', kind: 'toggle', help: 'Lists only numbers with no fractional part, such as 42, -7 and 1,204. A decimal such as 19.99 is skipped entirely, and so is left out of the totals.' },
        { id: 'thousands', label: 'Read 1,204 as one number', kind: 'toggle', default: true, help: 'Treats a comma followed by exactly three digits as a thousands separator. Turn it off for comma-separated lists such as 100,200,300.' },
        { id: 'negative', label: 'Keep minus signs', kind: 'toggle', default: true },
        ...listOptions.map((o) => (o.id === 'unique' ? { ...o, default: false } as OptionSpec : o)),
      ],
      run: (ctx) => {
        const found = extractNumbers(text(ctx), ctx.opt);
        const values = found.map((f) => parseFloat(f.replace(/,/g, ''))).filter((n) => isFinite(n));
        const base = listOutput(found, ctx.opt, 'numbers') as Extract<Output, { kind: 'multi' }>;
        const sum = values.reduce((a, b) => a + b, 0);
        base.parts.push({ title: 'Totals', output: { kind: 'kv', rows: [
          { label: 'Count', value: fmt(values.length) }, { label: 'Sum', value: fmt(sum, 6) }, { label: 'Average', value: values.length ? fmt(sum / values.length, 6) : '-' },
          { label: 'Smallest', value: values.length ? fmt(Math.min(...values), 6) : '-' }, { label: 'Largest', value: values.length ? fmt(Math.max(...values), 6) : '-' }] } });
        return base;
      } },
    lister('extract-hashtags', 'Hashtags', 'hashtags', extractHashtags, { help: {
      summary: 'Lists the hashtags in a piece of text. A hashtag is a # sign followed by letters, digits or underscores, as used on social networks.',
      example: { input: 'Notes from the #launch! #v2 #2024 and issue #15', output: '#launch\n#v2', note: 'Tags made only of digits, such as #2024 and #15, are left out.' },
      notes: [
        'Letters from any alphabet are accepted. A tag ends at the first space, hyphen or other punctuation mark.',
        'Tags that differ only in capital letters count as one when "Remove duplicates" is on.',
        'A # that directly follows a letter, digit, & or / is ignored, which skips most links and HTML codes.',
      ] } }, true),
    lister('extract-mentions', 'Mentions', 'mentions', (s) => extractMentions(s.replace(PATTERNS.email, ' ')), { keywords: ['@', 'handles', 'usernames'], help: {
      summary: 'Lists the @mentions in a piece of text: an @ sign followed by a user name, as used on social networks and chat apps.',
      example: { input: 'Thanks @maya_dev and @sam.lee! Mail hello@example.com.', output: '@maya_dev\n@sam.lee', note: 'The email address is not mistaken for a mention.' },
      notes: [
        'User names may contain English letters, digits, underscores, dots and hyphens. A dot or hyphen at the end is left off.',
        'Names in other alphabets are not matched.',
        'Mentions that differ only in capital letters count as one when "Remove duplicates" is on.',
      ] } }, true),
    { id: 'markdown-link-extractor', name: 'Markdown links', inputs: [{ id: 'src', kind: 'code', language: 'markdown', label: 'Markdown', sample: SAMPLE }],
      description: 'Lists every link and image in a Markdown document, including reference-style links.',
      help: {
        summary: 'Reads a Markdown document and lists every link and picture in it with its text, address and title. Markdown is a plain-text way of writing formatted documents, common for README files and notes. Use this to check or collect the links in a document.',
        example: { input: 'See [the guide](https://example.com/guide "Guide") and ![logo](img/logo.png).', output: 'link   the guide  https://example.com/guide  Guide\nimage  logo       img/logo.png' },
        notes: [
          'The Type column says "link" for [text](address) and reference-style links, "image" for pictures, and "autolink" for a bare address such as https://example.com or one written in angle brackets.',
          'Links inside code blocks are not listed, because Markdown does not treat them as links.',
          'The Addresses tab holds the addresses alone, one per line.',
        ] },
      options: [
        { id: 'images', label: 'Include images', kind: 'toggle', default: true },
        { id: 'unique', label: 'Remove duplicate addresses', kind: 'toggle', help: 'Keeps only the first link or picture for each address.' },
      ],
      run: async (ctx) => {
        let links = await extractMarkdownLinks(text(ctx));
        if (!ctx.opt.images) links = links.filter((l) => l.kind !== 'image');
        if (ctx.opt.unique) { const seen = new Set<string>(); links = links.filter((l) => !seen.has(l.url) && seen.add(l.url)); }
        return { kind: 'multi', parts: [
          { title: `${fmt(links.length)} links`, output: { kind: 'table', columns: ['Type', 'Text', 'Address', 'Title'], filename: 'markdown-links.csv', rows: links.map((l) => [l.kind, l.text, l.url, l.title]) } },
          { title: 'Addresses', output: { kind: 'code', value: links.map((l) => l.url).join('\n') } },
        ] };
      } },
  ],
});
