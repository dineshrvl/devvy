import { describe, expect, it } from 'vitest';
import checklist from '../../catalogue/checklist.json';
import { allEntries, findEntry } from './registry';

describe('catalogue coverage', () => {
  it('every catalogue slug opens a screen', () => {
    const missing = (checklist as string[]).filter((slug) => !findEntry(slug));
    expect(missing, `${missing.length} of ${checklist.length} slugs are not covered yet`).toEqual([]);
  });
  it('no slug is claimed by two screens', () => {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const e of allEntries()) {
      const prev = seen.get(e.slug);
      if (prev && prev !== e.tool.id) clashes.push(`${e.slug}: ${prev} and ${e.tool.id}`);
      seen.set(e.slug, e.tool.id);
    }
    expect(clashes).toEqual([]);
  });
});
