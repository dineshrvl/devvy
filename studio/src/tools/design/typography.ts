import { defineTool, type OptionSpec, type OptValues, type Output } from '~/core/types';
import { fmt, num, oneFile } from '~/tools/_shared/files';
import { canvasBlob, makeCanvas } from '~/tools/_shared/image';
import { esc, hex, round } from './_lib';

const n = (id: string, label: string, def: number, unit?: string, extra: Partial<{ min: number; max: number; step: number; showIf: (o: OptValues) => boolean; help: string }> = {}): OptionSpec =>
  ({ id, label, kind: 'number', default: def, ...(unit ? { unit } : {}), ...extra });
const doc = (css: string, body: string) => `<!doctype html><html><head><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;padding:20px;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#fff;color:#18181b}${css}</style></head><body>${body}</body></html>`;
const positive = (v: unknown, label: string) => { const x = num(v, label); if (x <= 0) throw new Error(`${label} must be greater than zero.`); return x; };

/* ---------- type scale ---------- */

export const RATIOS: [string, number][] = [
  ['Minor second', 1.067], ['Major second', 1.125], ['Minor third', 1.2], ['Major third', 1.25], ['Perfect fourth', 1.333],
  ['Augmented fourth', 1.414], ['Perfect fifth', 1.5], ['Golden ratio', 1.618],
];
export interface ScaleStep { step: number; px: number; rem: number }
export function typeScale(base: number, ratio: number, up: number, down: number, root = 16): ScaleStep[] {
  const out: ScaleStep[] = [];
  for (let s = up; s >= -down; s--) { const px = base * ratio ** s; out.push({ step: s, px: round(px, 2), rem: round(px / root, 3) }); }
  return out;
}

/* ---------- fluid type ---------- */

export interface Fluid { css: string; slopeVw: number; interceptRem: number; at(viewport: number): number }
/** A clamp() that grows linearly from minPx at minVw to maxPx at maxVw. */
export function fluidClamp(minPx: number, maxPx: number, minVw: number, maxVw: number, root = 16): Fluid {
  if (maxVw === minVw) throw new Error('The two viewport widths must be different.');
  const slope = (maxPx - minPx) / (maxVw - minVw), intercept = minPx - slope * minVw;
  const lo = Math.min(minPx, maxPx), hi = Math.max(minPx, maxPx);
  const slopeVw = round(slope * 100, 4), interceptRem = round(intercept / root, 4);
  const mid = `${interceptRem}rem ${slopeVw < 0 ? '-' : '+'} ${Math.abs(slopeVw)}vw`;
  return { css: `clamp(${round(lo / root, 4)}rem, ${mid}, ${round(hi / root, 4)}rem)`, slopeVw, interceptRem,
    at: (vw) => Math.max(lo, Math.min(hi, intercept + slope * vw)) };
}

/* ---------- spacing ---------- */

export type SpacingKind = 'multiples' | 'geometric' | 'fibonacci';
const MULTIPLES = [0, 0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64];
export function spacingScale(kind: SpacingKind, base: number, steps: number, ratio = 1.5, root = 16): { token: string; px: number; rem: number }[] {
  let values: [string, number][];
  if (kind === 'multiples') values = MULTIPLES.slice(0, steps).map((m) => [String(m).replace('.', '-'), base * m]);
  else if (kind === 'geometric') values = Array.from({ length: steps }, (_, i) => [String(i + 1), base * ratio ** i]);
  else { const f = [1, 2]; while (f.length < steps) f.push(f[f.length - 1] + f[f.length - 2]); values = f.slice(0, steps).map((m, i) => [String(i + 1), base * m]); }
  return values.map(([token, px]) => ({ token, px: round(px, 2), rem: round(px / root, 4) }));
}

/* ---------- aspect ratio ---------- */

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
/** 1920 x 1080 -> [16, 9]. Decimal sizes are handled to three places. */
export function simplifyRatio(w: number, h: number): [number, number] {
  const a = Math.round(w * 1000), b = Math.round(h * 1000), g = gcd(a, b) || 1;
  return [a / g, b / g];
}
const COMMON: [string, number][] = [['1:1', 1], ['5:4', 1.25], ['4:3', 4 / 3], ['3:2', 1.5], ['16:10', 1.6], ['16:9', 16 / 9], ['1.85:1', 1.85], ['2:1', 2], ['21:9', 21 / 9], ['2.39:1', 2.39], ['4:5', 0.8], ['3:4', 0.75], ['2:3', 2 / 3], ['9:16', 9 / 16]];
export function nearestCommon(ratio: number): string {
  return COMMON.reduce((best, c) => (Math.abs(c[1] - ratio) < Math.abs(best[1] - ratio) ? c : best))[0];
}

/* ---------- fonts ---------- */

const STACKS: Record<string, [string, string]> = {
  system: ['System sans', 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'],
  grotesque: ['Neo-grotesque', '"Helvetica Neue", Helvetica, Arial, "Liberation Sans", sans-serif'],
  humanist: ['Humanist sans', 'Optima, Candara, "Gill Sans", "Gill Sans MT", "Trebuchet MS", sans-serif'],
  geometric: ['Geometric sans', 'Avenir, "Avenir Next", Futura, "Century Gothic", "URW Gothic", sans-serif'],
  rounded: ['Rounded sans', 'ui-rounded, "Arial Rounded MT Bold", "Hiragino Maru Gothic ProN", Quicksand, sans-serif'],
  condensed: ['Condensed sans', '"Avenir Next Condensed", "Arial Narrow", "Roboto Condensed", "Liberation Sans Narrow", sans-serif'],
  display: ['Heavy display', 'Impact, Haettenschweiler, "Franklin Gothic Bold", "Arial Black", sans-serif'],
  georgia: ['Screen serif', 'Georgia, Cambria, "Times New Roman", Times, serif'],
  oldstyle: ['Old-style serif', '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", "URW Palladio L", serif'],
  transitional: ['Transitional serif', 'Charter, "Bitstream Charter", "Sitka Text", Cambria, serif'],
  didone: ['High-contrast serif', 'Didot, "Bodoni 72", "Bodoni MT", "Playfair Display", "Times New Roman", serif'],
  slab: ['Slab serif', 'Rockwell, "Rockwell Nova", "Roboto Slab", "DejaVu Serif", serif'],
  mono: ['Monospace', 'ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace'],
};
export const PAIRS: { id: string; name: string; heading: string; body: string; note: string }[] = [
  { id: 'editorial', name: 'Editorial: high-contrast serif + system sans', heading: 'didone', body: 'system', note: 'Elegant headlines over a neutral, very readable body.' },
  { id: 'bookish', name: 'Bookish: old-style serif + humanist sans', heading: 'oldstyle', body: 'humanist', note: 'Warm and literary. Works for long-form writing.' },
  { id: 'modern', name: 'Modern: geometric sans + screen serif', heading: 'geometric', body: 'georgia', note: 'Clean headings with a comfortable reading serif.' },
  { id: 'product', name: 'Product: system sans + system sans', heading: 'system', body: 'system', note: 'One family, contrast from weight and size only.' },
  { id: 'news', name: 'News: screen serif + neo-grotesque', heading: 'georgia', body: 'grotesque', note: 'Traditional headline voice with a plain body.' },
  { id: 'technical', name: 'Technical: monospace + system sans', heading: 'mono', body: 'system', note: 'For developer tools, docs and changelogs.' },
  { id: 'poster', name: 'Poster: heavy display + transitional serif', heading: 'display', body: 'transitional', note: 'Loud headings that need a calm body to balance them.' },
  { id: 'friendly', name: 'Friendly: rounded sans + humanist sans', heading: 'rounded', body: 'humanist', note: 'Soft and approachable.' },
  { id: 'magazine', name: 'Magazine: condensed sans + old-style serif', heading: 'condensed', body: 'oldstyle', note: 'Tight headlines save space above generous body text.' },
  { id: 'slab', name: 'Sturdy: slab serif + neo-grotesque', heading: 'slab', body: 'grotesque', note: 'Confident, slightly industrial.' },
  { id: 'classic', name: 'Classic: transitional serif + transitional serif', heading: 'transitional', body: 'transitional', note: 'A single serif family throughout.' },
  { id: 'contrast', name: 'Reverse: humanist sans + high-contrast serif', heading: 'humanist', body: 'didone', note: 'Sans headings over a refined serif body.' },
];
export function pairCss(pairId: string, o: { headSize: number; bodySize: number; headWeight: number; leading: number }): string {
  const p = PAIRS.find((x) => x.id === pairId) ?? PAIRS[0];
  return `h1, h2, h3 {\n  font-family: ${STACKS[p.heading][1]};\n  font-weight: ${o.headWeight};\n  font-size: ${o.headSize}px;\n  line-height: 1.15;\n  letter-spacing: -0.01em;\n}\n\nbody {\n  font-family: ${STACKS[p.body][1]};\n  font-size: ${o.bodySize}px;\n  line-height: ${o.leading};\n}`;
}

/* ---------- favicon ---------- */

/** Pack PNG images into one .ico file (PNG-compressed entries, supported by every current browser and OS). */
export function buildIco(images: { size: number; data: Uint8Array }[]): Uint8Array {
  if (!images.length) throw new Error('An icon needs at least one image.');
  const head = 6 + images.length * 16;
  const out = new Uint8Array(head + images.reduce((s, i) => s + i.data.length, 0));
  const v = new DataView(out.buffer);
  v.setUint16(2, 1, true); v.setUint16(4, images.length, true);
  let offset = head;
  images.forEach((img, i) => {
    const e = 6 + i * 16;
    out[e] = img.size >= 256 ? 0 : img.size; out[e + 1] = img.size >= 256 ? 0 : img.size;
    v.setUint16(e + 4, 1, true); v.setUint16(e + 6, 32, true);
    v.setUint32(e + 8, img.data.length, true); v.setUint32(e + 12, offset, true);
    out.set(img.data, offset); offset += img.data.length;
  });
  return out;
}

const FAVICON_FONTS: Record<string, string> = { sans: STACKS.system[1], serif: STACKS.georgia[1], mono: STACKS.mono[1], rounded: STACKS.rounded[1], display: STACKS.display[1] };
function drawFavicon(size: number, o: OptValues): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(size, size);
  if (!o.transparent) {
    ctx.fillStyle = hex(o.bg, 'Background');
    ctx.beginPath();
    if (o.shape === 'circle') ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    else if (o.shape === 'rounded') ctx.roundRect(0, 0, size, size, size * 0.22);
    else ctx.rect(0, 0, size, size);
    ctx.fill();
  }
  const label = String(o.text ?? '').trim();
  let fontPx = (size * o.scale) / 100;
  const font = () => `${o.weight} ${fontPx}px ${FAVICON_FONTS[o.font] ?? FAVICON_FONTS.sans}, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"`;
  ctx.font = font();
  const wide = ctx.measureText(label).width, max = size * 0.9;
  if (wide > max) { fontPx *= max / wide; ctx.font = font(); }
  const m = ctx.measureText(label);
  ctx.fillStyle = hex(o.fg, 'Text colour'); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  // Centre on the ink box of the glyphs, not the font's line box, so single letters sit in the middle.
  const y = size / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
  const x = size / 2 + (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2;
  ctx.fillText(label, x, y);
  return canvas;
}

/* ---------- font inspector ---------- */

const NAME_FIELDS: [string, string][] = [['fontFamily', 'Family'], ['fontSubfamily', 'Style'], ['fullName', 'Full name'], ['postScriptName', 'PostScript name'], ['version', 'Version'],
  ['designer', 'Designer'], ['manufacturer', 'Foundry'], ['copyright', 'Copyright'], ['license', 'Licence'], ['licenseURL', 'Licence URL'], ['description', 'Description']];
const FEATURE_NAMES: Record<string, string> = { liga: 'Standard ligatures', dlig: 'Discretionary ligatures', kern: 'Kerning', smcp: 'Small capitals', c2sc: 'Capitals to small capitals', onum: 'Old-style figures', lnum: 'Lining figures',
  tnum: 'Tabular figures', pnum: 'Proportional figures', frac: 'Fractions', sups: 'Superscript', subs: 'Subscript', calt: 'Contextual alternates', salt: 'Stylistic alternates', swsh: 'Swashes', zero: 'Slashed zero',
  case: 'Case-sensitive forms', ordn: 'Ordinals', locl: 'Localised forms', mark: 'Mark positioning', mkmk: 'Mark-to-mark positioning', ccmp: 'Glyph composition', aalt: 'Access all alternates', numr: 'Numerators', dnom: 'Denominators', cpsp: 'Capital spacing', rlig: 'Required ligatures', hist: 'Historical forms', titl: 'Titling alternates' };
export const featureName = (tag: string) => FEATURE_NAMES[tag] ?? (/^ss\d\d$/.test(tag) ? `Stylistic set ${Number(tag.slice(2))}` : /^cv\d\d$/.test(tag) ? `Character variant ${Number(tag.slice(2))}` : '');
const WEIGHTS: Record<number, string> = { 100: 'Thin', 200: 'Extra light', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semi bold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' };

const sizeChoices = [{ value: 'px', label: 'px' }, { value: 'rem', label: 'rem' }];

/** Rows for the details table from a fontkit font. Pure, so it can be tested without a canvas. */
export function fontkitRows(font: any, sig: string, fileSize: number, faces = 1): { label: string; value: string; hint?: string }[] {
  const upm = font.unitsPerEm, os2 = font['OS/2'] ?? {}, post = font.post ?? {};
  const rec = (k: string) => { const r = font.name?.records?.[k]; return r ? String(r.en ?? Object.values(r)[0] ?? '').trim() : ''; };
  const names: [string, string][] = [['Family', font.familyName ?? rec('fontFamily')], ['Style', font.subfamilyName ?? rec('fontSubfamily')], ['Full name', font.fullName ?? rec('fullName')],
    ['PostScript name', font.postscriptName ?? rec('postscriptName')], ['Version', rec('version')], ['Designer', rec('designer')], ['Manufacturer', rec('manufacturer')], ['Copyright', font.copyright ?? rec('copyright')], ['Licence', rec('license')], ['Licence URL', rec('licenseURL')]];
  const tables = Object.keys(font.directory?.tables ?? {});
  const cff = tables.includes('CFF ') || tables.includes('CFF2');
  const rows: { label: string; value: string; hint?: string }[] = [
    ...names.filter(([, v]) => v && String(v).trim()).map(([label, value]) => ({ label, value: String(value).trim() })),
    { label: 'Format', value: `${sig === 'wOF2' ? 'WOFF2' : 'Font collection'} with ${cff ? 'CFF (PostScript)' : 'TrueType'} outlines`, hint: sig === 'ttcf' ? `${faces} faces in the file; the first is shown` : 'Brotli-compressed; decoded on this device' },
    { label: 'Glyphs', value: String(font.numGlyphs) }, { label: 'Units per em', value: String(upm) },
    { label: 'Ascender', value: String(font.ascent) }, { label: 'Descender', value: String(font.descent) }, { label: 'Line gap', value: String(font.lineGap ?? 0) },
    ...(font.xHeight ? [{ label: 'x-height', value: String(font.xHeight), hint: `${round(font.xHeight / upm, 3)} em` }] : []),
    ...(font.capHeight ? [{ label: 'Cap height', value: String(font.capHeight), hint: `${round(font.capHeight / upm, 3)} em` }] : []),
    ...(os2.usWeightClass ? [{ label: 'Weight class', value: `${os2.usWeightClass}${WEIGHTS[os2.usWeightClass] ? ` (${WEIGHTS[os2.usWeightClass]})` : ''}` }] : []),
    ...(os2.usWidthClass ? [{ label: 'Width class', value: String(os2.usWidthClass) }] : []),
    { label: 'Italic angle', value: `${round(font.italicAngle ?? 0, 2)}°` },
    ...(post.isFixedPitch !== undefined ? [{ label: 'Monospaced', value: post.isFixedPitch ? 'Yes' : 'No' }] : []),
    ...(font.bbox ? [{ label: 'Bounding box', value: `${font.bbox.minX}, ${font.bbox.minY} to ${font.bbox.maxX}, ${font.bbox.maxY}` }] : []),
    { label: 'Characters covered', value: String(font.characterSet?.length ?? '-') },
    { label: 'Tables', value: tables.map((t) => t.trim()).join(' ') },
    { label: 'File size', value: `${fmt(fileSize / 1024, 1)} KB` },
  ];
  const axes = Object.entries(font.variationAxes ?? {}) as [string, any][];
  if (axes.length) rows.push({ label: 'Variable axes', value: axes.map(([tag, a]) => `${tag} ${a.min}–${a.max} (default ${a.default})${a.name ? ` ${a.name}` : ''}`).join('\n') });
  const named = Object.keys(font.namedVariations ?? {});
  if (named.length) rows.push({ label: 'Named instances', value: named.join(', ') });
  return rows;
}

async function inspectWithFontkit(file: File, buf: ArrayBuffer, sig: string, opt: Record<string, any>): Promise<Output> {
  const mod: any = await import('@pdf-lib/fontkit');
  const fk = mod.default?.create ? mod.default : mod;
  let opened: any;
  try { opened = fk.create(new Uint8Array(buf)); } catch { throw new Error(sig === 'wOF2' ? 'This WOFF2 file could not be decoded. It may be damaged.' : 'This font collection could not be read.'); }
  const faces: any[] = opened.fonts ?? [opened], font = faces[0];
  if (!font) throw new Error('No font was found in this file.');
  const rows = fontkitRows(font, sig, file.size, faces.length);
  if (faces.length > 1) rows.push({ label: 'Faces in the collection', value: faces.map((f) => f.fullName ?? f.postscriptName).join('\n') });
  const tableOf = (t: string) => { try { return font[t]; } catch { return undefined; } };
  const feats = new Map<string, Set<string>>();
  for (const t of ['GSUB', 'GPOS']) for (const f of tableOf(t)?.featureList ?? []) { if (!feats.has(f.tag)) feats.set(f.tag, new Set()); feats.get(f.tag)!.add(t); }
  if (!feats.size) for (const tag of font.availableFeatures ?? []) feats.set(tag, new Set(['layout']));
  const featRows = [...feats.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([tag, t]) => [tag, featureName(tag), [...t].join(', ')]);

  const lines = [String(opt.sample || 'Sample'), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz', '0123456789 !?&@#%()[]{}'];
  const size = opt.size, pad = Math.round(size * 0.5), lh = Math.round(size * 1.35), k = size / font.unitsPerEm;
  const runs = lines.map((l) => font.layout(l));
  const width = Math.min(8000, Math.ceil(Math.max(...runs.map((r) => r.advanceWidth * k)) + pad * 2));
  const { canvas, ctx: c } = makeCanvas(width, lh * lines.length + pad * 2);
  c.fillStyle = hex(opt.paper, 'Background'); c.fillRect(0, 0, canvas.width, canvas.height);
  c.fillStyle = hex(opt.ink, 'Text colour');
  runs.forEach((run, i) => {
    let x = pad;
    run.glyphs.forEach((g: any, j: number) => {
      const p = run.positions[j];
      c.save(); c.translate(x + p.xOffset * k, pad + lh * i + size - p.yOffset * k); c.scale(k, -k);
      c.beginPath(); g.path.toFunction()(c); c.fill();
      c.restore();
      x += p.xAdvance * k;
    });
  });
  return { kind: 'multi', parts: [
    { title: 'Details', output: { kind: 'kv', rows } },
    { title: 'Sample', output: { kind: 'image', blob: await canvasBlob(canvas), filename: `${(font.postscriptName || file.name).replace(/\.[^.]+$/, '')}-sample.png` } },
    { title: `Features (${featRows.length})`, output: { kind: 'table', columns: ['Tag', 'Meaning', 'Table'], rows: featRows, filename: 'font-features.csv' } },
  ] };
}

export default defineTool({
  id: 'type-layout', name: 'Typography and Layout', category: 'design', icon: 'Type',
  description: 'Type scales, fluid font sizes, spacing tokens, ratios, print resolution, font pairing, font file details and text favicons.',
  keywords: ['typography', 'font', 'layout', 'scale'],
  modes: [
    { id: 'type-scale', name: 'Type scale',
      help: {
        summary: 'Builds a type scale: a set of font sizes for body text and headings in which each size is the one before multiplied by a fixed ratio. Sizes made this way look related, which gives a page a consistent hierarchy.',
        steps: [
          'Set the base size, normally your body text size.',
          'Choose a ratio. Small ratios give gentle steps; large ones give dramatic headings.',
          'Check the sizes in Preview, then copy the CSS variables.',
        ],
        example: { input: 'Base 16 px, ratio 1.25', output: 'Step 0: 16px (1rem)\nStep +1: 20px (1.25rem)\nStep -1: 12.8px (0.8rem)' },
        notes: [
          'Each size is base × ratio raised to the step number. Step 0 is the base, positive steps are larger and negative steps smaller.',
          'The ratio names (major third, perfect fourth and so on) come from musical intervals.',
          'rem is a unit relative to the root font size, so sizes in rem follow a reader\'s browser font setting. Sizes in px do not.',
          'Variables are named --font-size-0, --font-size-1 and so on; steps below the base are --font-size-minus-1.',
        ],
      },
      description: 'A modular font-size scale from a base size and ratio.', keywords: ['modular scale', 'font sizes', 'heading sizes'],
      options: [
        n('base', 'Base size', 16, 'px', { min: 1 }),
        { id: 'ratio', label: 'Ratio', kind: 'select', default: '1.25', choices: [...RATIOS.map(([name, r]) => ({ value: String(r), label: `${r} · ${name}` })), { value: 'custom', label: 'Custom ratio' }] },
        n('custom', 'Custom ratio', 1.3, undefined, { min: 1.01, step: 0.01, showIf: (o) => o.ratio === 'custom' }),
        { id: 'up', label: 'Steps above base', kind: 'range', min: 1, max: 10, default: 6, help: 'How many larger sizes to make, for headings.' },
        { id: 'down', label: 'Steps below base', kind: 'range', min: 0, max: 4, default: 2, help: 'How many smaller sizes to make, for captions and small print.' },
        n('root', 'Root font size', 16, 'px', { min: 1, help: 'Used to convert px to rem.' }),
        { id: 'unit', label: 'CSS unit', kind: 'select', default: 'rem', choices: sizeChoices },
        { id: 'sample', label: 'Sample text', kind: 'text', default: 'The quick brown fox jumps' },
      ],
      run: ({ opt }) => {
        const ratio = opt.ratio === 'custom' ? positive(opt.custom, 'a ratio') : Number(opt.ratio);
        if (ratio <= 1) throw new Error('The ratio must be greater than 1.');
        const steps = typeScale(positive(opt.base, 'a base size'), ratio, opt.up, opt.down, positive(opt.root, 'a root font size'));
        const css = `:root {\n${steps.map((s) => `  --font-size-${s.step < 0 ? `minus-${-s.step}` : s.step}: ${opt.unit === 'rem' ? `${s.rem}rem` : `${s.px}px`};`).join('\n')}\n}`;
        const body = steps.map((s) => `<div class="r"><span>${s.step > 0 ? '+' : ''}${s.step} · ${s.px}px · ${s.rem}rem</span><div style="font-size:${s.px}px">${esc(opt.sample || 'Sample')}</div></div>`).join('');
        return { kind: 'multi', parts: [
          { title: 'Preview', output: { kind: 'html', html: doc('.r{padding:8px 0;border-bottom:1px solid #e4e4e7}.r span{font:11px ui-monospace,Menlo,monospace;color:#71717a}.r div{line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600}', body), source: css, filename: 'type-scale.css' } },
          { title: 'Sizes', output: { kind: 'table', columns: ['Step', 'px', 'rem'], rows: steps.map((s) => [s.step, s.px, s.rem]), filename: 'type-scale.csv' } },
          { title: 'CSS variables', output: { kind: 'code', language: 'css', value: css, filename: 'type-scale.css' } },
        ] };
      } },

    { id: 'responsive-font-calculator', name: 'Fluid font size',
      help: {
        summary: 'Works out a CSS clamp() value that makes a font size grow smoothly with the width of the screen, from a smallest size on phones to a largest on wide screens, without media queries. The size follows a straight line between the two screen widths you give and is held at the smallest and largest outside them.',
        steps: [
          'Enter the smallest and largest size you want.',
          'Enter the two screen widths between which the size should grow.',
          'Copy the declaration. Open "By viewport" to check the size at common widths.',
        ],
        example: { input: 'Smallest 18 px at 360 px wide, largest 40 px at 1280 px wide', output: 'font-size: clamp(1.125rem, 0.587rem + 2.3913vw, 2.5rem);' },
        notes: [
          'clamp(minimum, preferred, maximum) uses the middle value but never goes below the first or above the last. The middle value mixes rem and vw (1vw is 1 % of the screen width) so it grows in a straight line between your two widths.',
          'Because rem is part of the middle value, the text still responds when a reader zooms or changes their browser font size.',
          'The preview pane acts as the screen. Resize it to watch the text change.',
          'The two viewport widths must be different.',
        ],
      },
      description: 'A clamp() value that scales a size smoothly between two viewport widths.', keywords: ['clamp', 'fluid typography', 'responsive', 'vw'],
      options: [
        n('min', 'Smallest size', 18, 'px', { min: 0 }), n('max', 'Largest size', 40, 'px', { min: 0 }),
        n('minVw', 'Smallest viewport', 360, 'px', { min: 1, help: 'The screen width at or below which the smallest size is used.' }), n('maxVw', 'Largest viewport', 1280, 'px', { min: 1, help: 'The screen width at or above which the largest size is used.' }),
        n('root', 'Root font size', 16, 'px', { min: 1, help: 'The font size of the page, used to convert px to rem. Browsers use 16 unless the site changes it.' }),
        { id: 'prop', label: 'CSS property', kind: 'text', default: 'font-size', help: 'The property the value is for. Fluid values also work for padding, margin and gap.' },
      ],
      run: ({ opt }) => {
        const f = fluidClamp(num(opt.min, 'the smallest size'), num(opt.max, 'the largest size'), positive(opt.minVw, 'the smallest viewport'), positive(opt.maxVw, 'the largest viewport'), positive(opt.root, 'a root font size'));
        const prop = String(opt.prop || 'font-size').trim();
        const widths = [...new Set([320, 375, opt.minVw, 768, 1024, opt.maxVw, 1440, 1920])].sort((a, b) => a - b);
        return { kind: 'multi', parts: [
          { title: 'Result', output: { kind: 'kv', hero: true, rows: [
            { label: 'CSS value', value: f.css }, { label: 'Declaration', value: `${prop}: ${f.css};` },
            { label: 'Growth', value: `${f.slopeVw}vw`, hint: 'per 1% of viewport width' }, { label: 'Offset', value: `${f.interceptRem}rem` },
          ] } },
          { title: 'By viewport', output: { kind: 'table', columns: ['Viewport px', 'Size px', 'Size rem'], rows: widths.map((w) => [w, round(f.at(w), 2), round(f.at(w) / opt.root, 3)]), filename: 'fluid-size.csv' } },
          { title: 'Preview', output: { kind: 'html', source: `${prop}: ${f.css};`, html: doc(`p{margin:0;font-weight:650;line-height:1.15;font-size:${f.css}}small{display:block;margin-bottom:12px;font:11px ui-monospace,monospace;color:#71717a}`, `<small>Resize this pane to see the size change. The preview frame is the viewport.</small><p>Fluid type scales with the viewport</p>`) } },
        ] };
      } },

    { id: 'spacing-calculator', name: 'Spacing scale',
      help: {
        summary: 'Converts between px and rem (rem = px ÷ root font size), and builds a spacing scale: a fixed set of sizes for margins, padding and gaps, given as CSS variables. Using one scale across a design keeps spacing consistent.',
        steps: [
          'For a one-off conversion, type a px or rem value and read the Convert tab.',
          'For a scale, choose its kind, the base unit and the number of steps.',
          'Copy the variables from "CSS tokens".',
        ],
        example: { input: 'Convert 24 px with a root font size of 16', output: '24px in rem: 1.5rem' },
        notes: [
          'The root font size is 16 px in browsers unless the site changes it.',
          'Multiples of base uses a fixed list of multipliers (0, 0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 16 and up), and names each variable after its multiplier: --space-4 is 4 × the base, and --space-0-5 is half of it.',
          'Geometric multiplies by the ratio at each step. Fibonacci multiplies the base by 1, 2, 3, 5, 8, 13 and so on. Both number their variables 1, 2, 3.',
        ],
      },
      description: 'Convert px and rem and build a spacing scale as CSS tokens.', keywords: ['px to rem', 'rem to px', 'spacing tokens', '8pt grid', 'design tokens'],
      options: [
        n('px', 'Convert px', 24, 'px'), n('rem', 'Convert rem', 1.5, 'rem'),
        n('root', 'Root font size', 16, 'px', { min: 1, help: 'The font size of the page, used to convert px to rem. Browsers use 16 unless the site changes it.' }),
        { id: 'kind', label: 'Scale', kind: 'select', default: 'multiples', choices: [{ value: 'multiples', label: 'Multiples of base' }, { value: 'geometric', label: 'Geometric (base × ratio)' }, { value: 'fibonacci', label: 'Fibonacci' }] },
        n('base', 'Base unit', 4, 'px', { min: 0.5, help: 'The smallest step. Every value in the scale is built from it.' }),
        n('ratio', 'Ratio', 1.5, undefined, { min: 1.01, step: 0.01, showIf: (o) => o.kind === 'geometric' }),
        { id: 'steps', label: 'Steps', kind: 'range', min: 3, max: 19, default: 13 },
        { id: 'unit', label: 'CSS unit', kind: 'select', default: 'rem', choices: sizeChoices },
        { id: 'prefix', label: 'Token prefix', kind: 'text', default: 'space' },
      ],
      run: ({ opt }) => {
        const root = positive(opt.root, 'a root font size');
        const scale = spacingScale(opt.kind, positive(opt.base, 'a base unit'), opt.steps, opt.kind === 'geometric' ? positive(opt.ratio, 'a ratio') : 1.5, root);
        const prefix = String(opt.prefix || 'space').trim().replace(/[^a-zA-Z0-9_-]+/g, '-') || 'space';
        const css = `:root {\n${scale.map((s) => `  --${prefix}-${s.token}: ${s.px === 0 ? '0' : opt.unit === 'rem' ? `${s.rem}rem` : `${s.px}px`};`).join('\n')}\n}`;
        const bars = scale.map((s) => `<div class="r"><code>--${prefix}-${s.token}</code><i style="width:${s.px}px"></i><span>${s.px}px · ${s.rem}rem</span></div>`).join('');
        const rows = [];
        if (opt.px !== '' && isFinite(Number(opt.px))) rows.push({ label: `${opt.px}px in rem`, value: `${round(Number(opt.px) / root, 4)}rem` });
        if (opt.rem !== '' && isFinite(Number(opt.rem))) rows.push({ label: `${opt.rem}rem in px`, value: `${round(Number(opt.rem) * root, 4)}px` });
        rows.push({ label: 'Root font size', value: `${root}px` });
        return { kind: 'multi', parts: [
          { title: 'Convert', output: { kind: 'kv', hero: true, rows } },
          { title: 'Scale', output: { kind: 'table', columns: ['Token', 'px', 'rem'], rows: scale.map((s) => [`--${prefix}-${s.token}`, s.px, s.rem]), filename: 'spacing.csv' } },
          { title: 'CSS tokens', output: { kind: 'code', language: 'css', value: css, filename: 'spacing.css' } },
          { title: 'Preview', output: { kind: 'html', source: css, filename: 'spacing.css', html: doc('.r{display:flex;align-items:center;gap:10px;padding:4px 0;font:11px ui-monospace,Menlo,monospace}.r code{width:110px;color:#52525b}.r i{height:14px;background:#6366f1;border-radius:2px;flex:none;max-width:60vw}.r span{color:#71717a}', bars) } },
        ] };
      } },

    { id: 'aspect-ratio', name: 'Aspect ratio',
      help: {
        summary: 'Finds the aspect ratio of a width and height (the shape, such as 16:9) by dividing both by their greatest common divisor, and works out a matching height or width for a new size so nothing is stretched. It also gives the CSS to hold an element at that ratio.',
        example: { input: 'Width 1920, height 1080, new width 1280', output: 'Aspect ratio 16:9\nCSS aspect-ratio: 16 / 9;\nHeight at 1280px wide 720px' },
        notes: [
          'New width and new height are separate: each gives the other dimension that keeps the shape. Set one to 0 to hide its row.',
          'Sizes that do not reduce to small numbers, such as 1366 × 768, show a large exact ratio and the nearest common one beside it.',
          'The padding fallback is the older way to hold a ratio in CSS, for browsers without the aspect-ratio property.',
        ],
      },
      description: 'Simplify a ratio and scale dimensions while keeping it.', keywords: ['16:9', 'ratio calculator', 'resize proportionally', 'scale dimensions'],
      options: [
        n('w', 'Width', 1920, 'px', { min: 0 }), n('h', 'Height', 1080, 'px', { min: 0 }),
        n('newW', 'New width', 1280, 'px', { min: 0, help: 'Gives the matching height.' }), n('newH', 'New height', 480, 'px', { min: 0, help: 'Gives the matching width.' }),
      ],
      run: ({ opt }) => {
        const w = positive(opt.w, 'a width'), h = positive(opt.h, 'a height');
        const [a, b] = simplifyRatio(w, h), r = w / h;
        const rows = [
          { label: 'Aspect ratio', value: `${a}:${b}`, hint: Math.max(a, b) > 100 ? `Close to ${nearestCommon(r)}` : undefined },
          { label: 'Decimal', value: `${round(r, 4)}:1` }, { label: 'CSS', value: `aspect-ratio: ${a} / ${b};` },
          { label: 'Padding fallback', value: `padding-top: ${round((h / w) * 100, 4)}%;`, hint: 'For older browsers' },
          { label: 'Nearest common ratio', value: nearestCommon(r) }, { label: 'Orientation', value: r > 1 ? 'Landscape' : r < 1 ? 'Portrait' : 'Square' },
        ];
        if (Number(opt.newW) > 0) rows.push({ label: `Height at ${opt.newW}px wide`, value: `${round(Number(opt.newW) / r, 2)}px` });
        if (Number(opt.newH) > 0) rows.push({ label: `Width at ${opt.newH}px tall`, value: `${round(Number(opt.newH) * r, 2)}px` });
        return { kind: 'kv', hero: true, rows };
      } },

    { id: 'dpi-calculator', name: 'DPI and print size',
      help: {
        summary: 'Relates pixels, physical size and resolution. DPI (dots per inch) is how many pixels are printed in each inch: pixels = inches × DPI. Use it to find how large an image can be printed, how many pixels a print needs, or the pixel density of a screen.',
        steps: [
          'Choose what to calculate.',
          'Fill in the values shown for that choice.',
          'Read the result and the print quality line.',
        ],
        example: { input: 'Print size from pixels: 3000 × 2000 px at 300 DPI', output: 'Print size 10 × 6.67 in\nIn centimetres 25.4 × 16.93 cm' },
        notes: [
          'As a guide, 300 DPI or more is sharp at reading distance, 150 to 300 is fine for posters, and below 150 is likely to look soft.',
          'For "DPI of an image at a print size" only the print width is asked for. The height follows from the image\'s shape.',
          'Screen density (PPI, pixels per inch) is the diagonal in pixels ÷ the diagonal in inches.',
          'The DPI number stored inside an image file does not change its quality. Only the pixel count and the printed size matter.',
        ],
      },
      description: 'Relate pixels, physical size and resolution for print and screens.', keywords: ['ppi', 'print resolution', 'pixels to inches', 'pixels to cm', 'screen density'],
      options: [
        { id: 'solve', label: 'Calculate', kind: 'select', default: 'print', choices: [{ value: 'print', label: 'Print size from pixels' }, { value: 'pixels', label: 'Pixels needed for a print size' }, { value: 'dpi', label: 'DPI of an image at a print size' }, { value: 'screen', label: 'Screen density from diagonal' }] },
        n('pw', 'Width', 3000, 'px', { min: 1, showIf: (o) => o.solve !== 'pixels' }), n('ph', 'Height', 2000, 'px', { min: 1, showIf: (o) => o.solve !== 'pixels' }),
        n('sw', 'Print width', 10, undefined, { min: 0, showIf: (o) => o.solve === 'pixels' || o.solve === 'dpi' }),
        n('sh', 'Print height', 8, undefined, { min: 0, showIf: (o) => o.solve === 'pixels' }),
        { id: 'unit', label: 'Print unit', kind: 'select', default: 'in', choices: [{ value: 'in', label: 'inches' }, { value: 'cm', label: 'cm' }, { value: 'mm', label: 'mm' }], showIf: (o) => o.solve === 'pixels' || o.solve === 'dpi' },
        n('dpi', 'Resolution', 300, 'DPI', { min: 1, help: '300 is the usual target for print held in the hand. 150 is enough for posters seen from further away.', showIf: (o) => o.solve === 'print' || o.solve === 'pixels' }),
        n('diag', 'Screen diagonal', 27, 'in', { min: 0.1, showIf: (o) => o.solve === 'screen' }),
      ],
      run: ({ opt }) => {
        const perInch = opt.unit === 'cm' ? 2.54 : opt.unit === 'mm' ? 25.4 : 1;
        const quality = (dpi: number) => (dpi >= 300 ? 'Sharp at reading distance' : dpi >= 150 ? 'Fine for posters and larger viewing distances' : 'Likely to look soft or pixelated in print');
        if (opt.solve === 'print') {
          const w = positive(opt.pw, 'a width'), h = positive(opt.ph, 'a height'), dpi = positive(opt.dpi, 'a resolution');
          return { kind: 'kv', hero: true, rows: [
            { label: 'Print size', value: `${fmt(w / dpi)} × ${fmt(h / dpi)} in`, hint: `at ${dpi} DPI` },
            { label: 'In centimetres', value: `${fmt((w / dpi) * 2.54)} × ${fmt((h / dpi) * 2.54)} cm` }, { label: 'In millimetres', value: `${fmt((w / dpi) * 25.4, 1)} × ${fmt((h / dpi) * 25.4, 1)} mm` },
            { label: 'Megapixels', value: `${fmt((w * h) / 1e6)} MP` }, { label: 'Print quality', value: quality(dpi) },
          ] };
        }
        if (opt.solve === 'pixels') {
          const w = positive(opt.sw, 'a print width') / perInch, h = positive(opt.sh, 'a print height') / perInch, dpi = positive(opt.dpi, 'a resolution');
          const pw = Math.ceil(w * dpi), ph = Math.ceil(h * dpi);
          return { kind: 'kv', hero: true, rows: [
            { label: 'Pixels needed', value: `${pw} × ${ph} px`, hint: `for ${opt.sw} × ${opt.sh} ${opt.unit} at ${dpi} DPI` },
            { label: 'Megapixels', value: `${fmt((pw * ph) / 1e6)} MP` }, { label: 'Print size in inches', value: `${fmt(w)} × ${fmt(h)} in` }, { label: 'Print quality', value: quality(dpi) },
          ] };
        }
        if (opt.solve === 'dpi') {
          const w = positive(opt.pw, 'a width'), h = positive(opt.ph, 'a height'), inches = positive(opt.sw, 'a print width') / perInch, dpi = w / inches;
          return { kind: 'kv', hero: true, rows: [
            { label: 'Resolution', value: `${fmt(dpi, 1)} DPI`, hint: `${w}px across ${opt.sw} ${opt.unit}` },
            { label: 'Print height', value: `${fmt((h / dpi) * perInch)} ${opt.unit}`, hint: 'Keeping the image proportions' }, { label: 'Print quality', value: quality(dpi) },
          ] };
        }
        const w = positive(opt.pw, 'a width'), h = positive(opt.ph, 'a height'), d = positive(opt.diag, 'a diagonal');
        const ppi = Math.hypot(w, h) / d;
        return { kind: 'kv', hero: true, rows: [
          { label: 'Pixel density', value: `${fmt(ppi, 1)} PPI` }, { label: 'Dot pitch', value: `${fmt(25.4 / ppi, 4)} mm` },
          { label: 'Screen size', value: `${fmt(w / ppi)} × ${fmt(h / ppi)} in`, hint: `${fmt((w / ppi) * 2.54, 1)} × ${fmt((h / ppi) * 2.54, 1)} cm` },
          { label: 'Total pixels', value: `${fmt((w * h) / 1e6)} MP` },
        ] };
      } },

    { id: 'font-pairing', name: 'Font pairing',
      help: {
        summary: 'Previews twelve heading and body font combinations with your own text and gives the CSS for the one you choose. Every font is one already installed on phones and computers, so nothing has to be downloaded or licensed.',
        steps: [
          'Choose a pairing and type your own heading and body text.',
          'Adjust the sizes, heading weight and line height.',
          'Open "All pairings" to compare them side by side, then copy the CSS.',
        ],
        notes: [
          'Each family is a font stack: a list of similar fonts in order of preference. The device uses the first one it has, so the result looks a little different on Windows, macOS, Android and Linux.',
          'The preview shows the fonts on this device. Check on other devices if the exact look matters.',
          'No web fonts are loaded, so pages using this CSS stay fast and make no requests to font services.',
        ],
      },
      description: 'Try heading and body combinations built from fonts already on the device.', keywords: ['font combinations', 'heading font', 'body font', 'font stack', 'system fonts'],
      options: [
        { id: 'pair', label: 'Pairing', kind: 'select', default: 'editorial', choices: PAIRS.map((p) => ({ value: p.id, label: p.name })) },
        { id: 'heading', label: 'Heading text', kind: 'text', default: 'A quiet morning in the studio' },
        { id: 'body', label: 'Body text', kind: 'text', multiline: true, default: 'Good typography is mostly invisible. The heading sets a tone, the body carries the reader, and the space between them does the rest. Try your own copy to see how each pairing handles it.' },
        { id: 'headSize', label: 'Heading size', kind: 'range', min: 18, max: 96, default: 44, unit: 'px' },
        { id: 'bodySize', label: 'Body size', kind: 'range', min: 12, max: 28, default: 17, unit: 'px' },
        { id: 'headWeight', label: 'Heading weight', kind: 'range', min: 300, max: 900, step: 100, default: 700 },
        { id: 'leading', label: 'Body line height', kind: 'range', min: 1.1, max: 2, step: 0.05, default: 1.6 },
        { id: 'dark', label: 'Dark background', kind: 'toggle' },
      ],
      run: ({ opt }) => {
        const css = pairCss(opt.pair, opt as any);
        const p = PAIRS.find((x) => x.id === opt.pair) ?? PAIRS[0];
        const theme = opt.dark ? 'body{background:#111113;color:#f4f4f5}' : '';
        const sample = (q: typeof p, big: boolean) => `<h1 style="font-family:${esc(STACKS[q.heading][1])};font-weight:${opt.headWeight};font-size:${big ? opt.headSize : Math.min(28, opt.headSize)}px">${esc(opt.heading || 'Heading')}</h1><p style="font-family:${esc(STACKS[q.body][1])};font-size:${big ? opt.bodySize : 14}px;line-height:${opt.leading}">${esc(opt.body || 'Body text')}</p>`;
        const base = `${theme}h1{margin:0 0 .4em;line-height:1.15;letter-spacing:-.01em}p{margin:0;max-width:62ch}small{display:block;font:11px ui-monospace,Menlo,monospace;color:#71717a;margin-bottom:10px}`;
        const one = doc(base, `<small>${esc(STACKS[p.heading][0])} + ${esc(STACKS[p.body][0])} · ${esc(p.note)}</small>${sample(p, true)}`);
        const all = doc(`${base}section{padding:16px 0;border-bottom:1px solid rgba(128,128,128,.3)}`, PAIRS.map((q) => `<section><small>${esc(q.name)}</small>${sample(q, false)}</section>`).join(''));
        return { kind: 'multi', parts: [
          { title: 'Preview', output: { kind: 'html', html: one, source: css, filename: 'fonts.css' } },
          { title: 'CSS', output: { kind: 'code', language: 'css', value: css, filename: 'fonts.css' } },
          { title: 'All pairings', output: { kind: 'html', html: all, source: PAIRS.map((q) => `/* ${q.name} */\n${pairCss(q.id, opt as any)}`).join('\n\n'), filename: 'font-pairings.css' } },
        ] };
      } },

    { id: 'font-inspector', name: 'Font inspector',
      help: {
        summary: 'Opens a font file and shows what is inside: its names, designer and licence text, the number of glyphs (characters), measurements, the axes of a variable font and its OpenType features. It also draws a sample using the file itself.',
        steps: [
          'Drop or choose a TTF, OTF, WOFF or WOFF2 file, or a TTC collection.',
          'Read Details for names and measurements.',
          'Open Sample to see the font drawn, and Features for what it supports.',
        ],
        notes: [
          'The file is read on this device and is not installed or uploaded.',
          'Measurements are in font units. Units per em is how many units make up the font size, so a value divided by it gives a fraction of the font size.',
          'OpenType features are optional behaviours built into a font, such as ligatures (liga), small capitals (smcp) and tabular figures (tnum).',
          'A variable font holds a range of styles in one file. Each axis, such as wght for weight, is listed with its range and default.',
          'For a collection (TTC) the details and sample are for the first font in it; the other faces are listed by name.',
          'The licence shown is only what the font file states about itself. Check the terms with the foundry or seller before using a font commercially.',
        ],
      },
      description: 'Read names, metrics, glyph count, variable axes and OpenType features from a TTF, OTF, WOFF or WOFF2 font or a TTC collection.', keywords: ['ttf', 'otf', 'woff', 'woff2', 'ttc', 'opentype', 'font metadata', 'glyphs', 'variable font'],
      inputs: [{ id: 'file', kind: 'file', accept: '.ttf,.otf,.woff,.woff2,.ttc,.otc,font/ttf,font/otf,font/woff,font/woff2,font/collection', hint: 'TTF, OTF, WOFF, WOFF2 or a TTC collection' }],
      options: [
        { id: 'sample', label: 'Sample text', kind: 'text', default: 'Sphinx of black quartz, judge my vow 0123456789' },
        { id: 'size', label: 'Sample size', kind: 'range', min: 16, max: 160, default: 64, unit: 'px' },
        { id: 'ink', label: 'Text colour', kind: 'color', default: '#111827' }, { id: 'paper', label: 'Background', kind: 'color', default: '#ffffff' },
      ],
      run: async (ctx) => {
        const file = oneFile(ctx), { opt } = ctx;
        const buf = await file.arrayBuffer();
        const sig = new TextDecoder('latin1').decode(new Uint8Array(buf, 0, Math.min(4, buf.byteLength)));
        // opentype.js cannot open WOFF2 (Brotli plus a glyph transform) or collections, so those go through fontkit, which decodes both.
        if (sig === 'wOF2' || sig === 'ttcf') return inspectWithFontkit(file, buf, sig, opt);
        const ot: any = await import('opentype.js');
        let font: any;
        try { font = ot.parse(buf); } catch { throw new Error('This file could not be read as a TTF, OTF or WOFF font.'); }
        const name = (k: string) => { try { return font.getEnglishName(k) as string | undefined; } catch { return undefined; } };
        const os2 = font.tables.os2 ?? {}, head = font.tables.head ?? {}, post = font.tables.post ?? {}, hhea = font.tables.hhea ?? {};
        const upm = font.unitsPerEm;
        const rows = [
          ...NAME_FIELDS.map(([k, label]) => ({ label, value: String(name(k) ?? '').trim() })).filter((r) => r.value),
          { label: 'Format', value: `${sig === 'wOFF' ? 'WOFF' : sig === 'OTTO' ? 'OpenType' : 'TrueType'} with ${font.outlinesFormat === 'cff' ? 'CFF (PostScript)' : 'TrueType'} outlines` },
          { label: 'Glyphs', value: String(font.numGlyphs ?? font.glyphs?.length ?? '-') },
          { label: 'Units per em', value: String(upm) },
          { label: 'Ascender', value: String(font.ascender) }, { label: 'Descender', value: String(font.descender) },
          ...(hhea.lineGap !== undefined ? [{ label: 'Line gap', value: String(hhea.lineGap) }] : []),
          ...(os2.sxHeight ? [{ label: 'x-height', value: String(os2.sxHeight), hint: `${round(os2.sxHeight / upm, 3)} em` }] : []),
          ...(os2.sCapHeight ? [{ label: 'Cap height', value: String(os2.sCapHeight), hint: `${round(os2.sCapHeight / upm, 3)} em` }] : []),
          ...(os2.usWeightClass ? [{ label: 'Weight class', value: `${os2.usWeightClass}${WEIGHTS[os2.usWeightClass] ? ` (${WEIGHTS[os2.usWeightClass]})` : ''}` }] : []),
          ...(os2.usWidthClass ? [{ label: 'Width class', value: String(os2.usWidthClass) }] : []),
          ...(post.italicAngle !== undefined ? [{ label: 'Italic angle', value: `${round(post.italicAngle, 2)}°` }] : []),
          ...(post.isFixedPitch !== undefined ? [{ label: 'Monospaced', value: post.isFixedPitch ? 'Yes' : 'No' }] : []),
          ...(head.xMin !== undefined ? [{ label: 'Bounding box', value: `${head.xMin}, ${head.yMin} to ${head.xMax}, ${head.yMax}` }] : []),
          { label: 'File size', value: `${fmt(file.size / 1024, 1)} KB` },
        ];
        const axes: any[] = font.tables.fvar?.axes ?? [];
        if (axes.length) rows.push({ label: 'Variable axes', value: axes.map((a) => `${a.tag} ${a.minValue}–${a.maxValue} (default ${a.defaultValue})`).join('\n') });
        const feats = new Map<string, Set<string>>();
        for (const t of ['gsub', 'gpos']) for (const f of font.tables[t]?.features ?? []) { if (!feats.has(f.tag)) feats.set(f.tag, new Set()); feats.get(f.tag)!.add(t.toUpperCase()); }
        const featRows = [...feats.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([tag, t]) => [tag, featureName(tag), [...t].join(', ')]);

        const lines = [String(opt.sample || 'Sample'), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz', '0123456789 !?&@#%()[]{}'];
        const size = opt.size, pad = Math.round(size * 0.5), lh = Math.round(size * 1.35);
        const width = Math.min(8000, Math.ceil(Math.max(...lines.map((l) => font.getAdvanceWidth(l, size))) + pad * 2));
        const { canvas, ctx: c } = makeCanvas(width, lh * lines.length + pad * 2);
        c.fillStyle = hex(opt.paper, 'Background'); c.fillRect(0, 0, canvas.width, canvas.height);
        lines.forEach((l, i) => { const path = font.getPath(l, pad, pad + lh * i + size, size); path.fill = hex(opt.ink, 'Text colour'); path.draw(c); });
        const parts: { title: string; output: Output }[] = [
          { title: 'Details', output: { kind: 'kv', rows } },
          { title: 'Sample', output: { kind: 'image', blob: await canvasBlob(canvas), filename: `${(name('postScriptName') || file.name).replace(/\.[^.]+$/, '')}-sample.png` } },
          { title: `Features (${featRows.length})`, output: { kind: 'table', columns: ['Tag', 'Meaning', 'Table'], rows: featRows, filename: 'font-features.csv' } },
        ];
        return { kind: 'multi', parts };
      } },

    { id: 'text-favicon', name: 'Text favicon',
      help: {
        summary: 'Makes a favicon, the small icon shown in a browser tab and in bookmarks, from one or two letters or an emoji. You get every size a website needs, a favicon.ico file and the HTML to add them.',
        steps: [
          'Type the letters or an emoji, and choose the shape, colours and font.',
          'Check the preview, then download the files.',
          'Put the files in the top folder of your site and paste the HTML tab into the <head> of your pages.',
        ],
        notes: [
          'Files made: favicon.ico (16, 32 and 48 px together), PNGs at 16, 32 and 48 px, apple-touch-icon.png at 180 px for iPhone home screens, and 192 and 512 px icons for Android and installable web apps.',
          'One or two characters read best. At 16 px, longer text is too small to make out.',
          'Emoji are drawn with this device\'s emoji font, so the same emoji looks different when made on Windows, macOS or Android.',
          '"Manifest icons" is the icons section for a web app manifest file, if your site has one.',
          'Browsers cache favicons for a long time. If the old icon still shows, reload the page without the cache or open it in a private window.',
        ],
      },
      description: 'Make a favicon from letters or an emoji, as PNG sizes and an ICO file.', keywords: ['favicon generator', 'emoji favicon', 'letter icon', 'ico', 'apple touch icon'],
      options: [
        { id: 'text', label: 'Letters or emoji', kind: 'text', default: 'Dv' },
        { id: 'shape', label: 'Shape', kind: 'select', default: 'rounded', choices: [{ value: 'square', label: 'Square' }, { value: 'rounded', label: 'Rounded' }, { value: 'circle', label: 'Circle' }] },
        { id: 'bg', label: 'Background', kind: 'color', default: '#4f46e5' }, { id: 'fg', label: 'Text colour', kind: 'color', default: '#ffffff' },
        { id: 'font', label: 'Font', kind: 'select', default: 'sans', choices: [{ value: 'sans', label: 'Sans-serif' }, { value: 'serif', label: 'Serif' }, { value: 'mono', label: 'Monospace' }, { value: 'rounded', label: 'Rounded' }, { value: 'display', label: 'Heavy display' }] },
        { id: 'weight', label: 'Font weight', kind: 'range', min: 100, max: 900, step: 100, default: 700 },
        { id: 'scale', label: 'Text size', kind: 'range', min: 20, max: 110, default: 58, unit: '%', help: 'Size of the letters as a share of the icon.' },
        { id: 'transparent', label: 'Transparent background', kind: 'toggle' },
      ],
      run: async ({ opt }) => {
        if (!String(opt.text ?? '').trim()) throw new Error('Enter one or two letters, or an emoji.');
        const png = async (s: number) => canvasBlob(drawFavicon(s, opt));
        const sizes: [number, string][] = [[16, 'favicon-16x16.png'], [32, 'favicon-32x32.png'], [48, 'favicon-48x48.png'], [180, 'apple-touch-icon.png'], [192, 'icon-192.png'], [512, 'icon-512.png']];
        const blobs = new Map<number, Blob>();
        for (const [s] of sizes) blobs.set(s, await png(s));
        const ico = buildIco(await Promise.all([16, 32, 48].map(async (s) => ({ size: s, data: new Uint8Array(await blobs.get(s)!.arrayBuffer()) }))));
        const tags = ['<link rel="icon" href="/favicon.ico" sizes="48x48">', '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">', '<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">', '<link rel="apple-touch-icon" href="/apple-touch-icon.png">'].join('\n');
        const manifest = JSON.stringify({ icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }] }, null, 2);
        return { kind: 'multi', parts: [
          { title: 'Preview', output: { kind: 'image', blob: blobs.get(512)!, filename: 'icon-512.png' } },
          { title: 'Files', output: { kind: 'files', files: [{ blob: new Blob([ico as BlobPart], { type: 'image/x-icon' }), filename: 'favicon.ico' }, ...sizes.map(([s, filename]) => ({ blob: blobs.get(s)!, filename }))] } },
          { title: 'HTML', output: { kind: 'code', language: 'html', value: tags, filename: 'favicon.html' } },
          { title: 'Manifest icons', output: { kind: 'code', language: 'json', value: manifest, filename: 'manifest-icons.json' } },
        ] };
      } },
  ],
});
