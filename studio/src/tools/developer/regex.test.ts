import { describe, expect, it } from 'vitest';
import { LIBRARY, escapeRegex, extract, groupLabels, regexJob, segments } from './_regex';

describe('regexJob', () => {
  it('finds every match with groups', () => {
    const r = regexJob({ pattern: '(\\w+)@(?<host>\\w+)\\.com', flags: 'g', text: 'a@x.com, b@y.com' });
    expect(r.error).toBeUndefined();
    expect(r.matches.map((m) => [m.index, m.end, m.text])).toEqual([[0, 7, 'a@x.com'], [9, 16, 'b@y.com']]);
    expect(r.matches[1].groups).toEqual(['b', 'y']);
    expect(r.matches[1].named).toEqual({ host: 'y' });
    expect(r.groupCount).toBe(2);
    expect(r.groupNames).toEqual(['host']);
  });
  it('stops after the first match without the g flag', () => {
    expect(regexJob({ pattern: 'a', flags: '', text: 'aaa' }).matches).toHaveLength(1);
  });
  it('steps over empty matches instead of looping', () => {
    expect(regexJob({ pattern: 'x*', flags: 'g', text: 'ab' }).matches.map((m) => m.index)).toEqual([0, 1, 2]);
    expect(regexJob({ pattern: '', flags: 'g', text: 'ab' }).matches).toEqual([]);
    expect(regexJob({ pattern: '(?:)', flags: 'gu', text: '😀' }).matches.map((m) => m.index)).toEqual([0, 2]);
  });
  it('reports syntax errors and unmatched groups', () => {
    expect(regexJob({ pattern: '(a', flags: 'g', text: 'a' }).error).toMatch(/Unterminated group|missing \)/i);
    expect(regexJob({ pattern: 'a', flags: 'gg', text: 'a' }).error).toBeTruthy();
    expect(regexJob({ pattern: '(a)|(b)', flags: 'g', text: 'b' }).matches[0].groups).toEqual([null, 'b']);
  });
  it('replaces, splits and caps the number of matches', () => {
    const r = regexJob({ pattern: '(\\d+)-(\\d+)', flags: 'g', text: '1-2, 30-40', replacement: '$2:$1 [$&]' });
    expect(r.replaced).toBe('2:1 [1-2], 40:30 [30-40]');
    expect(regexJob({ pattern: '\\s*,\\s*', flags: 'g', text: 'a , b,c' }).parts).toEqual(['a', 'b', 'c']);
    expect(regexJob({ pattern: '(,)', flags: '', text: 'a,b' }).parts).toEqual(['a', ',', 'b']);
    const capped = regexJob({ pattern: 'a', flags: 'g', text: 'a'.repeat(50), limit: 10 });
    expect(capped.matches).toHaveLength(10);
    expect(capped.truncated).toBe(true);
  });
  it('is self-contained, so it can run inside a worker', () => {
    const copy = new Function(`return (${regexJob.toString()})`)() as typeof regexJob;
    expect(copy({ pattern: 'b+', flags: 'g', text: 'abba abbba' }).matches.map((m) => m.text)).toEqual(['bb', 'bbb']);
  });
});

describe('helpers', () => {
  it('escapes special characters so the text matches itself', () => {
    const raw = 'a.b*c+d?e^f$g{h}i(j)k|l[m]n\\o/p-q';
    expect(escapeRegex('a.b')).toBe('a\\.b');
    expect(new RegExp(`^${escapeRegex(raw)}$`).test(raw)).toBe(true);
    expect(new RegExp(`^${escapeRegex(raw)}$`, 'u').test(raw)).toBe(true);
  });
  it('labels capture groups in order', () => {
    expect(groupLabels('(a)(?:b)(?<year>\\d{4})(?=x)(?<!y)\\((c)[(]')).toEqual(['', 'year', '']);
  });
  it('cuts text into highlight segments', () => {
    expect(segments('hello world', [{ index: 0, end: 5 }, { index: 6, end: 6 }, { index: 6, end: 11 }]))
      .toEqual([{ text: 'hello', match: 0 }, { text: ' ', match: -1 }, { text: 'world', match: 2 }]);
    expect(segments('abc', [])).toEqual([{ text: 'abc', match: -1 }]);
  });
  it('extracts whole matches or a group', () => {
    const { matches } = regexJob({ pattern: '(?<k>\\w)=(\\d)?', flags: 'g', text: 'a=1 b= a=1' });
    expect(extract(matches, '0')).toEqual(['a=1', 'b=', 'a=1']);
    // One line per match: "b=" has no digit, so its line is empty rather than missing.
    expect(extract(matches, '2')).toEqual(['1', '', '1']);
    expect(extract(matches, '2', true)).toEqual(['1', '']);
    expect(extract(matches, 'k', true)).toEqual(['a', 'b']);
  });
});

describe('pattern library', () => {
  it('every pattern compiles and matches something in its own sample', () => {
    for (const e of LIBRARY) {
      const r = regexJob({ pattern: e.pattern, flags: e.flags, text: e.sample });
      expect(r.error, e.name).toBeUndefined();
      expect(r.matches.length, e.name).toBeGreaterThan(0);
    }
    expect(new Set(LIBRARY.map((e) => e.name)).size).toBe(LIBRARY.length);
  });
  it('the patterns are selective', () => {
    const find = (name: string, text: string) => { const e = LIBRARY.find((x) => x.name === name)!; return regexJob({ pattern: e.pattern, flags: e.flags, text }).matches.map((m) => m.text); };
    expect(find('Email address', 'ada@example.com, x@y, @z.com')).toEqual(['ada@example.com']);
    expect(find('IPv4 address', '192.168.1.1 256.1.1.1 1.2.3')).toEqual(['192.168.1.1']);
    expect(find('ISO date', '2025-06-30 2025-13-01 2025-02-31x')).toEqual(['2025-06-30']);
    expect(find('Hex colour', '#fff #12345 #10B981 #00000080')).toEqual(['#fff', '#10B981', '#00000080']);
    expect(find('UUID', '3f2504e0-4f89-41d3-9a0c-0305e82c3301 3f2504e0-4f89-01d3-9a0c-0305e82c3301')).toHaveLength(1);
    expect(find('URL (http or https)', 'see (https://a.com/x?y=1) and "http://b.io".')).toEqual(['https://a.com/x?y=1', 'http://b.io']);
    expect(find('@mention', 'hi @ada, mail ada@example.com')).toEqual(['@ada']);
    expect(find('Repeated word', 'the the cat')).toEqual(['the the']);
  });
});
