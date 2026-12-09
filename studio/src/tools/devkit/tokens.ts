import { defineTool } from '~/core/types';
import { MODEL_PRICES, PRICES_AS_OF, PRICES_SOURCE } from './_llmPrices';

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
      run: async (ctx) => (await import('./_tokensRun')).runLlmTokenCounter(ctx) },
  ],
});
