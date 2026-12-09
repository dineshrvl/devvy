import { defineTool, type KvRow, type Output } from '~/core/types';
import { fmt, text } from '~/tools/_shared/files';

const SAMPLE = `The quick brown fox jumps over the lazy dog. The dog does not mind; the dog is asleep.

Is this the the second paragraph? Yes, it is! It has three sentences.

A short last line follows.
The quick brown fox returns in the end.`;

const WORD_RE = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;

export const wordsOf = (s: string): string[] => s.match(WORD_RE) ?? [];
export const linesOf = (s: string): string[] => (s === '' ? [] : s.replace(/\r\n?/g, '\n').split('\n'));
export const paragraphsOf = (s: string): string[] =>
  s.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/).map((p) => p.trim()).filter(Boolean);

const ABBREV = /(?:\b(?:mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|inc|ltd|no|fig|e\.g|i\.e)\.)$/i;
/** Split text into sentences. A sentence ends at . ! ? or an ellipsis followed by white space or the end of the text. */
export function sentencesOf(s: string): string[] {
  const out: string[] = [];
  for (const para of paragraphsOf(s)) {
    let cur = '';
    const parts = para.replace(/\s+/g, ' ').split(/(?<=[.!?…]["'”’)\]]*)\s+/);
    for (const part of parts) {
      cur = cur ? `${cur} ${part}` : part;
      if (ABBREV.test(cur) || /\b\p{Lu}\.$/u.test(cur)) continue;
      out.push(cur);
      cur = '';
    }
    if (cur) out.push(cur);
  }
  return out.filter((x) => /[\p{L}\p{N}]/u.test(x));
}

export function graphemeCount(s: string): number {
  const Seg = (Intl as any).Segmenter;
  if (Seg) { let n = 0; for (const _ of new Seg(undefined, { granularity: 'grapheme' }).segment(s)) n++; return n; }
  return [...s].length;
}

export interface TextCounts {
  characters: number; charactersNoSpaces: number; letters: number; digits: number; spaces: number; punctuation: number;
  bytes: number; words: number; uniqueWords: number; sentences: number; paragraphs: number; lines: number; nonEmptyLines: number;
}
export function countText(s: string): TextCounts {
  const words = wordsOf(s);
  const lines = linesOf(s);
  return {
    characters: graphemeCount(s),
    charactersNoSpaces: graphemeCount(s.replace(/\s/g, '')),
    letters: (s.match(/\p{L}/gu) ?? []).length,
    digits: (s.match(/\p{Nd}/gu) ?? []).length,
    spaces: (s.match(/\s/g) ?? []).length,
    punctuation: (s.match(/\p{P}/gu) ?? []).length,
    bytes: new TextEncoder().encode(s).length,
    words: words.length,
    uniqueWords: new Set(words.map((w) => w.toLowerCase())).size,
    sentences: sentencesOf(s).length,
    paragraphs: paragraphsOf(s).length,
    lines: lines.length,
    nonEmptyLines: lines.filter((l) => l.trim()).length,
  };
}

/** "3 min 20 s" style duration from a number of minutes. */
export function duration(minutes: number): string {
  const total = Math.round(minutes * 60);
  if (total < 60) return `${total} s`;
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), sec = total % 60;
  return [h ? `${h} h` : '', m ? `${m} min` : '', !h && sec ? `${sec} s` : ''].filter(Boolean).join(' ');
}

export const STOP_WORDS = new Set(('a an and are as at be but by for from had has have he her his i if in into is it its me my no not of on or our she so ' +
  'that the their them then there these they this to was we were what when which who will with would you your do does did been than too very can just about over').split(' '));

export function frequency(items: string[]): [string, number][] {
  const m = new Map<string, number>();
  for (const it of items) m.set(it, (m.get(it) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export interface Repeat { word: string; line: number; context: string }
/** Words typed twice in a row, such as "the the". */
export function adjacentRepeats(s: string, caseSensitive = false): Repeat[] {
  const out: Repeat[] = [];
  linesOf(s).forEach((line, i) => {
    const re = new RegExp(WORD_RE.source, 'gu');
    let prev: RegExpExecArray | null = null, m: RegExpExecArray | null;
    while ((m = re.exec(line))) {
      if (prev) {
        const same = caseSensitive ? prev[0] === m[0] : prev[0].toLowerCase() === m[0].toLowerCase();
        const between = line.slice(prev.index + prev[0].length, m.index);
        if (same && /^\s+$/.test(between)) {
          out.push({ word: m[0], line: i + 1, context: line.slice(Math.max(0, prev.index - 20), m.index + m[0].length + 20).trim() });
        }
      }
      prev = m;
    }
  });
  return out;
}

/** Phrases of `size` words that occur at least `min` times. Phrases do not cross sentence ends. */
export function repeatedPhrases(s: string, size: number, min: number): [string, number][] {
  const grams: string[] = [];
  for (const sentence of sentencesOf(s)) {
    const w = wordsOf(sentence).map((x) => x.toLowerCase());
    for (let i = 0; i + size <= w.length; i++) grams.push(w.slice(i, i + size).join(' '));
  }
  return frequency(grams).filter(([, n]) => n >= min);
}

const src = [{ id: 'src', kind: 'code' as const, label: 'Text', sample: SAMPLE }];
const kv = (rows: [string, string | number, string?][], hero = true): Output =>
  ({ kind: 'kv', hero, rows: rows.map(([label, value, hint]): KvRow => ({ label, value: typeof value === 'number' ? fmt(value) : value, hint })) });
const avg = (a: number, b: number) => (b ? a / b : 0);
/** "1 word", "12 words". */
const count = (n: number, unit: string) => `${fmt(n)} ${unit}${n === 1 ? '' : 's'}`;

export default defineTool({
  id: 'text-statistics', name: 'Text Statistics', category: 'text', icon: 'ChartNoAxesColumn',
  description: 'Count words, characters, lines, sentences and paragraphs, estimate reading time and find repeated words and phrases.',
  keywords: ['count', 'length', 'frequency'],
  modes: [
    { id: 'word-counter', name: 'Word count', inputs: src,
      help: {
        summary: 'Counts the words in a text, together with characters, sentences, paragraphs and lines, and estimates how long it takes to read. Use it to check an essay, article or post against a length limit.',
        example: { input: 'The quick brown fox jumps over the lazy dog.\n\nIt was a dark and stormy night.', output: 'Words        16\nUnique words 15\nCharacters   77\nSentences    2\nParagraphs   2' },
        notes: [
          'A word is a run of letters and digits. Apostrophes and hyphens inside a word keep it together, so "don\'t" and "well-known" are one word each, but "3.5" counts as two.',
          'Unique words ignores capital letters, so "The" and "the" are one word.',
          'Languages written without spaces between words, such as Chinese or Japanese, are not counted correctly: a whole run of characters counts as one word.',
          'Reading time assumes 230 words per minute. Use the Reading time tool to set your own speed.',
        ] },
      run: (ctx) => {
        const s = text(ctx), c = countText(s), w = wordsOf(s);
        const longest = w.reduce((a, b) => (b.length > a.length ? b : a), '');
        return kv([['Words', c.words], ['Unique words', c.uniqueWords], ['Characters', c.characters], ['Characters without spaces', c.charactersNoSpaces],
          ['Sentences', c.sentences], ['Paragraphs', c.paragraphs], ['Lines', c.lines],
          ['Average word length', fmt(avg(w.join('').length, w.length), 1), 'characters'], ['Longest word', longest || '-'],
          ['Reading time', duration(c.words / 230), 'at 230 words per minute']]);
      } },
    { id: 'character-counter', name: 'Character count', inputs: src, keywords: ['letters', 'length', 'limit'],
      options: [{ id: 'limit', label: 'Character limit', kind: 'number', default: 280, min: 0, help: 'The result shows how many characters are left, or how far over you are. Set to 0 for no limit.' }],
      help: {
        summary: 'Counts the characters in a text and shows how many are left before a limit, such as the length allowed for a post, a text message or a form field. It also breaks the count down into letters, digits, spaces and punctuation.',
        example: { input: "Hello, world!\nIt is 5 o'clock.", output: 'Characters 30 · Left before the limit 250 · Without spaces 25 · Letters 20 · Digits 1 · Spaces and line breaks 5 · Punctuation 4' },
        notes: [
          'A character is what you see as one symbol. An emoji or an accented letter counts as one, even when it is stored as several code units.',
          'Some services count differently. For example, a few count every link as a fixed length or an emoji as two, so treat the limit as a guide.',
          'Size in UTF-8 is the number of bytes the text takes when saved in the most common text encoding. Use it for limits given in bytes.',
        ] },
      run: (ctx) => {
        const c = countText(text(ctx));
        const limit = Number(ctx.opt.limit) || 0;
        const rows: [string, string | number, string?][] = [['Characters', c.characters], ['Without spaces', c.charactersNoSpaces], ['Letters', c.letters],
          ['Digits', c.digits], ['Spaces and line breaks', c.spaces], ['Punctuation', c.punctuation], ['Size in UTF-8', `${fmt(c.bytes)} bytes`]];
        if (limit > 0) rows.splice(1, 0, [c.characters > limit ? 'Over the limit by' : 'Left before the limit', Math.abs(limit - c.characters), `limit ${fmt(limit)}`]);
        return kv(rows);
      } },
    { id: 'line-counter', name: 'Line count', inputs: src,
      help: {
        summary: 'Counts the lines in a text, how many are empty, and finds the longest line. Use it to check a list, a log or a file with a line-length rule.',
        notes: [
          'A line break at the very end of the text counts as one more, empty, line.',
          'A line with only spaces or tabs counts as empty.',
          'Lines are counted as typed. A long paragraph that wraps on screen is still one line.',
        ] },
      run: (ctx) => {
        const l = linesOf(text(ctx));
        const lens = l.map((x) => graphemeCount(x));
        const longest = lens.indexOf(Math.max(...lens));
        return kv([['Lines', l.length], ['Lines with text', l.filter((x) => x.trim()).length], ['Empty lines', l.filter((x) => !x.trim()).length],
          ['Longest line', count(lens[longest], 'character'), `line ${longest + 1}`], ['Average line length', `${fmt(avg(lens.reduce((a, b) => a + b, 0), l.length), 1)} characters`]]);
      } },
    { id: 'sentence-counter', name: 'Sentence count', inputs: src,
      help: {
        summary: 'Counts the sentences in a text and shows the average, longest and shortest sentence in words, plus how many are questions or exclamations. Use it to spot writing with very long sentences.',
        example: { input: 'Dr. Smith arrived at 3 p.m. He said hello. Is it true? Yes!', output: 'Sentences 4 · Questions 1 · Exclamations 1', note: 'The full stops in "Dr." and "p.m." do not end a sentence.' },
        notes: [
          'A sentence ends at a full stop, question mark, exclamation mark or ellipsis that is followed by a space or the end of a paragraph.',
          'Common abbreviations (Mr., Dr., etc., e.g., i.e. and similar) and single capital initials are not treated as sentence ends. Other abbreviations are, so the count is an estimate.',
          'A paragraph or heading with no closing punctuation counts as one sentence.',
        ] },
      run: (ctx) => {
        const sn = sentencesOf(text(ctx));
        if (!sn.length) return kv([['Sentences', 0]]);
        const wc = sn.map((x) => wordsOf(x).length);
        const hi = wc.indexOf(Math.max(...wc)), lo = wc.indexOf(Math.min(...wc));
        return kv([['Sentences', sn.length], ['Average sentence length', `${fmt(avg(wc.reduce((a, b) => a + b, 0), sn.length), 1)} words`],
          ['Longest sentence', count(wc[hi], 'word'), sn[hi].slice(0, 80)], ['Shortest sentence', count(wc[lo], 'word'), sn[lo].slice(0, 80)],
          ['Questions', sn.filter((x) => /\?["'”’)\]]*$/.test(x)).length], ['Exclamations', sn.filter((x) => /!["'”’)\]]*$/.test(x)).length]]);
      } },
    { id: 'paragraph-counter', name: 'Paragraph count', inputs: src, description: 'Paragraphs are blocks of text separated by an empty line.',
      help: {
        summary: 'Counts the paragraphs in a text and shows their average, longest and shortest length in words. A paragraph is a block of text separated from the next by an empty line.',
        example: { input: 'One paragraph here.\n\nA second one,\nover two lines.\n\nThird.', output: 'Paragraphs          3\nLongest paragraph   6 words\nShortest paragraph  1 word' },
        notes: [
          'Lines that follow each other with no empty line between them belong to the same paragraph. Text that uses one line break per paragraph is counted as a single paragraph.',
          'Headings and list blocks set apart by empty lines count as paragraphs too.',
        ] },
      run: (ctx) => {
        const p = paragraphsOf(text(ctx));
        const wc = p.map((x) => wordsOf(x).length), sc = p.map((x) => sentencesOf(x).length);
        return kv([['Paragraphs', p.length], ['Average words per paragraph', fmt(avg(wc.reduce((a, b) => a + b, 0), p.length), 1)],
          ['Average sentences per paragraph', fmt(avg(sc.reduce((a, b) => a + b, 0), p.length), 1)],
          ['Longest paragraph', count(Math.max(0, ...wc), 'word')], ['Shortest paragraph', count(wc.length ? Math.min(...wc) : 0, 'word')]]);
      } },
    { id: 'reading-time', name: 'Reading time', inputs: src, keywords: ['speaking time', 'minutes'],
      help: {
        summary: 'Estimates how long a text takes to read silently and to speak aloud. Use it to label an article ("4 min read") or to time a speech or presentation.',
        example: { input: 'A text of 460 words', output: 'Reading time 2 min · Speaking time 3 min 32 s · Rounded up 2 min read' },
        notes: [
          'The time is the word count divided by the speed, nothing more. Pictures, tables, pauses and difficult material are not allowed for.',
          '230 words per minute is a typical adult reading speed and 130 a comfortable speaking pace. Change them to match your reader or speaker.',
          '"Rounded up" is the whole number of minutes used on article labels, never less than 1.',
        ] },
      options: [
        { id: 'read', label: 'Reading speed', kind: 'number', default: 230, min: 50, max: 1000, unit: 'wpm' },
        { id: 'speak', label: 'Speaking speed', kind: 'number', default: 130, min: 50, max: 400, unit: 'wpm' },
      ],
      run: (ctx) => {
        const words = wordsOf(text(ctx)).length;
        const read = Math.max(1, Number(ctx.opt.read) || 230), speak = Math.max(1, Number(ctx.opt.speak) || 130);
        return kv([['Reading time', duration(words / read), `${read} words per minute`], ['Speaking time', duration(words / speak), `${speak} words per minute`],
          ['Words', words], ['Rounded up', `${Math.max(1, Math.ceil(words / read))} min read`]]);
      } },
    { id: 'text-analyzer', name: 'Full analysis', inputs: src, keywords: ['word frequency', 'density', 'character frequency'],
      help: {
        summary: 'Gives every count in one place and lists how often each word and each character is used. Use it to find overused words or to check keyword share in an article.',
        example: { input: 'The cat sat on the mat. The cat was happy.', output: 'Words 10, unique words 7 (70% of all words), 2 sentences\nWords table: cat 2 (20%), happy 1, mat 1, sat 1 (common words such as "the" left out)' },
        steps: [
          'Paste the text.',
          'Read the Summary tab for the totals.',
          'Open the Words tab to see each word with its count and its share of all words. The Characters tab does the same for letters and digits.',
        ],
        notes: [
          'Capital letters are ignored in both tables.',
          'Share in the Words table is measured against every word in the text, including the common words that are left out of the list.',
          'The Characters table covers letters and digits only. Spaces and punctuation are not listed.',
          'The list of common words is English only.',
        ] },
      options: [
        { id: 'stop', label: 'Leave out common words', kind: 'toggle', default: true, help: 'Skips words such as "the" and "and" in the word table.' },
        { id: 'minLen', label: 'Shortest word to list', kind: 'number', default: 1, min: 1, max: 20, unit: 'chars', help: 'Words with fewer letters than this are left out of the word table.' },
      ],
      run: (ctx) => {
        const s = text(ctx), c = countText(s);
        const all = wordsOf(s).map((w) => w.toLowerCase());
        const listed = all.filter((w) => w.length >= (Number(ctx.opt.minLen) || 1) && !(ctx.opt.stop && STOP_WORDS.has(w)));
        const chars = [...s.toLowerCase()].filter((ch) => /[\p{L}\p{N}]/u.test(ch));
        const pct = (n: number, of: number) => `${fmt(avg(n * 100, of), 1)}%`;
        return { kind: 'multi', parts: [
          { title: 'Summary', output: kv([['Words', c.words], ['Unique words', c.uniqueWords, `${pct(c.uniqueWords, c.words)} of all words`], ['Characters', c.characters],
            ['Characters without spaces', c.charactersNoSpaces], ['Letters', c.letters], ['Digits', c.digits], ['Punctuation', c.punctuation],
            ['Sentences', c.sentences], ['Paragraphs', c.paragraphs], ['Lines', c.lines],
            ['Average word length', `${fmt(avg(all.join('').length, all.length), 1)} characters`], ['Average sentence length', `${fmt(avg(c.words, c.sentences), 1)} words`],
            ['Reading time', duration(c.words / 230)], ['Speaking time', duration(c.words / 130)], ['Size in UTF-8', `${fmt(c.bytes)} bytes`]]) },
          { title: 'Words', output: { kind: 'table', columns: ['Word', 'Count', 'Share'], filename: 'word-frequency.csv', rows: frequency(listed).map(([w, n]) => [w, n, pct(n, all.length)]) } },
          { title: 'Characters', output: { kind: 'table', columns: ['Character', 'Count', 'Share'], filename: 'character-frequency.csv', rows: frequency(chars).map(([w, n]) => [w, n, pct(n, chars.length)]) } },
        ] };
      } },
    { id: 'duplicate-word-finder', name: 'Duplicate words', inputs: src, description: 'Finds words typed twice in a row and lists the words used most often.',
      help: {
        summary: 'Finds words typed twice in a row by mistake, such as "the the", and lists every word used more than once. Use it for proofreading.',
        example: { input: 'Is this the the second paragraph?', output: 'the · line 1 · Is this the the second paragraph?' },
        notes: [
          'A doubled word is reported only when nothing but spaces separates the two copies and both are on the same line. "the, the" and a repeat across a line break are not reported.',
          'Some doubles are correct English, for example "had had" or "that that". Check each one.',
          'The second tab lists all repeated words, common ones such as "the" included.',
        ] },
      options: [
        { id: 'cs', label: 'Match case', kind: 'toggle', help: 'When on, "The the" is not a repeat and "The" and "the" are counted separately.' },
        { id: 'min', label: 'List words used at least', kind: 'number', default: 2, min: 2, unit: 'times' },
      ],
      run: (ctx) => {
        const s = text(ctx);
        const rep = adjacentRepeats(s, !!ctx.opt.cs);
        const words = wordsOf(s).map((w) => (ctx.opt.cs ? w : w.toLowerCase()));
        const many = frequency(words).filter(([, n]) => n >= Math.max(2, Number(ctx.opt.min) || 2));
        return { kind: 'multi', parts: [
          { title: `Twice in a row (${rep.length})`, output: { kind: 'table', columns: ['Word', 'Line', 'Where'], rows: rep.map((r) => [r.word, r.line, r.context]), filename: 'doubled-words.csv' } },
          { title: `Used more than once (${many.length})`, output: { kind: 'table', columns: ['Word', 'Count'], rows: many, filename: 'repeated-words.csv' } },
        ] };
      } },
    { id: 'repeated-phrase-finder', name: 'Repeated phrases', inputs: src, keywords: ['n-gram', 'overused'],
      help: {
        summary: 'Lists groups of words that appear together more than once. Use it to catch phrases you lean on too often in an essay or article.',
        example: { input: 'The quick brown fox jumps. The quick brown fox returns.', output: 'brown fox 2\nquick brown 2\nthe quick 2', note: 'Set "Words per phrase" to 4 to see "the quick brown fox" as one phrase.' },
        notes: [
          'Only phrases of exactly the chosen length are listed. A repeated four-word phrase also shows up as several overlapping shorter ones at smaller settings.',
          'Capital letters and punctuation inside a sentence are ignored. A phrase never runs across the end of a sentence.',
          'Common words are not filtered out, so short settings list phrases such as "of the".',
        ] },
      options: [
        { id: 'size', label: 'Words per phrase', kind: 'range', default: 2, min: 2, max: 8 },
        { id: 'min', label: 'Used at least', kind: 'number', default: 2, min: 2, unit: 'times' },
      ],
      run: (ctx) => ({ kind: 'table', columns: ['Phrase', 'Count'], filename: 'repeated-phrases.csv',
        rows: repeatedPhrases(text(ctx), Number(ctx.opt.size) || 2, Math.max(2, Number(ctx.opt.min) || 2)) }) },
  ],
});
