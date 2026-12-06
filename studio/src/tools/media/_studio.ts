/** Pure helpers for the audio and video editor screens. */
export type StudioTool = 'trim' | 'fade' | 'silence' | 'join';
export const STUDIO_BY_SLUG: Record<string, StudioTool> = { 'audio-trimmer': 'trim', 'audio-fade': 'fade', 'remove-silence': 'silence', 'audio-joiner': 'join' };

/** Move one item of a list to a new position, returning a new list. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length || to < 0 || to >= list.length || from === to) return list;
  const out = list.slice();
  const [item] = out.splice(from, 1);
  out.splice(to, 0, item);
  return out;
}

/** Where each file after the first begins in the joined audio (seconds), matching how the join overlaps or spaces them. */
export function joinMarkers(clips: { seconds: number; name: string }[], gap: number, crossfade: number): { time: number; label: string }[] {
  const out: { time: number; label: string }[] = [];
  let at = 0;
  clips.forEach((c, k) => {
    if (k > 0) out.push({ time: at, label: c.name });
    const last = k === clips.length - 1;
    const overlap = !last && !(gap > 0) ? Math.min(Math.max(0, crossfade), c.seconds / 2, clips[k + 1].seconds / 2) : 0;
    at += c.seconds + (last ? 0 : Math.max(0, gap)) - overlap;
  });
  return out;
}

// ---------------------------------------------------------------- video crop and trim

export interface Rect { x: number; y: number; w: number; h: number }
export const ASPECTS: { value: string; label: string; ratio: number | null }[] = [
  { value: 'free', label: 'Free', ratio: null }, { value: 'original', label: 'Original', ratio: -1 }, { value: '16:9', label: '16:9 (widescreen)', ratio: 16 / 9 },
  { value: '9:16', label: '9:16 (Reels, Shorts, TikTok)', ratio: 9 / 16 }, { value: '1:1', label: '1:1 (square)', ratio: 1 }, { value: '4:5', label: '4:5 (Instagram portrait)', ratio: 4 / 5 },
  { value: '4:3', label: '4:3', ratio: 4 / 3 }, { value: '3:2', label: '3:2', ratio: 3 / 2 }, { value: '21:9', label: '21:9 (cinema)', ratio: 21 / 9 },
];
export function aspectRatio(value: string, width: number, height: number): number | null {
  const a = ASPECTS.find((x) => x.value === value);
  return !a || a.ratio === null ? null : a.ratio === -1 ? width / height : a.ratio;
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Keep a crop rectangle inside the frame, on whole even pixels (video encoders need even sizes), optionally at a fixed shape. */
export function fitRect(r: Rect, width: number, height: number, ratio: number | null = null): Rect {
  const maxW = even(width) > width ? even(width) - 2 : even(width), maxH = even(height) > height ? even(height) - 2 : even(height);
  let w = Math.min(maxW, Math.max(2, r.w)), h = Math.min(maxH, Math.max(2, r.h));
  if (ratio) {
    if (w / h > ratio) w = h * ratio; else h = w / ratio;
    if (w > maxW) { w = maxW; h = w / ratio; }
    if (h > maxH) { h = maxH; w = h * ratio; }
  }
  w = Math.min(maxW, even(w)); h = Math.min(maxH, even(h));
  const x = Math.min(width - w, Math.max(0, Math.round(r.x))), y = Math.min(height - h, Math.max(0, Math.round(r.y)));
  return { x, y, w, h };
}

/** The largest centred rectangle of a given shape. */
export function centredRect(width: number, height: number, ratio: number | null): Rect {
  if (!ratio) return fitRect({ x: 0, y: 0, w: width, h: height }, width, height);
  const w = Math.min(width, height * ratio), h = w / ratio;
  return fitRect({ x: (width - w) / 2, y: (height - h) / 2, w, h }, width, height, ratio);
}

export type Grip = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/** Apply a drag of (dx, dy) video pixels to a crop rectangle by one of its grips. */
export function dragRect(start: Rect, grip: Grip, dx: number, dy: number, width: number, height: number, ratio: number | null): Rect {
  if (grip === 'move') return fitRect({ ...start, x: Math.min(width - start.w, Math.max(0, start.x + dx)), y: Math.min(height - start.h, Math.max(0, start.y + dy)) }, width, height);
  let x0 = start.x, y0 = start.y, x1 = start.x + start.w, y1 = start.y + start.h;
  if (grip.includes('w')) x0 = Math.min(x1 - 2, Math.max(0, x0 + dx));
  if (grip.includes('e')) x1 = Math.max(x0 + 2, Math.min(width, x1 + dx));
  if (grip.includes('n')) y0 = Math.min(y1 - 2, Math.max(0, y0 + dy));
  if (grip.includes('s')) y1 = Math.max(y0 + 2, Math.min(height, y1 + dy));
  let w = x1 - x0, h = y1 - y0;
  if (ratio) {
    // Side grips set one dimension; corner grips follow whichever moved further.
    if (grip === 'n' || grip === 's') w = h * ratio; else if (grip === 'e' || grip === 'w') h = w / ratio;
    else if (w / h > ratio) h = w / ratio; else w = h * ratio;
    const roomW = grip.includes('w') ? x1 : grip.includes('e') ? width - x0 : width, roomH = grip.includes('n') ? y1 : grip.includes('s') ? height - y0 : height;
    if (w > roomW) { w = roomW; h = w / ratio; }
    if (h > roomH) { h = roomH; w = h * ratio; }
    if (grip.includes('w')) x0 = x1 - w; else if (grip === 'n' || grip === 's') x0 = Math.min(width - w, Math.max(0, start.x + (start.w - w) / 2));
    if (grip.includes('n')) y0 = y1 - h; else if (grip === 'e' || grip === 'w') y0 = Math.min(height - h, Math.max(0, start.y + (start.h - h) / 2));
  }
  const out = fitRect({ x: x0, y: y0, w, h }, width, height, ratio);
  // Rounding to even pixels must not move the edge opposite the one being dragged.
  if (grip.includes('w')) out.x = Math.max(0, Math.round(x1) - out.w);
  if (grip.includes('n')) out.y = Math.max(0, Math.round(y1) - out.h);
  return out;
}

/** Snap a time to the nearest frame boundary. */
export function snapToFrame(t: number, fps: number, duration: number): number {
  if (!(fps > 0)) return Math.min(duration, Math.max(0, t));
  return Math.min(duration, Math.max(0, Math.round(t * fps) / fps));
}
/** "00:01:05:12" timecode (hours:minutes:seconds:frames). */
export function timecode(t: number, fps: number): string {
  const f = fps > 0 ? fps : 30, total = Math.round(Math.max(0, t) * f), per = Math.round(f);
  const frame = total % per, s = Math.floor(total / per);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}:${p(frame)}`;
}

/** How many thumbnails fit across a timeline: one per thumbnail width, between 6 and 40. */
export function stripCount(laneWidth: number, height: number, aspect: number): number {
  const each = Math.max(8, height * (aspect > 0 && isFinite(aspect) ? aspect : 16 / 9));
  return Math.min(40, Math.max(6, Math.round(laneWidth / each)));
}
