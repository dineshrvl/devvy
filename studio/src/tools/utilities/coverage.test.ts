import { expect, it } from 'vitest';
import partition from '../../../catalogue/partition.json';
import { allTools, findEntry } from '~/core/registry';
import { RETIRED_IDS } from '~/core/legacyIds';

const slugs = (partition as Record<string, string[]>)['utilities'];
/** Modes and aliases added after the catalogue was partitioned. They are extra search entries, not catalogue slugs. */
const EXTRAS = ['barcode-2d', 'barcode-labels', 'gs1-barcode', 'postal-barcode', 'barcode-scanner', 'currency-converter', 'tax-invoice-calculator', 'gpa-calculator', 'cgpa-to-percentage', 'bufferbloat-test'];

it('covers every slug in the pack', () => {
  const missing = slugs.filter((s) => !findEntry(s));
  expect(missing).toEqual([]);
});

it('uses each slug exactly once and only on utilities screens', () => {
  const mine = allTools().filter((t) => t.category === 'utilities');
  const ids = mine.flatMap((t) => [...(t.modes ?? []).map((m) => m.id), ...(t.aliases ?? []).map((a) => a.id)]);
  expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  expect(ids.filter((id) => !slugs.includes(id)).sort()).toEqual([...EXTRAS].sort());
  expect(mine.filter((t) => slugs.includes(t.id) && !(t.modes?.length === 1 && t.modes[0].id === t.id)).map((t) => t.id)).toEqual([]);
  // Moved in the tool quality pass: tone and noise to Sound Generators, screen resolution to Type and Layout.
  const MOVED = ['tone-generator', 'noise-generator', 'resolution-calculator'];
  for (const s of slugs.filter((x) => !RETIRED_IDS.includes(x) && !MOVED.includes(x))) expect(findEntry(s)!.tool.category).toBe('utilities');
});
