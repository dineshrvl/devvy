// Run functions of extract.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { type Output, type RunContext } from '~/core/types';
import { fmt, text } from '~/tools/_shared/files';
export function extractNumbers(s: string, o: { integers?: boolean; thousands?: boolean; negative?: boolean } = {}): string[] {
  const neg = o.negative === false ? '' : '(?:(?<![\\p{L}\\p{N}])-)?';
  const int = o.thousands === false ? '\\d+' : '(?:\\d{1,3}(?:,\\d{3})+(?!\\d)|\\d+)';
  // Always read the whole number, decimals and exponent included, so "Whole numbers only" can skip
  // a decimal as one unit instead of listing the digits on each side of its point.
  const re = new RegExp(`${neg}${int}(?:\\.\\d+)?(?:[eE][+-]?\\d+)?`, 'gu');
  const found = s.match(re) ?? [];
  return o.integers ? found.filter((f) => Number.isInteger(Number(f.replace(/,/g, '')))) : found;
}

export interface MdLink { kind: 'link' | 'image' | 'autolink'; text: string; url: string; title: string }
export async function extractMarkdownLinks(md: string): Promise<MdLink[]> {
  const { marked } = await import('marked');
  const out: MdLink[] = [];
  marked.walkTokens(marked.lexer(md), (t: any) => {
    if (t.type === 'link') out.push({ kind: t.raw?.startsWith('[') ? 'link' : 'autolink', text: t.text ?? '', url: t.href ?? '', title: t.title ?? '' });
    else if (t.type === 'image') out.push({ kind: 'image', text: t.text ?? '', url: t.href ?? '', title: t.title ?? '' });
  });
  return out;
}
export function listOutput(found: string[], opt: Record<string, any>, noun: string, ci = false): Output {
  const counts = new Map<string, { value: string; n: number }>();
  for (const f of found) { const k = ci ? f.toLowerCase() : f; const c = counts.get(k); if (c) c.n++; else counts.set(k, { value: f, n: 1 }); }
  let list = opt.unique ? [...counts.values()].map((c) => c.value) : [...found];
  if (opt.sort) list.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  const sep = opt.sep === 'comma' ? ', ' : opt.sep === 'semi' ? '; ' : '\n';
  return { kind: 'multi', parts: [
    { title: `${fmt(list.length)} ${noun}`, output: { kind: 'code', value: list.join(sep) } },
    { title: 'Counts', output: { kind: 'table', columns: ['Value', 'Times found'], filename: `${noun.replace(/\s+/g, '-')}.csv`,
      rows: [...counts.values()].sort((a, b) => b.n - a.n).map((c) => [c.value, c.n]) } },
  ] };
}

export function runExtractNumbers(ctx: RunContext): Output | Promise<Output> {
  const found = extractNumbers(text(ctx), ctx.opt);
  const values = found.map((f) => parseFloat(f.replace(/,/g, ''))).filter((n) => isFinite(n));
  const base = listOutput(found, ctx.opt, 'numbers') as Extract<Output, { kind: 'multi' }>;
  const sum = values.reduce((a, b) => a + b, 0);
  base.parts.push({ title: 'Totals', output: { kind: 'kv', rows: [
    { label: 'Count', value: fmt(values.length) }, { label: 'Sum', value: fmt(sum, 6) }, { label: 'Average', value: values.length ? fmt(sum / values.length, 6) : '-' },
    { label: 'Smallest', value: values.length ? fmt(Math.min(...values), 6) : '-' }, { label: 'Largest', value: values.length ? fmt(Math.max(...values), 6) : '-' }] } });
  return base;
}

export async function runMarkdownLinkExtractor(ctx: RunContext): Promise<Output> {
  let links = await extractMarkdownLinks(text(ctx));
  if (!ctx.opt.images) links = links.filter((l) => l.kind !== 'image');
  if (ctx.opt.unique) { const seen = new Set<string>(); links = links.filter((l) => !seen.has(l.url) && seen.add(l.url)); }
  return { kind: 'multi', parts: [
    { title: `${fmt(links.length)} links`, output: { kind: 'table', columns: ['Type', 'Text', 'Address', 'Title'], filename: 'markdown-links.csv', rows: links.map((l) => [l.kind, l.text, l.url, l.title]) } },
    { title: 'Addresses', output: { kind: 'code', value: links.map((l) => l.url).join('\n') } },
  ] };
}
