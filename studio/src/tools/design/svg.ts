import { defineTool, Idle, type InputSpec, type Output, type RunContext } from '~/core/types';
import { rename } from '~/tools/_shared/files';
import { canvasBlob, makeCanvas } from '~/tools/_shared/image';
import { esc, hex, round, svgToDataUri } from './_lib';
import { formatBytes } from '~/lib/util';

const SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Sample icon -->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="240" height="160" viewBox="0 0 240 160">
  <title>Sunset</title>
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1e3a8a"/>
      <stop offset="1" stop-color="#f97316"/>
    </linearGradient>
  </defs>
  <rect width="240.000" height="160.000" fill="url(#sky)" rx="12"/>
  <circle cx="120" cy="112" r="34" fill="#fde047" fill-opacity="0.95"/>
  <g id="hills" style="fill: #14532d; stroke-width: 2">
    <path d="M 0.000 130.000 Q 60.000 90.000 120.000 130.000 T 240.000 130.000 L 240.000 160.000 L 0.000 160.000 Z"/>
  </g>
  <text x="16" y="28" font-family="Georgia, serif" font-size="14" fill="#ffffff" class="label">Sunset</text>
</svg>`;

// The code pane already offers "open file" and drag and drop, so one input covers pasted markup and .svg files.
const inputs: InputSpec[] = [{ id: 'src', kind: 'code', label: 'SVG', language: 'xml', sample: SAMPLE, placeholder: 'Paste SVG markup, or drop an .svg file here' }];
async function source(ctx: RunContext): Promise<{ svg: string; name: string }> {
  const svg = ctx.input.src ?? '';
  if (!svg.trim()) throw new Idle('Paste SVG markup or drop an SVG file');
  return { svg, name: 'image.svg' };
}

/** Parse SVG text into a document, or throw a plain error. */
export function parseSvg(src: string): SVGSVGElement {
  const doc = new DOMParser().parseFromString(src.trim(), 'image/svg+xml');
  const err = doc.querySelector('parsererror');
  const root = doc.documentElement;
  if (err || !root || root.localName !== 'svg') {
    const why = err?.textContent?.split('\n').map((l) => l.trim()).filter(Boolean).find((l) => /error|line/i.test(l));
    throw new Error(`This is not valid SVG${why ? `: ${why.slice(0, 160)}` : '. The markup must be well-formed XML with an <svg> root element.'}`);
  }
  return root as unknown as SVGSVGElement;
}

const px = (v: string | null): number | undefined => {
  if (!v) return undefined;
  const m = /^\s*([\d.]+(?:e[-+]?\d+)?)\s*(px|pt|pc|mm|cm|in)?\s*$/i.exec(v);
  if (!m) return undefined;
  const k = { px: 1, pt: 96 / 72, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 }[(m[2] ?? 'px').toLowerCase()] ?? 1;
  return parseFloat(m[1]) * k;
};
/** The natural pixel size of an SVG: width/height, then viewBox, then the 300 x 150 browser default. */
export function svgSize(root: Element): { width: number; height: number; viewBox?: [number, number, number, number]; from: string } {
  const vbRaw = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  const viewBox = vbRaw.length === 4 && vbRaw.every((x) => isFinite(x)) && vbRaw[2] > 0 && vbRaw[3] > 0 ? (vbRaw as [number, number, number, number]) : undefined;
  const w = px(root.getAttribute('width')), h = px(root.getAttribute('height'));
  if (w && h) return { width: w, height: h, viewBox, from: 'width and height attributes' };
  if (viewBox) {
    if (w) return { width: w, height: (w * viewBox[3]) / viewBox[2], viewBox, from: 'width attribute and viewBox' };
    if (h) return { width: (h * viewBox[2]) / viewBox[3], height: h, viewBox, from: 'height attribute and viewBox' };
    return { width: viewBox[2], height: viewBox[3], viewBox, from: 'viewBox' };
  }
  return { width: w ?? 300, height: h ?? 150, viewBox, from: 'browser default size' };
}

/* ---------- text transforms ---------- */

export function minifySvg(src: string): string {
  return src.replace(/<\?xml[\s\S]*?\?>/g, '').replace(/<!DOCTYPE[^>]*>/gi, '').replace(/<!--[\s\S]*?-->/g, '')
    .replace(/>\s+</g, '><').replace(/\s*\n\s*/g, ' ').replace(/\s{2,}/g, ' ').replace(/\s+(\/?>)/g, '$1').trim();
}

const attrEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const textEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const KEEP_TEXT = new Set(['text', 'tspan', 'textPath', 'style', 'script', 'title', 'desc']);

export function prettifySvg(src: string, indent = '  '): string {
  const walk = (el: Element, depth: number): string => {
    const pad = indent.repeat(depth);
    const attrs = [...el.attributes].map((a) => ` ${a.name}="${attrEsc(a.value)}"`).join('');
    const kids = [...el.childNodes].filter((n) => n.nodeType === 1 || n.nodeType === 8 || ((n.nodeType === 3 || n.nodeType === 4) && n.textContent!.trim()));
    if (!kids.length) return `${pad}<${el.tagName}${attrs}/>`;
    if (KEEP_TEXT.has(el.localName) || kids.every((n) => n.nodeType === 3 || n.nodeType === 4)) {
      const inner = [...el.childNodes].map((n) => (n.nodeType === 1 ? walk(n as Element, 0) : n.nodeType === 4 ? `<![CDATA[${n.textContent}]]>` : n.nodeType === 3 ? textEsc(n.textContent ?? '') : '')).join('');
      return `${pad}<${el.tagName}${attrs}>${el.localName === 'style' || el.localName === 'script' ? inner : inner.trim()}</${el.tagName}>`;
    }
    const body = kids.map((n) => (n.nodeType === 1 ? walk(n as Element, depth + 1) : n.nodeType === 8 ? `${pad}${indent}<!--${n.textContent}-->` : `${pad}${indent}${textEsc(n.textContent!.trim())}`)).join('\n');
    return `${pad}<${el.tagName}${attrs}>\n${body}\n${pad}</${el.tagName}>`;
  };
  return walk(parseSvg(src), 0);
}

const JSX_NAMES: Record<string, string> = { class: 'className', for: 'htmlFor', tabindex: 'tabIndex', crossorigin: 'crossOrigin' };
const camel = (s: string) => s.replace(/[-:]+([a-zA-Z0-9])/g, (_, c: string) => c.toUpperCase());
export function jsxAttrName(name: string): string {
  if (JSX_NAMES[name]) return JSX_NAMES[name];
  if (/^(data|aria)-/.test(name)) return name;
  return camel(name);
}
function jsxStyle(value: string): string {
  const pairs = value.split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
    const i = d.indexOf(':');
    if (i < 0) return '';
    const k = d.slice(0, i).trim(), v = d.slice(i + 1).trim();
    const key = k.startsWith('--') ? `'${k}'` : camel(k.replace(/^-ms-/, 'ms-'));
    return `${key}: ${/^-?\d+(\.\d+)?$/.test(v) ? v : `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`}`;
  }).filter(Boolean);
  return `{{ ${pairs.join(', ')} }}`;
}
const jsxText = (s: string) => textEsc(s).replace(/[{}]/g, (c) => `{'${c}'}`);

/** Convert SVG markup to a React component. */
export function svgToJsx(src: string, component = 'Icon', typescript = false): string {
  const name = /^[A-Z][A-Za-z0-9]*$/.test(component) ? component : 'Icon';
  const walk = (el: Element, depth: number, isRoot: boolean): string => {
    const pad = '  '.repeat(depth);
    const attrs = [...el.attributes].filter((a) => !/^on/i.test(a.name)).map((a) =>
      a.name === 'style' ? ` style=${jsxStyle(a.value)}` : ` ${jsxAttrName(a.name)}="${attrEsc(a.value)}"`).join('') + (isRoot ? ' {...props}' : '');
    if (el.localName === 'script') return '';
    if (el.localName === 'style') return `${pad}<style${attrs}>{\`${(el.textContent ?? '').replace(/[`\\]/g, '\\$&').replace(/\$\{/g, '\\${')}\`}</style>`;
    const kids = [...el.childNodes].filter((n) => n.nodeType === 1 || ((n.nodeType === 3 || n.nodeType === 4) && n.textContent!.trim()));
    if (!kids.length) return `${pad}<${el.tagName}${attrs} />`;
    if (kids.every((n) => n.nodeType !== 1)) return `${pad}<${el.tagName}${attrs}>${jsxText(kids.map((n) => n.textContent).join('').trim())}</${el.tagName}>`;
    const body = kids.map((n) => (n.nodeType === 1 ? walk(n as Element, depth + 1, false) : `${pad}  ${jsxText(n.textContent!.trim())}`)).filter(Boolean).join('\n');
    return `${pad}<${el.tagName}${attrs}>\n${body}\n${pad}</${el.tagName}>`;
  };
  const jsx = walk(parseSvg(src), 2, true);
  return `${typescript ? "import type { SVGProps } from 'react';\n\n" : ''}export default function ${name}(props${typescript ? ': SVGProps<SVGSVGElement>' : ''}) {\n  return (\n${jsx}\n  );\n}\n`;
}

export const svgBase64Uri = (svg: string) => {
  const bytes = new TextEncoder().encode(svg);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return `data:image/svg+xml;base64,${btoa(bin)}`;
};

/* ---------- inspector ---------- */

const PAINT = ['fill', 'stroke', 'stop-color', 'flood-color', 'lighting-color', 'color'];
const NOT_COLOUR = /^(none|inherit|currentcolor|transparent|context-fill|context-stroke|initial|unset)$/i;
export interface SvgReport {
  width: number; height: number; sizeFrom: string; viewBox?: string; elements: number; tags: [string, number][];
  colours: { value: string; uses: number; where: string[] }[]; fonts: string[]; ids: number; pathBytes: number;
  scripts: number; eventHandlers: number; externalRefs: string[]; embeddedImages: number; hasXmlns: boolean; title?: string;
}
export function inspectSvg(src: string): SvgReport {
  const root = parseSvg(src);
  const size = svgSize(root);
  const tags = new Map<string, number>(), colours = new Map<string, { uses: number; where: Set<string> }>(), fonts = new Set<string>(), externalRefs = new Set<string>();
  let ids = 0, pathBytes = 0, scripts = 0, eventHandlers = 0, embeddedImages = 0;
  const addColour = (raw: string, where: string) => {
    const v = raw.trim().toLowerCase();
    if (!v || NOT_COLOUR.test(v)) return;
    const key = v.startsWith('url(') ? v.replace(/\s+/g, '') : v;
    if (key.startsWith('url(')) return;
    const c = colours.get(key) ?? { uses: 0, where: new Set<string>() };
    c.uses++; c.where.add(where); colours.set(key, c);
  };
  const all = [root as Element, ...root.querySelectorAll('*')];
  for (const el of all) {
    tags.set(el.tagName, (tags.get(el.tagName) ?? 0) + 1);
    if (el.localName === 'script') scripts++;
    if (el.hasAttribute('id')) ids++;
    for (const a of [...el.attributes]) {
      if (PAINT.includes(a.name)) addColour(a.value, a.name);
      if (/^on/i.test(a.name)) eventHandlers++;
      if (a.name === 'font-family') a.value.split(',').forEach((f) => fonts.add(f.trim().replace(/^['"]|['"]$/g, '')));
      if (a.name === 'd') pathBytes += a.value.length;
      if (a.localName === 'href') {
        if (/^data:image\//i.test(a.value)) embeddedImages++;
        else if (/^(https?:)?\/\//i.test(a.value)) externalRefs.add(a.value);
      }
      if (a.name === 'style') for (const d of a.value.split(';')) {
        const i = d.indexOf(':');
        if (i < 0) continue;
        const k = d.slice(0, i).trim().toLowerCase(), v = d.slice(i + 1).trim();
        if (PAINT.includes(k)) addColour(v, `${k} (style)`);
        if (k === 'font-family') v.split(',').forEach((f) => fonts.add(f.trim().replace(/^['"]|['"]$/g, '')));
      }
    }
    if (el.localName === 'style') for (const m of (el.textContent ?? '').matchAll(/(fill|stroke|stop-color|flood-color|color)\s*:\s*([^;}]+)/gi)) addColour(m[2], `${m[1].toLowerCase()} (stylesheet)`);
  }
  return {
    width: round(size.width, 2), height: round(size.height, 2), sizeFrom: size.from, viewBox: root.getAttribute('viewBox') ?? undefined,
    elements: all.length, tags: [...tags.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    colours: [...colours.entries()].map(([value, c]) => ({ value, uses: c.uses, where: [...c.where] })).sort((a, b) => b.uses - a.uses),
    fonts: [...fonts].filter(Boolean), ids, pathBytes, scripts, eventHandlers, externalRefs: [...externalRefs], embeddedImages,
    hasXmlns: root.getAttribute('xmlns') === 'http://www.w3.org/2000/svg', title: root.querySelector('title')?.textContent?.trim() || undefined,
  };
}

/** Preview through an <img>, so scripts inside the SVG never run. */
const previewDoc = (svg: string, bg = '') => `<!doctype html><html><head><meta charset="utf-8"><style>html,body{height:100%;margin:0}
body{display:grid;place-items:center;padding:16px;box-sizing:border-box;${bg || 'background:#fff;background-image:linear-gradient(45deg,#e4e4e7 25%,transparent 25%,transparent 75%,#e4e4e7 75%),linear-gradient(45deg,#e4e4e7 25%,transparent 25%,transparent 75%,#e4e4e7 75%);background-size:16px 16px;background-position:0 0,8px 8px'}}
img{max-width:100%;max-height:100%;min-width:48px}</style></head><body><img alt="SVG preview" src="${esc(svgBase64Uri(svg))}"></body></html>`;

const bytes = (s: string) => new TextEncoder().encode(s).length;

export default defineTool({
  id: 'svg-studio', name: 'SVG Tools', category: 'design', icon: 'PenTool',
  description: 'Trace a picture into an SVG, and optimise, inspect, convert and rasterise SVG files.',
  keywords: ['svg', 'vector', 'vectorize', 'trace'],
  aliases: [
    { id: 'png-to-svg', name: 'PNG to SVG', mode: 'image-to-svg', nameOnly: true, keywords: ['convert png to svg', 'png vector'] },
    { id: 'jpg-to-svg', name: 'JPG to SVG', mode: 'image-to-svg', nameOnly: true, keywords: ['jpeg to svg', 'convert jpg to svg', 'photo to svg'] },
    { id: 'vectorize-image', name: 'Vectorize image', mode: 'image-to-svg', nameOnly: true, keywords: ['vectorise', 'vectorizer', 'image tracer', 'trace bitmap', 'raster to vector', 'bitmap to vector'] },
    { id: 'logo-to-svg', name: 'Logo to SVG', mode: 'image-to-svg', opt: { preset: 'logo' }, nameOnly: true, keywords: ['vector logo', 'logo vectorizer', 'redraw logo'] },
    { id: 'cricut-svg', name: 'SVG for Cricut', mode: 'image-to-svg', opt: { preset: 'cut' }, nameOnly: true, keywords: ['cricut', 'silhouette', 'cut file', 'cutting machine', 'vinyl', 'laser cut', 'stencil'] },
  ],
  modes: [
    { id: 'image-to-svg', name: 'Image to SVG',
      help: {
        summary: 'Traces a picture (PNG, JPG, WebP and other image formats) into an SVG made of filled shapes, so it can be scaled to any size, edited in a vector app or sent to a cutting machine. Presets suit logos, line art, photo posters and Cricut-style cut files. It runs on this device; the picture is not uploaded.',
        steps: [
          'Choose or drop a picture.',
          'Pick a preset: Logo or icon for flat artwork, Line art for drawings and signatures, Photo poster for photos, Cricut and cutting machines for one-colour cut files.',
          'Adjust the number of colours, or for black and white the threshold, and leave out the background if you want it transparent.',
          'Check the Compare tab: the trace is laid over the original so you can see what was kept.',
          'Download the SVG (already optimised) or the PDF, or copy the code.',
        ],
        example: { input: 'logo.png, 600 × 400 px, a black wordmark and a red circle on white, preset Logo or icon', output: 'logo.svg with two filled paths (black and red), no background, viewBox 0 0 600 400 at the original size; logo.pdf with the same vector shapes.' },
        notes: [
          'Tracing finds edges between areas of colour. It works best on flat artwork with clear edges. Photos come out as bands of flat colour (a poster look), never as a photo-realistic vector.',
          'Each colour becomes one compound path, so a cutting machine sees one layer per colour. The Cricut preset traces one colour only and drops small specks; in Design Space use Attach or Weld as usual.',
          'Detail traces a larger copy of the picture (up to 2000 px on the longest side) and follows smaller corners. More detail means bigger files and slower tracing.',
          'Remove specks drops shapes whose outline is shorter than the given length in pixels of the traced copy. Raise it for scanned or noisy pictures.',
          'Smoothing blurs the picture slightly before tracing, which removes JPEG noise and rounds jagged edges.',
          '"Close gaps between colours" paints a hairline of each colour around its own edge so no white seams show where colours meet. Turn it off for cutting or if you will recolour the shapes.',
          'The SVG is cleaned with SVGO, the same optimiser as the Optimise mode. Turn off Optimise to get the raw trace.',
          'The PDF holds the same paths as vectors, one page at the picture\'s size.',
          'Tracing uses imagetracerjs (public domain). Large pictures can take several seconds.',
        ],
      },
      description: 'Trace a PNG or JPG into a scalable SVG: logos, line art, photo posters and cut files.',
      keywords: ['png to svg', 'jpg to svg', 'vectorize', 'vectorise', 'trace', 'vector', 'logo', 'cricut', 'cut file', 'stencil', 'raster to vector'],
      inputs: [{ id: 'file', kind: 'file', accept: 'image/*', label: 'Picture', hint: 'PNG, JPG, WebP, GIF or BMP. Flat artwork traces best.' }],
      options: [
        { id: 'preset', label: 'Preset', kind: 'select', default: 'logo', choices: [
          { value: 'logo', label: 'Logo or icon (colour)' }, { value: 'line-art', label: 'Line art or drawing (black and white)' },
          { value: 'poster', label: 'Photo poster (many colours)' }, { value: 'cut', label: 'Cricut and cutting machines (one colour)' }, { value: 'custom', label: 'Custom' }] },
        { id: 'mode', label: 'Colours or black and white', kind: 'select', default: 'color', showIf: (o) => o.preset === 'custom', choices: [{ value: 'color', label: 'Colour' }, { value: 'bw', label: 'Black and white' }] },
        { id: 'colors', label: 'Number of colours', kind: 'select', default: 'auto', help: 'Counts the background colour too. Auto uses the preset: 4 for a logo, 12 for a poster, 8 for Custom.',
          showIf: (o) => o.preset === 'logo' || o.preset === 'poster' || (o.preset === 'custom' && o.mode !== 'bw'),
          choices: [{ value: 'auto', label: 'Auto' }, ...[2, 3, 4, 5, 6, 8, 12, 16, 24, 32].map((n) => ({ value: String(n), label: String(n) }))] },
        { id: 'threshold', label: 'Threshold', kind: 'range', min: 1, max: 254, default: 128, help: 'Pixels darker than this are traced. Raise it to pick up lighter lines.',
          showIf: (o) => o.preset === 'line-art' || o.preset === 'cut' || (o.preset === 'custom' && o.mode === 'bw') },
        { id: 'invert', label: 'Invert (trace the light parts)', kind: 'toggle', showIf: (o) => o.preset === 'line-art' || o.preset === 'cut' || (o.preset === 'custom' && o.mode === 'bw') },
        { id: 'ink', label: 'Shape colour', kind: 'color', default: '#000000', showIf: (o) => o.preset === 'line-art' || o.preset === 'cut' || (o.preset === 'custom' && o.mode === 'bw') },
        { id: 'detail', label: 'Detail', kind: 'range', min: 1, max: 100, default: 50, showIf: (o) => o.preset === 'custom', help: 'Higher follows smaller corners and curves, and traces a larger copy.' },
        { id: 'smooth', label: 'Smoothing', kind: 'range', min: 0, max: 5, default: 0, showIf: (o) => o.preset === 'custom', help: 'Blurs a little before tracing. Removes noise and jagged edges.' },
        { id: 'despeckle', label: 'Remove specks smaller than', kind: 'range', min: 0, max: 100, default: 8, unit: ' px', showIf: (o) => o.preset === 'custom' },
        { id: 'closeGaps', label: 'Close gaps between colours', kind: 'toggle', default: true, showIf: (o) => o.preset === 'custom' && o.mode !== 'bw' },
        { id: 'removeBg', label: 'Leave out the background', kind: 'toggle', default: true, help: 'Drops the colour around the edges (white paper in black and white), so the SVG is transparent.' },
        { id: 'optimise', label: 'Optimise the SVG', kind: 'toggle', default: true },
      ],
      run: async (ctx) => (await import('./_traceRun')).runImageToSvg(ctx) },

    { id: 'svg-optimizer', name: 'Optimise',
      help: {
        summary: 'Makes an SVG file smaller without changing how it looks. SVG is a picture format written as text, and design apps leave in editor data, comments and over-precise numbers that can be removed. It uses SVGO, the standard optimiser for SVG.',
        steps: [
          'Paste the SVG code, or drop an .svg file onto the input.',
          'Check Preview to confirm the picture looks the same.',
          'Open Savings to see how much smaller it is, then copy or download the result.',
        ],
        notes: [
          'Decimal places has the biggest effect. 3 is safe for most artwork; 1 or 0 can visibly bend curves in small icons.',
          'Ids are shortened or removed by default. Turn on "Keep ids as written" if CSS, scripts or links refer to them.',
          '"Replace width and height with viewBox" lets the image scale to fit its container, but an image with no set size can appear very large where nothing constrains it.',
          'Always compare the preview with the original. Rarely, an unusual file changes appearance; raise the decimal places if it does.',
        ],
      },
      description: 'Shrink SVG markup with SVGO without changing how it looks.', keywords: ['svgo', 'compress svg', 'minify svg', 'clean svg'], inputs,
      options: [
        { id: 'precision', label: 'Decimal places', kind: 'range', min: 0, max: 6, default: 3, help: 'Lower is smaller. Very low values can distort fine detail.' },
        { id: 'multipass', label: 'Repeat until no further gain', kind: 'toggle', default: true, help: 'Runs the optimiser again on its own output, which often finds a little more to remove.' },
        { id: 'dims', label: 'Replace width and height with viewBox', kind: 'toggle', help: 'Makes the SVG scale to its container.' },
        { id: 'title', label: 'Remove title and description', kind: 'toggle', help: 'These are read by screen readers. Keep them for meaningful images.' },
        { id: 'ids', label: 'Keep ids as written', kind: 'toggle', help: 'Turn on if CSS or scripts refer to ids in the SVG.' },
        { id: 'pretty', label: 'Readable output', kind: 'toggle', help: 'Puts each element on its own indented line. Easier to read, slightly larger.' },
      ],
      run: async (ctx) => {
        const { svg, name } = await source(ctx), { opt } = ctx;
        const { optimize } = await import('svgo/browser');
        let out: string;
        try {
          out = optimize(svg, {
            multipass: !!opt.multipass, floatPrecision: opt.precision, js2svg: { pretty: !!opt.pretty, indent: 2 },
            plugins: [{ name: 'preset-default', params: { overrides: opt.ids ? { cleanupIds: false } : {} } },
              ...(opt.dims ? ['removeDimensions' as const] : []), ...(opt.title ? ['removeTitle' as const, 'removeDesc' as const] : [])],
          }).data;
        } catch (e) { throw new Error(`This SVG could not be parsed: ${String((e as Error).message ?? e).split('\n')[0]}`); }
        const before = bytes(svg), after = bytes(out);
        return { kind: 'multi', parts: [
          { title: 'Optimised', output: { kind: 'code', language: 'xml', value: out, filename: rename(name, '.min', 'svg') } },
          { title: 'Preview', output: { kind: 'html', html: previewDoc(out), source: out, filename: rename(name, '.min', 'svg') } },
          { title: 'Savings', output: { kind: 'kv', hero: true, rows: [
            { label: 'Saved', value: `${round(before ? (1 - after / before) * 100 : 0, 1)}%`, hint: `${formatBytes(Math.max(0, before - after))} smaller` },
            { label: 'Original', value: formatBytes(before) }, { label: 'Optimised', value: formatBytes(after) },
          ] } },
        ] };
      } },

    { id: 'svg-inspector', name: 'Inspect',
      help: {
        summary: 'Reports what an SVG contains without changing it: its size and viewBox, how many elements of each kind, every colour and font used, and whether it holds scripts, embedded images or links to outside files.',
        steps: [
          'Paste the SVG code, or drop an .svg file onto the input.',
          'Read Summary, then open Colours and Elements for the detail.',
        ],
        notes: [
          'The viewBox is the SVG\'s own coordinate system. Size is taken from the width and height attributes, then from the viewBox, and is 300 × 150 (the browser default) when neither is set.',
          '"Active content" lists scripts, event handlers and external references. An SVG from an unknown source with any of these should be treated with care before it is put on a website.',
          'Fonts listed are only named in the file, not included in it. Text will look different on a device that lacks them.',
          'Colours are collected from attributes, inline styles and style blocks. Colours that come from an outside stylesheet or from currentColor are not listed.',
          'The preview is shown as an image, so scripts inside the SVG never run here.',
        ],
      },
      description: 'Size, viewBox, element counts, colours and fonts used in an SVG.', keywords: ['svg info', 'viewbox', 'svg colours', 'svg elements'], inputs,
      run: async (ctx) => {
        const { svg } = await source(ctx);
        const r = inspectSvg(svg);
        const warn = [r.scripts ? `${r.scripts} script element${r.scripts > 1 ? 's' : ''}` : '', r.eventHandlers ? `${r.eventHandlers} inline event handler${r.eventHandlers > 1 ? 's' : ''}` : '', r.externalRefs.length ? `${r.externalRefs.length} external reference${r.externalRefs.length > 1 ? 's' : ''}` : ''].filter(Boolean);
        const rows = [
          { label: 'Size', value: `${r.width} × ${r.height} px`, hint: `From ${r.sizeFrom}` },
          { label: 'viewBox', value: r.viewBox ?? 'Not set' },
          ...(r.title ? [{ label: 'Title', value: r.title }] : []),
          { label: 'Elements', value: String(r.elements) }, { label: 'Distinct colours', value: String(r.colours.length) },
          { label: 'Path data', value: formatBytes(r.pathBytes) }, { label: 'File size', value: formatBytes(bytes(svg)) },
          { label: 'Elements with an id', value: String(r.ids) }, { label: 'Fonts', value: r.fonts.join(', ') || 'None' },
          { label: 'Embedded images', value: String(r.embeddedImages) }, { label: 'SVG namespace', value: r.hasXmlns ? 'Declared' : 'Missing. The file will not open on its own without xmlns.' },
          { label: 'Active content', value: warn.length ? warn.join(', ') : 'None found' },
          ...(r.externalRefs.length ? [{ label: 'External references', value: r.externalRefs.join('\n') }] : []),
        ];
        const colourDoc = `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;padding:16px;font:12px ui-monospace,Menlo,monospace;background:#fafafa;color:#18181b}.r{display:flex;align-items:center;gap:10px;padding:6px 0;border-bottom:1px solid #e4e4e7}i{width:28px;height:28px;border-radius:6px;box-shadow:inset 0 0 0 1px rgba(0,0,0,.15)}span{color:#71717a;margin-left:auto}</style></head><body>${r.colours.map((c) => `<div class="r"><i style="background:${esc(c.value)}"></i><b>${esc(c.value)}</b><span>${c.uses} use${c.uses > 1 ? 's' : ''} · ${esc(c.where.join(', '))}</span></div>`).join('') || 'No colours are set in this SVG. Shapes use the default black fill.'}</body></html>`;
        return { kind: 'multi', parts: [
          { title: 'Summary', output: { kind: 'kv', rows } },
          { title: `Colours (${r.colours.length})`, output: { kind: 'html', html: colourDoc, source: r.colours.map((c) => c.value).join('\n'), filename: 'svg-colours.txt' } },
          { title: 'Elements', output: { kind: 'table', columns: ['Element', 'Count'], rows: r.tags, filename: 'svg-elements.csv' } },
          { title: 'Preview', output: { kind: 'html', html: previewDoc(svg), source: svg, filename: 'image.svg' } },
        ] };
      } },

    { id: 'svg-to-png', name: 'SVG to PNG',
      help: {
        summary: 'Turns an SVG into a pixel image (PNG, JPG or WebP) at the size you choose. Use it when a site or app will not accept SVG. Because SVG is drawn from shapes, it stays sharp at any output size.',
        steps: [
          'Paste the SVG code, or drop an .svg file onto the input.',
          'Set a scale, or type an exact width in pixels.',
          'Choose the format and, if needed, a background colour.',
        ],
        notes: [
          'PNG and WebP keep transparent areas unless you fill the background. JPG cannot be transparent, so it is always filled.',
          'JPG and WebP are saved at 92 % quality.',
          'Text is drawn with the fonts on this device. If the SVG names a font you do not have, a substitute is used; convert text to outlines in your design app to avoid that.',
          'Images and stylesheets that the SVG links to on other sites are not loaded, so they are missing from the result.',
          'The output can be at most 16384 px on a side. An SVG with no size information is treated as 300 × 150.',
        ],
      },
      description: 'Render an SVG to a PNG, JPG or WebP image at any scale.', keywords: ['rasterize', 'svg to jpg', 'svg to webp', 'export svg'], inputs,
      options: [
        { id: 'scale', label: 'Scale', kind: 'range', min: 0.5, max: 10, step: 0.5, default: 2, unit: '×', help: 'Multiplies the SVG\'s own size. 2× gives an image sharp enough for high-density screens.' },
        { id: 'width', label: 'Exact width', kind: 'number', unit: 'px', min: 0, help: 'Optional. Overrides the scale and keeps the proportions.' },
        { id: 'format', label: 'Format', kind: 'select', default: 'png', choices: [{ value: 'png', label: 'PNG' }, { value: 'jpg', label: 'JPG' }, { value: 'webp', label: 'WebP' }] },
        { id: 'fill', label: 'Fill the background', kind: 'toggle', help: 'JPG has no transparency, so it is always filled.' },
        { id: 'bg', label: 'Background colour', kind: 'color', default: '#ffffff', showIf: (o) => o.fill || o.format === 'jpg' },
      ],
      run: async (ctx) => {
        const { svg, name } = await source(ctx), { opt } = ctx;
        const root = parseSvg(svg);
        const size = svgSize(root);
        const k = Number(opt.width) > 0 ? Number(opt.width) / size.width : Number(opt.scale) || 1;
        const w = Math.round(size.width * k), h = Math.round(size.height * k);
        if (w < 1 || h < 1) throw new Error('The output would be smaller than one pixel. Increase the scale.');
        if (w > 16384 || h > 16384) throw new Error(`The output would be ${w} × ${h} px. The largest side allowed is 16384 px.`);
        // Size the SVG itself to the output so every engine rasterises the vectors at full resolution.
        if (!size.viewBox) root.setAttribute('viewBox', `0 0 ${size.width} ${size.height}`);
        root.setAttribute('width', String(w)); root.setAttribute('height', String(h));
        if (!root.getAttribute('xmlns')) root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(root)], { type: 'image/svg+xml' }));
        try {
          const img = new Image();
          await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('This SVG could not be rendered. It may reference files that are not embedded in it.')); img.src = url; });
          const { canvas, ctx: c } = makeCanvas(w, h);
          if (opt.fill || opt.format === 'jpg') { c.fillStyle = hex(opt.bg, 'Background colour'); c.fillRect(0, 0, w, h); }
          c.drawImage(img, 0, 0, w, h);
          const out: Output = { kind: 'image', blob: await canvasBlob(canvas, opt.format, 0.92), filename: rename(name, `-${w}x${h}`, opt.format) };
          return out;
        } finally { URL.revokeObjectURL(url); }
      } },

    { id: 'svg-tools', name: 'Convert',
      help: {
        summary: 'Converts SVG code into the forms needed in web projects: minified, neatly formatted, a data URI (the whole image written as one address), a CSS background, and a React component.',
        steps: [
          'Paste the SVG code, or drop an .svg file onto the input.',
          'Open the tab for the form you need.',
          'For React, set the component name and turn on TypeScript if you use it.',
        ],
        notes: [
          'Minified here only strips comments, the XML header and extra spaces. For real size savings use Optimise.',
          'A data URI lets you put a small image straight into CSS or HTML with no separate file. The URL-encoded form is shorter; Base64 is for tools that require it.',
          'The CSS tab has two rules: one shows the image as a background, the other uses it as a mask so the icon takes the current text colour.',
          'The React component renames attributes to JSX form (class becomes className, stroke-width becomes strokeWidth), passes props to the <svg> element, and leaves out scripts and event handlers.',
          'The Formatted tab keeps comments inside the SVG but drops the XML header and anything outside the <svg> element.',
        ],
      },
      description: 'Minify, format, and convert SVG to a data URI, CSS background or React component.', keywords: ['svg to jsx', 'svg to react', 'svg data uri', 'svg to css', 'svg base64', 'format svg', 'svg preview'], inputs,
      options: [
        { id: 'indent', label: 'Indentation', kind: 'select', default: '2', help: 'Used in the Formatted tab.', choices: [{ value: '2', label: '2 spaces' }, { value: '4', label: '4 spaces' }, { value: 'tab', label: 'Tab' }] },
        { id: 'base64', label: 'Base64 data URI', kind: 'toggle', help: 'Off gives a shorter URL-encoded URI that works in CSS and HTML.' },
        { id: 'component', label: 'Component name', kind: 'text', default: 'Icon', help: 'Must start with a capital letter and use only letters and digits. Anything else falls back to Icon.' },
        { id: 'ts', label: 'TypeScript component', kind: 'toggle' },
      ],
      run: async (ctx) => {
        const { svg, name } = await source(ctx), { opt } = ctx;
        parseSvg(svg);
        const min = minifySvg(svg);
        const uri = opt.base64 ? svgBase64Uri(min) : svgToDataUri(min);
        const size = svgSize(parseSvg(svg));
        const css = `.icon {\n  width: ${round(size.width, 2)}px;\n  height: ${round(size.height, 2)}px;\n  background: url("${uri}") center / contain no-repeat;\n}\n\n/* As a mask, so the colour comes from CSS */\n.icon-mask {\n  width: ${round(size.width, 2)}px;\n  height: ${round(size.height, 2)}px;\n  background-color: currentColor;\n  -webkit-mask: url("${uri}") center / contain no-repeat;\n  mask: url("${uri}") center / contain no-repeat;\n}`;
        return { kind: 'multi', parts: [
          { title: 'Preview', output: { kind: 'html', html: previewDoc(svg), source: svg, filename: name } },
          { title: 'Minified', output: { kind: 'code', language: 'xml', value: min, filename: rename(name, '.min', 'svg') } },
          { title: 'Formatted', output: { kind: 'code', language: 'xml', value: prettifySvg(svg, opt.indent === 'tab' ? '\t' : ' '.repeat(Number(opt.indent))), filename: name } },
          { title: 'Data URI', output: { kind: 'code', value: uri, filename: 'svg-data-uri.txt' } },
          { title: 'CSS', output: { kind: 'code', language: 'css', value: css, filename: 'icon.css' } },
          { title: 'JSX', output: { kind: 'code', language: opt.ts ? 'typescript' : 'javascript', value: svgToJsx(svg, String(opt.component || 'Icon').trim(), !!opt.ts), filename: `${/^[A-Z][A-Za-z0-9]*$/.test(String(opt.component).trim()) ? String(opt.component).trim() : 'Icon'}.${opt.ts ? 'tsx' : 'jsx'}` } },
        ] };
      } },
  ],
});
