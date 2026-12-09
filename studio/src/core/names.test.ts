import { describe, expect, it } from 'vitest';
import { allTools, findEntry, searchEntries } from './registry';

describe('screen names', () => {
  it('gives every screen a name of its own', () => {
    const byName = new Map<string, string[]>();
    for (const t of allTools()) byName.set(t.name, [...(byName.get(t.name) ?? []), t.id]);
    const twice = [...byName].filter(([, ids]) => ids.length > 1);
    expect(twice).toEqual([]);
  });

  // #38: the Developer one was renamed; its id, its modes and the old name still lead to it.
  it('keeps the renamed Code Case Converter reachable by its id, modes and old name', () => {
    expect(findEntry('case-tools')?.tool.name).toBe('Code Case Converter');
    expect(findEntry('case-converter')?.tool.name).toBe('Case Converter');
    for (const slug of ['camel-case', 'snake-case', 'kebab-case', 'slug-generator']) expect(findEntry(slug)?.tool.id).toBe('case-tools');
    const found = searchEntries('case converter').map((e) => e.tool.id);
    expect(found).toContain('case-tools');
    expect(found).toContain('case-converter');
  });
});
