import { defineTool, Idle, type KvRow, type OptionSpec, type ToolAlias } from '~/core/types';
import { CASES, convertCase } from '~/tools/text/case';

/** Split any identifier or phrase into words: fooBar, foo_bar, foo-bar, "Foo Bar", XMLHttpRequest, version2Beta. */
export function words(s: string): string[] {
  return s
    .replace(/['’]/g, '')
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

export const cap = (w: string) => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w);
export const lower = (w: string) => w.toLowerCase();

export const camelCase = (s: string) => words(s).map((w, i) => (i ? cap(w) : lower(w))).join('');
export const pascalCase = (s: string) => words(s).map(cap).join('');
export const snakeCase = (s: string) => words(s).map(lower).join('_');
export const kebabCase = (s: string) => words(s).map(lower).join('-');
export const constantCase = (s: string) => words(s).map((w) => w.toUpperCase()).join('_');
export const dotCase = (s: string) => words(s).map(lower).join('.');
export const pathCase = (s: string) => words(s).map(lower).join('/');

/** True for a single token that is written as an identifier (fooBar, foo_bar, foo-bar) rather than prose. */
export const isIdentifier = (line: string) => {
  const t = line.trim();
  return !!t && !/\s/.test(t) && (/[_\-./]/.test(t) || /\p{Ll}\p{Lu}/u.test(t)) && /^[\p{L}\p{N}_\-./]+$/u.test(t);
};

export function sentenceCase(s: string): string {
  return s.split('\n').map((line) => {
    const text = isIdentifier(line) ? words(line).join(' ') : line;
    return text.toLowerCase()
      .replace(/(^\s*|[.!?…]\s+)(["'(“‘]?\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
      .replace(/\bi\b(?=$|[\s,.!?;:'’])/g, 'I');
  }).join('\n');
}

export const SAMPLE = 'user profile image URL\nXMLHttpRequest\nget_user_by_id\nfont-size-large';
export const PROSE = 'the quick brown fox jumps over the lazy dog. it was a dark and stormy night! NASA launched at dawn';
export const input = (sample: string) => [{ id: 'src', kind: 'code' as const, label: 'Text', sample }];
export const lines: OptionSpec = { id: 'lines', label: 'Convert each line on its own', kind: 'toggle', default: true, help: 'On: every line is a separate name. Off: the whole text is treated as one name, so line breaks become word breaks.' };
export const perLine = (s: string, on: boolean, fn: (t: string) => string) => (on ? s.split('\n').map((l) => (l.trim() ? fn(l) : l)).join('\n') : fn(s));
export const text = (s: string | undefined) => { if (!s?.trim()) throw new Idle(); return s; };

/** The cases "Convert to" offers, in the order All cases lists them. `ident`: a name style worked out per line. */
const TO: { value: string; label: string; ident?: (s: string) => string }[] = [
  { value: 'upper', label: 'UPPERCASE' },
  { value: 'lower', label: 'lowercase' },
  { value: 'title', label: 'Title Case' },
  { value: 'sentence', label: 'Sentence case' },
  { value: 'capitalized', label: 'Every Word Capitalised' },
  { value: 'camel', label: 'camelCase', ident: camelCase },
  { value: 'pascal', label: 'PascalCase', ident: pascalCase },
  { value: 'snake', label: 'snake_case', ident: snakeCase },
  { value: 'constant', label: 'CONSTANT_CASE', ident: constantCase },
  { value: 'kebab', label: 'kebab-case', ident: kebabCase },
  { value: 'train', label: 'Train-Case' },
  { value: 'cobol', label: 'COBOL-CASE' },
  { value: 'dot', label: 'dot.case', ident: dotCase },
  { value: 'path', label: 'path/case', ident: pathCase },
  { value: 'alternating', label: 'aLtErNaTiNg' },
  { value: 'inverse', label: 'iNVERTED cASE' },
  { value: 'slug', label: 'URL slug' },
];
const IDENT = new Set(TO.filter((t) => t.ident).map((t) => t.value));
const isTo = (v: string) => (o: Record<string, any>) => o.to === v;

/** One case of the text, with the options that case takes. */
async function convertTo(to: string, s: string, opt: Record<string, any>): Promise<string> {
  const t = TO.find((x) => x.value === to);
  if (t?.ident) return perLine(s, !!opt.lines, t.ident);
  switch (to) {
    case 'upper': return s.toUpperCase();
    case 'lower': return s.toLowerCase();
    case 'sentence': return sentenceCase(s);
    case 'title': return (await import('./_caseConverterRun')).titleCase(s, { smallWords: opt.small !== false });
    case 'slug': {
      const { slugify } = await import('./_caseConverterRun');
      return perLine(s, !!opt.lines, (l) => slugify(l, { separator: opt.separator, lowercase: opt.lowercase !== false, ampersand: opt.ampersand !== false, maxLength: Number(opt.max) || 0 }));
    }
    default: return convertCase(s, to as keyof typeof CASES);
  }
}

/**
 * The old one-case modes (camelCase, snake_case, URL slug…) are aliases of All cases with "Convert to" set,
 * so their ids keep working in links, favourites, workflows and bulk (core/legacyIds.ts).
 */
const OLD: [id: string, name: string, to: string, keywords: string[]][] = [
  ['camel-case', 'camelCase', 'camel', ['lower camel']],
  ['pascal-case', 'PascalCase', 'pascal', ['upper camel', 'class name']],
  ['snake-case', 'snake_case', 'snake', ['underscore']],
  ['kebab-case', 'kebab-case', 'kebab', ['dash case', 'hyphen', 'css class']],
  ['constant-case', 'CONSTANT_CASE', 'constant', ['screaming snake', 'env var', 'upper snake']],
  ['dot-case', 'dot.case', 'dot', ['config key']],
  ['path-case', 'path/case', 'path', ['slash']],
  ['sentence-case', 'Sentence case', 'sentence', []],
  ['title-case', 'Title Case', 'title', ['headline', 'capitalize words']],
  ['lowercase', 'lowercase', 'lower', ['lower case', 'small letters']],
  ['uppercase', 'UPPERCASE', 'upper', ['upper case', 'capitals', 'all caps']],
  ['slug-generator', 'URL slug', 'slug', ['slugify', 'permalink', 'seo url']],
];
const aliases: ToolAlias[] = OLD.map(([id, name, to, keywords]) => ({ id, name, keywords, mode: 'case-converter', opt: { to } }));

export default defineTool({
  id: 'case-tools', name: 'Case Converter', category: 'developer', icon: 'CaseSensitive',
  description: 'See text in every case at once and click one to copy it, or convert it to one: camelCase, snake_case, kebab-case, Title Case, Sentence case, UPPER and lower case, or a URL slug.',
  keywords: ['case', 'case converter', 'naming', 'convert case', 'rename', 'identifier', 'variable name', 'uppercase', 'lowercase', 'title case', 'capitalise',
    'camelcase', 'pascalcase', 'snake case', 'kebab case', 'constant case', 'slug', 'slugify', 'sentence case'],
  aliases,
  modes: [{
    id: 'case-converter', name: 'All cases',
    description: 'Every case at once: click a row to copy it. Or pick one case under "Convert to" for just that one, with its own options.',
    keywords: ['camelcase', 'snake_case', 'kebab-case', 'pascalcase', 'constant_case', 'dot.case', 'path/case', 'title case', 'sentence case', 'url slug', 'slugify', 'permalink', 'upper case', 'lower case'],
    inputs: [{ id: 'src', kind: 'code', label: 'Text', sample: 'the quick brown fox. it jumps over parseHTTPResponse_v2!' }],
    options: [
      { id: 'to', label: 'Convert to', kind: 'select', default: 'all', choices: [{ value: 'all', label: 'All cases' }, ...TO.map(({ value, label }) => ({ value, label }))],
        help: 'All cases lists every case; click one to copy it. Pick one to get only that case, ready to copy, save or chain in a workflow.' },
      { ...lines, showIf: (o) => o.to === 'all' || IDENT.has(o.to) || o.to === 'slug' },
      { id: 'small', label: 'Keep small words lowercase', kind: 'toggle', default: true, showIf: isTo('title'), help: 'a, an, the, and, or, of, in, on, to and similar, except at the start or end.' },
      { id: 'separator', label: 'Separator', kind: 'select', default: '-', showIf: isTo('slug'), choices: [{ value: '-', label: 'Hyphen  my-post' }, { value: '_', label: 'Underscore  my_post' }, { value: '.', label: 'Dot  my.post' }] },
      { id: 'lowercase', label: 'Lowercase', kind: 'toggle', default: true, showIf: isTo('slug') },
      { id: 'ampersand', label: 'Write & as "and"', kind: 'toggle', default: true, showIf: isTo('slug') },
      { id: 'max', label: 'Maximum length', kind: 'number', default: 0, min: 0, max: 500, step: 5, unit: 'chars', showIf: isTo('slug'), help: '0 means no limit. Long slugs are cut at a word boundary.' },
    ],
    help: {
      summary: 'Shows your text in every letter-case style at once, from UPPER CASE and Title Case to the styles programmers use for names, such as camelCase and snake_case, and a URL slug. Click a row to copy that version, or pick one case under "Convert to" to get just that one.',
      steps: [
        'Type or paste text. Every case is listed as you type.',
        'Click a row to copy it.',
        'To get one case only (to save it, run it in bulk or use it in a workflow), pick it under "Convert to". Title Case and URL slug then show their own options.',
      ],
      example: { input: 'the quick brown fox. it jumps over parseHTTPResponse_v2!', output: 'Sentence case   The quick brown fox. It jumps over parsehttpresponse_v2!\ncamelCase       theQuickBrownFoxItJumpsOverParseHttpResponseV2\nsnake_case      the_quick_brown_fox_it_jumps_over_parse_http_response_v2' },
      notes: [
        'The programming styles (camelCase, PascalCase, snake_case, CONSTANT_CASE, kebab-case, Train-Case, COBOL-CASE, dot.case, path/case) drop all punctuation. With "Convert each line on its own" on, every line is a separate name, so a list of names converts in one go; off, line breaks become word breaks.',
        'Words are split at spaces, punctuation and changes from lower to upper case, so "XMLHttpRequest" is read as XML, Http, Request. Acronyms are not kept in capitals: "URL" becomes "Url" or "url".',
        'Title Case keeps short joining words such as "a", "of" and "the" in lower case, except first or last on a line or after a colon or the end of a sentence. Words written in capitals (NASA) or mixed case (iPhone) are kept as written unless the whole line is in capitals. The small-word list is English.',
        'Sentence case lower-cases everything, then capitalises the first letter of each line and sentence; it keeps the word "I". A line that is a single identifier such as get_user_by_id is split into words first.',
        'Some letters grow when upper-cased: the German "ß" becomes "SS".',
        'URL slug removes accents, drops punctuation and joins the words with a separator: "10 Tips & Tricks for Café Owners" becomes 10-tips-and-tricks-for-cafe-owners. Letters from non-Latin scripts are kept; ß becomes ss, æ becomes ae, ø becomes o.',
      ],
    },
    run: async ({ input: i, opt }) => {
      const s = text(i.src);
      const to = String(opt.to ?? 'all');
      if (to !== 'all') return { kind: 'code', value: await convertTo(to, s, opt) };
      const rows: KvRow[] = [];
      for (const t of TO) rows.push({ label: t.label, hint: t.value === 'title' ? 'Short joining words stay lower case' : t.value === 'inverse' ? 'Swaps upper and lower' : undefined, value: await convertTo(t.value, s, { ...opt, small: true, lowercase: true, ampersand: true }) });
      return { kind: 'kv', rows, copyRows: true };
    },
  }],
});
