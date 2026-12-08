import { expect, it } from 'vitest';
import { toPlain } from './plain';

it('keeps the hint of a repeated label in plain text, so the lines can be told apart', async () => {
  const out = await toPlain({ kind: 'kv', rows: [
    { label: 'Mean', value: '22', hint: 'the average' },
    { label: 'Standard deviation', value: '43.6177', hint: 'sample (n - 1)' },
    { label: 'Standard deviation', value: '39.0128', hint: 'population (n)' },
  ] });
  expect(out).toEqual({ kind: 'text', value: 'Mean: 22\nStandard deviation (sample (n - 1)): 43.6177\nStandard deviation (population (n)): 39.0128' });
});
