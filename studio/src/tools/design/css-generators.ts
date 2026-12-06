import { defineTool, type OptionSpec, type OptValues } from '~/core/types';
import { cssResult, esc, hex, parseHex, previewDoc, rgba, rng, round, shade, svgToDataUri, toHex, readableOn } from './_lib';

const range = (id: string, label: string, min: number, max: number, def: number, unit = 'px', step = 1, showIf?: (o: OptValues) => boolean): OptionSpec =>
  ({ id, label, kind: 'range', min, max, default: def, unit, step, ...(showIf ? { showIf } : {}) });
const color = (id: string, label: string, def: string, showIf?: (o: OptValues) => boolean): OptionSpec =>
  ({ id, label, kind: 'color', default: def, ...(showIf ? { showIf } : {}) });
const px = (n: number) => (n === 0 ? '0' : `${round(n)}px`);

/* ---------- gradient ---------- */

export interface GradientStop { color: string; pos?: number }
export interface GradientSpec { type: 'linear' | 'radial' | 'conic'; angle: number; shape?: 'circle' | 'ellipse'; x?: number; y?: number; repeating?: boolean; stops: GradientStop[] }

export function gradientValue(g: GradientSpec): string {
  if (g.stops.length < 2) throw new Error('A gradient needs at least two colour stops.');
  const stops = g.stops.map((s) => (s.pos === undefined ? s.color : `${s.color} ${round(s.pos)}%`)).join(', ');
  const at = `at ${round(g.x ?? 50)}% ${round(g.y ?? 50)}%`;
  const head = g.type === 'linear' ? `${round(g.angle)}deg` : g.type === 'radial' ? `${g.shape ?? 'circle'} ${at}` : `from ${round(g.angle)}deg ${at}`;
  return `${g.repeating ? 'repeating-' : ''}${g.type}-gradient(${head}, ${stops})`;
}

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

/* ---------- mesh gradient ---------- */

export function meshGradient(colours: string[], base: string, seed: number, spread: number): { backgroundColor: string; backgroundImage: string; points: { x: number; y: number; color: string }[] } {
  const rand = rng(seed);
  const n = colours.length;
  const points = colours.map((c, i) => {
    // Spread anchor points around the box so colours do not pile up, then jitter.
    const a = (i / n) * Math.PI * 2 + rand() * 1.2;
    const d = 28 + rand() * 30;
    return { x: Math.round(Math.max(0, Math.min(100, 50 + Math.cos(a) * d))), y: Math.round(Math.max(0, Math.min(100, 50 + Math.sin(a) * d))), color: c };
  });
  return { backgroundColor: base, points,
    backgroundImage: points.map((p) => `radial-gradient(at ${p.x}% ${p.y}%, ${p.color} 0px, transparent ${spread}%)`).join(',\n    ') };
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

export default defineTool({
  id: 'css-generators', name: 'CSS Generators', category: 'design', icon: 'Paintbrush',
  description: 'Build gradients, shadows, shapes, buttons, patterns and surface effects visually and copy the CSS.',
  keywords: ['css', 'generator', 'style'],
  modes: [
    { id: 'gradient-generator', name: 'Gradient',
      help: {
        summary: 'Builds a CSS gradient, a smooth blend between colours used as a background, and gives the code to paste into a stylesheet. It makes linear (in a straight line), radial (out from a centre) and conic (round a centre) gradients with two to five colours.',
        steps: [
          'Choose the type, the number of colour stops and the colours.',
          'Set the angle, or the centre point for radial and conic gradients.',
          'Optional: turn on "Set stop positions" to move where each colour sits, choose a colour space to blend in, or add an easing curve.',
          'Copy the CSS from the CSS tab.',
        ],
        example: { input: 'Linear, 3 stops, 135°, default colours', output: '.gradient {\n  background: #6366f1;\n  background: linear-gradient(135deg, #6366f1, #ec4899, #f59e0b);\n}', note: 'The first line is a plain colour for anything that cannot draw gradients.' },
        notes: [
          'A colour space is the system used to work out the in-between colours. The classic sRGB blend can turn greyish in the middle; OKLab and OKLCH keep it even and vivid.',
          'With any colour space other than sRGB, or any easing, the CSS is written as many ordinary colour stops so it looks the same in every browser. With a colour space and no easing, a short exact version for newer browsers (Chrome 111, Safari 16.2, Firefox 127 and later) is added inside an @supports block.',
          'In those cases the preview shows your gradient above a thin strip of the classic sRGB blend, so you can compare them.',
          'Repeat tiles the gradient between the first and last stop positions, so move those positions inward to see more than one repeat.',
        ],
      },
      description: 'Linear, radial and conic gradients with up to five stops, blended in sRGB, OKLab, OKLCH or other colour spaces, with easing curves.', keywords: ['linear', 'radial', 'conic', 'background', 'easing gradient', 'oklch gradient', 'oklab', 'interpolation', 'scrim'],
      options: [
        { id: 'type', label: 'Type', kind: 'select', default: 'linear', choices: [{ value: 'linear', label: 'Linear' }, { value: 'radial', label: 'Radial' }, { value: 'conic', label: 'Conic' }] },
        { id: 'count', label: 'Colour stops', kind: 'select', default: '3', choices: ['2', '3', '4', '5'].map((v) => ({ value: v, label: v })) },
        range('angle', 'Angle', 0, 360, 135, '°', 1, (o) => o.type !== 'radial'),
        { id: 'shape', label: 'Shape', kind: 'select', default: 'circle', choices: [{ value: 'circle', label: 'Circle' }, { value: 'ellipse', label: 'Ellipse' }], showIf: (o) => o.type === 'radial' },
        range('x', 'Centre X', 0, 100, 50, '%', 1, (o) => o.type !== 'linear'),
        range('y', 'Centre Y', 0, 100, 50, '%', 1, (o) => o.type !== 'linear'),
        ...['#6366f1', '#ec4899', '#f59e0b', '#10b981', '#0ea5e9'].map((c, i) => color(`c${i + 1}`, `Stop ${i + 1}`, c, (o) => Number(o.count) > i)),
        { id: 'custom', label: 'Set stop positions', kind: 'toggle', help: 'Off spaces the stops evenly.' },
        ...[0, 25, 50, 75, 100].map((p, i) => range(`p${i + 1}`, `Stop ${i + 1} position`, 0, 100, p, '%', 1, (o) => (o.custom || o.repeating) && Number(o.count) > i)),
        { id: 'repeating', label: 'Repeat', kind: 'toggle', help: 'Tiles the gradient between the first and last stop position.' },
        { id: 'space', label: 'Blend colours in', kind: 'select', default: 'srgb', help: 'sRGB is the classic browser blend and can look grey or muddy in the middle. OKLab and OKLCH keep the blend even and vivid.', choices: [
          { value: 'srgb', label: 'sRGB (classic)' }, { value: 'oklab', label: 'OKLab (even, no grey middle)' }, { value: 'oklch', label: 'OKLCH (vivid, through the hue wheel)' },
          { value: 'srgb-linear', label: 'Linear light sRGB' }, { value: 'lab', label: 'CIE Lab' }, { value: 'lch', label: 'CIE LCH' }, { value: 'hsl', label: 'HSL' }] },
        { id: 'hue', label: 'Hue direction', kind: 'select', default: 'shorter', help: 'Which way round the colour wheel the blend travels from one colour to the next.', showIf: (o) => ['oklch', 'lch', 'hsl'].includes(o.space), choices: [
          { value: 'shorter', label: 'Shorter way round' }, { value: 'longer', label: 'Longer way round (rainbow)' }, { value: 'increasing', label: 'Increasing' }, { value: 'decreasing', label: 'Decreasing' }] },
        { id: 'easing', label: 'Easing', kind: 'select', default: 'linear', help: 'Changes how quickly one colour gives way to the next. Eased fades avoid the hard edge a straight fade to transparent or black shows.', choices: [
          { value: 'linear', label: 'Linear' }, { value: 'ease-in-out', label: 'Ease in and out' }, { value: 'ease-in', label: 'Ease in' }, { value: 'ease-out', label: 'Ease out' }, { value: 'sine', label: 'Sine' },
          { value: 'smoothstep', label: 'Smoothstep' }, { value: 'cubic-in', label: 'Cubic in' }, { value: 'cubic-out', label: 'Cubic out' }, { value: 'steps', label: 'Steps (hard bands)' }] },
        range('bands', 'Bands between stops', 2, 12, 5, '', 1, (o) => o.easing === 'steps'),
        { ...range('samples', 'Fallback precision', 4, 32, 12, ' samples', 1, (o) => o.easing !== 'steps' && (o.space !== 'srgb' || o.easing !== 'linear')), help: 'How many in-between colours are written into the CSS between each pair of stops. More is smoother but makes the CSS longer.' },
      ],
      run: async ({ opt }) => {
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
      } },

    { id: 'mesh-gradient-generator', name: 'Mesh gradient',
      help: {
        summary: 'Makes a soft, multi-colour "mesh" background, the blurred aurora look, out of several overlapping radial gradients on a base colour. It is plain CSS, so no image file is needed.',
        steps: [
          'Pick the base colour and three to six colours.',
          'Move Variation to rearrange where the colours sit, and Spread to set how far each one reaches.',
          'Copy the CSS.',
        ],
        notes: [
          'The positions are random but repeatable: the same Variation number always gives the same layout.',
          'The CSS stretches with the element, so the blend looks different on wide and tall boxes.',
          'For a fixed-size image of the same look, use Wallpaper in Backgrounds and Textures.',
        ],
      },
      description: 'Soft multi-colour blends made from layered radial gradients.', keywords: ['aurora', 'blur', 'background'],
      options: [
        color('base', 'Base colour', '#0f172a'),
        { id: 'count', label: 'Colours', kind: 'select', default: '4', choices: ['3', '4', '5', '6'].map((v) => ({ value: v, label: v })) },
        ...['#6366f1', '#ec4899', '#22d3ee', '#f59e0b', '#10b981', '#f43f5e'].map((c, i) => color(`c${i + 1}`, `Colour ${i + 1}`, c, (o) => Number(o.count) > i)),
        range('spread', 'Spread', 20, 90, 55, '%'),
        { ...range('seed', 'Variation', 1, 200, 7, ''), help: 'Each number gives a different random arrangement. The same number always gives the same result, so note it down to get a design back.' },
      ],
      run: ({ opt }) => {
        const colours = Array.from({ length: Number(opt.count) }, (_, i) => hex(opt[`c${i + 1}`], `Colour ${i + 1}`));
        const m = meshGradient(colours, hex(opt.base, 'Base colour'), opt.seed, opt.spread);
        const css = rule('.mesh', [`background-color: ${m.backgroundColor};`, `background-image:\n    ${m.backgroundImage};`]);
        return cssResult(css, previewDoc(`${css}\n.mesh{position:fixed;inset:0}`, box('mesh'), ''));
      } },

    { id: 'css-shadow', name: 'Box shadow',
      help: {
        summary: 'Builds a CSS box-shadow, the shadow that makes a card or button look raised off the page. It stacks several shadows to give a softer, more realistic result than a single one, and also gives a five-step elevation scale as CSS variables.',
        steps: [
          'Set the offset (which way the shadow falls), the blur and the opacity.',
          'Choose Layered or Smooth and the number of layers.',
          'Copy the CSS, or open "Elevation scale" for a matching set from --shadow-xs to --shadow-xl.',
        ],
        notes: [
          'Offset, Blur and Spread describe the largest layer. The other layers are scaled down from it.',
          'Layered halves the offset and blur for each layer nearer the box. Smooth spaces the layers along the fall-off curve you choose.',
          'The Box colour, Page colour and Corner radius are for the preview. Only the radius and box colour are written into the CSS alongside the shadow.',
          'Many large blurred shadows can slow down scrolling on long pages. Use fewer layers on elements that appear many times.',
        ],
      },
      description: 'Single, layered or smooth eased box shadows, with an elevation scale as CSS variables.', keywords: ['box-shadow', 'elevation', 'drop shadow', 'layered', 'smooth shadow', 'soft shadow'],
      options: [
        { id: 'mode', label: 'Kind', kind: 'select', default: 'layered', choices: [{ value: 'layered', label: 'Layered (doubling)' }, { value: 'smooth', label: 'Smooth (eased layers)' }], help: 'Smooth spreads the layers along an easing curve for the most natural fall-off.' },
        range('x', 'Offset X', -80, 80, 0), range('y', 'Offset Y', -80, 80, 24),
        range('blur', 'Blur', 0, 160, 48), { ...range('spread', 'Spread', -60, 60, -12), help: 'Grows the shadow (positive) or shrinks it (negative) before it is blurred. A negative spread keeps the shadow tucked under the box.' },
        range('opacity', 'Opacity', 0, 100, 25, '%'),
        { ...range('layers', 'Layers', 1, 6, 3, '', 1, (o) => o.mode !== 'smooth'), help: 'Number of stacked shadows. Each extra layer is half the size of the one before, which gives a softer, more natural edge than one shadow.' },
        range('smoothLayers', 'Layers', 2, 10, 6, '', 1, (o) => o.mode === 'smooth'),
        { id: 'curve', label: 'Fall-off curve', kind: 'select', default: 'cubic-in', showIf: (o) => o.mode === 'smooth', choices: [
          { value: 'cubic-in', label: 'Cubic (tight near, wide far)' }, { value: 'ease-in', label: 'Quadratic' }, { value: 'linear', label: 'Even spacing' }, { value: 'ease-in-out', label: 'Ease in and out' }, { value: 'ease-out', label: 'Ease out' }] },
        { id: 'reverse', label: 'Strongest layer closest', kind: 'toggle', showIf: (o) => o.mode === 'smooth', help: 'Gives a darker contact shadow under the object. Off makes the widest layer the strongest.' },
        color('color', 'Shadow colour', '#0f172a'),
        { id: 'inset', label: 'Inset', kind: 'toggle', help: 'Draws the shadow inside the box, so it looks pressed in.' },
        color('fill', 'Box colour', '#ffffff'), color('bg', 'Page colour', '#f1f5f9'),
        range('radius', 'Corner radius', 0, 120, 16),
      ],
      run: ({ opt }) => {
        const smooth: SmoothShadowSpec = { layers: opt.smoothLayers ?? 6, x: opt.x, y: opt.y, blur: opt.blur, spread: opt.spread, color: opt.color, opacity: opt.opacity / 100, curve: opt.curve ?? 'cubic-in', inset: opt.inset, reverse: opt.reverse };
        const shadow = opt.mode === 'smooth' ? smoothShadowValue(smooth)
          : boxShadowValue({ x: opt.x, y: opt.y, blur: opt.blur, spread: opt.spread, color: opt.color, opacity: opt.opacity / 100, inset: opt.inset, layers: opt.layers });
        const css = rule('.shadow', [`background: ${hex(opt.fill, 'Box colour')};`, `border-radius: ${px(opt.radius)};`, `box-shadow:\n    ${shadow};`]);
        const scale = elevationScale(opt.mode === 'smooth' ? smooth : { ...smooth, layers: Math.max(2, opt.layers ?? 3), curve: 'cubic-in' });
        return cssResult(css, previewDoc(`${css}\n.shadow{${SIZE}}`, box('shadow'), `background:${hex(opt.bg, 'Page colour')}`), [
          { title: 'Elevation scale', output: { kind: 'code', language: 'css', value: `${scale}\n\n/* Use: box-shadow: var(--shadow-md); */`, filename: 'shadows.css' } },
        ]);
      } },

    { id: 'text-shadow-generator', name: 'Text shadow',
      help: {
        summary: 'Builds a CSS text-shadow in four styles: a soft drop shadow, a neon-style glow, a long flat shadow, or an outline around the letters.',
        steps: [
          'Type sample text and choose a style.',
          'Adjust the sliders shown for that style, and the colours.',
          'Copy the CSS.',
        ],
        notes: [
          'A long shadow needs an Offset X or Offset Y other than 0 to give it a direction. Only the direction is used; Depth sets its length.',
          'The outline is made from eight shadows placed around the text. It suits thin outlines; thick ones show gaps at sharp corners.',
          'The CSS also includes the colour, size and weight of the sample text. Delete those lines if you only want the shadow.',
        ],
      },
      description: 'Drop, glow, long and outline text shadows.', keywords: ['text-shadow', 'neon', 'glow', 'outline', '3d text'],
      options: [
        { id: 'text', label: 'Sample text', kind: 'text', default: 'Shadow' },
        { id: 'style', label: 'Style', kind: 'select', default: 'drop', choices: [{ value: 'drop', label: 'Drop shadow' }, { value: 'glow', label: 'Glow' }, { value: 'long', label: 'Long shadow' }, { value: 'outline', label: 'Outline' }] },
        range('x', 'Offset X', -40, 40, 4, 'px', 1, (o) => o.style === 'drop' || o.style === 'long'),
        range('y', 'Offset Y', -40, 40, 4, 'px', 1, (o) => o.style === 'drop' || o.style === 'long'),
        range('blur', 'Blur', 0, 60, 8, 'px', 1, (o) => o.style === 'drop' || o.style === 'glow'),
        { ...range('depth', 'Depth / width', 1, 40, 8, 'px', 1, (o) => o.style === 'long' || o.style === 'outline'), help: 'The length of a long shadow, or the thickness of an outline.' },
        range('opacity', 'Opacity', 0, 100, 60, '%'),
        color('color', 'Shadow colour', '#1e1b4b'), color('ink', 'Text colour', '#4f46e5'), color('bg', 'Page colour', '#eef2ff'),
        range('size', 'Font size', 16, 160, 88), range('weight', 'Font weight', 100, 900, 800, '', 100),
      ],
      run: ({ opt }) => {
        const value = textShadowValue({ style: opt.style, x: opt.x, y: opt.y, blur: opt.blur, color: opt.color, opacity: opt.opacity / 100, depth: opt.depth });
        const css = rule('.text-shadow', [`color: ${hex(opt.ink, 'Text colour')};`, `font-size: ${opt.size}px;`, `font-weight: ${opt.weight};`, `text-shadow: ${value};`]);
        return cssResult(css, previewDoc(`${css}\n.text-shadow{text-align:center;line-height:1.1}`, box('text-shadow', opt.text || 'Shadow'), `background:${hex(opt.bg, 'Page colour')}`));
      } },

    { id: 'border-radius', name: 'Border radius',
      help: {
        summary: 'Builds a CSS border-radius, which rounds the corners of a box. Corners mode sets each corner separately; Organic mode makes an uneven, pebble-like shape using the eight-value form of the property.',
        example: { input: 'Corners: top left 32, top right 8, bottom right 32, bottom left 8, unit px', output: '.shape {\n  border-radius: 32px 8px 32px 8px;\n}' },
        notes: [
          'The four values go clockwise from the top left. When all four are equal, the short one-value form is written.',
          'With %, a radius is measured against the size of the box, so 50 % on a square makes a circle.',
          'The Organic shape stretches with the box. Use the preview width and height to see it at your proportions; they are not part of the CSS.',
        ],
      },
      description: 'Per-corner radii or an organic eight-value shape.', keywords: ['rounded corners', 'fancy border radius', 'organic shape'],
      options: [
        { id: 'mode', label: 'Mode', kind: 'select', default: 'corners', choices: [{ value: 'corners', label: 'Corners' }, { value: 'organic', label: 'Organic' }], help: 'Corners sets one radius for each corner. Organic sets where the curve meets each edge, which gives a pebble-like shape.' },
        { id: 'unit', label: 'Unit', kind: 'select', default: 'px', choices: [{ value: 'px', label: 'px' }, { value: '%', label: '%' }, { value: 'rem', label: 'rem' }], showIf: (o) => o.mode === 'corners' },
        range('tl', 'Top left', 0, 120, 32, '', 1, (o) => o.mode === 'corners'), range('tr', 'Top right', 0, 120, 8, '', 1, (o) => o.mode === 'corners'),
        range('br', 'Bottom right', 0, 120, 32, '', 1, (o) => o.mode === 'corners'), range('bl', 'Bottom left', 0, 120, 8, '', 1, (o) => o.mode === 'corners'),
        range('top', 'Top edge', 0, 100, 34, '%', 1, (o) => o.mode === 'organic'), range('right', 'Right edge', 0, 100, 40, '%', 1, (o) => o.mode === 'organic'),
        range('bottom', 'Bottom edge', 0, 100, 62, '%', 1, (o) => o.mode === 'organic'), range('left', 'Left edge', 0, 100, 58, '%', 1, (o) => o.mode === 'organic'),
        range('w', 'Preview width', 80, 480, 260), range('h', 'Preview height', 80, 480, 260),
        color('fill', 'Fill', '#6366f1'),
      ],
      run: ({ opt }) => {
        const value = opt.mode === 'organic' ? organicRadius(opt.top, opt.right, opt.bottom, opt.left) : cornerRadius(opt.tl, opt.tr, opt.br, opt.bl, opt.unit);
        const css = rule('.shape', [`border-radius: ${value};`]);
        return cssResult(css, previewDoc(`${css}\n.shape{width:${opt.w}px;height:${opt.h}px;max-width:100%;background:${hex(opt.fill, 'Fill')}}`, box('shape')));
      } },

    { id: 'glassmorphism-generator', name: 'Glassmorphism',
      help: {
        summary: 'Builds the CSS for a frosted-glass panel: a see-through, tinted box that blurs whatever is behind it. Used for cards and toolbars laid over photos or colourful backgrounds.',
        steps: [
          'Set the blur and how strongly the panel is tinted.',
          'Adjust the edge highlight, corner radius and shadow.',
          'Copy the CSS and apply the class to an element that sits on top of other content.',
        ],
        notes: [
          'The effect comes from backdrop-filter, which blurs only what is behind the panel. On a plain background there is nothing to blur and the panel looks flat.',
          'A -webkit- copy of the property is included for Safari.',
          'Text on glass can be hard to read where the background changes. Raise the tint opacity or check the contrast over the busiest part of the background.',
          'Blurring is costly to draw. Many large glass panels can make scrolling less smooth on slower devices.',
        ],
      },
      description: 'Frosted glass panel with backdrop blur.', keywords: ['glass', 'frosted', 'backdrop-filter', 'blur'],
      options: [
        range('blur', 'Blur', 0, 40, 14), range('alpha', 'Tint opacity', 0, 100, 18, '%'),
        { ...range('saturate', 'Saturation', 100, 250, 160, '%', 5), help: 'Boosts the colours seen through the panel. 100% leaves them unchanged.' }, { ...range('border', 'Edge highlight', 0, 100, 35, '%'), help: 'Opacity of the thin white border that makes the edge of the glass catch the light.' },
        range('radius', 'Corner radius', 0, 64, 20), range('shadow', 'Shadow strength', 0, 60, 18, '%'),
        color('tint', 'Tint', '#ffffff'),
      ],
      run: ({ opt }) => {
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
      } },

    { id: 'neumorphism-generator', name: 'Neumorphism',
      help: {
        summary: 'Builds the CSS for neumorphism ("soft UI"): elements that look pushed out of or pressed into the surface, made from one light and one dark shadow on opposite sides.',
        steps: [
          'Pick the surface colour. A mid-light tone works best.',
          'Choose a shape: Flat, Concave, Convex or Pressed.',
          'Adjust distance, blur and intensity, then copy the CSS.',
        ],
        notes: [
          'The page behind the element must be the same colour as the surface, or the effect breaks. Pure white or black leaves no room for the lighter or darker shadow.',
          'Concave and Convex add a slight gradient across the surface. Pressed turns the shadows inward.',
          'These shapes have very low contrast with their surroundings, which makes them hard to see for many people. Do not rely on the effect alone to show that something is a button.',
        ],
      },
      description: 'Soft extruded surfaces from paired light and dark shadows.', keywords: ['soft ui', 'neumorphic'],
      options: [
        color('base', 'Surface colour', '#e0e5ec'),
        { id: 'shape', label: 'Shape', kind: 'select', default: 'flat', choices: [{ value: 'flat', label: 'Flat' }, { value: 'concave', label: 'Concave' }, { value: 'convex', label: 'Convex' }, { value: 'pressed', label: 'Pressed' }] },
        range('distance', 'Distance', 1, 50, 12), range('blur', 'Blur', 0, 100, 24),
        { ...range('intensity', 'Intensity', 1, 60, 16, '%'), help: 'How much lighter and darker than the surface the two shadows are.' }, range('radius', 'Corner radius', 0, 120, 32),
      ],
      run: ({ opt }) => {
        const base = parseHex(opt.base, 'Surface colour');
        const k = opt.intensity / 100, d = opt.distance;
        const dark = toHex(shade(base, -k)), light = toHex(shade(base, k));
        const inset = opt.shape === 'pressed' ? 'inset ' : '';
        const bg = opt.shape === 'concave' ? `linear-gradient(145deg, ${toHex(shade(base, -k / 2))}, ${toHex(shade(base, k / 2))})`
          : opt.shape === 'convex' ? `linear-gradient(145deg, ${toHex(shade(base, k / 2))}, ${toHex(shade(base, -k / 2))})` : toHex(base);
        const css = rule('.neu', [`background: ${bg};`, `border-radius: ${px(opt.radius)};`, `box-shadow: ${inset}${d}px ${d}px ${opt.blur}px ${dark},\n    ${inset}-${d}px -${d}px ${opt.blur}px ${light};`]);
        return cssResult(css, previewDoc(`${css}\n.neu{${SIZE}}`, box('neu'), `background:${toHex(base)}`));
      } },

    { id: 'neo-brutalism-generator', name: 'Neo-brutalism',
      help: {
        summary: 'Builds the CSS for the neo-brutalist style: a thick border, flat colour and a solid offset shadow with no blur, as a button or a card.',
        steps: [
          'Choose Button or Card and the colours.',
          'Set the border width and how far the shadow is offset.',
          'Keep "Press effect on hover" on to have the element move into its shadow when pointed at and clicked.',
        ],
        notes: [
          'The text colour is chosen for you, black or white, whichever reads better on the fill.',
          'The press effect adds :hover and :active rules that shift the element by half and then all of the shadow offset.',
          'The page colour is for the preview only and is not in the CSS.',
        ],
      },
      description: 'Hard borders, flat colour and solid offset shadows.', keywords: ['brutalist', 'hard shadow', 'neobrutalism'],
      options: [
        { id: 'element', label: 'Element', kind: 'select', default: 'button', choices: [{ value: 'button', label: 'Button' }, { value: 'card', label: 'Card' }] },
        color('fill', 'Fill', '#facc15'), color('ink', 'Border and shadow', '#111111'), color('bg', 'Page colour', '#fef9c3'),
        range('border', 'Border width', 1, 10, 3), range('x', 'Shadow X', -20, 20, 6), range('y', 'Shadow Y', -20, 20, 6),
        range('radius', 'Corner radius', 0, 40, 8),
        { id: 'press', label: 'Press effect on hover', kind: 'toggle', default: true },
      ],
      run: ({ opt }) => {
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
      } },

    { id: 'css-button-generator', name: 'Button',
      help: {
        summary: 'Designs a button and gives its CSS and HTML, including the hover, pressed and keyboard-focus states. Choose a solid, gradient, outline or soft-tint style.',
        steps: [
          'Type the label and choose a style and main colour.',
          'Adjust the font size, padding and corner radius.',
          'Choose a hover effect, then copy the CSS and the HTML.',
        ],
        notes: [
          'A focus ring (:focus-visible) is always included so that people using a keyboard can see which button is selected. Keep it.',
          'The contrast between the text and the button colour is not checked. Aim for at least 4.5:1.',
          'The font family is not set, so the button takes the font of your page. The page colour is for the preview only.',
        ],
      },
      description: 'A styled button with hover, active and focus states.', keywords: ['button', 'cta', 'hover'],
      options: [
        { id: 'label', label: 'Label', kind: 'text', default: 'Get started' },
        { id: 'style', label: 'Style', kind: 'select', default: 'solid', choices: [{ value: 'solid', label: 'Solid' }, { value: 'gradient', label: 'Gradient' }, { value: 'outline', label: 'Outline' }, { value: 'soft', label: 'Soft tint' }] },
        color('bg', 'Main colour', '#4f46e5'), color('bg2', 'Gradient end', '#db2777', (o) => o.style === 'gradient'),
        color('fg', 'Text on solid', '#ffffff', (o) => o.style === 'solid' || o.style === 'gradient'),
        range('size', 'Font size', 10, 32, 15), range('weight', 'Font weight', 300, 900, 600, '', 100),
        range('padY', 'Padding vertical', 2, 32, 10), range('padX', 'Padding horizontal', 4, 64, 20),
        range('radius', 'Corner radius', 0, 60, 8), range('border', 'Border width', 0, 6, 2, 'px', 1, (o) => o.style === 'outline'),
        { id: 'shadow', label: 'Shadow', kind: 'toggle', default: true },
        { id: 'hover', label: 'Hover effect', kind: 'select', default: 'lift', choices: [{ value: 'lift', label: 'Lift' }, { value: 'darken', label: 'Darken' }, { value: 'none', label: 'None' }] },
        color('page', 'Page colour', '#ffffff'),
      ],
      run: ({ opt }) => {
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
      } },

    { id: 'css-blob-generator', name: 'Blob shape',
      help: {
        summary: 'Draws a random smooth blob, an irregular rounded shape used as a decorative background element, and gives it as an SVG file and as CSS.',
        steps: [
          'Move Variation for a different shape.',
          'Set the number of points and the irregularity.',
          'Download the SVG, or copy the CSS.',
        ],
        notes: [
          'More points with high irregularity give a bumpier outline; few points give a smoother pebble.',
          'The clip-path version in the CSS is drawn at the fixed pixel size you set and does not scale with the element. Use the .blob-bg rule or the SVG file when it needs to resize.',
        ],
      },
      description: 'A random smooth blob as an SVG path, with CSS clip-path.', keywords: ['blob', 'svg shape', 'organic', 'clip-path'],
      options: [
        { ...range('seed', 'Variation', 1, 500, 42, ''), help: 'Each number gives a different random arrangement. The same number always gives the same result, so note it down to get a design back.' }, range('points', 'Points', 3, 14, 7, ''),
        { ...range('randomness', 'Irregularity', 0, 100, 55, '%'), help: '0 gives a regular rounded shape. Higher values pull the points in by random amounts.' }, range('size', 'Size', 100, 800, 400),
        color('fill', 'Fill', '#8b5cf6'),
      ],
      run: ({ opt }) => {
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
      } },

    { id: 'css-pattern-generator', name: 'CSS pattern',
      help: {
        summary: 'Makes a repeating background pattern such as stripes, dots, a grid or a checkerboard using only CSS gradients. There is no image file to load, and it stays sharp at any zoom.',
        steps: [
          'Choose a pattern and its two colours.',
          'Set the tile size and, where shown, the line or dot size and the angle.',
          'Copy the CSS.',
        ],
        notes: [
          'The line or dot size cannot exceed the tile size and is held just below it.',
          'Diamonds are squares standing on a corner, each as wide and as tall as the tile, in the two colours alternately. Checkerboard is the same squares lying flat, each half a tile wide.',
          'For a pattern as an image file, use Pattern image in Backgrounds and Textures.',
        ],
      },
      description: 'Repeating backgrounds made only from CSS gradients.', keywords: ['stripes', 'dots', 'grid', 'checkerboard', 'diamonds', 'background pattern'],
      options: [
        { id: 'kind', label: 'Pattern', kind: 'select', default: 'polka', choices: [
          { value: 'stripes', label: 'Stripes' }, { value: 'dots', label: 'Dots' }, { value: 'polka', label: 'Offset dots' }, { value: 'grid', label: 'Grid lines' },
          { value: 'checks', label: 'Checkerboard' }, { value: 'diamonds', label: 'Diamonds' }, { value: 'crosshatch', label: 'Cross-hatch' }, { value: 'triangles', label: 'Triangles' }] },
        color('fg', 'Pattern colour', '#6366f1'), color('bg', 'Background', '#eef2ff'),
        range('size', 'Tile size', 4, 200, 32),
        range('weight', 'Line or dot size', 1, 60, 4, 'px', 1, (o) => !['checks', 'diamonds', 'triangles'].includes(o.kind)),
        range('angle', 'Angle', 0, 180, 45, '°', 5, (o) => o.kind === 'stripes' || o.kind === 'triangles'),
      ],
      run: ({ opt }) => {
        const css = rule('.pattern', cssPattern(opt.kind, hex(opt.fg, 'Pattern colour'), hex(opt.bg, 'Background'), opt.size, opt.weight, opt.angle));
        return cssResult(css, previewDoc(`${css}\n.pattern{position:fixed;inset:0}`, box('pattern'), ''));
      } },

    { id: 'css-noise-generator', name: 'CSS noise',
      help: {
        summary: 'Adds a film-grain texture to a flat colour using a tiny SVG built into the CSS. Grain makes flat colours and gradients look less artificial.',
        steps: [
          'Pick the base colour and the grain strength.',
          'Adjust the fineness and detail until the texture looks right.',
          'Copy the CSS, or open SVG for the texture on its own.',
        ],
        notes: [
          'The grain is drawn by the browser from an SVG noise filter (feTurbulence), so it can look slightly different between browsers.',
          'The texture repeats every tile. A larger tile makes the repeat harder to spot.',
          'Blend mode decides how the grain mixes with the base colour. With "normal" it is laid on top.',
          'Monochrome grain is grey speckle. Turn it off for coloured speckle.',
        ],
      },
      description: 'Film-grain texture as a small inline SVG background.', keywords: ['grain', 'texture', 'feTurbulence', 'svg noise'],
      options: [
        color('base', 'Base colour', '#4f46e5'),
        range('opacity', 'Grain strength', 0, 100, 35, '%'), { ...range('frequency', 'Grain fineness', 0.1, 1.5, 0.8, '', 0.05), help: 'Higher values give a finer grain.' },
        { ...range('octaves', 'Detail', 1, 6, 3, ''), help: 'Layers of noise added together. More gives a richer texture but takes the browser longer to draw.' }, range('size', 'Tile size', 64, 512, 200, 'px', 8), { ...range('seed', 'Variation', 0, 100, 1, ''), help: 'Each number gives a different random arrangement. The same number always gives the same result, so note it down to get a design back.' },
        { id: 'type', label: 'Noise type', kind: 'select', default: 'fractalNoise', choices: [{ value: 'fractalNoise', label: 'Fine grain' }, { value: 'turbulence', label: 'Turbulence' }] },
        { id: 'blend', label: 'Blend mode', kind: 'select', default: 'normal', choices: ['normal', 'multiply', 'overlay', 'soft-light', 'screen'].map((v) => ({ value: v, label: v })) },
        { id: 'mono', label: 'Monochrome grain', kind: 'toggle', default: true },
      ],
      run: ({ opt }) => {
        const svg = noiseSvg({ size: opt.size, frequency: opt.frequency, octaves: opt.octaves, opacity: opt.opacity / 100, type: opt.type, mono: opt.mono, seed: opt.seed });
        const lines = [`background-color: ${hex(opt.base, 'Base colour')};`, `background-image: url("${svgToDataUri(svg)}");`, `background-size: ${opt.size}px ${opt.size}px;`];
        if (opt.blend !== 'normal') lines.push(`background-blend-mode: ${opt.blend};`);
        const css = rule('.noise', lines);
        return cssResult(css, previewDoc(`${css}\n.noise{position:fixed;inset:0}`, box('noise'), ''),
          [{ title: 'SVG', output: { kind: 'code', language: 'xml', value: svg, filename: 'noise.svg' } }]);
      } },
  ],
});
