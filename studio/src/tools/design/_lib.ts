/** Helpers shared by the design screens. Pure, no DOM access at import time. */
import type { Output } from '~/core/types';

export interface Rgb { r: number; g: number; b: number }

/** Parse #rgb, #rrggbb or #rrggbbaa (alpha ignored). Throws a plain error for anything else. */
export function parseHex(value: unknown, label = 'Colour'): Rgb {
  const s = String(value ?? '').trim().replace(/^#/, '');
  const full = s.length === 3 || s.length === 4 ? s.split('').map((c) => c + c).join('') : s;
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(full)) throw new Error(`${label} must be a hex colour such as #3b82f6.`);
  return { r: parseInt(full.slice(0, 2), 16), g: parseInt(full.slice(2, 4), 16), b: parseInt(full.slice(4, 6), 16) };
}

const clamp255 = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
export const toHex = ({ r, g, b }: Rgb) => '#' + [r, g, b].map((n) => clamp255(n).toString(16).padStart(2, '0')).join('');
/** Normalised lower-case #rrggbb. */
export const hex = (value: unknown, label?: string) => toHex(parseHex(value, label));
/** rgb(r g b / a) with the alpha trimmed to two decimals. */
export function rgba(value: unknown, alpha: number, label?: string): string {
  const { r, g, b } = parseHex(value, label);
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 100) / 100;
  return a >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${a})`;
}
/** Mix towards white (amount > 0) or black (amount < 0). Amount is -1..1. */
export function shade(c: Rgb, amount: number): Rgb {
  const t = amount > 0 ? 255 : 0, k = Math.abs(amount);
  return { r: c.r + (t - c.r) * k, g: c.g + (t - c.g) * k, b: c.b + (t - c.b) * k };
}
export function rgbToHsl({ r, g, b }: Rgb): { h: number; s: number; l: number } {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
  const l = (max + min) / 2;
  if (!d) return { h: 0, s: 0, l: l * 100 };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  h = (h * 60 + 360) % 360;
  return { h, s: s * 100, l: l * 100 };
}
export function hslToRgb(h: number, s: number, l: number): Rgb {
  const S = s / 100, L = l / 100;
  const c = (1 - Math.abs(2 * L - 1)) * S, hp = (((h % 360) + 360) % 360) / 60, x = c * (1 - Math.abs((hp % 2) - 1));
  const [r, g, b] = hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
  const m = L - c / 2;
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}
/** WCAG relative luminance, 0..1. */
export function luminance({ r, g, b }: Rgb): number {
  const f = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
/** Black or white, whichever reads better on the colour. */
export const readableOn = (c: Rgb) => (luminance(c) > 0.4 ? '#111111' : '#ffffff');

/** Small deterministic generator (mulberry32) so a "variation" slider always gives the same result. */
export function rng(seed: number): () => number {
  let a = (Math.floor(seed) >>> 0) + 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const round = (n: number, d = 2) => { const k = 10 ** d; return Math.round(n * k) / k; };
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A full document for the sandboxed preview frame. */
export function previewDoc(css: string, body: string, bodyCss = 'background:#f4f4f5'): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box}html,body{height:100%;margin:0}
body{display:grid;place-items:center;padding:24px;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#18181b;${bodyCss}}
${css}
</style></head><body>${body}</body></html>`;
}

/** Preview and CSS tabs. Copy on the preview tab also gives the CSS. */
export function cssResult(css: string, html: string, extra: { title: string; output: Output }[] = [], filename = 'style.css'): Output {
  return { kind: 'multi', parts: [
    { title: 'Preview', output: { kind: 'html', html, source: css, filename } },
    { title: 'CSS', output: { kind: 'code', language: 'css', value: css, filename } },
    ...extra,
  ] };
}

/** Swatch grid document used by the colour tools. */
export function swatchDoc(groups: { title?: string; colours: { hex: string; label?: string }[] }[]): string {
  const body = groups.map((g) => `${g.title ? `<h2>${esc(g.title)}</h2>` : ''}<div class="row">${g.colours.map((c) => {
    const fg = readableOn(parseHex(c.hex));
    return `<div class="sw" style="background:${c.hex};color:${fg}"><b>${esc(c.label ?? '')}</b><span>${c.hex}</span></div>`;
  }).join('')}</div>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box}body{margin:0;padding:16px;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#fafafa;color:#18181b}
h2{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#71717a;margin:14px 0 6px;font-weight:600}h2:first-child{margin-top:0}
.row{display:flex;flex-wrap:wrap;border-radius:10px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.12)}
.sw{flex:1 1 84px;min-height:96px;padding:10px;display:flex;flex-direction:column;justify-content:flex-end;font-size:11px;font-family:ui-monospace,Menlo,monospace}
.sw b{font-family:system-ui,sans-serif;font-weight:600;font-size:11px;opacity:.9}
</style></head><body>${body}</body></html>`;
}

/** Compact, quote-safe data URI for an SVG (not base64, so it stays readable and small). */
export function svgToDataUri(svg: string): string {
  const s = svg.replace(/\s*\n\s*/g, ' ').replace(/>\s+</g, '><').trim().replace(/"/g, "'");
  return 'data:image/svg+xml,' + s.replace(/%/g, '%25').replace(/#/g, '%23').replace(/</g, '%3C').replace(/>/g, '%3E').replace(/\{/g, '%7B').replace(/\}/g, '%7D');
}
