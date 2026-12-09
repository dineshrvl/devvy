// Run functions of clean.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { type Output, type RunContext } from '~/core/types';
import { fmt, text } from '~/tools/_shared/files';
import { escapeRegExp } from './_redact';
import { toStraight, stripHtml } from './clean';


export function toCurly(s: string, o: { dashes?: boolean; ellipsis?: boolean } = {}): string {
  let r = s
    .replace(/(^|[\s([{<—–-])"/g, '$1“').replace(/"/g, '”')
    .replace(/(\d)'(\d\d)?s\b/g, '$1’$2s')
    .replace(/(^|[\s([{<—–“-])'(?=\S)/g, '$1‘').replace(/'/g, '’')
    .replace(/‘(\d\ds?\b|em\b|tis\b|twas\b|til\b|cause\b|n’)/gi, '’$1');
  if (o.dashes) r = r.replace(/---/g, '—').replace(/--/g, '—');
  if (o.ellipsis) r = r.replace(/\.{3}/g, '…');
  return r;
}

export interface ReplaceOptions { regex?: boolean; caseSensitive?: boolean; wholeWord?: boolean; escapes?: boolean }
export function buildFinder(find: string, o: ReplaceOptions): RegExp {
  let pattern = o.regex ? find : escapeRegExp(find);
  if (o.wholeWord) pattern = `(?<![\\p{L}\\p{N}_])(?:${pattern})(?![\\p{L}\\p{N}_])`;
  try { return new RegExp(pattern, `gmu${o.caseSensitive ? '' : 'i'}`); }
  catch (e) { throw new Error(`The search pattern is not a valid regular expression: ${(e as Error).message.replace(/^Invalid regular expression: /, '')}`); }
}
const unescape = (s: string) => s.replace(/\\(n|t|r|\\)/g, (_, c) => ({ n: '\n', t: '\t', r: '\r', '\\': '\\' } as Record<string, string>)[c]);
export function findReplace(input: string, find: string, replacement: string, o: ReplaceOptions = {}): { value: string; count: number } {
  const re = buildFinder(find, o);
  const count = [...input.matchAll(re)].filter((m) => m[0] !== '' || o.regex).length;
  let rep = o.escapes ? unescape(replacement) : replacement;
  if (!o.regex) rep = rep.replace(/\$/g, '$$$$');
  return { value: input.replace(re, rep), count };
}

export function runFindReplace(ctx: RunContext): Output | Promise<Output> {
  const s = text(ctx), o = ctx.opt;
  if (!o.find) return { kind: 'code', value: s };
  const r = findReplace(s, String(o.find), String(o.replace ?? ''), { regex: o.regex, caseSensitive: o.cs, wholeWord: o.word, escapes: o.escapes });
  return { kind: 'multi', parts: [
    { title: `Result (${fmt(r.count)} replaced)`, output: { kind: 'code', value: r.value } },
    { title: 'Summary', output: { kind: 'kv', hero: true, rows: [{ label: 'Replacements', value: fmt(r.count) }, { label: 'Length before', value: `${fmt(s.length)} characters` }, { label: 'Length after', value: `${fmt(r.value.length)} characters` }] } },
  ] };
}

export function runSmartQuotes(ctx: RunContext): Output | Promise<Output> {
  return ({ kind: 'code', value: (ctx.opt.dir === 'straight' ? toStraight : toCurly)(text(ctx), { dashes: ctx.opt.dashes, ellipsis: ctx.opt.ellipsis }) });
}

export function runStripHtmlTags(ctx: RunContext): Output | Promise<Output> {
  return ({ kind: 'code', value: stripHtml(text(ctx), !!ctx.opt.breaks) });
}
