import { defineTool } from '~/core/types';
import { seededRandom } from './lines';

const WORDS = ('lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud ' +
  'exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur excepteur sint ' +
  'occaecat cupidatat non proident sunt culpa qui officia deserunt mollit anim id est laborum at vero eos accusamus iusto odio dignissimos ducimus blanditiis praesentium ' +
  'voluptatum deleniti atque corrupti quos dolores quas molestias excepturi similique mollitia animi perspiciatis unde omnis iste natus error voluptatem accusantium ' +
  'doloremque laudantium totam rem aperiam eaque ipsa quae ab illo inventore veritatis quasi architecto beatae vitae dicta explicabo nemo ipsam quia voluptas aspernatur ' +
  'aut odit fugit consequuntur magni ratione sequi nesciunt neque porro quisquam dolorem adipisci numquam eius modi tempora incidunt magnam quaerat soluta nobis eligendi ' +
  'optio cumque nihil impedit quo minus maxime placeat facere possimus assumenda repellendus temporibus autem quibusdam officiis debitis rerum necessitatibus saepe eveniet ' +
  'voluptates repudiandae recusandae itaque earum hic tenetur sapiente delectus reiciendis voluptatibus maiores alias perferendis doloribus asperiores repellat').split(' ');
const OPENING = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit';

export interface LoremOptions { unit: 'paragraphs' | 'sentences' | 'words' | 'characters' | 'list'; count: number; classic?: boolean; random?: () => number }

export function lorem(o: LoremOptions): string[] {
  const rnd = o.random ?? Math.random;
  const between = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
  const word = () => WORDS[Math.floor(rnd() * WORDS.length)];
  const sentence = (): string => {
    const n = between(6, 16);
    const w: string[] = [];
    for (let i = 0; i < n; i++) { const next = word(); w.push(next === w[i - 1] ? word() : next); }
    const comma = n > 9 ? between(3, n - 4) : -1;
    const s = w.map((x, i) => (i === comma ? `${x},` : x)).join(' ');
    return `${s.charAt(0).toUpperCase()}${s.slice(1)}.`;
  };
  const count = Math.max(1, Math.min(Math.floor(o.count) || 1, o.unit === 'words' ? 20000 : o.unit === 'characters' ? 100000 : 500));
  if (o.unit === 'characters') {
    // Whole sentences until long enough, then cut to the exact length, ending with a full stop.
    let t = o.classic ? `${OPENING}.` : '';
    while (t.length < count) t += (t ? ' ' : '') + sentence();
    if (t.length === count || count === 1) return [t.slice(0, count)];
    // A cut just after a space or comma would end in " ." or ",."; finish the word with a letter instead.
    return [`${t.slice(0, count - 1).replace(/[\s,]$/, 'a')}.`];
  }
  if (o.unit === 'words') {
    const w: string[] = o.classic ? OPENING.replace(/,/g, '').toLowerCase().split(' ').slice(0, count) : [];
    while (w.length < count) w.push(word());
    const s = w.join(' ');
    return [s.charAt(0).toUpperCase() + s.slice(1)];
  }
  if (o.unit === 'sentences' || o.unit === 'list') {
    const out = Array.from({ length: count }, sentence);
    if (o.classic) out[0] = `${OPENING}.`;
    return o.unit === 'list' ? out : [out.join(' ')];
  }
  return Array.from({ length: count }, (_, p) => {
    const s = Array.from({ length: between(4, 7) }, sentence);
    if (o.classic && p === 0) s[0] = `${OPENING}.`;
    return s.join(' ');
  });
}

export function formatLorem(blocks: string[], unit: LoremOptions['unit'], format: 'text' | 'html' | 'markdown'): string {
  if (unit === 'list') {
    if (format === 'html') return `<ul>\n${blocks.map((b) => `  <li>${b}</li>`).join('\n')}\n</ul>`;
    return blocks.map((b) => (format === 'markdown' ? `- ${b}` : b)).join('\n');
  }
  return format === 'html' ? blocks.map((b) => `<p>${b}</p>`).join('\n') : blocks.join('\n\n');
}

export default defineTool({
  id: 'lorem-ipsum', name: 'Lorem Ipsum', category: 'text', icon: 'Pilcrow',
  description: 'Placeholder text by the paragraph, sentence, word or list item.',
  keywords: ['placeholder', 'dummy text', 'filler'],
  modes: [
    { id: 'lorem-ipsum', name: 'Lorem ipsum',
      help: {
        summary: 'Makes placeholder text: nonsense Latin words used to fill a page design before the real writing exists. Choose paragraphs, sentences, single words, an exact number of characters or list items.',
        example: { input: 'Make: Sentences, How many: 1', output: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit.', note: 'With "Start with Lorem ipsum" on, the first sentence is always the classic one.' },
        notes: [
          'The text is random and changes each time an option changes. Enter a seed to get the same text again.',
          'Characters makes text of exactly that many characters, spaces included, ending with a full stop: handy for testing a field\'s length limit. The last word may be cut short.',
          'The most you can make is 500 paragraphs, sentences or list items, 20,000 words or 100,000 characters. Larger counts are cut to these limits.',
          'HTML wraps each paragraph in <p> tags and puts list items in a <ul> list. Markdown adds a "- " in front of list items; paragraphs, sentences and words look the same as plain text.',
          'Sentences have 6 to 16 words and paragraphs have 4 to 7 sentences.',
        ] },
      options: [
        { id: 'unit', label: 'Make', kind: 'select', default: 'paragraphs', choices: [{ value: 'paragraphs', label: 'Paragraphs' }, { value: 'sentences', label: 'Sentences' }, { value: 'words', label: 'Words' }, { value: 'characters', label: 'Characters (exact length)' }, { value: 'list', label: 'List items' }] },
        { id: 'count', label: 'How many', kind: 'number', default: 3, min: 1, max: 100000, step: 1 },
        { id: 'format', label: 'Format', kind: 'select', default: 'text', choices: [{ value: 'text', label: 'Plain text' }, { value: 'html', label: 'HTML' }, { value: 'markdown', label: 'Markdown' }] },
        { id: 'classic', label: 'Start with "Lorem ipsum dolor sit amet"', kind: 'toggle', default: true },
        { id: 'seed', label: 'Seed', kind: 'text', placeholder: 'Leave empty for new text each time', help: 'The same seed always gives the same text.' },
      ],
      run: ({ opt }) => {
        const blocks = lorem({ unit: opt.unit, count: Number(opt.count) || 1, classic: opt.classic, random: opt.seed ? seededRandom(String(opt.seed)) : undefined });
        const value = formatLorem(blocks, opt.unit, opt.format);
        return { kind: 'code', value, language: opt.format === 'html' ? 'html' : opt.format === 'markdown' ? 'markdown' : 'plaintext', filename: `lorem-ipsum.${opt.format === 'html' ? 'html' : opt.format === 'markdown' ? 'md' : 'txt'}` };
      } },
  ],
});
