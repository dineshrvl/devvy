import { describe, expect, it } from 'vitest';
import { BLANKS, captionBar, classicTexts, fitSize, hitText, layoutText, type Measure, memeSize, memeText, newMeme, wrap } from './_meme';
import { findEntry } from '~/core/registry';

/** Every character is half the font size wide. */
const measure: Measure = (s, font) => s.length * Number(/(\d+(?:\.\d+)?)px/.exec(font)![1]) * 0.5;

describe('meme layout', () => {
  it('wraps words and keeps line breaks', () => {
    expect(wrap((s) => s.length, 'one two three four', 9)).toEqual(['one two', 'three', 'four']);
    expect(wrap((s) => s.length, 'a\nb', 100)).toEqual(['a', 'b']);
  });

  it('fitSize shrinks long text but never below the minimum', () => {
    const at = (s: string, px: number) => s.length * px * 0.5;
    expect(fitSize(at, 'short', 1000, 80, 20)).toBe(80);
    const long = 'this is a much longer top line that will not fit at the starting size';
    const px = fitSize(at, long, 400, 80, 20);
    expect(px).toBeLessThan(80); expect(px).toBeGreaterThanOrEqual(20);
    expect(fitSize(at, 'x'.repeat(500), 100, 80, 20)).toBe(20);
  });

  it('classic memes have top and bottom text, caption memes a bar above the picture', () => {
    const t = classicTexts('TOP', 'BOTTOM');
    expect(t.map((x) => x.y)).toEqual([12, 88]);
    const classic = newMeme('classic');
    expect(memeSize(measure, classic, 800, 600)).toMatchObject({ w: 800, h: 600, top: 0 });
    const caption = newMeme('caption');
    const s = memeSize(measure, caption, 800, 600);
    expect(s.top).toBeGreaterThan(0);
    expect(s.h).toBe(600 + s.top);
    expect(captionBar(measure, { ...caption, caption: '  ' }, 800).h).toBe(0);
    // more text, taller bar
    expect(captionBar(measure, { ...caption, caption: 'word '.repeat(60) }, 800).h).toBeGreaterThan(s.top);
  });

  it('text boxes sit where placed and can be hit-tested for dragging', () => {
    const t = memeText({ text: 'Hello', x: 50, y: 50 });
    const l = layoutText(measure, t, 1000, 1000);
    expect(l.box.x + l.box.w / 2).toBeCloseTo(500);
    expect(l.box.y + l.box.h / 2).toBeCloseTo(500);
    const meme = { ...newMeme('classic'), texts: [t] };
    expect(hitText(measure, meme, 1000, 1000, 0, 500, 500)).toBe(t.id);
    expect(hitText(measure, meme, 1000, 1000, 0, 5, 5)).toBeNull();
  });

  it('bundled blanks are drawn here, with no picture files', () => {
    expect(BLANKS.length).toBeGreaterThan(0);
    for (const b of BLANKS) {
      expect(b.draw.toString()).not.toMatch(/\.(png|jpe?g|gif|webp)|https?:|drawImage/);
      expect(b.texts().length).toBeGreaterThan(0);
      expect(b.w).toBeGreaterThan(0); expect(b.h).toBeGreaterThan(0);
    }
  });

  it('meme pages resolve to the meme maker', () => {
    for (const id of ['meme-maker', 'meme-generator', 'gif-meme-maker', 'caption-meme']) expect(findEntry(id)?.tool.id, id).toBe('meme-maker');
  });
});
