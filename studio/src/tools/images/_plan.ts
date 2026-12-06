/** Size planning for resizing: presets, fit modes and where the scaled picture lands. Pure, so it runs in a worker. */
import { resizeTo } from './_geometry';

export const PRESETS: { id: string; label: string; w: number; h: number }[] = [
  { id: 'hd', label: 'HD 1280 x 720', w: 1280, h: 720 }, { id: 'fhd', label: 'Full HD 1920 x 1080', w: 1920, h: 1080 },
  { id: 'qhd', label: 'QHD 2560 x 1440', w: 2560, h: 1440 }, { id: '4k', label: '4K UHD 3840 x 2160', w: 3840, h: 2160 },
  { id: 'ig-square', label: 'Instagram square 1080 x 1080', w: 1080, h: 1080 }, { id: 'ig-portrait', label: 'Instagram portrait 1080 x 1350', w: 1080, h: 1350 },
  { id: 'story', label: 'Story or Reel 1080 x 1920', w: 1080, h: 1920 }, { id: 'og', label: 'Link preview (Open Graph) 1200 x 630', w: 1200, h: 630 },
  { id: 'x-post', label: 'X post 1600 x 900', w: 1600, h: 900 }, { id: 'x-header', label: 'X header 1500 x 500', w: 1500, h: 500 },
  { id: 'yt-thumb', label: 'YouTube thumbnail 1280 x 720', w: 1280, h: 720 }, { id: 'yt-banner', label: 'YouTube banner 2560 x 1440', w: 2560, h: 1440 },
  { id: 'li-banner', label: 'LinkedIn banner 1584 x 396', w: 1584, h: 396 }, { id: 'fb-cover', label: 'Facebook cover 1640 x 624', w: 1640, h: 624 },
  { id: 'avatar', label: 'Profile picture 400 x 400', w: 400, h: 400 }, { id: 'icon', label: 'App icon 512 x 512', w: 512, h: 512 },
  { id: 'email', label: 'Email width 600', w: 600, h: 0 }, { id: 'a4', label: 'A4 at 300 dpi 2480 x 3508', w: 2480, h: 3508 },
  { id: 'letter', label: 'US Letter at 300 dpi 2550 x 3300', w: 2550, h: 3300 }, { id: 'passport', label: 'Passport 2 x 2 in at 300 dpi', w: 600, h: 600 },
];
export const FITS = [
  { value: 'contain', label: 'Fit inside (keep proportions)' }, { value: 'cover', label: 'Fill and crop to the exact size' },
  { value: 'pad', label: 'Fit inside and pad to the exact size' }, { value: 'stretch', label: 'Stretch to the exact size' },
];

export interface ResizeOpts {
  unit?: string; width?: number; height?: number; percent?: number; longest?: number; preset?: string;
  /** contain, cover, pad or stretch. Only matters when both sides are given. */
  fit?: string;
  /** "transparent" or a colour, for pad. */
  pad?: string;
  /** auto (browser smoothing) or a named filter. */
  filter?: string;
  noUp?: boolean; quality?: number;
  /** Older option: false means stretch. */
  keep?: boolean;
}
export interface Plan { outW: number; outH: number; drawW: number; drawH: number; dx: number; dy: number; fit: string; reqW: number; reqH: number }

/** Where the scaled picture goes on the output canvas for each fit mode. Pure. */
export function planResize(w: number, h: number, o: ResizeOpts): Plan {
  let rw = Number(o.width) || 0, rh = Number(o.height) || 0, fit = o.fit ?? (o.keep === false ? 'stretch' : 'contain');
  if (o.unit === 'preset') { const p = PRESETS.find((x) => x.id === o.preset) ?? PRESETS[0]; rw = p.w; rh = p.h; }
  const both = (o.unit === 'pixels' || o.unit === 'preset' || !o.unit) && rw > 0 && rh > 0;
  if (!both) fit = 'contain';
  if (fit === 'stretch') return { outW: Math.round(rw), outH: Math.round(rh), drawW: Math.round(rw), drawH: Math.round(rh), dx: 0, dy: 0, fit, reqW: rw, reqH: rh };
  let t = both ? { w: rw, h: rh } : resizeTo(w, h, { ...o, unit: o.unit === 'preset' ? 'pixels' : o.unit, width: rw, height: rh, keep: true });
  if (both) { const k = fit === 'cover' ? Math.max(rw / w, rh / h) : Math.min(rw / w, rh / h); t = { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) }; }
  if (o.noUp && fit !== 'cover' && (t.w > w || t.h > h)) t = { w, h };
  if (both && (fit === 'cover' || fit === 'pad')) {
    const outW = Math.round(rw), outH = Math.round(rh);
    return { outW, outH, drawW: t.w, drawH: t.h, dx: Math.round((outW - t.w) / 2), dy: Math.round((outH - t.h) / 2), fit, reqW: rw, reqH: rh };
  }
  return { outW: t.w, outH: t.h, drawW: t.w, drawH: t.h, dx: 0, dy: 0, fit: 'contain', reqW: rw, reqH: rh };
}
