import { describe, expect, it } from 'vitest';
import { cost, estimateTokens, money, pieceTokens } from './_tokensRun';
import tokenTool from './tokens';
import { MODEL_PRICES, PRICES_AS_OF } from './_llmPrices';
import { withDefaults } from '~/core/runner';
import type { Output } from '~/core/types';

describe('LLM token counter', () => {
  it('estimates English close to the usual four characters per token', () => {
    const text = 'The quick brown fox jumps over the lazy dog. '.repeat(20);
    const e = estimateTokens(text);
    // Real BPE tokenizers give 10 tokens per sentence here (200 in all).
    expect(e.tokens).toBeGreaterThan(170);
    expect(e.tokens).toBeLessThan(240);
    expect(e.low).toBeLessThan(e.tokens);
    expect(e.high).toBeGreaterThan(e.tokens);
    expect(e.words).toBe(180);
  });
  it('counts long words, numbers, other scripts and symbols', () => {
    expect(pieceTokens(' the')).toBe(1);
    expect(pieceTokens(' internationalisation')).toBe(5);
    expect(pieceTokens('2024')).toBe(2);
    expect(pieceTokens('日本語')).toBe(4);
    expect(pieceTokens('привет')).toBe(3);
    expect(pieceTokens('{"')).toBe(1);
    expect(estimateTokens('').tokens).toBe(0);
  });
  it('works out the cost from prices per million tokens', () => {
    expect(cost(1_000_000, 3)).toBe(3);
    expect(cost(500, 20)).toBeCloseTo(0.01);
    expect(money(0.0012)).toBe('$0.0012');
    expect(money(12.5)).toBe('$12.50');
  });
  it('keeps every price in one dated table', () => {
    expect(PRICES_AS_OF).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const m of MODEL_PRICES) { expect(m.input).toBeGreaterThan(0); expect(m.output).toBeGreaterThanOrEqual(m.input); }
    expect(new Set(MODEL_PRICES.map((m) => m.value)).size).toBe(MODEL_PRICES.length);
  });
  it('the mode labels the result as approximate and shows the price date', async () => {
    const mode = tokenTool.modes![0];
    const src = (mode.inputs![0] as { sample: string }).sample;
    const out = await mode.run({ input: { src }, opt: withDefaults(mode), files: {}, api: {} as any, signal: new AbortController().signal }) as Output;
    expect(out.kind).toBe('kv');
    if (out.kind !== 'kv') return;
    expect(out.rows[0].label).toMatch(/approximate/);
    expect(out.rows[0].value).toMatch(/^≈ \d/);
    expect(out.rows.find((r) => r.label === 'Prices used')?.hint).toContain(PRICES_AS_OF);
    const custom = await mode.run({ input: { src: 'x'.repeat(4000) }, opt: { ...withDefaults(mode), model: 'custom', inPrice: 10, outPrice: 0, output: 0, requests: 1000 }, files: {}, api: {} as any, signal: new AbortController().signal }) as Output;
    if (custom.kind === 'kv') expect(custom.rows.find((r) => r.label.startsWith('Estimated cost for 1,000'))?.value).toMatch(/^≈ \$\d/);
  });
});
