import { describe, expect, it } from 'vitest';
import { STYLES, looksUpsideDown, smallCaps, stylize, toPlain, upsideDown, type Style } from './fancy';
import { CASES, convertCase, tokens } from './case';
import { formatLorem, lorem } from './lorem';
import { seededRandom } from './lines';

describe('fancy text', () => {
  it('maps letters and digits to the Unicode mathematical alphabets', () => {
    expect(stylize('Ab1', 'bold')).toBe('\u{1D400}\u{1D41B}\u{1D7CF}');
    expect(stylize('h', 'italic')).toBe('ℎ');
    expect(stylize('BeZ', 'script')).toBe('ℬℯ\u{1D4B5}');
    expect(stylize('CR', 'doubleStruck')).toBe('ℂℝ');
    expect(stylize('Aa0 9', 'circled')).toBe('Ⓐⓐ⓪ ⑨');
    expect(stylize('ab', 'strike')).toBe('a\u0336b\u0336');
    expect(smallCaps('Hello fix')).toBe('Hᴇʟʟᴏ ꜰɪx');
    expect(stylize('a!', 'fullWidth')).toBe('ａ!');
  });
  it('flips text upside down and back', () => {
    expect(upsideDown('ab')).toBe('qɐ');
    const flipped = upsideDown('Hello, World? 69');
    expect(looksUpsideDown(flipped)).toBe(true);
    expect(looksUpsideDown('Hello')).toBe(false);
    expect(toPlain(flipped)).toBe('Hello, World? 69');
  });
  it('turns every style back into plain text', () => {
    const lossy = new Set<Style>(['upsideDown', 'circledDark', 'squared', 'squaredDark', 'smallCaps']);
    for (const style of Object.keys(STYLES) as Style[]) {
      if (lossy.has(style)) continue;
      expect(toPlain(stylize('Hello World 123', style), 'no'), style).toBe('Hello World 123');
    }
    expect(toPlain(stylize('Hello', 'squared'), 'no')).toBe('HELLO');
    expect(toPlain(smallCaps('hello'), 'no')).toBe('hello');
    expect(toPlain('café — ok', 'no')).toBe('café — ok');
  });
});

describe('case converter', () => {
  it('splits identifiers into words', () => {
    expect(tokens('parseHTTPResponse_v2-final draft')).toEqual(['parse', 'HTTP', 'Response', 'v2', 'final', 'draft']);
  });
  it('converts to every case', () => {
    const s = 'the quick brown-fox jumpsOver';
    expect(convertCase(s, 'camel')).toBe('theQuickBrownFoxJumpsOver');
    expect(convertCase(s, 'pascal')).toBe('TheQuickBrownFoxJumpsOver');
    expect(convertCase(s, 'snake')).toBe('the_quick_brown_fox_jumps_over');
    expect(convertCase(s, 'constant')).toBe('THE_QUICK_BROWN_FOX_JUMPS_OVER');
    expect(convertCase(s, 'kebab')).toBe('the-quick-brown-fox-jumps-over');
    expect(convertCase(s, 'train')).toBe('The-Quick-Brown-Fox-Jumps-Over');
    expect(convertCase(s, 'dot')).toBe('the.quick.brown.fox.jumps.over');
    expect(convertCase('a tale of two cities: the end', 'title')).toBe('A Tale of Two Cities: The End');
    expect(convertCase('hello WORLD. it is i! ok', 'sentence')).toBe('Hello world. It is I! Ok');
    expect(convertCase("don't stop", 'capitalized')).toBe("Don't Stop");
    expect(convertCase('Hello', 'inverse')).toBe('hELLO');
    expect(convertCase('hello', 'alternating')).toBe('hElLo');
    expect(convertCase('first line\nsecond line', 'camel')).toBe('firstLine\nsecondLine');
    expect(Object.keys(CASES).length).toBeGreaterThanOrEqual(14);
  });
});

describe('lorem ipsum', () => {
  it('makes the requested amount', () => {
    expect(lorem({ unit: 'paragraphs', count: 3, classic: true })).toHaveLength(3);
    expect(lorem({ unit: 'paragraphs', count: 1, classic: true })[0]).toMatch(/^Lorem ipsum dolor sit amet, consectetur adipiscing elit\. /);
    expect(lorem({ unit: 'words', count: 12, classic: true })[0].split(' ')).toHaveLength(12);
    expect(lorem({ unit: 'words', count: 3, classic: true })[0]).toBe('Lorem ipsum dolor');
    expect(lorem({ unit: 'sentences', count: 5 })[0].match(/\./g)).toHaveLength(5);
    expect(lorem({ unit: 'list', count: 4 })).toHaveLength(4);
  });
  it('makes text of an exact number of characters', () => {
    for (const count of [1, 2, 10, 56, 57, 58, 160, 255, 1000]) {
      for (const classic of [true, false]) {
        const [t] = lorem({ unit: 'characters', count, classic, random: seededRandom(`c${count}`) });
        expect(t, `${count}`).toHaveLength(count);
        if (count > 1) expect(t).toMatch(/[^\s,]\.$/);
      }
    }
    expect(lorem({ unit: 'characters', count: 11, classic: true })[0]).toBe('Lorem ipsu.');
  });
  it('repeats for the same seed and formats output', () => {
    const a = lorem({ unit: 'paragraphs', count: 2, random: seededRandom('s') });
    expect(a).toEqual(lorem({ unit: 'paragraphs', count: 2, random: seededRandom('s') }));
    expect(formatLorem(['a', 'b'], 'paragraphs', 'html')).toBe('<p>a</p>\n<p>b</p>');
    expect(formatLorem(['a', 'b'], 'list', 'markdown')).toBe('- a\n- b');
    expect(formatLorem(['a', 'b'], 'paragraphs', 'text')).toBe('a\n\nb');
  });
});
