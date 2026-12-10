/**
 * Meme maker: text boxes, the classic and caption-above styles, the page size, and drawing. Plain maths is
 * tested in meme.test.ts; the screen is _MemeView.tsx. Fonts: Anton (OFL, bundled, loaded on first use)
 * stands in for Impact.
 */
import { WEB_FONTS } from '~/tools/_shared/webFonts';

export type MemeStyle = 'classic' | 'caption';
export interface MemeText {
  id: string; text: string;
  /** Centre of the box, as a percentage of the picture's width and height. */
  x: number; y: number;
  /** Box width as a percentage of the picture's width. Lines wrap inside it. */
  width: number;
  /** Letter size as a percentage of the picture's width. */
  size: number;
  color: string;
  /** Outline thickness as a percentage of the letter size. 0 is none. */
  outline: number; outlineColor: string;
  shadow: boolean; upper: boolean; font: string; align: 'left' | 'center' | 'right';
}
export interface Meme {
  style: MemeStyle;
  /** The caption above the picture (caption style). */
  caption: string;
  /** Caption letter size as a percentage of the width. */
  captionSize: number;
  texts: MemeText[];
}

export const MEME_FONTS: Record<string, { label: string; stack: string }> = {
  anton: { label: 'Anton (Impact style)', stack: WEB_FONTS.anton.stack },
  sans: { label: 'Sans-serif', stack: '"Helvetica Neue", Helvetica, Arial, system-ui, sans-serif' },
  serif: { label: 'Serif', stack: 'Georgia, "Times New Roman", serif' },
  comic: { label: 'Comic', stack: '"Comic Sans MS", "Comic Neue", "Chalkboard SE", "Marker Felt", cursive' },
  mono: { label: 'Monospace', stack: 'ui-monospace, Menlo, Consolas, monospace' },
};
export const fontStack = (id: string) => (MEME_FONTS[id] ?? MEME_FONTS.anton).stack;

let seq = 0;
export const textId = () => `t${Date.now().toString(36)}${(seq++).toString(36)}`;
export const memeText = (o: Partial<MemeText> = {}): MemeText => ({
  id: textId(), text: 'Your text', x: 50, y: 50, width: 92, size: 9, color: '#ffffff', outline: 12, outlineColor: '#000000', shadow: false, upper: true, font: 'anton', align: 'center', ...o,
});
/** Classic layout: outlined capitals across the top and the bottom. */
export const classicTexts = (top = 'Top text', bottom = 'Bottom text'): MemeText[] => [memeText({ text: top, y: 12 }), memeText({ text: bottom, y: 88 })];
export const newMeme = (style: MemeStyle = 'classic'): Meme => ({ style, caption: 'When the build passes on the first try', captionSize: 5.5, texts: style === 'classic' ? classicTexts() : [] });

export type Measure = (s: string, font: string) => number;

/** Greedy word wrap; a line break in the text is kept. */
export function wrap(measure: (s: string) => number, text: string, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.replace(/\r\n?/g, '\n').split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { out.push(''); continue; }
    let line = words[0];
    for (const w of words.slice(1)) { if (measure(`${line} ${w}`) <= maxW) line += ` ${w}`; else { out.push(line); line = w; } }
    out.push(line);
  }
  while (out.length && !out[out.length - 1]) out.pop();
  return out;
}

/**
 * The largest letter size, from `start` down to `min`, at which the text fits in `maxLines` lines no wider than
 * `maxW`. Long top and bottom lines shrink instead of covering the picture.
 */
export function fitSize(measureAt: (s: string, px: number) => number, text: string, maxW: number, start: number, min: number, maxLines = 3): number {
  let px = start;
  while (px > min) {
    const lines = wrap((s) => measureAt(s, px), text, maxW);
    if (lines.length <= maxLines && lines.every((l) => measureAt(l, px) <= maxW)) return px;
    px = Math.max(min, px * 0.92);
  }
  return min;
}

export const fontOf = (t: Pick<MemeText, 'font'>, px: number) => `${t.font === 'anton' ? 400 : 700} ${px}px ${fontStack(t.font)}`;

export interface TextLayout { lines: string[]; px: number; lineH: number; box: { x: number; y: number; w: number; h: number } }
/** Where a text box lands on a picture of iw × ih, drawn at offset (0, top). */
export function layoutText(measure: Measure, t: MemeText, iw: number, ih: number, top = 0): TextLayout {
  const maxW = Math.max(10, (iw * t.width) / 100), text = t.upper ? t.text.toUpperCase() : t.text;
  const at = (s: string, px: number) => measure(s, fontOf(t, px));
  const start = Math.max(4, (iw * t.size) / 100), px = fitSize(at, text, maxW, start, Math.max(4, start * 0.45), 4);
  const lines = wrap((s) => at(s, px), text, maxW), lineH = px * 1.08, h = Math.max(lineH, lines.length * lineH);
  return { lines, px, lineH, box: { x: (iw * t.x) / 100 - maxW / 2, y: top + (ih * t.y) / 100 - h / 2, w: maxW, h } };
}

/** Caption style: the bar above the picture. Height grows with the number of lines. */
export function captionBar(measure: Measure, meme: Meme, W: number): { h: number; lines: string[]; px: number; pad: number } {
  if (meme.style !== 'caption' || !meme.caption.trim()) return { h: 0, lines: [], px: 0, pad: 0 };
  const px = Math.max(6, (W * meme.captionSize) / 100), pad = Math.round(W * 0.045), font = `500 ${px}px ${MEME_FONTS.sans.stack}`;
  const lines = wrap((s) => measure(s, font), meme.caption, W - pad * 2);
  return { h: Math.round(lines.length * px * 1.25 + pad * 2), lines, px, pad };
}

/** The whole meme's size: the picture, plus the caption bar above it in caption style. */
export function memeSize(measure: Measure, meme: Meme, iw: number, ih: number) {
  const bar = captionBar(measure, meme, iw);
  return { w: iw, h: ih + bar.h, top: bar.h, bar };
}

/** Topmost text box under a point (in meme pixels), or null. */
export function hitText(measure: Measure, meme: Meme, iw: number, ih: number, top: number, x: number, y: number): string | null {
  for (let i = meme.texts.length - 1; i >= 0; i--) {
    const b = layoutText(measure, meme.texts[i], iw, ih, top).box, slack = iw * 0.01;
    if (x >= b.x - slack && x <= b.x + b.w + slack && y >= b.y - slack && y <= b.y + b.h + slack) return meme.texts[i].id;
  }
  return null;
}

export const canvasMeasure = (ctx: CanvasRenderingContext2D): Measure => (s, font) => { if (ctx.font !== font) ctx.font = font; return ctx.measureText(s).width; };

/** Draw one frame of the meme: caption bar, picture, then the text boxes. */
export function drawMeme(ctx: CanvasRenderingContext2D, img: CanvasImageSource | null, iw: number, ih: number, meme: Meme, selected?: string | null) {
  const measure = canvasMeasure(ctx), size = memeSize(measure, meme, iw, ih);
  ctx.save();
  if (size.bar.h) {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, iw, size.bar.h);
    ctx.fillStyle = '#111111'; ctx.font = `500 ${size.bar.px}px ${MEME_FONTS.sans.stack}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    size.bar.lines.forEach((l, i) => ctx.fillText(l, size.bar.pad, size.bar.pad + size.bar.px * 1.25 * (i + 0.5)));
  }
  if (img) ctx.drawImage(img, 0, size.top, iw, ih);
  else { ctx.fillStyle = '#e4e4e7'; ctx.fillRect(0, size.top, iw, ih); }
  for (const t of meme.texts) {
    const L = layoutText(measure, t, iw, ih, size.top);
    ctx.font = fontOf(t, L.px); ctx.textAlign = t.align; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; ctx.miterLimit = 2;
    const x = t.align === 'left' ? L.box.x : t.align === 'right' ? L.box.x + L.box.w : L.box.x + L.box.w / 2;
    L.lines.forEach((line, i) => {
      const y = L.box.y + L.lineH * (i + 0.5);
      if (t.shadow) { ctx.shadowColor = 'rgba(0,0,0,0.75)'; ctx.shadowBlur = L.px * 0.15; ctx.shadowOffsetX = L.px * 0.04; ctx.shadowOffsetY = L.px * 0.06; }
      if (t.outline > 0) { ctx.strokeStyle = t.outlineColor; ctx.lineWidth = (t.outline / 100) * L.px * 2; ctx.strokeText(line, x, y); ctx.shadowColor = 'transparent'; }
      ctx.fillStyle = t.color; ctx.fillText(line, x, y);
      ctx.shadowColor = 'transparent';
    });
    if (selected === t.id) {
      ctx.save(); ctx.setLineDash([iw / 120, iw / 160]); ctx.lineWidth = Math.max(1.5, iw / 500); ctx.strokeStyle = 'rgba(37,99,235,0.95)';
      ctx.strokeRect(L.box.x, L.box.y, L.box.w, L.box.h); ctx.restore();
    }
  }
  ctx.restore();
  return size;
}

/* ---------- blank templates ---------- */

/**
 * Original blank layouts drawn here (no copyrighted pictures are bundled): popular meme formats as empty panels
 * with emoji, which come from the device's own emoji font.
 */
export interface Blank { id: string; name: string; w: number; h: number; style: MemeStyle; draw: (c: CanvasRenderingContext2D, w: number, h: number) => void; texts: () => MemeText[] }
const emoji = (c: CanvasRenderingContext2D, e: string, x: number, y: number, px: number) => {
  c.font = `${px}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(e, x, y);
};
const dark = (o: Partial<MemeText> = {}) => memeText({ color: '#111111', outline: 0, upper: false, font: 'sans', size: 6, ...o });
export const BLANKS: Blank[] = [
  { id: 'plain', name: 'Plain white', w: 1080, h: 1080, style: 'classic', draw: (c, w, h) => { c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h); },
    texts: () => [dark({ text: 'Your text here', y: 50, size: 8, font: 'sans' })] },
  { id: 'choice', name: 'No and yes', w: 1080, h: 1080, style: 'classic',
    draw: (c, w, h) => { c.fillStyle = '#fde68a'; c.fillRect(0, 0, w / 2, h); c.fillStyle = '#ffffff'; c.fillRect(w / 2, 0, w / 2, h); c.fillStyle = '#111'; c.fillRect(0, h / 2 - 2, w, 4); emoji(c, '🙅', w / 4, h / 4, w * 0.28); emoji(c, '👉', w / 4, (h * 3) / 4, w * 0.28); },
    texts: () => [dark({ text: 'The thing everyone does', x: 75, y: 25, width: 44 }), dark({ text: 'The better idea', x: 75, y: 75, width: 44 })] },
  { id: 'levels', name: 'Four levels', w: 1080, h: 1440, style: 'classic',
    draw: (c, w, h) => { const sizes = [0.12, 0.17, 0.22, 0.27], fills = ['#f1f5f9', '#e2e8f0', '#c7d2fe', '#a5b4fc']; sizes.forEach((s, i) => { c.fillStyle = fills[i]; c.fillRect(w / 2, (h / 4) * i, w / 2, h / 4); c.fillStyle = '#ffffff'; c.fillRect(0, (h / 4) * i, w / 2, h / 4); emoji(c, ['🙂', '😮', '🤯', '✨'][i], w * 0.75, (h / 4) * (i + 0.5), w * s); }); c.fillStyle = '#111'; for (let i = 1; i < 4; i++) c.fillRect(0, (h / 4) * i - 2, w, 4); c.fillRect(w / 2 - 2, 0, 4, h); },
    texts: () => [1, 2, 3, 4].map((n, i) => dark({ text: ['Using one tab', 'Using two tabs', 'Using forty tabs', 'Closing them all'][i], x: 25, y: 12.5 + 25 * i, width: 44, size: 6 })) },
  { id: 'versus', name: 'Expectation and reality', w: 1600, h: 900, style: 'classic',
    draw: (c, w, h) => { c.fillStyle = '#dbeafe'; c.fillRect(0, 0, w / 2, h); c.fillStyle = '#fee2e2'; c.fillRect(w / 2, 0, w / 2, h); c.fillStyle = '#111'; c.fillRect(w / 2 - 3, 0, 6, h); emoji(c, '😎', w / 4, h * 0.55, h * 0.45); emoji(c, '😵', (w * 3) / 4, h * 0.55, h * 0.45); },
    texts: () => [memeText({ text: 'Expectation', x: 25, y: 12, width: 46, size: 7 }), memeText({ text: 'Reality', x: 75, y: 12, width: 46, size: 7 })] },
];
