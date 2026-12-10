import { expect, it } from 'vitest';
import partition from '../../../catalogue/partition.json';
import { findEntry } from '~/core/registry';
import { RETIRED_IDS } from '~/core/legacyIds';
it('covers every slug in the pack', () => {
  const missing = (partition as Record<string, string[]>)['media'].filter((s) => !findEntry(s));
  expect(missing).toEqual([]);
});
it('maps every media slug to a media screen', () => {
  const wrong = (partition as Record<string, string[]>)['media'].filter((s) => !RETIRED_IDS.includes(s) && findEntry(s)?.tool.category !== 'media');
  expect(wrong).toEqual([]);
});
