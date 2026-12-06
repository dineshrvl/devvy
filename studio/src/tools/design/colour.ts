import { defineTool, type Output } from '~/core/types';
import { oneFile, text } from '~/tools/_shared/files';
import { fileToCanvas, makeCanvas } from '~/tools/_shared/image';
import { hex, parseHex, rgbToHsl, round, swatchDoc, toHex, type Rgb } from './_lib';
import { paletteExports, type Palette } from './_export';

/* ---------- harmony ---------- */

export type Harmony = 'analogous' | 'complementary' | 'split' | 'triadic' | 'tetradic' | 'square' | 'mono';
/** Hue offsets in degrees from the base colour for each harmony rule. */
export function harmonyOffsets(rule: Harmony, count = 5): number[] {
  switch (rule) {
    case 'analogous': { const n = Math.max(2, count), half = (n - 1) / 2; return Array.from({ length: n }, (_, i) => Math.round((i - half) * 30)); }
    case 'complementary': return [0, 180];
    case 'split': return [0, 150, 210];
    case 'triadic': return [0, 120, 240];
    case 'tetradic': return [0, 60, 180, 240];
    case 'square': return [0, 90, 180, 270];
    case 'mono': return Array.from({ length: Math.max(2, count) }, () => 0);
  }
}
export const SCALE_STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];

export interface PaletteColour { name: string; hex: string }
export async function buildPalette(base: string, rule: Harmony, space: 'hsl' | 'oklch', count: number): Promise<PaletteColour[]> {
  const { converter, formatHex, clampChroma } = await import('culori');
  const src = hex(base, 'Base colour');
  const offsets = harmonyOffsets(rule, count);
  const out = (c: any) => formatHex(clampChroma(c, space === 'oklch' ? 'oklch' : 'hsl'))!;
  if (space === 'oklch') {
    const b = converter('oklch')(src)!;
    return offsets.map((o, i) => {
      const l = rule === 'mono' ? 0.25 + (0.7 * i) / (offsets.length - 1) : b.l;
      return { name: `color-${i + 1}`, hex: rule !== 'mono' && o === 0 ? src : out({ mode: 'oklch', l, c: b.c, h: ((b.h ?? 0) + o + 360) % 360 }) };
    });
  }
  const b = converter('hsl')(src)!;
  return offsets.map((o, i) => {
    const l = rule === 'mono' ? 0.15 + (0.75 * i) / (offsets.length - 1) : b.l;
    return { name: `color-${i + 1}`, hex: rule !== 'mono' && o === 0 ? src : out({ mode: 'hsl', h: ((b.h ?? 0) + o + 360) % 360, s: b.s, l }) };
  });
}
/** Tints and shades of one colour, lightest first, labelled 50 to 950. */
export async function buildScale(colour: string): Promise<{ step: number; hex: string }[]> {
  const { converter, formatHex, clampChroma } = await import('culori');
  const b = converter('oklch')(hex(colour))!;
  return SCALE_STEPS.map((step, i) => {
    const l = 0.975 - (i / (SCALE_STEPS.length - 1)) * 0.76;
    const c = b.c * (1 - Math.abs(l - 0.6) * 0.9);
    return { step, hex: formatHex(clampChroma({ mode: 'oklch', l, c: Math.max(0, c), h: b.h ?? 0 }, 'oklch'))! };
  });
}

export const cssVariables = (colours: { name: string; hex: string }[]) => `:root {\n${colours.map((c) => `  --${c.name}: ${c.hex};`).join('\n')}\n}`;
export async function oklchOf(h: string): Promise<string> {
  const { converter } = await import('culori');
  const c = converter('oklch')(h)!;
  return `oklch(${round(c.l * 100, 2)}% ${round(c.c, 4)} ${round(c.h ?? 0, 2)})`;
}
const describe = (h: string) => {
  const c = parseHex(h), hsl = rgbToHsl(c);
  return { rgb: `rgb(${c.r}, ${c.g}, ${c.b})`, hsl: `hsl(${Math.round(hsl.h)}, ${Math.round(hsl.s)}%, ${Math.round(hsl.l)}%)` };
};

/* ---------- parsing colour lists ---------- */

const COLOUR_TOKEN = /#[0-9a-f]{3,8}\b|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^)]*\)|[a-z]+/gi;
/** Every CSS colour found in free text, as #rrggbb, in order and without duplicates. */
export async function parseColours(src: string): Promise<{ input: string; hex: string }[]> {
  const { parse, formatHex } = await import('culori');
  const seen = new Set<string>(), out: { input: string; hex: string }[] = [];
  for (const m of src.match(COLOUR_TOKEN) ?? []) {
    const c = parse(m);
    if (!c) continue;
    const h = formatHex(c)!;
    if (!seen.has(h)) { seen.add(h); out.push({ input: m, hex: h }); }
  }
  return out;
}

/* ---------- median cut ---------- */

export interface Swatch extends Rgb { hex: string; count: number; share: number }
interface Bin { r: number; g: number; b: number; n: number }

/**
 * Median-cut quantisation over RGBA pixel data. Pixels are first pooled into a 5-bit-per-channel histogram,
 * then the box with the largest spread and population is split at its population median until there are enough boxes.
 */
export function medianCut(data: ArrayLike<number>, maxColours: number): Swatch[] {
  const hist = new Map<number, Bin>();
  let total = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
    let bin = hist.get(key);
    if (!bin) hist.set(key, (bin = { r: 0, g: 0, b: 0, n: 0 }));
    bin.r += data[i]; bin.g += data[i + 1]; bin.b += data[i + 2]; bin.n++; total++;
  }
  if (!total) return [];
  type Ch = 'r' | 'g' | 'b';
  const bins = [...hist.values()].map((b) => ({ r: b.r / b.n, g: b.g / b.n, b: b.b / b.n, n: b.n }));
  const measure = (box: Bin[]) => {
    let best: Ch = 'r', span = -1, n = 0;
    for (const ch of ['r', 'g', 'b'] as Ch[]) {
      let lo = 255, hi = 0;
      for (const p of box) { if (p[ch] < lo) lo = p[ch]; if (p[ch] > hi) hi = p[ch]; }
      if (hi - lo > span) { span = hi - lo; best = ch; }
    }
    for (const p of box) n += p.n;
    return { ch: best, span, n };
  };
  let boxes: Bin[][] = [bins];
  while (boxes.length < maxColours) {
    let pick = -1, score = 0;
    boxes.forEach((box, i) => { if (box.length < 2) return; const m = measure(box); const s = m.span * Math.sqrt(m.n); if (s > score) { score = s; pick = i; } });
    if (pick < 0) break;
    const box = boxes[pick], m = measure(box);
    box.sort((a, b) => a[m.ch] - b[m.ch]);
    let acc = 0, cut = 1;
    for (let i = 0; i < box.length; i++) { acc += box[i].n; if (acc >= m.n / 2) { cut = Math.min(box.length - 1, Math.max(1, i + 1)); break; } }
    boxes = [...boxes.slice(0, pick), box.slice(0, cut), box.slice(cut), ...boxes.slice(pick + 1)];
  }
  return boxes.map((box) => {
    let r = 0, g = 0, b = 0, n = 0;
    for (const p of box) { r += p.r * p.n; g += p.g * p.n; b += p.b * p.n; n += p.n; }
    const c = { r: Math.round(r / n), g: Math.round(g / n), b: Math.round(b / n) };
    return { ...c, hex: toHex(c), count: n, share: n / total };
  }).sort((a, b) => b.count - a.count);
}

async function extract(file: File, count: number, skipExtremes = false): Promise<Swatch[]> {
  const src = await fileToCanvas(file);
  const k = Math.min(1, 220 / Math.max(src.canvas.width, src.canvas.height));
  const small = makeCanvas(src.canvas.width * k, src.canvas.height * k);
  small.ctx.drawImage(src.canvas, 0, 0, small.canvas.width, small.canvas.height);
  const data = small.ctx.getImageData(0, 0, small.canvas.width, small.canvas.height).data;
  if (skipExtremes) for (let i = 0; i < data.length; i += 4) {
    const max = Math.max(data[i], data[i + 1], data[i + 2]), min = Math.min(data[i], data[i + 1], data[i + 2]);
    if (min > 242 || max < 14) data[i + 3] = 0;
  }
  const out = medianCut(data, count);
  if (!out.length) throw new Error('No visible pixels were found in this image.');
  return out;
}

const barDoc = (s: Swatch[]) => `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;padding:16px;font-family:system-ui,sans-serif;background:#fafafa;color:#18181b}
.bar{display:flex;height:72px;border-radius:10px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.15)}
.row{display:flex;align-items:center;gap:10px;padding:7px 2px;border-bottom:1px solid #e4e4e7;font:12px ui-monospace,Menlo,monospace}
.chip{width:28px;height:28px;border-radius:6px;box-shadow:inset 0 0 0 1px rgba(0,0,0,.1)}.pct{margin-left:auto;color:#71717a}
</style></head><body><div class="bar">${s.map((c) => `<div style="background:${c.hex};flex:${Math.max(c.share, 0.02)}" title="${c.hex}"></div>`).join('')}</div>
<div style="margin-top:12px">${s.map((c) => `<div class="row"><div class="chip" style="background:${c.hex}"></div><span>${c.hex}</span><span style="color:#71717a">rgb(${c.r}, ${c.g}, ${c.b})</span><span class="pct">${round(c.share * 100, 1)}%</span></div>`).join('')}</div></body></html>`;

const DEFICIENCIES = [
  { id: 'prot', name: 'Protanopia', note: 'red-weak' }, { id: 'deuter', name: 'Deuteranopia', note: 'green-weak' },
  { id: 'trit', name: 'Tritanopia', note: 'blue-weak' }, { id: 'mono', name: 'Achromatopsia', note: 'no colour' },
] as const;

export async function simulate(hexes: string[], severity: number): Promise<Record<string, string[]>> {
  const { filterDeficiencyProt, filterDeficiencyDeuter, filterDeficiencyTrit, filterGrayscale, formatHex, parse } = await import('culori');
  const s = Math.max(0, Math.min(1, severity));
  const f: Record<string, (c: any) => any> = { prot: filterDeficiencyProt(s), deuter: filterDeficiencyDeuter(s), trit: filterDeficiencyTrit(s), mono: filterGrayscale(s) };
  return Object.fromEntries(Object.entries(f).map(([k, fn]) => [k, hexes.map((h) => formatHex(fn(parse(h)!))!)]));
}

export default defineTool({
  id: 'colour-palettes', name: 'Colour Palettes', category: 'design', icon: 'Palette',
  description: 'Generate harmonious palettes, extract colours from images and check palettes for colour blindness.',
  keywords: ['color', 'colour', 'palette', 'swatch'],
  modes: [
    { id: 'palette-generator', name: 'Palette from a colour',
      help: {
        summary: 'Builds a colour palette from one base colour using a harmony rule from colour theory, and exports it ready for code and design tools. Use it to find colours that go with a brand colour.',
        steps: [
          'Pick the base colour.',
          'Choose a harmony. Analogous and Monochromatic also let you set how many colours.',
          'Turn on "Add tints and shades" for a light-to-dark scale of every colour.',
          'Copy the format you need from the tabs: CSS variables, Tailwind, SCSS, JSON or Figma tokens.',
        ],
        notes: [
          'Harmonies turn the hue by fixed angles: complementary by 180°, triadic by 120°, square by 90°, split complementary by 150° and 210°, tetradic by 60°, 180° and 240°, and analogous in steps of 30°.',
          'The colour wheel setting decides how hue is measured. HSL is the classic wheel; OKLCH is built around how the eye sees, so its colours look equally bright.',
          'Tints and shades run from 50 (lightest) to 950 (darkest), the numbering Tailwind uses. Your colour is kept as the main value and may not match any single step exactly.',
          'The Figma tokens tab is in the Design Tokens format ($type and $value), which Figma variables import, Tokens Studio and Style Dictionary can read.',
          'A harmony is a starting point. Check text and background pairs for contrast before using them.',
        ],
      },
      description: 'Colour harmonies from one base colour, exported as CSS variables, Tailwind config, SCSS, JSON and Figma design tokens.', keywords: ['harmony', 'complementary', 'triadic', 'analogous', 'color scheme'],
      options: [
        { id: 'base', label: 'Base colour', kind: 'color', default: '#3b82f6' },
        { id: 'rule', label: 'Harmony', kind: 'select', default: 'analogous', choices: [
          { value: 'analogous', label: 'Analogous' }, { value: 'complementary', label: 'Complementary' }, { value: 'split', label: 'Split complementary' },
          { value: 'triadic', label: 'Triadic' }, { value: 'tetradic', label: 'Tetradic' }, { value: 'square', label: 'Square' }, { value: 'mono', label: 'Monochromatic' }],
          help: 'Where the other colours sit on the colour wheel relative to the base. Analogous colours are neighbours, complementary is the opposite colour, triadic and square are evenly spaced, and monochromatic keeps one hue at different lightness.' },
        { id: 'count', label: 'Colours', kind: 'range', min: 2, max: 9, default: 5, showIf: (o) => o.rule === 'analogous' || o.rule === 'mono' },
        { id: 'space', label: 'Colour wheel', kind: 'select', default: 'hsl', choices: [{ value: 'hsl', label: 'HSL' }, { value: 'oklch', label: 'OKLCH' }], help: 'OKLCH keeps perceived lightness even across hues.' },
        { id: 'scale', label: 'Add tints and shades', kind: 'toggle', help: 'A 50 to 950 scale for every colour.' },
        { id: 'prefix', label: 'Variable prefix', kind: 'text', default: 'color', help: 'The start of each colour name. With "color" the names are color-1, color-2 and so on.' },
      ],
      run: async ({ opt }) => {
        const prefix = String(opt.prefix || 'color').trim().replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'color';
        const palette = (await buildPalette(opt.base, opt.rule, opt.space, opt.count)).map((c, i) => ({ name: `${prefix}-${i + 1}`, hex: c.hex }));
        const groups = [{ title: 'Palette', colours: palette.map((c) => ({ hex: c.hex, label: c.name })) }];
        const vars = [...palette];
        const json: Record<string, any> = Object.fromEntries(palette.map((c) => [c.name, c.hex]));
        if (opt.scale) for (const c of palette) {
          const scale = await buildScale(c.hex);
          groups.push({ title: c.name, colours: scale.map((s) => ({ hex: s.hex, label: String(s.step) })) });
          vars.push(...scale.map((s) => ({ name: `${c.name}-${s.step}`, hex: s.hex })));
          json[c.name] = { DEFAULT: c.hex, ...Object.fromEntries(scale.map((s) => [s.step, s.hex])) };
        }
        const css = cssVariables(vars);
        return { kind: 'multi', parts: [
          { title: 'Preview', output: { kind: 'html', html: swatchDoc(groups), source: css, filename: 'palette.css' } },
          ...paletteExports(json as Palette),
          { title: 'Values', output: { kind: 'table', columns: ['Name', 'Hex', 'RGB', 'HSL', 'OKLCH'], rows: await Promise.all(vars.map(async (c) => [c.name, c.hex, describe(c.hex).rgb, describe(c.hex).hsl, await oklchOf(c.hex)])), filename: 'palette.csv' } },
        ] };
      } },

    { id: 'color-blindness-simulator', name: 'Colour blindness check',
      help: {
        summary: 'Shows how a set of colours looks to people with each type of colour vision deficiency (colour blindness). Use it to check that chart colours, status colours or a palette can still be told apart.',
        steps: [
          'Enter the colours, one per line, as hex codes, rgb(), hsl() or CSS colour names.',
          'Compare the rows in Preview. Colours that look the same in a row will be confused by people with that condition.',
          'Open Values for the simulated hex codes.',
        ],
        notes: [
          'Protanopia and deuteranopia are the red-green types and are by far the most common. Tritanopia (blue-yellow) and achromatopsia (no colour at all) are rare.',
          'At 100 % severity a colour sense is treated as missing. Most affected people have a milder form, so lower the severity to see that.',
          'Any word that is a CSS colour name is picked up as a colour, including ordinary words such as "tan" or "red". Repeated colours are shown once.',
          'This is an approximation from a mathematical model. Do not rely on colour alone to carry meaning; add labels, icons or patterns.',
        ],
      },
      description: 'See how a set of colours looks with each type of colour vision deficiency.', keywords: ['color blind', 'protanopia', 'deuteranopia', 'tritanopia', 'accessibility', 'a11y'],
      inputs: [{ id: 'src', kind: 'code', label: 'Colours', language: 'plaintext', placeholder: 'One colour per line: hex, rgb(), hsl() or a CSS name', sample: '#e11d48\n#16a34a\n#2563eb\n#f59e0b\nrgb(124, 58, 237)\nteal' }],
      options: [{ id: 'severity', label: 'Severity', kind: 'range', min: 10, max: 100, default: 100, unit: '%', step: 10, help: '100% is full dichromacy. Lower values model the milder, more common forms.' }],
      run: async (ctx) => {
        const found = await parseColours(text(ctx));
        if (!found.length) throw new Error('No colours were recognised. Use hex codes, rgb(), hsl() or CSS colour names.');
        const hexes = found.map((c) => c.hex);
        const sim = await simulate(hexes, ctx.opt.severity / 100);
        const groups = [{ title: 'Normal vision', colours: hexes.map((h) => ({ hex: h })) },
          ...DEFICIENCIES.map((d) => ({ title: `${d.name} (${d.note})`, colours: sim[d.id].map((h) => ({ hex: h })) }))];
        const out: Output = { kind: 'multi', parts: [
          { title: 'Preview', output: { kind: 'html', html: swatchDoc(groups) } },
          { title: 'Values', output: { kind: 'table', columns: ['Input', 'Normal', ...DEFICIENCIES.map((d) => d.name)], rows: found.map((c, i) => [c.input, c.hex, ...DEFICIENCIES.map((d) => sim[d.id][i])]), filename: 'colour-blindness.csv' } },
        ] };
        return out;
      } },

    { id: 'image-palette', name: 'Palette from an image',
      help: {
        summary: 'Reduces a photo or picture to a small palette of its main colours and exports it as CSS variables, Tailwind, SCSS, JSON and Figma tokens. Use it to build a colour scheme from a photo, logo or screenshot.',
        steps: [
          'Drop or choose an image.',
          'Set how many colours you want and the order to list them in.',
          'Copy the format you need from the tabs.',
        ],
        notes: [
          'The colours are found by median cut: the image\'s colours are sorted into groups of similar shades and each group is averaged. A palette colour is therefore an average and may not match any single pixel exactly.',
          'The image is shrunk to 220 px on its longer side first, so small details have little effect.',
          'Transparent pixels are ignored.',
          'To see how much of the image each colour covers, use Dominant colours.',
        ],
      },
      description: 'Turn a photo into a small palette, exported as CSS variables, Tailwind config, SCSS, JSON and Figma design tokens.', keywords: ['photo palette', 'image colors', 'css variables'],
      inputs: [{ id: 'file', kind: 'file', accept: 'image/*', hint: 'PNG, JPG, WebP or GIF' }],
      options: [
        { id: 'count', label: 'Colours', kind: 'range', min: 2, max: 12, default: 6 },
        { id: 'order', label: 'Order', kind: 'select', default: 'share', choices: [{ value: 'share', label: 'Most used' }, { value: 'light', label: 'Light to dark' }, { value: 'hue', label: 'By hue' }] },
        { id: 'prefix', label: 'Variable prefix', kind: 'text', default: 'palette', help: 'The start of each colour name. With "palette" the names are palette-1, palette-2 and so on.' },
      ],
      run: async (ctx) => {
        const swatches = await extract(oneFile(ctx), ctx.opt.count);
        if (ctx.opt.order === 'light') swatches.sort((a, b) => rgbToHsl(b).l - rgbToHsl(a).l);
        if (ctx.opt.order === 'hue') swatches.sort((a, b) => rgbToHsl(a).h - rgbToHsl(b).h);
        const prefix = String(ctx.opt.prefix || 'palette').trim().replace(/[^a-zA-Z0-9_-]+/g, '-') || 'palette';
        const named = swatches.map((s, i) => ({ name: `${prefix}-${i + 1}`, hex: s.hex }));
        const css = cssVariables(named);
        return { kind: 'multi', parts: [
          { title: 'Preview', output: { kind: 'html', html: swatchDoc([{ colours: named.map((c) => ({ hex: c.hex, label: c.name })) }]), source: css, filename: 'palette.css' } },
          ...paletteExports(Object.fromEntries(named.map((c) => [c.name, c.hex]))),
        ] };
      } },

    { id: 'color-extractor', name: 'Dominant colours',
      help: {
        summary: 'Lists the dominant colours in an image with the share of the image each one covers, as hex, RGB and HSL. Use it to read brand colours from a logo or to see which colours make up a picture.',
        steps: [
          'Drop or choose an image.',
          'Set how many colours to find.',
          'For a logo or product shot on a plain background, turn on "Ignore near-white and near-black".',
        ],
        notes: [
          'The colours are found by median cut: similar shades are grouped and each group is averaged, so a value may differ slightly from the exact brand colour. For one exact pixel, use the Colour Picker.',
          'Share % is the part of the visible pixels that fell into each group. The image is shrunk to 220 px on its longer side before counting.',
          'Transparent pixels are ignored.',
        ],
      },
      description: 'List the dominant colours in an image with how much of it each covers.', keywords: ['dominant color', 'eyedropper', 'image colors', 'hex from image'],
      inputs: [{ id: 'file', kind: 'file', accept: 'image/*', hint: 'PNG, JPG, WebP or GIF' }],
      options: [
        { id: 'count', label: 'Colours', kind: 'range', min: 1, max: 16, default: 8 },
        { id: 'skip', label: 'Ignore near-white and near-black', kind: 'toggle', help: 'Useful for logos and product shots on plain backgrounds.' },
      ],
      run: async (ctx) => {
        const s = await extract(oneFile(ctx), ctx.opt.count, ctx.opt.skip);
        return { kind: 'multi', parts: [
          { title: 'Preview', output: { kind: 'html', html: barDoc(s), source: s.map((c) => c.hex).join('\n'), filename: 'colours.txt' } },
          { title: 'Values', output: { kind: 'table', columns: ['Hex', 'RGB', 'HSL', 'Share %'], rows: s.map((c) => [c.hex, describe(c.hex).rgb, describe(c.hex).hsl, round(c.share * 100, 1)]), filename: 'colours.csv' } },
          { title: 'Hex list', output: { kind: 'code', value: s.map((c) => c.hex).join('\n'), filename: 'colours.txt' } },
        ] };
      } },
  ],
});
