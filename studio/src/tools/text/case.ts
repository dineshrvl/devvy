import { defineTool, type KvRow } from '~/core/types';
import { text } from '~/tools/_shared/files';

/** Split a phrase or identifier into words: "parseHTTPResponse_v2" gives parse, HTTP, Response, v2. */
export function tokens(s: string): string[] {
  return s
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, '$1 $2')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
const SMALL = new Set('a an and as at but by for if in nor of on or per so the to up via vs yet'.split(' '));

export const CASES: Record<string, { name: string; hint?: string; fn: (s: string) => string }> = {
  lower: { name: 'lower case', fn: (s) => s.toLowerCase() },
  upper: { name: 'UPPER CASE', fn: (s) => s.toUpperCase() },
  title: { name: 'Title Case', hint: 'Short joining words stay lower case', fn: (s) => {
    let first = true;
    return s.toLowerCase().replace(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu, (w, i: number, all: string) => {
      const start = first || /[.!?:]\s*$/.test(all.slice(0, i));
      first = false;
      return !start && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1);
    });
  } },
  capitalized: { name: 'Every Word Capitalised', fn: (s) => s.toLowerCase().replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (_, p, c) => p + c.toUpperCase()) },
  sentence: { name: 'Sentence case', fn: (s) => s.toLowerCase().replace(/(^\s*|[.!?]\s+|\n\s*)(\p{L})/gu, (_, p, c) => p + c.toUpperCase()).replace(/\bi\b/g, 'I') },
  camel: { name: 'camelCase', fn: (s) => tokens(s).map((w, i) => (i ? cap(w) : w.toLowerCase())).join('') },
  pascal: { name: 'PascalCase', fn: (s) => tokens(s).map(cap).join('') },
  snake: { name: 'snake_case', fn: (s) => tokens(s).map((w) => w.toLowerCase()).join('_') },
  constant: { name: 'CONSTANT_CASE', fn: (s) => tokens(s).map((w) => w.toUpperCase()).join('_') },
  kebab: { name: 'kebab-case', fn: (s) => tokens(s).map((w) => w.toLowerCase()).join('-') },
  train: { name: 'Train-Case', fn: (s) => tokens(s).map(cap).join('-') },
  cobol: { name: 'COBOL-CASE', fn: (s) => tokens(s).map((w) => w.toUpperCase()).join('-') },
  dot: { name: 'dot.case', fn: (s) => tokens(s).map((w) => w.toLowerCase()).join('.') },
  path: { name: 'path/case', fn: (s) => tokens(s).map((w) => w.toLowerCase()).join('/') },
  alternating: { name: 'aLtErNaTiNg', fn: (s) => { let i = 0; return s.replace(/\p{L}/gu, (c) => (i++ % 2 ? c.toUpperCase() : c.toLowerCase())); } },
  inverse: { name: 'iNVERTED cASE', hint: 'Swaps upper and lower', fn: (s) => s.replace(/\p{L}/gu, (c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())) },
};
const PER_LINE = new Set(['camel', 'pascal', 'snake', 'constant', 'kebab', 'train', 'cobol', 'dot', 'path']);

export function convertCase(s: string, to: keyof typeof CASES): string {
  const c = CASES[to];
  return PER_LINE.has(to) ? s.split('\n').map((l) => c.fn(l)).join('\n') : c.fn(s);
}

export default defineTool({
  id: 'case-converter', name: 'Case Converter', category: 'text', icon: 'CaseSensitive',
  description: 'See your text in every case at once: upper, lower, title, sentence, camelCase, snake_case, kebab-case and more.',
  keywords: ['uppercase', 'lowercase', 'camel case', 'snake case', 'kebab case', 'pascal case', 'title case', 'capitalise'],
  modes: [
    { id: 'case-converter', name: 'All cases',
      inputs: [{ id: 'src', kind: 'code', label: 'Text', sample: 'the quick brown fox. it jumps over parseHTTPResponse_v2!' }],
      description: 'Hover a row to copy it. Identifier cases such as camelCase are applied to each line separately.',
      help: {
        summary: 'Shows your text in 16 letter-case styles at once, from UPPER CASE and Title Case to the styles programmers use for names, such as camelCase and snake_case. Hover a row to copy that version.',
        example: { input: 'the quick brown fox. it jumps over parseHTTPResponse_v2!', output: 'Sentence case   The quick brown fox. It jumps over parsehttpresponse_v2!\ncamelCase       theQuickBrownFoxItJumpsOverParseHttpResponseV2\nsnake_case      the_quick_brown_fox_it_jumps_over_parse_http_response_v2' },
        notes: [
          'The programming styles (camelCase, PascalCase, snake_case, CONSTANT_CASE, kebab-case, Train-Case, COBOL-CASE, dot.case, path/case) drop all punctuation and work on each line separately, so a list of names can be converted in one go.',
          'Words are split at spaces, punctuation and changes from lower to upper case, so "parseHTTPResponse" becomes parse, HTTP, Response.',
          'Title Case keeps short joining words such as "a", "of" and "the" in lower case, except at the start of the text or after a full stop, question mark, exclamation mark or colon.',
          'Title Case, Sentence case and Every Word Capitalised first turn everything to lower case, so names and abbreviations such as "NASA" lose their capitals. Sentence case restores only the word "I".',
        ] },
      run: (ctx) => { const s = text(ctx); return { kind: 'kv', rows: Object.entries(CASES).map(([k, c]): KvRow => ({ label: c.name, hint: c.hint, value: convertCase(s, k) })) }; } },
  ],
});
