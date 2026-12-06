import { describe, expect, it } from 'vitest';
import { adjacentRepeats, countText, duration, frequency, paragraphsOf, repeatedPhrases, sentencesOf, wordsOf } from './stats';

describe('text statistics', () => {
  it('counts words, including contractions and hyphenated words', () => {
    expect(wordsOf("Don't stop the well-known show, it's 2024!")).toEqual(["Don't", 'stop', 'the', 'well-known', 'show', "it's", '2024']);
    expect(wordsOf('  ')).toEqual([]);
  });
  it('splits sentences without breaking on abbreviations', () => {
    expect(sentencesOf('Dr. Smith arrived. Was he late? No! He was early...')).toHaveLength(4);
    expect(sentencesOf('One line\n\nAnother line')).toEqual(['One line', 'Another line']);
  });
  it('counts paragraphs, lines and characters', () => {
    const c = countText('Hello world.\nSecond line.\n\nNew paragraph here.');
    expect(c).toMatchObject({ words: 7, lines: 4, nonEmptyLines: 3, paragraphs: 2, sentences: 3 });
    expect(c.characters).toBe(46);
    expect(countText('héllo 👍🏽').characters).toBe(7);
    expect(countText('é').bytes).toBe(2);
    expect(paragraphsOf('a\n \n\n b ')).toEqual(['a', 'b']);
  });
  it('formats durations', () => {
    expect(duration(0.5)).toBe('30 s');
    expect(duration(3.5)).toBe('3 min 30 s');
    expect(duration(125)).toBe('2 h 5 min');
  });
  it('finds doubled words and repeated phrases', () => {
    expect(adjacentRepeats('This is the the test.\nNo repeat here. Here we go go.')).toMatchObject([{ word: 'the', line: 1 }, { word: 'go', line: 2 }]);
    expect(adjacentRepeats('The the', true)).toEqual([]);
    expect(adjacentRepeats('end. End of story')).toEqual([]);
    expect(repeatedPhrases('The quick fox. the quick dog. A quick fox.', 2, 2)).toEqual([['quick fox', 2], ['the quick', 2]]);
    expect(frequency(['b', 'a', 'b'])).toEqual([['b', 2], ['a', 1]]);
  });
});
