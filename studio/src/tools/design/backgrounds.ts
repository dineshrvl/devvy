import { defineTool, type OptionSpec, type OptValues } from '~/core/types';
import { canvasBlob, makeCanvas } from '~/tools/_shared/image';
import { hex, parseHex, rgba, rng, type Rgb } from './_lib';
import { gradientValue, meshGradient } from './css-generators';

const range = (id: string, label: string, min: number, max: number, def: number, unit = 'px', step = 1, showIf?: (o: OptValues) => boolean): OptionSpec =>
  ({ id, label, kind: 'range', min, max, default: def, unit, step, ...(showIf ? { showIf } : {}) });
const color = (id: string, label: string, def: string, showIf?: (o: OptValues) => boolean): OptionSpec =>
  ({ id, label, kind: 'color', default: def, ...(showIf ? { showIf } : {}) });

const MAX_SIDE = 8192;
/** A whole pixel size within what a canvas can hold, or a plain error. */
export function side(v: unknown, label: string): number {
  const n = Math.round(Number(v));
  if (!isFinite(n) || n < 1) throw new Error(`${label} must be at least 1 px.`);
  if (n > MAX_SIDE) throw new Error(`${label} can be at most ${MAX_SIDE} px.`);
  return n;
}

/* ---------- noise ---------- */

function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed + 1, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const smooth = (t: number) => t * t * (3 - 2 * t);
/** Smooth value noise in 0..1 on a unit lattice. */
export function valueNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), fx = smooth(x - xi), fy = smooth(y - yi);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed), c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
/** Several octaves of value noise, normalised to 0..1. */
export function fractalNoise(x: number, y: number, seed: number, octaves: number): number {
  let sum = 0, amp = 1, norm = 0, f = 1;
  for (let o = 0; o < octaves; o++) { sum += valueNoise(x * f, y * f, seed + o * 31) * amp; norm += amp; amp *= 0.5; f *= 2; }
  return sum / norm;
}
export type NoiseKind = 'grain' | 'smooth' | 'clouds';
/** One value in 0..1 per pixel. `scale` is the feature size in pixels for the smooth kinds. */
export function noiseField(kind: NoiseKind, w: number, h: number, scale: number, seed: number): Float32Array {
  const out = new Float32Array(w * h);
  if (kind === 'grain') { const r = rng(seed); for (let i = 0; i < out.length; i++) out[i] = r(); return out; }
  const s = Math.max(1, scale);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    out[y * w + x] = kind === 'smooth' ? valueNoise(x / s, y / s, seed) : fractalNoise(x / s, y / s, seed, 5);
  return out;
}
export const contrast = (v: number, k: number) => Math.max(0, Math.min(1, 0.5 + (v - 0.5) * k));

/* ---------- geometry ---------- */

/** Start and end points of a CSS-style linear gradient line (0deg points up, clockwise) in a w x h box. */
export function gradientLine(w: number, h: number, angle: number): { x0: number; y0: number; x1: number; y1: number } {
  const a = (angle * Math.PI) / 180, dx = Math.sin(a), dy = -Math.cos(a);
  const len = Math.abs(w * dx) + Math.abs(h * dy);
  return { x0: w / 2 - (dx * len) / 2, y0: h / 2 - (dy * len) / 2, x1: w / 2 + (dx * len) / 2, y1: h / 2 + (dy * len) / 2 };
}

export type TileKind = 'dots' | 'grid' | 'stripes' | 'checks' | 'waves' | 'triangles' | 'hexagons' | 'plus' | 'zigzag';
/** Pixel size of the repeating tile for a pattern. */
export function tileSize(kind: TileKind, size: number): { w: number; h: number } {
  const s = Math.max(4, Math.round(size));
  if (kind === 'hexagons') return { w: Math.max(2, Math.round((Math.sqrt(3) * s) / 2)), h: Math.max(2, Math.round(s * 1.5)) };
  if (kind === 'zigzag') return { w: s, h: Math.max(2, Math.round(s / 2)) };
  return { w: s, h: s };
}

function drawTile(kind: TileKind, size: number, weight: number, fg: string, bg: string) {
  const { w, h } = tileSize(kind, size);
  const { canvas, ctx } = makeCanvas(w, h);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = fg; ctx.strokeStyle = fg; ctx.lineWidth = weight; ctx.lineCap = 'square'; ctx.lineJoin = 'miter';
  const t = weight;
  switch (kind) {
    case 'dots': ctx.beginPath(); ctx.arc(w / 2, h / 2, Math.min(t, w / 2), 0, Math.PI * 2); ctx.fill(); break;
    case 'grid': ctx.fillRect(0, 0, w, Math.min(t, h)); ctx.fillRect(0, 0, Math.min(t, w), h); break;
    case 'checks': ctx.fillRect(0, 0, w / 2, h / 2); ctx.fillRect(w / 2, h / 2, w / 2, h / 2); break;
    case 'stripes': for (let k = -1; k <= 1; k++) { ctx.beginPath(); ctx.moveTo(k * w, h); ctx.lineTo(k * w + w, 0); ctx.stroke(); } break;
    case 'triangles': ctx.beginPath(); ctx.moveTo(0, h); ctx.lineTo(w / 2, 0); ctx.lineTo(w, h); ctx.closePath(); ctx.fill(); break;
    case 'plus': { const a = w / 4; ctx.lineCap = 'butt'; ctx.beginPath(); ctx.moveTo(w / 2 - a, h / 2); ctx.lineTo(w / 2 + a, h / 2); ctx.moveTo(w / 2, h / 2 - a); ctx.lineTo(w / 2, h / 2 + a); ctx.stroke(); break; }
    case 'waves': {
      ctx.lineCap = 'butt'; ctx.beginPath();
      for (let x = -2; x <= w + 2; x++) { const y = h / 2 + (h / 4) * Math.sin((x / w) * Math.PI * 2); if (x === -2) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.stroke(); break;
    }
    case 'zigzag': {
      ctx.lineCap = 'butt';
      for (const dy of [-h, 0, h]) { ctx.beginPath(); ctx.moveTo(-w / 2, h * 0.25 + dy); ctx.lineTo(0, h * 0.75 + dy); ctx.lineTo(w / 2, h * 0.25 + dy); ctx.lineTo(w, h * 0.75 + dy); ctx.lineTo(w * 1.5, h * 0.25 + dy); ctx.stroke(); }
      break;
    }
    case 'hexagons': {
      const r = h / 3;
      const hexAt = (cx: number, cy: number) => {
        ctx.beginPath();
        for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + (i * Math.PI) / 3; const px = cx + (Math.cos(a) * w) / Math.sqrt(3), py = cy + Math.sin(a) * r; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
        ctx.closePath(); ctx.stroke();
      };
      for (const [cx, cy] of [[0, 0], [w, 0], [w / 2, 1.5 * r], [0, 3 * r], [w, 3 * r]]) hexAt(cx, cy);
      break;
    }
  }
  return canvas;
}

const lerp = (a: Rgb, b: Rgb, t: number) => [a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t];

function addGrain(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number, seed: number) {
  if (amount <= 0) return;
  const img = ctx.getImageData(0, 0, w, h), d = img.data, r = rng(seed + 977), k = amount * 255;
  for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * k; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  ctx.putImageData(img, 0, 0);
}

const SIZES: Record<string, [number, number, string]> = {
  fhd: [1920, 1080, 'Desktop 1920 × 1080'], qhd: [2560, 1440, 'Desktop 2560 × 1440'], uhd: [3840, 2160, 'Desktop 3840 × 2160'],
  phone: [1170, 2532, 'Phone 1170 × 2532'], story: [1080, 1920, 'Phone 1080 × 1920'], tablet: [2048, 2732, 'Tablet 2048 × 2732'],
  square: [2000, 2000, 'Square 2000 × 2000'], og: [1200, 630, 'Link preview 1200 × 630'],
};
const sizeOptions: OptionSpec[] = [
  { id: 'width', label: 'Width', kind: 'number', default: 1200, min: 1, max: MAX_SIDE, unit: 'px' },
  { id: 'height', label: 'Height', kind: 'number', default: 800, min: 1, max: MAX_SIDE, unit: 'px' },
];

export default defineTool({
  id: 'background-images', name: 'Backgrounds and Textures', category: 'design', icon: 'Wallpaper',
  description: 'Generate pattern, noise and wallpaper images at any pixel size.',
  keywords: ['wallpaper', 'texture', 'png'],
  modes: [
    { id: 'pattern-generator', name: 'Pattern image',
      help: {
        summary: 'Draws a repeating geometric pattern, such as dots, stripes or hexagons, as a PNG image at the pixel size you choose. Use it for backgrounds, slides, packaging mock-ups or a website background.',
        steps: [
          'Choose a pattern and its two colours.',
          'Set the tile size (how big each repeat is) and the line or dot size.',
          'Set the width and height of the finished image.',
          'Download the Image, or open "Seamless tile" and CSS to use the pattern as a repeating background on a web page.',
        ],
        notes: [
          'The seamless tile is one repeat of the pattern. It joins up with itself on every side, so it can fill any area.',
          'The CSS tab carries the tile inside the stylesheet as a data URL, so no separate image file is needed.',
          'If the image width or height is not a multiple of the tile, the pattern is cut off at the right and bottom edges.',
          'The largest image is 8192 px on a side.',
        ],
      },
      description: 'Dots, grids, stripes, waves, checks and geometric tiles as an image.', keywords: ['seamless', 'tile', 'geometric', 'hexagon'],
      options: [
        { id: 'kind', label: 'Pattern', kind: 'select', default: 'hexagons', choices: [
          { value: 'dots', label: 'Dots' }, { value: 'grid', label: 'Grid' }, { value: 'stripes', label: 'Diagonal stripes' }, { value: 'checks', label: 'Checks' },
          { value: 'waves', label: 'Waves' }, { value: 'zigzag', label: 'Zigzag' }, { value: 'triangles', label: 'Triangles' }, { value: 'hexagons', label: 'Hexagons' }, { value: 'plus', label: 'Plus signs' }] },
        color('fg', 'Pattern colour', '#38bdf8'), color('bg', 'Background', '#0f172a'),
        range('size', 'Tile size', 8, 240, 56), range('weight', 'Line or dot size', 1, 40, 3, 'px', 1, (o) => !['checks', 'triangles'].includes(o.kind)),
        ...sizeOptions,
      ],
      run: async ({ opt }) => {
        const w = side(opt.width, 'Width'), h = side(opt.height, 'Height');
        const tile = drawTile(opt.kind, opt.size, opt.weight, hex(opt.fg, 'Pattern colour'), hex(opt.bg, 'Background'));
        const { canvas, ctx } = makeCanvas(w, h);
        ctx.fillStyle = ctx.createPattern(tile, 'repeat')!; ctx.fillRect(0, 0, w, h);
        const css = `.pattern {\n  background-color: ${hex(opt.bg)};\n  background-image: url("${tile.toDataURL('image/png')}");\n  background-size: ${tile.width}px ${tile.height}px;\n}`;
        return { kind: 'multi', parts: [
          { title: 'Image', output: { kind: 'image', blob: await canvasBlob(canvas), filename: `pattern-${opt.kind}-${w}x${h}.png` } },
          { title: 'Seamless tile', output: { kind: 'image', blob: await canvasBlob(tile), filename: `pattern-${opt.kind}-tile.png` } },
          { title: 'CSS', output: { kind: 'code', language: 'css', value: css, filename: 'pattern.css' } },
        ] };
      } },

    { id: 'noise-texture-generator', name: 'Noise texture',
      help: {
        summary: 'Makes a noise texture as a PNG: fine grain like film or paper, smooth blotches, or cloud shapes. Use it to add texture to flat colours and gradients, or as a mask in an image editor.',
        steps: [
          'Choose the kind of noise and, for Smooth and Clouds, the feature size.',
          'Pick the dark and light colours the noise runs between, and adjust the contrast.',
          'To lay the texture over something else, turn on "Transparent overlay" and set its strength.',
        ],
        notes: [
          'Variation changes the random pattern. The same number always gives the same texture.',
          'Grain repeats without visible seams when tiled. Smooth and Clouds do not tile cleanly, so make them the full size you need.',
          'A CSS tab with the image built in appears only for textures up to 512 × 512 px, because larger ones make the stylesheet very long.',
          'The largest texture is 4096 px on a side.',
        ],
      },
      description: 'Grain, smooth noise and cloud textures as PNG.', keywords: ['grain', 'film grain', 'clouds', 'perlin', 'texture png'],
      options: [
        { id: 'kind', label: 'Noise', kind: 'select', default: 'grain', choices: [{ value: 'grain', label: 'Grain' }, { value: 'smooth', label: 'Smooth' }, { value: 'clouds', label: 'Clouds' }] },
        { ...range('scale', 'Feature size', 2, 400, 80, 'px', 1, (o) => o.kind !== 'grain'), help: 'Rough width of the blotches. Small values look like fine texture, large ones like soft clouds.' },
        range('contrast', 'Contrast', 10, 400, 100, '%', 5), { ...range('seed', 'Variation', 1, 500, 1, ''), help: 'Each number gives a different random arrangement. The same number always gives the same result, so note it down to get a design back.' },
        { id: 'overlay', label: 'Transparent overlay', kind: 'toggle', help: 'Light colour only, with the noise as its opacity. Lay it over any background.' },
        color('dark', 'Dark colour', '#111827', (o) => !o.overlay), color('light', 'Light colour', '#f9fafb'),
        range('strength', 'Overlay strength', 1, 100, 30, '%', 1, (o) => !!o.overlay),
        { id: 'width', label: 'Width', kind: 'number', default: 512, min: 1, max: 4096, unit: 'px' },
        { id: 'height', label: 'Height', kind: 'number', default: 512, min: 1, max: 4096, unit: 'px' },
      ],
      run: async ({ opt }) => {
        const w = side(opt.width, 'Width'), h = side(opt.height, 'Height');
        if (w > 4096 || h > 4096) throw new Error('Noise textures can be at most 4096 px on a side.');
        const field = noiseField(opt.kind, w, h, opt.scale, opt.seed);
        const a = parseHex(opt.overlay ? opt.light : opt.dark, 'Dark colour'), b = parseHex(opt.light, 'Light colour');
        const { canvas, ctx } = makeCanvas(w, h);
        const img = ctx.createImageData(w, h), d = img.data, k = opt.contrast / 100, s = opt.strength / 100;
        for (let i = 0; i < field.length; i++) {
          const v = contrast(field[i], k), c = lerp(a, b, v), j = i * 4;
          d[j] = c[0]; d[j + 1] = c[1]; d[j + 2] = c[2]; d[j + 3] = opt.overlay ? v * s * 255 : 255;
        }
        ctx.putImageData(img, 0, 0);
        const blob = await canvasBlob(canvas);
        const parts: { title: string; output: import('~/core/types').Output }[] = [{ title: 'Image', output: { kind: 'image', blob, filename: `noise-${opt.kind}-${w}x${h}.png` } }];
        if (w * h <= 512 * 512) parts.push({ title: 'CSS', output: { kind: 'code', language: 'css', filename: 'noise.css',
          value: `.noise {\n  background-image: url("${canvas.toDataURL('image/png')}");\n  background-size: ${w}px ${h}px;\n}` } });
        return parts.length > 1 ? { kind: 'multi', parts } : parts[0].output;
      } },

    { id: 'background-generator', name: 'Wallpaper',
      help: {
        summary: 'Generates an abstract wallpaper or background image at common screen sizes, in five styles: soft mesh blends, a straight gradient, layered waves, scattered shapes or a field of dots.',
        steps: [
          'Choose a style and a size, or Custom size to type your own.',
          'Set the base colour and the four colours.',
          'Move Variation until you like the arrangement.',
          'Choose the format and download.',
        ],
        notes: [
          'Mesh blend and Linear gradient also give CSS that draws the same background in a browser. The grain is only in the image, not in the CSS.',
          'PNG keeps every detail and gives the largest file. JPG and WebP are much smaller and are saved at 92 % quality.',
          'Large sizes such as 3840 × 2160 take a moment to draw. The limit is 8192 px on a side.',
        ],
      },
      description: 'Mesh, gradient, wave, shape and dot backgrounds at screen sizes.', keywords: ['wallpaper', 'mesh', 'waves', 'desktop background', 'abstract'],
      options: [
        { id: 'style', label: 'Style', kind: 'select', default: 'mesh', choices: [{ value: 'mesh', label: 'Mesh blend' }, { value: 'gradient', label: 'Linear gradient' }, { value: 'waves', label: 'Layered waves' }, { value: 'shapes', label: 'Soft shapes' }, { value: 'dots', label: 'Dot field' }] },
        { id: 'preset', label: 'Size', kind: 'select', default: 'fhd', choices: [...Object.entries(SIZES).map(([value, v]) => ({ value, label: v[2] })), { value: 'custom', label: 'Custom size' }] },
        { id: 'width', label: 'Width', kind: 'number', default: 1600, min: 1, max: MAX_SIDE, unit: 'px', showIf: (o) => o.preset === 'custom' },
        { id: 'height', label: 'Height', kind: 'number', default: 900, min: 1, max: MAX_SIDE, unit: 'px', showIf: (o) => o.preset === 'custom' },
        color('base', 'Base colour', '#0b1020'), color('c1', 'Colour 1', '#6366f1'), color('c2', 'Colour 2', '#ec4899'), color('c3', 'Colour 3', '#22d3ee'), color('c4', 'Colour 4', '#f59e0b'),
        { ...range('seed', 'Variation', 1, 500, 12, ''), help: 'Each number gives a different random arrangement. The same number always gives the same result, so note it down to get a design back.' },
        range('angle', 'Angle', 0, 360, 135, '°', 1, (o) => o.style === 'gradient'),
        { ...range('spread', 'Blend size', 20, 90, 60, '%', 1, (o) => o.style === 'mesh'), help: 'How far each colour reaches before it fades out.' },
        { ...range('density', 'Density', 2, 40, 8, '', 1, (o) => ['waves', 'shapes', 'dots'].includes(o.style)), help: 'How many waves, shapes or dots are drawn.' },
        { ...range('grain', 'Grain', 0, 40, 6, '%'), help: 'Adds fine speckle over the image, which hides the banding that smooth gradients can show. 0 turns it off.' },
        { id: 'format', label: 'Format', kind: 'select', default: 'png', choices: [{ value: 'png', label: 'PNG' }, { value: 'jpg', label: 'JPG' }, { value: 'webp', label: 'WebP' }] },
      ],
      run: async ({ opt }) => {
        const [pw, ph] = SIZES[opt.preset] ?? [opt.width, opt.height];
        const w = side(pw, 'Width'), h = side(ph, 'Height');
        const base = hex(opt.base, 'Base colour');
        const cols = [1, 2, 3, 4].map((i) => hex(opt[`c${i}`], `Colour ${i}`));
        const rand = rng(opt.seed);
        const { canvas, ctx } = makeCanvas(w, h);
        ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
        let css = '';
        if (opt.style === 'mesh') {
          const m = meshGradient(cols, base, opt.seed, opt.spread);
          for (const p of m.points) {
            // Same geometry as a CSS farthest-corner ellipse, so the CSS tab matches the image.
            const x = (p.x / 100) * w, y = (p.y / 100) * h;
            const rx = Math.max(x, w - x) * Math.SQRT2 || 1, ry = Math.max(y, h - y) * Math.SQRT2 || 1;
            ctx.save(); ctx.translate(x, y); ctx.scale(rx, ry);
            const g = ctx.createRadialGradient(0, 0, 0, 0, 0, opt.spread / 100);
            g.addColorStop(0, p.color); g.addColorStop(1, rgba(p.color, 0));
            ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, opt.spread / 100, 0, Math.PI * 2); ctx.fill(); ctx.restore();
          }
          css = `.background {\n  background-color: ${m.backgroundColor};\n  background-image:\n    ${m.backgroundImage};\n}`;
        } else if (opt.style === 'gradient') {
          const l = gradientLine(w, h, opt.angle);
          const g = ctx.createLinearGradient(l.x0, l.y0, l.x1, l.y1);
          cols.forEach((c, i) => g.addColorStop(i / (cols.length - 1), c));
          ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
          css = `.background {\n  background: ${gradientValue({ type: 'linear', angle: opt.angle, stops: cols.map((c) => ({ color: c })) })};\n}`;
        } else if (opt.style === 'waves') {
          const n = opt.density;
          for (let i = 0; i < n; i++) {
            const y0 = h * (0.2 + (0.75 * i) / n), amp = h * (0.03 + rand() * 0.06), f1 = 1 + rand() * 2, f2 = 2 + rand() * 3, p1 = rand() * 7, p2 = rand() * 7;
            ctx.beginPath(); ctx.moveTo(0, h);
            const step = Math.max(2, w / 400);
            for (let x = 0; x <= w + step; x += step) { const t = x / w; ctx.lineTo(x, y0 + amp * Math.sin(t * f1 * Math.PI * 2 + p1) + amp * 0.5 * Math.sin(t * f2 * Math.PI * 2 + p2)); }
            ctx.lineTo(w, h); ctx.closePath();
            ctx.globalAlpha = 0.55 + 0.4 * (i / n); ctx.fillStyle = cols[i % cols.length]; ctx.fill();
          }
          ctx.globalAlpha = 1;
        } else if (opt.style === 'shapes') {
          const n = opt.density * 3, unit = Math.min(w, h);
          for (let i = 0; i < n; i++) {
            const r = unit * (0.04 + rand() * 0.22), x = rand() * w, y = rand() * h;
            ctx.globalAlpha = 0.25 + rand() * 0.5; ctx.fillStyle = cols[Math.floor(rand() * cols.length)];
            ctx.beginPath();
            if (rand() < 0.6) ctx.arc(x, y, r, 0, Math.PI * 2);
            else { ctx.save(); ctx.translate(x, y); ctx.rotate(rand() * Math.PI); ctx.roundRect(-r, -r, r * 2, r * 2, r * 0.25); ctx.restore(); }
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        } else {
          const gap = Math.max(w, h) / (opt.density * 3), scale = 6;
          for (let y = gap / 2; y < h; y += gap) for (let x = gap / 2; x < w; x += gap) {
            const v = fractalNoise((x / w) * scale, (y / w) * scale, opt.seed, 3);
            ctx.globalAlpha = 0.35 + v * 0.65; ctx.fillStyle = cols[Math.min(cols.length - 1, Math.floor(contrast(v, 2.2) * cols.length))];
            ctx.beginPath(); ctx.arc(x, y, gap * (0.12 + v * 0.32), 0, Math.PI * 2); ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
        addGrain(ctx, w, h, opt.grain / 100, opt.seed);
        const image = { kind: 'image' as const, blob: await canvasBlob(canvas, opt.format, 0.92), filename: `background-${opt.style}-${w}x${h}.${opt.format}` };
        if (!css) return image;
        return { kind: 'multi', parts: [{ title: 'Image', output: image }, { title: 'CSS', output: { kind: 'code', language: 'css', value: css + (opt.grain ? '\n\n/* The grain in the image is not part of this CSS. */' : ''), filename: 'background.css' } }] };
      } },
  ],
});
