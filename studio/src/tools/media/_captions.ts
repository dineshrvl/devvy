/**
 * Captions from a transcript, on this device: words, cues, SRT, WebVTT and a plain transcript, for Auto captions
 * and Auto clips. The same rules as the engine's backend/studio/captions.py, which burns the captions in; both are
 * checked against backend/tests/fixtures/captions (captions.test.ts and tests/test_captions_clips.py).
 */

export interface Word { start: number; end: number; text: string; /** Written straight after the word before, with no space (Chinese, Japanese...). */ glue?: boolean }
export interface Segment { start: number; end: number; text: string; words?: Word[] }
export interface Transcript {
  language: string; language_detected?: boolean; model?: string; duration: number; segments: Segment[];
  /** Loudness in dBFS every `level_hop` seconds (Auto clips uses it). */
  levels?: number[]; level_hop?: number; engine?: string;
}
export interface Cue { start: number; end: number; lines: Word[][] }

const SENTENCE_END = /[.!?。！？؟।]['"”’)\]]*$/;
export const endsSentence = (text: string) => SENTENCE_END.test(text);

export function joinWords(words: Word[]): string {
  let text = '';
  for (const w of words) {
    const t = String(w.text ?? '').trim();
    text += w.glue || !text ? t : ` ${t}`;
  }
  return text;
}

const num = (v: unknown, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const r3 = (n: number) => Math.round(n * 1000) / 1000;
/** Round like Python's round(): half to even, so both sides agree on times such as 0.0005. */
const pyRound = (n: number) => { const f = Math.floor(n), d = n - f; return d > 0.5 ? f + 1 : d < 0.5 ? f : f % 2 === 0 ? f : f + 1; };

/** Words for a line with no word times: the span shared out by the length of each word. */
export function spread(text: string, start: number, end: number): Word[] {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return [];
  end = Math.max(end, start + 0.2 * parts.length);
  const weights = parts.map((w) => w.length + 2), total = weights.reduce((a, b) => a + b, 0);
  let t = start;
  return parts.map((w, i) => { const d = (end - start) * weights[i] / total; const out = { start: r3(t), end: r3(t + d), text: w }; t += d; return out; });
}

/** Every word of a transcript in time order. A segment whose text was edited gets its words shared out again. */
export function wordsOf(segments: Segment[]): Word[] {
  const out: Word[] = [];
  for (const seg of segments ?? []) {
    const text = String(seg?.text ?? '').trim();
    const start = num(seg?.start), end = num(seg?.end);
    const words = (seg?.words ?? []).filter((w) => String(w?.text ?? '').trim());
    if (words.length && joinWords(words) === text) {
      for (const w of words) out.push({ start: num(w.start, start), end: num(w.end, end), text: String(w.text).trim(), ...(w.glue ? { glue: true } : {}) });
    } else if (text) out.push(...spread(text, start, end));
  }
  let last = 0;
  for (const w of out) { w.start = Math.max(w.start, last); w.end = Math.max(w.end, w.start + 0.05); last = w.start; }
  return out;
}

/** The words of [start, end), with times from `start` when `shift` is set. */
export function wordsBetween(words: Word[], start: number, end: number, shift = true): Word[] {
  return words.filter((w) => !(w.end <= start + 0.02 || w.start >= end - 0.02))
    .map((w) => { const s = Math.max(w.start, start), e = Math.min(w.end, end); return { ...w, start: r3(shift ? s - start : s), end: r3(shift ? e - start : e) }; });
}

/** Cut words into at most `n` runs of about the same number of characters, in order. */
export function splitEven(words: Word[], n: number): Word[][] {
  n = Math.max(1, Math.min(Math.trunc(n), words.length));
  if (n === 1) return words.length ? [[...words]] : [];
  const target = joinWords(words).length / n;
  const out: Word[][] = [[]];
  words.forEach((w, i) => {
    const cur = out[out.length - 1];
    if (cur.length && out.length < n) {
      const now = joinWords(cur).length, after = joinWords([...cur, w]).length;
      if (Math.abs(now - target) <= Math.abs(after - target) || words.length - i <= n - out.length) out.push([]);
    }
    out[out.length - 1].push(w);
  });
  return out;
}

/** Words on the fewest balanced lines of at most `maxChars`; null when they need more than `maxLines`. */
export function linesOf(words: Word[], maxChars: number, maxLines: number): Word[][] | null {
  for (let k = 1; k <= Math.min(maxLines, words.length); k++) {
    const lines = splitEven(words, k);
    if (lines.every((l) => l.length === 1 || joinWords(l).length <= maxChars)) return lines;
  }
  return null;
}

export interface CueOptions { maxChars?: number; maxLines?: number; maxDuration?: number; pause?: number; minDuration?: number }

/** Group words into cues: phrases end at sentences and pauses, long phrases are shared out evenly, lines are balanced. */
export function buildCues(words: Word[], o: CueOptions = {}): Cue[] {
  const maxChars = Math.max(4, Math.trunc(o.maxChars ?? 32)), maxLines = Math.max(1, Math.trunc(o.maxLines ?? 2));
  const maxDuration = o.maxDuration ?? 6, pause = o.pause ?? 0.8, minDuration = o.minDuration ?? 0.8;
  const phrases: Word[][] = [];
  for (const w of words) {
    const prev = phrases.length ? phrases[phrases.length - 1][phrases[phrases.length - 1].length - 1] : null;
    if (!prev || w.start - prev.end > pause || SENTENCE_END.test(prev.text)) phrases.push([]);
    phrases[phrases.length - 1].push(w);
  }
  const cues: Cue[] = [];
  for (const phrase of phrases) {
    let n = Math.max(1, Math.ceil(joinWords(phrase).length / (maxChars * maxLines)));
    let chunks: Word[][], laid: (Word[][] | null)[];
    for (;;) {
      chunks = splitEven(phrase, n);
      laid = chunks.map((c) => linesOf(c, maxChars, maxLines));
      const fits = chunks.every((c, i) => laid[i] !== null && (c.length === 1 || c[c.length - 1].end - c[0].start <= maxDuration));
      if (fits || n >= phrase.length) break;
      n++;
    }
    chunks.forEach((c, i) => cues.push({ start: c[0].start, end: c[c.length - 1].end, lines: laid[i] ?? [c] }));
  }
  cues.forEach((c, i) => {
    const next = i + 1 < cues.length ? cues[i + 1].start : Infinity;
    const end = Math.max(c.end + 0.25, c.start + minDuration);
    c.end = r3(Math.max(c.end, Math.min(end, next)));
    c.start = r3(c.start);
  });
  return cues;
}

export const cueLines = (c: Cue, upper = false) => c.lines.map((l) => (upper ? joinWords(l).toUpperCase() : joinWords(l)));

export function clock(sec: number, sep = ','): string {
  let ms = Math.max(0, pyRound(sec * 1000));
  const h = Math.floor(ms / 3_600_000); ms -= h * 3_600_000;
  const m = Math.floor(ms / 60_000); ms -= m * 60_000;
  const s = Math.floor(ms / 1000); ms -= s * 1000;
  const p = (v: number, n = 2) => String(v).padStart(n, '0');
  return `${p(h)}:${p(m)}:${p(s)}${sep}${p(ms, 3)}`;
}

export function toSrt(cues: Cue[], upper = false): string {
  const blocks = cues.map((c, i) => `${i + 1}\n${clock(c.start)} --> ${clock(c.end)}\n${cueLines(c, upper).join('\n')}`);
  return blocks.join('\n\n') + (blocks.length ? '\n' : '');
}
const vttText = (l: string) => l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export function toVtt(cues: Cue[], upper = false): string {
  const blocks = cues.map((c) => `${clock(c.start, '.')} --> ${clock(c.end, '.')}\n${cueLines(c, upper).map(vttText).join('\n')}`);
  return 'WEBVTT\n\n' + blocks.join('\n\n') + (blocks.length ? '\n' : '');
}
/** A readable transcript: one segment per line, with its start time when `stamps` is set. */
export function toText(segments: Segment[], stamps = true): string {
  const lines = segments.map((s) => [s, String(s.text ?? '').trim()] as const).filter(([, t]) => t)
    .map(([s, t]) => (stamps ? `[${clock(num(s.start), '.').slice(0, -4)}] ${t}` : t));
  return lines.join('\n') + (lines.length ? '\n' : '');
}

// ---------------------------------------------------------------- style

export type Position = 'bottom' | 'middle' | 'top';
export type HighlightMode = 'none' | 'word' | 'karaoke';
/** What the engine draws (captions.py parse_style). Sizes and margins are % of the picture's height. */
export interface CaptionStyle {
  size: number; position: Position; margin: number; color: string; highlight: string; outline: string;
  box: boolean; box_opacity: number; bold: boolean; uppercase: boolean; mode: HighlightMode; max_chars: number; lines: number;
}
export const DEFAULT_STYLE: CaptionStyle = {
  size: 5, position: 'bottom', margin: 8, color: '#ffffff', highlight: '#ffd400', outline: '#000000',
  box: false, box_opacity: 60, bold: true, uppercase: false, mode: 'none', max_chars: 32, lines: 2,
};
export interface Preset { id: string; name: string; hint: string; style: CaptionStyle }
export const PRESETS: Preset[] = [
  { id: 'classic', name: 'Classic', hint: 'White with a black outline, at the bottom. Reads well on most videos.', style: { ...DEFAULT_STYLE } },
  { id: 'boxed', name: 'Boxed', hint: 'White text on a dark box. The easiest to read over a busy picture.', style: { ...DEFAULT_STYLE, box: true, box_opacity: 65, bold: false } },
  { id: 'shorts', name: 'Bold shorts', hint: 'Large capitals in the middle, the word being said in yellow. The look of Reels, TikTok and Shorts.',
    style: { ...DEFAULT_STYLE, size: 7, position: 'middle', margin: 0, uppercase: true, mode: 'word', max_chars: 16, lines: 2 } },
  { id: 'karaoke', name: 'Karaoke', hint: 'Each word fills with colour as it is said, on a box.',
    style: { ...DEFAULT_STYLE, size: 6, box: true, box_opacity: 55, mode: 'karaoke', highlight: '#4ade80', max_chars: 24 } },
  { id: 'minimal', name: 'Minimal', hint: 'Small, one line, near the bottom edge.', style: { ...DEFAULT_STYLE, size: 4, margin: 5, bold: false, lines: 1, max_chars: 42 } },
];

const hex = (v: unknown, d: string) => (/^#[0-9a-f]{6}$/i.test(String(v ?? '')) ? String(v).toLowerCase() : d);
const clamp = (v: unknown, lo: number, hi: number, d: number) => Math.min(hi, Math.max(lo, num(v, d)));
/** A style from saved state or a preset, every value checked (like parse_style on the engine). */
export function parseStyle(raw: unknown): CaptionStyle {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, d = DEFAULT_STYLE;
  return {
    size: clamp(p.size, 2, 15, d.size), position: (['bottom', 'middle', 'top'] as const).includes(p.position as Position) ? p.position as Position : d.position,
    margin: clamp(p.margin, 0, 45, d.margin), color: hex(p.color, d.color), highlight: hex(p.highlight, d.highlight), outline: hex(p.outline, d.outline),
    box: typeof p.box === 'boolean' ? p.box : d.box, box_opacity: Math.trunc(clamp(p.box_opacity, 0, 100, d.box_opacity)),
    bold: typeof p.bold === 'boolean' ? p.bold : d.bold, uppercase: typeof p.uppercase === 'boolean' ? p.uppercase : d.uppercase,
    mode: (['none', 'word', 'karaoke'] as const).includes(p.mode as HighlightMode) ? p.mode as HighlightMode : d.mode,
    max_chars: Math.trunc(clamp(p.max_chars, 8, 80, d.max_chars)), lines: Math.trunc(clamp(p.lines, 1, 3, d.lines)),
  };
}
export const cuesFor = (words: Word[], s: CaptionStyle) => buildCues(words, { maxChars: s.max_chars, maxLines: s.lines });
/** The preset a style matches, if any. */
export const presetOf = (s: CaptionStyle) => PRESETS.find((p) => (Object.keys(p.style) as (keyof CaptionStyle)[]).every((k) => p.style[k] === s[k]))?.id ?? 'custom';

/** The cue on screen at time t, and the index (within the cue) of the word being said. */
export function cueAt(cues: Cue[], t: number): { cue: Cue; word: number } | null {
  const cue = cues.find((c) => t >= c.start && t < c.end);
  if (!cue) return null;
  const flat = cue.lines.flat();
  let word = -1;
  flat.forEach((w, i) => { if (t >= (i === 0 ? cue.start : w.start)) word = i; });
  return { cue, word };
}

// ---------------------------------------------------------------- speech models and languages

export type ModelId = 'tiny' | 'base' | 'small';
export const MODELS: { id: ModelId; name: string; addon: string; mb: number; about: string }[] = [
  { id: 'tiny', name: 'Tiny', addon: 'whisper-tiny', mb: 32, about: 'Fastest. Good for clear speech.' },
  { id: 'base', name: 'Base', addon: 'whisper-base', mb: 60, about: 'More accurate, about twice as slow.' },
  { id: 'small', name: 'Small', addon: 'whisper-small', mb: 190, about: 'Most accurate; best for accents and noise. Slowest.' },
];
export const ENGINE_ADDON = 'whispercpp';

/** The languages Whisper knows, by code. */
export const LANGUAGES: [string, string][] = [
  ['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['it', 'Italian'], ['pt', 'Portuguese'], ['nl', 'Dutch'],
  ['hi', 'Hindi'], ['ar', 'Arabic'], ['zh', 'Chinese'], ['ja', 'Japanese'], ['ko', 'Korean'], ['ru', 'Russian'], ['uk', 'Ukrainian'],
  ['pl', 'Polish'], ['tr', 'Turkish'], ['sv', 'Swedish'], ['da', 'Danish'], ['no', 'Norwegian'], ['fi', 'Finnish'], ['cs', 'Czech'],
  ['el', 'Greek'], ['he', 'Hebrew'], ['id', 'Indonesian'], ['ms', 'Malay'], ['th', 'Thai'], ['vi', 'Vietnamese'], ['tl', 'Tagalog'],
  ['ro', 'Romanian'], ['hu', 'Hungarian'], ['bg', 'Bulgarian'], ['hr', 'Croatian'], ['sr', 'Serbian'], ['sk', 'Slovak'], ['sl', 'Slovenian'],
  ['ca', 'Catalan'], ['eu', 'Basque'], ['gl', 'Galician'], ['cy', 'Welsh'], ['ga', 'Irish'], ['is', 'Icelandic'], ['et', 'Estonian'],
  ['lv', 'Latvian'], ['lt', 'Lithuanian'], ['fa', 'Persian'], ['ur', 'Urdu'], ['bn', 'Bengali'], ['ta', 'Tamil'], ['te', 'Telugu'],
  ['mr', 'Marathi'], ['gu', 'Gujarati'], ['kn', 'Kannada'], ['ml', 'Malayalam'], ['pa', 'Punjabi'], ['ne', 'Nepali'], ['si', 'Sinhala'],
  ['sw', 'Swahili'], ['af', 'Afrikaans'], ['am', 'Amharic'], ['yo', 'Yoruba'], ['zu', 'Zulu'], ['so', 'Somali'], ['ha', 'Hausa'],
  ['az', 'Azerbaijani'], ['kk', 'Kazakh'], ['uz', 'Uzbek'], ['ka', 'Georgian'], ['hy', 'Armenian'], ['mn', 'Mongolian'], ['km', 'Khmer'],
  ['lo', 'Lao'], ['my', 'Burmese'], ['jw', 'Javanese'], ['su', 'Sundanese'], ['mt', 'Maltese'], ['mk', 'Macedonian'], ['bs', 'Bosnian'],
  ['sq', 'Albanian'], ['be', 'Belarusian'], ['la', 'Latin'], ['haw', 'Hawaiian'], ['yue', 'Cantonese'],
];
export const languageName = (code: string) => LANGUAGES.find(([c]) => c === code)?.[1] ?? code;
export const LANGUAGE_CHOICES = [{ value: 'auto', label: 'Detect automatically' }, ...[...LANGUAGES].sort((a, b) => a[1].localeCompare(b[1])).map(([value, label]) => ({ value, label }))];

/** "1:05.3" for a time on a list. */
export function stampOf(sec: number): string {
  const s = Math.max(0, sec), m = Math.floor(s / 60), rest = s - m * 60;
  const h = Math.floor(m / 60);
  const ss = rest.toFixed(1).padStart(4, '0');
  return h ? `${h}:${String(m % 60).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Put edited text back into a segment, keeping word times when the words are unchanged. */
export function editSegment(seg: Segment, text: string): Segment {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (seg.words && joinWords(seg.words) === clean) return { ...seg, text: clean };
  const words = seg.words ?? [];
  const parts = clean.split(' ').filter(Boolean);
  // Same number of words: keep each word's time, change its text.
  if (words.length && parts.length === words.length && !words.some((w) => w.glue)) return { ...seg, text: clean, words: words.map((w, i) => ({ ...w, text: parts[i] })) };
  return { ...seg, text: clean, words: spread(clean, seg.start, seg.end) };
}
