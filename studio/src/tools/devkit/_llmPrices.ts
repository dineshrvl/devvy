/**
 * List prices for the LLM token cost estimate, in US dollars per million tokens. Kept in this one file so they are
 * easy to update: change PRICES_AS_OF with them. Only prices from the provider's own published list are included;
 * anything else is entered as a custom price in the tool.
 */
export const PRICES_AS_OF = '2026-11-03';
export const PRICES_SOURCE = 'Anthropic API list prices (standard rate, prompts without caching or batch discounts)';

export interface ModelPrice { value: string; label: string; input: number; output: number; context: number; note?: string }

export const MODEL_PRICES: ModelPrice[] = [
  { value: 'opus55', label: 'Claude Opus 5.5', input: 4, output: 20, context: 1_000_000 },
  { value: 'sonnet55', label: 'Claude Sonnet 5.5', input: 2, output: 10, context: 1_000_000 },
  { value: 'haiku55', label: 'Claude Haiku 5.5', input: 0.1, output: 0.5, context: 1_000_000, note: 'For prompts up to 100K tokens; longer prompts cost $0.50 / $2.50.' },
  { value: 'fable52', label: 'Claude Fable 5.2', input: 8, output: 40, context: 1_000_000 },
  { value: 'opus5', label: 'Claude Opus 5', input: 5, output: 25, context: 1_000_000 },
  { value: 'sonnet46', label: 'Claude Sonnet 4.6', input: 3, output: 15, context: 1_000_000 },
  { value: 'haiku45', label: 'Claude Haiku 4.5', input: 1, output: 5, context: 200_000 },
];
