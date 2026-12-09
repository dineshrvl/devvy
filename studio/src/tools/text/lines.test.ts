import { describe, expect, it } from 'vitest';
import lineTools, { dedupeLines, seededRandom } from './lines';
import { collapseSpaces, compareLists, numberLines, shuffle, sortLines, stripLineNumbers, trimLines } from './_linesRun';
import { withDefaults } from '~/core/runner';

describe('compare two lists', () => {
  it('splits items into only in A, only in B and in both', () => {
    const r = compareLists(['apple', 'Pear', 'kiwi', 'apple', ''], ['pear', 'plum'], { ignoreCase: true, trim: true });
    expect(r).toEqual({ onlyA: ['apple', 'kiwi'], onlyB: ['plum'], both: ['Pear'], union: ['apple', 'Pear', 'kiwi', 'plum'] });
  });
  it('matches exactly unless told to ignore case and spaces', () => {
    const r = compareLists(['A ', 'b'], ['a', 'b']);
    expect(r.both).toEqual(['b']);
    expect(r.onlyA).toEqual(['A ']);
    expect(compareLists(['A '], ['a'], { ignoreCase: true, trim: true }).both).toEqual(['A']);
  });
  it('runs from the sample and shows one group on request', async () => {
    const mode = lineTools.modes!.find((m) => m.id === 'compare-lists')!;
    const input = { a: (mode.inputs![0] as { sample: string }).sample, b: (mode.inputs![1] as { sample: string }).sample };
    const ctx = (opt: Record<string, unknown>) => ({ input, opt: { ...withDefaults(mode), ...opt }, files: {}, api: {} as any, signal: new AbortController().signal });
    const all = await mode.run(ctx({}));
    expect(all.kind).toBe('multi');
    expect(await mode.run(ctx({ show: 'onlyA' }))).toEqual({ kind: 'code', value: 'alice@example.com\ncarol@example.com' });
    expect(await mode.run(ctx({ show: 'both' }))).toEqual({ kind: 'code', value: 'bob@example.com\nDave@example.com' });
  });
});

describe('line tools', () => {
  it('sorts in each order', () => {
    expect(sortLines(['b', 'A', 'c'], 'az', true)).toEqual(['A', 'b', 'c']);
    expect(sortLines(['b', 'A', 'c'], 'az', false)).toEqual(['A', 'b', 'c']);
    expect(sortLines(['a', 'B'], 'az', false)).toEqual(['B', 'a']);
    expect(sortLines(['file10', 'file2', 'file1'], 'natural')).toEqual(['file1', 'file2', 'file10']);
    expect(sortLines(['x 10', 'x 9', 'none', 'x -1.5'], 'numeric')).toEqual(['x -1.5', 'x 9', 'x 10', 'none']);
    expect(sortLines(['ccc', 'a', 'bb'], 'length-desc')).toEqual(['ccc', 'bb', 'a']);
    expect(sortLines(['a', 'c', 'b'], 'za')).toEqual(['c', 'b', 'a']);
  });
  it('shuffles the same way for the same seed and keeps every line', () => {
    const items = Array.from({ length: 30 }, (_, i) => String(i));
    const one = shuffle(items, seededRandom('abc'));
    expect(one).toEqual(shuffle(items, seededRandom('abc')));
    expect(one).not.toEqual(items);
    expect([...one].sort()).toEqual([...items].sort());
  });
  it('removes duplicates', () => {
    expect(dedupeLines(['a', 'A', 'a ', 'b'])).toEqual(['a', 'A', 'a ', 'b']);
    expect(dedupeLines(['a', 'A', 'a ', 'b'], { ignoreCase: true, trim: true })).toEqual(['a', 'b']);
    expect(dedupeLines(['a', 'b', 'a'], { keep: 'last' })).toEqual(['b', 'a']);
    expect(dedupeLines(['a', '', 'a', '', 'b'], { keepEmpty: true })).toEqual(['a', '', '', 'b']);
  });
  it('adds and removes line numbers', () => {
    expect(numberLines(['a', '', 'b'], { skipEmpty: true })).toEqual(['1. a', '', '2. b']);
    expect(numberLines(Array(10).fill('x'), { pad: true, sep: ': ' })[0]).toBe(' 1: x');
    expect(numberLines(['a', 'b'], { start: 10, step: 5, sep: ') ' })).toEqual(['10) a', '15) b']);
    expect(stripLineNumbers(['1. a', ' 12) b', '3: c', 'plain'])).toEqual(['a', 'b', 'c', 'plain']);
  });
  it('trims and collapses spaces', () => {
    expect(trimLines(['  a  '], 'start')).toEqual(['a  ']);
    expect(trimLines(['  a  '], 'end')).toEqual(['  a']);
    expect(collapseSpaces(' a   b\t\tc \n\n\n\nd', { trim: true, blank: true })).toBe('a b c\n\nd');
    expect(collapseSpaces('a  b ', {})).toBe('a b ');
  });
});
