/** Subtitle files: read SRT and WebVTT, write either, shift and stretch their timing, and lay cues out for drawing. Pure. */

export interface Cue { start: number; end: number; text: string; /** WebVTT cue settings such as "line:10% align:start", kept when writing VTT. */ settings?: string; id?: string }
export interface Parsed { format: 'srt' | 'vtt'; cues: Cue[]; warnings: string[] }

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?/;
const ARROW = /^\s*((?:\d+:)?\d{1,2}:\d{1,2}(?:[.,]\d{1,3})?)\s*-->\s*((?:\d+:)?\d{1,2}:\d{1,2}(?:[.,]\d{1,3})?)(.*)$/;

/** "00:01:05,250" or "1:05.25" to seconds; NaN when it is not a time. */
export function parseTime(text: string): number {
  const m = TIME.exec(text.trim());
  if (!m) return NaN;
  const ms = m[4] ? Number(m[4].padEnd(3, '0')) : 0;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + ms / 1000;
}

/** Seconds to "00:01:05,250" (SRT) or "00:01:05.250" (WebVTT). Rounded to the millisecond; never negative. */
export function formatTime(sec: number, format: 'srt' | 'vtt'): string {
  const total = Math.max(0, Math.round(sec * 1000));
  const ms = total % 1000, s = Math.floor(total / 1000) % 60, m = Math.floor(total / 60000) % 60, h = Math.floor(total / 3600000);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(h)}:${p(m)}:${p(s)}${format === 'srt' ? ',' : '.'}${p(ms, 3)}`;
}

/** Guess the format from the text: a WEBVTT header, or the comma SRT uses in times. */
export function detectFormat(text: string): 'srt' | 'vtt' {
  return /^﻿?\s*WEBVTT/.test(text) ? 'vtt' : 'srt';
}

/**
 * Read an SRT or WebVTT file. Tolerant of what real files contain: a byte-order mark, Windows line endings, missing
 * cue numbers, dots or commas in times, times without hours, and WebVTT NOTE, STYLE and REGION blocks (skipped).
 * Cues come back sorted by start time.
 */
export function parseSubtitles(text: string): Parsed {
  const format = detectFormat(text);
  const warnings: string[] = [];
  const cues: Cue[] = [];
  const blocks = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/);
  let skipped = 0;
  for (const block of blocks) {
    const lines = block.split('\n');
    while (lines.length && !lines[0].trim()) lines.shift();
    if (!lines.length) continue;
    if (/^(WEBVTT|NOTE|STYLE|REGION)\b/.test(lines[0]) && !lines.some((l) => ARROW.test(l))) continue;
    const at = lines.findIndex((l) => ARROW.test(l));
    if (at < 0 || at > 1) { skipped++; continue; }
    const m = ARROW.exec(lines[at])!;
    const start = parseTime(m[1]), end = parseTime(m[2]);
    const body = lines.slice(at + 1).join('\n').replace(/\s+$/, '');
    if (!isFinite(start) || !isFinite(end)) { skipped++; continue; }
    if (!body.trim()) continue;                                   // an empty cue shows nothing
    const cue: Cue = { start, end: Math.max(end, start), text: body };
    const settings = m[3].trim();
    if (settings) cue.settings = settings;
    if (at === 1 && lines[0].trim() && !/^\d+$/.test(lines[0].trim())) cue.id = lines[0].trim();
    cues.push(cue);
  }
  if (skipped) warnings.push(`${skipped} block${skipped === 1 ? '' : 's'} could not be read as a cue and ${skipped === 1 ? 'was' : 'were'} left out.`);
  if (cues.some((c) => c.end <= c.start)) warnings.push('Some cues end at or before the time they start; they will not be shown.');
  cues.sort((a, b) => a.start - b.start || a.end - b.end);
  return { format, cues, warnings };
}

/** Markup the two formats share (<i>, <b>, <u>) is kept; everything else is removed or, for a WebVTT voice tag, turned into a "Name: " prefix. */
export function convertMarkup(text: string, to: 'srt' | 'vtt'): string {
  let out = text.replace(/\{\\[^}]*\}/g, '');                    // ASS override tags some SRT files carry, such as {\an8}
  out = out.replace(/<v(?:\.[^\s>]*)?\s+([^>]+)>/g, (_, name: string) => `${name.trim()}: `).replace(/<\/v>/g, '');
  out = out.replace(/<\d+:\d{2}(?::\d{2})?[.,]\d{1,3}>/g, '');   // karaoke timestamps
  out = out.replace(/<\/?(?:c|lang|ruby|rt)(?:\.[^\s>]*)?(?:\s[^>]*)?>/g, '');
  out = out.replace(/<(\/?)([ibu])(?:\.[^\s>]*)?>/g, '<$1$2>');
  if (to === 'vtt') out = out.replace(/<\/?font[^>]*>/gi, '').replace(/-->/g, '->');
  return out;
}

export function toSrt(cues: Cue[]): string {
  return cues.filter((c) => c.end > c.start).map((c, i) => `${i + 1}\n${formatTime(c.start, 'srt')} --> ${formatTime(c.end, 'srt')}\n${convertMarkup(c.text, 'srt')}\n`).join('\n');
}

export function toVtt(cues: Cue[]): string {
  const body = cues.filter((c) => c.end > c.start).map((c) => `${c.id ? `${c.id}\n` : ''}${formatTime(c.start, 'vtt')} --> ${formatTime(c.end, 'vtt')}${c.settings ? ` ${c.settings}` : ''}\n${convertMarkup(c.text, 'vtt')}\n`).join('\n');
  return `WEBVTT\n\n${body}`;
}

export const serialise = (cues: Cue[], format: 'srt' | 'vtt') => (format === 'vtt' ? toVtt(cues) : toSrt(cues));

export interface Retime {
  /** Seconds added to every time. Negative moves the subtitles earlier. */
  offset?: number;
  /** Stretch factor applied before the offset, about `anchor`. 25 / 23.976 makes subtitles timed for 25 fps fit a 23.976 fps video. */
  scale?: number;
  /** Only cues that start at or after this time are moved (seconds). */
  from?: number;
  /** Only cues that start before this time are moved (seconds). 0 or less means to the end. */
  to?: number;
}

/** Shift and stretch cue times. Cues pushed wholly before zero are dropped; one straddling zero starts at zero. */
export function retime(cues: Cue[], r: Retime): { cues: Cue[]; dropped: number; moved: number } {
  const offset = r.offset ?? 0, scale = r.scale ?? 1, from = r.from ?? 0, to = r.to && r.to > 0 ? r.to : Infinity;
  if (!(scale > 0) || !isFinite(scale)) throw new Error('The speed factor must be greater than zero.');
  if (!isFinite(offset)) throw new Error('Enter a shift in seconds.');
  let dropped = 0, moved = 0;
  const out: Cue[] = [];
  for (const c of cues) {
    if (c.start < from || c.start >= to) { out.push({ ...c }); continue; }
    const start = c.start * scale + offset, end = c.end * scale + offset;
    if (end <= 0) { dropped++; continue; }
    moved++;
    out.push({ ...c, start: Math.max(0, start), end });
  }
  out.sort((a, b) => a.start - b.start || a.end - b.end);
  return { cues: out, dropped, moved };
}

/** The offset and stretch that move two cues to two known times (line the first and a late cue up with the speech, the rest follows). */
export function retimeFromTwoPoints(a: { from: number; to: number }, b: { from: number; to: number }): { scale: number; offset: number } {
  if (Math.abs(b.from - a.from) < 1e-6) throw new Error('Choose two different cues, as far apart as possible.');
  const scale = (b.to - a.to) / (b.from - a.from);
  if (!(scale > 0)) throw new Error('The second point must stay after the first.');
  return { scale, offset: a.to - a.from * scale };
}

/** Frame-rate pairs people need when subtitles were timed for a different release of the same film. */
export const FPS_PRESETS: { value: string; label: string; scale: number }[] = [
  { value: '1', label: 'No change', scale: 1 },
  { value: '23.976-25', label: 'Timed for 23.976 fps, video is 25 fps (PAL speed-up)', scale: 23.976 / 25 },
  { value: '25-23.976', label: 'Timed for 25 fps, video is 23.976 fps', scale: 25 / 23.976 },
  { value: '24-25', label: 'Timed for 24 fps, video is 25 fps', scale: 24 / 25 },
  { value: '25-24', label: 'Timed for 25 fps, video is 24 fps', scale: 25 / 24 },
  { value: '23.976-24', label: 'Timed for 23.976 fps, video is 24 fps', scale: 23.976 / 24 },
  { value: '24-23.976', label: 'Timed for 24 fps, video is 23.976 fps', scale: 24 / 23.976 },
];

/** Cues on screen at time `t`. `cues` must be sorted by start (as the parser returns them). */
export function cuesAt(cues: Cue[], t: number): Cue[] {
  // Binary search for the first cue starting after t, then walk back: overlapping cues are rare and short.
  let lo = 0, hi = cues.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (cues[mid].start <= t) lo = mid + 1; else hi = mid; }
  const out: Cue[] = [];
  for (let i = lo - 1; i >= 0 && i >= lo - 12; i--) if (cues[i].end > t) out.unshift(cues[i]);
  return out;
}

export interface Run { text: string; italic: boolean; bold: boolean; underline: boolean }

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&nbsp;': ' ', '&lrm;': '', '&rlm;': '', '&quot;': '"', '&#39;': "'" };
const unescape = (s: string) => s.replace(/&(?:amp|lt|gt|nbsp|lrm|rlm|quot|#39);/g, (e) => ENTITIES[e] ?? e);

/** A cue's text as lines of styled runs, for drawing. Unknown tags are dropped. */
export function cueLines(text: string): Run[][] {
  const lines: Run[][] = [[]];
  let italic = 0, bold = 0, underline = 0;
  const src = convertMarkup(text, 'srt').replace(/<\/?font[^>]*>/gi, '');
  const re = /<(\/?)([ibu])>|\n|[^<\n]+|</g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (m[0] === '\n') { lines.push([]); continue; }
    if (m[2]) {
      const d = m[1] ? -1 : 1;
      if (m[2] === 'i') italic = Math.max(0, italic + d); else if (m[2] === 'b') bold = Math.max(0, bold + d); else underline = Math.max(0, underline + d);
      continue;
    }
    const piece = unescape(m[0]);
    if (piece) lines[lines.length - 1].push({ text: piece, italic: italic > 0, bold: bold > 0, underline: underline > 0 });
  }
  return lines.filter((l) => l.some((r) => r.text.trim()));
}

/** A cue's text with all markup removed. */
export const plainText = (text: string): string => cueLines(text).map((l) => l.map((r) => r.text).join('')).join('\n');

/** Break lines that are wider than `maxWidth` at spaces. `measure` returns the width of a run in pixels. */
export function wrapRuns(lines: Run[][], maxWidth: number, measure: (r: Run) => number): Run[][] {
  const out: Run[][] = [];
  for (const line of lines) {
    let row: Run[] = [], width = 0;
    for (const run of line) {
      // Split into words that keep their trailing space, so joined rows read exactly like the source.
      for (const word of run.text.match(/\S+\s*|\s+/g) ?? []) {
        const piece = { ...run, text: word }, w = measure({ ...piece, text: word.replace(/\s+$/, '') });
        if (row.length && width + w > maxWidth) {
          row[row.length - 1] = { ...row[row.length - 1], text: row[row.length - 1].text.replace(/\s+$/, '') };
          out.push(row); row = []; width = 0;
        }
        if (!row.length && !word.trim()) continue;                // no leading space on a wrapped row
        const last = row[row.length - 1];
        if (last && last.italic === piece.italic && last.bold === piece.bold && last.underline === piece.underline) last.text += word; else row.push(piece);
        width += measure(piece);
      }
    }
    if (row.length) { row[row.length - 1] = { ...row[row.length - 1], text: row[row.length - 1].text.replace(/\s+$/, '') }; out.push(row); }
  }
  return out;
}

export interface SubStyle {
  /** Text height as a fraction of the video height. 0.05 is the size most players use. */
  size: number;
  color: string;
  outline: string;
  /** Distance of the block from the bottom (or top) edge, as a fraction of the height. */
  margin: number;
  position: 'bottom' | 'top';
  /** A dark box behind the text instead of only an outline. */
  box: boolean;
  bold: boolean;
}
export const DEFAULT_STYLE: SubStyle = { size: 0.05, color: '#ffffff', outline: '#000000', margin: 0.05, position: 'bottom', box: false, bold: false };

type Ctx2D = Pick<CanvasRenderingContext2D, 'font' | 'fillStyle' | 'strokeStyle' | 'lineWidth' | 'lineJoin' | 'textBaseline' | 'measureText' | 'fillText' | 'strokeText' | 'fillRect'>;
const fontOf = (r: Pick<Run, 'italic' | 'bold'>, px: number, bold: boolean) => `${r.italic ? 'italic ' : ''}${r.bold || bold ? '700' : '500'} ${px}px "Helvetica Neue", Helvetica, Arial, "Noto Sans", sans-serif`;

/** Where every run of the cues on screen goes, in pixels, for a frame of the given size. Pure once `measure` is supplied. */
export function layoutCues(cues: Cue[], width: number, height: number, style: SubStyle, measure: (r: Run, px: number) => number): { px: number; rows: { x: number; y: number; width: number; runs: (Run & { x: number; width: number })[] }[] } {
  const px = Math.max(8, Math.round(height * style.size));
  const lineHeight = Math.round(px * 1.25);
  const all = cues.flatMap((c) => wrapRuns(cueLines(c.text), width * 0.9, (r) => measure(r, px)));
  const block = all.length * lineHeight;
  const top = style.position === 'top' ? Math.round(height * style.margin) : Math.round(height - height * style.margin - block);
  const rows = all.map((runs, i) => {
    const widths = runs.map((r) => measure(r, px));
    const total = widths.reduce((a, b) => a + b, 0);
    let x = (width - total) / 2;
    const placed = runs.map((r, k) => { const at = { ...r, x, width: widths[k] }; x += widths[k]; return at; });
    return { x: (width - total) / 2, y: top + i * lineHeight, width: total, runs: placed };
  });
  return { px, rows };
}

/** Draw the cues that are on screen at `t` onto a frame. Used for the burned-in export on this device. */
export function drawCues(ctx: Ctx2D, cues: Cue[], t: number, width: number, height: number, style: SubStyle = DEFAULT_STYLE): boolean {
  const now = cuesAt(cues, t);
  if (!now.length) return false;
  const measure = (r: Run, px: number) => { ctx.font = fontOf(r, px, style.bold); return ctx.measureText(r.text).width; };
  const { px, rows } = layoutCues(now, width, height, style, measure);
  ctx.textBaseline = 'top'; ctx.lineJoin = 'round';
  if (style.box) {
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    const pad = px * 0.3;
    for (const row of rows) ctx.fillRect(row.x - pad, row.y - pad * 0.3, row.width + pad * 2, px * 1.25);
  }
  for (const row of rows) for (const run of row.runs) {
    ctx.font = fontOf(run, px, style.bold);
    if (!style.box) { ctx.strokeStyle = style.outline; ctx.lineWidth = Math.max(2, px * 0.14); ctx.strokeText(run.text, run.x, row.y); }
    ctx.fillStyle = style.color; ctx.fillText(run.text, run.x, row.y);
    if (run.underline) ctx.fillRect(run.x, row.y + px * 1.05, run.width, Math.max(1, px * 0.06));
  }
  return true;
}

/** ffmpeg's `force_style` text for the same look, so the backend and device exports match. */
export function assStyle(style: SubStyle, videoHeight: number): string {
  const bgr = (hex: string) => { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex); return m ? `&H00${m[3]}${m[2]}${m[1]}`.toUpperCase() : '&H00FFFFFF'; };
  // libass sizes text against a 288-line script unless told otherwise, whatever the real video height is.
  const size = Math.max(6, Math.round(288 * style.size * 1.2)), margin = Math.max(0, Math.round(288 * style.margin));
  void videoHeight;
  return [`FontSize=${size}`, `PrimaryColour=${bgr(style.color)}`, `OutlineColour=${bgr(style.outline)}`, `BorderStyle=${style.box ? 3 : 1}`, `Outline=${style.box ? 1 : 1.2}`, 'Shadow=0',
    `Alignment=${style.position === 'top' ? 8 : 2}`, `MarginV=${margin}`, `Bold=${style.bold ? 1 : 0}`].join(',');
}

/** Counts and problems worth telling the user about before they export. */
export function subtitleStats(cues: Cue[]): { count: number; first: number; last: number; overlaps: number; longest: number; cps: number } {
  let overlaps = 0, longest = 0, chars = 0, shown = 0;
  cues.forEach((c, i) => {
    if (i > 0 && c.start < cues[i - 1].end - 1e-6) overlaps++;
    const plain = plainText(c.text);
    longest = Math.max(longest, ...plain.split('\n').map((l) => l.length));
    chars += plain.replace(/\s+/g, ' ').length; shown += Math.max(0, c.end - c.start);
  });
  return { count: cues.length, first: cues[0]?.start ?? 0, last: cues.reduce((m, c) => Math.max(m, c.end), 0), overlaps, longest, cps: shown > 0 ? chars / shown : 0 };
}
