/**
 * WCAG 2 colour contrast, in one place for every tool that picks a text colour for a background.
 * Relative luminance uses the sRGB transfer curve; the text colour is whichever of the two candidates
 * has the higher contrast ratio with the background (the crossover for black and white is near luminance 0.18).
 */
export interface Rgb { r: number; g: number; b: number }
export type Colour = string | Rgb | readonly [number, number, number];

/** #rgb or #rrggbb (with or without #) as 0..255 channels; null when it is neither. */
export function hexToRgb(hex: string): Rgb | null {
  let h = String(hex ?? '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.replace(/./g, (c) => c + c);
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  const n = parseInt(h, 16);
  return { r: n >> 16, g: (n >> 8) & 255, b: n & 255 };
}
const toRgb = (c: Colour): Rgb => (typeof c === 'string' ? hexToRgb(c) ?? { r: 0, g: 0, b: 0 } : Array.isArray(c) ? { r: c[0], g: c[1], b: c[2] } : (c as Rgb));

/** One 0..255 sRGB channel as linear light, 0..1. */
export const linearChannel = (v: number) => { const c = Math.min(1, Math.max(0, v / 255)); return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function relativeLuminance(c: Colour): number {
  const { r, g, b } = toRgb(c);
  return 0.2126 * linearChannel(r) + 0.7152 * linearChannel(g) + 0.0722 * linearChannel(b);
}

/** WCAG contrast ratio, 1 to 21. */
export function contrastRatio(a: Colour, b: Colour): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The candidate text colour with the higher contrast on `bg`; the dark one wins a tie. */
export function pickReadable<D extends string, L extends string>(bg: Colour, dark: D, light: L): D | L {
  return contrastRatio(bg, dark) >= contrastRatio(bg, light) ? dark : light;
}
