import { expect, it } from 'vitest';
import partition from '../../../catalogue/partition.json';
import { findEntry } from '~/core/registry';

it('covers every slug in the pack', () => {
  const missing = (partition as Record<string, string[]>)['developer-a'].filter((s) => !findEntry(s));
  expect(missing).toEqual([]);
});
