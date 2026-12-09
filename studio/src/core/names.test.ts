import { describe, expect, it } from 'vitest';
import { allTools, findEntry, searchEntries } from './registry';

describe('screen names', () => {
  it('gives every screen a name of its own', () => {
    const byName = new Map<string, string[]>();
    for (const t of allTools()) byName.set(t.name, [...(byName.get(t.name) ?? []), t.id]);
    const twice = [...byName].filter(([, ids]) => ids.length > 1);
    expect(twice).toEqual([]);
  });

  // #38, then the tool audit: the two case converters are one screen; both ids and every mode still lead to it.
  it('keeps both former case converters reachable by their ids and modes', () => {
    expect(findEntry('case-tools')?.tool.name).toBe('Case Converter');
    expect(findEntry('case-converter')?.tool.id).toBe('case-tools');
    expect(findEntry('case-converter')?.mode?.name).toBe('All cases');
    for (const slug of ['camel-case', 'snake-case', 'kebab-case', 'slug-generator']) expect(findEntry(slug)?.tool.id).toBe('case-tools');
    const found = searchEntries('case converter').map((e) => e.slug);
    expect(found).toContain('case-tools');
    expect(found).toContain('case-converter');
  });
});
