import { describe, expect, it } from 'vitest';
import { LIBRARY, regexJob } from './_regex';
import { FLAVOURS, FLAVOUR_NOTES, QUICK_REFERENCE, explain, exportCode, flavourIssues, runCases, summarizePattern, translatePattern } from './_regexTools';

const lines = (p: string, f = '') => explain(p, f).items.map((x) => `${'>'.repeat(x.depth)}${x.src} = ${x.text}`);

describe('explain', () => {
  it('describes literals, classes, anchors and quantifiers', () => {
    expect(lines('^ab+\\d{2,4}$')).toEqual([
      '^ = the start of the text', 'a = the character "a"', 'b+ = the character "b", one or more times',
      '\\d{2,4} = a digit (0-9), between 2 and 4 times', '$ = the end of the text',
    ]);
    expect(lines('^.$', 'ms')).toEqual(['^ = the start of a line', '. = any character, line breaks included', '$ = the end of a line']);
    expect(lines('[A-Za-z0-9_.-]+?')[0]).toBe('[A-Za-z0-9_.-]+? = one character of: "A" to "Z", "a" to "z", "0" to "9", "_", ".", "-", one or more times, as few as possible (lazy)');
    expect(lines('[^\\s"]*')[0]).toBe('[^\\s"]* = any one character except: a whitespace character (space, tab, line break), """, zero or more times');
    expect(lines('a\\.b\\/c')).toEqual(['a\\.b\\/c = the text "a.b/c"']);
  });
  it('nests groups and numbers the capturing ones', () => {
    const e = explain('(?<year>\\d{4})-(?:(a)|b)(?=x)(?<!y)\\1\\k<year>');
    expect(e.groups).toBe(2);
    expect(e.names).toEqual(['year']);
    expect(e.error).toBeUndefined();
    expect(e.items.map((x) => [x.depth, x.text])).toEqual([
      [0, 'capturing group 1, named "year"'], [1, 'a digit (0-9), exactly 4 times'], [0, 'the character "-"'],
      [0, 'a group that is not captured'], [1, 'capturing group 2'], [2, 'the character "a"'], [1, 'or'], [1, 'the character "b"'],
      [0, 'only if followed by (lookahead)'], [1, 'the character "x"'], [0, 'only if not preceded by (negative lookbehind)'], [1, 'the character "y"'],
      [0, 'the same text that group 1 matched'], [0, 'the same text that the group "year" matched'],
    ]);
    expect([...e.features].sort()).toEqual(['backref', 'digitClass', 'lookahead', 'lookbehind', 'namedBackref', 'namedGroup']);
    expect(e.items[0].src).toBe('(?<year>\\d{4})');
  });
  it('recognises syntax from other flavours and reports unbalanced brackets', () => {
    const e = explain('(?i)(?P<n>a)(?>b)c++\\A');
    expect([...e.features]).toEqual(expect.arrayContaining(['inlineFlags', 'pythonNamed', 'atomic', 'possessive', 'anchorsAZ']));
    expect(explain('(a').error).toMatch(/never closed/);
    expect(explain('a)').error).toMatch(/without an opening/);
    expect(explain('[a').error).toMatch(/never closed/);
    expect(explain('\\p{L}+', 'u').items[0].text).toBe('a character with the Unicode property L, one or more times');
  });
  it('keeps every character of the pattern and explains the whole library', () => {
    for (const e of LIBRARY) {
      const x = explain(e.pattern, e.flags);
      expect(x.error, e.name).toBeUndefined();
      expect(x.items.filter((i) => i.depth === 0).map((i) => i.src).join(''), e.name).toBe(e.pattern);
      expect(x.groups, e.name).toBe(regexJob({ pattern: e.pattern, flags: e.flags, text: '' }).groupCount);
    }
  });
  it('reads the pattern as one sentence', () => {
    expect(summarizePattern('^\\d+$')).toBe('Matches the start of the text, then a digit (0-9), one or more times, then the end of the text.');
    expect(summarizePattern('cat|dog')).toBe('Matches the text "cat"; or the text "dog".');
    expect(summarizePattern('')).toBe('');
  });
});

describe('flavours', () => {
  it('flags what will not work elsewhere', () => {
    expect(flavourIssues('(?<=a)b\\1', 'g', 'go').join(' ')).toMatch(/Lookahead and lookbehind.*Backreferences/);
    expect(flavourIssues('(?<n>a)\\k<n>', '', 'python')).toHaveLength(2);
    expect(flavourIssues('\\p{L}', 'u', 'python')[0]).toMatch(/not supported by the re module/);
    expect(flavourIssues('(?<my_name>a)', '', 'java')[0]).toMatch(/letters and digits/);
    expect(flavourIssues('(?>a)b++', '', 'javascript')).toHaveLength(2);
    expect(flavourIssues('abc', 'g', 'go')).toEqual([]);
    expect(flavourIssues('abc', 'g', 'pcre')).toEqual([]);
    for (const f of FLAVOURS) expect(FLAVOUR_NOTES[f.id].length).toBeGreaterThan(3);
  });
  it('translates group and code point syntax', () => {
    const p = '(?<y>\\d)\\k<y>\\u{1F600}\\u00e9\\/(?<=a)\\\\k';
    expect(translatePattern(p, 'python')).toBe('(?P<y>\\d)(?P=y)\\U0001F600\\u00e9/(?<=a)\\\\k');
    expect(translatePattern(p, 'go')).toBe('(?P<y>\\d)\\k<y>\\x{1F600}\\x{00E9}/(?<=a)\\\\k');
    expect(translatePattern(p, 'java')).toBe('(?<y>\\d)\\k<y>\\x{1F600}\\u00e9/(?<=a)\\\\k');
    expect(translatePattern(p, 'pcre')).toBe('(?<y>\\d)\\k<y>\\x{1F600}\\x{00E9}/(?<=a)\\\\k');
    expect(translatePattern(p, 'javascript')).toBe(p);
  });
  it('exports runnable-looking code for every language', () => {
    const p = '(?<user>[\\w.]+)@(\\w+)\\.com', r = '$2:$<user> [$&] $$';
    const js = exportCode('javascript', 'a/b[/]', 'gi', 'x');
    expect(js).toContain('const re = /a\\/b[/]/gi;');
    expect(js).toContain('text.matchAll(re)');
    // The exported literal is the same regular expression.
    expect(new Function(`return ${/const re = (.*);/.exec(js)![1]}`)().source).toBe(new RegExp('a/b[/]').source);
    const py = exportCode('python', p, 'gim', r);
    expect(py).toContain('re.compile(r"(?P<user>[\\w.]+)@(\\w+)\\.com", re.IGNORECASE | re.MULTILINE)');
    expect(py).toContain('pattern.sub("\\\\g<2>:\\\\g<user> [\\\\g<0>] $", text)');
    expect(exportCode('python', 'a"b', '', 'x')).toContain("re.compile(r'a\"b')");
    expect(exportCode('python', 'a', '', 'x')).toContain('count=1');
    const go = exportCode('go', p, 'gi', r);
    expect(go).toContain('regexp.MustCompile(`(?i)(?P<user>[\\w.]+)@(\\w+)\\.com`)');
    expect(go).toContain('re.ReplaceAllString(text, "${2}:${user} [${0}] $$")');
    expect(exportCode('go', '(?=a)', '', null)).toContain('// Note: Lookahead and lookbehind are not supported by RE2');
    const java = exportCode('java', p, 'gs', r);
    expect(java).toContain('Pattern.compile("(?<user>[\\\\w.]+)@(\\\\w+)\\\\.com", Pattern.DOTALL)');
    expect(java).toContain('.replaceAll("$2:${user} [$0] \\\\$")');
    expect(exportCode('java', 'a', '', 'b')).toContain('.replaceFirst("b")');
    const php = exportCode('pcre', 'a/b\\\\c\\u{e9}\'', 'gi', '$1 $&');
    expect(php).toContain("$re = '/a\\/b\\\\\\\\c\\x{E9}\\'/iu';");
    expect(php).toContain("preg_replace($re, '${1} $0', $text)");
    expect(exportCode('pcre', 'a', '', null)).not.toContain('preg_replace');
    for (const f of FLAVOURS) expect(exportCode(f.id, p, 'g', null).length).toBeGreaterThan(80);
  });
  it('has a quick reference whose JavaScript tokens compile', () => {
    expect(QUICK_REFERENCE.map((g) => g.group)).toEqual(['Characters', 'Sets', 'Anchors and boundaries', 'Quantifiers', 'Groups and alternatives', 'Lookaround', 'Flags', 'Replacement']);
    for (const g of QUICK_REFERENCE.filter((x) => !['Flags', 'Replacement'].includes(x.group)))
      for (const e of g.entries) {
        const token = e.token === '\\1' ? '(a)\\1' : e.token === '\\k<name>' ? '(?<name>a)\\k<name>' : e.token;
        expect(() => new RegExp(token, token.includes('--') ? 'v' : 'u'), e.token).not.toThrow();
      }
  });
});

describe('test cases', () => {
  const cases = [{ text: 'abc123', expect: 'match' as const }, { text: 'abc', expect: 'none' as const }, { text: 'x1', expect: 'none' as const }];
  it('checks should-match and should-not-match texts', () => {
    const r = runCases('\\d+', 'g', cases);
    expect(r.outcomes.map((o) => o.pass)).toEqual([true, true, false]);
    expect(r.passed).toBe(2);
    expect(runCases('\\d+', '', cases, true).outcomes.map((o) => o.matched)).toEqual([false, false, false]);
    expect(runCases('a|\\w\\d', '', cases, true).outcomes.map((o) => o.matched)).toEqual([false, false, true]);
    expect(runCases('(', '', cases).error).toBeTruthy();
  });
  it('the worker job reports the same hits', () => {
    const texts = cases.map((c) => c.text);
    expect(regexJob({ pattern: '\\d+', flags: 'g', text: '', cases: texts }).caseHits).toEqual([true, false, true]);
    expect(regexJob({ pattern: 'a|\\w\\d', flags: 'gm', text: '', cases: texts, fullCases: true }).caseHits).toEqual([false, false, true]);
    const copy = new Function(`return (${regexJob.toString()})`)() as typeof regexJob;
    expect(copy({ pattern: '^a', flags: 'y', text: '', cases: ['ab', 'ba'] }).caseHits).toEqual([true, false]);
  });
});
