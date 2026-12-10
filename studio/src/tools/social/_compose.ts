/** Layout maths and canvas drawing for the social image composer. Everything here runs on the device. */

export interface Box { x: number; y: number; w: number; h: number }
export interface Preset {
  id: string; platform: string; name: string; w: number; h: number;
  /** Area that stays visible on every device. Defaults to a 5% margin. */
  safe?: Box;
  /** Areas covered by the platform's own interface, such as a profile photo or a timestamp. */
  avoid?: Box[];
  circle?: boolean; note?: string;
}

/*
 * Sizes checked on 2026-12-06 against each platform's own guidance:
 *  - Instagram: feed 1080 wide at 1:1, 4:5 (1080 x 1350) and 3:4 (1080 x 1440, added May 2025); the profile grid
 *    has shown a 3:4 crop since January 2025; stories and reels 1080 x 1920 (Instagram Help Centre, @mosseri).
 *  - LinkedIn: link/post image 1200 x 627, profile background 1584 x 396 (LinkedIn Help "Image specifications").
 *  - X: header 1500 x 500, in-stream 16:9 (help.x.com "Profile images and headers").
 *  - YouTube: thumbnail 1280 x 720 (min width 640, 16:9); banner 2048 x 1152 minimum with a 1235 x 338 safe
 *    area, which is 1546 x 423 on the recommended 2560 x 1440 (YouTube Help "Manage channel branding").
 *  - Facebook: cover shows at 820 x 312 on computers and 640 x 360 on phones (Facebook Help "cover photo
 *    dimensions"); the preset is twice the computer size so it stays sharp, and the safe box is the part phones keep.
 *    Link images 1200 x 630 (Meta sharing guidelines).
 *  - Pinterest: 2:3, 1000 x 1500 (help.pinterest.com "Review Pin specs").
 *  - TikTok: 1080 x 1920 (TikTok Creator Academy / ads specs).
 */
export const PRESETS: Preset[] = [
  { id: 'social-image-maker', platform: 'Any', name: 'Link preview', w: 1200, h: 630, note: 'The size used for link cards on most platforms.' },
  { id: 'instagram-post-image', platform: 'Instagram', name: 'Post, square', w: 1080, h: 1080, safe: { x: 135, y: 54, w: 810, h: 972 }, note: 'The profile grid shows a 3:4 crop, so the left and right edges of a square post are cut there.' },
  { id: 'instagram-portrait', platform: 'Instagram', name: 'Post, portrait 4:5', w: 1080, h: 1350, safe: { x: 34, y: 54, w: 1012, h: 1242 }, note: 'The profile grid shows a 3:4 crop, which trims a little from each side.' },
  { id: 'instagram-portrait-3x4', platform: 'Instagram', name: 'Post, portrait 3:4', w: 1080, h: 1440, note: 'Matches the profile grid exactly, so nothing is cropped there.' },
  { id: 'instagram-story-image', platform: 'Instagram', name: 'Story or Reel', w: 1080, h: 1920, safe: { x: 0, y: 250, w: 1080, h: 1330 }, note: 'The top and bottom are covered by the app controls.' },
  { id: 'linkedin-post-image', platform: 'LinkedIn', name: 'Post', w: 1200, h: 627 },
  { id: 'linkedin-banner-image', platform: 'LinkedIn', name: 'Profile banner', w: 1584, h: 396, avoid: [{ x: 30, y: 230, w: 260, h: 166 }], note: 'The profile photo covers the lower left. Its exact position varies by device.' },
  { id: 'linkedin-company-cover', platform: 'LinkedIn', name: 'Company page cover', w: 1128, h: 191 },
  { id: 'x-post-image', platform: 'X', name: 'Post', w: 1600, h: 900 },
  { id: 'x-header-image', platform: 'X', name: 'Header', w: 1500, h: 500, safe: { x: 0, y: 60, w: 1500, h: 380 }, avoid: [{ x: 40, y: 330, w: 290, h: 170 }], note: 'The top and bottom edges can be cropped, and the profile photo covers the lower left.' },
  { id: 'youtube-thumbnail-image', platform: 'YouTube', name: 'Thumbnail', w: 1280, h: 720, avoid: [{ x: 1070, y: 630, w: 210, h: 90 }], note: 'The video length is shown over the lower right corner. Keep the file under 2 MB.' },
  { id: 'youtube-banner-image', platform: 'YouTube', name: 'Channel banner', w: 2560, h: 1440, safe: { x: 507, y: 508, w: 1546, h: 423 }, note: 'Only the centre strip is shown on every device. TVs show the whole image. Keep the file under 6 MB.' },
  { id: 'profile-picture-maker', platform: 'Any', name: 'Profile picture', w: 800, h: 800, circle: true, note: 'Most platforms crop profile pictures to a circle.' },
  { id: 'facebook-post', platform: 'Facebook', name: 'Post', w: 1200, h: 630 },
  { id: 'facebook-cover', platform: 'Facebook', name: 'Page cover', w: 1640, h: 624, safe: { x: 265, y: 0, w: 1110, h: 624 }, note: 'Shown at 820 × 312 on computers. Phones show a 16:9 slice from the middle, so the sides are cut.' },
  { id: 'pinterest-pin', platform: 'Pinterest', name: 'Pin', w: 1000, h: 1500 },
  { id: 'tiktok-cover', platform: 'TikTok', name: 'Video cover', w: 1080, h: 1920, safe: { x: 0, y: 250, w: 1080, h: 1330 } },
  { id: 'whatsapp-status', platform: 'WhatsApp', name: 'Status', w: 1080, h: 1920, safe: { x: 0, y: 250, w: 1080, h: 1330 } },
];
export const presetLabel = (p: Preset) => `${p.platform === 'Any' ? '' : `${p.platform} · `}${p.name} · ${p.w} × ${p.h}`;
/** The preset an alias slug opens with. Unknown slugs get the general link-preview size. */
/** Search entries that open Compose at a size with a template (social-images.ts aliases). */
export const ENTRY_STARTS: Record<string, { preset: string; template: string }> = {
  'quote-card-maker': { preset: 'instagram-post-image', template: 'quote' },
  'poster-maker': { preset: 'instagram-portrait', template: 'event' },
  'whatsapp-status-image': { preset: 'whatsapp-status', template: 'caption' },
  'reel-cover-image': { preset: 'instagram-story-image', template: 'thumbnail' },
};
export const presetForEntry = (entry?: string): Preset => PRESETS.find((p) => p.id === (entry && ENTRY_STARTS[entry] ? ENTRY_STARTS[entry].preset : entry)) ?? PRESETS[0];
export function safeBox(p: { w: number; h: number; safe?: Box }): Box {
  if (p.safe) return p.safe;
  const m = Math.round(Math.min(p.w, p.h) * 0.05);
  return { x: m, y: m, w: p.w - m * 2, h: p.h - m * 2 };
}

/**
 * Where a source image lands in a frame. "cover" fills the frame and crops, "contain" shows the whole image.
 * posX / posY (0 to 100) choose which part is kept, and zoom (1 = none) enlarges around that point.
 */
export function fitRect(sw: number, sh: number, dw: number, dh: number, mode: 'cover' | 'contain', posX = 50, posY = 50, zoom = 1): Box {
  if (!(sw > 0 && sh > 0)) return { x: 0, y: 0, w: dw, h: dh };
  const k = (mode === 'cover' ? Math.max(dw / sw, dh / sh) : Math.min(dw / sw, dh / sh)) * Math.max(0.01, zoom);
  const w = sw * k, h = sh * k;
  return { x: (dw - w) * (posX / 100) || 0, y: (dh - h) * (posY / 100) || 0, w, h };
}

/** Greedy word wrap. Line breaks in the text are kept; a word wider than the line gets a line to itself. */
export function wrapText(measure: (s: string) => number, text: string, maxWidth: number): string[] {
  const out: string[] = [];
  for (const para of text.replace(/\r\n?/g, '\n').split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { out.push(''); continue; }
    let line = words[0];
    for (const w of words.slice(1)) {
      if (measure(`${line} ${w}`) <= maxWidth) line += ` ${w}`;
      else { out.push(line); line = w; }
    }
    out.push(line);
  }
  while (out.length && !out[out.length - 1]) out.pop();
  return out;
}

/** Start and end of a CSS-style gradient line (0deg points up, clockwise). */
export function gradientLine(w: number, h: number, angle: number) {
  const a = (angle * Math.PI) / 180, dx = Math.sin(a), dy = -Math.cos(a), len = Math.abs(w * dx) + Math.abs(h * dy);
  return { x0: w / 2 - (dx * len) / 2, y0: h / 2 - (dy * len) / 2, x1: w / 2 + (dx * len) / 2, y1: h / 2 + (dy * len) / 2 };
}

export const FONTS: Record<string, { label: string; stack: string }> = {
  sans: { label: 'Sans-serif', stack: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' },
  serif: { label: 'Serif', stack: 'Georgia, Cambria, "Times New Roman", serif' },
  rounded: { label: 'Rounded', stack: 'ui-rounded, "Arial Rounded MT Bold", "Hiragino Maru Gothic ProN", system-ui, sans-serif' },
  condensed: { label: 'Condensed', stack: '"Avenir Next Condensed", "Arial Narrow", "Roboto Condensed", sans-serif' },
  display: { label: 'Heavy display', stack: 'Impact, Haettenschweiler, "Arial Black", sans-serif' },
  mono: { label: 'Monospace', stack: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace' },
  script: { label: 'Script', stack: '"Snell Roundhand", "Brush Script MT", "Segoe Script", cursive' },
};

/* ---------- layers ---------- */

export type ShadowKind = 'none' | 'soft' | 'hard' | 'glow' | 'long';
interface LayerBase {
  id: string;
  /** Centre of the layer, as a percentage of the canvas width and height. */
  x: number; y: number;
  rotate: number; opacity: number; hidden?: boolean;
}
export interface TextLayer extends LayerBase {
  type: 'text'; text: string;
  /** Pixels on a 1080 px canvas; scales with the shorter side of the chosen size. */
  size: number; weight: number; italic: boolean; upper: boolean; font: string;
  color: string; align: 'left' | 'center' | 'right';
  /** Width of the text box as a percentage of the canvas width. Lines wrap inside it. */
  width: number; lineHeight: number;
  /** Extra space between letters, in hundredths of the font size. */
  spacing: number;
  shadow: ShadowKind; shadowColor: string;
  /** Outline thickness as a percentage of the font size. 0 is none. */
  stroke: number; strokeColor: string;
  /** Second fill colour for a top-to-bottom gradient. Empty means a flat fill. */
  color2: string;
  box: boolean; boxColor: string; boxPad: number; boxRadius: number;
}
export type ShapeKind = 'rect' | 'ellipse' | 'triangle' | 'star' | 'heart' | 'arrow' | 'line' | 'burst' | 'bubble';
export interface ShapeLayer extends LayerBase {
  type: 'shape'; shape: ShapeKind;
  /** Size as a percentage of the shorter side of the canvas. */
  w: number; h: number;
  fill: string; stroke: number; strokeColor: string; radius: number;
}
export interface StickerLayer extends LayerBase { type: 'sticker'; emoji: string; /** Percentage of the shorter side. */ size: number }
export type Layer = TextLayer | ShapeLayer | StickerLayer;

export const SHAPES: { value: ShapeKind; label: string }[] = [
  { value: 'rect', label: 'Rectangle' }, { value: 'ellipse', label: 'Ellipse' }, { value: 'triangle', label: 'Triangle' },
  { value: 'star', label: 'Star' }, { value: 'burst', label: 'Burst badge' }, { value: 'heart', label: 'Heart' },
  { value: 'arrow', label: 'Arrow' }, { value: 'bubble', label: 'Speech bubble' }, { value: 'line', label: 'Line' },
];
export const STICKERS = ['🔥', '✨', '🎉', '🚀', '💡', '❤️', '👍', '👉', '⭐', '✅', '❌', '⚡', '📌', '📣', '🎯', '💬', '🏆', '💰', '🆕', '👀', '🙌', '📈', '🎁', '⏰'];

let seq = 0;
export const newId = () => `l${Date.now().toString(36)}${(seq++).toString(36)}`;
export const textLayer = (o: Partial<TextLayer> = {}): TextLayer => ({
  id: newId(), type: 'text', text: 'Your text', x: 50, y: 50, rotate: 0, opacity: 100,
  size: 64, weight: 700, italic: false, upper: false, font: 'sans', color: '#ffffff', align: 'center', width: 84, lineHeight: 1.15, spacing: 0,
  shadow: 'none', shadowColor: '#000000', stroke: 0, strokeColor: '#000000', color2: '', box: false, boxColor: '#000000', boxPad: 30, boxRadius: 20, ...o,
});
export const shapeLayer = (o: Partial<ShapeLayer> = {}): ShapeLayer => ({
  id: newId(), type: 'shape', shape: 'rect', x: 50, y: 50, rotate: 0, opacity: 100, w: 30, h: 30, fill: '#facc15', stroke: 0, strokeColor: '#000000', radius: 0, ...o,
});
export const stickerLayer = (o: Partial<StickerLayer> = {}): StickerLayer => ({ id: newId(), type: 'sticker', emoji: '🔥', x: 50, y: 50, rotate: 0, opacity: 100, size: 18, ...o });

export type LogoPos = 'tl' | 'tc' | 'tr' | 'bl' | 'bc' | 'br';
export interface Design {
  bgType: 'color' | 'gradient' | 'image';
  color: string; from: string; to: string; angle: number;
  fit: 'cover' | 'contain'; posX: number; posY: number; zoom: number; dim: number; blur: number;
  padding: number;
  logoSize: number; logoPos: LogoPos;
  /** Drawn in order, so the last layer is on top. */
  layers: Layer[];
}

const BG = { bgType: 'gradient' as const, color: '#0f172a', from: '#4f46e5', to: '#db2777', angle: 135, fit: 'cover' as const, posX: 50, posY: 50, zoom: 100, dim: 30, blur: 0, padding: 8, logoSize: 14, logoPos: 'tl' as LogoPos };

export interface Template { id: string; name: string; make: () => Design }
/** Starting points. Each call builds fresh layers with their own ids. */
export const TEMPLATES: Template[] = [
  { id: 'headline', name: 'Headline', make: () => ({ ...BG, layers: [
    textLayer({ text: 'Your headline goes here', size: 92, weight: 800, y: 44 }),
    textLayer({ text: 'A short supporting line', size: 40, weight: 400, color: '#e2e8f0', y: 62 }),
  ] }) },
  { id: 'quote', name: 'Quote', make: () => ({ ...BG, bgType: 'color', color: '#fef3c7', layers: [
    textLayer({ text: '“', size: 300, font: 'serif', color: '#f59e0b', y: 22, weight: 700 }),
    textLayer({ text: 'Make it work, make it right, make it fast.', size: 72, font: 'serif', italic: true, weight: 500, color: '#1c1917', y: 50, width: 76 }),
    textLayer({ text: 'KENT BECK', size: 28, weight: 600, color: '#78716c', y: 76, spacing: 20 }),
  ] }) },
  { id: 'announce', name: 'Announcement', make: () => ({ ...BG, bgType: 'color', color: '#0f172a', layers: [
    textLayer({ text: 'NEW', size: 34, weight: 800, color: '#0f172a', box: true, boxColor: '#38bdf8', boxPad: 40, boxRadius: 100, y: 28, spacing: 15, width: 40 }),
    textLayer({ text: 'Dark mode is here', size: 104, weight: 800, y: 50 }),
    textLayer({ text: 'Available today for everyone', size: 38, weight: 400, color: '#94a3b8', y: 70 }),
  ] }) },
  { id: 'sale', name: 'Sale', make: () => ({ ...BG, from: '#dc2626', to: '#f97316', angle: 160, layers: [
    shapeLayer({ shape: 'burst', fill: '#fde047', w: 34, h: 34, x: 80, y: 24, rotate: 12 }),
    textLayer({ text: '-40%', size: 76, weight: 900, color: '#b91c1c', x: 80, y: 24, rotate: 12, width: 30 }),
    textLayer({ text: 'WINTER SALE', size: 130, weight: 900, font: 'display', shadow: 'hard', shadowColor: '#7f1d1d', y: 54 }),
    textLayer({ text: 'This weekend only', size: 44, weight: 500, y: 76 }),
  ] }) },
  { id: 'thumbnail', name: 'Video thumbnail', make: () => ({ ...BG, from: '#111827', to: '#1d4ed8', angle: 110, layers: [
    textLayer({ text: 'I TRIED IT FOR 30 DAYS', size: 150, weight: 900, font: 'display', upper: true, color: '#fde047', stroke: 9, strokeColor: '#000000', shadow: 'hard', align: 'left', x: 46, y: 50, width: 80, lineHeight: 1.02 }),
    stickerLayer({ emoji: '😱', size: 30, x: 84, y: 30, rotate: 10 }),
  ] }) },
  { id: 'caption', name: 'Photo caption', make: () => ({ ...BG, bgType: 'gradient', from: '#334155', to: '#0f172a', angle: 180, dim: 20, layers: [
    textLayer({ text: 'Behind the scenes', size: 70, weight: 800, align: 'left', x: 50, y: 78, box: true, boxColor: '#000000', boxPad: 28, boxRadius: 8 }),
    textLayer({ text: 'A week in our studio', size: 36, weight: 400, align: 'left', x: 50, y: 90, shadow: 'soft' }),
  ] }) },
  { id: 'event', name: 'Event', make: () => ({ ...BG, bgType: 'color', color: '#f8fafc', layers: [
    shapeLayer({ shape: 'rect', fill: '#4f46e5', w: 26, h: 26, radius: 14, x: 22, y: 30 }),
    textLayer({ text: '12', size: 130, weight: 800, x: 22, y: 27, width: 26 }),
    textLayer({ text: 'MARCH', size: 30, weight: 700, x: 22, y: 39, width: 26, spacing: 18 }),
    textLayer({ text: 'Design systems meetup', size: 84, weight: 800, color: '#0f172a', align: 'left', y: 62, width: 84 }),
    textLayer({ text: '18:30 · Online · Free entry', size: 38, weight: 500, color: '#475569', align: 'left', y: 80, width: 84 }),
  ] }) },
  { id: 'neon', name: 'Neon', make: () => ({ ...BG, bgType: 'color', color: '#09090b', layers: [
    textLayer({ text: 'Open late', size: 150, weight: 700, font: 'script', color: '#f0abfc', shadow: 'glow', shadowColor: '#d946ef', y: 46 }),
    textLayer({ text: 'EVERY FRIDAY', size: 40, weight: 600, color: '#67e8f9', shadow: 'glow', shadowColor: '#06b6d4', y: 68, spacing: 30 }),
  ] }) },
  { id: 'initials', name: 'Initials', make: () => ({ ...BG, padding: 6, layers: [textLayer({ text: 'DV', size: 420, weight: 800, width: 96 })] }) },
];
export const makeTemplate = (id: string): Design => (TEMPLATES.find((t) => t.id === id) ?? TEMPLATES[0]).make();
export const defaultDesign = (profile = false): Design => makeTemplate(profile ? 'initials' : 'headline');

/** Accept a design saved by this or the earlier single-title version and fill any gaps. */
export function reviveDesign(saved: any, profile = false): Design {
  const base = defaultDesign(profile);
  if (!saved || typeof saved !== 'object') return base;
  const d: Design = { ...base, ...saved, bgType: saved.bgType === 'image' ? 'gradient' : saved.bgType ?? base.bgType };
  if (!Array.isArray(saved.layers)) {
    // Earlier versions stored one title and one subtitle.
    const layers: Layer[] = [];
    if (typeof saved.title === 'string' && saved.title.trim()) layers.push(textLayer({ text: saved.title, size: saved.titleSize ?? 92, weight: saved.titleWeight ?? 800, color: saved.titleColor ?? '#ffffff', font: saved.font ?? 'sans', align: saved.align ?? 'center', y: 44, shadow: saved.shadow ? 'soft' : 'none' }));
    if (typeof saved.subtitle === 'string' && saved.subtitle.trim()) layers.push(textLayer({ text: saved.subtitle, size: saved.subSize ?? 40, weight: saved.subWeight ?? 400, color: saved.subColor ?? '#e2e8f0', font: saved.font ?? 'sans', align: saved.align ?? 'center', y: 62, shadow: saved.shadow ? 'soft' : 'none' }));
    d.layers = layers.length ? layers : base.layers;
  } else {
    d.layers = saved.layers.filter((l: any) => l && ['text', 'shape', 'sticker'].includes(l.type)).map((l: any) =>
      (l.type === 'text' ? { ...textLayer(), ...l } : l.type === 'shape' ? { ...shapeLayer(), ...l } : { ...stickerLayer(), ...l }) as Layer);
  }
  for (const k of ['title', 'subtitle', 'titleSize', 'subSize', 'titleWeight', 'subWeight', 'titleColor', 'subColor', 'align', 'valign', 'font', 'shadow']) delete (d as any)[k];
  return profile ? { ...d, layers: defaultDesign(true).layers, padding: 6 } : d;
}

/* ---------- layout and hit testing ---------- */

export type Measure = (text: string, font: string) => number;
export const fontOf = (l: Pick<TextLayer, 'italic' | 'weight' | 'font'>, px: number) => `${l.italic ? 'italic ' : ''}${l.weight} ${px}px ${(FONTS[l.font] ?? FONTS.sans).stack}`;

export interface TextLayout { box: Box; lines: string[]; size: number; lineH: number; font: string; textW: number }
/** Where a text layer's box and lines land on a w × h canvas. */
export function layoutText(measure: Measure, l: TextLayer, w: number, h: number): TextLayout {
  const unit = Math.min(w, h) / 1080, size = Math.max(1, l.size * unit), font = fontOf(l, size), track = (l.spacing / 100) * size;
  const m = (s: string) => measure(s, font) + track * Math.max(0, Array.from(s).length - 1);
  const maxW = Math.max(10, (w * l.width) / 100);
  const lines = wrapText(m, l.upper ? l.text.toUpperCase() : l.text, maxW);
  const lineH = size * l.lineHeight, textW = Math.min(maxW, lines.reduce((a, s) => Math.max(a, m(s)), 0));
  const bh = Math.max(lineH, lines.length * lineH);
  return { box: { x: (w * l.x) / 100 - maxW / 2, y: (h * l.y) / 100 - bh / 2, w: maxW, h: bh }, lines, size, lineH, font, textW };
}
/** Unrotated bounding box of any layer, in canvas pixels. */
export function layerBox(measure: Measure, l: Layer, w: number, h: number): Box {
  if (l.type === 'text') {
    const t = layoutText(measure, l, w, h);
    // Select and drag by the visible text, not the whole wrap width.
    const tw = Math.max(t.textW, t.size * 0.6) + (l.box ? (l.boxPad / 100) * t.size * 2 : 0), th = t.box.h + (l.box ? (l.boxPad / 100) * t.size : 0);
    const cx = l.align === 'left' ? t.box.x + t.textW / 2 : l.align === 'right' ? t.box.x + t.box.w - t.textW / 2 : t.box.x + t.box.w / 2;
    return { x: cx - tw / 2, y: t.box.y + t.box.h / 2 - th / 2, w: tw, h: th };
  }
  const m = Math.min(w, h) / 100;
  const bw = l.type === 'shape' ? l.w * m : l.size * m, bh = l.type === 'shape' ? Math.max(l.h * m, l.shape === 'line' ? Math.max(8, l.stroke * m * 0.3) : 0) : l.size * m;
  return { x: (w * l.x) / 100 - bw / 2, y: (h * l.y) / 100 - bh / 2, w: bw, h: bh };
}
/** True when the point is inside the box after the box is rotated about its own centre. */
export function pointInBox(px: number, py: number, b: Box, rotateDeg = 0, slack = 0): boolean {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, a = (-rotateDeg * Math.PI) / 180;
  const dx = px - cx, dy = py - cy, rx = dx * Math.cos(a) - dy * Math.sin(a), ry = dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(rx) <= b.w / 2 + slack && Math.abs(ry) <= b.h / 2 + slack;
}
/** Topmost visible layer under a point, or null. */
export function hitTest(measure: Measure, layers: Layer[], w: number, h: number, px: number, py: number): string | null {
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i];
    if (!l.hidden && pointInBox(px, py, layerBox(measure, l, w, h), l.rotate, Math.min(w, h) * 0.008)) return l.id;
  }
  return null;
}
/** Snap a centre position (in %) to the middle or the margins when it is close. Returns the value and whether it snapped. */
export function snap(v: number, targets: number[], tolerance = 1.2): { v: number; hit: number | null } {
  for (const t of targets) if (Math.abs(v - t) <= tolerance) return { v: t, hit: t };
  return { v, hit: null };
}

/* ---------- undo history ---------- */

export interface History<T> { past: T[]; present: T; future: T[]; key?: string; at?: number }
export const historyOf = <T,>(present: T): History<T> => ({ past: [], present, future: [] });
/**
 * Record a change. Changes that share a key and arrive within `window` ms (a slider being dragged, a layer being
 * moved, typing) collapse into one undo step.
 */
export function commit<T>(h: History<T>, next: T, key?: string, now = Date.now(), window = 700, cap = 100): History<T> {
  if (next === h.present) return h;
  if (key && key === h.key && now - (h.at ?? 0) < window) return { ...h, present: next, future: [], at: now };
  return { past: [...h.past, h.present].slice(-cap), present: next, future: [], key, at: now };
}
export const undo = <T,>(h: History<T>): History<T> => (h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h);
export const redo = <T,>(h: History<T>): History<T> => (h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h);

/* ---------- drawing ---------- */

export type Source = CanvasImageSource & { width: number; height: number };
export interface Assets { bg?: Source | null; logo?: Source | null }
export interface Overlay { guides?: boolean; circle?: boolean; preset?: Preset; selected?: string | null; snapX?: number | null; snapY?: number | null }

/** Position of the logo box for a corner or edge. */
export function logoRect(w: number, h: number, lw: number, lh: number, sizePct: number, pos: LogoPos, padPct: number): Box {
  const width = (w * sizePct) / 100, height = lw > 0 ? (width * lh) / lw : width, pad = (Math.min(w, h) * padPct) / 100;
  const x = pos[1] === 'l' ? pad : pos[1] === 'r' ? w - pad - width : (w - width) / 2;
  const y = pos[0] === 't' ? pad : h - pad - height;
  return { x, y, w: width, h: height };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const k = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath(); ctx.moveTo(x + k, y);
  ctx.arcTo(x + w, y, x + w, y + h, k); ctx.arcTo(x + w, y + h, x, y + h, k); ctx.arcTo(x, y + h, x, y, k); ctx.arcTo(x, y, x + w, y, k);
  ctx.closePath();
}
/** Outline points of a star or burst with `n` tips, in a unit box centred on 0,0. */
export function starPoints(n: number, inner: number): [number, number][] {
  return Array.from({ length: n * 2 }, (_, i) => { const r = i % 2 ? inner / 2 : 0.5, a = (Math.PI * i) / n - Math.PI / 2; return [Math.cos(a) * r, Math.sin(a) * r] as [number, number]; });
}
function shapePath(ctx: CanvasRenderingContext2D, s: ShapeLayer, w: number, h: number) {
  const x = -w / 2, y = -h / 2;
  ctx.beginPath();
  switch (s.shape) {
    case 'ellipse': ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2); break;
    case 'triangle': ctx.moveTo(0, y); ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h); ctx.closePath(); break;
    case 'star': case 'burst': starPoints(s.shape === 'star' ? 5 : 16, s.shape === 'star' ? 0.4 : 0.82).forEach(([px, py], i) => (i ? ctx.lineTo(px * w, py * h) : ctx.moveTo(px * w, py * h))); ctx.closePath(); break;
    case 'heart':
      ctx.moveTo(0, y + h * 0.3);
      ctx.bezierCurveTo(0, y, x, y, x, y + h * 0.3); ctx.bezierCurveTo(x, y + h * 0.6, -w * 0.1, y + h * 0.78, 0, y + h);
      ctx.bezierCurveTo(w * 0.1, y + h * 0.78, x + w, y + h * 0.6, x + w, y + h * 0.3); ctx.bezierCurveTo(x + w, y, 0, y, 0, y + h * 0.3);
      ctx.closePath(); break;
    case 'arrow': {
      const head = Math.min(w * 0.45, h), t = h * 0.22;
      ctx.moveTo(x, -t); ctx.lineTo(x + w - head, -t); ctx.lineTo(x + w - head, y); ctx.lineTo(x + w, 0); ctx.lineTo(x + w - head, y + h); ctx.lineTo(x + w - head, t); ctx.lineTo(x, t); ctx.closePath(); break;
    }
    case 'bubble': {
      const bh = h * 0.78, r = Math.min(w, bh) * 0.22;
      roundRect(ctx, x, y, w, bh, r);
      ctx.moveTo(x + w * 0.2, y + bh - 1); ctx.lineTo(x + w * 0.16, y + h); ctx.lineTo(x + w * 0.4, y + bh - 1); ctx.closePath(); break;
    }
    case 'line': ctx.moveTo(x, 0); ctx.lineTo(x + w, 0); break;
    default: roundRect(ctx, x, y, w, h, (s.radius / 100) * Math.min(w, h));
  }
}

function applyShadow(ctx: CanvasRenderingContext2D, kind: ShadowKind, color: string, size: number) {
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
  if (kind === 'soft') { ctx.shadowColor = `${color}aa`; ctx.shadowBlur = size * 0.22; ctx.shadowOffsetY = size * 0.05; }
  if (kind === 'hard') { ctx.shadowColor = color; ctx.shadowOffsetX = size * 0.05; ctx.shadowOffsetY = size * 0.05; }
  if (kind === 'glow') { ctx.shadowColor = color; ctx.shadowBlur = size * 0.35; }
}

function drawText(ctx: CanvasRenderingContext2D, l: TextLayer, w: number, h: number, measure: Measure) {
  const t = layoutText(measure, l, w, h);
  if (!t.lines.length) return;
  const cx = (w * l.x) / 100, cy = (h * l.y) / 100;
  ctx.translate(cx, cy); ctx.rotate((l.rotate * Math.PI) / 180);
  ctx.font = t.font; ctx.textBaseline = 'middle'; ctx.textAlign = l.align;
  if ('letterSpacing' in ctx) (ctx as any).letterSpacing = `${(l.spacing / 100) * t.size}px`;
  const ax = l.align === 'left' ? -t.box.w / 2 : l.align === 'right' ? t.box.w / 2 : 0, top = -t.box.h / 2;
  if (l.box) {
    const pad = (l.boxPad / 100) * t.size, bx = l.align === 'left' ? ax : l.align === 'right' ? ax - t.textW : -t.textW / 2;
    ctx.fillStyle = l.boxColor;
    roundRect(ctx, bx - pad, top - pad / 2, t.textW + pad * 2, t.box.h + pad, (l.boxRadius / 100) * t.size); ctx.fill();
  }
  let fill: string | CanvasGradient = l.color;
  if (l.color2) { const g = ctx.createLinearGradient(0, top, 0, top + t.box.h); g.addColorStop(0, l.color); g.addColorStop(1, l.color2); fill = g; }
  const each = (fn: (line: string, y: number) => void) => t.lines.forEach((line, i) => fn(line, top + t.lineH * (i + 0.5)));
  if (l.shadow === 'long') {
    // A stack of offset copies gives the flat "long shadow" look.
    ctx.fillStyle = l.shadowColor;
    const steps = Math.max(4, Math.round(t.size * 0.12));
    for (let s = steps; s >= 1; s--) each((line, y) => ctx.fillText(line, ax + s, y + s));
  } else applyShadow(ctx, l.shadow, l.shadowColor, t.size);
  if (l.stroke > 0) {
    ctx.lineJoin = 'round'; ctx.lineWidth = (l.stroke / 100) * t.size * 2; ctx.strokeStyle = l.strokeColor;
    each((line, y) => ctx.strokeText(line, ax, y));
    applyShadow(ctx, 'none', '', 0);
  }
  ctx.fillStyle = fill;
  each((line, y) => ctx.fillText(line, ax, y));
  if ('letterSpacing' in ctx) (ctx as any).letterSpacing = '0px';
}

function drawLayer(ctx: CanvasRenderingContext2D, l: Layer, w: number, h: number, measure: Measure) {
  if (l.hidden) return;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, l.opacity / 100));
  if (l.type === 'text') drawText(ctx, l, w, h, measure);
  else {
    const m = Math.min(w, h) / 100;
    ctx.translate((w * l.x) / 100, (h * l.y) / 100); ctx.rotate((l.rotate * Math.PI) / 180);
    if (l.type === 'sticker') {
      const px = l.size * m;
      ctx.font = `${px * 0.86}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(l.emoji, 0, px * 0.04);
    } else {
      shapePath(ctx, l, l.w * m, l.h * m);
      if (l.shape !== 'line') { ctx.fillStyle = l.fill; ctx.fill(); }
      const sw = (l.shape === 'line' ? Math.max(l.stroke, 4) : l.stroke) * m * 0.1;
      if (sw > 0) { ctx.lineWidth = sw; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.strokeStyle = l.shape === 'line' ? l.fill : l.strokeColor; ctx.stroke(); }
    }
  }
  ctx.restore();
}

export const canvasMeasure = (ctx: CanvasRenderingContext2D): Measure => (s, font) => { if (ctx.font !== font) ctx.font = font; return ctx.measureText(s).width; };

export function render(ctx: CanvasRenderingContext2D, w: number, h: number, d: Design, assets: Assets = {}, overlay: Overlay = {}) {
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = d.color;
  if (d.bgType === 'gradient') {
    const l = gradientLine(w, h, d.angle), g = ctx.createLinearGradient(l.x0, l.y0, l.x1, l.y1);
    g.addColorStop(0, d.from); g.addColorStop(1, d.to); ctx.fillStyle = g;
  }
  ctx.fillRect(0, 0, w, h);
  if (d.bgType === 'image' && assets.bg) {
    const r = fitRect(assets.bg.width, assets.bg.height, w, h, d.fit, d.posX, d.posY, d.zoom / 100);
    ctx.imageSmoothingQuality = 'high';
    if (d.blur > 0 && 'filter' in ctx) ctx.filter = `blur(${(d.blur * Math.min(w, h)) / 1080}px)`;
    ctx.drawImage(assets.bg, r.x, r.y, r.w, r.h);
    if ('filter' in ctx) ctx.filter = 'none';
    if (d.dim > 0) { ctx.fillStyle = `rgba(0,0,0,${d.dim / 100})`; ctx.fillRect(0, 0, w, h); }
  }
  const measure = canvasMeasure(ctx);
  for (const l of d.layers) drawLayer(ctx, l, w, h, measure);
  if (assets.logo) {
    const r = logoRect(w, h, assets.logo.width, assets.logo.height, d.logoSize, d.logoPos, Math.max(3, d.padding * 0.6));
    ctx.drawImage(assets.logo, r.x, r.y, r.w, r.h);
  }
  ctx.restore();
  drawOverlay(ctx, w, h, overlay, d);
}

/** Preview-only guides and the selection outline. Never drawn on exports. */
export function drawOverlay(ctx: CanvasRenderingContext2D, w: number, h: number, o: Overlay, d?: Design) {
  const line = Math.max(2, Math.min(w, h) / 360);
  ctx.save();
  if (o.circle) {
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.arc(w / 2, h / 2, Math.min(w, h) / 2, 0, Math.PI * 2, true); ctx.fill('evenodd');
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = line; ctx.setLineDash([line * 4, line * 3]);
    ctx.beginPath(); ctx.arc(w / 2, h / 2, Math.min(w, h) / 2 - line / 2, 0, Math.PI * 2); ctx.stroke();
  }
  if (o.guides && o.preset) {
    const sx = w / o.preset.w, sy = h / o.preset.h, s = safeBox(o.preset);
    ctx.lineWidth = line; ctx.setLineDash([line * 5, line * 4]);
    ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.strokeRect(s.x * sx, s.y * sy, s.w * sx, s.h * sy);
    ctx.lineDashOffset = line * 4.5; ctx.strokeStyle = 'rgba(56,189,248,0.95)'; ctx.strokeRect(s.x * sx, s.y * sy, s.w * sx, s.h * sy);
    ctx.setLineDash([]); ctx.lineDashOffset = 0;
    for (const a of o.preset.avoid ?? []) {
      ctx.fillStyle = 'rgba(244,63,94,0.35)'; ctx.fillRect(a.x * sx, a.y * sy, a.w * sx, a.h * sy);
      ctx.strokeStyle = 'rgba(244,63,94,0.95)'; ctx.strokeRect(a.x * sx, a.y * sy, a.w * sx, a.h * sy);
    }
  }
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(236,72,153,0.95)'; ctx.lineWidth = line;
  if (o.snapX != null) { ctx.beginPath(); ctx.moveTo((w * o.snapX) / 100, 0); ctx.lineTo((w * o.snapX) / 100, h); ctx.stroke(); }
  if (o.snapY != null) { ctx.beginPath(); ctx.moveTo(0, (h * o.snapY) / 100); ctx.lineTo(w, (h * o.snapY) / 100); ctx.stroke(); }
  const sel = d?.layers.find((l) => l.id === o.selected);
  if (sel && !sel.hidden) {
    const b = layerBox(canvasMeasure(ctx), sel, w, h), g = line * 2;
    ctx.translate(b.x + b.w / 2, b.y + b.h / 2); ctx.rotate((sel.rotate * Math.PI) / 180);
    ctx.lineWidth = line; ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.strokeRect(-b.w / 2 - g, -b.h / 2 - g, b.w + g * 2, b.h + g * 2);
    ctx.setLineDash([line * 3, line * 3]); ctx.strokeStyle = 'rgba(37,99,235,1)'; ctx.strokeRect(-b.w / 2 - g, -b.h / 2 - g, b.w + g * 2, b.h + g * 2);
  }
  ctx.restore();
}

/** Draw one image into a frame for the resizer. */
export function renderResize(ctx: CanvasRenderingContext2D, w: number, h: number, img: Source, o: { fit: 'cover' | 'contain'; posX: number; posY: number; bg: string; transparent?: boolean }) {
  ctx.clearRect(0, 0, w, h);
  if (!(o.transparent && o.fit === 'contain')) { ctx.fillStyle = o.bg; ctx.fillRect(0, 0, w, h); }
  const r = fitRect(img.width, img.height, w, h, o.fit, o.posX, o.posY);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, r.x, r.y, r.w, r.h);
}

export const exportName = (p: { id: string; platform: string; name: string; w: number; h: number }, ext: string, base = '') =>
  `${base ? `${base}-` : ''}${`${p.platform === 'Any' ? '' : `${p.platform}-`}${p.name}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${p.w}x${p.h}.${ext}`;
