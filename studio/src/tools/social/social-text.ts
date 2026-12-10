import { withMerged } from '~/tools/_shared/fold';
import { defineTool, type Mode } from '~/core/types';
import { text } from '~/tools/_shared/files';
import { HASHTAG_PLATFORMS, suggestHashtags } from './_hashtags';

/* ---------- counting ---------- */

/** User-perceived characters, so an emoji or an accented letter counts once. */
export function graphemes(s: string): string[] {
  const Seg = (Intl as any).Segmenter;
  if (Seg) return Array.from(new Seg(undefined, { granularity: 'grapheme' }).segment(s), (x: any) => x.segment as string);
  return Array.from(s);
}
export const charCount = (s: string) => graphemes(s.normalize('NFC')).length;

const URL_RE = /https?:\/\/[^\s<>"']+/gi;
const EMOJI_RE = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;
const single = (cp: number) => cp <= 4351 || (cp >= 8192 && cp <= 8205) || (cp >= 8208 && cp <= 8223) || (cp >= 8242 && cp <= 8247);
/** Length the way X counts a post: every link is 23, emoji and CJK characters are 2, most other characters are 1. */
export function xLength(s: string): number {
  let total = 0;
  const rest = s.normalize('NFC').replace(URL_RE, () => { total += 23; return ''; });
  for (const g of graphemes(rest)) {
    if (EMOJI_RE.test(g)) { total += 2; continue; }
    for (const ch of g) total += single(ch.codePointAt(0)!) ? 1 : 2;
  }
  return total;
}
/** Mastodon counts every link as 23 characters and everything else per character. */
export function linkAdjustedLength(s: string): number {
  let total = 0;
  const rest = s.normalize('NFC').replace(URL_RE, () => { total += 23; return ''; });
  return total + graphemes(rest).length;
}

const GSM7 = new Set("@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà");
const GSM7_EXT = new Set('^{}\\[~]|€');
/** Whether a text fits the GSM-7 alphabet, and how many units it uses (extension characters take two). */
export function smsInfo(s: string): { gsm: boolean; units: number; perPart: number; parts: number } {
  let units = 0, gsm = true;
  for (const ch of s) { if (GSM7.has(ch)) units += 1; else if (GSM7_EXT.has(ch)) units += 2; else { gsm = false; break; } }
  if (!gsm) units = s.length; // UCS-2 counts UTF-16 units
  const single = gsm ? 160 : 70, multi = gsm ? 153 : 67;
  return { gsm, units, perPart: units <= single ? single : multi, parts: units <= single ? (units ? 1 : 0) : Math.ceil(units / multi) };
}
/** Length against the one-part SMS limit of 160: text outside GSM-7 is scaled so that 70 units fill the part. */
export function smsLength(s: string): number { const i = smsInfo(s); return i.gsm ? i.units : Math.ceil((i.units * 160) / 70); }

export interface Platform { name: string; limit: number; count: (s: string) => number; note?: string; fold?: number }
/** Most hashtags Instagram accepts on a post or reel. Lowered from 30 to 5 on 19 December 2025 (Instagram / @mosseri). */
export const INSTAGRAM_HASHTAG_LIMIT = 5;
/*
 * Limits checked on 2026-12-06. Sources:
 *  - X: 280, weighted counting, links 23 (docs.x.com "Counting characters"); Premium long posts 25,000 (help.x.com "About X Premium").
 *  - Bluesky: 300 graphemes (app.bsky.feed.post lexicon). Mastodon: 500 by default, links 23 (docs.joinmastodon.org).
 *  - Threads: 500 per post; text attachment up to 10,000 since September 2025 (about.fb.com, Threads API docs).
 *  - Instagram: caption 2,200, bio 150 (Instagram Help Centre); hashtags capped at 5 per post since 19 December 2025.
 *  - Facebook: 63,206 per post (Meta). LinkedIn: post 3,000 (LinkedIn Help / Posts API); comment 1,250, headline 220 and
 *    About 2,600 are what the LinkedIn editor enforces.
 *  - TikTok: 4,000 in the app; 2,200 UTF-16 units through the Content Posting API (developers.tiktok.com).
 *  - YouTube: title 100, description 5,000 (YouTube Data API reference, snippet.title / snippet.description).
 *  - Pinterest: title 100, description 800 (help.pinterest.com "Review Pin specs").
 *  - Reddit title 300; Discord 2,000 (4,000 with Nitro); Telegram 4,096, media caption 1,024.
 *  - SMS: 160 GSM-7 characters or 70 UCS-2 in one part (3GPP TS 23.038).
 */
export const PLATFORMS: Platform[] = [
  { name: 'X post', limit: 280, count: xLength, note: 'Links count as 23, emoji as 2' },
  { name: 'X post (Premium)', limit: 25000, count: xLength, note: 'Links count as 23, emoji as 2', fold: 280 },
  { name: 'Bluesky post', limit: 300, count: charCount },
  { name: 'Threads post', limit: 500, count: charCount, note: 'Up to 5 links' },
  { name: 'Threads text attachment', limit: 10000, count: charCount, note: 'Attached to a text-only post' },
  { name: 'Mastodon post', limit: 500, count: linkAdjustedLength, note: 'Links count as 23. Servers can raise the limit' },
  { name: 'Instagram caption', limit: 2200, count: charCount, note: `Up to ${INSTAGRAM_HASHTAG_LIMIT} hashtags`, fold: 125 },
  { name: 'Instagram bio', limit: 150, count: charCount },
  { name: 'Facebook post', limit: 63206, count: charCount },
  { name: 'LinkedIn post', limit: 3000, count: charCount, fold: 210 },
  { name: 'LinkedIn comment', limit: 1250, count: charCount },
  { name: 'LinkedIn headline', limit: 220, count: charCount },
  { name: 'LinkedIn About', limit: 2600, count: charCount },
  { name: 'TikTok caption', limit: 4000, count: charCount, note: 'In the app' },
  { name: 'TikTok caption (scheduling tools)', limit: 2200, count: (s) => s.length, note: 'Posting API limit, counted in UTF-16 units' },
  { name: 'YouTube title', limit: 100, count: charCount },
  { name: 'YouTube description', limit: 5000, count: charCount },
  { name: 'Pinterest pin title', limit: 100, count: charCount },
  { name: 'Pinterest pin description', limit: 800, count: charCount },
  { name: 'Reddit title', limit: 300, count: charCount },
  { name: 'Discord message', limit: 2000, count: charCount, note: '4,000 with Nitro' },
  { name: 'Telegram message', limit: 4096, count: charCount },
  { name: 'Telegram media caption', limit: 1024, count: charCount },
  { name: 'SMS (one part)', limit: 160, count: smsLength, note: 'Emoji or non-Latin text lowers this to 70' },
];

/* ---------- hashtags ---------- */

const TAG_RE = /(^|[^\p{L}\p{N}_&/])#([\p{L}\p{N}_]+)/gu;
/** Hashtags in the order they appear. Tags made only of digits are not hashtags on any platform. */
export function findHashtags(s: string): string[] {
  return Array.from(s.matchAll(TAG_RE), (m) => m[2]).filter((t) => !/^\d+$/.test(t)).map((t) => `#${t}`);
}
export type TagStyle = 'camel' | 'lower' | 'keep';
/** "content marketing" -> "#ContentMarketing". Returns '' when nothing usable is left. */
export function toHashtag(phrase: string, style: TagStyle = 'camel'): string {
  const words = phrase.normalize('NFC').replace(/['’`]/g, '').split(/[^\p{L}\p{N}_]+/u).filter(Boolean);
  if (!words.length) return '';
  const joined = style === 'lower' ? words.join('').toLowerCase()
    : style === 'keep' ? words.join('')
    : words.map((w) => w.charAt(0).toUpperCase() + (w === w.toUpperCase() && w.length > 3 && words.length > 1 ? w.slice(1).toLowerCase() : w.slice(1))).join('');
  return /^\d+$/.test(joined) ? '' : `#${joined}`;
}
export function formatHashtags(src: string, o: { style?: TagStyle; sort?: 'none' | 'az' | 'short'; limit?: number } = {}): string[] {
  const items = /[\n,;]/.test(src) ? src.split(/[\n,;]+/) : src.split(/\s+/);
  const seen = new Set<string>(), out: string[] = [];
  for (const item of items) {
    const tag = toHashtag(item, o.style ?? 'camel');
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase()); out.push(tag);
  }
  if (o.sort === 'az') out.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  if (o.sort === 'short') out.sort((a, b) => a.length - b.length || a.localeCompare(b));
  return o.limit && o.limit > 0 ? out.slice(0, o.limit) : out;
}

/* ---------- line breaks ---------- */

export const SEPARATORS: Record<string, { label: string; char: string }> = {
  braille: { label: 'Invisible blank (U+2800)', char: '⠀' },
  zwsp: { label: 'Zero-width space (U+200B)', char: '​' },
  dot: { label: 'Visible dot', char: '.' },
  dash: { label: 'Visible dash', char: '-' },
};
/**
 * Keep blank lines on platforms that collapse them: every empty line gets a separator character, and
 * trailing spaces are removed because a space before a line break also makes some apps drop the break.
 */
export function preserveBreaks(src: string, sep = '⠀', maxBlank = 0): string {
  const lines = src.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/[ \t ]+$/g, ''));
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  const out: string[] = [];
  let run = 0;
  for (const l of lines) {
    const blank = !l.trim() || l === sep;
    run = blank ? run + 1 : 0;
    if (blank && maxBlank > 0 && run > maxBlank) continue;
    out.push(blank ? sep : l);
  }
  return out.join('\n');
}

export interface CaptionOptions { tidy?: boolean; keepBreaks?: boolean; sep?: string; tags?: 'leave' | 'end' | 'separate'; spacer?: number; maxTags?: number }
export function formatCaption(src: string, o: CaptionOptions = {}): { caption: string; hashtags: string[]; removed: number } {
  let lines = src.replace(/\r\n?/g, '\n').split('\n');
  if (o.tidy !== false) lines = lines.map((l) => l.replace(/[ \t ]{2,}/g, ' ').replace(/\s+([,.!?;:])(?=\s|$)/g, '$1').trim());
  let moved: string[] = [];
  if (o.tags && o.tags !== 'leave') {
    const isTagLine = (l: string) => { const t = l.trim(); return !!t && t.split(/\s+/).every((w) => /^#[\p{L}\p{N}_]+$/u.test(w)); };
    moved = lines.filter(isTagLine).flatMap((l) => l.trim().split(/\s+/));
    lines = lines.filter((l) => !isTagLine(l));
  }
  const seen = new Set<string>();
  moved = moved.filter((t) => (seen.has(t.toLowerCase()) ? false : (seen.add(t.toLowerCase()), true)));
  const before = moved.length;
  if (o.maxTags && o.maxTags > 0) moved = moved.slice(0, o.maxTags);
  let body = lines.join('\n').trim();
  if (o.tidy !== false) body = body.replace(/\n{3,}/g, '\n\n');
  const sep = o.sep ?? '⠀';
  if (o.tags === 'end' && moved.length) {
    const n = o.spacer ?? 1;
    body = body ? body + (n > 1 ? '\n' + '.\n'.repeat(n) : '\n\n') + moved.join(' ') : moved.join(' ');
  }
  if (o.keepBreaks !== false) body = preserveBreaks(body, sep);
  return { caption: body, hashtags: o.tags === 'separate' ? moved : findHashtags(body), removed: before - moved.length };
}

/* ---------- thread splitter ---------- */

export type Numbering = 'none' | 'slash' | 'paren' | 'dot';
export interface ThreadOptions { limit: number; numbering?: Numbering; position?: 'end' | 'start'; count?: (s: string) => number }
const label = (style: Numbering, i: number, n: number) => (style === 'slash' ? `${i}/${n}` : style === 'paren' ? `(${i}/${n})` : style === 'dot' ? `${i}.` : '');

/** Cut one post of at most `room` characters from the front of `rest`, at a paragraph, sentence or word boundary. */
function take(rest: string, room: number, count: (s: string) => number): [string, string] {
  if (count(rest) <= room) return [rest, ''];
  let word = -1, sentence = -1, para = -1;
  const re = /\s+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rest))) {
    if (m.index === 0) continue;
    if (count(rest.slice(0, m.index)) > room) break;
    word = m.index;
    if (/\n\s*\n/.test(m[0])) para = m.index;
    else if (/[.!?…]["'”’)\]]*$/.test(rest.slice(Math.max(0, m.index - 4), m.index))) sentence = m.index;
  }
  if (word < 0) {
    // One unbroken run longer than a whole post (a very long word or link): cut it by characters.
    const g = graphemes(rest);
    let n = Math.min(g.length, room);
    while (n > 1 && count(g.slice(0, n).join('')) > room) n--;
    return [g.slice(0, n).join(''), g.slice(n).join('')];
  }
  const cut = para >= word * 0.4 ? para : sentence >= word * 0.5 ? sentence : word;
  return [rest.slice(0, cut), rest.slice(cut).replace(/^\s+/, '')];
}

export function splitThread(src: string, o: ThreadOptions): string[] {
  const count = o.count ?? charCount, style = o.numbering ?? 'slash', atStart = o.position === 'start';
  const body = src.replace(/\r\n?/g, '\n').trim();
  if (!body) return [];
  if (!(o.limit >= 10)) throw new Error('The character limit must be at least 10.');
  if (count(body) <= o.limit) return [body];
  for (let digits = 1; digits <= 5; digits++) {
    // Reserve room for the widest possible counter, then check the post count still fits that width.
    const widest = label(style, 10 ** digits - 1, 10 ** digits - 1);
    const room = o.limit - (widest ? count(widest) + 1 : 0);
    if (room < 5) throw new Error('The limit is too small to fit the numbering. Raise the limit or turn numbering off.');
    const parts: string[] = [];
    let rest = body;
    while (rest) { const [head, tail] = take(rest, room, count); parts.push(head.trim()); rest = tail; if (parts.length > 99999) break; }
    if (String(parts.length).length <= digits) {
      return parts.map((p, i) => { const l = label(style, i + 1, parts.length); return !l ? p : atStart ? `${l} ${p}` : `${p} ${l}`; });
    }
  }
  throw new Error('This text is too long to split.');
}

const LONG = `Shipping a small tool taught me more than any big launch. Here is what I would tell myself a year ago.

First, pick a problem you have every week. If you only meet it twice a year you will not notice when your fix is wrong. I built a converter I needed daily and found three bugs in the first afternoon, simply because I kept using it.

Second, write down what "done" means before you start. Mine was one sentence: paste text in, get clean text out, no settings required. Every feature request since then gets measured against that sentence.

Third, show it to one person early. Not a crowd. One person who will tell you the truth and who has the problem too. Their first confused click is worth more than a hundred polite likes.

Finally, keep notes as you go. Half of this thread came from a text file I updated at the end of each day. Details: https://example.com/notes`;

const CAPTION = `Slow mornings, strong coffee   and a sketchbook .


Three things I learned this week:
1. Start before you feel ready
2. Finish small things

#design #illustration
#sketchbook #Design`;

const PRESETS: Record<string, [string, number]> = { x: ['X · 280', 280], bluesky: ['Bluesky · 300', 300], threads: ['Threads · 500', 500], mastodon: ['Mastodon · 500', 500], linkedin: ['LinkedIn · 3,000', 3000], custom: ['Custom limit', 0] };
const sepChoices = Object.entries(SEPARATORS).map(([value, v]) => ({ value, label: v.label }));

const ALL_MODES: Mode[] = [
    { id: 'social-character-counter', name: 'Character limits',
      help: {
        summary: 'Checks a post against the length limits of the major platforms at once, counting the way each platform does. Use it before posting the same text in several places.',
        steps: [
          'Type or paste the post.',
          'Read the Platforms table: Status says whether it fits, and Remaining how many characters are left.',
          'Open "Text stats" for words, hashtags, links, emoji and SMS parts.',
        ],
        example: { input: 'We just shipped dark mode 🌙 Read how we built it in a weekend: https://example.com/blog/dark-mode #buildinpublic #design', output: 'Characters 120\nLength on X 110\nX post: Fits, 170 remaining', note: 'X counts the link as 23 characters whatever its real length, and the emoji as 2.' },
        notes: [
          'Platforms count differently. X counts every link as 23 and each emoji or Chinese, Japanese or Korean character as 2. Mastodon counts links as 23. Most others count each visible character once, so an emoji is one.',
          '"In the feed" says whether the post is cut off behind a "more" link: after about 125 characters on Instagram, 210 on LinkedIn and 280 for long X posts.',
          'An SMS holds 160 characters in the basic alphabet, or 70 once it contains an emoji or non-Latin letters. Longer messages are sent in parts of 153 or 67.',
          'The limits are built into the app and were last checked in December 2026. Platforms change them, so confirm on the platform if a post is close to the limit.',
          'Spaces and blank lines at the very start and end of the text are not counted.',
        ],
      },
      description: 'Compare a post against the length limits of the major platforms.', keywords: ['character count', 'tweet length', 'post length', 'twitter', 'instagram', 'linkedin'],
      inputs: [{ id: 'src', kind: 'code', label: 'Post text', language: 'plaintext', sample: 'We just shipped dark mode 🌙 Read how we built it in a weekend: https://example.com/blog/dark-mode #buildinpublic #design' }],
      options: [{ id: 'show', label: 'Show', kind: 'select', default: 'all', choices: [{ value: 'all', label: 'All platforms' }, { value: 'over', label: 'Over the limit' }, { value: 'fits', label: 'Fits' }], help: 'Filters the table to the platforms where the text is too long, or to those where it fits.' }],
      run: (ctx) => {
        const s = text(ctx).trim();
        const rows = PLATFORMS.map((p) => { const used = p.count(s), left = p.limit - used; return { p, used, left }; })
          .filter((r) => ctx.opt.show === 'all' || (ctx.opt.show === 'over' ? r.left < 0 : r.left >= 0))
          .map(({ p, used, left }) => [p.name, p.limit, used, left, left < 0 ? `Over by ${-left}` : 'Fits', p.fold ? (used > p.fold ? `Cut off after ${p.fold}` : 'Shown in full') : '', p.note ?? '']);
        const tags = findHashtags(s), links = s.match(URL_RE) ?? [];
        return { kind: 'multi', parts: [
          { title: 'Platforms', output: { kind: 'table', columns: ['Platform', 'Limit', 'Used', 'Remaining', 'Status', 'In the feed', 'How it counts'], rows, filename: 'character-limits.csv' } },
          { title: 'Text stats', output: { kind: 'kv', hero: true, rows: [
            { label: 'Characters', value: String(charCount(s)), hint: 'An emoji counts as one' },
            { label: 'Length on X', value: String(xLength(s)) },
            { label: 'Words', value: String(s.split(/\s+/).filter(Boolean).length) }, { label: 'Lines', value: String(s.split('\n').length) },
            { label: 'Hashtags', value: tags.length ? `${tags.length}: ${tags.join(' ')}` : '0' },
            { label: 'Mentions', value: String((s.match(/(^|[^\w@])@\w+/g) ?? []).length) }, { label: 'Links', value: String(links.length) },
            { label: 'Emoji', value: String(graphemes(s).filter((g) => EMOJI_RE.test(g)).length) },
            { label: 'UTF-8 bytes', value: String(new TextEncoder().encode(s).length) },
            (() => { const m = smsInfo(s); return { label: 'SMS', value: `${m.parts} part${m.parts === 1 ? '' : 's'}`, hint: `${m.units} units, ${m.gsm ? 'GSM-7' : 'Unicode (UCS-2)'} encoding, ${m.perPart} per part` }; })(),
          ] } },
        ] };
      } },

    { id: 'caption-formatter', name: 'Caption formatter',
      help: {
        summary: 'Cleans up a caption for Instagram and similar apps: fixes stray spaces, keeps your blank lines from being removed when you post, and gathers the hashtags at the end or takes them out for the first comment.',
        steps: [
          'Paste the caption, with hashtags on their own lines.',
          'Choose what to do with the hashtag lines.',
          'Copy the Caption tab into the app. If you took the hashtags out, copy "First comment" and post it as a comment.',
          'Open Check for the length and the part shown before "more".',
        ],
        notes: [
          'Only lines made up entirely of hashtags are moved. Hashtags inside a sentence stay where they are.',
          'Among the hashtags that are moved, repeats are removed (ignoring capitals) and any beyond "Most hashtags to keep" are dropped. Check reports how many were dropped.',
          'Blank lines are kept by putting an invisible character on each one. It adds one character per line to the length. If an app shows it as a box or strips it, choose a visible dot or dash.',
          'Tidy spacing removes double spaces, spaces before punctuation, and runs of more than one blank line.',
          'The length is checked against Instagram\'s 2,200-character caption limit.',
        ],
      },
      description: 'Tidy a caption, keep its line breaks and organise the hashtags.', keywords: ['instagram caption', 'caption spacing', 'hashtags', 'clean caption'],
      inputs: [{ id: 'src', kind: 'code', label: 'Caption', language: 'plaintext', sample: CAPTION }],
      options: [
        { id: 'tidy', label: 'Tidy spacing', kind: 'toggle', default: true, help: 'Removes double spaces, stray spaces before punctuation and extra blank lines.' },
        { id: 'keep', label: 'Keep blank lines', kind: 'toggle', default: true, help: 'Puts an invisible character on empty lines so apps do not collapse them.' },
        { id: 'sep', label: 'Blank line character', kind: 'select', default: 'braille', choices: sepChoices, showIf: (o) => !!o.keep },
        { id: 'tags', label: 'Hashtag lines', kind: 'select', default: 'end', choices: [{ value: 'leave', label: 'Leave where they are' }, { value: 'end', label: 'Group at the end' }, { value: 'separate', label: 'Take out for the first comment' }], help: 'Only lines made up entirely of hashtags are moved. Hashtags inside sentences stay put.' },
        { id: 'spacer', label: 'Dot lines before hashtags', kind: 'range', min: 1, max: 6, default: 1, showIf: (o) => o.tags === 'end', help: '1 leaves a single blank line. More adds a column of dots to push the hashtags down.' },
        { id: 'max', label: 'Most hashtags to keep', kind: 'number', default: INSTAGRAM_HASHTAG_LIMIT, min: 0, help: 'Instagram has allowed 5 per post since December 2025 (it was 30). Use 0 for no cap.', showIf: (o) => o.tags !== 'leave' },
      ],
      run: (ctx) => {
        const { opt } = ctx;
        const r = formatCaption(text(ctx), { tidy: opt.tidy, keepBreaks: opt.keep, sep: SEPARATORS[opt.sep]?.char, tags: opt.tags, spacer: opt.spacer, maxTags: Number(opt.max) || 0 });
        const n = charCount(r.caption), all = opt.tags === 'separate' ? r.hashtags : findHashtags(r.caption);
        const stats = { kind: 'kv' as const, rows: [
          { label: 'Characters', value: `${n} of 2,200`, hint: n > 2200 ? `Over the Instagram limit by ${n - 2200}` : 'Within the Instagram caption limit' },
          { label: 'Shown before "more"', value: graphemes(r.caption).slice(0, 125).join('').split('\n')[0] },
          { label: 'Hashtags', value: `${all.length}${all.length > INSTAGRAM_HASHTAG_LIMIT ? ` (Instagram allows ${INSTAGRAM_HASHTAG_LIMIT})` : ''}` },
          ...(r.removed ? [{ label: 'Hashtags dropped by the cap', value: String(r.removed) }] : []),
          { label: 'Lines', value: String(r.caption.split('\n').length) },
        ] };
        return { kind: 'multi', parts: [
          { title: 'Caption', output: { kind: 'code', value: r.caption, filename: 'caption.txt' } },
          ...(opt.tags === 'separate' ? [{ title: 'First comment', output: { kind: 'code' as const, value: r.hashtags.join(' '), filename: 'hashtags.txt' } }] : []),
          { title: 'Check', output: stats },
        ] };
      } },

    { id: 'line-break-formatter', name: 'Line break keeper',
      help: {
        summary: 'Keeps the blank lines in a post on apps that remove them, such as Instagram captions and bios. It puts an invisible character on each empty line so the app treats the line as not empty.',
        steps: [
          'Paste the post with the blank lines where you want them.',
          'Copy the Formatted tab and paste it into the app.',
        ],
        example: { input: 'First paragraph.\n\nSecond paragraph.', output: 'First paragraph.\n⠀\nSecond paragraph.', note: 'The middle line holds an invisible blank character (U+2800), so it only looks empty.' },
        notes: [
          'Spaces at the ends of lines are removed too, because a space before a line break makes some apps drop the break.',
          'Blank lines at the very start and end of the text are removed.',
          'Each protected line adds one character to the length of the post.',
          'If an app strips the invisible character or shows it as a box, choose the visible dot or dash.',
          'Screen readers may announce the invisible character. For the most accessible post, use a visible dot or fewer blank lines.',
        ],
      },
      description: 'Keep blank lines in Instagram, LinkedIn and other posts that collapse them.', keywords: ['instagram line breaks', 'invisible character', 'blank line', 'spacing', 'linkedin formatting'],
      inputs: [{ id: 'src', kind: 'code', label: 'Post text', language: 'plaintext', sample: 'First paragraph of the post. \n\nSecond paragraph, after a blank line.\n\n\nThird paragraph, after two blank lines.' }],
      options: [
        { id: 'sep', label: 'Blank line character', kind: 'select', default: 'braille', choices: sepChoices, help: 'The invisible blank works in Instagram captions and bios. Use a visible mark if an app strips it.' },
        { id: 'blankMax', label: 'Most blank lines in a row', kind: 'range', min: 0, max: 5, default: 0, help: '0 keeps as many as you typed.' },
      ],
      run: (ctx) => {
        const out = preserveBreaks(text(ctx), SEPARATORS[ctx.opt.sep]?.char ?? '⠀', ctx.opt.blankMax);
        const sep = SEPARATORS[ctx.opt.sep]?.char ?? '⠀';
        return { kind: 'multi', parts: [
          { title: 'Formatted', output: { kind: 'code', value: out, filename: 'post.txt' } },
          { title: 'Check', output: { kind: 'kv', rows: [
            { label: 'Blank lines protected', value: String(out.split('\n').filter((l) => l === sep).length) },
            { label: 'Characters', value: String(charCount(out)), hint: 'Each protected line adds one character' },
            { label: 'Lines', value: String(out.split('\n').length) },
          ] } },
        ] };
      } },

    { id: 'hashtag-formatter', name: 'Hashtag formatter',
      help: {
        summary: 'Turns a list of words and phrases into clean hashtags: spaces and punctuation are removed, each word gets a capital letter, and duplicates are dropped.',
        steps: [
          'Type the phrases, one per line or separated by commas.',
          'Choose the capitals style, the layout and the order.',
          'Copy the Hashtags tab.',
        ],
        example: { input: 'content marketing, small business\nbehind the scenes\n#Content Marketing\nUX design\ndon\'t quit, 2025 goals', output: '#ContentMarketing #SmallBusiness #BehindTheScenes #UXDesign #DontQuit #2025Goals', note: 'The second "Content Marketing" is a duplicate and is left out.' },
        notes: [
          'If the text has no commas, semicolons or line breaks, every word becomes its own hashtag.',
          'Letters and digits from any language and underscores are kept; everything else is removed. A phrase made only of digits is skipped, because a hashtag needs a letter.',
          'Short all-capital words such as UX stay as typed. Longer all-capital words inside a phrase are lowered after the first letter.',
          'This formats the words you give it. It does not suggest hashtags or check how popular they are.',
        ],
      },
      description: 'Turn words and phrases into clean, unique hashtags.', keywords: ['hashtag generator', 'camelcase hashtags', 'tags', 'dedupe hashtags'],
      inputs: [{ id: 'src', kind: 'code', label: 'Words or phrases', language: 'plaintext', placeholder: 'One phrase per line, or separated by commas', sample: 'content marketing, small business\nbehind the scenes\n#Content Marketing\nUX design\ndon\'t quit, 2025 goals' }],
      options: [
        { id: 'style', label: 'Capitals', kind: 'select', default: 'camel', choices: [{ value: 'camel', label: 'CamelCase' }, { value: 'lower', label: 'lowercase' }, { value: 'keep', label: 'As typed' }], help: 'CamelCase hashtags are easier to read and work better with screen readers.' },
        { id: 'layout', label: 'Layout', kind: 'select', default: 'space', choices: [{ value: 'space', label: 'One line' }, { value: 'line', label: 'One per line' }], help: 'One line is ready to paste into a post. One per line is easier to review or keep in a list.' },
        { id: 'sort', label: 'Order', kind: 'select', default: 'none', choices: [{ value: 'none', label: 'As entered' }, { value: 'az', label: 'A to Z' }, { value: 'short', label: 'Shortest first' }] },
        { id: 'limit', label: 'Most hashtags', kind: 'number', default: 0, min: 0, help: '0 means no cap. Instagram has allowed 5 per post since December 2025 (it was 30); TikTok and LinkedIn have no fixed cap.' },
      ],
      run: (ctx) => {
        const tags = formatHashtags(text(ctx), { style: ctx.opt.style, sort: ctx.opt.sort, limit: Number(ctx.opt.limit) || 0 });
        if (!tags.length) throw new Error('No usable words were found. Hashtags need at least one letter.');
        const value = tags.join(ctx.opt.layout === 'line' ? '\n' : ' ');
        return { kind: 'multi', parts: [
          { title: `Hashtags (${tags.length})`, output: { kind: 'code', value, filename: 'hashtags.txt' } },
          { title: 'Lengths', output: { kind: 'table', columns: ['Hashtag', 'Characters'], rows: tags.map((t) => [t, charCount(t)]), filename: 'hashtags.csv' } },
          { title: 'Check', output: { kind: 'kv', rows: [{ label: 'Hashtags', value: String(tags.length) }, { label: 'Total characters', value: String(charCount(value)), hint: 'Including the spaces between them' }] } },
        ] };
      } },

    { id: 'hashtag-helper', name: 'Caption and hashtag helper',
      description: 'Hashtags suggested from your caption, and checks against the platform\'s limits, ready to copy.',
      keywords: ['hashtag suggestions', 'hashtag ideas', 'caption checker', 'instagram hashtags', 'reel caption', 'linkedin hashtags', 'caption helper'],
      help: {
        summary: 'Reads your caption and suggests hashtags from its own words and from a built-in list of common topics (food, travel, small business, students and more), then checks the caption and hashtags against the platform\'s limits and puts them together ready to copy.',
        steps: ['Write or paste the caption.', 'Pick the platform; add any words the post is about but does not say.', 'Copy the Ready to post tab, or pick tags from Suggestions.'],
        notes: [
          'Everything happens on this device. It does not look anything up, so it cannot tell which hashtags are trending or how many posts use them.',
          'Specific tags (#PuneCafe) usually do better than very broad ones (#Food). Edit the suggestions to fit.',
        ],
      },
      inputs: [{ id: 'src', kind: 'code', label: 'Caption', language: 'plaintext', placeholder: 'Write your caption', sample: 'New on the menu this week: masala chai cake! Baked fresh every morning in our little Pune cafe. Come try a slice with your evening chai.' }],
      options: [
        { id: 'platform', label: 'Platform', kind: 'select', default: 'instagram', choices: Object.entries(HASHTAG_PLATFORMS).map(([value, p]) => ({ value, label: p.platform })) },
        { id: 'extra', label: 'Also about', kind: 'text', default: '', placeholder: 'pune, bakery', help: 'Words the post is about but the caption does not say.' },
        { id: 'count', label: 'Hashtags to add', kind: 'number', default: 0, min: 0, max: 30, help: '0 uses the platform\'s usual number.' },
      ],
      run: (ctx) => {
        const caption = text(ctx).trim();
        if (!caption) throw new Error('Write a caption first.');
        const plan = HASHTAG_PLATFORMS[String(ctx.opt.platform)] ?? HASHTAG_PLATFORMS.instagram;
        const s = suggestHashtags(caption, String(ctx.opt.extra ?? ''));
        const already = findHashtags(caption);
        const want = Math.max(0, (Number(ctx.opt.count) || plan.limit) - already.length);
        const extraTags = String(ctx.opt.extra ?? '').split(/[,\n]+/).map((x) => toHashtag(x.trim())).filter(Boolean);
        const pickFrom = [...extraTags, ...s.fromWords.slice(0, 3), ...s.fromTopics, ...s.fromWords.slice(3)];
        const picked: string[] = [];
        for (const t of pickFrom) if (picked.length < want && !picked.some((p) => p.toLowerCase() === t.toLowerCase()) && !already.some((a) => a.toLowerCase() === t.toLowerCase())) picked.push(t);
        const ready = picked.length ? `${caption}\n\n${picked.join(' ')}` : caption;
        const total = already.length + picked.length;
        const firstLine = caption.split('\n')[0];
        return { kind: 'multi', parts: [
          { title: 'Ready to post', output: { kind: 'code', value: ready, filename: 'caption.txt' } },
          { title: 'Suggestions', output: { kind: 'code', value: [
            extraTags.length ? `Your words: ${extraTags.join(' ')}` : '',
            s.fromWords.length ? `From the caption: ${s.fromWords.join(' ')}` : '',
            s.fromTopics.length ? `Topics (${s.topics.slice(0, 3).join(', ')}): ${s.fromTopics.join(' ')}` : 'No common topic recognised: try the Also about box.',
          ].filter(Boolean).join('\n\n'), filename: 'hashtags.txt' } },
          { title: 'Checks', output: { kind: 'kv', rows: [
            { label: 'Caption length', value: `${charCount(ready).toLocaleString()} / ${plan.captionLimit.toLocaleString()}`, hint: charCount(ready) > plan.captionLimit ? 'Too long for this platform' : 'Fits' },
            { label: 'Hashtags', value: `${total} (${plan.platform}: ${plan.limit})`, hint: total > plan.limit ? 'More than recommended' : plan.advice },
            { label: 'First line', value: `${charCount(firstLine)} characters`, hint: charCount(firstLine) > plan.fold ? `Only about ${plan.fold} characters show before "more": put the hook first` : 'Shows in full before "more"' },
          ] } },
        ] };
      } },

    { id: 'thread-splitter', name: 'Thread splitter',
      help: {
        summary: 'Splits long text into a numbered series of posts (a thread) that each fit a platform\'s character limit, cutting at paragraph, sentence or word boundaries so that no word is broken.',
        steps: [
          'Paste the full text.',
          'Choose the platform, or Custom limit to type your own.',
          'Choose the numbering style and where the number goes.',
          'Copy each post from the Posts tab, where they are separated by lines of ---. Open Lengths to check each one.',
        ],
        notes: [
          'Room for the counter (such as 3/12) is set aside in every post, so posts are a little shorter than the limit.',
          'Lengths are counted the way the platform counts: on X a link is 23 and an emoji 2, and on Mastodon a link is 23.',
          'A cut is made at a paragraph break when one falls reasonably late in the post, otherwise at the end of a sentence, otherwise between words. A single word or link longer than a whole post is cut by characters.',
          'Text that already fits in one post is returned unchanged, with no number.',
          'The posts are not published for you. Paste them into the app one by one.',
        ],
      },
      description: 'Split long text into numbered posts that each fit a character limit, without breaking words.', keywords: ['tweet thread', 'twitter thread', 'split text', 'tweetstorm', 'numbered posts'],
      inputs: [{ id: 'src', kind: 'code', label: 'Long text', language: 'plaintext', sample: LONG }],
      options: [
        { id: 'preset', label: 'Platform', kind: 'select', default: 'x', choices: Object.entries(PRESETS).map(([value, v]) => ({ value, label: v[0] })) },
        { id: 'limit', label: 'Character limit', kind: 'number', default: 280, min: 10, showIf: (o) => o.preset === 'custom' },
        { id: 'numbering', label: 'Numbering', kind: 'select', default: 'slash', help: 'The counter added to each post, so readers can follow the order. Its length is taken off the room for text.', choices: [{ value: 'slash', label: '1/5' }, { value: 'paren', label: '(1/5)' }, { value: 'dot', label: '1.' }, { value: 'none', label: 'None' }] },
        { id: 'position', label: 'Number position', kind: 'select', default: 'end', choices: [{ value: 'end', label: 'End of post' }, { value: 'start', label: 'Start of post' }], showIf: (o) => o.numbering !== 'none' },
      ],
      run: (ctx) => {
        const { opt } = ctx;
        const limit = opt.preset === 'custom' ? Number(opt.limit) : PRESETS[opt.preset][1];
        const count = opt.preset === 'x' ? xLength : opt.preset === 'mastodon' ? linkAdjustedLength : charCount;
        const posts = splitThread(text(ctx), { limit, numbering: opt.numbering, position: opt.position, count });
        return { kind: 'multi', parts: [
          { title: `Posts (${posts.length})`, output: { kind: 'code', value: posts.join('\n\n---\n\n'), filename: 'thread.txt' } },
          { title: 'Lengths', output: { kind: 'table', columns: ['#', 'Characters', 'Remaining', 'Post'], rows: posts.map((p, i) => [i + 1, count(p), limit - count(p), p]), filename: 'thread.csv' } },
        ] };
      } },
];

const CAPTION_MERGE = withMerged(ALL_MODES, { id: 'task', label: 'Do', help: 'Format the caption tidies spacing, keeps blank lines and gathers the hashtags. Only keep blank lines changes nothing else.' }, [
  { id: 'caption-formatter', key: 'caption', label: 'Format the caption' },
  { id: 'line-break-formatter', key: 'breaks', label: 'Only keep blank lines', name: 'Line break keeper' },
]);
const TAGS = withMerged(CAPTION_MERGE.modes, { id: 'task', label: 'Do', help: 'Format turns your words into clean hashtags. Suggest reads a caption and adds hashtags that fit it and the platform.' }, [
  { id: 'hashtag-formatter', key: 'format', label: 'Format words as hashtags' },
  { id: 'hashtag-helper', key: 'suggest', label: 'Suggest hashtags for a caption', name: 'Caption and hashtag helper' },
], { name: 'Hashtags', description: 'Turn words into clean, unique hashtags, or get hashtags suggested from a caption and checked against the platform\'s limits.',
  inputs: [{ id: 'src', kind: 'code', label: 'Words, phrases or a caption', language: 'plaintext', placeholder: 'One phrase per line, or separated by commas; or a caption to suggest hashtags for', sample: 'content marketing, small business\nbehind the scenes\n#Content Marketing\nUX design\ndon\'t quit, 2025 goals' }] });

export default defineTool({
  id: 'social-text', name: 'Social Text', category: 'social', icon: 'MessageSquareText',
  description: 'Check post lengths, format captions and hashtags, keep line breaks and split long text into threads.',
  keywords: ['social media', 'post', 'caption'],
  aliases: [...CAPTION_MERGE.aliases, ...TAGS.aliases],
  modes: TAGS.modes,
});
