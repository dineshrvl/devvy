import { expect, it } from 'vitest';
import partition from '../../../catalogue/partition.json';
import { findEntry } from '~/core/registry';
import { RETIRED_IDS } from '~/core/legacyIds';

it('covers every slug in the pack', () => {
  const missing = (partition as Record<string, string[]>)['pdf'].filter((s) => !findEntry(s));
  expect(missing).toEqual([]);
});

it('keeps every pdf slug inside the pdf category', () => {
  const wrong = (partition as Record<string, string[]>)['pdf'].filter((s) => !RETIRED_IDS.includes(s) && findEntry(s)?.tool.category !== 'pdf');
  expect(wrong).toEqual([]);
});
