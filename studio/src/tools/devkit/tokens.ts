import { defineTool, Idle } from '~/core/types';
import { MODEL_PRICES, PRICES_AS_OF, PRICES_SOURCE } from './_llmPrices';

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

export default defineTool({
  id: 'llm-token-counter', name: 'LLM Token Counter', category: 'developer', icon: 'Coins',
  description: 'Estimate how many tokens a prompt uses and roughly what it costs to send to a large language model. The count is approximate and worked out on this device.',
  keywords: ['token counter', 'tokens', 'llm', 'ai', 'prompt', 'context window', 'gpt', 'claude', 'cost'],
  modes: [
    { id: 'llm-token-counter', name: 'LLM token counter',
      keywords: ['token counter', 'tiktoken', 'gpt token count', 'claude token counter', 'llm cost calculator', 'prompt cost', 'count tokens', 'context window'],
      help: {
        summary: 'Gives an approximate token count for a prompt and an estimated cost: tokens are the units language models read and bill by, roughly four characters of English each. Use it to check that a prompt fits a model\'s context window and to budget a job before running it.',
        steps: ['Paste the prompt, document or code.', 'Choose a model, or Custom price to enter any provider\'s price per million tokens.', 'Set the expected length of the answer and how many times the prompt will be sent.'],
        notes: [
          'The count is an estimate, shown with a range of about 15% either way. Each model family has its own tokenizer, and they can differ by a third on the same text. For an exact count use the provider\'s token-counting API or tokenizer.',
          `Prices are list prices as of ${PRICES_AS_OF} (${PRICES_SOURCE}) and change often; check the provider's pricing page before relying on them. Prompt caching and batch processing cost less.`,
          'Text in Chinese, Japanese, Korean and many other scripts uses more tokens per character than English.',
          'Nothing is sent to a model or anywhere else: the count is worked out on this device.',
        ] },
      inputs: [{ id: 'src', kind: 'code', label: 'Prompt or text', sample: 'You are a helpful assistant. Summarise the following support ticket in three bullet points, then suggest a reply.\n\nTicket #4821: Since the update on Tuesday, exporting a report to CSV fails with "Error 500" for files over 10,000 rows. Smaller exports work.' }],
      options: [
        { id: 'model', label: 'Model', kind: 'select', default: MODEL_PRICES[0].value, choices: [...MODEL_PRICES.map((m) => ({ value: m.value, label: `${m.label} ($${m.input} / $${m.output})` })), { value: 'custom', label: 'Custom price' }],
          help: `Input / output price per million tokens, as of ${PRICES_AS_OF}.` },
        { id: 'inPrice', label: 'Input price per million tokens', kind: 'number', default: 1, min: 0, step: 0.01, unit: '$', showIf: (o) => o.model === 'custom' },
        { id: 'outPrice', label: 'Output price per million tokens', kind: 'number', default: 5, min: 0, step: 0.01, unit: '$', showIf: (o) => o.model === 'custom' },
        { id: 'output', label: 'Expected answer length', kind: 'number', default: 500, min: 0, step: 50, unit: 'tokens' },
        { id: 'requests', label: 'Number of requests', kind: 'number', default: 1, min: 1, step: 1 },
      ],
      run: ({ input, opt }) => {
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
      } },
  ],
});
