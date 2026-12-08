import { defineTool, Idle } from '~/core/types';
import { manyFiles, oneFile, rename, text } from '~/tools/_shared/files';
import { canvasBlob, loadBitmap, makeCanvas } from '~/tools/_shared/image';

const SANS = '"Inter Variable", Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const MONO = '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace';
const clampInt = (v: unknown, min: number, max: number, label: string) => {
  const n = Math.round(Number(v));
  if (!isFinite(n)) throw new Error(`Enter ${label}.`);
  if (n < min || n > max) throw new Error(`${label[0].toUpperCase()}${label.slice(1)} must be between ${min} and ${max}.`);
  return n;
};
async function fonts(...specs: string[]) {
  try { await Promise.all(specs.map((s) => document.fonts.load(s))); } catch { /* fall back to system fonts */ }
}
const escXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* ---------- ICO ---------- */
/** Build an .ico file from PNG images (each at most 256 px square). */
export function buildIco(images: { size: number; png: Uint8Array }[]): Uint8Array {
  const head = 6 + images.length * 16;
  const out = new Uint8Array(head + images.reduce((n, i) => n + i.png.length, 0));
  const dv = new DataView(out.buffer);
  dv.setUint16(2, 1, true); dv.setUint16(4, images.length, true);
  let off = head;
  images.forEach((im, i) => {
    const e = 6 + i * 16;
    out[e] = im.size >= 256 ? 0 : im.size; out[e + 1] = im.size >= 256 ? 0 : im.size;
    dv.setUint16(e + 4, 1, true); dv.setUint16(e + 6, 32, true);
    dv.setUint32(e + 8, im.png.length, true); dv.setUint32(e + 12, off, true);
    out.set(im.png, off); off += im.png.length;
  });
  return out;
}

/** Draw a source image into a square canvas. */
function squareIcon(src: ImageBitmap, size: number, o: { padding?: number; bg?: string | null; radius?: number; fit?: 'contain' | 'cover' } = {}) {
  const { canvas, ctx } = makeCanvas(size, size);
  const r = Math.min(0.5, Math.max(0, o.radius ?? 0)) * size;
  if (r > 0) { ctx.beginPath(); ctx.roundRect(0, 0, size, size, r); ctx.clip(); }
  if (o.bg) { ctx.fillStyle = o.bg; ctx.fillRect(0, 0, size, size); }
  const inner = size * (1 - 2 * Math.min(0.45, Math.max(0, o.padding ?? 0)));
  const scale = (o.fit === 'cover' ? Math.max : Math.min)(inner / src.width, inner / src.height);
  const w = src.width * scale, h = src.height * scale;
  if (o.fit === 'cover') { ctx.save(); ctx.beginPath(); ctx.rect((size - inner) / 2, (size - inner) / 2, inner, inner); ctx.clip(); }
  ctx.drawImage(src, (size - w) / 2, (size - h) / 2, w, h);
  if (o.fit === 'cover') ctx.restore();
  return canvas;
}
const pngBytes = async (c: HTMLCanvasElement) => new Uint8Array(await (await canvasBlob(c, 'png')).arrayBuffer());

/* ---------- app icon sizes ---------- */
export const IOS_ICONS: { idiom: string; size: number; scale: number }[] = [
  { idiom: 'iphone', size: 20, scale: 2 }, { idiom: 'iphone', size: 20, scale: 3 }, { idiom: 'iphone', size: 29, scale: 2 }, { idiom: 'iphone', size: 29, scale: 3 },
  { idiom: 'iphone', size: 40, scale: 2 }, { idiom: 'iphone', size: 40, scale: 3 }, { idiom: 'iphone', size: 60, scale: 2 }, { idiom: 'iphone', size: 60, scale: 3 },
  { idiom: 'ipad', size: 20, scale: 1 }, { idiom: 'ipad', size: 20, scale: 2 }, { idiom: 'ipad', size: 29, scale: 1 }, { idiom: 'ipad', size: 29, scale: 2 },
  { idiom: 'ipad', size: 40, scale: 1 }, { idiom: 'ipad', size: 40, scale: 2 }, { idiom: 'ipad', size: 76, scale: 1 }, { idiom: 'ipad', size: 76, scale: 2 },
  { idiom: 'ipad', size: 83.5, scale: 2 }, { idiom: 'ios-marketing', size: 1024, scale: 1 },
];
export const ANDROID_ICONS: [string, number][] = [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]];
export const iosFileName = (i: { size: number; scale: number }) => `Icon-${i.size}${i.scale > 1 ? `@${i.scale}x` : ''}.png`;
export function iosContentsJson(): string {
  return JSON.stringify({ images: IOS_ICONS.map((i) => ({ size: `${i.size}x${i.size}`, idiom: i.idiom, filename: iosFileName(i), scale: `${i.scale}x` })), info: { version: 1, author: 'xcode' } }, null, 2);
}

/* ---------- sprite packing ---------- */
export interface Placed { name: string; x: number; y: number; w: number; h: number }
/** Place rectangles on a sheet. "rows" packs shelves up to maxWidth; "grid" uses equal cells. */
export function packSprites(items: { name: string; w: number; h: number }[], o: { layout: 'rows' | 'horizontal' | 'vertical' | 'grid'; padding: number; maxWidth?: number; columns?: number }): { width: number; height: number; placed: Placed[] } {
  const p = Math.max(0, o.padding), placed: Placed[] = [];
  if (!items.length) return { width: 0, height: 0, placed };
  if (o.layout === 'grid') {
    const cw = Math.max(...items.map((i) => i.w)), ch = Math.max(...items.map((i) => i.h));
    const cols = Math.max(1, Math.min(items.length, o.columns || Math.ceil(Math.sqrt(items.length))));
    items.forEach((it, i) => placed.push({ name: it.name, x: p + (i % cols) * (cw + p), y: p + Math.floor(i / cols) * (ch + p), w: it.w, h: it.h }));
    const rows = Math.ceil(items.length / cols);
    return { width: p + cols * (cw + p), height: p + rows * (ch + p), placed };
  }
  const total = items.reduce((n, i) => n + i.w + p, p);
  const maxW = o.layout === 'horizontal' ? Infinity : o.layout === 'vertical' ? 0 : Math.max(o.maxWidth || Math.ceil(Math.sqrt(items.reduce((n, i) => n + (i.w + p) * (i.h + p), 0)) * 1.2), Math.max(...items.map((i) => i.w)) + 2 * p);
  let x = p, y = p, rowH = 0, width = 0;
  for (const it of items) {
    if (x > p && x + it.w + p > maxW) { x = p; y += rowH + p; rowH = 0; }
    placed.push({ name: it.name, x, y, w: it.w, h: it.h });
    x += it.w + p; rowH = Math.max(rowH, it.h); width = Math.max(width, x);
  }
  void total;
  return { width, height: y + rowH + p, placed };
}
export const cssName = (file: string) => file.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'sprite';
export function spriteCss(placed: Placed[], sheet: string, prefix: string, scale = 1, size?: { width: number; height: number }): string {
  const px = (n: number) => (n === 0 ? '0' : `${Number((n / scale).toFixed(2))}px`);
  const base = `.${prefix} {\n  display: inline-block;\n  background-image: url('${sheet}');\n  background-repeat: no-repeat;${scale !== 1 && size ? `\n  background-size: ${px(size.width)} ${px(size.height)};` : ''}\n}`;
  return [base, ...placed.map((s) => `.${prefix}-${s.name} {\n  width: ${px(s.w)};\n  height: ${px(s.h)};\n  background-position: ${s.x ? '-' : ''}${px(s.x)} ${s.y ? '-' : ''}${px(s.y)};\n}`)].join('\n\n') + '\n';
}

/* ---------- text on canvas ---------- */
export function wrapText(measure: (s: string) => number, textValue: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const para of textValue.split('\n')) {
    let cur = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = cur ? `${cur} ${word}` : word;
      if (cur && measure(next) > maxWidth) { lines.push(cur); cur = word; } else cur = next;
    }
    lines.push(cur);
  }
  return lines;
}

/**
 * The web manifest and HTML tags that go with a favicon set. The background colour is only written as the theme colour
 * when the icons are actually filled with it; transparent icons get no colour entries at all.
 */
export function faviconMeta(o: { appName?: string; useBg?: boolean; bg?: string }): { manifest: string; html: string } {
  const name = o.appName || 'My Site', colour = o.useBg && o.bg ? o.bg : null;
  const manifest = JSON.stringify({ name, short_name: name,
    icons: [{ src: '/android-chrome-192x192.png', sizes: '192x192', type: 'image/png' }, { src: '/android-chrome-512x512.png', sizes: '512x512', type: 'image/png' }],
    ...(colour ? { theme_color: colour, background_color: colour } : {}), display: 'standalone' }, null, 2);
  const html = `<link rel="icon" href="/favicon.ico" sizes="48x48">\n<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">\n<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">\n<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">\n<link rel="manifest" href="/site.webmanifest">${colour ? `\n<meta name="theme-color" content="${escXml(colour)}">` : ''}`;
  return { manifest, html };
}
/** A sprite sheet of one image is valid (a single icon with its CSS), so one file is enough. */
export const MIN_SPRITES = 1;

/* ---------- code themes (colours chosen for Devvy) ---------- */
type Theme = { name: string; bg: string; fg: string; dim: string; chrome: string; colors: Record<string, string> };
const THEMES: Record<string, Theme> = {
  midnight: { name: 'Midnight', bg: '#0f172a', fg: '#e2e8f0', dim: '#64748b', chrome: '#1e293b', colors: { keyword: '#c084fc', string: '#86efac', number: '#fdba74', comment: '#64748b', title: '#7dd3fc', built_in: '#67e8f9', attr: '#fcd34d', literal: '#fdba74', type: '#5eead4', tag: '#f9a8d4', name: '#f9a8d4', variable: '#e2e8f0', meta: '#94a3b8', regexp: '#fca5a5', symbol: '#fdba74', params: '#e2e8f0', property: '#93c5fd', operator: '#94a3b8', punctuation: '#94a3b8', selector: '#f9a8d4', section: '#7dd3fc', addition: '#86efac', deletion: '#fca5a5', bullet: '#fcd34d' } },
  ember: { name: 'Ember', bg: '#1c1917', fg: '#e7e5e4', dim: '#78716c', chrome: '#292524', colors: { keyword: '#fb923c', string: '#bef264', number: '#f0abfc', comment: '#78716c', title: '#fde047', built_in: '#fca5a5', attr: '#fdba74', literal: '#f0abfc', type: '#fcd34d', tag: '#fb923c', name: '#fb923c', meta: '#a8a29e', regexp: '#f9a8d4', symbol: '#f0abfc', property: '#fed7aa', operator: '#a8a29e', punctuation: '#a8a29e', selector: '#fde047', section: '#fde047', addition: '#bef264', deletion: '#fca5a5', bullet: '#fdba74' } },
  paper: { name: 'Paper (light)', bg: '#ffffff', fg: '#1f2937', dim: '#9ca3af', chrome: '#f3f4f6', colors: { keyword: '#7c3aed', string: '#15803d', number: '#c2410c', comment: '#9ca3af', title: '#0369a1', built_in: '#0e7490', attr: '#a16207', literal: '#c2410c', type: '#0f766e', tag: '#be185d', name: '#be185d', meta: '#6b7280', regexp: '#b91c1c', symbol: '#c2410c', property: '#1d4ed8', operator: '#6b7280', punctuation: '#6b7280', selector: '#be185d', section: '#0369a1', addition: '#15803d', deletion: '#b91c1c', bullet: '#a16207' } },
  mono: { name: 'Monochrome', bg: '#111111', fg: '#f5f5f5', dim: '#737373', chrome: '#1f1f1f', colors: { keyword: '#ffffff', comment: '#737373', string: '#d4d4d4', number: '#d4d4d4', title: '#ffffff', meta: '#a3a3a3' } },
};
const BACKDROPS: Record<string, [string, string] | null> = { ocean: ['#38bdf8', '#6366f1'], sunset: ['#fb923c', '#db2777'], forest: ['#34d399', '#0f766e'], grape: ['#a78bfa', '#7c3aed'], slate: ['#94a3b8', '#334155'], none: null };

export interface Tok { text: string; cls?: string }
/** Flatten highlight.js HTML into lines of coloured tokens. */
export function tokenLines(html: string): Tok[][] {
  const doc = new DOMParser().parseFromString(`<pre>${html}</pre>`, 'text/html');
  const lines: Tok[][] = [[]];
  const walk = (node: Node, cls?: string) => {
    node.childNodes.forEach((ch) => {
      if (ch.nodeType === 3) {
        (ch.textContent ?? '').split('\n').forEach((part, i) => { if (i > 0) lines.push([]); if (part) lines[lines.length - 1].push({ text: part, cls }); });
      } else if (ch.nodeType === 1) {
        const c = ((ch as Element).getAttribute('class') ?? '').split(/\s+/).map((x) => x.replace(/^hljs-/, '').replace(/_+$/, '')).filter(Boolean);
        walk(ch, c[0]?.split('.')[0] ?? cls);
      }
    });
  };
  walk(doc.body.firstChild!);
  return lines;
}

const CODE_SAMPLE = `interface User {
  id: number;
  name: string;
}

// Fetch a user and greet them
export async function greet(id: number): Promise<string> {
  const res = await fetch(\`/api/users/\${id}\`);
  if (!res.ok) throw new Error('Not found');
  const user: User = await res.json();
  return \`Hello, \${user.name}!\`;
}`;
const LANGS = ['auto', 'typescript', 'javascript', 'python', 'java', 'go', 'rust', 'c', 'cpp', 'csharp', 'php', 'ruby', 'swift', 'kotlin', 'sql', 'bash', 'json', 'yaml', 'xml', 'css', 'markdown', 'dockerfile', 'plaintext'];

const OG_SIZES: Record<string, [number, number, string]> = { og: [1200, 630, 'Open Graph (1200 x 630)'], twitter: [1200, 600, 'X / Twitter card (1200 x 600)'], linkedin: [1200, 627, 'LinkedIn (1200 x 627)'], square: [1080, 1080, 'Square (1080 x 1080)'] };

export default defineTool({
  id: 'image-generators', name: 'Image Generators', category: 'developer', icon: 'ImagePlus',
  description: 'Placeholder images, favicons, app icon sets, link preview images, code screenshots and sprite sheets.',
  keywords: ['icon', 'favicon', 'placeholder', 'open graph', 'screenshot', 'sprite'],
  modes: [
    { id: 'placeholder-image', name: 'Placeholder image',
      help: {
        summary: 'Makes a plain image of an exact size with its dimensions (or your own text) written on it. Use it to fill image slots in a design or page layout before the real pictures exist.',
        steps: [
          'Enter the width and height in pixels.',
          'Choose colours and, optionally, the text to show.',
          'Download the image. With SVG you also get the code and a data URI to paste straight into HTML or CSS.',
        ],
        notes: [
          'The largest size is 8000 by 8000 pixels.',
          'SVG stays sharp at any size and is only a few hundred bytes. Its text uses the viewer\'s system font, so it can look slightly different from the PNG.',
          'JPG has no transparency and is lossy. PNG is the safe default.',
        ],
      },
      keywords: ['dummy image', 'image placeholder', 'lorem picsum', 'svg placeholder'],
      options: [
        { id: 'width', label: 'Width', kind: 'number', default: 800, min: 1, max: 8000, unit: 'px' }, { id: 'height', label: 'Height', kind: 'number', default: 450, min: 1, max: 8000, unit: 'px' },
        { id: 'bg', label: 'Background', kind: 'color', default: '#e2e8f0' }, { id: 'fg', label: 'Text colour', kind: 'color', default: '#64748b' },
        { id: 'label', label: 'Text', kind: 'text', placeholder: 'Leave empty to show the size' },
        { id: 'format', label: 'Format', kind: 'select', default: 'png', choices: [{ value: 'png', label: 'PNG' }, { value: 'jpg', label: 'JPG' }, { value: 'webp', label: 'WebP' }, { value: 'svg', label: 'SVG' }] },
        { id: 'cross', label: 'Draw diagonal lines', kind: 'toggle', help: 'Draws a faint X from corner to corner, the usual sign for an image slot in a wireframe.' },
      ],
      run: async ({ opt }) => {
        const w = clampInt(opt.width, 1, 8000, 'a width'), h = clampInt(opt.height, 1, 8000, 'a height');
        const label = String(opt.label ?? '').trim() || `${w} × ${h}`;
        const size = Math.max(10, Math.min(h * 0.4, (w * 0.9) / Math.max(4, label.length) * 1.7, 160));
        const name = `placeholder-${w}x${h}`;
        if (opt.format === 'svg') {
          const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">\n  <rect width="100%" height="100%" fill="${escXml(opt.bg)}"/>${opt.cross ? `\n  <path d="M0 0L${w} ${h}M${w} 0L0 ${h}" stroke="${escXml(opt.fg)}" stroke-opacity="0.35" stroke-width="${Math.max(1, Math.round(Math.min(w, h) / 200))}"/>` : ''}\n  <text x="50%" y="50%" fill="${escXml(opt.fg)}" font-family="system-ui, sans-serif" font-size="${Math.round(size)}" font-weight="600" text-anchor="middle" dominant-baseline="central">${escXml(label)}</text>\n</svg>\n`;
          return { kind: 'multi', parts: [
            { title: 'Image', output: { kind: 'image', blob: new Blob([svg], { type: 'image/svg+xml' }), filename: `${name}.svg` } },
            { title: 'SVG code', output: { kind: 'code', language: 'xml', value: svg, filename: `${name}.svg` } },
            { title: 'Data URI', output: { kind: 'code', value: `data:image/svg+xml,${encodeURIComponent(svg.replace(/\n\s*/g, ''))}` } },
          ] };
        }
        await fonts(`600 ${Math.round(size)}px "Inter Variable"`);
        const { canvas, ctx } = makeCanvas(w, h);
        ctx.fillStyle = opt.bg; ctx.fillRect(0, 0, w, h);
        if (opt.cross) { ctx.strokeStyle = opt.fg; ctx.globalAlpha = 0.35; ctx.lineWidth = Math.max(1, Math.round(Math.min(w, h) / 200)); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(w, h); ctx.moveTo(w, 0); ctx.lineTo(0, h); ctx.stroke(); ctx.globalAlpha = 1; }
        ctx.fillStyle = opt.fg; ctx.font = `600 ${Math.round(size)}px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(label, w / 2, h / 2, w * 0.94);
        return { kind: 'image', blob: await canvasBlob(canvas, opt.format), filename: `${name}.${opt.format}` };
      } },
    { id: 'favicon-generator', name: 'Favicon',
      help: {
        summary: 'A favicon is the small icon a browser shows in the tab, bookmarks and home screen for a website. This takes one image and produces the whole set a site needs: favicon.ico, PNG icons in several sizes, an Apple touch icon, a web manifest and the HTML tags to link them.',
        steps: [
          'Add a square image, ideally 512 pixels or larger. SVG works.',
          'Adjust padding, background and corner rounding if needed.',
          'Download the files and put them in the root folder of the site.',
          'Paste the lines from the HTML tags tab into the <head> of your pages.',
        ],
        notes: [
          'favicon.ico contains the 16, 32 and 48 pixel sizes.',
          'The Apple touch icon always gets the background colour and square corners, because iOS does not show transparency and rounds the corners itself.',
          'With "Fill the background" on, the background colour is also written as the theme colour and background colour in the manifest and as the theme-color meta tag. With it off, the icons are transparent and no theme colour is written: the manifest has no colours and there is no theme-color tag, so browsers use their defaults. Add them by hand if you want one.',
          'The tags and manifest assume the files sit at the top level of the site (/favicon.ico). Change the paths if you put them elsewhere.',
          'Detailed images turn to mush at 16 pixels. A simple, bold shape works best.',
        ],
      },
      description: 'One image in; favicon.ico, PNG sizes, a web manifest and the HTML tags out.', keywords: ['favicon.ico', 'apple touch icon', 'site icon', 'ico converter'],
      inputs: [{ id: 'file', kind: 'file', accept: 'image/*', hint: 'A square image of 512 px or more works best. SVG is fine.' }],
      options: [
        { id: 'padding', label: 'Padding', kind: 'range', default: 0, min: 0, max: 30, unit: '%', help: 'Empty space left around the image inside the icon.' },
        { id: 'useBg', label: 'Fill the background', kind: 'toggle', help: 'Off keeps transparency and writes no theme colour. On fills every icon and writes the colour as the theme colour in the manifest and the HTML tags.' },
        { id: 'bg', label: 'Background colour', kind: 'color', default: '#ffffff', help: 'Used for the Apple touch icon always, because iOS does not show transparency, and for everything else when "Fill the background" is on.' },
        { id: 'radius', label: 'Rounded corners', kind: 'range', default: 0, min: 0, max: 50, unit: '%' },
        { id: 'fit', label: 'Non-square images', kind: 'select', default: 'contain', choices: [{ value: 'contain', label: 'Fit inside' }, { value: 'cover', label: 'Crop to fill' }] },
        { id: 'appName', label: 'Site name (for the manifest)', kind: 'text', default: 'My Site' },
      ],
      run: async (ctx) => {
        const bmp = await loadBitmap(oneFile(ctx));
        const o = { padding: ctx.opt.padding / 100, bg: ctx.opt.useBg ? ctx.opt.bg : null, radius: ctx.opt.radius / 100, fit: ctx.opt.fit };
        const png = async (size: number, extra: object = {}) => pngBytes(squareIcon(bmp, size, { ...o, ...extra }));
        const ico = buildIco(await Promise.all([16, 32, 48].map(async (size) => ({ size, png: await png(size) }))));
        const file = (bytes: Uint8Array | string, filename: string, type: string) => ({ blob: new Blob([bytes as BlobPart], { type }), filename });
        const { manifest, html } = faviconMeta({ appName: ctx.opt.appName, useBg: !!ctx.opt.useBg, bg: ctx.opt.bg });
        const files = [
          file(ico, 'favicon.ico', 'image/x-icon'), file(await png(16), 'favicon-16x16.png', 'image/png'), file(await png(32), 'favicon-32x32.png', 'image/png'), file(await png(48), 'favicon-48x48.png', 'image/png'),
          file(await png(180, { bg: ctx.opt.bg, radius: 0 }), 'apple-touch-icon.png', 'image/png'), file(await png(192), 'android-chrome-192x192.png', 'image/png'), file(await png(512), 'android-chrome-512x512.png', 'image/png'),
          file(manifest, 'site.webmanifest', 'application/manifest+json'), file(html, 'favicon-tags.html', 'text/html'),
        ];
        bmp.close?.();
        return { kind: 'multi', parts: [{ title: 'Files', output: { kind: 'files', files } }, { title: 'HTML tags', output: { kind: 'code', language: 'html', value: html, filename: 'favicon-tags.html' } }, { title: 'Manifest', output: { kind: 'code', language: 'json', value: manifest, filename: 'site.webmanifest' } }] };
      } },
    { id: 'app-icon-generator', name: 'App icon set',
      help: {
        summary: 'Makes every launcher icon size a mobile app needs from one image: the iOS AppIcon set for Xcode and the Android mipmap folders for Android Studio.',
        steps: [
          'Add a square image of at least 1024 by 1024 pixels.',
          'Choose the platforms and the background colour.',
          'Download the files. Copy ios/AppIcon.appiconset into your Xcode asset catalogue and the android/mipmap-* folders into app/src/main/res.',
        ],
        notes: [
          'iOS icons cannot be transparent, so they always get the background colour. iOS rounds the corners itself; do not round them in your image.',
          'A non-square image is cropped to fill the square.',
          'If the source is smaller than 1024 pixels the large sizes are scaled up and look soft. A README.txt in the download says so.',
          'Android adaptive icons (separate foreground and background layers) are not produced. These are the classic single-layer launcher icons, plus a 512 pixel Play Store icon.',
        ],
      },
      description: 'Every iOS and Android launcher icon size from one image, laid out for Xcode and Android Studio.', keywords: ['ios icon', 'android icon', 'appiconset', 'mipmap', 'launcher icon'],
      inputs: [{ id: 'file', kind: 'file', accept: 'image/*', hint: 'A square image of 1024 px or more' }],
      options: [
        { id: 'platform', label: 'Platforms', kind: 'select', default: 'both', choices: [{ value: 'both', label: 'iOS + Android' }, { value: 'ios', label: 'iOS' }, { value: 'android', label: 'Android' }] },
        { id: 'bg', label: 'Background colour', kind: 'color', default: '#ffffff', help: 'iOS icons cannot be transparent, so they always get this background.' },
        { id: 'padding', label: 'Padding', kind: 'range', default: 0, min: 0, max: 30, unit: '%' },
        { id: 'androidBg', label: 'Fill the background on Android too', kind: 'toggle', default: true },
        { id: 'round', label: 'Also make round Android icons', kind: 'toggle', default: true },
      ],
      run: async (ctx) => {
        const bmp = await loadBitmap(oneFile(ctx));
        const { opt } = ctx, padding = opt.padding / 100;
        const files: { blob: Blob; filename: string }[] = [];
        const add = async (filename: string, size: number, o: object) => files.push({ filename, blob: new Blob([await pngBytes(squareIcon(bmp, size, { padding, fit: 'cover', ...o })) as BlobPart], { type: 'image/png' }) });
        if (opt.platform !== 'android') {
          const done = new Set<string>();
          for (const i of IOS_ICONS) { const n = iosFileName(i); if (!done.has(n)) { done.add(n); await add(`ios/AppIcon.appiconset/${n}`, Math.round(i.size * i.scale), { bg: opt.bg }); } }
          files.push({ filename: 'ios/AppIcon.appiconset/Contents.json', blob: new Blob([iosContentsJson()], { type: 'application/json' }) });
        }
        if (opt.platform !== 'ios') {
          const bg = opt.androidBg ? opt.bg : null;
          for (const [d, size] of ANDROID_ICONS) {
            await add(`android/mipmap-${d}/ic_launcher.png`, size, { bg });
            if (opt.round) await add(`android/mipmap-${d}/ic_launcher_round.png`, size, { bg, radius: 0.5 });
          }
          await add('android/play-store-512.png', 512, { bg: opt.bg });
        }
        const srcW = bmp.width, srcH = bmp.height;
        bmp.close?.();
        if (srcW < 1024 || srcH < 1024) files.push({ filename: 'README.txt', blob: new Blob([`The source image is ${srcW} x ${srcH} px. Sizes above that were scaled up and may look soft. Use an image of at least 1024 x 1024 px.\n`], { type: 'text/plain' }) });
        return { kind: 'files', files };
      } },
    { id: 'og-image-maker', name: 'Link preview image',
      help: {
        summary: 'Makes the preview picture that appears when a link is shared in chat apps and on social networks (the Open Graph or "og:image"). You give a title and it draws a card in the right size, and writes the meta tags that point to it.',
        steps: [
          'Type the title, and optionally a subtitle and site name.',
          'Choose the size for the network you care about, the colours and, if you like, a background photo.',
          'Download the image and upload it to your site.',
          'Copy the Meta tags tab into the page\'s <head> and replace https://your-site.example/ with the real address of the image.',
        ],
        notes: [
          'The title shrinks to fit. A very long title becomes small; keep it to a short sentence.',
          'A background photo is scaled to cover the card and darkened so the text stays readable. The two colours are then only visible if no photo is used.',
          'Networks cache preview images. After changing the image, use the network\'s own link debugger to refresh it.',
          'The image address in the tags must be a full https URL that anyone can reach.',
        ],
      },
      description: 'The image shown when a page is shared in chat apps and social networks.', keywords: ['open graph', 'og:image', 'twitter card', 'social card', 'social preview'],
      inputs: [{ id: 'file', kind: 'file', accept: 'image/*', label: 'Background image (optional)', hint: 'Optional. It is darkened so the text stays readable.' }],
      options: [
        { id: 'title', label: 'Title', kind: 'text', multiline: true, default: 'How we cut our build time from 12 minutes to 90 seconds' },
        { id: 'subtitle', label: 'Subtitle', kind: 'text', default: 'A practical guide to caching and parallel jobs' },
        { id: 'site', label: 'Site or author', kind: 'text', default: 'example.dev' },
        { id: 'size', label: 'Size', kind: 'select', default: 'og', help: '1200 x 630 works on almost every network. Choose another only for a specific one.', choices: Object.entries(OG_SIZES).map(([value, v]) => ({ value, label: v[2] })) },
        { id: 'c1', label: 'Colour 1', kind: 'color', default: '#0f172a', help: 'The background is a gradient from this colour at the top left.' }, { id: 'c2', label: 'Colour 2', kind: 'color', default: '#1d4ed8', help: 'The gradient ends in this colour at the bottom right.' },
        { id: 'fg', label: 'Text colour', kind: 'color', default: '#ffffff' }, { id: 'accent', label: 'Accent colour', kind: 'color', default: '#38bdf8' },
        { id: 'align', label: 'Alignment', kind: 'select', default: 'left', choices: [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }] },
        { id: 'format', label: 'Format', kind: 'select', default: 'png', choices: [{ value: 'png', label: 'PNG' }, { value: 'jpg', label: 'JPG' }] },
      ],
      run: async (ctx) => {
        const { opt } = ctx, [W, H] = OG_SIZES[opt.size] ?? OG_SIZES.og;
        const title = String(opt.title ?? '').trim();
        if (!title) throw new Idle('Enter a title');
        await fonts('800 64px "Inter Variable"', '500 30px "Inter Variable"');
        const { canvas, ctx: g } = makeCanvas(W, H);
        const grad = g.createLinearGradient(0, 0, W, H); grad.addColorStop(0, opt.c1); grad.addColorStop(1, opt.c2);
        g.fillStyle = grad; g.fillRect(0, 0, W, H);
        const bgFile = ctx.files.file?.[0];
        if (bgFile) {
          const bmp = await loadBitmap(bgFile), s = Math.max(W / bmp.width, H / bmp.height);
          g.drawImage(bmp, (W - bmp.width * s) / 2, (H - bmp.height * s) / 2, bmp.width * s, bmp.height * s); bmp.close?.();
          g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, 0, W, H);
        }
        const pad = Math.round(W * 0.07), maxW = W - 2 * pad, center = opt.align === 'center', x = center ? W / 2 : pad;
        g.textAlign = center ? 'center' : 'left'; g.textBaseline = 'alphabetic';
        const sub = String(opt.subtitle ?? '').trim(), site = String(opt.site ?? '').trim();
        const room = H - 2 * pad - (site ? 70 : 0) - (sub ? 70 : 0);
        let size = Math.round(H * 0.135), lines: string[] = [];
        for (; size >= 28; size -= 2) {
          g.font = `800 ${size}px ${SANS}`;
          lines = wrapText((s) => g.measureText(s).width, title, maxW);
          if (lines.length * size * 1.12 <= room && lines.every((l) => g.measureText(l).width <= maxW)) break;
        }
        const lh = size * 1.12, block = lines.length * lh + (sub ? 64 : 0);
        let y = (H - (site ? 70 : 0) - block) / 2 + size * 0.9;
        g.fillStyle = opt.accent; if (center) g.fillRect(W / 2 - 40, y - size - 26, 80, 8); else g.fillRect(pad, y - size - 26, 80, 8);
        g.fillStyle = opt.fg;
        for (const l of lines) { g.fillText(l, x, y, maxW); y += lh; }
        if (sub) { g.globalAlpha = 0.8; g.font = `500 ${Math.round(H * 0.052)}px ${SANS}`; g.fillText(sub, x, y + 14, maxW); g.globalAlpha = 1; }
        if (site) {
          g.font = `600 ${Math.round(H * 0.045)}px ${SANS}`; g.fillStyle = opt.accent;
          g.fillText(site, x, H - pad + 6, maxW);
        }
        const name = `og-image-${W}x${H}.${opt.format}`;
        return { kind: 'multi', parts: [
          { title: 'Image', output: { kind: 'image', blob: await canvasBlob(canvas, opt.format, 0.92), filename: name } },
          { title: 'Meta tags', output: { kind: 'code', language: 'html', filename: 'og-tags.html', value: `<meta property="og:title" content="${escXml(title.replace(/\n/g, ' '))}">\n${sub ? `<meta property="og:description" content="${escXml(sub)}">\n` : ''}<meta property="og:image" content="https://your-site.example/${name}">\n<meta property="og:image:width" content="${W}">\n<meta property="og:image:height" content="${H}">\n<meta property="og:type" content="article">\n<meta name="twitter:card" content="summary_large_image">\n<meta name="twitter:image" content="https://your-site.example/${name}">` } },
        ] };
      } },
    { id: 'code-to-image', name: 'Code screenshot',
      help: {
        summary: 'Turns a piece of code into a picture with syntax colouring, in a window frame on a coloured backdrop. Use it for slides, blog posts, documentation and social posts.',
        steps: [
          'Paste the code.',
          'Pick the language (or leave on Detect), a theme and a backdrop.',
          'Adjust font size, spacing and resolution, then download the PNG.',
        ],
        notes: [
          'At most 400 lines, and no line wider than 6,000 pixels. Long lines are not wrapped, so wrap the code yourself first.',
          'Tabs are shown as two spaces.',
          'Automatic language detection can guess wrong on short snippets. Choose the language if the colours look off.',
          'Resolution 2x gives a sharp image on high-density screens. Use 3x for print or large slides.',
          'Text in an image cannot be copied or read by screen readers. Where it matters, provide the code as text too.',
        ],
      },
      description: 'Highlighted code as an image for slides, posts and documentation.', keywords: ['code screenshot', 'carbon', 'code snippet image', 'syntax highlight image'],
      inputs: [{ id: 'src', kind: 'code', label: 'Code', sample: CODE_SAMPLE }],
      options: [
        { id: 'lang', label: 'Language', kind: 'select', default: 'auto', choices: LANGS.map((v) => ({ value: v, label: v === 'auto' ? 'Detect' : v })) },
        { id: 'theme', label: 'Theme', kind: 'select', default: 'midnight', choices: Object.entries(THEMES).map(([value, t]) => ({ value, label: t.name })) },
        { id: 'backdrop', label: 'Backdrop', kind: 'select', default: 'ocean', help: 'The coloured area behind the code window. It only shows when "Space around the window" is above 0.', choices: [['ocean', 'Ocean'], ['sunset', 'Sunset'], ['forest', 'Forest'], ['grape', 'Grape'], ['slate', 'Slate'], ['none', 'None (transparent)']].map(([value, label]) => ({ value, label })) },
        { id: 'title', label: 'Window title', kind: 'text', default: 'greet.ts' },
        { id: 'fontSize', label: 'Font size', kind: 'range', default: 16, min: 10, max: 28, unit: 'px' },
        { id: 'padding', label: 'Space around the window', kind: 'range', default: 56, min: 0, max: 128, step: 4, unit: 'px' },
        { id: 'chrome', label: 'Window bar', kind: 'toggle', default: true, help: 'The title bar with three coloured dots, in the style of a macOS window.' }, { id: 'numbers', label: 'Line numbers', kind: 'toggle' },
        { id: 'scale', label: 'Resolution', kind: 'select', default: '2', choices: [{ value: '1', label: '1x' }, { value: '2', label: '2x' }, { value: '3', label: '3x' }] },
      ],
      run: async (ctx) => {
        const src = text(ctx).replace(/\t/g, '  ').replace(/\s+$/, '');
        const { opt } = ctx, theme = THEMES[opt.theme] ?? THEMES.midnight;
        const hljs = (await import('highlight.js/lib/common')).default;
        let html: string, lang = String(opt.lang);
        try {
          if (lang === 'auto') { const res = hljs.highlightAuto(src); html = res.value; lang = res.language ?? 'plaintext'; }
          else html = hljs.highlight(src, { language: hljs.getLanguage(lang) ? lang : 'plaintext' }).value;
        } catch { html = escXml(src); }
        const lines = tokenLines(html);
        const lineCount = lines.length;
        if (lineCount > 400) throw new Error('This is more than 400 lines. Use a shorter excerpt for an image.');
        const fs = Number(opt.fontSize) || 16, lh = Math.round(fs * 1.55), scale = Number(opt.scale) || 2;
        await fonts(`${fs}px "JetBrains Mono Variable"`, `500 13px "Inter Variable"`);
        const probe = makeCanvas(1, 1).ctx; probe.font = `${fs}px ${MONO}`;
        const cw = probe.measureText('M').width;
        const widest = Math.max(...lines.map((l) => probe.measureText(l.map((t) => t.text).join('')).width), cw * 20);
        if (widest > 6000) throw new Error('A line is too long for an image. Wrap the code first.');
        const gutter = opt.numbers ? cw * (String(lineCount).length + 2) : 0;
        const inPad = Math.round(fs * 1.4), bar = opt.chrome ? 42 : 0, pad = Number(opt.padding) || 0;
        const winW = Math.ceil(widest + gutter + inPad * 2), winH = bar + inPad * 2 + lineCount * lh - (lh - fs) / 2 + (opt.chrome ? -inPad * 0.4 : 0);
        const W = winW + pad * 2, H = Math.ceil(winH + pad * 2);
        if (W * scale * H * scale > 64_000_000) throw new Error('The image would be too large. Lower the resolution or shorten the code.');
        const { canvas, ctx: g } = makeCanvas(W * scale, H * scale);
        g.scale(scale, scale);
        const bd = BACKDROPS[opt.backdrop];
        if (bd && pad > 0) { const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, bd[0]); gr.addColorStop(1, bd[1]); g.fillStyle = gr; g.fillRect(0, 0, W, H); }
        const radius = pad > 0 ? 12 : 0;
        if (pad > 0) { g.save(); g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = 40 * scale; g.shadowOffsetY = 16 * scale; g.fillStyle = theme.bg; g.beginPath(); g.roundRect(pad, pad, winW, winH, radius); g.fill(); g.restore(); }
        g.save(); g.beginPath(); g.roundRect(pad, pad, winW, winH, radius); g.clip();
        g.fillStyle = theme.bg; g.fillRect(pad, pad, winW, winH);
        if (opt.chrome) {
          ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.arc(pad + 22 + i * 20, pad + bar / 2 + 2, 6, 0, Math.PI * 2); g.fill(); });
          if (opt.title) { g.fillStyle = theme.dim; g.font = `500 13px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(opt.title), pad + winW / 2, pad + bar / 2 + 2, winW - 160); }
        }
        g.font = `${fs}px ${MONO}`; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
        const top = pad + bar + (opt.chrome ? inPad * 0.6 : inPad) + fs;
        lines.forEach((line, i) => {
          const y = top + i * lh;
          let x = pad + inPad;
          if (opt.numbers) { g.fillStyle = theme.dim; g.textAlign = 'right'; g.fillText(String(i + 1), x + gutter - cw * 1.5, y); g.textAlign = 'left'; x += gutter; }
          for (const t of line) {
            const isComment = t.cls === 'comment' || t.cls === 'quote';
            g.fillStyle = (t.cls && (theme.colors[t.cls] ?? (isComment ? theme.colors.comment : undefined))) || theme.fg;
            g.font = `${isComment ? 'italic ' : ''}${fs}px ${MONO}`;
            g.fillText(t.text, x, y);
            x += g.measureText(t.text).width;
          }
        });
        g.restore();
        return { kind: 'image', blob: await canvasBlob(canvas, 'png'), filename: `${String(opt.title || 'code').replace(/[^\w.-]+/g, '-')}.png` };
      } },
    { id: 'sprite-sheet-generator', name: 'Sprite sheet',
      help: {
        summary: 'Combines many small images into one image file (a sprite sheet), and writes the CSS classes and a JSON map that say where each one sits. Websites use this to load many icons in one request; games use it for animation frames.',
        steps: [
          'Add one or more images. Each file name becomes the name of its CSS class and JSON entry.',
          'Choose a layout. Use "Even grid" for animation frames that are all the same size.',
          'Download the sheet with the CSS (for web pages) or the JSON (for games and custom code).',
          'In HTML, show an icon with the two classes from the HTML tab, for example class="sprite sprite-home".',
        ],
        notes: [
          'The output is always PNG, and the images are not resized.',
          'The sheet cannot be larger than 16,384 pixels on either side.',
          'For 2x (retina) artwork, turn on "Images are 2x" so the CSS shows each icon at half its pixel size.',
          'Two files with the same name get -2, -3 added to the class name.',
          'The JSON has a "meta" object (the sheet file name, its size as w and h, and the scale: 2 for 2x artwork) and a "frames" object mapping each name to its x, y, w and h in pixels on the sheet. It is close to, but not exactly, the TexturePacker or any particular game engine format.',
        ],
      },
      description: 'Pack icons or animation frames into one PNG, with CSS classes and a JSON map.', keywords: ['css sprites', 'texture atlas', 'sprite packer', 'icon sheet'],
      inputs: [{ id: 'files', kind: 'file', accept: 'image/*', multiple: true, hint: 'One or more images' }],
      options: [
        { id: 'layout', label: 'Layout', kind: 'select', default: 'rows', choices: [{ value: 'rows', label: 'Compact rows' }, { value: 'grid', label: 'Even grid (animation frames)' }, { value: 'horizontal', label: 'One row' }, { value: 'vertical', label: 'One column' }] },
        { id: 'columns', label: 'Columns', kind: 'number', default: 0, min: 0, step: 1, help: '0 picks a roughly square grid.', showIf: (o) => o.layout === 'grid' },
        { id: 'maxWidth', label: 'Maximum sheet width', kind: 'number', default: 0, min: 0, unit: 'px', help: '0 picks a roughly square sheet.', showIf: (o) => o.layout === 'rows' },
        { id: 'padding', label: 'Space between images', kind: 'number', default: 2, min: 0, max: 64, step: 1, unit: 'px', help: 'A small gap stops neighbouring images from bleeding into each other when the sheet is scaled.' },
        { id: 'prefix', label: 'CSS class prefix', kind: 'text', default: 'sprite' },
        { id: 'sheetName', label: 'Sheet file name', kind: 'text', default: 'sprites.png' },
        { id: 'retina', label: 'Images are 2x (retina)', kind: 'toggle', help: 'The CSS sizes are halved and background-size is set.' },
        { id: 'sort', label: 'Order', kind: 'select', default: 'name', choices: [{ value: 'name', label: 'By name' }, { value: 'height', label: 'Tallest first' }, { value: 'given', label: 'As added' }] },
      ],
      run: async (ctx) => {
        const list = manyFiles(ctx, 'files', MIN_SPRITES);
        const { opt } = ctx;
        const loaded = await Promise.all(list.map(async (f) => ({ file: f, bmp: await loadBitmap(f) })));
        if (opt.sort === 'name') loaded.sort((a, b) => a.file.name.localeCompare(b.file.name, undefined, { numeric: true }));
        else if (opt.sort === 'height' && opt.layout !== 'grid') loaded.sort((a, b) => b.bmp.height - a.bmp.height);
        const used = new Map<string, number>();
        const items = loaded.map((l) => { let name = cssName(l.file.name); const n = used.get(name) ?? 0; used.set(name, n + 1); if (n) name = `${name}-${n + 1}`; return { name, w: l.bmp.width, h: l.bmp.height }; });
        const packed = packSprites(items, { layout: opt.layout, padding: Number(opt.padding) || 0, maxWidth: Number(opt.maxWidth) || 0, columns: Number(opt.columns) || 0 });
        if (packed.width > 16384 || packed.height > 16384) throw new Error(`The sheet would be ${packed.width} x ${packed.height} px, which browsers cannot draw. Use fewer or smaller images, or another layout.`);
        const { canvas, ctx: g } = makeCanvas(packed.width, packed.height);
        packed.placed.forEach((p, i) => { g.drawImage(loaded[i].bmp, p.x, p.y); loaded[i].bmp.close?.(); });
        const sheet = String(opt.sheetName || 'sprites.png').replace(/\.[^.]*$/, '') + '.png', prefix = cssName(String(opt.prefix || 'sprite'));
        const css = spriteCss(packed.placed, sheet, prefix, opt.retina ? 2 : 1, packed);
        const json = JSON.stringify({ meta: { image: sheet, size: { w: packed.width, h: packed.height }, scale: opt.retina ? 2 : 1 }, frames: Object.fromEntries(packed.placed.map((p) => [p.name, { x: p.x, y: p.y, w: p.w, h: p.h }])) }, null, 2);
        return { kind: 'multi', parts: [
          { title: 'Sheet', output: { kind: 'image', blob: await canvasBlob(canvas, 'png'), filename: sheet } },
          { title: 'CSS', output: { kind: 'code', language: 'css', value: css, filename: rename(sheet, '', 'css') } },
          { title: 'JSON', output: { kind: 'code', language: 'json', value: json, filename: rename(sheet, '', 'json') } },
          { title: 'HTML', output: { kind: 'code', language: 'html', value: packed.placed.map((p) => `<span class="${prefix} ${prefix}-${p.name}" role="img" aria-label="${p.name}"></span>`).join('\n') } },
        ] };
      } },
  ],
});
