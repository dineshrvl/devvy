// Run functions of case-converter.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { type Output, type RunContext } from '~/core/types';
import { words, isIdentifier, perLine, text } from './case-converter';

const SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'en', 'for', 'if', 'in', 'nor', 'of', 'on', 'or', 'per', 'the', 'to', 'v', 'vs', 'via']);

export function titleCase(s: string, o: { smallWords?: boolean } = {}): string {
  return s.split('\n').map((line) => {
    const text = isIdentifier(line) ? words(line).join(' ') : line;
    const shouting = text === text.toUpperCase();
    const tokens = text.split(/(\s+)/);
    const wordIdx = tokens.map((t, i) => (/\S/.test(t) ? i : -1)).filter((i) => i >= 0);
    const first = wordIdx[0], last = wordIdx[wordIdx.length - 1];
    return tokens.map((tok, i) => {
      if (!/\S/.test(tok)) return tok;
      const bare = tok.replace(/[^\p{L}\p{N}'’]/gu, '');
      const afterColon = i >= 2 && /[:.!?]$/.test(tokens[i - 2]);
      if (o.smallWords !== false && SMALL.has(bare.toLowerCase()) && i !== first && i !== last && !afterColon) return tok.toLowerCase();
      // Keep acronyms (NASA) and mixed-case names (iPhone, McDonald) when the line is not all caps.
      if (!shouting && (/^\p{Lu}{2,}$/u.test(bare) || /\p{Ll}\p{Lu}/u.test(bare))) return tok;
      return tok.toLowerCase().replace(/(^|[-–—/("'“‘])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
    }).join('');
  }).join('\n');
}

const FOLD: Record<string, string> = { ß: 'ss', æ: 'ae', Æ: 'AE', ø: 'o', Ø: 'O', đ: 'd', Đ: 'D', ł: 'l', Ł: 'L', œ: 'oe', Œ: 'OE', þ: 'th', Þ: 'Th', ð: 'd', Ð: 'D', ı: 'i' };

export function slugify(s: string, o: { separator?: string; lowercase?: boolean; maxLength?: number; ampersand?: boolean } = {}): string {
  const sep = o.separator ?? '-';
  let t = s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[ßæÆøØđĐłŁœŒþÞðÐı]/g, (c) => FOLD[c] ?? c);
  if (o.ampersand !== false) t = t.replace(/\s*&\s*/g, ' and ');
  t = t.replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, sep);
  if (o.lowercase !== false) t = t.toLowerCase();
  const esc = sep.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const trim = (x: string) => (sep ? x.replace(new RegExp(`^(?:${esc})+|(?:${esc})+$`, 'g'), '') : x);
  t = trim(t);
  const max = Math.floor(o.maxLength ?? 0);
  if (max > 0 && t.length > max) {
    const cut = t.slice(0, max);
    const at = sep ? cut.lastIndexOf(sep) : -1;
    // Prefer to end on a whole word unless that would throw away most of the slug.
    t = trim(sep && t[max] !== sep && at > max * 0.5 ? cut.slice(0, at) : cut);
  }
  return t;
}

export function runTitleCase({ input: i, opt }: RunContext): Output | Promise<Output> {
  return ({ kind: 'code', value: titleCase(text(i.src), { smallWords: !!opt.small }) });
}

export function runSlugGenerator({ input: i, opt }: RunContext): Output | Promise<Output> {
  return ({ kind: 'code', value: perLine(text(i.src), !!opt.lines,
        (l) => slugify(l, { separator: opt.separator, lowercase: !!opt.lowercase, ampersand: !!opt.ampersand, maxLength: Number(opt.max) || 0 })) });
}
