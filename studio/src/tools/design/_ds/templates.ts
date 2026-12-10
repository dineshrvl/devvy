/**
 * Design Studio templates: original layouts built only from shapes, gradients, text, picture frames and Tabler
 * icons (MIT). No photos or other outside artwork; every URL-free. Colours come from each template's theme, so
 * "Apply brand" and the theme swatches can recolour a whole design. Loaded only when the gallery opens.
 */
import { formatById } from './formats';
import { TEMPLATE_ICONS } from './templateIcons';
import { fitText } from './render';
import { mkIcon, mkImage, mkLine, mkShape, mkText, uid, type Design, type El, type Fill, type ImageEl, type LineEl, type ShapeEl, type ShapeKind, type TextEl } from './model';

export interface Theme { bg: string; primary: string; secondary: string; accent: string; text: string; muted: string }
export const themeList = (t: Theme) => [t.bg, t.primary, t.secondary, t.accent, t.text, t.muted];

export type TemplateCat =
  | 'Instagram post' | 'Story' | 'Facebook & LinkedIn' | 'YouTube thumbnail' | 'Poster & flyer' | 'Invitation' | 'Certificate'
  | 'Business card' | 'Menu & price list' | 'Banner' | 'Ticket' | 'Logo' | 'Resume & one-pager' | 'Presentation' | 'Quote card'
  | 'Infographic' | 'Worksheet';
export const TEMPLATE_CATS: TemplateCat[] = [
  'Instagram post', 'Story', 'Facebook & LinkedIn', 'YouTube thumbnail', 'Poster & flyer', 'Invitation', 'Certificate', 'Business card',
  'Menu & price list', 'Banner', 'Ticket', 'Logo', 'Resume & one-pager', 'Presentation', 'Quote card', 'Infographic', 'Worksheet',
];

interface C { t: Theme; hf: string; bf: string; W: number; H: number }
interface PageSpec { bg: Fill; els: El[]; dur?: number }
export interface Template {
  id: string; name: string; cat: TemplateCat; format: string; theme: Theme;
  /** Heading font and body font ids (fonts.ts). */
  fonts: [string, string];
  tags?: string[];
  pages: (c: C) => PageSpec[];
}

/* ---------- palettes ---------- */
const P = {
  sunset: { bg: '#fff7ed', primary: '#ea580c', secondary: '#7c2d12', accent: '#fbbf24', text: '#1c1917', muted: '#78716c' },
  ocean: { bg: '#f0f9ff', primary: '#0369a1', secondary: '#0c4a6e', accent: '#38bdf8', text: '#0f172a', muted: '#64748b' },
  forest: { bg: '#f0fdf4', primary: '#15803d', secondary: '#14532d', accent: '#a3e635', text: '#052e16', muted: '#4b5563' },
  royal: { bg: '#faf5ff', primary: '#7c3aed', secondary: '#3b0764', accent: '#f472b6', text: '#1e1b4b', muted: '#6b7280' },
  mono: { bg: '#ffffff', primary: '#111827', secondary: '#374151', accent: '#f59e0b', text: '#111827', muted: '#6b7280' },
  rose: { bg: '#fff1f2', primary: '#e11d48', secondary: '#881337', accent: '#fda4af', text: '#1f2937', muted: '#9f1239' },
  gold: { bg: '#fffbeb', primary: '#b45309', secondary: '#1f2937', accent: '#d4a017', text: '#1f2937', muted: '#78716c' },
  night: { bg: '#0f172a', primary: '#6366f1', secondary: '#1e293b', accent: '#22d3ee', text: '#f8fafc', muted: '#94a3b8' },
  mint: { bg: '#ecfeff', primary: '#0d9488', secondary: '#134e4a', accent: '#fb7185', text: '#042f2e', muted: '#5f7d7b' },
  candy: { bg: '#fdf4ff', primary: '#db2777', secondary: '#7e22ce', accent: '#facc15', text: '#2e1065', muted: '#6b21a8' },
  coffee: { bg: '#f5efe6', primary: '#6f4e37', secondary: '#3e2723', accent: '#c8a27a', text: '#2b1d14', muted: '#8d6e63' },
  school: { bg: '#ffffff', primary: '#2563eb', secondary: '#1e3a8a', accent: '#f97316', text: '#111827', muted: '#6b7280' },
  punch: { bg: '#111111', primary: '#ef4444', secondary: '#fde047', accent: '#ffffff', text: '#ffffff', muted: '#a3a3a3' },
} satisfies Record<string, Theme>;
export const PALETTES: Record<string, Theme> = P;

/* ---------- builders ---------- */
const T = (c: C, text: string, x: number, y: number, w: number, size: number, o: Partial<TextEl> = {}) =>
  mkText(text, x, y, w, size, { font: c.bf, color: c.t.text, ...o });
const H = (c: C, text: string, x: number, y: number, w: number, size: number, o: Partial<TextEl> = {}) =>
  T(c, text, x, y, w, size, { font: c.hf, weight: 700, lineHeight: 1.1, ...o });
const S = (kind: ShapeKind, x: number, y: number, w: number, h: number, fill: Fill, o: Partial<ShapeEl> = {}) => mkShape(kind, x, y, w, h, fill, o);
const BG = (c: C, fill: Fill) => mkShape('rect', 0, 0, c.W, c.H, fill, { role: 'background', name: 'Background art' });
const I = (name: string, x: number, y: number, s: number, color: string, o: Partial<El> = {}) => mkIcon(name, [], x, y, s, color, o as never);
const F = (x: number, y: number, w: number, h: number, mask: ShapeKind = 'rect', o: Partial<ImageEl> = {}) => mkImage(x, y, w, h, { mask, name: 'Picture frame', ...o });
const L = (x: number, y: number, w: number, color: string, width = 3, o: Partial<LineEl> = {}) => mkLine(x, y, w, color, width, o);
const grad = (a: string, b: string, angle = 135): Fill => ({ type: 'linear', angle, stops: [{ offset: 0, color: a }, { offset: 1, color: b }] });
const C_ = 'center' as const, R_ = 'right' as const;
const group = (els: El[]): El[] => { const g = uid('g'); return els.map((e) => ({ ...e, group: g })); };

/* ---------- the templates ---------- */
export const TEMPLATES: Template[] = [
  // ----- Instagram post (1080 × 1080) -----
  { id: 'ig-sale', name: 'Big sale', cat: 'Instagram post', format: 'instagram-post-image', theme: P.sunset, fonts: ['anton', 'montserrat'], tags: ['sale', 'discount', 'shop'],
    pages: (c) => [{ bg: c.t.bg, els: [
      S('blob', 560, -160, 700, 700, c.t.accent, { opacity: 0.55 }), S('blob', -220, 640, 620, 620, c.t.primary, { opacity: 0.18, rot: 40 }),
      T(c, 'LIMITED TIME', 90, 150, 600, 36, { weight: 700, letterSpacing: 0.25, color: c.t.primary }),
      H(c, 'SUMMER\nSALE', 90, 210, 800, 210, { color: c.t.secondary, lineHeight: 0.95 }),
      S('burst', 690, 560, 300, 300, c.t.primary), T(c, 'UP TO\n50%\nOFF', 690, 620, 300, 52, { align: C_, weight: 700, color: '#ffffff', lineHeight: 1, font: 'anton' }),
      T(c, 'In store and online this weekend only.', 90, 690, 520, 38, { color: c.t.text, lineHeight: 1.3 }),
      S('rect', 90, 860, 360, 96, c.t.secondary, { radius: 48 }), T(c, 'SHOP NOW', 90, 886, 360, 38, { align: C_, weight: 700, color: '#ffffff', letterSpacing: 0.12 }),
      T(c, 'yourshop.com', 640, 900, 350, 30, { align: R_, color: c.t.muted }),
    ] }] },
  { id: 'ig-announce', name: 'New product launch', cat: 'Instagram post', format: 'instagram-post-image', theme: P.night, fonts: ['outfit', 'inter'], tags: ['launch', 'product', 'new'],
    pages: (c) => [{ bg: grad(c.t.bg, '#312e81', 160), els: [
      S('ellipse', 300, 220, 480, 480, grad(c.t.primary, c.t.accent, 135), { opacity: 0.9, shadow: { x: 0, y: 30, blur: 80, color: 'rgba(99,102,241,0.6)' } }),
      F(340, 260, 400, 400, 'ellipse'),
      S('rect', 390, 90, 300, 64, 'rgba(255,255,255,0.12)', { radius: 32 }), T(c, 'JUST LAUNCHED', 390, 108, 300, 26, { align: C_, weight: 700, letterSpacing: 0.2, color: c.t.accent }),
      H(c, 'Meet the new Product', 90, 760, 900, 86, { align: C_, color: '#ffffff' }),
      T(c, 'Lighter, faster and made to last. Available from Friday.', 140, 870, 800, 34, { align: C_, color: c.t.muted, lineHeight: 1.35 }),
    ] }] },
  { id: 'ig-tips', name: 'Five tips list', cat: 'Instagram post', format: 'instagram-post-image', theme: P.mint, fonts: ['poppins', 'inter'], tags: ['tips', 'list', 'education'],
    pages: (c) => [{ bg: c.t.bg, els: [
      S('rect', 0, 0, 1080, 260, c.t.primary, { role: 'background' }),
      H(c, '5 tips for better sleep', 80, 80, 920, 72, { color: '#ffffff' }),
      ...[0, 1, 2, 3, 4].flatMap((i) => [
        S('ellipse', 80, 320 + i * 140, 90, 90, c.t.accent), T(c, String(i + 1), 80, 340 + i * 140, 90, 44, { align: C_, weight: 700, color: '#ffffff', font: c.hf }),
        T(c, ['Keep the same bedtime every day', 'No screens for an hour before bed', 'Keep your room cool and dark', 'Skip caffeine after lunch', 'Get morning daylight'][i], 200, 342 + i * 140, 800, 40, { weight: 700, color: c.t.secondary }),
      ]),
      T(c, '@yourhandle', 80, 1000, 920, 28, { align: R_, color: c.t.muted }),
    ] }] },
  { id: 'ig-event', name: 'Event announcement', cat: 'Instagram post', format: 'instagram-post-image', theme: P.royal, fonts: ['playfair-display', 'dm-sans'], tags: ['event', 'workshop'],
    pages: (c) => [{ bg: c.t.bg, els: [
      S('arch', 600, 120, 400, 640, c.t.primary), F(630, 150, 340, 610, 'arch'),
      T(c, 'YOU ARE INVITED', 80, 150, 480, 28, { weight: 700, letterSpacing: 0.3, color: c.t.primary }),
      H(c, 'Spring Art Workshop', 80, 210, 480, 92, { color: c.t.secondary }),
      L(80, 520, 120, c.t.accent, 6),
      I('calendar', 80, 580, 44, c.t.primary), T(c, 'Saturday, 12 April', 140, 584, 420, 34, { weight: 700 }),
      I('clock', 80, 650, 44, c.t.primary), T(c, '10:00 – 16:00', 140, 654, 420, 34),
      I('map-pin', 80, 720, 44, c.t.primary), T(c, 'Community Hall, Main Street', 140, 724, 420, 34),
      T(c, 'Free entry · Materials provided', 80, 900, 920, 30, { color: c.t.muted }),
    ] }] },
  { id: 'ig-testimonial', name: 'Customer review', cat: 'Instagram post', format: 'instagram-post-image', theme: P.gold, fonts: ['dm-serif-display', 'lato'], tags: ['review', 'testimonial'],
    pages: (c) => [{ bg: c.t.bg, els: [
      S('rect', 60, 60, 960, 960, '#ffffff', { radius: 40, shadow: { x: 0, y: 20, blur: 60, color: 'rgba(0,0,0,0.12)' } }),
      ...[0, 1, 2, 3, 4].map((i) => I('star', 330 + i * 90, 160, 64, c.t.accent, { fill: true } as never)),
      T(c, '“The best service in town. Fast, friendly and the result was perfect. I will be back!”', 140, 300, 800, 56, { font: c.hf, align: C_, lineHeight: 1.3, color: c.t.secondary }),
      F(480, 720, 120, 120, 'ellipse'),
      T(c, 'Alex Morgan', 240, 860, 600, 36, { align: C_, weight: 700 }), T(c, 'Happy customer', 240, 910, 600, 28, { align: C_, color: c.t.muted }),
    ] }] },
  // ----- Stories (1080 × 1920) -----
  { id: 'story-promo', name: 'Promo story', cat: 'Story', format: 'instagram-story-image', theme: P.candy, fonts: ['bebas-neue', 'poppins'], tags: ['promo', 'sale', 'story'],
    pages: (c) => [{ bg: grad(c.t.primary, c.t.secondary, 160), els: [
      S('ring', -200, 1300, 700, 700, 'rgba(255,255,255,0.12)'), S('ellipse', 760, 180, 420, 420, 'rgba(255,255,255,0.10)'),
      T(c, 'NEW COLLECTION', 90, 360, 900, 44, { weight: 700, letterSpacing: 0.3, color: c.t.accent }),
      H(c, 'FRESH\nDROP', 90, 430, 900, 300, { color: '#ffffff', lineHeight: 0.9, weight: 400 }),
      F(90, 1060, 900, 520, 'rect', { radius: 40 }),
      S('rect', 290, 1640, 500, 110, '#ffffff', { radius: 55 }), T(c, 'Swipe up', 290, 1672, 500, 44, { align: C_, weight: 700, color: c.t.primary }),
    ] }] },
  { id: 'story-question', name: 'Ask me anything', cat: 'Story', format: 'instagram-story-image', theme: P.ocean, fonts: ['fredoka', 'nunito'], tags: ['question', 'poll', 'q&a'],
    pages: (c) => [{ bg: c.t.bg, els: [
      S('wave', 0, 1400, 1080, 520, c.t.accent, { opacity: 0.5, role: 'background' }), S('wave', 0, 1500, 1080, 420, c.t.primary, { role: 'background', flipX: true }),
      I('message-circle', 440, 380, 200, c.t.primary),
      H(c, 'Ask me\nanything', 90, 640, 900, 140, { align: C_, color: c.t.secondary }),
      S('rect', 140, 1000, 800, 200, '#ffffff', { radius: 36, shadow: { x: 0, y: 12, blur: 40, color: 'rgba(3,105,161,0.25)' } }),
      T(c, 'Type your question here', 180, 1080, 720, 40, { align: C_, color: c.t.muted }),
    ] }] },
  { id: 'story-event', name: 'Countdown story', cat: 'Story', format: 'instagram-story-image', theme: P.night, fonts: ['oswald', 'inter'], tags: ['countdown', 'event', 'launch'],
    pages: (c) => [{ bg: c.t.bg, els: [
      S('rect', 0, 0, 1080, 1920, grad('#1e1b4b', c.t.bg, 180), { role: 'background' }),
      T(c, 'GOING LIVE IN', 90, 560, 900, 48, { align: C_, letterSpacing: 0.3, color: c.t.accent, weight: 700 }),
      ...[0, 1, 2].flatMap((i) => [
        S('rect', 90 + i * 310, 680, 280, 300, c.t.secondary, { radius: 24, stroke: { color: c.t.primary, width: 3 } }),
        H(c, ['02', '14', '37'][i], 90 + i * 310, 720, 280, 150, { align: C_, color: '#ffffff', weight: 700 }),
        T(c, ['DAYS', 'HOURS', 'MINUTES'][i], 90 + i * 310, 900, 280, 32, { align: C_, color: c.t.muted, letterSpacing: 0.2 }),
      ]),
      H(c, 'Live Q&A with the team', 90, 1120, 900, 72, { align: C_, color: '#ffffff' }),
      T(c, 'Turn on notifications', 90, 1240, 900, 36, { align: C_, color: c.t.muted }),
    ] }] },
  // ----- Facebook & LinkedIn (1200 × 630 / 1200 × 627) -----
  { id: 'fb-hiring', name: "We're hiring", cat: 'Facebook & LinkedIn', format: 'linkedin-post-image', theme: P.ocean, fonts: ['montserrat', 'inter'], tags: ['hiring', 'job', 'career'],
    pages: (c) => [{ bg: c.t.bg, els: [
      S('rect', 760, 0, 440, 627, c.t.primary, { role: 'background' }), S('ellipse', 830, 140, 300, 300, 'rgba(255,255,255,0.15)'),
      I('briefcase', 905, 215, 150, '#ffffff'),
      T(c, 'JOIN OUR TEAM', 70, 120, 640, 26, { weight: 700, letterSpacing: 0.25, color: c.t.primary }),
      H(c, "We're hiring", 70, 160, 640, 92, { color: c.t.secondary }),
      T(c, 'Senior Designer · Full time · Remote', 70, 290, 640, 32, { weight: 700 }),
      T(c, 'Help us build tools people love. Apply by 30 June.', 70, 345, 640, 28, { color: c.t.muted, lineHeight: 1.4 }),
      S('rect', 70, 470, 260, 70, c.t.secondary, { radius: 12 }), T(c, 'Apply now', 70, 489, 260, 30, { align: C_, weight: 700, color: '#ffffff' }),
    ] }] },
  { id: 'li-webinar', name: 'Webinar invite', cat: 'Facebook & LinkedIn', format: 'linkedin-post-image', theme: P.royal, fonts: ['dm-sans', 'dm-sans'], tags: ['webinar', 'talk', 'online'],
    pages: (c) => [{ bg: grad(c.t.secondary, c.t.primary, 120), els: [
      S('ring', 900, -120, 420, 420, 'rgba(255,255,255,0.12)'),
      S('rect', 70, 80, 180, 50, c.t.accent, { radius: 25 }), T(c, 'FREE WEBINAR', 70, 92, 180, 20, { align: C_, weight: 700, color: c.t.secondary, letterSpacing: 0.1 }),
      H(c, 'Grow your small business online', 70, 170, 700, 64, { color: '#ffffff' }),
      T(c, 'Thursday 18 September · 18:00', 70, 350, 700, 30, { color: '#ffffff', weight: 700 }),
      T(c, 'Hosted by Sam Lee, marketing lead', 70, 400, 700, 26, { color: '#e9d5ff' }),
      F(840, 160, 300, 300, 'ellipse', { stroke: { color: '#ffffff', width: 6 } }),
      T(c, 'Register: yoursite.com/webinar', 70, 520, 700, 24, { color: '#e9d5ff' }),
    ] }] },
  { id: 'li-stat', name: 'Big number', cat: 'Facebook & LinkedIn', format: 'facebook-post', theme: P.forest, fonts: ['archivo-black', 'inter'], tags: ['stat', 'milestone', 'number'],
    pages: (c) => [{ bg: c.t.bg, els: [
      S('rect', 0, 560, 1200, 70, c.t.primary, { role: 'background' }),
      H(c, '10,000', 70, 90, 1060, 220, { color: c.t.primary, align: C_, weight: 400 }),
      T(c, 'customers served this year. Thank you!', 70, 360, 1060, 44, { align: C_, weight: 700, color: c.t.secondary }),
      I('heart', 570, 450, 60, c.t.primary, { fill: true } as never),
      T(c, 'Your Company', 70, 580, 1060, 26, { align: C_, color: '#ffffff', weight: 700 }),
    ] }] },
  // ----- YouTube thumbnails (1280 × 720) -----
  { id: 'yt-howto', name: 'How-to thumbnail', cat: 'YouTube thumbnail', format: 'youtube-thumbnail-image', theme: P.punch, fonts: ['anton', 'inter'], tags: ['youtube', 'tutorial'],
    pages: (c) => [{ bg: c.t.bg, els: [
      S('rect', 0, 0, 1280, 720, grad('#111111', '#3f0d0d', 120), { role: 'background' }),
      F(700, 0, 580, 720, 'parallelogram'),
      H(c, 'HOW TO\nEDIT\nFASTER', 60, 80, 700, 170, { weight: 400, color: '#ffffff', lineHeight: 0.92, outline: { color: '#000000', width: 6 } }),
      S('rect', 60, 600, 380, 76, c.t.secondary, { radius: 8, rot: -3 }), T(c, 'IN 5 MINUTES', 60, 614, 380, 44, { align: C_, font: 'anton', color: '#111111', rot: -3 }),
      I('arrow-big-right', 560, 470, 140, c.t.primary, { fill: true } as never),
    ] }] },
  { id: 'yt-vs', name: 'Versus thumbnail', cat: 'YouTube thumbnail', format: 'youtube-thumbnail-image', theme: P.punch, fonts: ['bebas-neue', 'inter'], tags: ['comparison', 'versus', 'review'],
    pages: (c) => [{ bg: c.t.bg, els: [
      S('rect', 0, 0, 640, 720, '#1d4ed8', { role: 'background' }), S('rect', 640, 0, 640, 720, c.t.primary, { role: 'background' }),
      F(80, 140, 480, 400, 'rect', { radius: 24 }), F(720, 140, 480, 400, 'rect', { radius: 24 }),
      S('ellipse', 540, 260, 200, 200, c.t.secondary, { shadow: { x: 0, y: 10, blur: 30, color: 'rgba(0,0,0,0.5)' } }), H(c, 'VS', 540, 300, 200, 120, { align: C_, color: '#111111', weight: 400 }),
      H(c, 'OLD', 80, 570, 480, 120, { align: C_, color: '#ffffff', weight: 400 }), H(c, 'NEW', 720, 570, 480, 120, { align: C_, color: '#ffffff', weight: 400 }),
    ] }] },
  { id: 'yt-bold', name: 'Bold reaction thumbnail', cat: 'YouTube thumbnail', format: 'youtube-thumbnail-image', theme: P.sunset, fonts: ['archivo-black', 'inter'], tags: ['reaction', 'vlog'],
    pages: (c) => [{ bg: grad(c.t.accent, c.t.primary, 135), els: [
      S('burst', -120, -120, 600, 600, 'rgba(255,255,255,0.25)'),
      F(720, 60, 520, 660, 'blob'),
      H(c, 'I TRIED IT\nFOR 30 DAYS', 60, 200, 700, 96, { color: '#ffffff', weight: 400, outline: { color: c.t.secondary, width: 5 }, lineHeight: 1 }),
      T(c, 'Here is what happened', 60, 460, 640, 44, { weight: 700, color: c.t.secondary, highlight: '#ffffff' }),
    ] }] },
  // ----- Posters and flyers (A4 794 × 1123, Letter 816 × 1056, A5) -----
  { id: 'poster-event', name: 'Event poster', cat: 'Poster & flyer', format: 'a4', theme: P.royal, fonts: ['abril-fatface', 'dm-sans'], tags: ['event', 'poster', 'concert'],
    pages: (c) => [{ bg: c.t.secondary, els: [
      S('ellipse', 120, 140, 560, 560, grad(c.t.primary, c.t.accent, 160)), S('ring', 70, 90, 660, 660, 'rgba(255,255,255,0.10)'),
      T(c, 'THE CITY SOUND FESTIVAL', 60, 790, 674, 26, { align: C_, letterSpacing: 0.3, weight: 700, color: c.t.accent }),
      H(c, 'Live Music Night', 60, 830, 674, 72, { align: C_, color: '#ffffff', weight: 400 }),
      L(317, 935, 160, c.t.accent, 4),
      T(c, 'FRIDAY 20 JUNE · 19:00 · CENTRAL PARK STAGE', 60, 960, 674, 20, { align: C_, color: '#ffffff', letterSpacing: 0.12, weight: 700 }),
      T(c, 'Tickets at yourvenue.com', 60, 1030, 674, 20, { align: C_, color: '#d8b4fe' }),
    ] }] },
  { id: 'flyer-business', name: 'Business flyer', cat: 'Poster & flyer', format: 'a4', theme: P.ocean, fonts: ['montserrat', 'open-sans'], tags: ['flyer', 'services', 'company'],
    pages: (c) => [{ bg: '#ffffff', els: [
      S('rect', 0, 0, 794, 470, c.t.secondary, { role: 'background' }), F(0, 0, 794, 470, 'rect', { opacity: 0.85 }),
      S('wave', 0, 380, 794, 140, '#ffffff', { role: 'background' }),
      H(c, 'Clean Home Services', 60, 540, 674, 54, { color: c.t.secondary }),
      T(c, 'Reliable, insured cleaners for homes and offices. Weekly, monthly or one-off visits.', 60, 615, 674, 20, { color: c.t.muted, lineHeight: 1.5 }),
      ...['Deep cleaning', 'Office cleaning', 'Move-out cleaning', 'Window washing'].flatMap((s, i) => [
        I('circle-check', 60 + (i % 2) * 340, 720 + Math.floor(i / 2) * 60, 32, c.t.primary), T(c, s, 104 + (i % 2) * 340, 724 + Math.floor(i / 2) * 60, 280, 22, { weight: 700 }),
      ]),
      S('rect', 0, 960, 794, 163, c.t.primary, { role: 'background' }),
      T(c, 'Call 555 0123 for a free quote', 60, 1000, 674, 30, { color: '#ffffff', weight: 700, align: C_, font: c.hf }),
      T(c, 'www.yourcompany.com', 60, 1050, 674, 20, { color: '#e0f2fe', align: C_ }),
    ] }] },
  { id: 'poster-workshop', name: 'Workshop poster', cat: 'Poster & flyer', format: 'letter', theme: P.forest, fonts: ['work-sans', 'work-sans'], tags: ['workshop', 'class', 'community'],
    pages: (c) => [{ bg: c.t.bg, els: [
      S('rect', 60, 60, 696, 936, 'none', { stroke: { color: c.t.primary, width: 3 } }),
      I('plant-2', 348, 130, 120, c.t.primary),
      T(c, 'COMMUNITY GARDEN', 100, 290, 616, 24, { align: C_, letterSpacing: 0.3, weight: 700, color: c.t.primary }),
      H(c, 'Grow Your Own Vegetables', 100, 340, 616, 68, { align: C_, color: c.t.secondary }),
      T(c, 'A hands-on beginner workshop: soil, seeds, watering and harvest. Bring gloves!', 140, 540, 536, 22, { align: C_, lineHeight: 1.5, color: c.t.muted }),
      S('rect', 208, 680, 400, 150, '#ffffff', { radius: 16 }),
      T(c, 'Sunday 4 May\n9:00 – 12:00\nGreen Lane Allotments', 208, 700, 400, 24, { align: C_, lineHeight: 1.45, weight: 700, color: c.t.secondary }),
      T(c, 'Free · Sign up at the library desk', 100, 900, 616, 20, { align: C_, color: c.t.muted }),
    ] }] },
  { id: 'flyer-yard-sale', name: 'Yard sale flyer', cat: 'Poster & flyer', format: 'a5', theme: P.sunset, fonts: ['amatic-sc', 'nunito'], tags: ['garage sale', 'yard sale', 'local'],
    pages: (c) => [{ bg: c.t.accent, els: [
      S('rect', 30, 30, 499, 734, c.t.bg, { radius: 20 }),
      H(c, 'YARD SALE', 50, 70, 459, 110, { align: C_, color: c.t.primary }),
      I('tag', 230, 210, 100, c.t.secondary),
      T(c, 'Furniture · Books · Toys · Kitchen · Plants', 60, 340, 439, 22, { align: C_, weight: 700, lineHeight: 1.5 }),
      L(160, 430, 240, c.t.primary, 3, { stroke: { color: c.t.primary, width: 3, dash: 2 } }),
      H(c, 'Saturday 8 – 2', 50, 460, 459, 62, { align: C_, color: c.t.secondary }),
      T(c, '14 Oak Street', 50, 560, 459, 30, { align: C_, weight: 700 }),
      T(c, 'Everything must go!', 50, 680, 459, 22, { align: C_, color: c.t.muted }),
    ] }] },
  // ----- Invitations (5 × 7 in, 480 × 672) -----
  { id: 'invite-birthday', name: 'Birthday party', cat: 'Invitation', format: 'invitation', theme: P.candy, fonts: ['pacifico', 'nunito'], tags: ['birthday', 'party', 'kids'],
    pages: (c) => [{ bg: c.t.bg, els: [
      S('ellipse', -60, -60, 200, 200, c.t.accent, { opacity: 0.8 }), S('ellipse', 380, 560, 180, 180, c.t.primary, { opacity: 0.25 }),
      I('balloon', 360, 40, 80, c.t.primary), I('confetti', 40, 560, 60, c.t.secondary),
      T(c, "YOU'RE INVITED TO", 40, 140, 400, 16, { align: C_, letterSpacing: 0.3, weight: 700, color: c.t.secondary }),
      H(c, "Mia's 7th Birthday", 40, 180, 400, 50, { align: C_, color: c.t.primary, weight: 400, lineHeight: 1.3 }),
      L(190, 330, 100, c.t.accent, 4),
      T(c, 'Saturday, 14 June\n2:00 – 5:00 pm', 40, 360, 400, 20, { align: C_, weight: 700, lineHeight: 1.5 }),
      T(c, '22 Maple Avenue', 40, 440, 400, 18, { align: C_ }),
      T(c, 'RSVP to Anna · 555 0199', 40, 500, 400, 15, { align: C_, color: c.t.muted }),
    ] }] },
  { id: 'invite-wedding', name: 'Wedding invitation', cat: 'Invitation', format: 'invitation', theme: P.gold, fonts: ['great-vibes', 'eb-garamond'], tags: ['wedding', 'marriage', 'elegant'],
    pages: (c) => [{ bg: '#fffdf7', els: [
      S('rect', 24, 24, 432, 624, 'none', { stroke: { color: c.t.accent, width: 1.5 } }), S('rect', 34, 34, 412, 604, 'none', { stroke: { color: c.t.accent, width: 0.75 } }),
      I('leaf', 215, 70, 50, c.t.accent),
      T(c, 'TOGETHER WITH THEIR FAMILIES', 60, 150, 360, 12, { align: C_, letterSpacing: 0.3, color: c.t.muted }),
      H(c, 'Emma & James', 40, 190, 400, 64, { align: C_, color: c.t.secondary, weight: 400 }),
      T(c, 'request the pleasure of your company\nat the celebration of their marriage', 60, 300, 360, 16, { align: C_, lineHeight: 1.5, italic: true }),
      L(190, 380, 100, c.t.accent, 1.5),
      T(c, 'SATURDAY, THE TWENTIETH OF SEPTEMBER\nAT FOUR O\'CLOCK', 50, 405, 380, 13, { align: C_, letterSpacing: 0.15, lineHeight: 1.7, weight: 700 }),
      T(c, 'Rosewood Gardens, Hill Road', 50, 480, 380, 16, { align: C_ }),
      T(c, 'Dinner and dancing to follow', 50, 560, 380, 14, { align: C_, italic: true, color: c.t.muted }),
    ] }] },
  { id: 'invite-dinner', name: 'Dinner party', cat: 'Invitation', format: 'a5', theme: P.night, fonts: ['playfair-display', 'lato'], tags: ['dinner', 'party', 'evening'],
    pages: (c) => [{ bg: c.t.bg, els: [
      S('arch', 130, 90, 300, 380, grad(c.t.primary, c.t.accent, 180), { opacity: 0.85 }), I('glass-full', 230, 220, 100, '#ffffff'),
      T(c, 'PLEASE JOIN US FOR', 40, 510, 479, 14, { align: C_, letterSpacing: 0.3, color: c.t.accent, weight: 700 }),
      H(c, 'A Dinner Party', 40, 540, 479, 50, { align: C_, color: '#ffffff' }),
      T(c, 'Friday 5 December · 7:30 pm\nThe Loft, 9 River Street', 40, 630, 479, 16, { align: C_, lineHeight: 1.6, color: c.t.muted }),
      T(c, 'Dress code: cocktail', 40, 720, 479, 14, { align: C_, italic: true, color: c.t.muted }),
    ] }] },
  // ----- Certificates (A4 landscape 1123 × 794) -----
  { id: 'cert-achievement', name: 'Certificate of achievement', cat: 'Certificate', format: 'a4-landscape', theme: P.gold, fonts: ['playfair-display', 'lora'], tags: ['certificate', 'award', 'diploma'],
    pages: (c) => [{ bg: '#fffdf7', els: [
      S('rect', 30, 30, 1063, 734, 'none', { stroke: { color: c.t.accent, width: 10 } }), S('rect', 52, 52, 1019, 690, 'none', { stroke: { color: c.t.accent, width: 2 } }),
      S('burst', 930, 560, 140, 140, c.t.accent), I('award', 970, 600, 60, '#ffffff'),
      T(c, 'CERTIFICATE', 100, 120, 923, 22, { align: C_, letterSpacing: 0.5, color: c.t.primary, weight: 700 }),
      H(c, 'of Achievement', 100, 160, 923, 64, { align: C_, color: c.t.secondary }),
      T(c, 'THIS CERTIFICATE IS PRESENTED TO', 100, 300, 923, 16, { align: C_, letterSpacing: 0.25, color: c.t.muted }),
      { ...T(c, 'Recipient Name', 100, 340, 923, 60, { align: C_, font: 'great-vibes', color: c.t.secondary }), bind: 'Name', name: 'Recipient name' },
      L(312, 440, 500, c.t.accent, 2),
      T(c, 'for outstanding performance and dedication throughout the year.', 200, 470, 723, 20, { align: C_, lineHeight: 1.5 }),
      L(160, 640, 260, c.t.text, 1.5), T(c, 'Date', 160, 655, 260, 16, { align: C_, color: c.t.muted }),
      L(500, 640, 260, c.t.text, 1.5), T(c, 'Signature', 500, 655, 260, 16, { align: C_, color: c.t.muted }),
    ] }] },
  { id: 'cert-completion', name: 'Course completion', cat: 'Certificate', format: 'a4-landscape', theme: P.ocean, fonts: ['montserrat', 'open-sans'], tags: ['course', 'training', 'certificate'],
    pages: (c) => [{ bg: '#ffffff', els: [
      S('rect', 0, 0, 280, 794, grad(c.t.secondary, c.t.primary, 180), { role: 'background' }),
      I('school', 80, 90, 120, '#ffffff'),
      T(c, 'Your Academy', 40, 240, 200, 22, { align: C_, color: '#ffffff', weight: 700 }),
      T(c, 'CERTIFICATE OF COMPLETION', 340, 110, 720, 26, { letterSpacing: 0.25, weight: 700, color: c.t.primary }),
      T(c, 'This certifies that', 340, 200, 720, 20, { color: c.t.muted }),
      { ...H(c, 'Recipient Name', 340, 240, 720, 64, { color: c.t.secondary }), bind: 'Name', name: 'Recipient name' },
      T(c, 'has successfully completed the course', 340, 350, 720, 20, { color: c.t.muted }),
      { ...T(c, 'Introduction to Digital Marketing', 340, 390, 720, 32, { weight: 700 }), bind: 'Course', name: 'Course' },
      T(c, '12 hours · Completed 15 March', 340, 450, 720, 18, { color: c.t.muted }),
      L(340, 650, 260, c.t.text, 1.5), T(c, 'Instructor', 340, 665, 260, 16, { color: c.t.muted }),
      L(700, 650, 260, c.t.text, 1.5), T(c, 'Director', 700, 665, 260, 16, { color: c.t.muted }),
    ] }] },
  { id: 'cert-appreciation', name: 'Certificate of appreciation', cat: 'Certificate', format: 'a4-landscape', theme: P.forest, fonts: ['dm-serif-display', 'lato'], tags: ['volunteer', 'thank you', 'certificate'],
    pages: (c) => [{ bg: c.t.bg, els: [
      S('wave', 0, 600, 1123, 194, c.t.primary, { role: 'background' }), S('wave', 0, 650, 1123, 144, c.t.secondary, { role: 'background', flipX: true }),
      I('heart-handshake', 521, 70, 80, c.t.primary),
      H(c, 'Certificate of Appreciation', 100, 170, 923, 56, { align: C_, color: c.t.secondary, weight: 400 }),
      T(c, 'Proudly presented to', 100, 270, 923, 20, { align: C_, color: c.t.muted }),
      { ...H(c, 'Recipient Name', 100, 310, 923, 54, { align: C_, color: c.t.primary }), bind: 'Name', name: 'Recipient name' },
      T(c, 'In grateful recognition of your generous time and support as a volunteer.', 200, 410, 723, 20, { align: C_, lineHeight: 1.5 }),
      T(c, 'Your Organisation · 2026', 100, 520, 923, 18, { align: C_, color: c.t.muted, weight: 700 }),
    ] }] },
  // ----- Business cards (85 × 55 mm, 321 × 208) -----
  { id: 'card-modern', name: 'Modern business card', cat: 'Business card', format: 'business-card', theme: P.night, fonts: ['outfit', 'inter'], tags: ['visiting card', 'contact'],
    pages: (c) => [
      { bg: c.t.bg, els: [
        S('rect', 0, 0, 8, 208, c.t.accent, { role: 'background' }),
        H(c, 'Jordan Blake', 28, 40, 270, 22, { color: '#ffffff' }), T(c, 'Product Designer', 28, 70, 270, 11, { color: c.t.accent, weight: 700, letterSpacing: 0.1 }),
        I('phone', 28, 116, 12, c.t.muted), T(c, '+1 555 0100', 46, 115, 240, 10, { color: '#e2e8f0' }),
        I('mail', 28, 136, 12, c.t.muted), T(c, 'jordan@studio.com', 46, 135, 240, 10, { color: '#e2e8f0' }),
        I('world', 28, 156, 12, c.t.muted), T(c, 'studio.com', 46, 155, 240, 10, { color: '#e2e8f0' }),
      ] },
      { bg: grad(c.t.primary, c.t.accent, 135), els: [I('hexagon-letter-s', 125, 60, 70, '#ffffff'), T(c, 'STUDIO', 40, 140, 241, 14, { align: C_, weight: 700, letterSpacing: 0.4, color: '#ffffff' })] },
    ] },
  { id: 'card-classic', name: 'Classic business card', cat: 'Business card', format: 'business-card', theme: P.gold, fonts: ['libre-baskerville', 'lato'], tags: ['visiting card', 'law', 'consultant'],
    pages: (c) => [{ bg: '#fffdf7', els: [
      S('rect', 10, 10, 301, 188, 'none', { stroke: { color: c.t.accent, width: 1 } }),
      H(c, 'Morgan & Co.', 20, 36, 281, 18, { align: C_, color: c.t.secondary, weight: 400 }),
      L(130, 70, 60, c.t.accent, 1),
      T(c, 'Taylor Morgan', 20, 90, 281, 13, { align: C_, weight: 700 }), T(c, 'Financial Advisor', 20, 108, 281, 10, { align: C_, italic: true, color: c.t.muted }),
      T(c, '+1 555 0142 · taylor@morgan.co\n12 King Street, Suite 4', 20, 145, 281, 9, { align: C_, lineHeight: 1.6, color: c.t.secondary }),
    ] }] },
  { id: 'card-bold', name: 'Bold business card', cat: 'Business card', format: 'business-card', theme: P.sunset, fonts: ['bebas-neue', 'dm-sans'], tags: ['visiting card', 'creative'],
    pages: (c) => [{ bg: c.t.primary, els: [
      S('ellipse', 190, -60, 220, 220, c.t.accent, { opacity: 0.9 }),
      H(c, 'SAM RIVERA', 22, 70, 200, 34, { color: '#ffffff', weight: 400 }), T(c, 'PHOTOGRAPHER', 22, 108, 200, 10, { color: c.t.bg, letterSpacing: 0.3, weight: 700 }),
      T(c, 'sam@rivera.photo\n+1 555 0177', 22, 150, 200, 10, { color: '#ffffff', lineHeight: 1.5 }),
      I('camera', 240, 140, 48, '#ffffff'),
    ] }] },
  // ----- Menus and price lists -----
  { id: 'menu-cafe', name: 'Café menu', cat: 'Menu & price list', format: 'a4', theme: P.coffee, fonts: ['dm-serif-display', 'lato'], tags: ['menu', 'coffee', 'restaurant'],
    pages: (c) => [{ bg: c.t.bg, els: [
      I('coffee', 357, 60, 80, c.t.primary), H(c, 'The Corner Café', 60, 150, 674, 56, { align: C_, color: c.t.secondary, weight: 400 }),
      T(c, 'COFFEE · TEA · BAKERY', 60, 225, 674, 16, { align: C_, letterSpacing: 0.3, color: c.t.muted }),
      ...([['Coffee', [['Espresso', '2.50'], ['Cappuccino', '3.20'], ['Flat white', '3.40'], ['Latte', '3.40']]], ['Bakery', [['Butter croissant', '2.80'], ['Banana bread', '3.00'], ['Cinnamon roll', '3.20'], ['Scone with jam', '3.50']]]] as [string, string[][]][]).flatMap(([head, items], col) => [
        T(c, head.toUpperCase(), 60 + col * 357, 300, 317, 22, { weight: 700, letterSpacing: 0.2, color: c.t.primary, font: c.hf }),
        L(60 + col * 357, 340, 317, c.t.accent, 2),
        ...items.flatMap(([name, price], i) => [T(c, name, 60 + col * 357, 370 + i * 64, 230, 20), T(c, price, 290 + col * 357, 370 + i * 64, 87, 20, { align: R_, weight: 700 })]),
      ]),
      S('rect', 60, 720, 674, 200, c.t.primary, { radius: 16 }),
      T(c, 'TODAY\'S SPECIAL', 60, 760, 674, 18, { align: C_, letterSpacing: 0.3, color: c.t.accent, weight: 700 }),
      H(c, 'Honey oat latte + any pastry · 5.50', 100, 800, 594, 30, { align: C_, color: '#ffffff', weight: 400 }),
      T(c, 'Open daily 7:00 – 17:00 · 3 Market Square', 60, 1010, 674, 16, { align: C_, color: c.t.muted }),
    ] }] },
  { id: 'menu-restaurant', name: 'Restaurant menu', cat: 'Menu & price list', format: 'dl-flyer', theme: P.night, fonts: ['playfair-display', 'lato'], tags: ['menu', 'dinner'],
    pages: (c) => [{ bg: c.t.bg, els: [
      H(c, 'Olive & Thyme', 30, 50, 314, 34, { align: C_, color: '#ffffff', weight: 400 }), L(147, 110, 80, c.t.accent, 2),
      ...(['Starters', 'Mains', 'Desserts'] as const).flatMap((s, k) => [
        T(c, s.toUpperCase(), 30, 150 + k * 250, 314, 13, { align: C_, letterSpacing: 0.3, color: c.t.accent, weight: 700 }),
        ...[0, 1, 2].flatMap((i) => [
          T(c, [['Tomato soup', 'Garlic bread', 'Burrata salad'], ['Grilled salmon', 'Mushroom risotto', 'Steak frites'], ['Lemon tart', 'Chocolate fondant', 'Ice cream']][k][i], 30, 180 + k * 250 + i * 60, 240, 14, { color: '#ffffff', weight: 700 }),
          T(c, ['6', '5', '9', '19', '15', '24', '7', '8', '5'][k * 3 + i], 270, 180 + k * 250 + i * 60, 74, 14, { color: c.t.accent, align: R_ }),
          T(c, 'Seasonal, locally sourced', 30, 200 + k * 250 + i * 60, 240, 10, { color: c.t.muted }),
        ]),
      ]),
    ] }] },
  { id: 'price-salon', name: 'Salon price list', cat: 'Menu & price list', format: 'instagram-portrait', theme: P.rose, fonts: ['playfair-display', 'dm-sans'], tags: ['price list', 'salon', 'beauty'],
    pages: (c) => [{ bg: c.t.bg, els: [
      S('arch', 690, 60, 330, 420, c.t.accent, { opacity: 0.6 }), F(715, 85, 280, 395, 'arch'),
      T(c, 'PRICE LIST', 80, 110, 560, 26, { letterSpacing: 0.4, weight: 700, color: c.t.primary }),
      H(c, 'Bloom Hair & Beauty', 80, 160, 560, 72, { color: c.t.secondary }),
      ...[['Haircut & style', '$45'], ['Colour, full head', '$95'], ['Highlights', '$120'], ['Blow dry', '$30'], ['Manicure', '$25'], ['Brow shaping', '$18']].flatMap(([s, p], i) => [
        T(c, s, 80, 560 + i * 100, 640, 38), T(c, p, 740, 560 + i * 100, 260, 38, { align: R_, weight: 700, color: c.t.primary }),
        L(80, 620 + i * 100, 920, c.t.accent, 2),
      ]),
      T(c, 'Book: 555 0110 · @bloomsalon', 80, 1230, 920, 30, { align: C_, color: c.t.muted }),
    ] }] },
  { id: 'price-services', name: 'Service packages', cat: 'Menu & price list', format: 'presentation', theme: P.school, fonts: ['poppins', 'inter'], tags: ['pricing', 'plans', 'packages'],
    pages: (c) => [{ bg: '#f8fafc', els: [
      H(c, 'Choose your plan', 160, 110, 1600, 80, { align: C_, color: c.t.secondary }),
      ...['Basic', 'Standard', 'Premium'].flatMap((name, i) => {
        const x = 160 + i * 540, hot = i === 1;
        return [
          S('rect', x, 260, 500, 700, hot ? c.t.primary : '#ffffff', { radius: 32, shadow: { x: 0, y: 16, blur: 50, color: 'rgba(15,23,42,0.12)' } }),
          T(c, name, x, 320, 500, 40, { align: C_, weight: 700, color: hot ? '#ffffff' : c.t.text }),
          H(c, ['$19', '$49', '$99'][i], x, 400, 500, 110, { align: C_, color: hot ? '#ffffff' : c.t.primary }),
          T(c, 'per month', x, 530, 500, 28, { align: C_, color: hot ? '#dbeafe' : c.t.muted }),
          T(c, ['1 project\nEmail support\nBasic reports', '5 projects\nPriority support\nFull reports', 'Unlimited projects\nPhone support\nCustom reports'][i], x + 60, 620, 380, 30, { align: C_, lineHeight: 1.8, color: hot ? '#ffffff' : c.t.text }),
        ];
      }),
    ] }] },
  // ----- Banners -----
  { id: 'banner-sale', name: 'Sale web banner', cat: 'Banner', format: 'web-banner', theme: P.punch, fonts: ['anton', 'inter'], tags: ['banner', 'sale', 'website'],
    pages: (c) => [{ bg: c.t.bg, els: [
      S('parallelogram', 760, 0, 520, 300, c.t.primary, { role: 'background' }),
      H(c, 'BLACK FRIDAY', 50, 60, 700, 110, { color: '#ffffff', weight: 400 }),
      T(c, 'Everything 40% off · Ends Monday', 50, 200, 700, 30, { color: c.t.muted }),
      H(c, '-40%', 820, 75, 330, 140, { align: C_, color: c.t.secondary, weight: 400 }),
    ] }] },
  { id: 'banner-flash', name: 'Flash sale banner', cat: 'Banner', format: 'facebook-cover', theme: P.sunset, fonts: ['archivo-black', 'inter'], tags: ['cover', 'flash sale'],
    pages: (c) => [{ bg: grad(c.t.primary, c.t.accent, 90), els: [
      I('bolt', 360, 170, 200, '#ffffff', { fill: true } as never),
      H(c, 'FLASH SALE', 580, 180, 760, 120, { color: '#ffffff', weight: 400 }),
      T(c, '24 hours only · Free delivery over $30', 580, 330, 760, 36, { color: c.t.secondary, weight: 700 }),
    ] }] },
  // ----- Tickets (7 × 2.5 in, 672 × 240) -----
  { id: 'ticket-concert', name: 'Concert ticket', cat: 'Ticket', format: 'ticket', theme: P.royal, fonts: ['bebas-neue', 'dm-sans'], tags: ['ticket', 'admission', 'concert'],
    pages: (c) => [{ bg: c.t.secondary, els: [
      S('rect', 500, 0, 172, 240, c.t.primary, { role: 'background' }),
      L(500, 120, 240, '#ffffff', 2, { rot: 90, x: 380, stroke: { color: '#ffffff', width: 2, dash: 3 } }),
      T(c, 'ADMIT ONE', 30, 30, 440, 14, { letterSpacing: 0.4, color: c.t.accent, weight: 700 }),
      H(c, 'MIDNIGHT ECHO LIVE', 30, 56, 440, 56, { color: '#ffffff', weight: 400 }),
      T(c, 'Sat 22 Nov · Doors 19:00 · The Grand Hall', 30, 130, 440, 15, { color: '#e9d5ff' }),
      T(c, 'Row F · Seat 12', 30, 180, 440, 18, { color: '#ffffff', weight: 700 }),
      T(c, 'No. 000123', 510, 36, 152, 14, { align: C_, color: '#ffffff', weight: 700 }),
      I('ticket', 551, 90, 70, '#ffffff'),
    ] }] },
  { id: 'ticket-conference', name: 'Conference badge ticket', cat: 'Ticket', format: 'ticket', theme: P.ocean, fonts: ['montserrat', 'inter'], tags: ['conference', 'pass', 'badge'],
    pages: (c) => [{ bg: '#ffffff', els: [
      S('rect', 0, 0, 200, 240, c.t.primary, { role: 'background' }), I('microphone-2', 60, 50, 80, '#ffffff'), T(c, 'DAY PASS', 0, 160, 200, 16, { align: C_, color: '#ffffff', weight: 700, letterSpacing: 0.3 }),
      T(c, 'TECH SUMMIT 2026', 230, 34, 420, 14, { letterSpacing: 0.3, weight: 700, color: c.t.primary }),
      { ...H(c, 'Attendee Name', 230, 64, 420, 34, { color: c.t.secondary }), bind: 'Name', name: 'Attendee name' },
      { ...T(c, 'Company', 230, 112, 420, 16, { color: c.t.muted }), bind: 'Company' },
      T(c, '9 October · Convention Centre', 230, 180, 420, 14),
    ] }] },
  // ----- Logo starters (1000 × 1000) -----
  { id: 'logo-monogram', name: 'Monogram logo', cat: 'Logo', format: 'logo', theme: P.mono, fonts: ['playfair-display', 'montserrat'], tags: ['logo', 'initials', 'monogram'],
    pages: (c) => [{ bg: '#ffffff', els: group([
      S('ellipse', 300, 200, 400, 400, 'none', { stroke: { color: c.t.primary, width: 8 } }),
      H(c, 'AB', 300, 320, 400, 150, { align: C_, color: c.t.primary, weight: 400 }),
    ]).concat([T(c, 'ATELIER BRAND', 200, 660, 600, 40, { align: C_, letterSpacing: 0.4, weight: 700, color: c.t.primary })]) }] },
  { id: 'logo-badge', name: 'Badge logo', cat: 'Logo', format: 'logo', theme: P.forest, fonts: ['oswald', 'montserrat'], tags: ['logo', 'badge', 'emblem'],
    pages: (c) => [{ bg: '#ffffff', els: [
      S('hexagon', 250, 180, 500, 560, c.t.primary), S('hexagon', 280, 214, 440, 492, 'none', { stroke: { color: '#ffffff', width: 6 } }),
      I('mountain', 400, 280, 200, '#ffffff'),
      H(c, 'TRAIL CO.', 300, 520, 400, 64, { align: C_, color: '#ffffff' }),
      T(c, 'EST. 2026', 300, 610, 400, 22, { align: C_, color: c.t.accent, weight: 700, letterSpacing: 0.3 }),
    ] }] },
  { id: 'logo-wordmark', name: 'Wordmark logo', cat: 'Logo', format: 'logo', theme: P.candy, fonts: ['fredoka', 'nunito'], tags: ['logo', 'wordmark', 'text'],
    pages: (c) => [{ bg: '#ffffff', els: [
      S('ellipse', 260, 340, 120, 120, c.t.accent), H(c, 'bloomly', 220, 380, 600, 150, { color: c.t.primary }),
      T(c, 'flowers & gifts', 220, 560, 560, 36, { align: C_, color: c.t.secondary, letterSpacing: 0.15 }),
    ] }] },
  { id: 'logo-icon', name: 'Icon and name logo', cat: 'Logo', format: 'logo', theme: P.ocean, fonts: ['outfit', 'inter'], tags: ['logo', 'tech', 'app'],
    pages: (c) => [{ bg: '#ffffff', els: [
      S('rect', 380, 260, 240, 240, grad(c.t.primary, c.t.accent, 135), { radius: 56 }), I('bolt', 420, 300, 160, '#ffffff', { fill: true } as never),
      H(c, 'Voltio', 200, 560, 600, 110, { align: C_, color: c.t.secondary }),
    ] }] },
  // ----- Resume and one-pager -----
  { id: 'resume-modern', name: 'Modern resume', cat: 'Resume & one-pager', format: 'a4', theme: P.school, fonts: ['poppins', 'open-sans'], tags: ['resume', 'cv', 'job'],
    pages: (c) => [{ bg: '#ffffff', els: [
      S('rect', 0, 0, 260, 1123, '#eff6ff', { role: 'background' }),
      F(50, 50, 160, 160, 'ellipse'),
      T(c, 'CONTACT', 40, 260, 190, 14, { weight: 700, letterSpacing: 0.25, color: c.t.primary }),
      T(c, 'casey@email.com\n+1 555 0150\ncasey.dev\nBerlin, Germany', 40, 290, 190, 12, { lineHeight: 1.8 }),
      T(c, 'SKILLS', 40, 430, 190, 14, { weight: 700, letterSpacing: 0.25, color: c.t.primary }),
      T(c, 'Project management\nData analysis\nPublic speaking\nSpanish (fluent)', 40, 460, 190, 12, { lineHeight: 1.8 }),
      T(c, 'EDUCATION', 40, 600, 190, 14, { weight: 700, letterSpacing: 0.25, color: c.t.primary }),
      T(c, 'BSc Business\nCity University\n2016 – 2019', 40, 630, 190, 12, { lineHeight: 1.8 }),
      H(c, 'Casey Jordan', 300, 70, 450, 44, { color: c.t.secondary }), T(c, 'Operations Manager', 300, 130, 450, 18, { color: c.t.primary, weight: 700 }),
      T(c, 'Organised operations lead with eight years of experience running teams of up to 30 people.', 300, 175, 440, 12, { lineHeight: 1.6, color: c.t.muted }),
      T(c, 'EXPERIENCE', 300, 270, 450, 14, { weight: 700, letterSpacing: 0.25, color: c.t.primary }), L(300, 296, 440, c.t.primary, 2),
      ...[0, 1, 2].flatMap((i) => [
        T(c, ['Operations Manager · Northwind', 'Team Lead · Contoso', 'Coordinator · Fabrikam'][i], 300, 320 + i * 150, 440, 14, { weight: 700 }),
        T(c, ['2022 – now', '2019 – 2022', '2017 – 2019'][i], 300, 342 + i * 150, 440, 11, { color: c.t.muted }),
        T(c, '• Cut delivery times by 20% with a new planning process\n• Hired and trained a team of 12', 300, 366 + i * 150, 440, 12, { lineHeight: 1.6 }),
      ]),
    ] }] },
  { id: 'onepager-product', name: 'Product one-pager', cat: 'Resume & one-pager', format: 'letter', theme: P.mint, fonts: ['outfit', 'inter'], tags: ['one pager', 'fact sheet', 'brochure'],
    pages: (c) => [{ bg: '#ffffff', els: [
      S('rect', 0, 0, 816, 330, grad(c.t.secondary, c.t.primary, 120), { role: 'background' }),
      H(c, 'TaskFlow', 60, 70, 500, 56, { color: '#ffffff' }), T(c, 'The simple planner for small teams', 60, 150, 500, 22, { color: '#ccfbf1' }),
      F(560, 60, 200, 200, 'rect', { radius: 24 }),
      ...['Plan', 'Share', 'Track'].flatMap((h, i) => [
        S('ellipse', 60 + i * 240, 380, 64, 64, c.t.bg), I(['list-check', 'share', 'chart-bar'][i], 76 + i * 240, 396, 32, c.t.primary),
        T(c, h, 60 + i * 240, 464, 210, 20, { weight: 700, font: c.hf }),
        T(c, ['Boards, lists and due dates in one view.', 'Invite your team and clients in seconds.', 'See progress and spot delays early.'][i], 60 + i * 240, 496, 210, 13, { lineHeight: 1.5, color: c.t.muted }),
      ]),
      S('rect', 60, 640, 696, 220, c.t.bg, { radius: 20 }),
      H(c, '“We ship twice as fast since switching.”', 100, 680, 616, 26, { color: c.t.secondary }),
      T(c, 'Priya N., Studio Lead', 100, 790, 616, 14, { color: c.t.muted }),
      T(c, 'Start free at taskflow.app · hello@taskflow.app', 60, 950, 696, 15, { align: C_, weight: 700, color: c.t.primary }),
    ] }] },
  // ----- Presentations (1920 × 1080) -----
  { id: 'slides-business', name: 'Business presentation', cat: 'Presentation', format: 'presentation', theme: P.night, fonts: ['outfit', 'inter'], tags: ['slides', 'deck', 'pitch'],
    pages: (c) => [
      { bg: c.t.bg, dur: 3, els: [
        S('ellipse', 1200, -300, 1000, 1000, grad(c.t.primary, c.t.accent, 135), { opacity: 0.85 }),
        T(c, 'QUARTERLY REVIEW', 140, 380, 1000, 32, { letterSpacing: 0.3, weight: 700, color: c.t.accent }),
        H(c, 'Growing Together', 140, 430, 1100, 140, { color: '#ffffff' }),
        T(c, 'Your Name · Q3 2026', 140, 640, 1000, 36, { color: c.t.muted }),
      ] },
      { bg: c.t.bg, dur: 3, els: [
        H(c, 'Agenda', 140, 120, 1000, 80, { color: '#ffffff' }),
        ...['Where we are', 'What we learned', 'Next quarter', 'Questions'].flatMap((s, i) => [
          T(c, `0${i + 1}`, 140, 300 + i * 150, 140, 64, { font: c.hf, weight: 700, color: c.t.accent }),
          T(c, s, 300, 312 + i * 150, 1200, 48, { color: '#ffffff' }),
        ]),
      ] },
      { bg: c.t.bg, dur: 3, els: [
        H(c, 'Revenue by quarter', 140, 120, 1200, 72, { color: '#ffffff' }),
        { id: uid(), type: 'chart', x: 140, y: 280, w: 1100, h: 640, rot: 0, chart: 'column', data: [{ label: 'Q4', value: 42 }, { label: 'Q1', value: 51 }, { label: 'Q2', value: 63 }, { label: 'Q3', value: 78 }], colors: [c.t.accent], font: c.bf, color: '#e2e8f0', showValues: true },
        T(c, '+24% on last quarter', 1340, 420, 440, 64, { font: c.hf, weight: 700, color: c.t.accent }),
        T(c, 'Driven by repeat customers and the new online shop.', 1340, 540, 440, 32, { color: c.t.muted, lineHeight: 1.4 }),
      ] },
      { bg: grad(c.t.primary, c.t.secondary, 135), dur: 3, els: [H(c, 'Thank you', 140, 420, 1640, 160, { align: C_, color: '#ffffff' }), T(c, 'you@company.com', 140, 620, 1640, 40, { align: C_, color: '#e0e7ff' })] },
    ] },
  { id: 'slide-title', name: 'Clean title slide', cat: 'Presentation', format: 'presentation', theme: P.mono, fonts: ['playfair-display', 'inter'], tags: ['slide', 'lecture', 'class'],
    pages: (c) => [{ bg: '#ffffff', els: [
      S('rect', 0, 0, 760, 1080, '#f3f4f6', { role: 'background' }), F(0, 0, 760, 1080, 'rect'),
      T(c, 'LECTURE 1', 880, 330, 900, 30, { letterSpacing: 0.35, weight: 700, color: c.t.accent }),
      H(c, 'An Introduction to Design', 880, 390, 900, 110, { color: c.t.primary, weight: 400 }),
      L(880, 680, 160, c.t.accent, 6),
      T(c, 'Presenter name · Date', 880, 720, 900, 32, { color: c.t.muted }),
    ] }] },
  // ----- Quote cards -----
  { id: 'quote-minimal', name: 'Minimal quote', cat: 'Quote card', format: 'instagram-post-image', theme: P.mono, fonts: ['eb-garamond', 'inter'], tags: ['quote', 'motivation'],
    pages: (c) => [{ bg: '#f5f5f4', els: [
      I('quote', 470, 220, 140, c.t.accent, { fill: true } as never),
      H(c, 'Simplicity is the ultimate sophistication.', 140, 420, 800, 72, { align: C_, color: c.t.primary, weight: 400, italic: true, lineHeight: 1.2 }),
      L(490, 720, 100, c.t.accent, 4), T(c, 'Your Name', 140, 760, 800, 30, { align: C_, letterSpacing: 0.2, weight: 700, color: c.t.muted }),
    ] }] },
  { id: 'quote-bold', name: 'Bold quote', cat: 'Quote card', format: 'instagram-portrait', theme: P.candy, fonts: ['archivo-black', 'dm-sans'], tags: ['quote', 'bold', 'motivation'],
    pages: (c) => [{ bg: c.t.primary, els: [
      S('rect', 60, 60, 960, 1230, 'none', { stroke: { color: '#ffffff', width: 4 } }),
      H(c, 'DONE IS\nBETTER\nTHAN\nPERFECT.', 120, 260, 840, 150, { color: '#ffffff', weight: 400, lineHeight: 1 }),
      S('rect', 120, 1100, 60, 8, c.t.accent), T(c, 'MONDAY MOTIVATION', 200, 1090, 760, 26, { weight: 700, letterSpacing: 0.25, color: c.t.accent }),
    ] }] },
  // ----- Infographics (800 × 2000) -----
  { id: 'infographic-steps', name: 'Step-by-step infographic', cat: 'Infographic', format: 'infographic', theme: P.ocean, fonts: ['montserrat', 'open-sans'], tags: ['infographic', 'process', 'steps', 'timeline'],
    pages: (c) => [{ bg: '#ffffff', els: [
      S('rect', 0, 0, 800, 360, c.t.secondary, { role: 'background' }),
      H(c, 'How recycling works', 60, 110, 680, 60, { align: C_, color: '#ffffff' }),
      T(c, 'From your bin to a new product in five steps', 60, 230, 680, 22, { align: C_, color: '#bae6fd' }),
      L(400, 1150, 1450, c.t.accent, 6, { rot: 90, x: -325 }),
      ...['Collect', 'Sort', 'Clean', 'Melt and shape', 'Make new products'].flatMap((s, i) => {
        const y = 460 + i * 290, left = i % 2 === 0;
        return [
          S('ellipse', 340, y, 120, 120, c.t.primary, { stroke: { color: '#ffffff', width: 8 } }),
          I(['trash', 'filter', 'droplet', 'flame', 'recycle'][i], 370, y + 30, 60, '#ffffff'),
          T(c, `STEP ${i + 1}`, left ? 60 : 500, y + 10, 240, 16, { weight: 700, letterSpacing: 0.25, color: c.t.primary, align: left ? R_ : 'left' }),
          T(c, s, left ? 60 : 500, y + 36, 240, 26, { weight: 700, font: c.hf, align: left ? R_ : 'left' }),
          T(c, 'A short line that explains this step.', left ? 60 : 500, y + 80, 240, 15, { color: c.t.muted, lineHeight: 1.5, align: left ? R_ : 'left' }),
        ];
      }),
      T(c, 'Source: your organisation', 60, 1930, 680, 14, { align: C_, color: c.t.muted }),
    ] }] },
  { id: 'infographic-stats', name: 'Stats infographic', cat: 'Infographic', format: 'infographic', theme: P.forest, fonts: ['archivo-black', 'inter'], tags: ['infographic', 'statistics', 'report'],
    pages: (c) => [{ bg: c.t.bg, els: [
      H(c, 'OUR YEAR\nIN NUMBERS', 60, 100, 680, 80, { color: c.t.secondary, weight: 400, align: C_ }),
      ...[['12k', 'trees planted', 'tree'], ['340', 'volunteers', 'users'], ['58', 'schools reached', 'school'], ['9 t', 'waste collected', 'recycle']].flatMap(([num, lab, ic], i) => [
        S('rect', 60, 380 + i * 300, 680, 250, '#ffffff', { radius: 28 }),
        S('ellipse', 100, 425 + i * 300, 160, 160, c.t.primary), I(ic, 140, 465 + i * 300, 80, '#ffffff'),
        H(c, num, 300, 430 + i * 300, 400, 90, { color: c.t.primary, weight: 400 }),
        T(c, lab, 300, 540 + i * 300, 400, 26, { color: c.t.muted }),
      ]),
      { id: uid(), type: 'chart', x: 60, y: 1600, w: 680, h: 300, rot: 0, chart: 'donut', data: [{ label: 'Trees', value: 45 }, { label: 'Clean-ups', value: 30 }, { label: 'Schools', value: 25 }], colors: [c.t.primary, c.t.accent, c.t.secondary], font: c.bf, color: c.t.text, showValues: true },
    ] }] },
  // ----- Worksheets (A4) -----
  { id: 'worksheet-math', name: 'Maths worksheet', cat: 'Worksheet', format: 'a4', theme: P.school, fonts: ['fredoka', 'nunito'], tags: ['worksheet', 'school', 'maths', 'teacher'],
    pages: (c) => [{ bg: '#ffffff', els: [
      S('rect', 40, 40, 714, 120, c.t.primary, { radius: 20 }),
      H(c, 'Addition practice', 70, 70, 450, 40, { color: '#ffffff' }), I('math', 640, 60, 80, '#ffffff'),
      T(c, 'Name: ______________________    Date: ____________', 50, 190, 700, 16, { color: c.t.muted }),
      { id: uid(), type: 'table', x: 50, y: 250, w: 694, h: 600, rot: 0, header: false, font: 'nunito', size: 26, color: c.t.text, headFill: c.t.primary, headColor: '#ffffff', lineColor: '#cbd5e1',
        rows: [['12 + 7 = ____', '25 + 14 = ____'], ['8 + 9 = ____', '33 + 21 = ____'], ['15 + 6 = ____', '47 + 12 = ____'], ['19 + 3 = ____', '56 + 30 = ____'], ['11 + 11 = ____', '62 + 25 = ____'], ['14 + 8 = ____', '71 + 18 = ____']] },
      S('rect', 50, 900, 694, 170, '#fff7ed', { radius: 16, stroke: { color: c.t.accent, width: 2, dash: 3 } }),
      I('star', 80, 930, 40, c.t.accent), T(c, 'Challenge: Sam has 23 marbles and finds 19 more. How many does he have now?', 140, 935, 580, 18, { lineHeight: 1.5 }),
    ] }] },
  { id: 'worksheet-reading', name: 'Reading worksheet', cat: 'Worksheet', format: 'letter', theme: P.sunset, fonts: ['nunito', 'nunito'], tags: ['worksheet', 'reading', 'english', 'school'],
    pages: (c) => [{ bg: '#ffffff', els: [
      I('book', 60, 50, 60, c.t.primary), H(c, 'Read and answer', 140, 56, 600, 40, { color: c.t.secondary }),
      T(c, 'Name: __________________________   Class: ________', 60, 140, 696, 15, { color: c.t.muted }),
      S('rect', 60, 190, 696, 300, c.t.bg, { radius: 16 }),
      T(c, 'The fox lived at the edge of the forest. Every morning she walked to the river to drink. One day she found a small boat tied to a tree. She wondered who had left it there…', 90, 220, 636, 18, { lineHeight: 1.7 }),
      ...['Where did the fox live?', 'What did she find by the river?', 'Who do you think left the boat? Why?'].flatMap((q, i) => [
        T(c, `${i + 1}. ${q}`, 60, 540 + i * 150, 696, 17, { weight: 700 }),
        L(60, 600 + i * 150, 696, '#cbd5e1', 1.5), L(60, 640 + i * 150, 696, '#cbd5e1', 1.5),
      ]),
    ] }] },
];

/** Every Tabler icon name the templates use (scripts keep templateIcons.ts in step: see the test). */
export function templateIconNames(): string[] {
  const names = new Set<string>();
  for (const t of TEMPLATES) for (const p of t.pages(ctxFor(t))) for (const e of p.els) if (e.type === 'icon') names.add(e.icon);
  return [...names].sort();
}
function ctxFor(t: Template, theme?: Theme): C {
  const f = formatById(t.format)!;
  return { t: theme ?? t.theme, hf: t.fonts[0], bf: t.fonts[1], W: f.w, H: f.h };
}

/** A new design from a template (optionally in another palette), with text boxes fitted to their text. */
export function buildTemplate(t: Template, theme?: Theme): Design {
  const f = formatById(t.format);
  if (!f) throw new Error(`Template ${t.id} has an unknown format ${t.format}.`);
  const th = theme ?? t.theme;
  const pages = t.pages(ctxFor(t, th)).map((p) => ({
    id: uid('p'), bg: p.bg, ...(p.dur ? { dur: p.dur } : {}),
    els: p.els.map((e) => {
      if (e.type === 'icon') return { ...e, nodes: (e.fill && TEMPLATE_ICONS[`${e.icon}-filled`]) || TEMPLATE_ICONS[e.icon] || [] };
      if (e.type === 'text') return fitText(e);
      return e;
    }),
  }));
  return { v: 1, id: uid('d'), name: t.name, w: f.w, h: f.h, format: f.id, pages, assets: {}, theme: themeList(th), updated: Date.now() };
}
export const templateById = (id: string) => TEMPLATES.find((t) => t.id === id);
