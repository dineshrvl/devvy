import { describe, expect, it } from 'vitest';
import { allTools, getTool } from './registry';
import { CATEGORIES } from './types';
import { FUNCTIONS, FUNCTION_TABLES, cleanFocus, functionsOf, inFocus } from './functions';

const ids = new Set(FUNCTIONS.map((f) => f.id));

describe('functions (persona focus)', () => {
  it('every screen belongs to at least one known function', () => {
    const orphans = allTools().filter((t) => !functionsOf(t).length).map((t) => t.id);
    expect(orphans).toEqual([]);
    for (const t of allTools()) for (const f of functionsOf(t)) expect(ids.has(f), `${t.id}: ${f}`).toBe(true);
  });
  it('override tables name real screens and real functions', () => {
    const { EXTRA, ONLY, BY_CATEGORY } = FUNCTION_TABLES;
    const unknown = [...Object.keys(EXTRA), ...Object.keys(ONLY)].filter((id) => !getTool(id));
    expect(unknown, 'ids in functions.ts that are not screens').toEqual([]);
    for (const list of [...Object.values(EXTRA), ...Object.values(ONLY), ...Object.values(BY_CATEGORY)]) for (const f of list) expect(ids.has(f)).toBe(true);
    for (const c of CATEGORIES) expect(BY_CATEGORY[c.id], c.id).toBeTruthy();
  });
  it('every function has tools, and none is everything', () => {
    for (const f of FUNCTIONS) {
      const n = allTools().filter((t) => functionsOf(t).includes(f.id)).length;
      expect(n, f.id).toBeGreaterThan(4);
      expect(n, f.id).toBeLessThan(allTools().length);
    }
  });
  it('focus: empty is all tools, several is a union', () => {
    const json = getTool('json-tools')!, pdf = getTool('pdf-organise')!;
    expect(inFocus(json, [])).toBe(true);
    expect(inFocus(pdf, ['backend'])).toBe(false);
    expect(inFocus(pdf, ['backend', 'office'])).toBe(true);
    expect(cleanFocus(['data', 'nope', 3])).toEqual(['data']);
    expect(cleanFocus('data')).toEqual([]);
  });
});
