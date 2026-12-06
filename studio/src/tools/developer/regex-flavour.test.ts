import { describe, expect, it } from 'vitest';
import { ENGINES, findingsFor, lookbehindWidth, scanFlavours, type Engine, type Level } from './_regexFlavour';
import { exportCode, flavourIssues, translatePattern } from './_regexTools';

const of = (pattern: string, engine: Engine, flags = '') => findingsFor(pattern, flags, engine).map((f) => `${f.level}:${f.src}`);
const note = (pattern: string, engine: Engine, src: string, flags = '') => findingsFor(pattern, flags, engine).find((f) => f.src === src)?.note ?? '';
const levels = (pattern: string, src: string, flags = ''): Partial<Record<Engine, Level>> => Object.fromEntries(scanFlavours(pattern, flags).filter((f) => f.src === src).map((f) => [f.engine, f.level]));

describe('construct-by-construct flavour findings', () => {
  it('finds nothing for a pattern that is the same everywhere', () => {
    expect(scanFlavours('^[a-z0-9]+(?:-[a-z0-9]+)*', 'i')).toEqual([]);
    expect(scanFlavours('(\\[x\\])|a{2,3}?', 'gs')).toEqual([]);
    expect(ENGINES.map((e) => e.id)).toEqual(['pcre', 'python', 'go', 'java', 'dotnet']);
  });
  it('lookaround: Go has none; lookbehind width decides the rest', () => {
    expect(levels('a(?=b)', '(?=')).toEqual({ go: 'error' });
    expect(levels('(?<=\\$)\\d', '(?<=')).toEqual({ go: 'error' });
    expect(levels('(?<=ab|c)x', '(?<=')).toEqual({ go: 'error', python: 'differs' });
    expect(levels('(?<=a{1,3})x', '(?<=')).toEqual({ go: 'error', python: 'error', pcre: 'differs' });
    expect(levels('(?<!a+)x', '(?<!')).toEqual({ go: 'error', python: 'error', pcre: 'error', java: 'error' });
    expect(note('(?<!a+)x', 'java', '(?<!')).toMatch(/obvious maximum length/);
    expect([lookbehindWidth('abc'), lookbehindWidth('[*+]{2}'), lookbehindWidth('a|bc'), lookbehindWidth('a?'), lookbehindWidth('a{2,}'), lookbehindWidth('\\+a')]).toEqual(['fixed', 'fixed', 'alternatives', 'bounded', 'unbounded', 'fixed']);
  });
  it('backreferences and named groups, with positions', () => {
    const f = scanFlavours('(?<year>\\d{4})-\\k<year>-(a)\\2\\2');
    expect(f.find((x) => x.engine === 'go' && x.src === '\\2')).toMatchObject({ level: 'error', positions: [27, 29], construct: 'backreference' });
    expect(f.find((x) => x.engine === 'python' && x.src === '\\k<year>')!.note).toBe('Python writes this (?P=year).');
    expect(f.find((x) => x.engine === 'python' && x.src === '(?<year>')).toMatchObject({ level: 'error', note: 'Python writes named groups (?P<year>...).', positions: [0] });
    expect(levels('(?<year>a)', '(?<year>')).toEqual({ python: 'error', go: 'differs' });
    expect(levels('(?<my_name>a)', '(?<my_name>')).toEqual({ python: 'error', go: 'differs', java: 'error' });
    expect(levels('(?<a$b>a)', '(?<a$b>')).toEqual({ python: 'error', go: 'differs', java: 'error', dotnet: 'error', pcre: 'error' });
    expect(levels('(?P<n>a)(?P=n)', '(?P<')).toEqual({ java: 'error', dotnet: 'error' });
  });
  it('atomic groups, possessive quantifiers, braces and repeat counts', () => {
    expect(levels('(?>a+)b', '(?>')).toEqual({ go: 'error', python: 'differs' });
    expect(levels('a++b', '++')).toEqual({ go: 'error', dotnet: 'error', python: 'differs' });
    expect(levels('a*+', '*+')).toEqual({ go: 'error', dotnet: 'error', python: 'differs' });
    expect(scanFlavours('a+?b*?c??')).toEqual([]);
    expect(levels('a{b}', '{')).toEqual({ java: 'error' });
    expect(levels('x{,5}', '{')).toEqual({ java: 'error' });
    expect(levels('a{2000}', '{2000}')).toEqual({ go: 'error' });
    expect(levels('a{1,70000}', '{1,70000}')).toEqual({ go: 'error', pcre: 'error' });
  });
  it('Unicode properties by kind', () => {
    expect(levels('\\p{L}', '\\p{L}', 'u')).toEqual({ python: 'error' });
    expect(levels('\\p{Letter}', '\\p{Letter}', 'u')).toEqual({ python: 'error', go: 'differs', java: 'differs', dotnet: 'error', pcre: 'differs' });
    expect(levels('\\p{Script=Greek}', '\\p{Script=Greek}', 'u')).toEqual({ python: 'error', go: 'error', dotnet: 'error', pcre: 'differs' });
    expect(note('\\p{Script=Greek}', 'go', '\\p{Script=Greek}', 'u')).toBe('Go writes a script as \\p{Greek}, without "Script=".');
    expect(note('\\p{sc=Greek}', 'dotnet', '\\p{sc=Greek}', 'u')).toMatch(/\\p\{IsGreek\} is the named Unicode block/);
    expect(levels('\\p{scx=Han}', '\\p{scx=Han}', 'u')).toEqual({ python: 'error', go: 'error', java: 'error', dotnet: 'error', pcre: 'differs' });
    expect(levels('\\P{Emoji}', '\\P{Emoji}', 'u')).toEqual({ python: 'error', go: 'error', java: 'differs', dotnet: 'error', pcre: 'differs' });
    expect(note('\\p{Alphabetic}', 'java', '\\p{Alphabetic}', 'u')).toMatch(/\\p\{IsAlphabetic\}/);
    expect(of('[\\p{Lu}\\d]', 'python', 'u')).toEqual(['error:\\p{Lu}', 'differs:\\d']);
  });
  it('escapes that are written differently', () => {
    expect(levels('\\u{1F600}', '\\u{1F600}', 'u')).toEqual({ pcre: 'error', python: 'error', go: 'error', java: 'error', dotnet: 'error' });
    expect(note('\\u{1F600}', 'python', '\\u{1F600}', 'u')).toBe('Python writes this \\U0001F600.');
    expect(note('\\u{e9}', 'dotnet', '\\u{e9}', 'u')).toBe('.NET writes this \\u00E9.');
    expect(note('\\u{1F600}', 'dotnet', '\\u{1F600}', 'u')).toMatch(/no escape for a code point above U\+FFFF/);
    expect(levels('\\u00e9', '\\u00e9')).toEqual({ pcre: 'error', go: 'error' });
    expect(levels('\\cM', '\\cM')).toEqual({ python: 'error', go: 'error' });
    expect(note('\\cM', 'go', '\\cM')).toBe('Go has no \\cX. Write \\x0d.');
    expect(levels('\\v', '\\v')).toEqual({ java: 'differs', pcre: 'differs' });
  });
  it('classes that mean something else: \\d \\w \\s \\b, the dot, ^ and $', () => {
    expect(levels('\\d+', '\\d')).toEqual({ python: 'differs', dotnet: 'differs' });
    expect(levels('\\w', '\\w')).toEqual({ python: 'differs', dotnet: 'differs' });
    expect(levels('\\bx', '\\b')).toEqual({ python: 'differs', dotnet: 'differs' });
    expect(levels('[\\b]', '\\b')).toEqual({});
    expect(levels('\\s', '\\s')).toEqual({ go: 'differs', java: 'differs', pcre: 'differs', python: 'info', dotnet: 'info' });
    expect(levels('a.b', '.')).toEqual({ python: 'info', go: 'info', dotnet: 'info', pcre: 'info', java: 'info' });
    expect(levels('a.b', '.', 's')).toEqual({});
    expect(levels('a\\.b[.]', '.')).toEqual({});
    expect(levels('end$', '$')).toEqual({ python: 'differs', pcre: 'differs', java: 'differs', dotnet: 'differs' });
    expect(note('end$', 'python', '$')).toMatch(/\\Z/);
    expect(levels('^a$', '$', 'm')).toEqual({ python: 'differs', go: 'differs', dotnet: 'differs', pcre: 'differs' });
    expect(note('^a$', 'dotnet', '$', 'm')).toMatch(/\\r\?\$/);
    expect(levels('^a', '^')).toEqual({});
  });
  it('character class oddities and the v flag', () => {
    expect(levels('[^]', '[^]')).toEqual({ pcre: 'error', python: 'error', go: 'error', java: 'error', dotnet: 'error' });
    expect(levels('[]', '[]')).toEqual({ pcre: 'error', python: 'error', go: 'error', java: 'error', dotnet: 'error' });
    expect(levels('[a[b]', '[')).toEqual({ java: 'differs', python: 'info' });
    expect(levels('[[:alpha:]]', '[:alpha:]')).toEqual({ java: 'differs', pcre: 'differs', python: 'info' });
    expect(levels('[a-[b]', '[')).toEqual({ java: 'differs', python: 'info', dotnet: 'differs' });
    expect(levels('[a&&b]', '&&')).toEqual({ java: 'differs' });
    expect(levels('[a-z--[aeiou]]', '--', 'v')).toEqual({ pcre: 'error', python: 'error', go: 'error', java: 'error', dotnet: 'error' });
    expect(note('[a-z--[aeiou]]', 'dotnet', '--', 'v')).toBe('.NET writes subtraction as [a-z-[aeiou]].');
    expect(levels('[\\w&&[^\\d]]', '&&', 'v')).toEqual({ pcre: 'error', python: 'error', go: 'error', dotnet: 'error' });
    expect(levels('[\\q{abc}]', '\\q{abc}', 'v').go).toBe('error');
  });
  it('the sticky flag, and ordering by severity', () => {
    expect(levels('a', 'y flag', 'y')).toEqual({ python: 'differs', go: 'error', java: 'differs', dotnet: 'differs', pcre: 'differs' });
    const f = findingsFor('(?<=a+)\\d.', '', 'python');
    expect(f.map((x) => x.level)).toEqual(['error', 'differs', 'info']);
  });
});

describe('.NET export', () => {
  it('translates code points and exports C# with a timeout', () => {
    expect(translatePattern('\\u{e9}\\u{1F600}+\\u00e9', 'dotnet')).toBe('\\u00E9(?:\\uD83D\\uDE00)+\\u00e9');
    const code = exportCode('dotnet', '(?<year>\\d{4})-"x"', 'gi', '$<year>/$1 $$');
    expect(code).toContain('new Regex(@"(?<year>\\d{4})-""x""", RegexOptions.IgnoreCase, TimeSpan.FromSeconds(2));');
    expect(code).toContain('foreach (Match match in regex.Matches(text))');
    expect(code).toContain('regex.Replace(text, "${year}/${1} $$");');
    expect(code).toContain('// Note: \\d, \\w and \\b also match non-ASCII digits and letters.');
    expect(exportCode('dotnet', 'a', '', 'b')).toContain('regex.Replace(text, "b", 1);');
    expect(flavourIssues('a++', '', 'dotnet')[0]).toMatch(/atomic group/);
    expect(flavourIssues('abc', 'g', 'dotnet')).toEqual([]);
  });
});
