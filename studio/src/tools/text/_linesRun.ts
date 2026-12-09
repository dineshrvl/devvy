// Run functions of lines.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type Output, type RunContext } from '~/core/types';
import { text } from '~/tools/_shared/files';
import { split, seededRandom, dedupeLines } from './lines';
export const out = (lines: string[]) => ({ kind: 'code' as const, value: lines.join('\n') });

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
export function shuffle<T>(items: T[], random: () => number = Math.random): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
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

export function runSortLines(ctx: RunContext): Output | Promise<Output> {
  let l = split(text(ctx));
  if (ctx.opt.noEmpty) l = l.filter((x) => x.trim());
  if (ctx.opt.unique) l = dedupeLines(l, { ignoreCase: ctx.opt.ci });
  return out(sortLines(l, ctx.opt.order, ctx.opt.ci));
}

export function runShuffleLines(ctx: RunContext): Output | Promise<Output> {
  let l = split(text(ctx));
  if (ctx.opt.noEmpty) l = l.filter((x) => x.trim());
  return out(shuffle(l, ctx.opt.seed ? seededRandom(String(ctx.opt.seed)) : Math.random));
}

export function runLineNumbers(ctx: RunContext): Output | Promise<Output> {
  const l = split(text(ctx)), o = ctx.opt;
  if (o.action === 'remove') return out(stripLineNumbers(l));
  return out(numberLines(l, { start: Number(o.start) || 0, step: Number(o.step) || 1, sep: sepChoice[o.sep] ?? '. ', pad: o.pad, skipEmpty: o.skipEmpty }));
}

export function runTrimWhitespace(ctx: RunContext): Output | Promise<Output> {
  const r = trimLines(split(text(ctx)), ctx.opt.side).join('\n');
  return { kind: 'code', value: ctx.opt.outer ? r.replace(/^\n+|\n+$/g, '') : r };
}

export function runRemoveExtraSpaces(ctx: RunContext): Output | Promise<Output> {
  return ({ kind: 'code', value: collapseSpaces(text(ctx), { trim: ctx.opt.trim, blank: ctx.opt.blank }) });
}

export function runCompareLists(ctx: RunContext): Output | Promise<Output> {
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
}
