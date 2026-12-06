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
  description: 'Random numbers, picks from a list, names, colours and dice, drawn from the system’s secure random source.',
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

    { id: 'random-name', name: 'Name',
      help: {
        summary: 'Makes up realistic names, usernames and email addresses for test data, mock-ups and placeholders, in the style of ten regions.',
        notes: [
          'Names are combined at random from lists of common first and last names, so one can match a real person by chance.',
          'Usernames are built from the name. Email addresses use example.com, a domain reserved for examples that never receives mail.',
          'Up to 5,000 at a time. "Name, username and email" gives a table you can download as CSV.',
        ],
      },
      description: 'Made-up names and usernames for test data and placeholders.', keywords: ['fake name', 'username', 'test data', 'placeholder name'],
      options: [{ id: 'type', label: 'Generate', kind: 'select', default: 'full', choices: [{ value: 'full', label: 'Full name' }, { value: 'first', label: 'First name' }, { value: 'last', label: 'Last name' }, { value: 'user', label: 'Username' }, { value: 'all', label: 'Name, username and email' }] },
        { id: 'sex', label: 'Names typical for', kind: 'select', default: 'any', choices: [{ value: 'any', label: 'Anyone' }, { value: 'female', label: 'Women' }, { value: 'male', label: 'Men' }] },
        { id: 'locale', label: 'Region', kind: 'select', default: 'en', choices: [['en', 'English'], ['en_GB', 'British'], ['en_IN', 'Indian'], ['de', 'German'], ['fr', 'French'], ['es', 'Spanish'], ['it', 'Italian'], ['pt_BR', 'Brazilian'], ['nl', 'Dutch'], ['ja', 'Japanese']].map(([value, label]) => ({ value, label })) },
        countOpt(10, 5000)],
      run: async ({ opt }) => {
        const n = howMany(opt, 5000);
        const { faker } = await (LOCALES[opt.locale] ?? LOCALES.en)();
        faker.seed(randomBelow(2 ** 32));
        const rows: string[][] = [];
        for (let i = 0; i < n; i++) {
          const sex = opt.sex === 'any' ? (randomBelow(2) ? 'female' : 'male') : opt.sex;
          const first = faker.person.firstName(sex), last = faker.person.lastName(sex);
          const user = faker.internet.username({ firstName: first, lastName: last }).toLowerCase();
          rows.push([`${first} ${last}`, first, last, user, `${user}@example.com`]);
        }
        if (opt.type === 'all') return { kind: 'table', columns: ['Name', 'Username', 'Email'], rows: rows.map((r) => [r[0], r[3], r[4]]), filename: 'names.csv' };
        const col = { full: 0, first: 1, last: 2, user: 3 }[opt.type as string] ?? 0;
        if (n === 1) return kv([{ label: 'Name', value: rows[0][col] }, { label: 'Full name', value: rows[0][0] }, { label: 'Username', value: rows[0][3] }, { label: 'Email', value: rows[0][4], hint: 'example.com never receives real mail' }]);
        return { kind: 'code', value: rows.map((r) => r[col]).join('\n'), filename: 'names.txt' };
      } },

    { id: 'random-color', name: 'Colour',
      help: {
        summary: 'Generates random colours and shows them as swatches with their HEX, RGB and HSL codes, plus a ready-made block of CSS variables. Use it for placeholder palettes, chart colours or inspiration.',
        notes: [
          'Kind narrows the range: Vivid is strongly saturated, Pastel is pale and soft, Light and Dark stay near white and black, and Grey has no hue.',
          'HEX, RGB and HSL are three ways of writing the same colour. HSL values are rounded to whole numbers, so they can be off by a shade when converted back.',
          'The colours are independent picks, not a matched palette. Up to 200 at a time.',
        ],
      },
      description: 'Random colours as swatches with HEX, RGB and HSL values.', keywords: ['random color', 'palette', 'hex', 'swatch'],
      options: [{ ...countOpt(6, 200), label: 'How many' },
        { id: 'kind', label: 'Kind', kind: 'select', default: 'any', choices: [{ value: 'any', label: 'Any colour' }, { value: 'vivid', label: 'Vivid' }, { value: 'pastel', label: 'Pastel' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'grey', label: 'Grey' }] }],
      run: ({ opt }) => {
        const n = howMany(opt, 200);
        const cols = Array.from({ length: n }, () => { const rgb = randomRgb(opt.kind); const hsl = rgbToHsl(...rgb); return { hex: toHex(rgb), rgb: `rgb(${rgb.join(', ')})`, hsl: `hsl(${hsl[0]}, ${hsl[1]}%, ${hsl[2]}%)`, dark: 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2] < 140 }; });
        const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:12px;font:12px ui-monospace,Menlo,monospace;background:#fff;display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px}div{height:96px;border-radius:10px;display:flex;flex-direction:column;justify-content:flex-end;padding:8px;box-sizing:border-box;box-shadow:inset 0 0 0 1px rgba(0,0,0,.08)}span{opacity:.8;font-size:10px}</style>`
          + cols.map((c) => `<div style="background:${c.hex};color:${c.dark ? '#fff' : '#111'}"><b>${c.hex}</b><span>${c.rgb}</span></div>`).join('');
        return { kind: 'multi', parts: [
          ...(n === 1 ? [{ title: 'Colour', output: kv([{ label: 'HEX', value: cols[0].hex }, { label: 'RGB', value: cols[0].rgb }, { label: 'HSL', value: cols[0].hsl }]) }] : []),
          { title: 'Swatches', output: { kind: 'html' as const, html, source: cols.map((c) => c.hex).join('\n'), filename: 'colours.html' } },
          { title: 'Values', output: { kind: 'table' as const, columns: ['HEX', 'RGB', 'HSL'], rows: cols.map((c) => [c.hex, c.rgb, c.hsl]), filename: 'colours.csv' } },
          { title: 'CSS variables', output: { kind: 'code' as const, language: 'css', value: `:root {\n${cols.map((c, i) => `  --color-${i + 1}: ${c.hex};`).join('\n')}\n}` } },
        ] };
      } },

    { id: 'dice-roller', name: 'Dice',
      help: {
        summary: 'Rolls dice written in the notation used by tabletop games: 2d6 means two six-sided dice added together, and 2d6+3 adds 3 to the total. Any number of sides works, so it also serves as a coin (d2) or percentile die (d%).',
        example: { input: '4d6kh3', output: 'Total 14\nDice [6, 5, (2), 3]', note: 'Your roll will differ. The die in brackets was dropped.' },
        notes: [
          'Join terms with + or -, for example 2d6+1d4-1. A d on its own means one die, and d% is a 100-sided die.',
          'kh keeps the highest dice and kl the lowest: 4d6kh3 rolls four and keeps the best three. dl and dh drop the lowest or highest instead.',
          'Limits: 1 to 1,000 dice per term, 2 to 1,000,000 sides, and up to 1,000 rolls.',
          'The average over many rolls is not shown when dice are kept or dropped.',
        ],
      },
      description: 'Roll any dice written in standard notation, such as 2d6+3 or 4d6kh3. Run again to re-roll.', keywords: ['d20', 'd6', 'roll dice', 'tabletop', 'rpg'],
      options: [{ id: 'dice', label: 'Dice', kind: 'text', default: '2d6+3', placeholder: 'd20, 2d6+3, 4d6kh3, d%', help: 'kh3 keeps the highest 3 dice, kl1 keeps the lowest, dl1 drops the lowest.' },
        { id: 'times', label: 'Number of rolls', kind: 'number', default: 1, min: 1, max: 1000, step: 1, help: 'Rolls the whole expression this many times and lists each total.' }],
      run: ({ opt }) => {
        const terms = parseDice(opt.dice), times = Math.round(need(opt, 'times', 'the number of rolls'));
        if (times < 1 || times > 1000) throw new Error('Roll between 1 and 1000 times.');
        const r = diceRange(terms), rolls = Array.from({ length: times }, () => rollDice(terms));
        const range = [{ label: 'Lowest possible', value: String(r.min) }, { label: 'Highest possible', value: String(r.max) }, ...(isNaN(r.mean) ? [] : [{ label: 'Average over many rolls', value: sig(r.mean) }])];
        if (times === 1) return kv([{ label: 'Total', value: String(rolls[0].total), hint: rolls[0].detail }, { label: 'Dice', value: rolls[0].detail, hint: 'Dice in brackets were dropped' }, ...range]);
        const totals = rolls.map((x) => x.total), sum = totals.reduce((a, b) => a + b, 0);
        return { kind: 'multi', parts: [
          { title: 'Summary', output: kv([{ label: `Sum of ${times} rolls`, value: String(sum) }, { label: 'Totals', value: totals.join(', ') }, { label: 'Average roll', value: sig(sum / times) },
            { label: 'Lowest rolled', value: String(Math.min(...totals)) }, { label: 'Highest rolled', value: String(Math.max(...totals)) }, ...range]) },
          { title: 'Each roll', output: { kind: 'table', columns: ['Roll', 'Total', 'Dice'], rows: rolls.map((x, i) => [i + 1, x.total, x.detail]) } },
        ] };
      } },
  ],
});
