/** QR code drawing and content builders. Pure functions: a module matrix in, shapes or SVG text out. */
import { Idle } from '~/core/types';

export interface Matrix { size: number; get(row: number, col: number): boolean | number }

export type DotStyle = 'square' | 'rounded' | 'dots' | 'gapped';
export type FrameStyle = 'square' | 'rounded' | 'circle';
export type EyeStyle = 'square' | 'rounded' | 'dot';
export interface QrStyle {
  /** Output width and height in px. */
  size: number;
  /** Quiet zone in modules. */
  margin: number;
  fg: string;
  /** null for a transparent background. */
  bg: string | null;
  dots?: DotStyle;
  frame?: FrameStyle;
  eye?: EyeStyle;
  /** Colour of the three corner markers when it differs from the dots. */
  eyeColor?: string;
  gradient?: { type: 'linear' | 'radial'; to: string; angle: number };
  /** A picture in the centre. `ratio` is its share of the code's width (0.1 to 0.3). */
  logo?: { href: string; ratio: number; clear: boolean };
}

export type Shape =
  | { t: 'rect'; x: number; y: number; w: number; h: number; r?: number }
  | { t: 'circle'; cx: number; cy: number; r: number };
export interface QrShapes {
  /** Modules per side, without the quiet zone. */
  n: number;
  /** Data modules, in module units from the top-left module. */
  dots: Shape[];
  /** For each corner marker: the outer shape, the hole cut out of it, and the centre. */
  eyes: { outer: Shape; hole: Shape; centre: Shape }[];
  /** The square kept empty for the logo, if any. */
  hole?: { x: number; y: number; size: number };
}

const inEye = (n: number, r: number, c: number) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);

/** How many modules per side the logo zone covers: odd, so it stays centred on the odd-sized grid. */
export function logoModules(n: number, ratio: number): number {
  const k = Math.max(3, Math.round(n * Math.max(0.1, Math.min(0.3, ratio))));
  return k % 2 ? k : k + 1;
}

/** The shapes that make up a code in the chosen style. Overlapping shapes are meant to be filled as one union. */
export function qrShapes(m: Matrix, style: Pick<QrStyle, 'dots' | 'frame' | 'eye' | 'logo'>): QrShapes {
  const n = m.size, dots: Shape[] = [];
  const k = style.logo ? logoModules(n, style.logo.ratio) : 0;
  const hole = style.logo ? { x: (n - k) / 2, y: (n - k) / 2, size: k } : undefined;
  const cleared = (r: number, c: number) => !!hole && style.logo!.clear && r >= hole.y && r < hole.y + k && c >= hole.x && c < hole.x + k;
  const on = (r: number, c: number) => r >= 0 && c >= 0 && r < n && c < n && !!m.get(r, c) && !inEye(n, r, c) && !cleared(r, c);
  const kind = style.dots ?? 'square';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!on(r, c)) continue;
      if (kind === 'square') {
        let w = 1; while (on(r, c + w)) w++;
        dots.push({ t: 'rect', x: c, y: r, w, h: 1 });
        c += w - 1;
      } else if (kind === 'dots') dots.push({ t: 'circle', cx: c + 0.5, cy: r + 0.5, r: 0.46 });
      else if (kind === 'gapped') dots.push({ t: 'rect', x: c + 0.08, y: r + 0.08, w: 0.84, h: 0.84, r: 0.18 });
      else {
        // Rounded and joined: a disc, bridged to each dark neighbour so runs read as one stroke.
        dots.push({ t: 'circle', cx: c + 0.5, cy: r + 0.5, r: 0.5 });
        if (on(r, c + 1)) dots.push({ t: 'rect', x: c + 0.5, y: r, w: 1, h: 1 });
        if (on(r + 1, c)) dots.push({ t: 'rect', x: c, y: r + 0.5, w: 1, h: 1 });
      }
    }
  }
  const frame = style.frame ?? 'square', eye = style.eye ?? 'square';
  const eyes = [[0, 0], [n - 7, 0], [0, n - 7]].map(([x, y]) => ({
    outer: frame === 'circle' ? { t: 'circle', cx: x + 3.5, cy: y + 3.5, r: 3.5 } as Shape : { t: 'rect', x, y, w: 7, h: 7, r: frame === 'rounded' ? 2 : 0 } as Shape,
    hole: frame === 'circle' ? { t: 'circle', cx: x + 3.5, cy: y + 3.5, r: 2.5 } as Shape : { t: 'rect', x: x + 1, y: y + 1, w: 5, h: 5, r: frame === 'rounded' ? 1.1 : 0 } as Shape,
    centre: eye === 'dot' ? { t: 'circle', cx: x + 3.5, cy: y + 3.5, r: 1.5 } as Shape : { t: 'rect', x: x + 2, y: y + 2, w: 3, h: 3, r: eye === 'rounded' ? 0.8 : 0 } as Shape,
  }));
  return { n, dots, eyes, hole };
}

const f = (v: number) => String(Math.round(v * 1000) / 1000);
/** One shape as a closed SVG sub-path. `reverse` winds it the other way, to cut a hole under the non-zero rule. */
export function shapePath(s: Shape, reverse = false): string {
  if (s.t === 'circle') {
    const sweep = reverse ? 0 : 1;
    return `M${f(s.cx - s.r)} ${f(s.cy)}a${f(s.r)} ${f(s.r)} 0 1 ${sweep} ${f(s.r * 2)} 0a${f(s.r)} ${f(s.r)} 0 1 ${sweep} ${f(-s.r * 2)} 0z`;
  }
  const r = Math.min(s.r ?? 0, s.w / 2, s.h / 2);
  if (!r) return reverse ? `M${f(s.x)} ${f(s.y)}v${f(s.h)}h${f(s.w)}v${f(-s.h)}z` : `M${f(s.x)} ${f(s.y)}h${f(s.w)}v${f(s.h)}h${f(-s.w)}z`;
  const a = (dx: number, dy: number, sw: number) => `a${f(r)} ${f(r)} 0 0 ${sw} ${f(dx)} ${f(dy)}`;
  return reverse
    ? `M${f(s.x + r)} ${f(s.y)}${a(-r, r, 0)}v${f(s.h - 2 * r)}${a(r, r, 0)}h${f(s.w - 2 * r)}${a(r, -r, 0)}v${f(-(s.h - 2 * r))}${a(-r, -r, 0)}z`
    : `M${f(s.x + r)} ${f(s.y)}h${f(s.w - 2 * r)}${a(r, r, 1)}v${f(s.h - 2 * r)}${a(-r, r, 1)}h${f(-(s.w - 2 * r))}${a(-r, -r, 1)}v${f(-(s.h - 2 * r))}${a(r, -r, 1)}z`;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** A complete SVG document for the code. All dots are one path, so there are no hairlines between modules. */
export function qrSvg(m: Matrix, style: QrStyle): string {
  const { n, dots, eyes, hole } = qrShapes(m, style);
  const q = Math.max(0, style.margin), total = n + q * 2;
  let defs = '', fill = style.fg;
  if (style.gradient) {
    const g = style.gradient, stops = `<stop offset="0" stop-color="${esc(style.fg)}"/><stop offset="1" stop-color="${esc(g.to)}"/>`;
    if (g.type === 'radial') defs = `<radialGradient id="g" gradientUnits="userSpaceOnUse" cx="${f(n / 2)}" cy="${f(n / 2)}" r="${f(n * 0.7)}">${stops}</radialGradient>`;
    else {
      const a = (g.angle * Math.PI) / 180, dx = Math.cos(a) * n / 2, dy = Math.sin(a) * n / 2;
      defs = `<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="${f(n / 2 - dx)}" y1="${f(n / 2 - dy)}" x2="${f(n / 2 + dx)}" y2="${f(n / 2 + dy)}">${stops}</linearGradient>`;
    }
    fill = 'url(#g)';
  }
  const eyeFill = style.eyeColor ?? fill;
  const eyePath = eyes.map((e) => shapePath(e.outer) + shapePath(e.hole, true) + shapePath(e.centre)).join('');
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${style.size}" height="${style.size}" viewBox="${f(-q)} ${f(-q)} ${f(total)} ${f(total)}">`,
    defs ? `<defs>${defs}</defs>` : '',
    style.bg ? `<rect x="${f(-q)}" y="${f(-q)}" width="${f(total)}" height="${f(total)}" fill="${esc(style.bg)}"/>` : '',
    `<path fill="${esc(fill)}" d="${dots.map((s) => shapePath(s)).join('')}"/>`,
    `<path fill="${esc(eyeFill)}" d="${eyePath}"/>`,
  ];
  if (hole && style.logo) {
    const pad = 0.5, s = hole.size - pad * 2;
    parts.push(`<image x="${f(hole.x + pad)}" y="${f(hole.y + pad)}" width="${f(s)}" height="${f(s)}" preserveAspectRatio="xMidYMid meet" href="${esc(style.logo.href)}" xlink:href="${esc(style.logo.href)}"/>`);
  }
  parts.push('</svg>');
  return parts.join('');
}

// ---- Content -----------------------------------------------------------------------------------

const clean = (v: unknown) => String(v ?? '').trim();
const enc = encodeURIComponent;

/** A link, with https:// added when the scheme was left off. */
export function urlPayload(src: string): string {
  const s = clean(src);
  if (!s) throw new Idle('Enter a web address');
  const full = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`;
  try { new URL(full); } catch { throw new Error('This is not a complete web address. It should look like https://example.com/page.'); }
  return full;
}

export function emailPayload(to: string, subject = '', body = ''): string {
  const a = clean(to);
  if (!a) throw new Idle('Enter the email address');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a)) throw new Error('This does not look like an email address.');
  const q = [subject && `subject=${enc(subject)}`, body && `body=${enc(body)}`].filter(Boolean).join('&');
  return `mailto:${a}${q ? `?${q}` : ''}`;
}

/** Digits with an optional leading plus, as phones expect in tel: and sms: links. */
export function phoneNumber(src: string): string {
  const s = clean(src);
  if (!s) throw new Idle('Enter the phone number');
  const digits = s.replace(/[\s().-]/g, '');
  if (!/^\+?\d{3,15}$/.test(digits)) throw new Error('A phone number has 3 to 15 digits, with an optional + and country code in front.');
  return digits;
}
export const telPayload = (number: string) => `tel:${phoneNumber(number)}`;
/** SMSTO is the form both iOS and Android cameras accept with a message. */
export const smsPayload = (number: string, message = '') => `SMSTO:${phoneNumber(number)}:${message}`;

export function geoPayload(lat: unknown, lng: unknown, label = ''): string {
  if (clean(lat) === '' || clean(lng) === '') throw new Idle('Enter the latitude and longitude');
  const a = Number(lat), b = Number(lng);
  if (!isFinite(a) || a < -90 || a > 90) throw new Error('Latitude is a number from -90 to 90.');
  if (!isFinite(b) || b < -180 || b > 180) throw new Error('Longitude is a number from -180 to 180.');
  return `geo:${a},${b}${clean(label) ? `?q=${a},${b}(${enc(clean(label))})` : ''}`;
}

const icsEscape = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
const icsStamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
export interface EventInfo { title: string; start: string; end?: string; allDay?: boolean; location?: string; notes?: string }
/** An iCalendar event. Times are read as local time and written in UTC so every phone shows the same moment. */
export function eventPayload(e: EventInfo): string {
  const title = clean(e.title);
  if (!title) throw new Idle('Enter the event title');
  if (!clean(e.start)) throw new Idle('Choose when the event starts');
  const start = new Date(e.start);
  if (isNaN(start.getTime())) throw new Error('The start time could not be read.');
  let end = clean(e.end) ? new Date(e.end!) : new Date(start.getTime() + 3600_000);
  if (isNaN(end.getTime())) throw new Error('The end time could not be read.');
  if (end < start) throw new Error('The event ends before it starts.');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', `SUMMARY:${icsEscape(title)}`];
  if (e.allDay) {
    const day = (d: Date) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    end = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1); // DTEND is exclusive for whole-day events
    lines.push(`DTSTART;VALUE=DATE:${day(start)}`, `DTEND;VALUE=DATE:${day(end)}`);
  } else lines.push(`DTSTART:${icsStamp(start)}`, `DTEND:${icsStamp(end)}`);
  if (clean(e.location)) lines.push(`LOCATION:${icsEscape(clean(e.location))}`);
  if (clean(e.notes)) lines.push(`DESCRIPTION:${icsEscape(clean(e.notes))}`);
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.join('\r\n');
}

export interface UpiInfo { vpa: string; name?: string; amount?: unknown; note?: string; ref?: string }
/** A UPI payment link (NPCI deep-link format) that Indian payment apps open with the fields filled in. */
export function upiPayload(u: UpiInfo): string {
  const vpa = clean(u.vpa);
  if (!vpa) throw new Idle('Enter the UPI ID');
  if (!/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/.test(vpa)) throw new Error('A UPI ID looks like name@bank, for example shop@okhdfcbank.');
  const parts = [`pa=${enc(vpa)}`];
  if (clean(u.name)) parts.push(`pn=${enc(clean(u.name))}`);
  const amt = clean(u.amount);
  if (amt !== '' && amt !== '0') {
    const n = Number(amt);
    if (!isFinite(n) || n <= 0) throw new Error('The amount must be a number above zero, or empty to let the payer type it.');
    parts.push(`am=${n.toFixed(2)}`);
  }
  parts.push('cu=INR');
  if (clean(u.note)) parts.push(`tn=${enc(clean(u.note))}`);
  if (clean(u.ref)) parts.push(`tr=${enc(clean(u.ref))}`);
  return `upi://pay?${parts.join('&')}`;
}
