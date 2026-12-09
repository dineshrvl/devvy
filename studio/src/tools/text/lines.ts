import { defineTool, Idle } from '~/core/types';
import { text } from '~/tools/_shared/files';

const SAMPLE = 'pear\napple\n\n  fig  \nApple\nbanana 10\nbanana 9\npear\n\n\nkiwi   and    lime';
const split = (s: string) => s.replace(/\r\n?/g, '\n').split('\n');
const src = [{ id: 'src', kind: 'code' as const, label: 'Lines', sample: SAMPLE }];
const out = (lines: string[]) => ({ kind: 'code' as const, value: lines.join('\n') });

export type SortOrder = 'az' | 'za' | 'natural' | 'numeric' | 'length' | 'length-desc';
export function sortLines(lines: string[], order: SortOrder, ignoreCase = false): string[] {
  const key = (s: string) => (ignoreCase ? s.toLowerCase() : s);
  const numOf = (s: string) => { const m = s.match(/-?\d+(?:\.\d+)?/); return m ? parseFloat(m[0]) : NaN; };
  const cmp: Record<SortOrder, (a: string, b: string) => number> = {
    az: (a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0),
    za: (a, b) => (key(a) < key(b) ? 1 : key(a) > key(b) ? -1 : 0),
    natural: (a, b) => key(a).localeCompare(key(b), undefined, { numeric: true }),
    numeric: (a, b) => { const x = numOf(a), y = numOf(b); return isNaN(x) ? (isNaN(y) ? 0 : 1) : isNaN(y) ? -1 : x - y; },
    length: (a, b) => a.length - b.length,
    'length-desc': (a, b) => b.length - a.length,
  };
  return [...lines].sort(cmp[order]);
}

/** A small seeded generator so a shuffle can be repeated. */
export function seededRandom(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function shuffle<T>(items: T[], random: () => number = Math.random): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export function dedupeLines(lines: string[], o: { ignoreCase?: boolean; trim?: boolean; keep?: 'first' | 'last'; keepEmpty?: boolean } = {}): string[] {
  const key = (s: string) => { let k = o.trim ? s.trim() : s; if (o.ignoreCase) k = k.toLowerCase(); return k; };
  const seen = new Set<string>();
  const list = o.keep === 'last' ? [...lines].reverse() : lines;
  const kept = list.filter((l) => {
    if (o.keepEmpty && !l.trim()) return true;
    const k = key(l); if (seen.has(k)) return false; seen.add(k); return true;
  });
  return o.keep === 'last' ? kept.reverse() : kept;
}

export function numberLines(lines: string[], o: { start?: number; step?: number; sep?: string; pad?: boolean; skipEmpty?: boolean } = {}): string[] {
  const start = o.start ?? 1, step = o.step ?? 1, sep = o.sep ?? '. ';
  const counted = o.skipEmpty ? lines.filter((l) => l.trim()).length : lines.length;
  const width = o.pad ? String(start + step * Math.max(0, counted - 1)).length : 0;
  let n = start;
  return lines.map((l) => {
    if (o.skipEmpty && !l.trim()) return l;
    const label = String(n).padStart(width, ' ');
    n += step;
    return `${label}${sep}${l}`;
  });
}
export const stripLineNumbers = (lines: string[]) => lines.map((l) => l.replace(/^\s*\d+\s*(?:[.):\-|]|\t)\s?/, ''));

export function trimLines(lines: string[], side: 'both' | 'start' | 'end'): string[] {
  return lines.map((l) => (side === 'both' ? l.trim() : side === 'start' ? l.trimStart() : l.trimEnd()));
}

export function collapseSpaces(s: string, o: { trim?: boolean; blank?: boolean } = {}): string {
  let lines = split(s).map((l) => l.replace(/[^\S\n]{2,}/g, ' ').replace(/\t/g, ' ').replace(/ {2,}/g, ' '));
  if (o.trim) lines = lines.map((l) => l.trim());
  let r = lines.join('\n');
  if (o.blank) r = r.replace(/\n(?:[ \t]*\n){2,}/g, '\n\n');
  return r;
}

export interface ListComparison { onlyA: string[]; onlyB: string[]; both: string[]; union: string[] }
/**
 * Compare two lists line by line. Each list is de-duplicated first (keeping the first spelling), so a value is counted once.
 * `ignoreCase` and `trim` change how lines are matched, not how they are shown: the spelling from list A wins in "both".
 */
export function compareLists(a: string[], b: string[], o: { ignoreCase?: boolean; trim?: boolean; keepEmpty?: boolean } = {}): ListComparison {
  const key = (s: string) => { let k = o.trim ? s.trim() : s; if (o.ignoreCase) k = k.toLowerCase(); return k; };
  const index = (list: string[]) => {
    const m = new Map<string, string>();
    for (const l of list) { if (!o.keepEmpty && !l.trim()) continue; const k = key(l); if (!m.has(k)) m.set(k, o.trim ? l.trim() : l); }
    return m;
  };
  const A = index(a), B = index(b);
  const onlyA: string[] = [], onlyB: string[] = [], both: string[] = [];
  for (const [k, v] of A) (B.has(k) ? both : onlyA).push(v);
  for (const [k, v] of B) if (!A.has(k)) onlyB.push(v);
  return { onlyA, onlyB, both, union: [...A.values(), ...onlyB] };
}

const sepChoice: Record<string, string> = { dot: '. ', paren: ') ', colon: ': ', tab: '\t', space: ' ', pipe: ' | ' };

export default defineTool({
  id: 'line-tools', name: 'Line Tools', category: 'text', icon: 'ListOrdered',
  description: 'Sort, reverse, shuffle, number, de-duplicate and tidy lines of text, and compare two lists.',
  modes: [
    { id: 'sort-lines', name: 'Sort lines', inputs: src, keywords: ['alphabetical', 'order'],
      help: {
        summary: 'Puts the lines of a list in order: alphabetical, by number or by length. Use it to tidy a list of names, files or values.',
        example: { input: 'pear\nApple\nbanana 10\nbanana 9\napple', output: 'Apple\napple\nbanana 10\nbanana 9\npear', note: 'A to Z compares character by character, so "banana 10" comes before "banana 9". Choose Natural to put 9 before 10.' },
        notes: [
          'A to Z and Z to A compare the raw characters. Accented letters sort after z, and with "Ignore case" off all capital letters come before all lower-case ones.',
          '"By first number in the line" uses the first number found anywhere in each line. Lines with no number go to the end.',
          'Spaces at the start of a line count, so indented lines sort first. Trim the lines first if that is not wanted.',
          'Lines that compare as equal keep their original order.',
        ] },
      options: [
        { id: 'order', label: 'Order', kind: 'select', default: 'az', choices: [
          { value: 'az', label: 'A to Z' }, { value: 'za', label: 'Z to A' }, { value: 'natural', label: 'Natural (file2 before file10)' },
          { value: 'numeric', label: 'By first number in the line' }, { value: 'length', label: 'Shortest first' }, { value: 'length-desc', label: 'Longest first' }] },
        { id: 'ci', label: 'Ignore case', kind: 'toggle', default: true, help: 'Treats capital and lower-case letters as the same when sorting and when removing duplicates. It has no effect on the number and length orders.' },
        { id: 'unique', label: 'Remove duplicates', kind: 'toggle', help: 'Keeps the first copy of each line. Lines must match exactly, including spaces; capital letters are ignored when "Ignore case" is on.' },
        { id: 'noEmpty', label: 'Drop empty lines', kind: 'toggle', default: true },
      ],
      run: (ctx) => {
        let l = split(text(ctx));
        if (ctx.opt.noEmpty) l = l.filter((x) => x.trim());
        if (ctx.opt.unique) l = dedupeLines(l, { ignoreCase: ctx.opt.ci });
        return out(sortLines(l, ctx.opt.order, ctx.opt.ci));
      } },
    { id: 'reverse-lines', name: 'Reverse lines', inputs: src, description: 'Puts the last line first.',
      help: {
        summary: 'Turns the order of the lines upside down: the last line becomes the first. The text inside each line is not changed.',
        example: { input: 'first\nsecond\nthird', output: 'third\nsecond\nfirst' },
        notes: ['Empty lines are kept. If the text ends with a line break, the result starts with an empty line.'] },
      run: (ctx) => out(split(text(ctx)).reverse()) },
    { id: 'shuffle-lines', name: 'Shuffle lines', inputs: src, keywords: ['random', 'randomise'],
      help: {
        summary: 'Puts the lines in a random order. Use it to draw a running order, pick names from a list or mix up test data.',
        notes: [
          'With no seed the order is new on every run, including each time you edit the text.',
          'A seed is any word or number. The same seed with the same lines always gives the same order, so a draw can be repeated or checked by someone else.',
          'The shuffle is fair for everyday use but is not made for security purposes such as lotteries with money at stake.',
        ] },
      options: [
        { id: 'seed', label: 'Seed', kind: 'text', placeholder: 'Leave empty for a new order each time', help: 'The same seed always gives the same order.' },
        { id: 'noEmpty', label: 'Drop empty lines', kind: 'toggle', default: true },
      ],
      run: (ctx) => {
        let l = split(text(ctx));
        if (ctx.opt.noEmpty) l = l.filter((x) => x.trim());
        return out(shuffle(l, ctx.opt.seed ? seededRandom(String(ctx.opt.seed)) : Math.random));
      } },
    { id: 'remove-duplicate-lines', name: 'Remove duplicate lines', inputs: src, keywords: ['unique', 'dedupe'],
      help: {
        summary: 'Removes lines that appear more than once and keeps one copy of each. The remaining lines stay in their original order.',
        example: { input: 'pear\napple\nApple\npear', output: 'pear\napple\nApple', note: 'Turn on "Ignore case" to treat apple and Apple as the same line.' },
        notes: [
          'Duplicates are found anywhere in the text, not only on neighbouring lines.',
          'The kept line is written exactly as it was, including its own spacing and capital letters.',
        ] },
      options: [
        { id: 'ci', label: 'Ignore case', kind: 'toggle' },
        { id: 'trim', label: 'Ignore spaces at line ends', kind: 'toggle', default: true, help: 'Lines that differ only by spaces or tabs at the start or end count as the same.' },
        { id: 'keep', label: 'Keep', kind: 'select', default: 'first', help: 'Which copy stays, and so where the line ends up in the result.', choices: [{ value: 'first', label: 'First copy' }, { value: 'last', label: 'Last copy' }] },
        { id: 'keepEmpty', label: 'Leave empty lines alone', kind: 'toggle', default: true, help: 'Keeps every empty line. Turn it off to keep only the first one.' },
      ],
      run: (ctx) => out(dedupeLines(split(text(ctx)), { ignoreCase: ctx.opt.ci, trim: ctx.opt.trim, keep: ctx.opt.keep, keepEmpty: ctx.opt.keepEmpty })) },
    { id: 'remove-empty-lines', name: 'Remove empty lines', inputs: src, keywords: ['blank lines'],
      help: {
        summary: 'Deletes the blank lines from a text so every remaining line follows directly on the one before.',
        example: { input: 'pear\n\napple\n\n\nfig', output: 'pear\napple\nfig' },
        notes: ['This also removes the gaps between paragraphs. To keep one empty line between blocks, use "Remove extra spaces" instead.'] },
      options: [{ id: 'ws', label: 'Also remove lines with only spaces', kind: 'toggle', default: true }],
      run: (ctx) => out(split(text(ctx)).filter((l) => (ctx.opt.ws ? l.trim() : l) !== '')) },
    { id: 'line-numbers', name: 'Add line numbers', inputs: src,
      help: {
        summary: 'Puts a number in front of every line, or takes existing numbers off. Use it to number a list, or to clean up text copied from a numbered listing.',
        example: { input: 'pear\napple\nfig', output: '1. pear\n2. apple\n3. fig' },
        notes: [
          'Remove strips a leading number only when it is followed by a dot, bracket, colon, hyphen, bar or tab. A line such as "2024 report" is left alone.',
          'Remove also takes off real content that looks like a number, for example the "3." at the start of "3. Results".',
          '"Count by" can be negative to count down. A value of 0 is treated as 1.',
        ] },
      options: [
        { id: 'action', label: 'Action', kind: 'select', default: 'add', choices: [{ value: 'add', label: 'Add' }, { value: 'remove', label: 'Remove' }] },
        { id: 'start', label: 'Start at', kind: 'number', default: 1, step: 1, showIf: (o) => o.action !== 'remove' },
        { id: 'step', label: 'Count by', kind: 'number', default: 1, step: 1, showIf: (o) => o.action !== 'remove' },
        { id: 'sep', label: 'After the number', kind: 'select', default: 'dot', showIf: (o) => o.action !== 'remove', choices: [
          { value: 'dot', label: 'Dot and space (1. )' }, { value: 'paren', label: 'Bracket (1) )' }, { value: 'colon', label: 'Colon (1: )' },
          { value: 'pipe', label: 'Bar (1 | )' }, { value: 'tab', label: 'Tab' }, { value: 'space', label: 'Space' }] },
        { id: 'pad', label: 'Line the numbers up', kind: 'toggle', default: true, help: 'Adds spaces in front of shorter numbers so that 9 and 10 end in the same column.', showIf: (o) => o.action !== 'remove' },
        { id: 'skipEmpty', label: 'Do not number empty lines', kind: 'toggle', help: 'Empty lines stay empty and do not use up a number.', showIf: (o) => o.action !== 'remove' },
      ],
      run: (ctx) => {
        const l = split(text(ctx)), o = ctx.opt;
        if (o.action === 'remove') return out(stripLineNumbers(l));
        return out(numberLines(l, { start: Number(o.start) || 0, step: Number(o.step) || 1, sep: sepChoice[o.sep] ?? '. ', pad: o.pad, skipEmpty: o.skipEmpty }));
      } },
    { id: 'trim-whitespace', name: 'Trim white space', inputs: src, description: 'Removes spaces and tabs from the start and end of every line.',
      help: {
        summary: 'Removes spaces and tabs from the start and end of every line. Use it on text copied from a PDF, an email or a spreadsheet where stray spaces cause trouble.',
        example: { input: '  fig  \n\tpear', output: 'fig\npear' },
        notes: [
          'Trimming the start removes indentation, which changes the meaning of code and of nested lists.',
          'Spaces between words are not touched. Use "Remove extra spaces" for those.',
          'Other invisible space characters, such as non-breaking spaces, are removed at the line ends too.',
        ] },
      options: [
        { id: 'side', label: 'Trim', kind: 'select', default: 'both', choices: [{ value: 'both', label: 'Both ends' }, { value: 'start', label: 'Start' }, { value: 'end', label: 'End' }] },
        { id: 'outer', label: 'Remove empty lines at the top and bottom', kind: 'toggle', default: true },
      ],
      run: (ctx) => {
        const r = trimLines(split(text(ctx)), ctx.opt.side).join('\n');
        return { kind: 'code', value: ctx.opt.outer ? r.replace(/^\n+|\n+$/g, '') : r };
      } },
    { id: 'remove-extra-spaces', name: 'Remove extra spaces', inputs: src, description: 'Turns runs of spaces and tabs into one space.',
      help: {
        summary: 'Replaces every run of spaces and tabs with a single space. Use it to fix text with double spaces after full stops or columns padded with spaces.',
        example: { input: 'kiwi   and    lime', output: 'kiwi and lime' },
        notes: [
          'Every tab becomes a space, including a single one, so tab-separated columns are lost.',
          'Indentation at the start of lines is reduced to one space, or removed when "Trim each line" is on.',
        ] },
      options: [
        { id: 'trim', label: 'Trim each line', kind: 'toggle', default: true },
        { id: 'blank', label: 'Allow one empty line at most', kind: 'toggle', default: true, help: 'Two or more empty lines in a row become one, so paragraphs stay apart.' },
      ],
      run: (ctx) => ({ kind: 'code', value: collapseSpaces(text(ctx), { trim: ctx.opt.trim, blank: ctx.opt.blank }) }) },
    { id: 'compare-lists', name: 'Compare two lists', keywords: ['list compare', 'list diff', 'only in a', 'only in b', 'in both', 'intersection', 'union', 'difference', 'missing items'],
      description: 'Which lines are only in list A, only in list B, or in both.',
      help: {
        summary: 'Compares two lists, one item per line, and sorts every item into "only in A", "only in B" and "in both". Use it to find which users are missing from an export, which SKUs were added, or which emails are on both lists.',
        steps: ['Paste the first list into List A and the second into List B.', 'Turn on "Ignore case" or "Ignore spaces at line ends" if the lists were typed by people.', 'Choose what to show, or keep "Everything" to see all four groups with their counts.'],
        example: { input: 'A: apple, Pear, kiwi\nB: pear, plum', output: 'Only in A: apple, kiwi · Only in B: plum · In both: Pear', note: 'With "Ignore case" on, Pear and pear count as the same item; the spelling from list A is shown.' },
        notes: [
          'Each list is de-duplicated first, so an item that appears twice is counted once.',
          'Items keep the order in which they first appear.',
          'Empty lines are ignored.',
        ] },
      inputs: [
        { id: 'a', kind: 'code', label: 'List A', sample: 'alice@example.com\nbob@example.com\ncarol@example.com\nDave@example.com' },
        { id: 'b', kind: 'code', label: 'List B', sample: 'bob@example.com\ndave@example.com\nerin@example.com' },
      ],
      options: [
        { id: 'show', label: 'Show', kind: 'select', default: 'all', choices: [
          { value: 'all', label: 'Everything' }, { value: 'onlyA', label: 'Only in A' }, { value: 'onlyB', label: 'Only in B' }, { value: 'both', label: 'In both' }, { value: 'union', label: 'All items (union)' }] },
        { id: 'ci', label: 'Ignore case', kind: 'toggle', default: true },
        { id: 'trim', label: 'Ignore spaces at line ends', kind: 'toggle', default: true },
      ],
      run: (ctx) => {
        const a = ctx.input.a ?? '', b = ctx.input.b ?? '';
        if (!a.trim() && !b.trim()) throw new Idle();
        const r = compareLists(split(a), split(b), { ignoreCase: ctx.opt.ci, trim: ctx.opt.trim });
        if (ctx.opt.show && ctx.opt.show !== 'all') return out(r[ctx.opt.show as keyof ListComparison]);
        const part = (title: string, l: string[]) => ({ title: `${title} (${l.length})`, output: { kind: 'code' as const, value: l.join('\n') } });
        return { kind: 'multi', parts: [
          { title: 'Summary', output: { kind: 'kv', hero: true, rows: [
            { label: 'Only in A', value: String(r.onlyA.length) }, { label: 'Only in B', value: String(r.onlyB.length) },
            { label: 'In both', value: String(r.both.length) }, { label: 'All items (union)', value: String(r.union.length) }] } },
          part('Only in A', r.onlyA), part('Only in B', r.onlyB), part('In both', r.both), part('All items', r.union),
        ] };
      } },
  ],
});
