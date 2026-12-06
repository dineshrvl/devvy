import { describe, expect, it } from 'vitest';
import { computeDiff, findMoves, splitLines } from './_diffCore';
import { merge3, mergedText } from './_merge3';

const L = (...lines: string[]) => lines.join('\n') + '\n';

describe('three-way merge', () => {
  const base = L('title', 'one', 'two', 'three', 'four', 'five', 'end');
  it('merges changes made on one side only, and identical changes on both', () => {
    const mine = L('title', 'ONE', 'two', 'three', 'four', 'five', 'end');
    const theirs = L('title', 'one', 'two', 'three', 'four', 'FIVE', 'end', 'added by them');
    const m = merge3(base, mine, theirs);
    expect(m.conflicts).toBe(0);
    expect(m.auto).toEqual({ mine: 1, theirs: 2, both: 0 });
    expect(mergedText(m).text).toBe(L('title', 'ONE', 'two', 'three', 'four', 'FIVE', 'end', 'added by them'));
    const both = merge3(base, L('title', 'one', 'TWO', 'three', 'four', 'five', 'end'), L('title', 'one', 'TWO', 'three', 'four', 'five', 'end'));
    expect([both.conflicts, both.auto.both]).toEqual([0, 1]);
    expect(merge3(base, base, base).regions).toEqual([{ kind: 'same', lines: splitLines(base) }]);
  });
  it('reports a conflict with git-style markers and applies each kind of choice', () => {
    const mine = L('title', 'one', 'two', 'three by me', 'four', 'five', 'end');
    const theirs = L('title', 'one', 'two', 'three by them', 'four', 'five', 'end');
    const m = merge3(base, mine, theirs);
    expect(m.conflicts).toBe(1);
    const c = m.regions.find((r) => r.kind === 'conflict')!;
    expect(c).toEqual({ kind: 'conflict', id: 0, mine: ['three by me'], base: ['three'], theirs: ['three by them'] });
    const raw = mergedText(m, {}, { mine: 'HEAD', theirs: 'feature' });
    expect(raw.unresolved).toBe(1);
    expect(raw.conflictLines.get(0)).toBe(4);
    expect(raw.text).toBe(L('title', 'one', 'two', '<<<<<<< HEAD', 'three by me', '||||||| base', 'three', '=======', 'three by them', '>>>>>>> feature', 'four', 'five', 'end'));
    expect(mergedText(m, { 0: 'mine' }).text).toBe(mine);
    expect(mergedText(m, { 0: 'theirs' })).toMatchObject({ text: theirs, unresolved: 0 });
    expect(mergedText(m, { 0: 'base' }).text).toBe(base);
    expect(mergedText(m, { 0: 'mine-theirs' }).text).toBe(L('title', 'one', 'two', 'three by me', 'three by them', 'four', 'five', 'end'));
    expect(mergedText(m, { 0: 'theirs-mine' }).text).toBe(L('title', 'one', 'two', 'three by them', 'three by me', 'four', 'five', 'end'));
  });
  it('handles deletion against edit, insertions at the same place, and empty inputs', () => {
    const del = merge3(base, L('title', 'one', 'three', 'four', 'five', 'end'), L('title', 'one', 'two changed', 'three', 'four', 'five', 'end'));
    expect(del.conflicts).toBe(1);
    expect(del.regions.find((r) => r.kind === 'conflict')).toMatchObject({ mine: [], base: ['two'], theirs: ['two changed'] });
    const ins = merge3(L('a', 'b'), L('a', 'mine 1', 'shared', 'b'), L('a', 'theirs 1', 'shared', 'b'));
    expect(ins.regions.map((r) => r.kind)).toEqual(['same', 'conflict', 'same']);
    expect(ins.regions[1]).toMatchObject({ mine: ['mine 1'], theirs: ['theirs 1'], base: [] });
    expect((ins.regions[2] as any).lines).toEqual(['shared', 'b']);
    expect(mergedText(merge3('', 'x\n', '')).text).toBe('x\n');
    expect(merge3('', 'x\n', 'y\n').conflicts).toBe(1);
    expect(mergedText(merge3('', '', '')).text).toBe('');
  });
  it('keeps separate conflicts separate and merges what lies between', () => {
    const big = Array.from({ length: 40 }, (_, i) => `line ${i}`);
    const mine = big.slice(); mine[3] = 'mine 3'; mine[20] = 'mine only'; mine[35] = 'mine 35';
    const theirs = big.slice(); theirs[3] = 'theirs 3'; theirs[10] = 'theirs only'; theirs[35] = 'theirs 35';
    const m = merge3(L(...big), L(...mine), L(...theirs));
    expect([m.conflicts, m.auto.mine, m.auto.theirs]).toEqual([2, 1, 1]);
    const want = big.slice(); want[3] = 'mine 3'; want[10] = 'theirs only'; want[20] = 'mine only'; want[35] = 'theirs 35';
    expect(mergedText(m, { 0: 'mine', 1: 'theirs' }).text).toBe(L(...want));
  });
});

describe('moved lines', () => {
  it('pairs a block removed in one place with the same block added in another', () => {
    const fn = ['function total(items) {', '  let sum = 0;', '  for (const it of items) sum += it.price;', '  return sum;', '}'];
    const stay = Array.from({ length: 8 }, (_, i) => `const value${i} = ${i};`);
    const left = L('const a = 1;', ...fn, ...stay, 'export { a };');
    const right = L('const a = 1;', ...stay, ...fn, 'export { a };');
    const d = computeDiff(left, right);
    const moves = findMoves(d, splitLines(left), splitLines(right));
    expect(moves.list).toEqual([{ id: 0, leftStart: 1, rightStart: 9, count: 5 }]);
    expect([...moves.left.keys()]).toEqual([1, 2, 3, 4, 5]);
    expect([...moves.right.keys()]).toEqual([9, 10, 11, 12, 13]);
  });
  it('ignores short one-line coincidences and unchanged text', () => {
    const left = L('if (a) {', '  x();', '}', 'keep', 'if (b) {', '  y();', '}');
    const right = L('if (a) {', '  x();', 'keep', 'if (b) {', '  y();', '}', '}');
    expect(findMoves(computeDiff(left, right), splitLines(left), splitLines(right)).list).toEqual([]);
    expect(findMoves(computeDiff(left, left), splitLines(left), splitLines(left)).list).toEqual([]);
    const long = 'const configuration = loadConfiguration(process.env.CONFIG_PATH);';
    const a = L(long, 'alpha', 'beta', 'gamma'), b = L('alpha', 'beta', 'gamma', long);
    expect(findMoves(computeDiff(a, b), splitLines(a), splitLines(b)).list).toHaveLength(1);
  });
  it('respects the whitespace option', () => {
    const left = L('  first moved line here', '  second moved line here', 'stay 1', 'stay 2', 'stay 3');
    const right = L('stay 1', 'stay 2', 'stay 3', '      first moved line here', '      second moved line here');
    const d = computeDiff(left, right);
    expect(findMoves(d, splitLines(left), splitLines(right)).list).toHaveLength(1);
  });
});

import { paintLine, parseColorized } from './_diffColour';
describe('syntax colours in diff rows', () => {
  it('parses Monaco colorize output into lines of segments', () => {
    const html = '<span class="mtk6">const</span><span class="mtk1">&#160;a&#160;=&#160;</span><span class="mtk7">1</span><span class="mtk1">;</span><br/><span class="mtk5 mtki">//&#160;x&#160;&lt;&#160;y&#160;&amp;&amp;&#160;z</span><br/>';
    expect(parseColorized(html)).toEqual([
      [{ text: 'const', cls: 'mtk6' }, { text: ' a = ', cls: 'mtk1' }, { text: '1', cls: 'mtk7' }, { text: ';', cls: 'mtk1' }],
      [{ text: '// x < y && z', cls: 'mtk5 mtki' }],
      [],
    ]);
  });
  it('overlays changed words on the colours, and falls back to plain text when they do not fit the line', () => {
    const segs = [{ text: 'const', cls: 'mtk6' }, { text: ' a = ', cls: 'mtk1' }, { text: '12', cls: 'mtk7' }, { text: ';', cls: 'mtk1' }];
    const spans = [{ text: 'const a = ', changed: false }, { text: '12', changed: true }, { text: ';', changed: false }];
    expect(paintLine('const a = 12;', segs, spans)).toEqual([
      { text: 'const', cls: 'mtk6', changed: false }, { text: ' a = ', cls: 'mtk1', changed: false }, { text: '12', cls: 'mtk7', changed: true }, { text: ';', cls: 'mtk1', changed: false }]);
    expect(paintLine('const a = 12;', segs, [{ text: 'const a', changed: false }, { text: ' = 1', changed: true }, { text: '2;', changed: false }]).map((p) => `${p.text}|${p.cls}|${p.changed ? 1 : 0}`))
      .toEqual(['const|mtk6|0', ' a|mtk1|0', ' = |mtk1|1', '1|mtk7|1', '2|mtk7|0', ';|mtk1|0']);
    expect(paintLine('\tconst a = 12;', segs, null)).toEqual([{ text: '\tconst a = 12;', cls: '', changed: false }]);
    expect(paintLine('plain', undefined, null)).toEqual([{ text: 'plain', cls: '', changed: false }]);
    expect(paintLine('', [], null)).toEqual([]);
  });
});
