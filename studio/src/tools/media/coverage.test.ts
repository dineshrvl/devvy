import { expect, it } from 'vitest';
import partition from '../../../catalogue/partition.json';
import { findEntry } from '~/core/registry';
it('covers every slug in the pack', () => {
  const missing = (partition as Record<string, string[]>)['media'].filter((s) => !findEntry(s));
  expect(missing).toEqual([]);
});
it('maps every media slug to a media screen', () => {
  const wrong = (partition as Record<string, string[]>)['media'].filter((s) => findEntry(s)?.tool.category !== 'media');
  expect(wrong).toEqual([]);
});
