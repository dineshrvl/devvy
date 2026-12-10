/** Logic behind the colour picker view. Kept free of React so it can be tested. */
import { colorFormats, contrast, type ColorFormats } from '~/tools/devkit/_color';

export interface Oklch { l: number; c: number; h: number }
export interface Picked extends ColorFormats { input: string; ok: Oklch; onWhite: { ratio: number; apca: number }; onBlack: { ratio: number; apca: number } }

/** Everything the view shows for one colour. Accepts any CSS colour. */
export async function describeColour(input: string): Promise<Picked> {
  const { converter, parse } = await import('culori');
  const f = await colorFormats(input);
  let s = input.trim();
  if (/^[0-9a-f]{3,8}$/i.test(s)) s = `#${s}`;
  const o = converter('oklch')(parse(s) ?? parse(f.hex)!)!;
  const w = await contrast(f.hex.slice(0, 7), '#ffffff'), k = await contrast(f.hex.slice(0, 7), '#000000');
  return { ...f, input, ok: { l: o.l, c: o.c ?? 0, h: o.h ?? 0 }, onWhite: { ratio: w.ratio, apca: w.apca }, onBlack: { ratio: k.ratio, apca: k.apca } };
}
export const oklchCss = ({ l, c, h }: Oklch) => `oklch(${+(l * 100).toFixed(2)}% ${+c.toFixed(4)} ${+h.toFixed(2)})`;

/** Most chroma an sRGB or P3 screen can show at this lightness and hue, found by bisection. */
export async function maxChroma(l: number, h: number, gamut: 'rgb' | 'p3' = 'rgb'): Promise<number> {
  const { inGamut } = await import('culori');
  const ok = inGamut(gamut);
  let lo = 0, hi = 0.5;
  for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (ok({ mode: 'oklch', l, c: mid, h })) lo = mid; else hi = mid; }
  return lo;
}

/** A CSS gradient showing what one OKLCH slider changes, sampled so it is right in every browser. */
export async function sliderTrack(v: Oklch, axis: keyof Oklch, max: number, steps = 24): Promise<string> {
  const { formatHex, toGamut, displayable } = await import('culori');
  const map = toGamut('rgb', 'oklch'), fit = (c: any) => (displayable(c) ? c : map(c));
  const stops = Array.from({ length: steps + 1 }, (_, i) => formatHex(fit({ mode: 'oklch', ...v, [axis]: (i / steps) * max })));
  return `linear-gradient(to right, ${stops.join(', ')})`;
}

const KEY = 'devvy:colour-picker:recent';
export function pushRecent(list: string[], hex: string, cap = 24): string[] {
  const h = hex.toLowerCase();
  return [h, ...list.filter((x) => x !== h)].slice(0, cap);
}
export function loadRecent(): string[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && /^#[0-9a-f]{6,8}$/i.test(x)) : []; } catch { return []; }
}
export function saveRecent(list: string[]) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* storage blocked */ } }

/** Why the screen eyedropper cannot be used here, or '' when it can. */
export function eyeDropperProblem(w: any = globalThis): string {
  if (typeof w?.EyeDropper === 'function') return '';
  return 'This browser has no screen eyedropper. It is available in Chrome, Edge and Opera on desktop; Safari and Firefox do not have it yet. You can still pick from an image below, use the system colour dialog or type any CSS colour.';
}
