import { defineTool } from '~/core/types';
import { num } from '~/tools/_shared/files';

/** Trim a number to a few decimals without trailing zeros. */
export const r = (n: number, d = 4) => String(Number(n.toFixed(d)));

const ABS: Record<string, number> = { px: 1, pt: 96 / 72, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4 };
/** Convert a CSS length to pixels, then to every common unit. */
export function convertLength(value: number, unit: string, o: { root?: number; parent?: number; vw?: number; vh?: number } = {}) {
  const root = o.root ?? 16, parent = o.parent ?? root, vw = o.vw ?? 1440, vh = o.vh ?? 900;
  const toPx: Record<string, number> = { ...ABS, rem: root, em: parent, '%': parent / 100, vw: vw / 100, vh: vh / 100, vmin: Math.min(vw, vh) / 100, vmax: Math.max(vw, vh) / 100 };
  if (!(unit in toPx)) throw new Error(`Unknown unit "${unit}".`);
  const px = value * toPx[unit];
  return { px, units: Object.fromEntries(Object.entries(toPx).map(([u, f]) => [u, px / f])) as Record<string, number> };
}

/** A fluid clamp() that goes linearly from minSize at minVw to maxSize at maxVw. Sizes and viewports in px. */
export function fluidClamp(o: { minSize: number; maxSize: number; minVw: number; maxVw: number; root?: number; unit?: 'rem' | 'px' }) {
  const root = o.root ?? 16;
  if (o.maxVw === o.minVw) throw new Error('The two viewport widths must be different.');
  if (o.minVw > o.maxVw) throw new Error('The smallest viewport must be narrower than the largest.');
  const slope = (o.maxSize - o.minSize) / (o.maxVw - o.minVw);
  const intercept = o.minSize - slope * o.minVw;
  const u = (px: number) => (o.unit === 'px' ? `${r(px, 3)}px` : `${r(px / root, 4)}rem`);
  const lo = Math.min(o.minSize, o.maxSize), hi = Math.max(o.minSize, o.maxSize);
  const preferred = intercept === 0 ? `${r(slope * 100, 4)}vw` : `${u(intercept)} ${slope < 0 ? '-' : '+'} ${r(Math.abs(slope) * 100, 4)}vw`;
  return { css: `clamp(${u(lo)}, ${preferred}, ${u(hi)})`, slope, intercept, at: (w: number) => Math.min(hi, Math.max(lo, intercept + slope * w)) };
}

/** Snap a value to a grid step. */
export function snap(value: number, step: number, mode: 'nearest' | 'up' | 'down' = 'nearest'): number {
  if (step <= 0) throw new Error('The grid step must be greater than 0.');
  const q = value / step;
  return (mode === 'up' ? Math.ceil(q - 1e-9) : mode === 'down' ? Math.floor(q + 1e-9) : Math.round(q)) * step;
}

export const PHI = (1 + Math.sqrt(5)) / 2;
export function goldenSplit(total: number) { return { large: total / PHI, small: total - total / PHI }; }

const rootOpt = { id: 'root', label: 'Root font size', kind: 'number' as const, default: 16, min: 1, unit: 'px', help: 'The font size of the html element, which 1rem equals. Browsers use 16px unless the site changes it.' };

export default defineTool({
  id: 'css-units', name: 'CSS Units and Layout', category: 'developer', icon: 'Ruler',
  description: 'Convert px, rem and viewport units, build fluid clamp() values, snap to a grid and use the golden ratio.',
  keywords: ['css', 'rem', 'em', 'responsive', 'typography', 'spacing'],
  modes: [
    { id: 'px-to-rem', name: 'px, rem and em',
      help: {
        summary: 'Converts a CSS length between pixels and the other units: rem (relative to the page\'s root font size), em and % (relative to the parent\'s font size), and print units such as pt, in, cm and mm.',
        example: { input: '24 px, root font size 16', output: '1.5rem' },
        notes: [
          'rem depends on the root font size, which is 16px in browsers unless the site or the reader changes it. Set Root font size to match your project.',
          'em and % depend on the font size of the parent element, so the same em value can mean different pixel sizes in different places.',
          'CSS fixes 1in at 96px and 1pt at 1/72in. These are not physical sizes on a screen.',
          'The Table tab converts a list of pixel values at once. Its Tailwind column gives the spacing-scale number (px divided by 4) where one exists.',
        ],
      },
      keywords: ['rem to px', 'em to px', 'pt to px', 'css unit converter'],
      options: [
        { id: 'value', label: 'Value', kind: 'number', default: 24 },
        { id: 'unit', label: 'Unit', kind: 'select', default: 'px', choices: ['px', 'rem', 'em', '%', 'pt', 'pc', 'in', 'cm', 'mm'].map((v) => ({ value: v, label: v })) },
        rootOpt,
        { id: 'parent', label: 'Parent font size (for em and %)', kind: 'number', default: 16, min: 1, unit: 'px' },
        { id: 'list', label: 'Also convert these px values', kind: 'text', default: '4 8 12 14 16 18 20 24 32 40 48 64', help: 'Separated by spaces or commas.' },
      ],
      run: ({ opt }) => {
        const root = num(opt.root, 'a root font size'), parent = num(opt.parent, 'a parent font size');
        if (root <= 0 || parent <= 0) throw new Error('Font sizes must be greater than 0.');
        const c = convertLength(num(opt.value, 'a value'), opt.unit, { root, parent });
        const first = opt.unit === 'px' ? 'rem' : 'px';
        const order = [first, ...['px', 'rem', 'em', '%', 'pt', 'pc', 'in', 'cm', 'mm'].filter((u) => u !== first && u !== opt.unit)];
        const list = String(opt.list ?? '').split(/[\s,]+/).map(Number).filter((n) => isFinite(n) && n !== 0);
        return { kind: 'multi', parts: [
          { title: 'Result', output: { kind: 'kv', hero: true, rows: order.map((u, i) => ({ label: i === 0 ? `${r(num(opt.value, 'a value'))}${opt.unit} =` : u, value: `${r(c.units[u])}${u}`, hint: u === 'rem' ? `Root ${root}px` : u === 'em' || u === '%' ? `Parent ${parent}px` : undefined })) } },
          { title: 'Table', output: { kind: 'table', filename: 'px-rem.csv', columns: ['px', 'rem', 'em', 'pt', 'Tailwind spacing'], rows: list.map((p) => [`${r(p)}px`, `${r(p / root)}rem`, `${r(p / parent)}em`, `${r(p / ABS.pt)}pt`, Number.isInteger(p / 4 * 2) ? r(p / 4) : '']) } },
        ] };
      } },
    { id: 'clamp-generator', name: 'Fluid clamp()',
      help: {
        summary: 'Builds a CSS clamp() value that makes a font size or spacing grow smoothly with the width of the screen, between a smallest and a largest size, without media queries.',
        steps: [
          'Enter the size you want on small screens and the size on large screens.',
          'Enter the two viewport widths where growth should start and stop.',
          'Copy the declaration. The "Sizes by width" tab shows the resulting size at common screen widths.',
        ],
        example: { input: '16px at 360px wide, up to 32px at 1280px wide', output: 'clamp(1rem, 0.6087rem + 1.7391vw, 2rem)' },
        notes: [
          'Below the first width the size stays at the smallest value; above the second it stays at the largest.',
          'Choose rem for text so the size still follows the reader\'s browser font-size setting.',
          'The Root font size must match your site\'s, or the rem values will be off.',
        ],
      },
      description: 'A size that grows smoothly between two viewport widths and stops at both ends.', keywords: ['fluid typography', 'responsive font size', 'css clamp', 'fluid spacing'],
      options: [
        { id: 'minSize', label: 'Smallest size', kind: 'number', default: 16, unit: 'px' }, { id: 'maxSize', label: 'Largest size', kind: 'number', default: 32, unit: 'px' },
        { id: 'minVw', label: 'At viewport width', kind: 'number', default: 360, min: 1, unit: 'px' }, { id: 'maxVw', label: 'Up to viewport width', kind: 'number', default: 1280, min: 1, unit: 'px' },
        rootOpt,
        { id: 'unit', label: 'Output unit', kind: 'select', default: 'rem', choices: [{ value: 'rem', label: 'rem' }, { value: 'px', label: 'px' }] },
        { id: 'prop', label: 'CSS property', kind: 'text', default: 'font-size', help: 'The property to write in the declaration, such as font-size, padding or gap.' },
      ],
      run: ({ opt }) => {
        const o = { minSize: num(opt.minSize, 'the smallest size'), maxSize: num(opt.maxSize, 'the largest size'), minVw: num(opt.minVw, 'a viewport width'), maxVw: num(opt.maxVw, 'a viewport width'), root: num(opt.root, 'a root font size'), unit: opt.unit };
        const f = fluidClamp(o);
        const prop = String(opt.prop || 'font-size').trim();
        const widths = [...new Set([320, 360, 480, 640, 768, 1024, 1280, 1440, 1920, o.minVw, o.maxVw])].sort((a, b) => a - b);
        return { kind: 'multi', parts: [
          { title: 'CSS', output: { kind: 'kv', hero: true, rows: [
            { label: 'Value', value: f.css },
            { label: 'Declaration', value: `${prop}: ${f.css};` },
            { label: 'With a fallback', value: `${prop}: ${o.unit === 'px' ? `${r(o.minSize)}px` : `${r(o.minSize / o.root)}rem`};\n${prop}: ${f.css};` },
            { label: 'Tailwind class', value: prop === 'font-size' ? `text-[${f.css.replace(/ /g, '_')}]` : `[${prop}:${f.css.replace(/ /g, '_')}]` },
            { label: 'Growth', value: `${r(f.slope * 100, 3)}px for every 100px of width` },
            ...(o.unit === 'rem' ? [] : [{ label: 'Note', value: 'px values do not follow the reader\'s font size setting. rem is the better choice for text.' }]),
          ] } },
          { title: 'Sizes by width', output: { kind: 'table', filename: 'clamp.csv', columns: ['Viewport', 'Size (px)', 'Size (rem)'], rows: widths.map((w) => [`${w}px`, r(f.at(w), 2), r(f.at(w) / o.root, 3)]) } },
        ] };
      } },
    { id: 'viewport-calculator', name: 'Viewport units',
      help: {
        summary: 'Converts viewport units to pixels and back. 1vw is 1% of the browser window\'s width and 1vh is 1% of its height; vmin and vmax use the smaller and larger of the two.',
        example: { input: '50 vw, viewport 1440 x 900', output: '720px' },
        notes: [
          'The answer depends on the viewport size you enter. The "On other screens" tab shows the same value on common phone, tablet and desktop sizes.',
          'On phones the visible height changes as the address bar shows and hides, so vh can be taller than what is visible. CSS has dvh, svh and lvh for that; they are not calculated here.',
        ],
      },
      keywords: ['vw to px', 'vh to px', 'vmin', 'vmax', 'px to vw'],
      options: [
        { id: 'value', label: 'Value', kind: 'number', default: 50 },
        { id: 'unit', label: 'Unit', kind: 'select', default: 'vw', choices: ['vw', 'vh', 'vmin', 'vmax', 'px'].map((v) => ({ value: v, label: v })) },
        { id: 'vw', label: 'Viewport width', kind: 'number', default: 1440, min: 1, unit: 'px' }, { id: 'vh', label: 'Viewport height', kind: 'number', default: 900, min: 1, unit: 'px' },
        rootOpt,
      ],
      run: ({ opt }) => {
        const vw = num(opt.vw, 'a viewport width'), vh = num(opt.vh, 'a viewport height'), root = num(opt.root, 'a root font size'), value = num(opt.value, 'a value');
        if (vw <= 0 || vh <= 0) throw new Error('The viewport must be larger than 0.');
        const c = convertLength(value, opt.unit, { vw, vh, root });
        const devices: [string, number, number][] = [['Phone, small', 360, 640], ['Phone, large', 430, 932], ['Tablet, portrait', 768, 1024], ['Tablet, landscape', 1024, 768], ['Laptop', 1366, 768], ['Desktop', 1440, 900], ['Full HD', 1920, 1080], ['4K', 3840, 2160]];
        const order = ['px', 'vw', 'vh', 'vmin', 'vmax', 'rem'].filter((u) => u !== opt.unit);
        return { kind: 'multi', parts: [
          { title: 'Result', output: { kind: 'kv', hero: true, rows: [
            ...order.map((u, i) => ({ label: i === 0 ? `${r(value)}${opt.unit} =` : u, value: `${r(c.units[u], 3)}${u}` })),
            { label: 'Viewport', value: `${vw} x ${vh}px`, hint: `Aspect ratio ${r(vw / vh, 3)}:1, ${vw >= vh ? 'landscape' : 'portrait'}` },
            { label: '1vmin / 1vmax', value: `${r(Math.min(vw, vh) / 100, 3)}px / ${r(Math.max(vw, vh) / 100, 3)}px` },
          ] } },
          ...(opt.unit === 'px' ? [] : [{ title: 'On other screens', output: { kind: 'table' as const, filename: 'viewport.csv', columns: ['Screen', 'Viewport', `${r(value)}${opt.unit} in px`],
            rows: devices.map(([n, w, h]) => [n, `${w} x ${h}`, r(convertLength(value, opt.unit, { vw: w, vh: h, root }).px, 2)]) } }]),
        ] };
      } },
    { id: 'grid-calculator', name: 'Grid',
      help: {
        summary: 'Two layout helpers in one: rounds a list of sizes to a spacing grid (for example multiples of 8px), and works out the width of each column in a column grid with gutters and margins.',
        steps: [
          'Enter the sizes to snap and the grid step. "Snapped sizes" shows each one rounded, and Scale lists multiples of the step.',
          'Enter the container width, number of columns, gutter and side margin. Columns shows the width of a span of 1, 2, 3 and more columns.',
          'Copy the CSS tab for a ready grid container and spacing variables.',
        ],
        example: { input: 'Size 13, grid step 8, round to nearest', output: '16px (2 steps, +3px)' },
        notes: [
          'Column widths are for the full container width. On narrower screens a CSS grid shrinks the columns in proportion.',
          'The span percentages are of the area inside the side margins.',
        ],
      },
      description: 'Snap sizes to a spacing grid and work out column widths.', keywords: ['8pt grid', 'baseline grid', 'spacing scale', 'column grid', 'gutter'],
      options: [
        { id: 'values', label: 'Sizes to snap', kind: 'text', default: '5 13 18 22 37 50 99', help: 'px values separated by spaces or commas.' },
        { id: 'step', label: 'Grid step', kind: 'number', default: 8, min: 0.5, unit: 'px' },
        { id: 'mode', label: 'Round', kind: 'select', default: 'nearest', choices: [{ value: 'nearest', label: 'Nearest' }, { value: 'up', label: 'Up' }, { value: 'down', label: 'Down' }] },
        rootOpt,
        { id: 'width', label: 'Container width', kind: 'number', default: 1200, min: 1, unit: 'px' },
        { id: 'cols', label: 'Columns', kind: 'number', default: 12, min: 1, max: 48, step: 1 },
        { id: 'gutter', label: 'Gutter', kind: 'number', default: 24, min: 0, unit: 'px', help: 'The gap between two columns.' },
        { id: 'margin', label: 'Side margin', kind: 'number', default: 24, min: 0, unit: 'px' },
      ],
      run: ({ opt }) => {
        const step = num(opt.step, 'a grid step'), root = num(opt.root, 'a root font size');
        const vals = String(opt.values ?? '').split(/[\s,]+/).filter(Boolean).map(Number);
        if (vals.some((v) => !isFinite(v))) throw new Error('The sizes must be numbers separated by spaces or commas.');
        const width = num(opt.width, 'a container width'), cols = Math.max(1, Math.floor(num(opt.cols, 'a column count'))), gutter = num(opt.gutter, 'a gutter'), margin = num(opt.margin, 'a margin');
        const inner = width - 2 * margin, col = (inner - gutter * (cols - 1)) / cols;
        if (col <= 0) throw new Error('The gutters and margins leave no room for the columns. Use a wider container or smaller gutters.');
        return { kind: 'multi', parts: [
          { title: 'Snapped sizes', output: { kind: 'table', filename: 'grid-snap.csv', columns: ['Size', 'Snapped', 'rem', 'Steps', 'Change'],
            rows: vals.map((v) => { const s = snap(v, step, opt.mode); return [`${r(v)}px`, `${r(s)}px`, `${r(s / root)}rem`, r(s / step), `${s - v >= 0 ? '+' : ''}${r(s - v)}px`]; }) } },
          { title: 'Scale', output: { kind: 'table', filename: 'grid-scale.csv', columns: ['Steps', 'px', 'rem'], rows: [0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24].map((m) => [r(m), `${r(m * step)}px`, `${r(m * step / root)}rem`]) } },
          { title: 'Columns', output: { kind: 'table', filename: 'grid-columns.csv', columns: ['Span', 'Width (px)', 'Width (%)'],
            rows: Array.from({ length: cols }, (_, i) => { const w = col * (i + 1) + gutter * i; return [`${i + 1} of ${cols}`, r(w, 2), `${r(w / inner * 100, 3)}%`]; }) } },
          { title: 'CSS', output: { kind: 'code', language: 'css', filename: 'grid.css', value: `.container {\n  max-width: ${r(width)}px;\n  margin-inline: auto;\n  padding-inline: ${r(margin)}px;\n  display: grid;\n  grid-template-columns: repeat(${cols}, minmax(0, 1fr));\n  column-gap: ${r(gutter)}px;\n}\n\n/* Column width at full size: ${r(col, 2)}px */\n:root {\n  --space: ${r(step)}px;\n${[1, 2, 3, 4, 6, 8].map((m) => `  --space-${m}: ${r(m * step / root)}rem; /* ${r(m * step)}px */`).join('\n')}\n}` } },
        ] };
      } },
    { id: 'golden-ratio', name: 'Golden ratio',
      help: {
        summary: 'The golden ratio (about 1.618) is a proportion often used in design to divide space and to step between font sizes. This splits a length into two parts in that ratio and builds a nine-step type scale from a base font size.',
        example: { input: 'Length 960px', output: 'Larger part 593.31px\nSmaller part 366.69px' },
        notes: [
          '"Scale ratio" changes only the type scale. The split always uses 1.618.',
          'The golden ratio makes font sizes grow quickly. For interface text the smaller ratios (1.2 to 1.333) usually give more usable steps.',
          'rem values in the type scale assume a 16px root font size.',
        ],
      },
      description: 'Split a length by 1.618 and build a type scale from it.', keywords: ['phi', '1.618', 'type scale', 'modular scale', 'proportion'],
      options: [
        { id: 'total', label: 'Length to split', kind: 'number', default: 960, min: 0, unit: 'px' },
        { id: 'base', label: 'Base font size', kind: 'number', default: 16, min: 1, unit: 'px' },
        { id: 'ratio', label: 'Scale ratio', kind: 'select', default: 'phi', choices: [{ value: 'phi', label: 'Golden ratio (1.618)' }, { value: 'sqrt', label: 'Square root of it (1.272)' }, { value: '1.5', label: 'Perfect fifth (1.5)' }, { value: '1.333', label: 'Perfect fourth (1.333)' }, { value: '1.25', label: 'Major third (1.25)' }, { value: '1.2', label: 'Minor third (1.2)' }] },
        { id: 'round', label: 'Round sizes to whole px', kind: 'toggle' },
      ],
      run: ({ opt }) => {
        const total = num(opt.total, 'a length'), base = num(opt.base, 'a base font size');
        const ratio = opt.ratio === 'phi' ? PHI : opt.ratio === 'sqrt' ? Math.sqrt(PHI) : Number(opt.ratio);
        const g = goldenSplit(total);
        const names = ['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl'];
        const scale = names.map((n, i) => { const px = base * ratio ** (i - 2); return { n, px: opt.round ? Math.round(px) : px, step: i - 2 }; });
        return { kind: 'multi', parts: [
          { title: 'Split', output: { kind: 'kv', hero: true, rows: [
            { label: 'Larger part', value: `${r(g.large, 2)}px`, hint: `${r(100 / PHI, 2)}% of ${r(total)}px` },
            { label: 'Smaller part', value: `${r(g.small, 2)}px`, hint: `${r(100 - 100 / PHI, 2)}%` },
            { label: 'Next size up', value: `${r(total * PHI, 2)}px`, hint: 'Length x 1.618' },
            { label: 'Matching height for a golden rectangle', value: `${r(total / PHI, 2)}px` },
            { label: 'Line height for the base font', value: `${r(base * PHI, 1)}px (${r(PHI, 3)})` },
            { label: 'Grid columns', value: `grid-template-columns: ${r(PHI, 3)}fr 1fr;` },
            { label: 'Ratio', value: '1 : 1.6180339887' },
          ] } },
          { title: 'Type scale', output: { kind: 'table', filename: 'type-scale.csv', columns: ['Name', 'Step', 'px', 'rem'], rows: scale.map((s) => [s.n, s.step, r(s.px, 2), r(s.px / 16, 3)]) } },
          { title: 'CSS', output: { kind: 'code', language: 'css', filename: 'type-scale.css', value: `:root {\n  --ratio: ${r(ratio, 4)};\n${scale.map((s) => `  --text-${s.n}: ${r(s.px / 16, 3)}rem; /* ${r(s.px, 2)}px */`).join('\n')}\n}` } },
        ] };
      } },
  ],
});
