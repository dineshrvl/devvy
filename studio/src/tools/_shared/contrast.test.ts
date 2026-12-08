import { describe, expect, it } from 'vitest';
import { contrastRatio, pickReadable, relativeLuminance } from './contrast';
import { onAccent } from '../business/_docs';
import { parseHex, readableOn } from '../design/_lib';

describe('WCAG contrast', () => {
  it('measures luminance on the sRGB curve and the contrast ratio', () => {
    expect(relativeLuminance('#000')).toBe(0);
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 6);
    expect(relativeLuminance('#808080')).toBeCloseTo(0.2159, 3);
    expect(contrastRatio('#000', '#fff')).toBeCloseTo(21, 6);
    expect(contrastRatio('#777', '#fff')).toBeCloseTo(4.48, 2);
  });
  it('picks dark text on mid-greys, where it has the higher contrast', () => {
    for (const g of ['#848484', '#919191', '#a6a6a6', '#a1a1aa']) {
      expect(pickReadable(g, '#000000', '#ffffff'), g).toBe('#000000');
      expect(contrastRatio(g, '#000000')).toBeGreaterThan(contrastRatio(g, '#ffffff'));
      expect(readableOn(parseHex(g)), g).toBe('#111111');
      expect(onAccent(g), g).toBe('#111827');
    }
    expect(pickReadable('#595959', '#000000', '#ffffff')).toBe('#ffffff');
    expect(pickReadable('#1d4ed8', '#111111', '#ffffff')).toBe('#ffffff');
  });
});
