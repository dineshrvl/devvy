import { defineTool, Idle } from '~/core/types';
import { kv, need, randomBelow, randomFloat, shuffle, sig } from './_util';

/** Whole numbers in [min, max], optionally without repeats. */
export function randomInts(min: number, max: number, count: number, unique: boolean): number[] {
  const span = max - min + 1;
  if (unique && count > span) throw new Error(`There are only ${span.toLocaleString('en-US')} different whole numbers in that range, so ${count} without repeats is not possible.`);
  if (!unique) return Array.from({ length: count }, () => min + randomBelow(span));
  if (span <= 100000) return shuffle(Array.from({ length: span }, (_, i) => min + i)).slice(0, count);
  const seen = new Set<number>();
  while (seen.size < count) seen.add(min + randomBelow(span));
  return [...seen];
}

export interface DiceTerm { sign: 1 | -1; count: number; sides: number; keep?: { high: boolean; n: number } }
/** "2d6+1d4-1", "4d6kh3", "d20", "d%". A term with sides 0 is a constant. */
export function parseDice(src: string): DiceTerm[] {
  const s = String(src ?? '').toLowerCase().replace(/\s+/g, '');
  if (!s) throw new Idle('Enter dice such as 2d6+3');
  const terms: DiceTerm[] = [];
  const re = /([+-]?)(?:(\d*)d(\d+|%)(?:(kh|kl|k|dl|dh)(\d+))?|(\d+))/gy;
  let pos = 0, m: RegExpExecArray | null;
  while (pos < s.length && (m = re.exec(s))) {
    if (m[0] === '' || (pos > 0 && !m[1])) break;
    pos = re.lastIndex;
    const sign = m[1] === '-' ? -1 : 1;
    if (m[6] !== undefined) { terms.push({ sign, count: Number(m[6]), sides: 0 }); continue; }
    const count = m[2] ? Number(m[2]) : 1, sides = m[3] === '%' ? 100 : Number(m[3]);
    if (count < 1 || count > 1000) throw new Error('Roll between 1 and 1000 dice at a time.');
    if (sides < 2 || sides > 1000000) throw new Error('A die needs between 2 and 1,000,000 sides.');
    let keep: DiceTerm['keep'];
    if (m[4]) {
      const n = Number(m[5]);
      if (n < 1 || n >= count) throw new Error(`"${m[0]}" keeps or drops ${n} dice, which does not fit ${count} dice.`);
      keep = m[4] === 'kh' || m[4] === 'k' ? { high: true, n } : m[4] === 'kl' ? { high: false, n } : m[4] === 'dl' ? { high: true, n: count - n } : { high: false, n: count - n };
    }
    terms.push({ sign, count, sides, keep });
  }
  if (pos !== s.length || !terms.length) throw new Error(`"${src}" is not dice notation. Examples: d20, 2d6+3, 4d6kh3 (keep the highest 3), d%.`);
  return terms;
}
export function rollDice(terms: DiceTerm[], rng: (sides: number) => number = (n) => 1 + randomBelow(n)) {
  let total = 0;
  const detail: string[] = [], dice: number[] = [];
  for (const t of terms) {
    if (t.sides === 0) { total += t.sign * t.count; detail.push(`${t.sign < 0 ? '-' : '+'} ${t.count}`); continue; }
    const rolls = Array.from({ length: t.count }, () => rng(t.sides));
    dice.push(...rolls);
    let kept = rolls.map(() => true);
    if (t.keep) {
      const order = rolls.map((v, i) => ({ v, i })).sort((a, b) => (t.keep!.high ? b.v - a.v : a.v - b.v));
      kept = rolls.map(() => false);
      for (const o of order.slice(0, t.keep.n)) kept[o.i] = true;
    }
    const sum = rolls.reduce((a, v, i) => a + (kept[i] ? v : 0), 0);
    total += t.sign * sum;
    detail.push(`${t.sign < 0 ? '-' : '+'} [${rolls.map((v, i) => (kept[i] ? String(v) : `(${v})`)).join(', ')}]`);
  }
  return { total, detail: detail.join(' ').replace(/^\+ /, ''), dice };
}
export function diceRange(terms: DiceTerm[]) {
  let min = 0, max = 0, mean = 0;
  for (const t of terms) {
    if (t.sides === 0) { min += t.sign * t.count; max += t.sign * t.count; mean += t.sign * t.count; continue; }
    const n = t.keep?.n ?? t.count, lo = n, hi = n * t.sides;
    min += t.sign > 0 ? lo : -hi; max += t.sign > 0 ? hi : -lo;
    mean += t.keep ? NaN : (t.sign * t.count * (t.sides + 1)) / 2;
  }
  return { min, max, mean };
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  s /= 100; l /= 100;
  const k = (n: number) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n: number) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
  return [f(0), f(8), f(4)];
}
export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return [0, 0, Math.round(l * 100)];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [Math.round(h * 60) % 360, Math.round(s * 100), Math.round(l * 100)];
}
export const toHex = (rgb: number[]) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;

const between = (lo: number, hi: number) => lo + randomBelow(hi - lo + 1);
function randomRgb(kind: string): [number, number, number] {
  switch (kind) {
    case 'pastel': return hslToRgb(randomBelow(360), between(45, 80), between(78, 90));
    case 'vivid': return hslToRgb(randomBelow(360), between(80, 100), between(45, 58));
    case 'dark': return hslToRgb(randomBelow(360), between(30, 80), between(12, 28));
    case 'light': return hslToRgb(randomBelow(360), between(20, 70), between(88, 96));
    case 'grey': { const v = randomBelow(256); return [v, v, v]; }
    default: return [randomBelow(256), randomBelow(256), randomBelow(256)];
  }
}

const LOCALES: Record<string, () => Promise<{ faker: any }>> = {
  en: () => import('@faker-js/faker/locale/en'), en_GB: () => import('@faker-js/faker/locale/en_GB'), en_IN: () => import('@faker-js/faker/locale/en_IN'),
  de: () => import('@faker-js/faker/locale/de'), fr: () => import('@faker-js/faker/locale/fr'), es: () => import('@faker-js/faker/locale/es'), it: () => import('@faker-js/faker/locale/it'),
  pt_BR: () => import('@faker-js/faker/locale/pt_BR'), nl: () => import('@faker-js/faker/locale/nl'), ja: () => import('@faker-js/faker/locale/ja'),
};

const countOpt = (def: number, max: number) => ({ id: 'count', label: 'How many', kind: 'number' as const, default: def, min: 1, max, step: 1 });
function howMany(opt: Record<string, any>, max: number): number {
  const n = Math.round(need(opt, 'count', 'how many you want'));
  if (n < 1) throw new Error('Ask for at least one.');
  if (n > max) throw new Error(`Ask for ${max.toLocaleString('en-US')} or fewer at a time.`);
  return n;
}

export default defineTool({
  id: 'random-tools', name: 'Random', category: 'utilities', icon: 'Dices',
  description: 'Random numbers and picks from a list, drawn from the system’s secure random source.',
  keywords: ['random', 'generator', 'pick', 'shuffle'],
  modes: [
    { id: 'random-number', name: 'Number',
      help: {
        summary: 'Draws one or many random numbers between two limits, whole or decimal. Use it for raffles, sampling, picking a row or making test data.',
        steps: [
          'Enter the lowest and highest value. Both can be drawn.',
          'Set how many you want, and turn on "No repeats" for a draw where each number can come up once.',
          'Press Run for a fresh draw.',
        ],
        notes: [
          'Numbers come from the system\'s secure random source and every value in the range is equally likely.',
          'There is no seed, so a draw cannot be repeated. Copy or download a result you need to keep.',
          'For whole numbers, limits with decimals are rounded inward: 1.5 to 4.5 draws from 2, 3 and 4.',
          'Up to 10,000 numbers at a time. "No repeats" is for whole numbers only and cannot ask for more numbers than the range holds.',
        ],
      },
      description: 'One or many random numbers in a range, whole or decimal, with or without repeats. Run again for a new draw.', keywords: ['rng', 'random integer', 'lottery', 'number generator'],
      options: [{ id: 'min', label: 'From', kind: 'number', default: 1 }, { id: 'max', label: 'To', kind: 'number', default: 100 }, countOpt(1, 10000),
        { id: 'type', label: 'Type', kind: 'select', default: 'int', choices: [{ value: 'int', label: 'Whole' }, { value: 'dec', label: 'Decimal' }] },
        { id: 'places', label: 'Decimal places', kind: 'number', default: 2, min: 1, max: 12, step: 1, showIf: (o) => o.type === 'dec' },
        { id: 'unique', label: 'No repeats', kind: 'toggle', help: 'Every number appears at most once, like drawing numbered balls without putting them back.', showIf: (o) => o.type !== 'dec' },
        { id: 'sort', label: 'Sort the results', kind: 'toggle' }],
      run: ({ opt }) => {
        let lo = need(opt, 'min', 'the lowest value'), hi = need(opt, 'max', 'the highest value');
        if (lo > hi) [lo, hi] = [hi, lo];
        const n = howMany(opt, 10000);
        let list: number[];
        if (opt.type === 'dec') {
          const p = Math.min(12, Math.max(1, Math.round(need(opt, 'places', 'the decimal places'))));
          list = Array.from({ length: n }, () => Number((lo + randomFloat() * (hi - lo)).toFixed(p)));
        } else {
          lo = Math.ceil(lo); hi = Math.floor(hi);
          if (lo > hi) throw new Error('There is no whole number between those two values.');
          if (!Number.isSafeInteger(lo) || !Number.isSafeInteger(hi) || hi - lo >= 2 ** 53) throw new Error('The range is too large. Stay within about 9 quadrillion.');
          list = randomInts(lo, hi, n, !!opt.unique);
        }
        if (opt.sort) list.sort((a, b) => a - b);
        if (n === 1) return kv([{ label: 'Random number', value: String(list[0]) }, { label: 'Range', value: `${sig(lo)} to ${sig(hi)}` },
          ...(opt.type !== 'dec' ? [{ label: 'Chance of this value', value: `1 in ${(hi - lo + 1).toLocaleString('en-US')}` }] : [])]);
        return { kind: 'multi', parts: [
          { title: 'Numbers', output: { kind: 'code', value: list.join('\n'), filename: 'random-numbers.txt' } },
          { title: 'Summary', output: kv([{ label: 'Count', value: String(n) }, { label: 'Sum', value: sig(list.reduce((a, b) => a + b, 0), 15) }, { label: 'Average', value: sig(list.reduce((a, b) => a + b, 0) / n) },
            { label: 'Smallest', value: String(Math.min(...list)) }, { label: 'Largest', value: String(Math.max(...list)) }, { label: 'On one line', value: list.slice(0, 500).join(', ') + (n > 500 ? ', ...' : '') }], false) },
        ] };
      } },

    { id: 'random-picker', name: 'Pick from a list',
      help: {
        summary: 'Picks one or more winners from a list, shuffles the whole list into a random order, or deals it into teams. Use it for prize draws, choosing who goes first or splitting a group.',
        steps: [
          'Paste the list with one item per line.',
          'Choose Pick, Shuffle all or Make teams.',
          'Set how many to pick, or the number of teams. Press Run to draw again.',
        ],
        notes: [
          'Every item has the same chance. Blank lines are ignored and spaces at the ends of a line are trimmed.',
          'A name that appears twice has two entries unless you turn on "Ignore duplicate lines".',
          'Picks are all different unless you allow the same item twice.',
          'Teams are dealt out in turn after a shuffle, so their sizes differ by at most one.',
          'Nothing is recorded. Copy the result if you need proof of a draw.',
        ],
      },
      description: 'Draw winners from a list, or shuffle the whole list into a fair random order.', keywords: ['winner', 'raffle', 'shuffle list', 'draw names', 'randomise'],
      inputs: [{ id: 'src', kind: 'code', label: 'List, one item per line', sample: 'Asha\nBen\nChloe\nDiego\nEmi\nFarid\nGrace\nHiro' }],
      options: [{ id: 'what', label: 'Do', kind: 'select', default: 'pick', choices: [{ value: 'pick', label: 'Pick' }, { value: 'shuffle', label: 'Shuffle all' }, { value: 'teams', label: 'Make teams' }] },
        { ...countOpt(1, 100000), label: 'How many to pick', showIf: (o) => o.what === 'pick' },
        { id: 'repeat', label: 'Allow the same item twice', kind: 'toggle', showIf: (o) => o.what === 'pick' },
        { id: 'teams', label: 'Number of teams', kind: 'number', default: 2, min: 2, step: 1, showIf: (o) => o.what === 'teams' },
        { id: 'dedupe', label: 'Ignore duplicate lines', kind: 'toggle', help: 'Off, an item listed twice has twice the chance. On, each different line counts once.' }],
      run: ({ input, opt }) => {
        let items = (input.src ?? '').split('\n').map((s) => s.trim()).filter(Boolean);
        if (!items.length) throw new Idle('Enter a list, one item per line');
        if (opt.dedupe) items = [...new Set(items)];
        if (opt.what === 'shuffle') return { kind: 'code', value: shuffle(items).map((s, i) => `${i + 1}. ${s}`).join('\n'), filename: 'shuffled.txt' };
        if (opt.what === 'teams') {
          const t = Math.round(need(opt, 'teams', 'the number of teams'));
          if (t < 2 || t > items.length) throw new Error(`Choose between 2 and ${items.length} teams for ${items.length} items.`);
          const mixed = shuffle(items), teams: string[][] = Array.from({ length: t }, () => []);
          mixed.forEach((s, i) => teams[i % t].push(s));
          return kv(teams.map((m, i) => ({ label: `Team ${i + 1}`, value: m.join('\n'), hint: `${m.length} member${m.length === 1 ? '' : 's'}` })), false);
        }
        const n = howMany(opt, 100000);
        if (!opt.repeat && n > items.length) throw new Error(`The list has ${items.length} item${items.length === 1 ? '' : 's'}, so ${n} different picks are not possible. Allow repeats or pick fewer.`);
        const picks = opt.repeat ? Array.from({ length: n }, () => items[randomBelow(items.length)]) : shuffle(items).slice(0, n);
        if (n === 1) return kv([{ label: 'Picked', value: picks[0] }, { label: 'Chosen from', value: `${items.length} item${items.length === 1 ? '' : 's'}` }, { label: 'Chance for each item', value: `${sig(100 / items.length, 4)} %` }]);
        return kv([{ label: `${n} picked from ${items.length}`, value: picks.join(', ') }, ...picks.map((p, i) => ({ label: `Pick ${i + 1}`, value: p }))]);
      } },



  ],
});
