/** Teleprompter maths and key handling. Plain functions, tested in teleprompter.test.ts; the screen is _TeleprompterView.tsx. */

/** Words in a script. Cue notes in [square brackets] are shown but not counted, since they are not read aloud. */
export function wordCount(script: string): number {
  return script.replace(/\[[^\]]*\]/g, ' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/** Reading time in seconds at a pace in words per minute. */
export const readingSeconds = (words: number, wpm: number) => (wpm > 0 ? Math.round((words / wpm) * 60) : 0);

/**
 * Scroll speed in pixels per second so the whole script passes the reading line at the chosen pace:
 * the text's height divided by the time it takes to read it.
 */
export function pixelsPerSecond(wpm: number, words: number, textHeight: number): number {
  if (!(wpm > 0) || !(words > 0) || !(textHeight > 0)) return 0;
  return textHeight / ((words / wpm) * 60);
}

/** The pace that matches a scroll speed: the inverse of pixelsPerSecond. */
export const wpmFor = (pxPerSec: number, words: number, textHeight: number) => (textHeight > 0 && words > 0 ? Math.round((pxPerSec * words * 60) / textHeight) : 0);

/** One frame of scrolling: the new position, clamped to the end of the text. */
export const advance = (pos: number, pxPerSec: number, dtMs: number, max: number) => Math.min(Math.max(0, max), Math.max(0, pos + (pxPerSec * dtMs) / 1000));

export const clampWpm = (wpm: number) => Math.round(Math.min(400, Math.max(40, wpm)));
export const SPEED_STEP = 10;

/** "1:05" for 65 seconds, "1:01:05" from an hour. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

export type Action = 'toggle' | 'faster' | 'slower' | 'back' | 'forward' | 'start' | 'end' | 'mirror' | 'fullscreen' | 'stop' | 'bigger' | 'smaller';

/**
 * What a key does. Covers the keyboard and presentation remotes and foot pedals, which send Page Up and Page
 * Down, the arrow keys, B or full stop (blank screen), or F5 and Escape.
 */
export function keyAction(e: { key: string; shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }): Action | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  switch (e.key) {
    case ' ': case 'Spacebar': case 'Enter': case 'k': case 'K': case 'b': case 'B': case '.': return 'toggle';
    case 'ArrowUp': case '+': case '=': return 'faster';
    case 'ArrowDown': case '-': case '_': return 'slower';
    case 'ArrowLeft': case 'PageUp': return 'back';
    case 'ArrowRight': case 'PageDown': return 'forward';
    case 'Home': return 'start';
    case 'End': return 'end';
    case 'm': case 'M': return 'mirror';
    case 'f': case 'F': case 'F5': return 'fullscreen';
    case 'Escape': return 'stop';
    case ']': return 'bigger';
    case '[': return 'smaller';
    default: return null;
  }
}

/** Where Back and Forward jump: to the previous or next paragraph start, given paragraph tops in pixels. */
export function jumpTarget(pos: number, tops: number[], dir: 1 | -1, slack = 4): number {
  if (dir > 0) return tops.find((t) => t > pos + slack) ?? pos;
  const before = tops.filter((t) => t < pos - slack);
  return before.length ? before[before.length - 1] : 0;
}

/** Split a script into paragraphs, keeping cue notes. Empty lines separate paragraphs. */
export const paragraphs = (script: string) => script.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);

export const SAMPLE_SCRIPT = `Hi, and welcome back to the channel. [smile]

Today I am going to show you three ways to get more done in less time, and the last one surprised me.

First: write the plan the night before. It takes five minutes, and you start the day knowing exactly what matters.

Second: put your phone in another room. [pause] I know. It works anyway.

Third: stop at the hard part. When you come back tomorrow, you already know where to start.

That is it for today. If this helped, you know what to do. See you in the next one.`;
