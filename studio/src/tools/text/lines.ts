import { defineTool } from '~/core/types';
import { text } from '~/tools/_shared/files';

export const SAMPLE = 'pear\napple\n\n  fig  \nApple\nbanana 10\nbanana 9\npear\n\n\nkiwi   and    lime';
export const split = (s: string) => s.replace(/\r\n?/g, '\n').split('\n');
export const src = [{ id: 'src', kind: 'code' as const, label: 'Lines', sample: SAMPLE }];

/** A small seeded generator so a shuffle can be repeated. */
export function seededRandom(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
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
      run: async (ctx) => (await import('./_linesRun')).runSortLines(ctx) },
    { id: 'reverse-lines', name: 'Reverse lines', inputs: src, description: 'Puts the last line first.',
      help: {
        summary: 'Turns the order of the lines upside down: the last line becomes the first. The text inside each line is not changed.',
        example: { input: 'first\nsecond\nthird', output: 'third\nsecond\nfirst' },
        notes: ['Empty lines are kept. If the text ends with a line break, the result starts with an empty line.'] },
      run: async (ctx) => (await import('./_linesRun')).out(split(text(ctx)).reverse()) },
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
      run: async (ctx) => (await import('./_linesRun')).runShuffleLines(ctx) },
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
      run: async (ctx) => (await import('./_linesRun')).out(dedupeLines(split(text(ctx)), { ignoreCase: ctx.opt.ci, trim: ctx.opt.trim, keep: ctx.opt.keep, keepEmpty: ctx.opt.keepEmpty })) },
    { id: 'remove-empty-lines', name: 'Remove empty lines', inputs: src, keywords: ['blank lines'],
      help: {
        summary: 'Deletes the blank lines from a text so every remaining line follows directly on the one before.',
        example: { input: 'pear\n\napple\n\n\nfig', output: 'pear\napple\nfig' },
        notes: ['This also removes the gaps between paragraphs. To keep one empty line between blocks, use "Remove extra spaces" instead.'] },
      options: [{ id: 'ws', label: 'Also remove lines with only spaces', kind: 'toggle', default: true }],
      run: async (ctx) => (await import('./_linesRun')).out(split(text(ctx)).filter((l) => (ctx.opt.ws ? l.trim() : l) !== '')) },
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
      run: async (ctx) => (await import('./_linesRun')).runLineNumbers(ctx) },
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
      run: async (ctx) => (await import('./_linesRun')).runTrimWhitespace(ctx) },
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
      run: async (ctx) => (await import('./_linesRun')).runRemoveExtraSpaces(ctx) },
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
      run: async (ctx) => (await import('./_linesRun')).runCompareLists(ctx) },
  ],
});
