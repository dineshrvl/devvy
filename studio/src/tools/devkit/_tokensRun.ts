// Run functions of tokens.ts, loaded on first use so the tool list stays small (docs/perf/tool-load.md).
import { Idle, type Output, type RunContext } from '~/core/types';
import { MODEL_PRICES, PRICES_AS_OF } from './_llmPrices';

/**
 * An approximate token count. Real tokenizers (byte-pair encodings with vocabularies of several MB) differ between
 * model families, so this splits text the way they roughly do and counts pieces with rules measured on English prose,
 * code and other scripts. Expect it within about 15% for English text and code.
 */
const PIECES = /'(?:s|t|re|ve|m|ll|d)\b| ?\p{L}+| ?\p{N}+| ?[^\s\p{L}\p{N}]+|\s+/gu;
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const ALPHABETIC_WIDE = /[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Armenian}\p{Script=Georgian}]/u;
const LATIN = /^[\p{Script=Latin}]+$/u;

export function pieceTokens(p: string): number {
  if (/^\s+$/.test(p)) return p.includes('\n') ? (p.match(/\n/g)!.length > 1 ? 2 : 1) : Math.ceil(p.length / 8);
  const body = p.replace(/^ /, '');
  const n = Array.from(body).length;
  if (/^\p{N}+$/u.test(body)) return Math.ceil(n / 3);
  if (/^\p{L}+$/u.test(body)) {
    if (LATIN.test(body)) return n <= 7 ? 1 : Math.ceil(n / 4);
    const cjk = Array.from(body).filter((c) => CJK.test(c)).length;
    if (cjk) return Math.ceil(cjk * 1.1) + Math.ceil((n - cjk) / 3);
    if (ALPHABETIC_WIDE.test(body)) return Math.max(1, Math.ceil(n / 2.5));
    return n;   // Indic, Thai and other scripts: roughly one token per character.
  }
  return Math.max(1, Math.ceil(n / 2));   // punctuation and symbols
}

export interface TokenEstimate { tokens: number; low: number; high: number; characters: number; words: number; lines: number; simple: number }
export function estimateTokens(text: string): TokenEstimate {
  let tokens = 0;
  for (const m of text.matchAll(PIECES)) tokens += pieceTokens(m[0]);
  const characters = Array.from(text).length;
  return {
    tokens, low: Math.floor(tokens * 0.85), high: Math.ceil(tokens * 1.15), characters,
    words: (text.match(/\S+/g) ?? []).length, lines: text ? text.split(/\r?\n/).length : 0, simple: Math.ceil(characters / 4),
  };
}

export const cost = (tokens: number, perMillion: number) => (tokens / 1_000_000) * perMillion;
export const money = (n: number) => (n === 0 ? '$0' : n < 0.01 ? `$${n.toPrecision(2)}` : `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: n < 1 ? 4 : 2 })}`);

export function runLlmTokenCounter({ input, opt }: RunContext): Output | Promise<Output> {
  const text = input.src ?? '';
  if (!text) throw new Idle();
  const e = estimateTokens(text);
  const m = MODEL_PRICES.find((x) => x.value === opt.model);
  const inP = m ? m.input : Number(opt.inPrice) || 0, outP = m ? m.output : Number(opt.outPrice) || 0;
  const out = Math.max(0, Number(opt.output) || 0), n = Math.max(1, Math.round(Number(opt.requests) || 1));
  const per = cost(e.tokens, inP) + cost(out, outP);
  return { kind: 'kv', hero: true, rows: [
    { label: 'Tokens (approximate)', value: `≈ ${e.tokens.toLocaleString()}`, hint: `Likely between ${e.low.toLocaleString()} and ${e.high.toLocaleString()}; exact counts depend on the model's tokenizer` },
    { label: 'Estimated cost per request', value: `≈ ${money(per)}`, hint: `${money(cost(e.tokens, inP))} input + ${money(cost(out, outP))} for ${out.toLocaleString()} output tokens` },
    ...(n > 1 ? [{ label: `Estimated cost for ${n.toLocaleString()} requests`, value: `≈ ${money(per * n)}` }] : []),
    { label: 'Prices used', value: m ? `${m.label}: $${m.input} input, $${m.output} output per million tokens` : `Custom: $${inP} input, $${outP} output per million tokens`, hint: m ? `List prices as of ${PRICES_AS_OF}${m.note ? `. ${m.note}` : ''}` : undefined },
    ...(m ? [{ label: 'Share of the context window', value: `${((e.tokens + out) / m.context * 100).toFixed(e.tokens + out < m.context / 100 ? 3 : 1)}% of ${m.context.toLocaleString()} tokens` }] : []),
    { label: 'Characters', value: e.characters.toLocaleString() },
    { label: 'Words', value: e.words.toLocaleString() },
    { label: 'Lines', value: e.lines.toLocaleString() },
    { label: 'Characters ÷ 4', value: e.simple.toLocaleString(), hint: 'The common rule of thumb, for comparison' },
  ] };
}
