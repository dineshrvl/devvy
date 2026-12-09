// Run functions of css-generators.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { type OptValues, type Output, type RunContext } from '~/core/types';
import { cssResult, esc, hex, parseHex, previewDoc, rgba, rng, round, shade, svgToDataUri, toHex, readableOn } from './_lib';
import { gradientValue, meshGradient, type GradientStop, type GradientSpec } from './css-generators';
const px = (n: number) => (n === 0 ? '0' : `${round(n)}px`);

function gradientFromOpt(opt: OptValues): GradientSpec {
  const n = Number(opt.count);
  const stops: GradientStop[] = [];
  for (let i = 1; i <= n; i++) stops.push({ color: hex(opt[`c${i}`], `Stop ${i}`), pos: opt.custom || opt.repeating ? Number(opt[`p${i}`]) : undefined });
  if (stops[0].pos !== undefined) stops.sort((a, b) => a.pos! - b.pos!);
  return { type: opt.type, angle: Number(opt.angle), shape: opt.shape, x: Number(opt.x), y: Number(opt.y), repeating: !!opt.repeating, stops };
}

/* ---------- gradient colour spaces and easing ---------- */

export type GradientSpace = 'srgb' | 'srgb-linear' | 'oklab' | 'oklch' | 'lab' | 'lch' | 'hsl';
export type HueArc = 'shorter' | 'longer' | 'increasing' | 'decreasing';
export type Easing = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'sine' | 'cubic-in' | 'cubic-out' | 'smoothstep' | 'steps';
const POLAR = new Set<GradientSpace>(['oklch', 'lch', 'hsl']);
const CULORI_MODE: Record<GradientSpace, string> = { srgb: 'rgb', 'srgb-linear': 'lrgb', oklab: 'oklab', oklch: 'oklch', lab: 'lab', lch: 'lch', hsl: 'hsl' };

/** Easing curves, 0..1 in and out. "steps" holds each band flat (posterised). */
export function ease(kind: Easing, t: number, steps = 5): number {
  const x = Math.max(0, Math.min(1, t));
  switch (kind) {
    case 'ease-in': return x * x;
    case 'ease-out': return 1 - (1 - x) * (1 - x);
    case 'ease-in-out': return x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x);
    case 'sine': return (1 - Math.cos(Math.PI * x)) / 2;
    case 'cubic-in': return x ** 3;
    case 'cubic-out': return 1 - (1 - x) ** 3;
    case 'smoothstep': return x * x * (3 - 2 * x);
    case 'steps': { const n = Math.max(2, Math.round(steps)); return Math.min(n - 1, Math.floor(x * n)) / (n - 1); }
    default: return x;
  }
}

/** The "in <space>" clause modern browsers accept inside a gradient function. Empty for plain sRGB. */
export function interpolationClause(space: GradientSpace, hue: HueArc = 'shorter'): string {
  if (space === 'srgb') return '';
  return `in ${space}${POLAR.has(space) && hue !== 'shorter' ? ` ${hue} hue` : ''}`;
}
/** Gradient value using the browser's own interpolation in the given space (CSS Color 4). */
export function gradientValueIn(g: GradientSpec, space: GradientSpace, hue: HueArc = 'shorter'): string {
  const clause = interpolationClause(space, hue);
  const v = gradientValue(g);
  if (!clause) return v;
  // The clause sits at the end of the first argument: "135deg in oklch", "circle at 50% 50% in oklch".
  const i = v.indexOf(',');
  return `${v.slice(0, i)} ${clause}${v.slice(i)}`;
}

/**
 * Sample a gradient in a colour space with an easing curve and return plain sRGB stops, which every browser draws
 * the same way. Easing is applied between each pair of neighbouring stops.
 */
export async function sampledStops(stops: GradientStop[], o: { space: GradientSpace; hue?: HueArc; easing?: Easing; samples?: number; steps?: number }): Promise<GradientStop[]> {
  if (stops.length < 2) throw new Error('A gradient needs at least two colour stops.');
  const culori: any = await import('culori');
  const fix = { longer: culori.fixupHueLonger, increasing: culori.fixupHueIncreasing, decreasing: culori.fixupHueDecreasing, shorter: culori.fixupHueShorter }[o.hue ?? 'shorter'];
  const n = Math.max(2, Math.min(64, Math.round(o.samples ?? 12))), easing = o.easing ?? 'linear';
  const pos = stops.map((s, i) => s.pos ?? (i / (stops.length - 1)) * 100);
  const out: GradientStop[] = [];
  const map = culori.toGamut('rgb', 'oklch'), fit = (c: any) => (culori.displayable(c) ? c : map(c));
  const exact = (c: string) => culori.formatHex(c) as string;
  for (let i = 0; i < stops.length - 1; i++) {
    const mix = culori.interpolate([stops[i].color, stops[i + 1].color], CULORI_MODE[o.space], POLAR.has(o.space) ? { h: { fixup: fix } } : undefined);
    if (easing === 'steps') {
      // Hard-edged bands: each band is one colour from start to end.
      const bands = Math.max(2, Math.round(o.steps ?? 5));
      for (let k = 0; k < bands; k++) {
        const c = k === 0 ? exact(stops[i].color) : k === bands - 1 ? exact(stops[i + 1].color) : culori.formatHex(fit(mix(k / (bands - 1))));
        out.push({ color: c, pos: pos[i] + ((pos[i + 1] - pos[i]) * k) / bands }, { color: c, pos: pos[i] + ((pos[i + 1] - pos[i]) * (k + 1)) / bands });
      }
      continue;
    }
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const t = k / n;
      // The ends are the stops themselves, untouched by a round trip through the blend space.
      out.push({ color: k === 0 ? exact(stops[i].color) : k === n ? exact(stops[i + 1].color) : culori.formatHex(fit(mix(ease(easing, t)))), pos: pos[i] + (pos[i + 1] - pos[i]) * t });
    }
  }
  return out;
}

/* ---------- shadows ---------- */

export interface ShadowSpec { x: number; y: number; blur: number; spread: number; color: string; opacity: number; inset?: boolean; layers: number }

/** One shadow, or several that grow smoothly up to the requested offset for a softer look. */
export function boxShadowValue(s: ShadowSpec): string {
  const n = Math.max(1, Math.round(s.layers));
  const parts: string[] = [];
  for (let i = 1; i <= n; i++) {
    const f = n === 1 ? 1 : 2 ** (i - n);
    const alpha = n === 1 ? s.opacity : s.opacity / Math.sqrt(n);
    parts.push(`${s.inset ? 'inset ' : ''}${px(s.x * f)} ${px(s.y * f)} ${px(s.blur * f)} ${px(s.spread * f)} ${rgba(s.color, alpha, 'Shadow colour')}`);
  }
  return parts.join(',\n    ');
}

export interface SmoothShadowSpec { layers: number; x: number; y: number; blur: number; spread: number; color: string; opacity: number; curve: Easing; inset?: boolean; reverse?: boolean }
/**
 * Layered "smooth" shadow: several shadows whose distance and blur follow an easing curve, so the edge near the
 * object is tight and dark and the far edge is wide and faint, the way a real soft light falls off.
 * `opacity` is the strength of the strongest layer. With `reverse` the closest layer is the strongest.
 */
export function smoothShadowLayers(s: SmoothShadowSpec): { x: number; y: number; blur: number; spread: number; alpha: number }[] {
  const n = Math.max(1, Math.min(12, Math.round(s.layers)));
  return Array.from({ length: n }, (_, i) => {
    const t = (i + 1) / n, k = n === 1 ? 1 : ease(s.curve, t), a = n === 1 ? 1 : s.reverse ? (n - i) / n : t;
    return { x: round(s.x * k), y: round(s.y * k), blur: round(s.blur * k), spread: round(s.spread * k), alpha: Math.round(s.opacity * a * 1000) / 1000 };
  });
}
export function smoothShadowValue(s: SmoothShadowSpec): string {
  const { r, g, b } = parseHex(s.color, 'Shadow colour');
  return smoothShadowLayers(s).map((l) => `${s.inset ? 'inset ' : ''}${px(l.x)} ${px(l.y)} ${px(l.blur)} ${px(l.spread)} rgba(${r}, ${g}, ${b}, ${l.alpha})`).join(',\n    ');
}
/** Five elevation levels from one smooth shadow, as CSS custom properties. */
export function elevationScale(s: SmoothShadowSpec): string {
  const levels: [string, number][] = [['xs', 0.12], ['sm', 0.25], ['md', 0.5], ['lg', 1], ['xl', 1.8]];
  return `:root {\n${levels.map(([name, k]) => `  --shadow-${name}:\n    ${smoothShadowValue({ ...s, x: s.x * k, y: s.y * k, blur: s.blur * k, spread: s.spread * k, layers: Math.max(2, Math.round(s.layers * Math.min(1, 0.4 + k * 0.6))) })};`).join('\n')}\n}`;
}

export type TextShadowStyle = 'drop' | 'glow' | 'long' | 'outline';
export function textShadowValue(o: { style: TextShadowStyle; x: number; y: number; blur: number; color: string; opacity: number; depth: number }): string {
  const c = rgba(o.color, o.opacity, 'Shadow colour');
  if (o.style === 'drop') return `${px(o.x)} ${px(o.y)} ${px(o.blur)} ${c}`;
  if (o.style === 'glow') { const b = Math.max(2, o.blur); return [0.25, 0.5, 1, 2].map((k) => `0 0 ${px(b * k)} ${c}`).join(', '); }
  if (o.style === 'outline') {
    const w = Math.max(1, Math.round(o.depth));
    const out: string[] = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (dx || dy) out.push(`${px(dx * w)} ${px(dy * w)} 0 ${c}`);
    return out.join(', ');
  }
  const sx = Math.sign(o.x), sy = Math.sign(o.y);
  const depth = Math.max(1, Math.round(o.depth));
  if (!sx && !sy) throw new Error('Set a horizontal or vertical offset to give the long shadow a direction.');
  return Array.from({ length: depth }, (_, i) => `${px(sx * (i + 1))} ${px(sy * (i + 1))} 0 ${c}`).join(', ');
}

/* ---------- border radius ---------- */

export function cornerRadius(tl: number, tr: number, br: number, bl: number, unit: string): string {
  const v = [tl, tr, br, bl];
  if (v.every((n) => n === v[0])) return v[0] === 0 ? '0' : `${v[0]}${unit}`;
  return v.map((n) => (n === 0 ? '0' : `${n}${unit}`)).join(' ');
}
/** Eight-value radius: each slider is where the curve meets that edge, as a percentage along it. */
export function organicRadius(top: number, right: number, bottom: number, left: number): string {
  return `${top}% ${100 - top}% ${100 - bottom}% ${bottom}% / ${left}% ${right}% ${100 - right}% ${100 - left}%`;
}

/* ---------- blob ---------- */

/** A closed, smooth blob path inside a size x size box. */
export function blobPath(seed: number, points: number, randomness: number, size: number): string {
  const n = Math.max(3, Math.round(points));
  const rand = rng(seed);
  const c = size / 2, R = size / 2;
  const k = Math.max(0, Math.min(1, randomness));
  const pts = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    const r = R * (1 - k * 0.6 * rand());
    return [c + Math.cos(a) * r, c + Math.sin(a) * r] as const;
  });
  const at = (i: number) => pts[((i % n) + n) % n];
  const f = (v: number) => String(round(v, 1));
  let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    d += ` C${f(p1[0] + (p2[0] - p0[0]) / 6)},${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)},${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])},${f(p2[1])}`;
  }
  return d + ' Z';
}

/* ---------- CSS patterns ---------- */

export type CssPattern = 'stripes' | 'dots' | 'polka' | 'grid' | 'checks' | 'diamonds' | 'crosshatch' | 'triangles';
export function cssPattern(kind: CssPattern, fg: string, bg: string, size: number, weight: number, angle = 45): string[] {
  const s = Math.max(2, size), t = Math.max(1, Math.min(weight, s - 1)), h = round(s / 2);
  switch (kind) {
    case 'stripes': return [`background: repeating-linear-gradient(${angle}deg, ${fg} 0 ${t}px, ${bg} ${t}px ${s}px);`];
    case 'dots': return [`background-color: ${bg};`, `background-image: radial-gradient(${fg} ${t}px, transparent ${t + 0.5}px);`, `background-size: ${s}px ${s}px;`];
    case 'polka': return [`background-color: ${bg};`, `background-image: radial-gradient(${fg} ${t}px, transparent ${t + 0.5}px), radial-gradient(${fg} ${t}px, transparent ${t + 0.5}px);`, `background-size: ${s}px ${s}px;`, `background-position: 0 0, ${h}px ${h}px;`];
    case 'grid': return [`background-color: ${bg};`, `background-image: linear-gradient(${fg} ${t}px, transparent ${t}px), linear-gradient(90deg, ${fg} ${t}px, transparent ${t}px);`, `background-size: ${s}px ${s}px;`];
    case 'checks': return [`background: conic-gradient(${fg} 25%, ${bg} 0 50%, ${fg} 0 75%, ${bg} 0);`, `background-size: ${s}px ${s}px;`];
    // Two layers on the same tile. The 45deg layer paints the bottom-left and top-right corner triangles (each cut
    // off at the midpoints of its two edges), the 135deg layer the other two corners. What is left bare is a square
    // standing on its point in the middle of the tile, and the four painted corners of neighbouring tiles meet to
    // make the same shape in the pattern colour. Offsetting a second 45deg layer by half a tile instead (the usual
    // recipe) fills two opposite quarters of the tile, which is a checkerboard.
    case 'diamonds': return [`background-color: ${bg};`, `background-image: linear-gradient(45deg, ${fg} 25%, transparent 25% 75%, ${fg} 75%), linear-gradient(135deg, ${fg} 25%, transparent 25% 75%, ${fg} 75%);`, `background-size: ${s}px ${s}px;`];
    case 'crosshatch': return [`background-color: ${bg};`, `background-image: repeating-linear-gradient(45deg, ${fg} 0 ${t}px, transparent ${t}px ${s}px), repeating-linear-gradient(-45deg, ${fg} 0 ${t}px, transparent ${t}px ${s}px);`];
    case 'triangles': return [`background: linear-gradient(${angle}deg, ${fg} 50%, ${bg} 50%);`, `background-size: ${s}px ${s}px;`];
  }
}

/* ---------- CSS noise ---------- */

export function noiseSvg(o: { size: number; frequency: number; octaves: number; opacity: number; type: 'fractalNoise' | 'turbulence'; mono: boolean; seed: number }): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${o.size}" height="${o.size}"><filter id="n"><feTurbulence type="${o.type}" baseFrequency="${round(o.frequency, 3)}" numOctaves="${o.octaves}" seed="${o.seed}" stitchTiles="stitch"/>${o.mono ? '<feColorMatrix type="saturate" values="0"/>' : ''}</filter><rect width="100%" height="100%" filter="url(#n)" opacity="${round(o.opacity, 2)}"/></svg>`;
}

const rule = (selector: string, lines: string[]) => `${selector} {\n${lines.map((l) => `  ${l}`).join('\n')}\n}`;
const box = (cls: string, text = '') => `<div class="${cls}">${esc(text)}</div>`;
const SIZE = 'width: 240px; height: 240px;';

export async function runGradientGenerator({ opt }: RunContext): Promise<Output> {
  const g = gradientFromOpt(opt);
  const space: GradientSpace = opt.space ?? 'srgb', easing: Easing = opt.easing ?? 'linear', hue: HueArc = opt.hue ?? 'shorter';
  const plain = space === 'srgb' && easing === 'linear';
  if (plain) {
    const css = rule('.gradient', [`background: ${g.stops[0].color};`, `background: ${gradientValue(g)};`]);
    return cssResult(css, previewDoc(`${css}\n.gradient{position:fixed;inset:0}`, box('gradient'), ''));
  }
  // Sampled stops look the same in every browser. With no easing, browsers that know CSS Color 4 get the short exact form too.
  const sampled: GradientSpec = { ...g, stops: await sampledStops(g.stops, { space, hue, easing, samples: opt.samples, steps: opt.bands }) };
  const lines = [`background: ${g.stops[0].color};`, `background: ${gradientValue(sampled)};`];
  const native = easing === 'linear' ? gradientValueIn(g, space, hue) : '';
  const css = rule('.gradient', lines) + (native ? `\n\n/* Exact blend where the browser supports "${interpolationClause(space, hue)}" (Chrome 111, Safari 16.2, Firefox 127 and later) */\n@supports (background: linear-gradient(in oklab, red, blue)) {\n${rule('  .gradient', [`  background: ${native};`])}\n}` : '');
  const compare = `<div class="pair"><div class="gradient"></div><div class="classic"></div></div>`;
  const classicCss = `.classic{background:${gradientValue(g)}}.pair{position:fixed;inset:0;display:grid;grid-template-rows:1fr 56px}.classic{position:relative}.classic::after{content:"Classic sRGB, linear";position:absolute;left:8px;top:6px;font:11px system-ui;color:#fff;text-shadow:0 1px 2px #000}`;
  return cssResult(css, previewDoc(`${rule('.gradient', lines)}\n${classicCss}`, compare, ''), [
    { title: 'Stops', output: { kind: 'table', columns: ['Position %', 'Colour'], rows: sampled.stops.map((st) => [round(st.pos ?? 0), st.color]), filename: 'gradient-stops.csv' } },
  ]);
}

export function runMeshGradientGenerator({ opt }: RunContext): Output | Promise<Output> {
  const colours = Array.from({ length: Number(opt.count) }, (_, i) => hex(opt[`c${i + 1}`], `Colour ${i + 1}`));
  const m = meshGradient(colours, hex(opt.base, 'Base colour'), opt.seed, opt.spread);
  const css = rule('.mesh', [`background-color: ${m.backgroundColor};`, `background-image:\n    ${m.backgroundImage};`]);
  return cssResult(css, previewDoc(`${css}\n.mesh{position:fixed;inset:0}`, box('mesh'), ''));
}

export function runCssShadow({ opt }: RunContext): Output | Promise<Output> {
  const smooth: SmoothShadowSpec = { layers: opt.smoothLayers ?? 6, x: opt.x, y: opt.y, blur: opt.blur, spread: opt.spread, color: opt.color, opacity: opt.opacity / 100, curve: opt.curve ?? 'cubic-in', inset: opt.inset, reverse: opt.reverse };
  const shadow = opt.mode === 'smooth' ? smoothShadowValue(smooth)
    : boxShadowValue({ x: opt.x, y: opt.y, blur: opt.blur, spread: opt.spread, color: opt.color, opacity: opt.opacity / 100, inset: opt.inset, layers: opt.layers });
  const css = rule('.shadow', [`background: ${hex(opt.fill, 'Box colour')};`, `border-radius: ${px(opt.radius)};`, `box-shadow:\n    ${shadow};`]);
  const scale = elevationScale(opt.mode === 'smooth' ? smooth : { ...smooth, layers: Math.max(2, opt.layers ?? 3), curve: 'cubic-in' });
  return cssResult(css, previewDoc(`${css}\n.shadow{${SIZE}}`, box('shadow'), `background:${hex(opt.bg, 'Page colour')}`), [
    { title: 'Elevation scale', output: { kind: 'code', language: 'css', value: `${scale}\n\n/* Use: box-shadow: var(--shadow-md); */`, filename: 'shadows.css' } },
  ]);
}

export function runTextShadowGenerator({ opt }: RunContext): Output | Promise<Output> {
  const value = textShadowValue({ style: opt.style, x: opt.x, y: opt.y, blur: opt.blur, color: opt.color, opacity: opt.opacity / 100, depth: opt.depth });
  const css = rule('.text-shadow', [`color: ${hex(opt.ink, 'Text colour')};`, `font-size: ${opt.size}px;`, `font-weight: ${opt.weight};`, `text-shadow: ${value};`]);
  return cssResult(css, previewDoc(`${css}\n.text-shadow{text-align:center;line-height:1.1}`, box('text-shadow', opt.text || 'Shadow'), `background:${hex(opt.bg, 'Page colour')}`));
}

export function runBorderRadius({ opt }: RunContext): Output | Promise<Output> {
  const value = opt.mode === 'organic' ? organicRadius(opt.top, opt.right, opt.bottom, opt.left) : cornerRadius(opt.tl, opt.tr, opt.br, opt.bl, opt.unit);
  const css = rule('.shape', [`border-radius: ${value};`]);
  return cssResult(css, previewDoc(`${css}\n.shape{width:${opt.w}px;height:${opt.h}px;max-width:100%;background:${hex(opt.fill, 'Fill')}}`, box('shape')));
}

export function runGlassmorphismGenerator({ opt }: RunContext): Output | Promise<Output> {
  const filter = `blur(${opt.blur}px) saturate(${opt.saturate}%)`;
  const css = rule('.glass', [
    `background: ${rgba(opt.tint, opt.alpha / 100, 'Tint')};`, `backdrop-filter: ${filter};`, `-webkit-backdrop-filter: ${filter};`,
    `border: 1px solid ${rgba('#ffffff', opt.border / 100)};`, `border-radius: ${px(opt.radius)};`, `box-shadow: 0 8px 32px ${rgba('#0f172a', opt.shadow / 100)};`,
  ]);
  const dark = readableOn(parseHex(opt.tint)) === '#ffffff' && opt.alpha > 50;
  const body = `<div class="blob a"></div><div class="blob b"></div><div class="blob c"></div><div class="glass"><b>Glass panel</b><p>Content behind the panel is blurred and tinted.</p></div>`;
  const extra = `.glass{position:relative;width:min(340px,90%);padding:28px;color:${dark ? '#fff' : '#0f172a'}}.glass b{font-size:18px}.glass p{margin:8px 0 0;font-size:13px;opacity:.8}
.blob{position:fixed;border-radius:50%}.a{width:220px;height:220px;background:#f43f5e;left:12%;top:14%}.b{width:260px;height:260px;background:#6366f1;right:10%;bottom:8%}.c{width:140px;height:140px;background:#facc15;left:46%;top:52%}`;
  return cssResult(css, previewDoc(`${css}\n${extra}`, body, 'background:linear-gradient(135deg,#0ea5e9,#a855f7)'));
}

export function runNeumorphismGenerator({ opt }: RunContext): Output | Promise<Output> {
  const base = parseHex(opt.base, 'Surface colour');
  const k = opt.intensity / 100, d = opt.distance;
  const dark = toHex(shade(base, -k)), light = toHex(shade(base, k));
  const inset = opt.shape === 'pressed' ? 'inset ' : '';
  const bg = opt.shape === 'concave' ? `linear-gradient(145deg, ${toHex(shade(base, -k / 2))}, ${toHex(shade(base, k / 2))})`
    : opt.shape === 'convex' ? `linear-gradient(145deg, ${toHex(shade(base, k / 2))}, ${toHex(shade(base, -k / 2))})` : toHex(base);
  const css = rule('.neu', [`background: ${bg};`, `border-radius: ${px(opt.radius)};`, `box-shadow: ${inset}${d}px ${d}px ${opt.blur}px ${dark},\n    ${inset}-${d}px -${d}px ${opt.blur}px ${light};`]);
  return cssResult(css, previewDoc(`${css}\n.neu{${SIZE}}`, box('neu'), `background:${toHex(base)}`));
}

export function runNeoBrutalismGenerator({ opt }: RunContext): Output | Promise<Output> {
  const fill = hex(opt.fill, 'Fill'), ink = hex(opt.ink, 'Border and shadow');
  const card = opt.element === 'card';
  const lines = [`background: ${fill};`, `color: ${readableOn(parseHex(fill))};`, `border: ${opt.border}px solid ${ink};`, `border-radius: ${px(opt.radius)};`,
    `box-shadow: ${px(opt.x)} ${px(opt.y)} 0 ${ink};`, card ? 'padding: 24px;' : 'padding: 12px 24px;', `font-weight: ${card ? 500 : 800};`];
  let css = '';
  if (opt.press) {
    lines.push('transition: transform 0.1s ease, box-shadow 0.1s ease;');
    if (!card) lines.push('cursor: pointer;');
    css = '\n\n' + rule('.brutal:hover', [`transform: translate(${px(opt.x / 2)}, ${px(opt.y / 2)});`, `box-shadow: ${px(opt.x / 2)} ${px(opt.y / 2)} 0 ${ink};`])
      + '\n\n' + rule('.brutal:active', [`transform: translate(${px(opt.x)}, ${px(opt.y)});`, `box-shadow: 0 0 0 ${ink};`]);
  }
  css = rule('.brutal', lines) + css;
  const body = card ? `<div class="brutal" style="width:min(300px,90%)"><b style="font-size:20px;font-weight:800">Card title</b><p style="margin:8px 0 0;font-size:14px">Flat colour, thick outline and a solid shadow with no blur.</p></div>`
    : `<button class="brutal" style="font-size:16px;font-family:inherit">Click me</button>`;
  return cssResult(css, previewDoc(css, body, `background:${hex(opt.bg, 'Page colour')}`));
}

export function runCssButtonGenerator({ opt }: RunContext): Output | Promise<Output> {
  const main = hex(opt.bg, 'Main colour');
  const lines = ['display: inline-flex;', 'align-items: center;', 'justify-content: center;', `padding: ${px(opt.padY)} ${px(opt.padX)};`,
    `font-size: ${opt.size}px;`, `font-weight: ${opt.weight};`, 'line-height: 1.2;', `border-radius: ${px(opt.radius)};`, 'cursor: pointer;'];
  if (opt.style === 'solid') lines.push(`background: ${main};`, `color: ${hex(opt.fg, 'Text colour')};`, 'border: 0;');
  if (opt.style === 'gradient') lines.push(`background: linear-gradient(135deg, ${main}, ${hex(opt.bg2, 'Gradient end')});`, `color: ${hex(opt.fg, 'Text colour')};`, 'border: 0;');
  if (opt.style === 'outline') lines.push('background: transparent;', `color: ${main};`, `border: ${Math.max(1, opt.border)}px solid ${main};`);
  if (opt.style === 'soft') lines.push(`background: ${rgba(main, 0.12)};`, `color: ${main};`, 'border: 0;');
  const shadow = opt.shadow ? `0 1px 2px ${rgba('#000000', 0.08)}, 0 4px 12px ${rgba(main, 0.25)}` : '';
  if (shadow) lines.push(`box-shadow: ${shadow};`);
  if (opt.hover !== 'none') lines.push('transition: transform 0.15s ease, box-shadow 0.15s ease, filter 0.15s ease, background-color 0.15s ease;');
  const rules = [rule('.button', lines)];
  const tint = opt.style === 'outline' || opt.style === 'soft';
  if (opt.hover === 'lift') rules.push(rule('.button:hover', ['transform: translateY(-2px);', `box-shadow: 0 2px 4px ${rgba('#000000', 0.1)}, 0 10px 24px ${rgba(main, 0.3)};`]));
  if (opt.hover === 'darken') rules.push(rule('.button:hover', tint ? [`background: ${rgba(main, opt.style === 'soft' ? 0.2 : 0.08)};`] : ['filter: brightness(0.9);']));
  if (opt.hover !== 'none') rules.push(rule('.button:active', ['transform: translateY(0) scale(0.98);']));
  rules.push(rule('.button:focus-visible', [`outline: 2px solid ${main};`, 'outline-offset: 2px;']));
  const css = rules.join('\n\n');
  const html = `<button class="button" type="button">${esc(opt.label || 'Button')}</button>`;
  return cssResult(css, previewDoc(`${css}\n.button{font-family:inherit}`, html, `background:${hex(opt.page, 'Page colour')}`),
    [{ title: 'HTML', output: { kind: 'code', language: 'html', value: html, filename: 'button.html' } }]);
}

export function runCssBlobGenerator({ opt }: RunContext): Output | Promise<Output> {
  const fill = hex(opt.fill, 'Fill'), s = opt.size;
  const d = blobPath(opt.seed, opt.points, opt.randomness / 100, s);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" width="${s}" height="${s}">\n  <path fill="${fill}" d="${d}"/>\n</svg>`;
  const css = rule('.blob', [`width: ${s}px;`, `height: ${s}px;`, `background: ${fill};`, `clip-path: path("${d}");`])
    + '\n\n/* Or as a background image that scales with the element */\n'
    + rule('.blob-bg', [`background: url("${svgToDataUri(svg)}") center / contain no-repeat;`]);
  const html = previewDoc('svg{max-width:100%;max-height:100%;height:auto}', svg, 'background:#fafafa');
  return { kind: 'multi', parts: [
    { title: 'Preview', output: { kind: 'html', html, source: svg, filename: 'blob.svg' } },
    { title: 'SVG', output: { kind: 'code', language: 'xml', value: svg, filename: 'blob.svg' } },
    { title: 'CSS', output: { kind: 'code', language: 'css', value: css, filename: 'blob.css' } },
  ] };
}

export function runCssPatternGenerator({ opt }: RunContext): Output | Promise<Output> {
  const css = rule('.pattern', cssPattern(opt.kind, hex(opt.fg, 'Pattern colour'), hex(opt.bg, 'Background'), opt.size, opt.weight, opt.angle));
  return cssResult(css, previewDoc(`${css}\n.pattern{position:fixed;inset:0}`, box('pattern'), ''));
}

export function runCssNoiseGenerator({ opt }: RunContext): Output | Promise<Output> {
  const svg = noiseSvg({ size: opt.size, frequency: opt.frequency, octaves: opt.octaves, opacity: opt.opacity / 100, type: opt.type, mono: opt.mono, seed: opt.seed });
  const lines = [`background-color: ${hex(opt.base, 'Base colour')};`, `background-image: url("${svgToDataUri(svg)}");`, `background-size: ${opt.size}px ${opt.size}px;`];
  if (opt.blend !== 'normal') lines.push(`background-blend-mode: ${opt.blend};`);
  const css = rule('.noise', lines);
  return cssResult(css, previewDoc(`${css}\n.noise{position:fixed;inset:0}`, box('noise'), ''),
    [{ title: 'SVG', output: { kind: 'code', language: 'xml', value: svg, filename: 'noise.svg' } }]);
}
