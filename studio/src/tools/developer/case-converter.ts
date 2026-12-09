import { defineTool, Idle, type HelpDoc, type Mode, type OptionSpec } from '~/core/types';
import { allCasesMode } from '~/tools/text/case';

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

export const ident = (id: string, name: string, example: string, fn: (s: string) => string, keywords: string[] = [], help?: HelpDoc): Mode => ({
  id, name, help, description: `Example: ${example}`, keywords, inputs: input(SAMPLE), options: [lines],
  run: ({ input: i, opt }) => ({ kind: 'code', value: perLine(text(i.src), !!opt.lines, fn) }),
});

export default defineTool({
  id: 'case-tools', name: 'Case Converter', category: 'developer', icon: 'CaseSensitive',
  description: 'See text in every case at once, or convert it to one: camelCase, snake_case, kebab-case, Title Case, Sentence case, UPPER and lower case, or a URL slug.',
  keywords: ['case', 'case converter', 'naming', 'convert case', 'rename', 'identifier', 'variable name', 'uppercase', 'lowercase', 'title case', 'capitalise'],
  modes: [
    allCasesMode,
    ident('camel-case', 'camelCase', 'userProfileImage', camelCase, ['lower camel'],
      {
        summary: 'Joins the words with no separator, first word lower case and each later word capitalised. The usual style for variable and function names in JavaScript and Java.',
        example: { input: 'user profile image URL\nXMLHttpRequest', output: 'userProfileImageUrl\nxmlHttpRequest' },
        notes: [
          'Words are found at spaces, punctuation, and changes from lower to upper case, so input in any style works: "XMLHttpRequest" is read as XML, Http, Request.',
          'Apostrophes are removed and all other punctuation is treated as a word break. Acronyms are not kept in capitals: "URL" becomes "Url" or "url".',
        ],
      }),
    ident('pascal-case', 'PascalCase', 'UserProfileImage', pascalCase, ['upper camel', 'class name'],
      {
        summary: 'Joins the words with no separator and capitalises every word. The usual style for class and type names.',
        example: { input: 'user profile image URL\nXMLHttpRequest', output: 'UserProfileImageUrl\nXmlHttpRequest' },
        notes: [
          'Words are found at spaces, punctuation, and changes from lower to upper case, so input in any style works: "XMLHttpRequest" is read as XML, Http, Request.',
          'Apostrophes are removed and all other punctuation is treated as a word break. Acronyms are not kept in capitals: "URL" becomes "Url" or "url".',
        ],
      }),
    ident('snake-case', 'snake_case', 'user_profile_image', snakeCase, ['underscore'],
      {
        summary: 'Lower-cases the words and joins them with underscores. The usual style for Python names and database columns.',
        example: { input: 'user profile image URL\nXMLHttpRequest', output: 'user_profile_image_url\nxml_http_request' },
        notes: [
          'Words are found at spaces, punctuation, and changes from lower to upper case, so input in any style works: "XMLHttpRequest" is read as XML, Http, Request.',
          'Apostrophes are removed and all other punctuation is treated as a word break. Acronyms are not kept in capitals: "URL" becomes "Url" or "url".',
        ],
      }),
    ident('kebab-case', 'kebab-case', 'user-profile-image', kebabCase, ['dash case', 'hyphen', 'css class'],
      {
        summary: 'Lower-cases the words and joins them with hyphens. The usual style for CSS classes, file names and URL paths.',
        example: { input: 'user profile image URL\nXMLHttpRequest', output: 'user-profile-image-url\nxml-http-request' },
        notes: [
          'Words are found at spaces, punctuation, and changes from lower to upper case, so input in any style works: "XMLHttpRequest" is read as XML, Http, Request.',
          'Apostrophes are removed and all other punctuation is treated as a word break. Acronyms are not kept in capitals: "URL" becomes "Url" or "url".',
        ],
      }),
    ident('constant-case', 'CONSTANT_CASE', 'USER_PROFILE_IMAGE', constantCase, ['screaming snake', 'env var', 'upper snake'],
      {
        summary: 'Upper-cases the words and joins them with underscores. The usual style for constants and environment variables.',
        example: { input: 'user profile image URL\nXMLHttpRequest', output: 'USER_PROFILE_IMAGE_URL\nXML_HTTP_REQUEST' },
        notes: [
          'Words are found at spaces, punctuation, and changes from lower to upper case, so input in any style works: "XMLHttpRequest" is read as XML, Http, Request.',
          'Apostrophes are removed and all other punctuation is treated as a word break. Acronyms are not kept in capitals: "URL" becomes "Url" or "url".',
        ],
      }),
    ident('dot-case', 'dot.case', 'user.profile.image', dotCase, ['config key'],
      {
        summary: 'Lower-cases the words and joins them with dots, as used for configuration keys and property names.',
        example: { input: 'user profile image URL\nXMLHttpRequest', output: 'user.profile.image.url\nxml.http.request' },
        notes: [
          'Words are found at spaces, punctuation, and changes from lower to upper case, so input in any style works: "XMLHttpRequest" is read as XML, Http, Request.',
          'Apostrophes are removed and all other punctuation is treated as a word break. Acronyms are not kept in capitals: "URL" becomes "Url" or "url".',
        ],
      }),
    ident('path-case', 'path/case', 'user/profile/image', pathCase, ['slash'],
      {
        summary: 'Lower-cases the words and joins them with forward slashes, to make a path from a name.',
        example: { input: 'user profile image URL\nXMLHttpRequest', output: 'user/profile/image/url\nxml/http/request' },
        notes: [
          'Words are found at spaces, punctuation, and changes from lower to upper case, so input in any style works: "XMLHttpRequest" is read as XML, Http, Request.',
          'Apostrophes are removed and all other punctuation is treated as a word break. Acronyms are not kept in capitals: "URL" becomes "Url" or "url".',
        ],
      }),
    { id: 'sentence-case', name: 'Sentence case',
      help: {
        summary: 'Lower-cases the text, then capitalises the first letter of each line and of each sentence (after a full stop, question mark or exclamation mark). Use it to fix text typed in capitals.',
        example: { input: 'the quick brown fox. it was a dark night! NASA launched at dawn', output: 'The quick brown fox. It was a dark night! Nasa launched at dawn' },
        notes: [
          'Everything else is lower-cased, so names and acronyms lose their capitals ("NASA" becomes "nasa", or "Nasa" at the start of a sentence). The English word "I" on its own is kept capital.',
          'A line that is a single identifier such as get_user_by_id is split into words first: "Get user by id".',
        ],
      },
      description: 'Capitalises the first word of each sentence and lowercases the rest.',
      inputs: input(PROSE),
      run: ({ input: i }) => ({ kind: 'code', value: sentenceCase(text(i.src)) }) },
    { id: 'title-case', name: 'Title Case',
      help: {
        summary: 'Capitalises the first letter of each word, as in a headline. Short joining words such as "of" and "the" can stay lower case.',
        example: { input: 'the quick brown fox jumps over the lazy dog', output: 'The Quick Brown Fox Jumps Over the Lazy Dog' },
        notes: [
          'Words written in capitals (NASA) or mixed case (iPhone) are kept as written, unless the whole line is in capitals, in which case every word is re-cased.',
          'A small word is still capitalised when it is first or last on the line, or follows a colon or the end of a sentence.',
          'The small-word list is English: a, an, and, as, at, but, by, en, for, if, in, nor, of, on, or, per, the, to, v, vs, via.',
        ],
      },
      description: 'Capitalises each word. Acronyms such as NASA are kept as written.',
      keywords: ['headline', 'capitalize words'], inputs: input(PROSE),
      options: [{ id: 'small', label: 'Keep small words lowercase', kind: 'toggle', default: true, help: 'a, an, the, and, or, of, in, on, to and similar, except at the start or end.' }],
      run: async (ctx) => (await import('./_caseConverterRun')).runTitleCase(ctx) },
    { id: 'lowercase', name: 'lowercase',
      help: {
        summary: 'Changes every letter to lower case. Digits, punctuation and line breaks are left as they are.',
        example: { input: 'Hello World, NASA', output: 'hello world, nasa' },
      },
      keywords: ['lower case', 'small letters'], inputs: input(PROSE),
      run: ({ input: i }) => ({ kind: 'code', value: text(i.src).toLowerCase() }) },
    { id: 'uppercase', name: 'UPPERCASE',
      help: {
        summary: 'Changes every letter to upper case. Digits, punctuation and line breaks are left as they are.',
        example: { input: 'Hello World, nasa', output: 'HELLO WORLD, NASA' },
        notes: [
          'Some letters grow when upper-cased: the German "ß" becomes "SS".',
        ],
      },
      keywords: ['upper case', 'capitals', 'all caps'], inputs: input(PROSE),
      run: ({ input: i }) => ({ kind: 'code', value: text(i.src).toUpperCase() }) },
    { id: 'slug-generator', name: 'URL slug',
      help: {
        summary: 'Turns a title into a slug: the short, readable part of a web address, such as "my-first-post". Accents are removed, punctuation is dropped and the words are joined with a separator.',
        example: { input: '10 Tips & Tricks for Café Owners — 2025 Edition!', output: '10-tips-and-tricks-for-cafe-owners-2025-edition' },
        notes: [
          'Letters from non-Latin scripts (Cyrillic, Chinese, Arabic and so on) are kept, not transliterated. Emoji and symbols are dropped.',
          'A few letters with no accent-free form are spelled out: ß becomes ss, æ becomes ae, ø becomes o.',
        ],
      },
      keywords: ['slugify', 'permalink', 'seo url'],
      description: 'Makes a URL-safe slug: accents removed, punctuation dropped, words joined with a separator.',
      inputs: input('10 Tips & Tricks for Café Owners — 2025 Edition!\nÜber uns: Straße und Ærø'),
      options: [
        { id: 'separator', label: 'Separator', kind: 'select', default: '-', choices: [{ value: '-', label: 'Hyphen  my-post' }, { value: '_', label: 'Underscore  my_post' }, { value: '.', label: 'Dot  my.post' }] },
        { id: 'lowercase', label: 'Lowercase', kind: 'toggle', default: true },
        { id: 'ampersand', label: 'Write & as "and"', kind: 'toggle', default: true },
        { id: 'max', label: 'Maximum length', kind: 'number', default: 0, min: 0, max: 500, step: 5, unit: 'chars', help: '0 means no limit. Long slugs are cut at a word boundary.' },
        lines,
      ],
      run: async (ctx) => (await import('./_caseConverterRun')).runSlugGenerator(ctx) },
  ],
});
