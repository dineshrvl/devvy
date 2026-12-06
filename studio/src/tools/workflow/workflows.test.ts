import { describe, expect, it } from 'vitest';
import { allEntries, findEntry } from '~/core/registry';
import { CATEGORIES } from '~/core/types';
import tool from './workflows';

describe('Workflows screen definition', () => {
  it('is a custom view in its own category, found by search', () => {
    expect(tool.view).toBeTypeOf('function');
    expect(CATEGORIES.some((c) => c.id === tool.category)).toBe(true);
    expect(findEntry('workflows')?.tool.id).toBe('workflows');
    expect(findEntry('workflow-builder')?.tool.id).toBe('workflows');
    expect(allEntries().filter((e) => e.slug === 'workflows')).toHaveLength(1);
  });
  it('has complete help', () => {
    expect(tool.help?.summary?.length).toBeGreaterThan(100);
    expect(tool.help?.steps?.length).toBeGreaterThanOrEqual(5);
    expect(tool.help?.notes?.some((n) => /Templates:/.test(n))).toBe(true);
    expect(tool.help?.notes?.some((n) => /Limits:/.test(n))).toBe(true);
  });
});
